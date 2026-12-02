import {
  forecastArrivals,
  intervalArrivals,
  round1,
  SAME_WEEKDAY_WEIGHT,
  type ArrivalForecast,
  type Confidence,
  type IntervalArrivals,
  type IntervalMinutes,
} from './forecast';
import { servicePulse, serviceCapacity, type ServiceCapacity } from './metrics';
import { waitingTickets } from './queue';
import { getService } from './services';
import { configuredServiceMinutes } from './settings';
import { estimateWaitMinutes } from './wait-time';
import type { DemoState, ServiceCode } from './types';

/**
 * BranchPulse prediction engine. Every number comes from a short formula over
 * synthetic demo history and configured settings, and each service result
 * carries its inputs and a plain-English explanation. No machine learning and
 * no real Cebuana data. See docs/prediction-engine.md.
 */

export const PREDICTION_DISCLAIMER =
  'Estimates from synthetic demo history and configured service times. Not trained on or validated against real Cebuana data.';

/** Counters needed are sized so each counter stays at or under this utilisation. */
export const TARGET_UTILISATION = 0.85;

/** Utilisation bands: under low = low demand; at or over busy = busy; over overloaded = line grows. */
export const LOAD_THRESHOLDS = { low: 0.5, busy: TARGET_UTILISATION, overloaded: 1 } as const;

export type LoadLevel = 'idle' | 'low' | 'normal' | 'busy' | 'overloaded' | 'unstaffed';

export interface PredictedInterval {
  startMinute: number;
  /** Hour the interval starts in (for hourly consumers). */
  hour: number;
  /** 4. Forecast arrivals in this interval. */
  expectedArrivals: number;
  /** Customers waiting at the start of the interval (fluid queue model). */
  projectedQueue: number;
  /** 1. Wait for someone arriving at the start of the interval. */
  projectedWaitMinutes: number | null;
  /** 2. Counter-minutes of work: (queue at start + arrivals) × service minutes. */
  workloadMinutes: number;
  /** 5. Offered work ÷ available counter time; null when no counter is open. */
  utilization: number | null;
  load: LoadLevel;
  /** Counters that keep utilisation at or under TARGET_UTILISATION. */
  countersNeeded: number;
}

export interface ProjectionInput {
  intervals: IntervalArrivals[];
  intervalMinutes: IntervalMinutes;
  startQueue: number;
  effectiveCounters: number;
  serviceMinutes: number;
}

export function loadLevel(utilization: number | null, expectedArrivals: number, queue: number): LoadLevel {
  if (expectedArrivals === 0 && queue === 0) return 'idle';
  if (utilization === null) return 'unstaffed';
  if (utilization > LOAD_THRESHOLDS.overloaded) return 'overloaded';
  if (utilization >= LOAD_THRESHOLDS.busy) return 'busy';
  if (utilization < LOAD_THRESHOLDS.low) return 'low';
  return 'normal';
}

/** Fluid queue model per interval: Q(next) = max(0, Q + arrivals − capacity). */
export function projectIntervals({ intervals, intervalMinutes, startQueue, effectiveCounters, serviceMinutes }: ProjectionInput): PredictedInterval[] {
  const capacity = (effectiveCounters * intervalMinutes) / serviceMinutes;
  let queue = startQueue;
  return intervals.map(({ startMinute, expectedArrivals }) => {
    const people = Math.round(queue);
    const utilization = effectiveCounters > 0 ? round2((expectedArrivals * serviceMinutes) / (effectiveCounters * intervalMinutes)) : null;
    const row: PredictedInterval = {
      startMinute,
      hour: Math.floor(startMinute / 60),
      expectedArrivals,
      projectedQueue: people,
      projectedWaitMinutes: estimateWaitMinutes({ peopleAhead: people, openCounters: effectiveCounters, avgServiceMinutes: serviceMinutes }),
      workloadMinutes: round1((queue + expectedArrivals) * serviceMinutes),
      utilization,
      load: loadLevel(utilization, expectedArrivals, people),
      countersNeeded: Math.ceil((expectedArrivals * serviceMinutes) / (intervalMinutes * TARGET_UTILISATION)),
    };
    queue = Math.max(0, queue + expectedArrivals - capacity);
    return row;
  });
}

export interface PredictionBasis extends ServiceCapacity {
  arrivalSource: ArrivalForecast['source'];
  historyDays: number;
  sameWeekdayWeight: number;
  todayExpected: number;
  todayActual: number;
  todayRatio: number;
  serviceMinutes: number;
  serviceMinutesSource: 'branch' | 'network';
  startQueue: number;
}

export interface ServicePrediction {
  service: ServiceCode;
  confidence: Confidence;
  /** Right now: people waiting, the wait for someone joining now, and the service minutes behind it (live average, else configured). */
  now: { waiting: number; estimatedWaitMinutes: number | null; avgServiceMinutes: number };
  totals: { expectedArrivals: number; workloadMinutes: number; peakUtilization: number | null; peakStartMinute: number | null };
  basis: PredictionBasis;
  explanation: string[];
  intervals: PredictedInterval[];
}

