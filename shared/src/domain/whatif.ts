import { sampleServiceMinutes } from './demand';
import { fail } from './errors';
import { forecastArrivals } from './forecast';
import { createRandom, poisson, type Random } from './random';
import type { Recommendation } from './recommendations';
import { getService } from './services';
import { configuredServiceMinutes } from './settings';
import { BUSINESS_HOURS, MINUTE_MS } from './time';
import type { CallPolicy, DemoState, DomainFailure, ServiceCode, Ticket } from './types';
import { qualificationFor } from './workforce';

/**
 * What-if simulator (decision D13). Compares scenario A (the branch's current
 * counters and staff) with scenario B (a manager's proposed changes) by
 * playing the SAME simulated customers through both: in each run every
 * customer has the same arrival time, service and service duration in A and
 * in B, so any difference comes only from the counter allocation. Results
 * are averages over several seeded runs. Nothing here is a fixed or assumed
 * improvement: every number is measured from the simulated customers.
 * Nothing is changed in the branch; the simulator only reads state.
 */

export const WHATIF_HORIZONS = [60, 120, 180] as const;
export type WhatIfHorizon = (typeof WHATIF_HORIZONS)[number];
export const WHATIF_DEFAULT_RUNS = 30;
export const WHATIF_MAX_RUNS = 100;
/** After arrivals stop, the queue is played out for at most this long. */
export const WHATIF_MAX_OVERTIME_MINUTES = 480;
/** Queue length is sampled on this step for the timeline chart. */
export const WHATIF_SAMPLE_MINUTES = 5;
/** Hour used when the simulator is opened outside business hours (same as the traffic simulation). */
export const WHATIF_OFF_HOURS_START = 11;

export const WHATIF_DISCLAIMER =
  'Simulated with synthetic demo data and configured service times. These are model estimates for comparing options, not measured results or guarantees.';

/** One counter's set-up in a scenario. */
export interface CounterPlan {
  counterId: string;
  isOpen: boolean;
  service: ServiceCode;
  capabilities: ServiceCode[];
  staffId: string | null;
}

export interface WhatIfOptions {
  horizonMinutes?: WhatIfHorizon;
  runs?: number;
  seed?: number;
}

export interface WhatIfIssue {
  counterId: string | null;
  severity: 'error' | 'warning';
  message: string;
}

/** Averages over all runs for one scenario. */
export interface ScenarioMetrics {
  /** Mean wait (minutes) of customers who were served, from joining the line to being called. */
  avgWaitMinutes: number;
  /** Mean of each run's 90th-percentile wait. */
  p90WaitMinutes: number;
  maxWaitMinutes: number;
  /** Minutes from now until the last customer in the stream is finished; null when some customers can never be served. */
  clearanceMinutes: number | null;
  /** Customers finished within the horizon. */
  servedInHorizon: number;
  /** Customers finished per hour within the horizon. */
  throughputPerHour: number;
  /** Customers no open counter in this scenario can serve. */
  unserved: number;
  /** Busy minutes ÷ (open counters × horizon), within the horizon. 0 to 1; null when no counter is open. */
  utilization: number | null;
  openCounters: number;
}

export interface CounterWorkload {
  counterId: string;
  label: string;
  staffLabel: string | null;
  isOpen: boolean;
  service: ServiceCode;
  /** Customers this counter finished within the horizon (mean over runs). */
  served: number;
  /** Busy minutes within the horizon by service (mean over runs). */
  busyMinutesByService: Partial<Record<ServiceCode, number>>;
  utilization: number | null;
}

export interface ServiceOutcome {
  service: ServiceCode;
  customers: number;
  avgWaitMinutes: number | null;
  unserved: number;
}

export interface ScenarioResult {
  metrics: ScenarioMetrics;
  counters: CounterWorkload[];
  services: ServiceOutcome[];
  /** Mean customers waiting at each sample time (every WHATIF_SAMPLE_MINUTES from 0 to the horizon). */
  queueTimeline: number[];
}

