import { callNext, completeCurrent, joinQueue } from '@/domain/queue';
import type { DemoState } from '@/domain/types';
import type { Random } from '@/data/random';
import { pick } from '@/data/random';
import { newId, newToken } from './ids';

/**
 * One step of fake branch traffic for live demos: some walk-ins arrive, some
 * tellers finish, idle tellers call the next customer. Arrival and service
 * rates are balanced so queues move without emptying or exploding.
 */
export function runSimulationTick(state: DemoState, now: number, random: Random): DemoState {
  let next = state;

  for (const branch of next.branches) {
    if (random() < 0.3) {
      const result = joinQueue(next, {
        branchId: branch.id,
        service: pick(random, branch.services),
        now,
        id: newId(),
        token: newToken(),
        source: 'walk-in',
      });
      if (result.ok) next = result.state;
    }
  }

  for (const counter of next.counters) {
    if (!counter.isOpen) continue;
    const fresh = next.counters.find((c) => c.id === counter.id);
    if (fresh?.currentTicketId) {
      if (random() < 0.25) {
        const result = completeCurrent(next, counter.id, now);
        if (result.ok) next = result.state;
      }
    } else if (random() < 0.5) {
      const result = callNext(next, counter.id, now);
      if (result.ok) next = result.state;
    }
  }
  return next;
}
