import { averageServiceMinutes, serviceCapacity } from './metrics';
import { waitingTickets } from './queue';
import { BUSINESS_HOURS, localDateKey, localHour, startOfLocalDay, weekdayOfKey } from './time';
import { estimateWaitMinutes } from './wait-time';
import type { DemoState, HistoryRow, ServiceCode } from './types';

/**
 * Demand forecast (design.md section 8, decision D5): hour-of-day weighted
 * moving average over 28 days of history, same weekday weighted 3x, scaled by
 * how busy today has been so far, then a fluid queue projection.
 */

export const SAME_WEEKDAY_WEIGHT = 3;
export const MIN_HISTORY_DAYS = 7;
export const TARGET_UTILISATION = 0.85;
export const RATIO_BOUNDS = { min: 0.5, max: 2 } as const;

export type HourlyProfile = Record<number, number>;

/** λ(h): weighted mean arrivals per business hour for one service. */
export function arrivalProfile(rows: HistoryRow[], weekday: number): { profile: HourlyProfile; days: number } {
  const days = new Map<string, number>();
  for (const r of rows) days.set(r.date, weekdayOfKey(r.date) === weekday ? SAME_WEEKDAY_WEIGHT : 1);
  const totalWeight = [...days.values()].reduce((a, b) => a + b, 0);
  const profile: HourlyProfile = {};
  for (let h = BUSINESS_HOURS.first; h <= BUSINESS_HOURS.last; h += 1) profile[h] = 0;
  if (totalWeight === 0) return { profile, days: 0 };
  for (const r of rows) {
    if (profile[r.hour] === undefined) continue;
    profile[r.hour] = (profile[r.hour] ?? 0) + ((days.get(r.date) ?? 1) * r.arrivals) / totalWeight;
  }
  return { profile, days: days.size };
}

/** How today compares with the profile over completed hours, clamped to [0.5, 2]. */
export function todayRatio(profile: HourlyProfile, todayByHour: Record<number, number>, currentHour: number): number {
  let expected = 0;
  let actual = 0;
  for (let h = BUSINESS_HOURS.first; h < Math.min(currentHour, BUSINESS_HOURS.last + 1); h += 1) {
    expected += profile[h] ?? 0;
    actual += todayByHour[h] ?? 0;
  }
  if (expected === 0) return 1;
  return Math.min(RATIO_BOUNDS.max, Math.max(RATIO_BOUNDS.min, actual / expected));
}

export interface ProjectionInput {
  /** Expected arrivals for each hour to project, in order. */
  hours: Array<{ hour: number; expectedArrivals: number }>;
  startQueue: number;
  openCounters: number;
  avgServiceMinutes: number;
}

export interface ProjectedHour {
  hour: number;
  expectedArrivals: number;
  /** Queue length at the start of the hour. */
  projectedQueue: number;
  projectedWaitMinutes: number | null;
  countersNeeded: number;
}

/** Fluid queue model: Q(h+1) = max(0, Q(h) + arrivals(h) − capacity). */
export function projectQueue({ hours, startQueue, openCounters, avgServiceMinutes }: ProjectionInput): ProjectedHour[] {
  const capacityPerHour = (openCounters * 60) / avgServiceMinutes;
  let queue = startQueue;
  return hours.map(({ hour, expectedArrivals }) => {
    const row: ProjectedHour = {
      hour,
      expectedArrivals,
      projectedQueue: Math.round(queue),
      projectedWaitMinutes: estimateWaitMinutes({
        peopleAhead: Math.round(queue),
        openCounters,
        avgServiceMinutes,
      }),
      countersNeeded: Math.ceil((expectedArrivals * avgServiceMinutes) / (60 * TARGET_UTILISATION)),
    };
    queue = Math.max(0, queue + expectedArrivals - capacityPerHour);
    return row;
  });
}

export interface ServiceForecast {
  service: ServiceCode;
  confidence: 'normal' | 'low';
  /** Effective open counter capacity (primary + weighted backups). */
  openCounters: number;
  hours: ProjectedHour[];
}

export interface BranchForecast {
  generatedAt: number;
  confidence: 'normal' | 'low';
  services: ServiceForecast[];
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/** Forecast for the rest of today at one branch (R8.1–R8.3). */
export function forecastBranch(state: DemoState, branchId: string, now: number): BranchForecast {
  const branch = state.branches.find((b) => b.id === branchId);
  const today = localDateKey(now);
  const weekday = new Date(now).getDay();
  const hourNow = localHour(now);
  const dayStart = startOfLocalDay(now);
  const firstHour = Math.max(hourNow, BUSINESS_HOURS.first);
  const past = state.history.filter((r) => r.date !== today);

  const services = (branch?.services ?? []).map<ServiceForecast>((service) => {
    let { profile, days } = arrivalProfile(
      past.filter((r) => r.branchId === branchId && r.service === service),
      weekday,
    );
    let confidence: 'normal' | 'low' = 'normal';
    if (days < MIN_HISTORY_DAYS) {
      // R8.3: fall back to the network-wide profile, scaled per branch count.
      confidence = 'low';
      const network = arrivalProfile(past.filter((r) => r.service === service), weekday);
      const branchCount = Math.max(1, new Set(past.filter((r) => r.service === service).map((r) => r.branchId)).size);
      profile = Object.fromEntries(Object.entries(network.profile).map(([h, v]) => [h, v / branchCount]));
      days = network.days;
    }

    const todayByHour: Record<number, number> = {};
    for (const t of state.tickets) {
      if (t.branchId !== branchId || t.service !== service || t.createdAt < dayStart || t.createdAt > now) continue;
      const h = localHour(t.createdAt);
      todayByHour[h] = (todayByHour[h] ?? 0) + 1;
    }
    const ratio = todayRatio(profile, todayByHour, hourNow);
    const hours: Array<{ hour: number; expectedArrivals: number }> = [];
    for (let h = firstHour; h <= BUSINESS_HOURS.last; h += 1) {
      let expected = (profile[h] ?? 0) * ratio;
      if (h === hourNow) expected = Math.max(0, expected - (todayByHour[h] ?? 0));
      hours.push({ hour: h, expectedArrivals: round1(expected) });
    }
    const openCounters = serviceCapacity(state, branchId, service).effectiveCounters;
    return {
      service,
      confidence,
      openCounters,
      hours: projectQueue({
        hours,
        startQueue: waitingTickets(state, branchId, service).length,
        openCounters,
        avgServiceMinutes: averageServiceMinutes(state, branchId, service, now),
      }),
    };
  });

  return {
    generatedAt: now,
    confidence: services.some((s) => s.confidence === 'low') ? 'low' : 'normal',
    services,
  };
}
