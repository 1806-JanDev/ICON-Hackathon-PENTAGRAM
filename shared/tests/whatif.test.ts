import { describe, expect, it } from 'vitest';
import { createRandom } from '../src/domain/random';
import { updateBranchServiceMinutes } from '../src/domain/settings';
import { localDateKey } from '../src/domain/time';
import type { Counter, DemoState, HistoryRow, ServiceCode, StaffMember, Ticket } from '../src/domain/types';
import {
  currentPlan,
  generateStream,
  planFromRecommendations,
  runScenario,
  simulateWhatIf,
  validatePlan,
  type CounterPlan,
  type CustomerStream,
  type WhatIfResult,
} from '../src/domain/whatif';
import { WhatIfResultSchema } from '../src/schemas';
import { toWhatIfView } from '../src/views';
import { at, counter, emptyState, unwrap } from './fixtures';

const DAY = 86_400_000;
// Opening time, so today's ratio is 1 (no hours of today to compare yet).
const START = at(8); // Wednesday 2 Dec 2026, 08:00

function history(rates: Partial<Record<ServiceCode, number>>, now = START): HistoryRow[] {
  const rows: HistoryRow[] = [];
  for (let d = 1; d <= 14; d += 1) {
    const date = localDateKey(now - d * DAY);
    for (let hour = 8; hour <= 17; hour += 1) {
      for (const [service, arrivals] of Object.entries(rates) as Array<[ServiceCode, number]>) {
        rows.push({ branchId: 'b1', date, hour, service, arrivals, served: arrivals, noShows: 0 });
      }
    }
  }
  return rows;
}

function person(id: string, qualifications: ServiceCode[] | null, onBreak = false): StaffMember {
  return { id, branchId: 'b1', label: `Teller ${id.toUpperCase()}`, qualifications, onBreak };
}

/** Pawning at 9 min; `open` pawning counters staffed, plus closed spare counters. */
function scenario(pawningPerHour: number, open: number, spare = 1, extra: Partial<DemoState> = {}): DemoState {
  const counters: Counter[] = [];
  const staff: StaffMember[] = [];
  for (let i = 1; i <= open + spare; i += 1) {
    const isOpen = i <= open;
    counters.push(counter({ id: `c${i}`, label: `Counter ${i}`, isOpen, staffId: isOpen ? `s${i}` : null }));
    staff.push(person(`s${i}`, ['pawning', 'bills-payment']));
  }
  return { ...emptyState(counters), staff, history: history({ pawning: pawningPerHour }), ...extra };
}

function run(state: DemoState, planB: CounterPlan[], horizonMinutes: 60 | 120 | 180 = 120): WhatIfResult {
  const r = simulateWhatIf(state, 'b1', planB, START, { horizonMinutes });
  if (!r.ok) throw new Error(`${r.code}: ${r.error}`);
  return r.value;
}

function withCounter(plan: CounterPlan[], id: string, change: Partial<CounterPlan>): CounterPlan[] {
  return plan.map((p) => (p.counterId === id ? { ...p, ...change } : p));
}

const fixed = (customers: Array<[ServiceCode, number, number]>): CustomerStream => ({
  customers: customers.map(([service, arrival, serviceMinutes], i) => ({ id: `x${i}`, service, arrival, serviceMinutes })),
  inService: [],
});
const plan = (id: string, service: ServiceCode, capabilities: ServiceCode[] = [service], isOpen = true): CounterPlan => ({
  counterId: id,
  isOpen,
  service,
  capabilities,
  staffId: `s-${id}`,
});

