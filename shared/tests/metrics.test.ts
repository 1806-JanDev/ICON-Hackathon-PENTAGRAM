import { describe, expect, it } from 'vitest';
import { averageServiceMinutes, branchMetrics, branchPulse, ticketPosition } from '../src/domain/metrics';
import { joinQueue } from '../src/domain/queue';
import type { DemoState, Ticket } from '../src/domain/types';
import { at, counter, emptyState } from './fixtures';

function withWaiting(count: number, state: DemoState = emptyState()): DemoState {
  let next = state;
  for (let i = 0; i < count; i += 1) {
    const r = joinQueue(next, { branchId: 'b1', service: 'pawning', now: at(10, i), id: `t${i}`, token: `k${i}`, source: 'walk-in', deviceId: null });
    if (!r.ok) throw new Error(r.error);
    next = r.state;
  }
  return next;
}

function served(id: string, calledAt: number, minutes: number): Ticket {
  return {
    id, token: id, deviceId: null, branchId: 'b1', service: 'pawning', number: 1, displayNumber: 'P-001',
    status: 'served', source: 'walk-in', createdAt: calledAt - 60_000, calledAt, completedAt: calledAt + minutes * 60_000, counterId: 'c1',
  };
}

describe('averageServiceMinutes', () => {
  it('uses the default with fewer than 5 recent samples', () => {
    const state = { ...emptyState(), tickets: [served('a', at(10), 2)] };
    expect(averageServiceMinutes(state, 'b1', 'pawning', at(11))).toBe(9);
  });

  it('uses the rolling 2-hour mean with 5 or more samples', () => {
    const tickets = [1, 2, 3, 4, 5].map((m, i) => served(`s${i}`, at(10, i * 10), m));
    expect(averageServiceMinutes({ ...emptyState(), tickets }, 'b1', 'pawning', at(11))).toBe(3);
  });

  it('ignores samples older than 2 hours', () => {
    const tickets = [1, 2, 3, 4, 5].map((m, i) => served(`s${i}`, at(7, i), m));
    expect(averageServiceMinutes({ ...emptyState(), tickets }, 'b1', 'pawning', at(11))).toBe(9);
  });
});

describe('branchPulse', () => {
  it('summarises waiting and estimated wait per service', () => {
    const pulse = branchPulse(withWaiting(4), 'b1', at(11));
    expect(pulse.services.find((s) => s.service === 'pawning')).toMatchObject({ waiting: 4, openCounters: 1, estimatedWaitMinutes: 36, level: 'crowded' });
    expect(pulse.maxWaitMinutes).toBe(36);
  });

  it('is at least busy when a line has customers and no counter', () => {
    const state = withWaiting(1, emptyState([counter({ service: 'bills-payment' })]));
    expect(branchPulse(state, 'b1', at(11)).level).toBe('busy');
  });
});

describe('ticketPosition', () => {
  it('gives a 1-based position and wait for people ahead', () => {
    const state = withWaiting(3);
    expect(ticketPosition(state, state.tickets[2]!, at(11))).toEqual({ position: 3, estimatedWaitMinutes: 18 });
  });
});

describe('branchMetrics', () => {
  it('counts served, waits and hourly arrivals today', () => {
    const t = { ...served('a', at(10, 10), 5), createdAt: at(10) };
    const metrics = branchMetrics({ ...emptyState(), tickets: [t] }, 'b1', at(11));
    expect(metrics).toMatchObject({ servedToday: 1, avgWaitMinutes: 10, avgServiceMinutes: 5 });
    expect(metrics.hourly.find((h) => h.hour === 10)).toEqual({ hour: 10, served: 1, arrivals: 1 });
  });
});