export interface WhatIfResult {
  branchId: string;
  generatedAt: number;
  /** Clock time the simulated window starts, e.g. "10:05". */
  startsAt: string;
  offHours: boolean;
  horizonMinutes: WhatIfHorizon;
  runs: number;
  seed: number;
  /** Mean simulated customers per run (already waiting + new arrivals). */
  customersPerRun: number;
  alreadyWaiting: number;
  expectedArrivals: Partial<Record<ServiceCode, number>>;
  changes: string[];
  a: ScenarioResult;
  b: ScenarioResult;
  /** Runs in which B's average wait was lower / higher than A's. */
  bWaitLowerRuns: number;
  bWaitHigherRuns: number;
  summary: string[];
  assumptions: string[];
  warnings: WhatIfIssue[];
  disclaimer: string;
}

// ---------- Plans ----------

/** Scenario A: the branch's counters exactly as they are now. */
export function currentPlan(state: DemoState, branchId: string): CounterPlan[] {
  return state.counters
    .filter((c) => c.branchId === branchId)
    .map((c) => ({ counterId: c.id, isOpen: c.isOpen, service: c.service, capabilities: [...c.capabilities], staffId: c.staffId }));
}

/**
 * A starting point for scenario B: the current plan with every approvable
 * recommendation applied, exactly as approval would apply it. Staff are only
 * ever placed here by the recommendation engine, which proposes trained staff only.
 */
export function planFromRecommendations(plan: CounterPlan[], recommendations: Recommendation[]): CounterPlan[] {
  const next = plan.map((p) => ({ ...p, capabilities: [...p.capabilities] }));
  for (const { action } of recommendations) {
    const counter = action && next.find((p) => p.counterId === action.counterId);
    if (!action || !counter) continue;
    if (action.type === 'open-counter') {
      Object.assign(counter, { isOpen: true, service: action.service, capabilities: [action.service], staffId: action.staffId });
    } else if (action.type === 'add-capability') {
      if (!counter.capabilities.includes(action.service)) counter.capabilities.push(action.service);
    } else {
      counter.service = action.service;
      if (!counter.capabilities.includes(action.service)) counter.capabilities.unshift(action.service);
    }
  }
  return next;
}

/**
 * Checks a proposed plan. Errors stop the simulation; warnings are shown with
 * the result. Training follows decision D12: a teller known not to be trained
 * for a service is an error; unknown training is a warning, and the plan is
 * never applied automatically.
 */
export function validatePlan(state: DemoState, branchId: string, plan: CounterPlan[]): WhatIfIssue[] {
  const issues: WhatIfIssue[] = [];
  const branch = state.branches.find((b) => b.id === branchId);
  if (!branch) return [{ counterId: null, severity: 'error', message: 'Branch not found.' }];
  const counters = state.counters.filter((c) => c.branchId === branchId);
  const ids = new Set(plan.map((p) => p.counterId));
  if (ids.size !== plan.length || counters.some((c) => !ids.has(c.id)) || plan.some((p) => !counters.some((c) => c.id === p.counterId))) {
    issues.push({ counterId: null, severity: 'error', message: 'The plan must list each of this branch’s counters once.' });
    return issues;
  }
  const seated = new Map<string, string>();
  for (const p of plan) {
    const label = counters.find((c) => c.id === p.counterId)?.label ?? p.counterId;
    const offered = [p.service, ...p.capabilities].every((s) => branch.services.includes(s));
    if (!offered) issues.push({ counterId: p.counterId, severity: 'error', message: `${label}: a service is not offered at this branch.` });
    if (!p.capabilities.includes(p.service)) issues.push({ counterId: p.counterId, severity: 'error', message: `${label}: the primary service must be one of the counter’s services.` });
    if (!p.isOpen) continue;
    if (!p.staffId) {
      issues.push({ counterId: p.counterId, severity: 'error', message: `${label}: an open counter needs a teller.` });
      continue;
    }
    const staff = state.staff.find((s) => s.id === p.staffId && s.branchId === branchId);
    if (!staff) {
      issues.push({ counterId: p.counterId, severity: 'error', message: `${label}: staff member not found at this branch.` });
      continue;
    }
    const other = seated.get(staff.id);
    if (other) issues.push({ counterId: p.counterId, severity: 'error', message: `${staff.label} cannot be at ${other} and ${label} at once.` });
    seated.set(staff.id, label);
    if (staff.onBreak) issues.push({ counterId: p.counterId, severity: 'error', message: `${label}: ${staff.label} is on a break.` });
    for (const service of p.capabilities) {
      const q = qualificationFor(staff, service);
      if (q === 'not-qualified') {
        issues.push({ counterId: p.counterId, severity: 'error', message: `${label}: ${staff.label} is not trained for ${getService(service).label}.` });
      } else if (q === 'unknown') {
        issues.push({
          counterId: p.counterId,
          severity: 'warning',
          message: `${label}: ${staff.label}’s training is not recorded, so this cannot be recommended for ${getService(service).label}. Simulated for comparison only.`,
        });
      }
    }
  }
  return issues;
}