describe('event simulation of one scenario (hand-checkable)', () => {
  const three = fixed([['pawning', 0, 5], ['pawning', 0, 5], ['pawning', 0, 5]]);

  it('one counter serves three 5-minute customers one after another', () => {
    const o = runScenario([plan('c1', 'pawning')], three, 'primary-first', 60);
    expect([...o.waits.values()]).toEqual([0, 5, 10]);
    expect(o.lastFinish).toBe(15);
    expect(o.busy.get('c1')).toEqual({ pawning: 15 });
    expect(o.servedByCounter.get('c1')).toBe(3);
  });

  it('two counters cut the waits for the same customers', () => {
    const o = runScenario([plan('c1', 'pawning'), plan('c2', 'pawning')], three, 'primary-first', 60);
    expect([...o.waits.values()].sort()).toEqual([0, 0, 5]);
    expect(o.lastFinish).toBe(10);
  });

  it('a closed counter serves no one, and a service no open counter handles is unserved', () => {
    const stream = fixed([['pawning', 0, 5], ['bills-payment', 1, 3]]);
    const o = runScenario([plan('c1', 'pawning'), plan('c2', 'bills-payment', ['bills-payment'], false)], stream, 'primary-first', 60);
    expect(o.unserved.map((c) => c.service)).toEqual(['bills-payment']);
    expect(o.busy.get('c2')).toBeUndefined();
  });

  it('primary-first serves the counter’s own line before its backup line', () => {
    // Bills customer arrived first, but the pawning counter takes its pawning customer first.
    const stream = fixed([['bills-payment', 0, 3], ['pawning', 0.5, 5], ['pawning', 1, 5]]);
    const busyCounter = { counterId: 'c1', remaining: 2 };
    const counters = [plan('c1', 'pawning', ['pawning', 'bills-payment'])];
    const primary = runScenario(counters, { ...stream, inService: [busyCounter] }, 'primary-first', 60);
    const longest = runScenario(counters, { ...stream, inService: [busyCounter] }, 'longest-wait', 60);
    expect(primary.waits.get('x1')).toBe(1.5); // pawning first at t=2
    expect(longest.waits.get('x0')).toBe(2); // bills (waited longest) first at t=2
  });

  it('counts only busy time inside the window for utilisation', () => {
    const o = runScenario([plan('c1', 'pawning')], fixed([['pawning', 55, 10]]), 'primary-first', 60);
    expect(o.busy.get('c1')).toEqual({ pawning: 5 });
    expect(o.servedByCounter.get('c1') ?? 0).toBe(0); // finishes at 65, after the window
  });

  it('a customer already at a counter keeps it busy first', () => {
    const o = runScenario([plan('c1', 'pawning')], { ...fixed([['pawning', 0, 5]]), inService: [{ counterId: 'c1', remaining: 4 }] }, 'primary-first', 60);
    expect(o.waits.get('x0')).toBe(4);
  });
});

describe('same customer stream for A and B', () => {
  it('the stream depends only on the seed, never on the plan', () => {
    const input = {
      waiting: [],
      serving: [],
      ratePerMinute: () => 12,
      services: ['pawning'] as ServiceCode[],
      serviceMinutes: () => 9,
      horizonMinutes: 60,
    };
    expect(generateStream(input, createRandom(7))).toEqual(generateStream(input, createRandom(7)));
    expect(generateStream(input, createRandom(7))).not.toEqual(generateStream(input, createRandom(8)));
  });

  it('identical plans give identical results and no changes', () => {
    const state = scenario(8, 1);
    const r = run(state, currentPlan(state, 'b1'));
    expect(r.b.metrics).toEqual(r.a.metrics);
    expect(r.b.queueTimeline).toEqual(r.a.queueTimeline);
    expect(r.changes).toEqual([]);
    expect(r.bWaitLowerRuns + r.bWaitHigherRuns).toBe(0);
    expect(r.summary[0]).toMatch(/about the same/);
  });

  it('is repeatable: the same inputs give the same numbers', () => {
    const state = scenario(8, 1);
    const b = withCounter(currentPlan(state, 'b1'), 'c2', { isOpen: true, staffId: 's2' });
    expect(run(state, b)).toEqual(run(state, b));
  });
});

