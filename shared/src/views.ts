import type { IntervalMinutes } from './domain/forecast';
import { branchMetrics, branchPulse, ticketPosition, type BranchPulse } from './domain/metrics';
import { predictBranch } from './domain/prediction';
import { recommendActions, type Recommendation } from './domain/recommendations';
import { counterOfStaff, staffStatus } from './domain/workforce';
import type { WhatIfResult } from './domain/whatif';
import { configuredServiceMinutes } from './domain/settings';
import type { Branch, Counter, DemoState, Ticket } from './domain/types';
import type {
  BranchDetail,
  BranchSummary,
  CounterView,
  Dashboard,
  ForecastView,
  OverviewRow,
  RecommendationView,
  ServiceSettingsView,
  StaffView,
  StaffTicketView,
  TicketView,
  WhatIfView,
} from './schemas';

/**
 * Maps domain state to the API response shapes in schemas.ts. Used by the
 * in-browser data source now and by the Lambda handlers later, so both return
 * exactly the same payloads. Views never expose deviceId (SR-3).
 */

const iso = (ms: number): string => new Date(ms).toISOString();
const isoOrNull = (ms: number | null): string | null => (ms === null ? null : iso(ms));

function pulseView(p: BranchPulse): BranchSummary['pulse'] {
  return {
    level: p.level,
    totalWaiting: p.totalWaiting,
    openCounters: p.openCounters,
    maxWaitMinutes: p.maxWaitMinutes,
    services: p.services.map(({ service, waiting, openCounters, backupCounters, effectiveCounters, estimatedWaitMinutes, level }) => ({
      service,
      waiting,
      openCounters,
      backupCounters,
      effectiveCounters,
      estimatedWaitMinutes,
      level,
    })),
  };
}

export function toBranchSummary(state: DemoState, branch: Branch, now: number): BranchSummary {
  return {
    id: branch.id,
    name: branch.name,
    city: branch.city,
    regionId: branch.regionId,
    opensAt: branch.opensAt,
    closesAt: branch.closesAt,
    services: branch.services,
    pulse: pulseView(branchPulse(state, branch.id, now)),
  };
}

export function toBranchDetail(state: DemoState, branch: Branch, now: number): BranchDetail {
  return { ...toBranchSummary(state, branch, now), address: branch.address };
}

export function toTicketView(state: DemoState, ticket: Ticket, now: number): TicketView {
  const branch = state.branches.find((b) => b.id === ticket.branchId);
  const counter = state.counters.find((c) => c.id === ticket.counterId);
  const { position, estimatedWaitMinutes } = ticketPosition(state, ticket, now);
  return {
    token: ticket.token,
    branchId: ticket.branchId,
    branchName: branch?.name ?? '',
    branchAddress: branch?.address ?? '',
    service: ticket.service,
    displayNumber: ticket.displayNumber,
    status: ticket.status,
    source: ticket.source,
    createdAt: iso(ticket.createdAt),
    calledAt: isoOrNull(ticket.calledAt),
    completedAt: isoOrNull(ticket.completedAt),
    position,
    estimatedWaitMinutes,
    counterLabel: ticket.status === 'serving' ? (counter?.label ?? null) : null,
  };
}

export function toStaffTicketView(ticket: Ticket): StaffTicketView {
  return {
    id: ticket.id,
    displayNumber: ticket.displayNumber,
    service: ticket.service,
    status: ticket.status,
    source: ticket.source,
    createdAt: iso(ticket.createdAt),
    calledAt: isoOrNull(ticket.calledAt),
  };
}

export function toCounterView(state: DemoState, counter: Counter): CounterView {
  const current = state.tickets.find((t) => t.id === counter.currentTicketId);
  return {
    id: counter.id,
    label: counter.label,
    staffId: counter.staffId,
    staffLabel: (counter.staffId && state.staff.find((m) => m.id === counter.staffId)?.label) || 'No one seated',
    service: counter.service,
    capabilities: counter.capabilities,
    isOpen: counter.isOpen,
    current: current ? toStaffTicketView(current) : null,
  };
}

