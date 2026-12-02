import { serviceCapacity } from './metrics';
import { predictBranch, TARGET_UTILISATION, type ServicePrediction } from './prediction';
import { getService } from './services';
import type { Counter, DemoState, ServiceCode, StaffMember } from './types';
import { estimateWaitMinutes, PULSE_THRESHOLDS } from './wait-time';
import { isQualified, qualificationFor, staffAt, staffStatus } from './workforce';

/**
 * Operational recommendation engine (R9, decision D12). Pure and read-only:
 * it proposes counter changes, explains each one and estimates its effect.
 * Nothing changes until a branch manager approves (see recommendation-approval.ts).
 * Staff are only ever proposed for services they are known to be trained for.
 */

export const MAX_RECOMMENDATIONS = 5;
export const MAX_PER_SERVICE = 2;
/** Wait (minutes) the engine tries to stay under; the "busy" pulse threshold. */
export const TARGET_WAIT_MINUTES = PULSE_THRESHOLDS.busy;

export type RecommendationKind = 'open-counter' | 'add-capability' | 'reassign-counter' | 'call-in-staff';

export type RecommendationAction =
  | { type: 'open-counter'; counterId: string; staffId: string; service: ServiceCode }
  | { type: 'add-capability'; counterId: string; service: ServiceCode }
  | { type: 'reassign-counter'; counterId: string; service: ServiceCode };

/** 1 and 2: why a service needs help, in numbers. */
export interface ServiceNeed {
  service: ServiceCode;
  waiting: number;
  waitMinutes: number | null;
  serviceMinutes: number;
  effectiveCounters: number;
  nextHourArrivals: number;
  /** Counters needed: max of the forecast need and what keeps today's line under the target wait. */
  requiredCounters: number;
  /** requiredCounters − effectiveCounters; > 0 means insufficient eligible capacity. */
  gap: number;
  isHighWorkload: boolean;
}

export interface CapacityEffect {
  service: ServiceCode;
  waitBefore: number | null;
  waitAfter: number | null;
  utilizationBefore: number | null;
  utilizationAfter: number | null;
}

/** 6: estimated effect if approved, from the prediction engine's formulas. */
export interface RecommendationImpact {
  target: CapacityEffect;
  /** The service the counter currently serves, when it gives up capacity. */
  donor: CapacityEffect | null;
}

export interface Recommendation {
  id: string;
  priority: 1 | 2 | 3;
  kind: RecommendationKind;
  service: ServiceCode;
  message: string;
  counterId?: string;
  staffId?: string;
  /** null for advice that cannot be applied by the system (call in staff). */
  action: RecommendationAction | null;
  /** 5: plain-English reasons, in order. */
  reasons: string[];
  need: ServiceNeed;
  impact: RecommendationImpact | null;
}

type Context = {
  state: DemoState;
  branchId: string;
  share: number;
  predictions: Map<ServiceCode, ServicePrediction>;
  /** Effective counters per service after the recommendations chosen so far. */
  capacity: Map<ServiceCode, number>;
  usedCounters: Set<string>;
  usedStaff: Set<string>;
};

const round2 = (n: number): number => Math.round(n * 100) / 100;
const pct = (n: number | null): string => (n === null ? 'n/a' : `${Math.round(n * 100)}%`);

function nextHour(p: ServicePrediction | undefined) {
  return p?.intervals[1] ?? p?.intervals[0];
}

/** 1 + 2: high workload and missing eligible capacity for one service. */
export function assessService(p: ServicePrediction): ServiceNeed {
  const S = p.basis.serviceMinutes;
  const c = p.basis.effectiveCounters;
  const next = nextHour(p);
  const forecastNeed = Math.max(p.intervals[0]?.countersNeeded ?? 0, next?.countersNeeded ?? 0);
  const queueNeed = p.now.waiting > 0 ? Math.ceil((p.now.waiting * S) / TARGET_WAIT_MINUTES) : 0;
  const requiredCounters = Math.max(forecastNeed, queueNeed);
  const utilizations = [p.intervals[0]?.utilization, next?.utilization].filter((u): u is number => u != null);
  const wait = p.now.estimatedWaitMinutes;
  return {
    service: p.service,
    waiting: p.now.waiting,
    waitMinutes: wait,
    serviceMinutes: S,
    effectiveCounters: c,
    nextHourArrivals: next?.expectedArrivals ?? 0,
    requiredCounters,
    gap: round2(requiredCounters - c),
    isHighWorkload:
      (wait !== null && wait >= TARGET_WAIT_MINUTES) ||
      (p.now.waiting > 0 && c === 0) ||
      utilizations.some((u) => u >= TARGET_UTILISATION) ||
      ((next?.expectedArrivals ?? 0) > 0 && c === 0),
  };
}

