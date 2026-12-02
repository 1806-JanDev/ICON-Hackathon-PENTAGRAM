import { arrivalRate, NO_SHOW_PROBABILITY, sampleArrivals } from './demand';
import { averageServiceMinutes } from './metrics';
import { callNext, completeCurrent, joinQueue, markNoShow } from './queue';
import { randomToken, type Random } from './random';
import { BUSINESS_HOURS, localHour } from './time';
import type { DemoState } from './types';

export interface TickSummary {
  arrivals: number;
  called: number;
  completed: number;
}

/**
 * One simulation step (design.md section 10): `minutes` of branch time.
 * 1) walk-ins arrive per the demand model, 2) serving counters finish with
 * probability minutes / average service time (5% no-shows), 3) idle open
 * counters call the next customer. Outside business hours the 11 AM rate is
 * used so demos work at any time of day.
 */
export function simulateTick(
  state: DemoState,
  random: Random,
  now: number,
  minutes = 1,
): { state: DemoState; summary: TickSummary } {
  let next = state;
  const summary: TickSummary = { arrivals: 0, called: 0, completed: 0 };
  const hourNow = localHour(now);
  const hour = hourNow >= BUSINESS_HOURS.first && hourNow <= BUSINESS_HOURS.last ? hourNow : 11;
  const weekday = new Date(now).getDay();

  for (const branch of next.branches) {
    for (const service of branch.services) {
      const count = sampleArrivals(random, arrivalRate(service, branch.demandFactor, hour, weekday), minutes);
      for (let i = 0; i < count; i += 1) {
        const token = randomToken(random);
        const r = joinQueue(next, { branchId: branch.id, service, now, id: `sim-${token.slice(0, 12)}`, token, source: 'walk-in', deviceId: null });
        if (r.ok) {
          next = r.state;
          summary.arrivals += 1;
        }
      }
    }
  }

  for (const { id } of next.counters) {
    const counter = next.counters.find((c) => c.id === id);
    if (!counter?.isOpen) continue;
    if (counter.currentTicketId) {
      const avg = averageServiceMinutes(next, counter.branchId, counter.service, now);
      if (random() < Math.min(1, minutes / avg)) {
        const r = random() < NO_SHOW_PROBABILITY ? markNoShow(next, id, now) : completeCurrent(next, id, now);
        if (r.ok) {
          next = r.state;
          summary.completed += 1;
        }
      }
    } else {
      const r = callNext(next, id, now);
      if (r.ok) {
        next = r.state;
        summary.called += 1;
      }
    }
  }
  return { state: next, summary };
}
