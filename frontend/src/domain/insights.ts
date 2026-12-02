import { getService } from './services';
import type { BranchPulse } from './metrics';
import type { Counter } from './types';
import { PULSE_THRESHOLDS } from './wait-time';

export interface Insight {
  id: string;
  tone: 'warning' | 'danger' | 'info';
  message: string;
}

/**
 * Simple staffing suggestions for the branch manager, derived from the live
 * pulse. Rule-based on purpose (no ML in MVP, see product.md).
 */
export function staffingInsights(pulse: BranchPulse, counters: Counter[]): Insight[] {
  const insights: Insight[] = [];
  const closed = counters.filter((c) => !c.isOpen);
  for (const s of pulse.services) {
    const name = getService(s.service).label;
    if (s.openCounters === 0 && s.waiting > 0) {
      insights.push({
        id: `${s.service}-no-counter`,
        tone: 'danger',
        message: `${s.waiting} waiting for ${name} but no counter is assigned. Assign or open a counter.`,
      });
    } else if (s.estimatedWaitMinutes !== null && s.estimatedWaitMinutes >= PULSE_THRESHOLDS.crowded) {
      insights.push({
        id: `${s.service}-crowded`,
        tone: 'warning',
        message: `${name} wait is about ${s.estimatedWaitMinutes} min. ${
          closed.length > 0 ? `Open ${closed[0]?.label ?? 'a closed counter'} for ${name}.` : `Move an idle counter to ${name}.`
        }`,
      });
    }
  }
  const idle = counters.filter((c) => {
    if (!c.isOpen || c.currentTicketId) return false;
    return pulse.services.find((s) => s.service === c.service)?.waiting === 0;
  });
  if (idle.length > 0 && insights.length > 0) {
    insights.push({
      id: 'idle-counters',
      tone: 'info',
      message: `${idle.map((c) => c.label).join(', ')} ${idle.length === 1 ? 'is' : 'are'} idle with no queue for ${idle.length === 1 ? 'its' : 'their'} service.`,
    });
  }
  return insights;
}
