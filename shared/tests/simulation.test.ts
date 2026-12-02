import { describe, expect, it } from 'vitest';
import { arrivalRate, sampleArrivals, sampleServiceMinutes } from '../src/domain/demand';
import { createRandom } from '../src/domain/random';
import { createDemoState, HISTORY_DAYS } from '../src/domain/seed';
import { simulateTick } from '../src/domain/simulation';
import { at } from './fixtures';

describe('demand model', () => {
  it('produces arrivals within 5% of the model rate over 1,000 hours', () => {
    const random = createRandom(7);
    const rate = arrivalRate('pawning', 1, 11, 3); // 6 x 1.3 x 1.0 = 7.8 per hour
    let total = 0;
    for (let i = 0; i < 1000; i += 1) total += sampleArrivals(random, rate, 60);
    expect(Math.abs(total / 1000 - rate) / rate).toBeLessThan(0.05);
  });

  it('has no demand outside business hours', () => {
    expect(arrivalRate('pawning', 1, 20, 3)).toBe(0);
  });

  it('samples service times around the service default', () => {
    const random = createRandom(3);
    const samples = Array.from({ length: 2000 }, () => sampleServiceMinutes(random, 'bills-payment')).sort((a, b) => a - b);
    expect(samples[1000]).toBeGreaterThan(2.7);
    expect(samples[1000]).toBeLessThan(3.3);
  });
});

describe('createDemoState (R12.1, R12.2)', () => {
  const now = at(13);
  const state = createDemoState(now, 42);

  it('is deterministic for a seed', () => {
    expect(createDemoState(now, 42)).toEqual(state);
    expect(createDemoState(now, 43)).not.toEqual(state);
  });

  it('creates 8 branches in 4 regions with 3 to 5 counters each', () => {
    expect(state.branches).toHaveLength(8);
    expect(new Set(state.branches.map((b) => b.regionId)).size).toBe(4);
    for (const b of state.branches) {
      const n = state.counters.filter((c) => c.branchId === b.id).length;
      expect(n).toBeGreaterThanOrEqual(3);
      expect(n).toBeLessThanOrEqual(5);
    }
  });

  it(`has ${HISTORY_DAYS} days of hourly history`, () => {
    expect(new Set(state.history.map((r) => r.date)).size).toBe(HISTORY_DAYS);
  });

  it('links every busy counter to a serving ticket', () => {
    for (const c of state.counters.filter((x) => x.currentTicketId)) {
      expect(state.tickets.find((t) => t.id === c.currentTicketId)).toMatchObject({ status: 'serving', counterId: c.id });
    }
  });

  it('has a live queue and tickets earlier today', () => {
    expect(state.tickets.some((t) => t.status === 'waiting')).toBe(true);
    expect(state.tickets.some((t) => t.status === 'served')).toBe(true);
  });

  it('stores no personal data (SR-1, SR-3)', () => {
    for (const t of state.tickets) {
      expect(Object.keys(t).sort()).toEqual(
        ['branchId', 'calledAt', 'completedAt', 'counterId', 'createdAt', 'deviceId', 'displayNumber', 'id', 'number', 'service', 'source', 'status', 'token'],
      );
    }
    expect(JSON.stringify(state)).not.toMatch(/@|\+63|phone|email/i);
  });

  it('still has a queue outside business hours', () => {
    expect(createDemoState(at(21), 1).tickets.some((t) => t.status === 'waiting')).toBe(true);
  });
});

describe('simulateTick (R12.3)', () => {
  it('is deterministic and moves the queues', () => {
    const start = createDemoState(at(11), 5);
    const a = simulateTick(start, createRandom(9), at(11, 1), 3);
    const b = simulateTick(start, createRandom(9), at(11, 1), 3);
    expect(a).toEqual(b);
    expect(a.summary.arrivals + a.summary.called + a.summary.completed).toBeGreaterThan(0);
    expect(a.state.tickets.length).toBe(start.tickets.length + a.summary.arrivals);
  });

  it('never puts one ticket on two counters over many ticks', () => {
    let state = createDemoState(at(11), 6);
    const random = createRandom(1);
    for (let i = 0; i < 200; i += 1) state = simulateTick(state, random, at(11) + i * 60_000).state;
    const busy = state.counters.map((c) => c.currentTicketId).filter(Boolean);
    expect(new Set(busy).size).toBe(busy.length);
  });
});
