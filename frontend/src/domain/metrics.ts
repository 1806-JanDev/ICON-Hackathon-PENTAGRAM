import { getService } from './services';
import { waitingTickets } from './queue';
import { estimateWaitMinutes, pulseLevelFor } from './wait-time';
import type { DemoState, PulseLevel, ServiceCode, Ticket } from './types';

const MINUTE = 60_000;

export interface ServicePulse {
  service: ServiceCode;
  waiting: number;
  openCounters: number;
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

export function servicePulse(state: DemoState, branchId: string, service: ServiceCode): ServicePulse {
  const waiting = waitingTickets(state, branchId, service).length;
  const openCounters = state.counters.filter(
    (c) => c.branchId === branchId && c.service === service && c.isOpen,
  ).length;
  const estimatedWaitMinutes = estimateWaitMinutes({
    peopleAhead: waiting,
    openCounters,
    avgServiceMinutes: getService(service).avgServiceMinutes,
  });
  return { service, waiting, openCounters, estimatedWaitMinutes, level: pulseLevelFor(estimatedWaitMinutes) };
}

export function branchPulse(state: DemoState, branchId: string): BranchPulse {
  const branch = state.branches.find((b) => b.id === branchId);
  const services = (branch?.services ?? []).map((s) => servicePulse(state, branchId, s));
  const waits = services
    .map((s) => s.estimatedWaitMinutes)
    .filter((w): w is number => w !== null);
  const maxWaitMinutes = waits.length > 0 ? Math.max(...waits) : null;
  // Customers stuck in a line with no counter open means the branch is at
  // least busy, even if the other lines are short.
  const hasUnstaffedLine = services.some((s) => s.waiting > 0 && s.openCounters === 0);
  const waitLevel = pulseLevelFor(maxWaitMinutes);
  const level = hasUnstaffedLine && (waitLevel === 'calm' || waitLevel === 'closed') ? 'busy' : waitLevel;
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

export function ticketPosition(state: DemoState, ticket: Ticket): TicketPosition {
  if (ticket.status !== 'waiting') return { position: null, estimatedWaitMinutes: null };
  const line = waitingTickets(state, ticket.branchId, ticket.service);
  const index = line.findIndex((t) => t.id === ticket.id);
  const pulse = servicePulse(state, ticket.branchId, ticket.service);
  return {
    position: index + 1,
    estimatedWaitMinutes: estimateWaitMinutes({
      peopleAhead: index,
      openCounters: pulse.openCounters,
      avgServiceMinutes: getService(ticket.service).avgServiceMinutes,
    }),
  };
}

export interface HourlyCount {
  hour: number;
  served: number;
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

function startOfDay(now: number): number {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/**
 * Daily metrics for the manager dashboard. The hourly series covers business
 * hours (8 AM to 6 PM), extended later into the evening when the branch is
 * still being viewed after closing time.
 */
export function branchMetrics(state: DemoState, branchId: string, now: number): BranchMetrics {
  const dayStart = startOfDay(now);
  const today = state.tickets.filter(
    (t) => t.branchId === branchId && t.completedAt !== null && t.completedAt >= dayStart,
  );
  const served = today.filter((t) => t.status === 'served');
  const called = state.tickets.filter(
    (t) => t.branchId === branchId && t.calledAt !== null && t.calledAt >= dayStart,
  );
  const hourly: HourlyCount[] = [];
  const lastHour = Math.max(17, new Date(now).getHours());
  for (let hour = lastHour - 9; hour <= lastHour; hour += 1) {
    hourly.push({
      hour,
      served: served.filter((t) => new Date(t.completedAt ?? 0).getHours() === hour).length,
    });
  }
  return {
    servedToday: served.length,
    noShowsToday: today.filter((t) => t.status === 'no-show').length,
    avgWaitMinutes: average(called.map((t) => ((t.calledAt ?? 0) - t.createdAt) / MINUTE)),
    avgServiceMinutes: average(
      served.map((t) => ((t.completedAt ?? 0) - (t.calledAt ?? t.createdAt)) / MINUTE),
    ),
    hourly,
  };
}