/** Plain-language list of what B changes compared with A. */
export function describeChanges(state: DemoState, a: CounterPlan[], b: CounterPlan[]): string[] {
  const out: string[] = [];
  const staffLabel = (id: string | null) => (id ? (state.staff.find((s) => s.id === id)?.label ?? id) : 'no one');
  const names = (list: ServiceCode[]) => list.map((s) => getService(s).label).join(', ');
  for (const pb of b) {
    const pa = a.find((p) => p.counterId === pb.counterId);
    const label = state.counters.find((c) => c.id === pb.counterId)?.label ?? pb.counterId;
    if (!pa) continue;
    if (!pa.isOpen && pb.isOpen) {
      out.push(`${label}: open with ${staffLabel(pb.staffId)}, serving ${names(pb.capabilities)}.`);
      continue;
    }
    if (pa.isOpen && !pb.isOpen) {
      out.push(`${label}: close.`);
      continue;
    }
    if (!pb.isOpen) continue;
    if (pa.staffId !== pb.staffId) out.push(`${label}: seat ${staffLabel(pb.staffId)} instead of ${staffLabel(pa.staffId)}.`);
    if (pa.service !== pb.service) out.push(`${label}: switch primary service from ${getService(pa.service).label} to ${getService(pb.service).label}.`);
    const added = pb.capabilities.filter((s) => !pa.capabilities.includes(s));
    const removed = pa.capabilities.filter((s) => !pb.capabilities.includes(s));
    if (added.length) out.push(`${label}: also serve ${names(added)}.`);
    if (removed.length) out.push(`${label}: stop serving ${names(removed)}.`);
  }
  return out;
}

// ---------- Customer stream ----------

/** One simulated customer. Times are minutes from the start of the window (negative: already waiting). */
export interface SimCustomer {
  id: string;
  service: ServiceCode;
  arrival: number;
  serviceMinutes: number;
}

/** A customer already at a counter: the counter stays busy for `remaining` minutes in both scenarios. */
export interface InService {
  counterId: string;
  remaining: number;
}

export interface CustomerStream {
  customers: SimCustomer[];
  inService: InService[];
}

export interface StreamInput {
  /** Waiting tickets: service and minutes already waited. */
  waiting: Array<{ id: string; service: ServiceCode; waitedMinutes: number }>;
  serving: Array<{ counterId: string; service: ServiceCode; elapsedMinutes: number }>;
  /** Expected arrivals per hour for each service, for each minute of the window (index = minute). */
  ratePerMinute: (service: ServiceCode, minute: number) => number;
  services: ServiceCode[];
  serviceMinutes: (service: ServiceCode) => number;
  horizonMinutes: number;
}

/**
 * Draws one run's customers. Everything random about a customer (arrival
 * time, service, duration) is decided here, once, so A and B see the same
 * stream. Arrivals follow a Poisson process at the forecast rate; durations
 * are log-normal around the configured service time.
 */
