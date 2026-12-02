import { waitingTickets } from './queue';
import { configuredServiceMinutes } from './settings';
import { businessHourList, localHour, MINUTE_MS, startOfLocalDay } from './time';
import { estimateWaitMinutes, pulseLevelFor } from './wait-time';
import type { DemoState, PulseLevel, ServiceCode, Ticket } from './types';

/** Window and minimum sample size for the rolling service-time average (design.md 7). */
export const ROLLING_WINDOW_MINUTES = 120;
export const ROLLING_MIN_SAMPLES = 5;

/**
 * Average minutes per customer for a service at a branch: the mean of
 * tickets completed in the last 2 hours when there are at least 5, otherwise
 * the configured duration (branch override or network setting).
 */
export function averageServiceMinutes(state: DemoState, branchId: string, service: ServiceCode, now: number): number {
  const since = now - ROLLING_WINDOW_MINUTES * MINUTE_MS;
  const samples = state.tickets
    .filter(
      (t) =>
        t.branchId === branchId &&
        t.service === service &&
        t.status === 'served' &&
        t.calledAt !== null &&
        t.completedAt !== null &&
        t.completedAt >= since &&
        t.completedAt <= now,
    )
    .map((t) => ((t.completedAt ?? 0) - (t.calledAt ?? 0)) / MINUTE_MS);
  if (samples.length < ROLLING_MIN_SAMPLES) return configuredServiceMinutes(state, branchId, service);
  const mean = samples.reduce((a, b) => a + b, 0) / samples.length;
  return Math.max(1, Math.round(mean * 10) / 10);
}

export interface ServiceCapacity {
  /** Open counters whose primary service is this one. */
  primaryCounters: number;
  /** Open counters that can also handle this service as a backup. */
  backupCounters: number;
  /** primary + backup × backupCapacityShare; used for wait estimates. */
  effectiveCounters: number;
}

/** How much open counter capacity a service has (design.md section 7). */
export function serviceCapacity(state: DemoState, branchId: string, service: ServiceCode): ServiceCapacity {
  const open = state.counters.filter((c) => c.branchId === branchId && c.isOpen);
  const primaryCounters = open.filter((c) => c.service === service).length;
  const backupCounters = open.filter((c) => c.service !== service && c.capabilities.includes(service)).length;
  const effective = primaryCounters + backupCounters * state.settings.backupCapacityShare;
  return { primaryCounters, backupCounters, effectiveCounters: Math.round(effective * 100) / 100 };
}

export interface ServicePulse extends ServiceCapacity {
  service: ServiceCode;
  waiting: number;
  /** Same as primaryCounters; kept for the API contract. */
  openCounters: number;
  avgServiceMinutes: number;
  estimatedWaitMinutes: number | null;
  level: PulseLevel;
}

export interface BranchPulse {
  branchId: string;
  totalWaiting: number;
  openCounters: number;
  /** Longest estimated wait across the branch's open services. */
  maxWaitMinutes: number | null;
  level: PulseLevel;
  services: ServicePulse[];
}

export function servicePulse(state: DemoState, branchId: string, service: ServiceCode, now: number): ServicePulse {
  const waiting = waitingTickets(state, branchId, service).length;
  const capacity = serviceCapacity(state, branchId, service);
  const avg = averageServiceMinutes(state, branchId, service, now);
  const estimatedWaitMinutes = estimateWaitMinutes({
    peopleAhead: waiting,
    openCounters: capacity.effectiveCounters,
    avgServiceMinutes: avg,
  });
  return {
    service,
    waiting,
    openCounters: capacity.primaryCounters,
    ...capacity,
    avgServiceMinutes: avg,
    estimatedWaitMinutes,
    level: pulseLevelFor(estimatedWaitMinutes),
  };
}

const LEVEL_RANK: Record<PulseLevel, number> = { closed: 0, calm: 1, busy: 2, crowded: 3 };

export function branchPulse(state: DemoState, branchId: string, now: number): BranchPulse {
  const branch = state.branches.find((b) => b.id === branchId);
  const services = (branch?.services ?? []).map((s) => servicePulse(state, branchId, s, now));
  const waits = services.map((s) => s.estimatedWaitMinutes).filter((w): w is number => w !== null);
  const maxWaitMinutes = waits.length > 0 ? Math.max(...waits) : null;
  // Worst open service sets the level; a line with customers but no counter
  // makes the branch at least busy (design.md 7).
  let level: PulseLevel = pulseLevelFor(maxWaitMinutes);
  if (services.some((s) => s.waiting > 0 && s.effectiveCounters === 0) && LEVEL_RANK[level] < LEVEL_RANK.busy) {
    level = 'busy';
  }
  return {
    branchId,
    totalWaiting: services.reduce((sum, s) => sum + s.waiting, 0),
    openCounters: state.counters.filter((c) => c.branchId === branchId && c.isOpen).length,
    maxWaitMinutes,
    level,
    services,
  };
}

export interface TicketPosition {
  /** 1-based position in line, or null when the ticket is not waiting. */
  position: number | null;
  estimatedWaitMinutes: number | null;
}

export function ticketPosition(state: DemoState, ticket: Ticket, now: number): TicketPosition {
  if (ticket.status !== 'waiting') return { position: null, estimatedWaitMinutes: null };
  const line = waitingTickets(state, ticket.branchId, ticket.service);
  const index = line.findIndex((t) => t.id === ticket.id);
  const pulse = servicePulse(state, ticket.branchId, ticket.service, now);
  return {
    position: index + 1,
    estimatedWaitMinutes: estimateWaitMinutes({
      peopleAhead: index,
      openCounters: pulse.effectiveCounters,
      avgServiceMinutes: pulse.avgServiceMinutes,
    }),
  };
}

export interface HourlyCount {
  hour: number;
  served: number;
  arrivals: number;
}

export interface BranchMetrics {
  servedToday: number;
  noShowsToday: number;
  avgWaitMinutes: number | null;
  avgServiceMinutes: number | null;
  hourly: HourlyCount[];
}

function average(values: number[]): number | null {
  if (values.length === 0) return null;
  return Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10;
}

/** Today's metrics for the manager dashboard (R7.1, R7.3). */
export function branchMetrics(state: DemoState, branchId: string, now: number): BranchMetrics {
  const dayStart = startOfLocalDay(now);
  const mine = state.tickets.filter((t) => t.branchId === branchId);
  const finishedToday = mine.filter((t) => t.completedAt !== null && t.completedAt >= dayStart);
  const served = finishedToday.filter((t) => t.status === 'served');
  const arrivedToday = mine.filter((t) => t.createdAt >= dayStart && t.createdAt <= now);
  const calledToday = mine.filter((t) => t.calledAt !== null && t.calledAt >= dayStart);
  const hours = businessHourList();
  const last = Math.max(hours[hours.length - 1] ?? 17, localHour(now));
  const hourly: HourlyCount[] = [];
  for (let hour = last - 9; hour <= last; hour += 1) {
    hourly.push({
      hour,
      served: served.filter((t) => localHour(t.completedAt ?? 0) === hour).length,
      arrivals: arrivedToday.filter((t) => localHour(t.createdAt) === hour).length,
    });
  }
  return {
    servedToday: served.length,
    noShowsToday: finishedToday.filter((t) => t.status === 'no-show').length,
    avgWaitMinutes: average(calledToday.map((t) => ((t.calledAt ?? 0) - t.createdAt) / MINUTE_MS)),
    avgServiceMinutes: average(served.map((t) => ((t.completedAt ?? 0) - (t.calledAt ?? t.createdAt)) / MINUTE_MS)),
    hourly,
  };
}
