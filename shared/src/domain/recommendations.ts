import type { BranchPrediction } from './prediction';
import type { BranchPulse } from './metrics';
import { getService } from './services';
import type { Counter, ServiceCode } from './types';
import { PULSE_THRESHOLDS } from './wait-time';

/**
 * Staffing recommendations (design.md section 9, R9). Pure output: the
 * manager decides whether to apply them (R9.6).
 */

export type RecommendationKind = 'open-counter' | 'assign-service' | 'move-counter' | 'add-ahead';

export interface Recommendation {
  id: string;
  priority: 1 | 2 | 3;
  kind: RecommendationKind;
  message: string;
  service: ServiceCode;
  counterId?: string;
}

export const MAX_RECOMMENDATIONS = 5;
export const MIN_PEAK_ARRIVALS = 1;

function hourLabel(hour: number): string {
  const suffix = hour < 12 ? 'AM' : 'PM';
  return `${hour % 12 === 0 ? 12 : hour % 12} ${suffix}`;
}

export function recommend(pulse: BranchPulse, forecast: BranchPrediction | null, counters: Counter[]): Recommendation[] {
  const used = new Set<string>();
  const out: Recommendation[] = [];
  const waitingFor = (s: ServiceCode) => pulse.services.find((p) => p.service === s)?.waiting ?? 0;
  /** Customers this counter could call right now. */
  const backlogFor = (c: Counter) => c.capabilities.reduce((sum, s) => sum + waitingFor(s), 0);
  const nextHourNeed = (s: ServiceCode) => {
    const hours = forecast?.services.find((f) => f.service === s)?.intervals ?? [];
    return hours[1] ?? hours[0];
  };

  /** Closed counter first, then an idle counter whose service has no queue and no upcoming need. */
  const spareCounter = (forService: ServiceCode): { counter: Counter; closed: boolean } | null => {
    const closed = counters
      .filter((c) => !c.isOpen && !used.has(c.id))
      .sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }))[0];
    if (closed) return { counter: closed, closed: true };
    const idle = counters.find((c) => {
      if (!c.isOpen || c.currentTicketId || used.has(c.id) || c.service === forService) return false;
      const need = nextHourNeed(c.service);
      const openForService = counters.filter((x) => x.isOpen && x.service === c.service).length;
      return backlogFor(c) === 0 && (!need || need.countersNeeded < openForService);
    });
    return idle ? { counter: idle, closed: false } : null;
  };

  const staffAction = (service: ServiceCode, reason: string, id: string) => {
    const name = getService(service).label;
    const spare = spareCounter(service);
    if (!spare) {
      out.push({ id, priority: 1, kind: 'open-counter', service, message: `${reason} No spare counter: consider calling in staff.` });
      return;
    }
    used.add(spare.counter.id);
    out.push({
      id,
      priority: 1,
      kind: spare.closed ? 'open-counter' : 'assign-service',
      service,
      counterId: spare.counter.id,
      message: spare.closed
        ? `${reason} Open ${spare.counter.label} for ${name}.`
        : `${reason} Move ${spare.counter.label} to ${name}.`,
    });
  };

  // Rule 1a: customers waiting with no counter.
  for (const s of pulse.services) {
    if (s.waiting > 0 && s.effectiveCounters === 0) {
      staffAction(s.service, `${s.waiting} waiting for ${getService(s.service).label} with no counter.`, `unstaffed-${s.service}`);
    }
  }
  // Rule 1b: crowded now.
  for (const s of pulse.services) {
    if (s.effectiveCounters > 0 && s.estimatedWaitMinutes !== null && s.estimatedWaitMinutes >= PULSE_THRESHOLDS.crowded) {
      staffAction(s.service, `${getService(s.service).label} wait is about ${s.estimatedWaitMinutes} min.`, `crowded-${s.service}`);
    }
  }
  // Rule 2: coming peak in the next hour.
  for (const f of forecast?.services ?? []) {
    const next = f.intervals[1];
    const open = f.basis.effectiveCounters;
    // Ignore trickles under one customer an hour: not worth a counter.
    if (!next || next.expectedArrivals < MIN_PEAK_ARRIVALS || next.countersNeeded <= open) continue;
    if (out.some((r) => r.service === f.service)) continue;
    const add = Math.ceil(next.countersNeeded - open);
    out.push({
      id: `peak-${f.service}`,
      priority: 2,
      kind: 'add-ahead',
      service: f.service,
      message: `Expect about ${Math.round(next.expectedArrivals)} ${getService(f.service).label} arrivals at ${hourLabel(next.hour)}. Add ${add} counter${add === 1 ? '' : 's'} before ${hourLabel(next.hour)}.`,
    });
  }
  // Rule 3: idle counter while another line is busy.
  const pressured = pulse.services
    .filter((s) => s.level === 'busy' || s.level === 'crowded')
    .sort((a, b) => (b.estimatedWaitMinutes ?? 0) - (a.estimatedWaitMinutes ?? 0))[0];
  if (pressured) {
    for (const c of counters) {
      if (!c.isOpen || c.currentTicketId || used.has(c.id) || c.service === pressured.service) continue;
      if (backlogFor(c) > 0) continue;
      used.add(c.id);
      out.push({
        id: `idle-${c.id}`,
        priority: 3,
        kind: 'move-counter',
        service: pressured.service,
        counterId: c.id,
        message: `${c.label} is idle. Move it to ${getService(pressured.service).label} (${pressured.level === 'crowded' ? 'Crowded' : 'Busy'}).`,
      });
    }
  }
  return out.sort((a, b) => a.priority - b.priority).slice(0, MAX_RECOMMENDATIONS);
}