export interface BranchPrediction {
  generatedAt: number;
  intervalMinutes: IntervalMinutes;
  confidence: Confidence;
  disclaimer: string;
  services: ServicePrediction[];
}

export function predictService(
  state: DemoState,
  branchId: string,
  service: ServiceCode,
  now: number,
  intervalMinutes: IntervalMinutes,
): ServicePrediction {
  const arrivals = forecastArrivals(state, branchId, service, now);
  const capacity = serviceCapacity(state, branchId, service);
  const branch = state.branches.find((b) => b.id === branchId);
  const serviceMinutes = configuredServiceMinutes(state, branchId, service);
  const startQueue = waitingTickets(state, branchId, service).length;
  const intervals = projectIntervals({
    intervals: intervalArrivals(arrivals, now, intervalMinutes),
    intervalMinutes,
    startQueue,
    effectiveCounters: capacity.effectiveCounters,
    serviceMinutes,
  });
  const basis: PredictionBasis = {
    ...capacity,
    arrivalSource: arrivals.source,
    historyDays: arrivals.historyDays,
    sameWeekdayWeight: SAME_WEEKDAY_WEIGHT,
    todayExpected: arrivals.today.expected,
    todayActual: arrivals.today.actual,
    todayRatio: arrivals.today.ratio,
    serviceMinutes,
    serviceMinutesSource: branch?.serviceMinutes?.[service] !== undefined ? 'branch' : 'network',
    startQueue,
  };
  const pulse = servicePulse(state, branchId, service, now);
  return {
    service,
    confidence: arrivals.confidence,
    now: { waiting: pulse.waiting, estimatedWaitMinutes: pulse.estimatedWaitMinutes, avgServiceMinutes: pulse.avgServiceMinutes },
    totals: totalsOf(intervals, startQueue, serviceMinutes),
    basis,
    explanation: explain(service, basis, state.settings.backupCapacityShare),
    intervals,
  };
}

/** Predictions for the rest of today at one branch, per service. */
export function predictBranch(state: DemoState, branchId: string, now: number, intervalMinutes: IntervalMinutes = 60): BranchPrediction {
  const branch = state.branches.find((b) => b.id === branchId);
  const services = (branch?.services ?? []).map((s) => predictService(state, branchId, s, now, intervalMinutes));
  return {
    generatedAt: now,
    intervalMinutes,
    confidence: services.some((s) => s.confidence === 'low') ? 'low' : 'normal',
    disclaimer: PREDICTION_DISCLAIMER,
    services,
  };
}

/** Totals for the rest of today; workload includes the people already waiting. */
function totalsOf(intervals: PredictedInterval[], startQueue: number, serviceMinutes: number): ServicePrediction['totals'] {
  const arrivals = intervals.reduce((sum, i) => sum + i.expectedArrivals, 0);
  const peak = intervals.reduce<PredictedInterval | null>(
    (best, i) => (i.utilization !== null && (best?.utilization ?? -1) < i.utilization ? i : best),
    null,
  );
  return {
    expectedArrivals: round1(arrivals),
    workloadMinutes: round1((startQueue + arrivals) * serviceMinutes),
    peakUtilization: peak?.utilization ?? null,
    peakStartMinute: peak?.startMinute ?? null,
  };
}

/** Plain-English steps behind the numbers, shown to managers and judges. */
export function explain(service: ServiceCode, b: PredictionBasis, backupShare: number): string[] {
  const name = getService(service).label;
  const history =
    b.arrivalSource === 'branch-history'
      ? `Arrivals: average for each hour over ${b.historyDays} past days of this branch's synthetic history, with the same weekday counted ${b.sameWeekdayWeight}x.`
      : `Arrivals: this branch has under 7 days of history, so the network average per branch is used (${b.historyDays} days). Low confidence.`;
  const today =
    b.todayExpected === 0
      ? 'Today: no completed business hours yet, so no adjustment (1x).'
      : `Today: ${b.todayActual} arrivals so far vs ${b.todayExpected} usual, so the rest of today is scaled by ${b.todayRatio}x (limited to 0.5x-2x).`;
  return [
    history,
    today,
    `Service time: ${b.serviceMinutes} min per ${name} customer (${b.serviceMinutesSource === 'branch' ? 'branch setting' : 'network setting'}).`,
    `Capacity: ${b.effectiveCounters} effective counters (${b.primaryCounters} primary + ${b.backupCounters} backup at ${Math.round(backupShare * 100)}%).`,
    'Wait = people ahead x service minutes / effective counters.',
    'Queue: each interval adds expected arrivals and removes what open counters can serve.',
    `Utilisation = arrivals x service minutes / counter minutes available. Counters needed keep it at or under ${Math.round(TARGET_UTILISATION * 100)}%.`,
  ];
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