export function toDashboard(state: DemoState, branchId: string, now: number): Dashboard {
  const metrics = branchMetrics(state, branchId, now);
  return {
    pulse: pulseView(branchPulse(state, branchId, now)),
    today: metrics,
    counters: state.counters.filter((c) => c.branchId === branchId).map((c) => toCounterView(state, c)),
  };
}

/** Minutes since midnight as HH:MM. */
function clock(minute: number): string {
  return `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
}

export function toForecastView(state: DemoState, branchId: string, now: number, intervalMinutes: IntervalMinutes = 60): ForecastView {
  const p = predictBranch(state, branchId, now, intervalMinutes);
  return {
    generatedAt: iso(p.generatedAt),
    intervalMinutes: p.intervalMinutes,
    confidence: p.confidence,
    disclaimer: p.disclaimer,
    services: p.services.map((s) => ({
      service: s.service,
      confidence: s.confidence,
      now: s.now,
      totals: {
        expectedArrivals: s.totals.expectedArrivals,
        workloadMinutes: s.totals.workloadMinutes,
        peakUtilization: s.totals.peakUtilization,
        peakStart: s.totals.peakStartMinute === null ? null : clock(s.totals.peakStartMinute),
      },
      basis: s.basis,
      explanation: s.explanation,
      intervals: s.intervals.map((i) => ({
        start: clock(i.startMinute),
        expectedArrivals: i.expectedArrivals,
        projectedQueue: i.projectedQueue,
        projectedWaitMinutes: i.projectedWaitMinutes,
        workloadMinutes: i.workloadMinutes,
        utilization: i.utilization,
        load: i.load,
        countersNeeded: i.countersNeeded,
      })),
    })),
  };
}

export function toRecommendationView(r: Recommendation, canApprove: boolean): RecommendationView {
  return {
    id: r.id,
    priority: r.priority,
    kind: r.kind,
    message: r.message,
    service: r.service,
    ...(r.counterId ? { counterId: r.counterId } : {}),
    ...(r.staffId ? { staffId: r.staffId } : {}),
    canApprove: canApprove && r.action !== null,
    reasons: r.reasons,
    need: {
      waiting: r.need.waiting,
      waitMinutes: r.need.waitMinutes,
      effectiveCounters: r.need.effectiveCounters,
      requiredCounters: r.need.requiredCounters,
      gap: r.need.gap,
    },
    impact: r.impact,
  };
}

/** `canApprove` reflects the caller's role; approval is enforced again on the server. */
export function toRecommendations(state: DemoState, branchId: string, now: number, canApprove = true): RecommendationView[] {
  return recommendActions(state, branchId, now).map((r) => toRecommendationView(r, canApprove));
}

export function toStaffViews(state: DemoState, branchId: string): StaffView[] {
  return state.staff
    .filter((s) => s.branchId === branchId)
    .map((s) => ({
      id: s.id,
      label: s.label,
      qualifications: s.qualifications,
      status: staffStatus(state, s),
      counterLabel: counterOfStaff(state, s.id)?.label ?? null,
    }));
}

export function toOverviewRow(state: DemoState, branch: Branch, now: number): OverviewRow {
  const pulse = branchPulse(state, branch.id, now);
  return {
    branchId: branch.id,
    name: branch.name,
    city: branch.city,
    regionId: branch.regionId,
    level: pulse.level,
    totalWaiting: pulse.totalWaiting,
    maxWaitMinutes: pulse.maxWaitMinutes,
    openCounters: pulse.openCounters,
    servedToday: branchMetrics(state, branch.id, now).servedToday,
  };
}

export function toServiceSettings(state: DemoState, branch: Branch): ServiceSettingsView {
  return {
    branchId: branch.id,
    services: branch.services.map((service) => ({
      service,
      minutes: configuredServiceMinutes(state, branch.id, service),
      source: branch.serviceMinutes?.[service] !== undefined ? 'branch' : 'network',
      networkMinutes: state.settings.serviceMinutes[service],
    })),
  };
}

/** What-if result for the API: the domain result with an ISO timestamp. */
export function toWhatIfView(result: WhatIfResult): WhatIfView {
  return { ...result, generatedAt: iso(result.generatedAt) };
}