describe('busy scenario: 8 pawning arrivals per hour, 9 min each, 1 counter (load 1.2)', () => {
  const state = scenario(8, 1);
  const b = withCounter(currentPlan(state, 'b1'), 'c2', { isOpen: true, staffId: 's2' });
  const r = run(state, b);

  it('describes the change', () => {
    expect(r.changes).toEqual(['Counter 2: open with Teller S2, serving Pawning.']);
    expect(r.horizonMinutes).toBe(120);
    expect(r.startsAt).toBe('08:00');
    expect(r.expectedArrivals.pawning).toBe(16);
  });

  it('opening a second counter cuts the average wait and clears the line sooner', () => {
    expect(r.a.metrics.avgWaitMinutes).toBeGreaterThan(15);
    expect(r.b.metrics.avgWaitMinutes).toBeLessThan(r.a.metrics.avgWaitMinutes / 2);
    expect(r.b.metrics.clearanceMinutes).toBeLessThan(r.a.metrics.clearanceMinutes ?? 0);
    expect(r.bWaitLowerRuns).toBeGreaterThan(25);
  });

  it('finishes at least as many customers and spreads the work across two counters', () => {
    expect(r.b.metrics.throughputPerHour).toBeGreaterThanOrEqual(r.a.metrics.throughputPerHour);
    expect(r.a.metrics.utilization).toBeGreaterThan(0.85);
    expect(r.b.metrics.utilization).toBeLessThan(r.a.metrics.utilization ?? 0);
    const [c1, c2] = r.b.counters;
    expect(c1?.served).toBeGreaterThan(0);
    expect(c2?.served).toBeGreaterThan(0);
    expect(r.a.counters[1]).toMatchObject({ isOpen: false, served: 0, utilization: null });
  });

  it('every result comes from the simulated customers (the summary quotes the measured numbers)', () => {
    expect(r.summary[0]).toContain(`${r.a.metrics.avgWaitMinutes} → ${r.b.metrics.avgWaitMinutes} min`);
    expect(r.summary[0]).toContain(`${r.bWaitLowerRuns} of 30 runs`);
  });

  it('matches the API schema', () => {
    expect(WhatIfResultSchema.safeParse(toWhatIfView(r)).success).toBe(true);
  });
});

describe('low-demand scenario: 2 arrivals per hour, 2 counters', () => {
  const state = scenario(2, 2, 0);
  const b = withCounter(currentPlan(state, 'b1'), 'c2', { isOpen: false, staffId: null });
  const r = run(state, b);

  it('closing one counter changes little when demand is low', () => {
    expect(r.a.metrics.avgWaitMinutes).toBeLessThan(2);
    expect(r.b.metrics.avgWaitMinutes).toBeLessThan(5);
    expect(r.b.metrics.utilization).toBeGreaterThan(r.a.metrics.utilization ?? 1);
    expect(r.changes).toEqual(['Counter 2: close.']);
  });
});

describe('scenarios that reach other services', () => {
  it('customers no counter can serve are reported; adding a backup serves them', () => {
    const base = scenario(4, 1, 0);
    const state = { ...base, history: history({ pawning: 4, 'bills-payment': 4 }) };
    const b = withCounter(currentPlan(state, 'b1'), 'c1', { capabilities: ['pawning', 'bills-payment'] });
    const r = run(state, b);
    expect(r.a.metrics.unserved).toBeGreaterThan(0);
    expect(r.a.metrics.clearanceMinutes).toBeNull();
    expect(r.b.metrics.unserved).toBe(0);
    expect(r.a.services.find((s) => s.service === 'bills-payment')?.avgWaitMinutes).toBeNull();
    expect(r.b.services.find((s) => s.service === 'bills-payment')?.avgWaitMinutes).not.toBeNull();
    expect(r.changes).toEqual(['Counter 1: also serve Bills payment.']);
    expect(r.summary.join(' ')).toMatch(/In A, [\d.]+ customers per run \(Bills payment\) are not served/);
  });

  it('uses configured service times, not fixed improvements: longer service, longer waits', () => {
    const state = scenario(6, 1);
    const slower = unwrap(updateBranchServiceMinutes(state, 'b1', { pawning: 12 })).state;
    const plan1 = currentPlan(state, 'b1');
    expect(run(slower, plan1).a.metrics.avgWaitMinutes).toBeGreaterThan(run(state, plan1).a.metrics.avgWaitMinutes);
  });

  it('includes customers already waiting, with the time they already waited', () => {
    const waiting: Ticket[] = Array.from({ length: 4 }, (_, i) => ({
      id: `w${i}`, token: `w${i}`, deviceId: null, branchId: 'b1', service: 'pawning', number: i + 1, displayNumber: 'P-001',
      status: 'waiting', source: 'walk-in', createdAt: START - 10 * 60_000, calledAt: null, completedAt: null, counterId: null,
    }));
    const state = { ...scenario(0, 1), tickets: waiting };
    const r = run(state, currentPlan(state, 'b1'), 60);
    expect(r.alreadyWaiting).toBe(4);
    expect(r.customersPerRun).toBe(4);
    expect(r.a.metrics.avgWaitMinutes).toBeGreaterThan(10);
    expect(r.a.queueTimeline[0]).toBe(3);
  });

  it('simulates from 11:00 with usual demand when the branch is closed', () => {
    const state = scenario(6, 1);
    const r = simulateWhatIf(state, 'b1', currentPlan(state, 'b1'), at(21));
    expect(r.ok && r.value).toMatchObject({ offHours: true, startsAt: '11:00' });
    expect(r.ok && r.value.assumptions[0]).toMatch(/closed right now/);
  });
});