export function generateStream(input: StreamInput, random: Random): CustomerStream {
  const customers: SimCustomer[] = input.waiting.map((w) => ({
    id: w.id,
    service: w.service,
    arrival: -w.waitedMinutes,
    serviceMinutes: sampleServiceMinutes(random, input.serviceMinutes(w.service)),
  }));
  const inService = input.serving.map((s) => ({
    counterId: s.counterId,
    remaining: Math.max(0.5, sampleServiceMinutes(random, input.serviceMinutes(s.service)) - s.elapsedMinutes),
  }));
  for (const service of input.services) {
    for (let minute = 0; minute < input.horizonMinutes; minute += 1) {
      const count = poisson(random, input.ratePerMinute(service, minute) / 60);
      for (let i = 0; i < count; i += 1) {
        customers.push({
          id: `${service}-${minute}-${i}`,
          service,
          arrival: minute + random(),
          serviceMinutes: sampleServiceMinutes(random, input.serviceMinutes(service)),
        });
      }
    }
  }
  customers.sort((x, y) => x.arrival - y.arrival || (x.id < y.id ? -1 : 1));
  return { customers, inService };
}

// ---------- Discrete-event simulation of one scenario ----------

export interface RunOutcome {
  /** Wait per served customer, by customer id. */
  waits: Map<string, number>;
  finishes: Map<string, number>;
  unserved: SimCustomer[];
  /** Busy minutes within the horizon, by counter and service. */
  busy: Map<string, Partial<Record<ServiceCode, number>>>;
  servedByCounter: Map<string, number>;
  queueSamples: number[];
  lastFinish: number;
}

interface SimCounter {
  plan: CounterPlan;
  freeAt: number;
}

/**
 * Plays a customer stream through one plan. Counters are visited in plan
 * order; when a counter is free it calls the next customer by the branch's
 * call policy (the same rule as the live queue): primary-first serves its
 * primary line before backup lines, longest-wait takes whoever has waited
 * longest among the services it handles.
 */
export function runScenario(
  plan: CounterPlan[],
  stream: CustomerStream,
  policy: CallPolicy,
  horizonMinutes: number,
): RunOutcome {
  const counters: SimCounter[] = plan.map((p) => ({
    plan: p,
    freeAt: stream.inService.find((s) => s.counterId === p.counterId)?.remaining ?? 0,
  }));
  const open = counters.filter((c) => c.plan.isOpen);
  const servable = new Set(open.flatMap((c) => c.plan.capabilities));
  const unserved = stream.customers.filter((c) => !servable.has(c.service));
  const pending = stream.customers.filter((c) => servable.has(c.service));
  const waiting: SimCustomer[] = [];
  const waits = new Map<string, number>();
  const finishes = new Map<string, number>();
  const busy = new Map<string, Partial<Record<ServiceCode, number>>>();
  const servedByCounter = new Map<string, number>();
  let next = 0;
  let lastFinish = 0;

  const take = (counter: SimCounter, t: number, services: ServiceCode[]): boolean => {
    let best = -1;
    for (let i = 0; i < waiting.length; i += 1) {
      const c = waiting[i];
      if (c && services.includes(c.service) && (best < 0 || c.arrival < (waiting[best]?.arrival ?? Infinity))) best = i;
    }
    if (best < 0) return false;
    const [customer] = waiting.splice(best, 1);
    if (!customer) return false;
    const end = t + customer.serviceMinutes;
    waits.set(customer.id, t - customer.arrival);
    finishes.set(customer.id, end);
    lastFinish = Math.max(lastFinish, end);
    counter.freeAt = end;
    const inHorizon = Math.max(0, Math.min(end, horizonMinutes) - t);
    const byService = busy.get(counter.plan.counterId) ?? {};
    byService[customer.service] = (byService[customer.service] ?? 0) + inHorizon;
    busy.set(counter.plan.counterId, byService);
    if (end <= horizonMinutes) servedByCounter.set(counter.plan.counterId, (servedByCounter.get(counter.plan.counterId) ?? 0) + 1);
    return true;
  };

  const dispatch = (t: number) => {
    const idle = open.filter((c) => c.freeAt <= t);
    if (policy === 'primary-first') {
      for (const c of idle) take(c, t, [c.plan.service]);
      for (const c of idle) if (c.freeAt <= t) take(c, t, c.plan.capabilities);
    } else {
      for (const c of idle) take(c, t, c.plan.capabilities);
    }
  };

  const queueSamples: number[] = [];
  let sampleAt = 0;
  const end = horizonMinutes + WHATIF_MAX_OVERTIME_MINUTES;
  let t = Math.min(0, pending[0]?.arrival ?? 0);
  for (;;) {
    while (next < pending.length && (pending[next]?.arrival ?? Infinity) <= t) waiting.push(pending[next++] as SimCustomer);
    dispatch(t);
    const nextArrival = pending[next]?.arrival ?? Infinity;
    const nextFree = Math.min(...open.map((c) => (c.freeAt > t ? c.freeAt : Infinity)));
    const nextEvent = Math.min(nextArrival, waiting.length ? nextFree : nextArrival);
    // Queue length after the events at time t holds until the next event.
    while (sampleAt <= horizonMinutes && sampleAt < Math.min(nextEvent, Infinity) && sampleAt >= t) {
      queueSamples.push(waiting.length + unserved.filter((u) => u.arrival <= sampleAt).length);
      sampleAt += WHATIF_SAMPLE_MINUTES;
    }
    if (!Number.isFinite(nextEvent) || nextEvent > end) break;
    t = nextEvent;
  }
  while (sampleAt <= horizonMinutes) {
    queueSamples.push(waiting.length + unserved.filter((u) => u.arrival <= sampleAt).length);
    sampleAt += WHATIF_SAMPLE_MINUTES;
  }
  // Anyone still waiting when play-out stops counts as unserved.
  return { waits, finishes, unserved: [...unserved, ...waiting], busy, servedByCounter, queueSamples, lastFinish };
}

