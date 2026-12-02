import { describe, expect, it } from 'vitest';
import { staffingInsights } from '@/domain/insights';
import { branchMetrics, branchPulse, ticketPosition } from '@/domain/metrics';
import { callNext, completeCurrent, joinQueue } from '@/domain/queue';
import type { DemoState } from '@/domain/types';
import { counter, emptyState } from '../fixtures';

function withWaiting(count: number, state: DemoState = emptyState()): DemoState {
  let next = state;
  for (let i = 0; i < count; i += 1) {
    const r = joinQueue(next, { branchId: 'b1', service: 'pawning', now: i, id: `t${i}`, token: `k${i}`, source: 'walk-in' });
    if (!r.ok) throw new Error(r.error);
    next = r.state;
  }
  return next;
}

describe('branchPulse', () => {
  it('summarises waiting customers and wait per service', () => {
    const pulse = branchPulse(withWaiting(4), 'b1');
    const pawning = pulse.services.find((s) => s.service === 'pawning');
    expect(pawning).toMatchObject({ waiting: 4, openCounters: 1, estimatedWaitMinutes: 36, level: 'crowded' });
    expect(pulse.totalWaiting).toBe(4);
    expect(pulse.maxWaitMinutes).toBe(36);
  });
});

describe('ticketPosition', () => {
  it('gives a 1-based position and the wait for people ahead', () => {
    const state = withWaiting(3);
    const third = state.tickets[2];
    if (!third) throw new Error('missing ticket');
    expect(ticketPosition(state, third)).toEqual({ position: 3, estimatedWaitMinutes: 18 });
  });
});

describe('branchMetrics', () => {
  it('counts served tickets and averages waits', () => {
    const base = new Date();
    base.setHours(10, 0, 0, 0);
    const t0 = base.getTime();
    const state = joinQueue(emptyState(), { branchId: 'b1', service: 'pawning', now: t0, id: 'a', token: 'a', source: 'app' });
    if (!state.ok) throw new Error();
    const called = callNext(state.state, 'c1', t0 + 10 * 60_000);
    if (!called.ok) throw new Error();
    const done = completeCurrent(called.state, 'c1', t0 + 15 * 60_000);
    if (!done.ok) throw new Error();
    const metrics = branchMetrics(done.state, 'b1', t0 + 20 * 60_000);
    expect(metrics.servedToday).toBe(1);
    expect(metrics.avgWaitMinutes).toBe(10);
    expect(metrics.avgServiceMinutes).toBe(5);
    expect(metrics.hourly.find((h) => h.hour === 10)?.served).toBe(1);
  });
});

describe('staffingInsights', () => {
  it('flags a crowded service and suggests opening a closed counter', () => {
    const state = withWaiting(5, emptyState([counter(), counter({ id: 'c2', label: 'Counter 2', isOpen: false })]));
    const insights = staffingInsights(branchPulse(state, 'b1'), state.counters);
    expect(insights[0]?.message).toContain('Open Counter 2');
  });

  it('flags waiting customers with no counter for their service', () => {
    const state = withWaiting(2, emptyState([counter({ service: 'bills-payment' })]));
    expect(staffingInsights(branchPulse(state, 'b1'), state.counters)[0]?.tone).toBe('danger');
  });
});

describe('branchPulse level', () => {
  it('is at least busy when a line has customers but no open counter', () => {
    const state = withWaiting(1, emptyState([counter({ service: 'bills-payment' })]));
    expect(branchPulse(state, 'b1').level).toBe('busy');
  });
});