describe('scenario B checks (staff training, D12)', () => {
  const state: DemoState = {
    ...scenario(6, 1, 2),
    staff: [person('s1', ['pawning']), person('s2', ['bills-payment']), person('s3', null), person('s4', ['pawning'], true)],
  };
  const base = currentPlan(state, 'b1');
  const fails = (p: CounterPlan[]) => simulateWhatIf(state, 'b1', p, START);

  it('refuses a teller known not to be trained for a service', () => {
    expect(fails(withCounter(base, 'c2', { isOpen: true, staffId: 's2' }))).toMatchObject({ ok: false, code: 'NOT_QUALIFIED' });
  });

  it('simulates unknown training only with a warning, never as a recommendation', () => {
    const r = fails(withCounter(base, 'c2', { isOpen: true, staffId: 's3' }));
    expect(r.ok).toBe(true);
    expect(r.ok && r.value.warnings[0]?.message).toMatch(/training is not recorded/);
  });

  it('refuses staff on a break, open counters with no teller, and one person at two counters', () => {
    expect(fails(withCounter(base, 'c2', { isOpen: true, staffId: 's4' }))).toMatchObject({ ok: false, code: 'VALIDATION_FAILED' });
    expect(fails(withCounter(base, 'c2', { isOpen: true, staffId: null }))).toMatchObject({ ok: false, error: expect.stringMatching(/needs a teller/) });
    expect(fails(withCounter(base, 'c2', { isOpen: true, staffId: 's1' }))).toMatchObject({ ok: false, error: expect.stringMatching(/at once/) });
  });

  it('refuses plans that skip counters or use services the branch does not offer', () => {
    expect(validatePlan(state, 'b1', base.slice(1))[0]?.severity).toBe('error');
    expect(fails(withCounter(base, 'c1', { service: 'insurance', capabilities: ['insurance'] }))).toMatchObject({ ok: false });
    expect(simulateWhatIf(state, 'b1', base, START, { horizonMinutes: 90 as 60 })).toMatchObject({ ok: false, code: 'VALIDATION_FAILED' });
    expect(simulateWhatIf(state, 'nope', base, START)).toMatchObject({ ok: false, code: 'NOT_FOUND' });
  });
});

describe('starting scenario B from recommendations', () => {
  it('applies each action as approval would', () => {
    const state = scenario(6, 2, 1);
    const base = currentPlan(state, 'b1');
    const next = planFromRecommendations(base, [
      { action: { type: 'open-counter', counterId: 'c3', staffId: 's3', service: 'pawning' } },
      { action: { type: 'add-capability', counterId: 'c1', service: 'bills-payment' } },
      { action: { type: 'reassign-counter', counterId: 'c2', service: 'bills-payment' } },
      { action: null },
    ] as never);
    expect(next.find((p) => p.counterId === 'c3')).toMatchObject({ isOpen: true, staffId: 's3', capabilities: ['pawning'] });
    expect(next.find((p) => p.counterId === 'c1')?.capabilities).toEqual(['pawning', 'bills-payment']);
    expect(next.find((p) => p.counterId === 'c2')).toMatchObject({ service: 'bills-payment', capabilities: ['bills-payment', 'pawning'] });
    expect(base.find((p) => p.counterId === 'c3')?.isOpen).toBe(false); // the current plan is not changed
  });
});