// ---------- Comparison ----------

const round1 = (n: number) => Math.round(n * 10) / 10;
const round2 = (n: number) => Math.round(n * 100) / 100;
const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((x, y) => x - y);
  return sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)] ?? 0;
}

function clock(minuteOfDay: number): string {
  const h = Math.floor(minuteOfDay / 60) % 24;
  const m = Math.floor(minuteOfDay % 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

interface Collected {
  outcomes: RunOutcome[];
  streams: CustomerStream[];
}

function summarise(state: DemoState, plan: CounterPlan[], c: Collected, horizon: number, services: ServiceCode[]): ScenarioResult {
  const runs = c.outcomes.length;
  const openPlans = plan.filter((p) => p.isOpen);
  const perRun = c.outcomes.map((o) => {
    const waits = [...o.waits.values()];
    const servedInHorizon = [...o.finishes.values()].filter((f) => f <= horizon).length;
    const busyTotal = openPlans.reduce(
      (s, p) => s + Object.values(o.busy.get(p.counterId) ?? {}).reduce((x, y) => x + (y ?? 0), 0),
      0,
    );
    return {
      avgWait: mean(waits),
      p90: percentile(waits, 0.9),
      max: waits.length ? Math.max(...waits) : 0,
      clearance: o.unserved.length ? null : o.lastFinish,
      servedInHorizon,
      unserved: o.unserved.length,
      utilization: openPlans.length ? busyTotal / (openPlans.length * horizon) : null,
    };
  });
  const clearances = perRun.map((r) => r.clearance);
  const metrics: ScenarioMetrics = {
    avgWaitMinutes: round1(mean(perRun.map((r) => r.avgWait))),
    p90WaitMinutes: round1(mean(perRun.map((r) => r.p90))),
    maxWaitMinutes: round1(Math.max(0, ...perRun.map((r) => r.max))),
    clearanceMinutes: clearances.some((x) => x === null) ? null : round1(mean(clearances as number[])),
    servedInHorizon: round1(mean(perRun.map((r) => r.servedInHorizon))),
    throughputPerHour: round1(mean(perRun.map((r) => r.servedInHorizon)) / (horizon / 60)),
    unserved: round1(mean(perRun.map((r) => r.unserved))),
    utilization: openPlans.length ? round2(mean(perRun.map((r) => r.utilization ?? 0))) : null,
    openCounters: openPlans.length,
  };

  const counters: CounterWorkload[] = plan.map((p) => {
    const counter = state.counters.find((x) => x.id === p.counterId);
    const busyMinutesByService: Partial<Record<ServiceCode, number>> = {};
    let total = 0;
    for (const o of c.outcomes) {
      for (const [s, m] of Object.entries(o.busy.get(p.counterId) ?? {}) as Array<[ServiceCode, number]>) {
        busyMinutesByService[s] = (busyMinutesByService[s] ?? 0) + m / runs;
        total += m / runs;
      }
    }
    for (const s of Object.keys(busyMinutesByService) as ServiceCode[]) busyMinutesByService[s] = round1(busyMinutesByService[s] ?? 0);
    return {
      counterId: p.counterId,
      label: counter?.label ?? p.counterId,
      staffLabel: p.staffId ? (state.staff.find((s) => s.id === p.staffId)?.label ?? null) : null,
      isOpen: p.isOpen,
      service: p.service,
      served: round1(mean(c.outcomes.map((o) => o.servedByCounter.get(p.counterId) ?? 0))),
      busyMinutesByService,
      utilization: p.isOpen ? round2(total / horizon) : null,
    };
  });

  const serviceOutcomes: ServiceOutcome[] = services.map((service) => {
    const waitsPerRun: number[] = [];
    let customers = 0;
    let unserved = 0;
    c.outcomes.forEach((o, i) => {
      const list = (c.streams[i]?.customers ?? []).filter((x) => x.service === service);
      customers += list.length / runs;
      unserved += o.unserved.filter((u) => u.service === service).length / runs;
      const w = list.map((x) => o.waits.get(x.id)).filter((x): x is number => x !== undefined);
      if (w.length) waitsPerRun.push(mean(w));
    });
    return {
      service,
      customers: round1(customers),
      avgWaitMinutes: waitsPerRun.length ? round1(mean(waitsPerRun)) : null,
      unserved: round1(unserved),
    };
  });

  const samples = Math.floor(horizon / WHATIF_SAMPLE_MINUTES) + 1;
  const queueTimeline = Array.from({ length: samples }, (_, i) => round1(mean(c.outcomes.map((o) => o.queueSamples[i] ?? 0))));
  return { metrics, counters, services: serviceOutcomes, queueTimeline };
}

function minutes(n: number): string {
  if (n < 60) return `${round1(n)} min`;
  const h = Math.floor(n / 60);
  return `${h} h ${Math.round(n - h * 60)} min`;
}

/** Plain-language summary built only from the measured results. */
export function summariseDifference(r: Pick<WhatIfResult, 'a' | 'b' | 'runs' | 'bWaitLowerRuns' | 'horizonMinutes'>): string[] {
  const { a, b } = r;
  const out: string[] = [];
  const dWait = round1(b.metrics.avgWaitMinutes - a.metrics.avgWaitMinutes);
  if (dWait === 0) out.push(`Average wait is about the same in both scenarios (${a.metrics.avgWaitMinutes} min).`);
  else
    out.push(
      `Average wait is ${Math.abs(dWait)} min ${dWait < 0 ? 'shorter' : 'longer'} in B (${a.metrics.avgWaitMinutes} → ${b.metrics.avgWaitMinutes} min). B had the lower average wait in ${r.bWaitLowerRuns} of ${r.runs} runs.`,
    );
  const ca = a.metrics.clearanceMinutes;
  const cb = b.metrics.clearanceMinutes;
  if (ca !== null && cb !== null) {
    const d = round1(cb - ca);
    out.push(d === 0 ? `Everyone is served at about the same time in both (${minutes(ca)}).` : `The last customer is finished ${minutes(Math.abs(d))} ${d < 0 ? 'sooner' : 'later'} in B (${minutes(ca)} → ${minutes(cb)}).`);
  } else {
    const missing = (x: ScenarioResult) =>
      x.services.filter((s) => s.unserved > 0).map((s) => getService(s.service).label).join(', ') || 'some services';
    if (ca === null && cb !== null) {
      out.push(`In A, ${a.metrics.unserved} customers per run (${missing(a)}) are not served by any open counter; in B everyone is served within ${minutes(cb)}.`);
    } else if (ca !== null && cb === null) {
      out.push(`In B, ${b.metrics.unserved} customers per run (${missing(b)}) are not served by any open counter; in A everyone is served within ${minutes(ca)}.`);
    } else {
      out.push(`In both scenarios some customers are not served by any open counter: ${a.metrics.unserved} per run in A (${missing(a)}), ${b.metrics.unserved} in B (${missing(b)}). Open a counter for that service to clear the line.`);
    }
  }
  const dThroughput = round1(b.metrics.throughputPerHour - a.metrics.throughputPerHour);
  if (dThroughput !== 0)
    out.push(`B finishes ${Math.abs(dThroughput)} ${dThroughput > 0 ? 'more' : 'fewer'} customers per hour within the ${r.horizonMinutes}-minute window (${a.metrics.throughputPerHour} → ${b.metrics.throughputPerHour}).`);
  if (a.metrics.utilization !== null && b.metrics.utilization !== null && a.metrics.openCounters !== b.metrics.openCounters)
    out.push(
      `B uses ${b.metrics.openCounters} open counters instead of ${a.metrics.openCounters}; average counter utilisation is ${Math.round(a.metrics.utilization * 100)}% → ${Math.round(b.metrics.utilization * 100)}%.`,
    );
  return out;
}

export const WHATIF_ASSUMPTIONS: readonly string[] = [
  'Both scenarios are played with exactly the same simulated customers in each run: the same arrival times, services and service durations. Only the counters and staff differ.',
  'New arrivals follow a Poisson process at the prediction engine’s forecast rate for each service and hour (synthetic history, adjusted by how busy today has been). Arrivals stop at the end of the window or at closing time, then the remaining line is served.',
  'Customers already waiting are included, with the time they have already waited. Customers already at a counter finish there first and are not counted in the results.',
  'Service time per customer varies randomly around the configured duration for that service (log-normal, the same model as the demo data).',
  'Counters call the next customer by the branch’s call policy, as the live queue does. A counter gives its full time to whichever customer it calls; backup services are not capped at a share.',
  'No breaks, no no-shows, no transfers and no tellers switching mid-window. Every teller works at the configured speed.',
  'Results are averages over several runs with fixed random seeds, so the same inputs always give the same numbers.',
  'Utilisation is busy time divided by open counters × window length, within the window only.',
  'Customers whose service no open counter handles are counted as not served; they stay in the waiting line on the chart.',
];

/**
 * Runs the comparison. Returns a failure when scenario B has errors (for
 * example a teller known not to be trained for a service).
 */
export function simulateWhatIf(
  state: DemoState,
  branchId: string,
  planB: CounterPlan[],
  now: number,
  options: WhatIfOptions = {},
): { ok: true; value: WhatIfResult } | DomainFailure {
  const branch = state.branches.find((b) => b.id === branchId);
  if (!branch) return fail('NOT_FOUND', 'Branch not found.');
  const horizon: WhatIfHorizon = options.horizonMinutes ?? 120;
  if (!WHATIF_HORIZONS.includes(horizon)) return fail('VALIDATION_FAILED', 'Window must be 60, 120 or 180 minutes.');
  const runs = options.runs ?? WHATIF_DEFAULT_RUNS;
  if (!Number.isInteger(runs) || runs < 1 || runs > WHATIF_MAX_RUNS) return fail('VALIDATION_FAILED', `Runs must be 1 to ${WHATIF_MAX_RUNS}.`);
  const seed = options.seed ?? 2026;

  const issues = validatePlan(state, branchId, planB);
  const errors = issues.filter((i) => i.severity === 'error');
  if (errors.length) return fail(errors.some((e) => e.message.includes('not trained')) ? 'NOT_QUALIFIED' : 'VALIDATION_FAILED', errors.map((e) => e.message).join(' '));
  const planA = currentPlan(state, branchId);

  // Window start: now during business hours, otherwise 11:00 (as the traffic simulation does).
  const d = new Date(now);
  const nowMinute = d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60;
  const offHours = d.getHours() < BUSINESS_HOURS.first || d.getHours() > BUSINESS_HOURS.last;
  const startMinute = offHours ? WHATIF_OFF_HOURS_START * 60 : nowMinute;
  const closeMinute = (BUSINESS_HOURS.last + 1) * 60;

  const forecasts = new Map(branch.services.map((s) => [s, forecastArrivals(state, branchId, s, now)]));
  const ratePerMinute = (service: ServiceCode, minute: number): number => {
    const at = startMinute + minute;
    if (at >= closeMinute) return 0;
    const f = forecasts.get(service);
    if (!f) return 0;
    const hour = Math.floor(at / 60);
    return (f.profile[hour] ?? 0) * (offHours ? 1 : f.today.ratio);
  };
  const expectedArrivals: Partial<Record<ServiceCode, number>> = {};
  for (const s of branch.services) {
    let total = 0;
    for (let m = 0; m < horizon; m += 1) total += ratePerMinute(s, m) / 60;
    expectedArrivals[s] = round1(total);
  }

  const tickets = state.tickets.filter((t) => t.branchId === branchId);
  const minutesSince = (t: number) => Math.max(0, (now - t) / MINUTE_MS);
  const input: StreamInput = {
    waiting: tickets.filter((t) => t.status === 'waiting').map((t: Ticket) => ({ id: t.id, service: t.service, waitedMinutes: minutesSince(t.createdAt) })),
    serving: tickets
      .filter((t) => t.status === 'serving' && t.counterId)
      .map((t) => ({ counterId: t.counterId as string, service: t.service, elapsedMinutes: minutesSince(t.calledAt ?? now) })),
    ratePerMinute,
    services: branch.services,
    serviceMinutes: (s) => configuredServiceMinutes(state, branchId, s),
    horizonMinutes: horizon,
  };

  const policy = state.settings.callPolicy;
  const A: Collected = { outcomes: [], streams: [] };
  const B: Collected = { outcomes: [], streams: [] };
  let lower = 0;
  let higher = 0;
  for (let i = 0; i < runs; i += 1) {
    const stream = generateStream(input, createRandom(seed + i * 7919));
    const oa = runScenario(planA, stream, policy, horizon);
    const ob = runScenario(planB, stream, policy, horizon);
    A.outcomes.push(oa);
    A.streams.push(stream);
    B.outcomes.push(ob);
    B.streams.push(stream);
    const wa = mean([...oa.waits.values()]);
    const wb = mean([...ob.waits.values()]);
    if (wb < wa - 0.05) lower += 1;
    else if (wb > wa + 0.05) higher += 1;
  }

  const a = summarise(state, planA, A, horizon, branch.services);
  const b = summarise(state, planB, B, horizon, branch.services);
  const partial = { a, b, runs, bWaitLowerRuns: lower, horizonMinutes: horizon };
  const assumptions = [...WHATIF_ASSUMPTIONS];
  if (offHours) assumptions.unshift('The branch is closed right now, so the window is simulated as if it started at 11:00 with usual demand.');
  return {
    ok: true,
    value: {
      branchId,
      generatedAt: now,
      startsAt: clock(startMinute),
      offHours,
      horizonMinutes: horizon,
      runs,
      seed,
      customersPerRun: round1(mean(A.streams.map((s) => s.customers.length))),
      alreadyWaiting: input.waiting.length,
      expectedArrivals,
      changes: describeChanges(state, planA, planB),
      a,
      b,
      bWaitLowerRuns: lower,
      bWaitHigherRuns: higher,
      summary: summariseDifference(partial),
      assumptions,
      warnings: issues.filter((i) => i.severity === 'warning'),
      disclaimer: WHATIF_DISCLAIMER,
    },
  };
}