function effect(ctx: Context, service: ServiceCode, before: number, after: number): CapacityEffect {
  const p = ctx.predictions.get(service);
  const S = p?.basis.serviceMinutes ?? 1;
  const waiting = p?.now.waiting ?? 0;
  const arrivals = nextHour(p)?.expectedArrivals ?? 0;
  const util = (c: number) => (c > 0 ? round2((arrivals * S) / (c * 60)) : null);
  return {
    service,
    // Same service minutes as the "wait now" figure, so before/after match the dashboard.
    waitBefore: estimateWaitMinutes({ peopleAhead: waiting, openCounters: before, avgServiceMinutes: p?.now.avgServiceMinutes ?? S }),
    waitAfter: estimateWaitMinutes({ peopleAhead: waiting, openCounters: after, avgServiceMinutes: p?.now.avgServiceMinutes ?? S }),
    utilizationBefore: util(before),
    utilizationAfter: util(after),
  };
}

/**
 * A donor service can spare `loss` counters if it then stays under the target
 * utilisation and wait. It may only drop to no capacity when it has no demand.
 */
function canSpare(ctx: Context, donor: ServiceCode, loss: number): boolean {
  const before = ctx.capacity.get(donor) ?? 0;
  const after = before - loss;
  const p = ctx.predictions.get(donor);
  if (after <= 0) return (p?.now.waiting ?? 0) === 0 && (nextHour(p)?.expectedArrivals ?? 0) < 1;
  const e = effect(ctx, donor, before, after);
  return (e.waitAfter ?? 0) < TARGET_WAIT_MINUTES && (e.utilizationAfter ?? 0) < TARGET_UTILISATION;
}

function byLabel<T extends { label: string }>(a: T, b: T): number {
  return a.label.localeCompare(b.label, undefined, { numeric: true });
}

type Candidate = { action: RecommendationAction; staff: StaffMember; counter: Counter; gain: number; donorLoss: number };

/** 3 + 4: trained staff and the least disruptive counter changes, best first. */
function candidates(ctx: Context, service: ServiceCode): Candidate[] {
  const { state, branchId, share } = ctx;
  const counters = state.counters.filter((c) => c.branchId === branchId && !ctx.usedCounters.has(c.id)).sort(byLabel);
  const freeStaff = state.staff
    .filter((s) => s.branchId === branchId && !ctx.usedStaff.has(s.id) && staffStatus(state, s) === 'available' && isQualified(s, service))
    .sort(byLabel);
  const out: Candidate[] = [];
  const closed = counters.filter((c) => !c.isOpen);
  closed.forEach((counter, i) => {
    const staff = freeStaff[i];
    if (staff) out.push({ action: { type: 'open-counter', counterId: counter.id, staffId: staff.id, service }, staff, counter, gain: 1, donorLoss: 0 });
  });
  for (const counter of counters.filter((c) => c.isOpen && c.service !== service)) {
    const staff = staffAt(state, counter);
    if (!staff || ctx.usedStaff.has(staff.id) || !isQualified(staff, service)) continue;
    if (!counter.capabilities.includes(service) && canSpare(ctx, counter.service, 0)) {
      out.push({ action: { type: 'add-capability', counterId: counter.id, service }, staff, counter, gain: share, donorLoss: 0 });
    } else if (!counter.currentTicketId && canSpare(ctx, counter.service, 1 - share)) {
      const gain = counter.capabilities.includes(service) ? 1 - share : 1;
      out.push({ action: { type: 'reassign-counter', counterId: counter.id, service }, staff, counter, gain, donorLoss: 1 - share });
    }
  }
  const rank = { 'open-counter': 0, 'add-capability': 1, 'reassign-counter': 2 } as const;
  return out.sort((a, b) => rank[a.action.type] - rank[b.action.type]);
}

function needReasons(ctx: Context, need: ServiceNeed): string[] {
  const name = getService(need.service).label;
  const cap = serviceCapacity(ctx.state, ctx.branchId, need.service);
  const now =
    need.effectiveCounters === 0
      ? `${name}: ${need.waiting} waiting and no counter can serve them.`
      : `${name}: ${need.waiting} waiting, about ${need.waitMinutes ?? 0} min for someone joining now (target under ${TARGET_WAIT_MINUTES} min).`;
  return [
    now,
    `Next hour: about ${need.nextHourArrivals} arrivals at ${need.serviceMinutes} min each. Keeping counters under ${Math.round(TARGET_UTILISATION * 100)}% busy and the wait under ${TARGET_WAIT_MINUTES} min needs ${need.requiredCounters} counters.`,
    `Eligible capacity: ${need.effectiveCounters} effective counter${need.effectiveCounters === 1 ? '' : 's'} (${cap.primaryCounters} primary + ${cap.backupCounters} backup at ${Math.round(ctx.share * 100)}%), ${need.gap} short.`,
  ];
}

function excludedStaff(ctx: Context, service: ServiceCode): string | null {
  const notes = ctx.state.staff
    .filter((s) => s.branchId === ctx.branchId && staffStatus(ctx.state, s) !== 'on-counter')
    .flatMap((s) => {
      if (s.onBreak) return [`${s.label} (on a break)`];
      const q = qualificationFor(s, service);
      if (q === 'unknown') return [`${s.label} (training not recorded)`];
      if (q === 'not-qualified') return [`${s.label} (not trained for ${getService(service).label})`];
      return [];
    });
  return notes.length > 0 ? `Not proposed: ${notes.join(', ')}.` : null;
}

function describe(ctx: Context, c: Candidate, need: ServiceNeed): { kind: RecommendationKind; message: string; why: string } {
  const name = getService(need.service).label;
  const donor = getService(c.counter.service).label;
  const donorUtil = pct(nextHour(ctx.predictions.get(c.counter.service))?.utilization ?? null);
  switch (c.action.type) {
    case 'open-counter':
      return {
        kind: 'open-counter',
        message: `Open ${c.counter.label} for ${name} with ${c.staff.label}.`,
        why: `${c.staff.label} is available and trained for ${name}; ${c.counter.label} is closed.`,
      };
    case 'add-capability':
      return {
        kind: 'add-capability',
        message: `Let ${c.counter.label} (${c.staff.label}) also take ${name} customers.`,
        why: `${c.staff.label} is trained for ${name}. ${donor} at ${c.counter.label} is ${donorUtil} busy next hour, so it has spare time; it stays the primary line.`,
      };
    case 'reassign-counter':
      return {
        kind: 'reassign-counter',
        message: `Switch ${c.counter.label} (${c.staff.label}) from ${donor} to ${name}.`,
        why: `${c.staff.label} is trained for ${name}. ${donor} can spare the counter: ${donorUtil} busy next hour, and ${c.counter.label} keeps ${donor} as a backup.`,
      };
  }
}

function priorityOf(need: ServiceNeed): 1 | 2 | 3 {
  if ((need.waitMinutes ?? 0) >= PULSE_THRESHOLDS.crowded || (need.waiting > 0 && need.effectiveCounters === 0)) return 1;
  return need.waitMinutes !== null && need.waitMinutes >= TARGET_WAIT_MINUTES ? 2 : 3;
}

function recommendForService(ctx: Context, need: ServiceNeed): Recommendation[] {
  const out: Recommendation[] = [];
  let remaining = need.gap;
  const excluded = excludedStaff(ctx, need.service);
  for (const c of candidates(ctx, need.service)) {
    if (remaining <= 0 || out.length >= MAX_PER_SERVICE) break;
    const before = ctx.capacity.get(need.service) ?? 0;
    const donorBefore = ctx.capacity.get(c.counter.service) ?? 0;
    const text = describe(ctx, c, need);
    out.push({
      id: `${c.action.type}:${need.service}:${c.counter.id}`,
      priority: priorityOf(need),
      kind: text.kind,
      service: need.service,
      message: text.message,
      counterId: c.counter.id,
      staffId: c.staff.id,
      action: c.action,
      reasons: [...needReasons(ctx, need), text.why, ...(excluded ? [excluded] : [])],
      need,
      impact: {
        target: effect(ctx, need.service, before, before + c.gain),
        donor: c.donorLoss > 0 ? effect(ctx, c.counter.service, donorBefore, donorBefore - c.donorLoss) : null,
      },
    });
    ctx.capacity.set(need.service, round2(before + c.gain));
    if (c.donorLoss > 0) ctx.capacity.set(c.counter.service, round2(donorBefore - c.donorLoss));
    ctx.usedCounters.add(c.counter.id);
    ctx.usedStaff.add(c.staff.id);
    remaining = round2(remaining - c.gain);
  }
  if (out.length === 0) {
    out.push({
      id: `call-in-staff:${need.service}`,
      priority: priorityOf(need),
      kind: 'call-in-staff',
      service: need.service,
      message: `No available staff trained for ${getService(need.service).label}. Consider calling in trained staff.`,
      action: null,
      reasons: [...needReasons(ctx, need), 'No closed counter with trained, available staff, and no open counter with trained staff that can spare time.', ...(excluded ? [excluded] : [])],
      need,
      impact: null,
    });
  }
  return out;
}

/** Recommendations for one branch now, most urgent first. Never changes state. */
export function recommendActions(state: DemoState, branchId: string, now: number): Recommendation[] {
  const prediction = predictBranch(state, branchId, now, 60);
  const ctx: Context = {
    state,
    branchId,
    share: state.settings.backupCapacityShare,
    predictions: new Map(prediction.services.map((p) => [p.service, p])),
    capacity: new Map(prediction.services.map((p) => [p.service, p.basis.effectiveCounters])),
    usedCounters: new Set(),
    usedStaff: new Set(),
  };
  const needs = prediction.services
    .map(assessService)
    .filter((n) => n.isHighWorkload && n.gap > 0)
    .sort((a, b) => priorityOf(a) - priorityOf(b) || b.gap - a.gap || (b.waitMinutes ?? 0) - (a.waitMinutes ?? 0));
  return needs.flatMap((n) => recommendForService(ctx, n)).slice(0, MAX_RECOMMENDATIONS);
}
