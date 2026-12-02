import { describe, expect, it } from 'vitest';
import type { BranchPrediction, PredictedInterval, ServicePrediction } from '../src/domain/prediction';
import { branchPulse } from '../src/domain/metrics';
import { joinQueue } from '../src/domain/queue';
import { MAX_RECOMMENDATIONS, recommend } from '../src/domain/recommendations';
import type { Branch, Counter, DemoState, ServiceCode } from '../src/domain/types';
import { at, BRANCH, counter, emptyState } from './fixtures';

const NOW = at(11);

function waiting(state: DemoState, service: ServiceCode, count: number): DemoState {
  let next = state;
  for (let i = 0; i < count; i += 1) {
    const id = `${service}-${i}`;
    const r = joinQueue(next, { branchId: 'b1', service, now: at(10, i), id, token: id, source: 'walk-in', deviceId: null });
    if (!r.ok) throw new Error(r.error);
    next = r.state;
  }
  return next;
}

/** Minimal hourly prediction for one service: only the fields the rules read. */
function prediction(service: ServicePrediction['service'], effectiveCounters: number, hours: Array<Pick<PredictedInterval, 'hour' | 'expectedArrivals' | 'countersNeeded'>>): BranchPrediction {
  const intervals: PredictedInterval[] = hours.map((h) => ({
    ...h, startMinute: h.hour * 60, projectedQueue: 0, projectedWaitMinutes: 0, workloadMinutes: 0, utilization: null, load: 'normal',
  }));
  return {
    generatedAt: NOW, intervalMinutes: 60, confidence: 'normal', disclaimer: 'test',
    services: [{
      service, confidence: 'normal', now: { waiting: 0, estimatedWaitMinutes: null },
      totals: { expectedArrivals: 0, workloadMinutes: 0, peakUtilization: null, peakStartMinute: null },
      basis: {
        primaryCounters: effectiveCounters, backupCounters: 0, effectiveCounters, arrivalSource: 'branch-history', historyDays: 14,
        sameWeekdayWeight: 3, todayExpected: 0, todayActual: 0, todayRatio: 1, serviceMinutes: 9, serviceMinutesSource: 'network', startQueue: 0,
      },
      explanation: [], intervals,
    }],
  };
}

const run = (state: DemoState, forecast: BranchPrediction | null = null) =>
  recommend(branchPulse(state, 'b1', NOW), forecast, state.counters);

describe('recommend', () => {
  it('rule 1: unstaffed line → open a closed counter (R9.1)', () => {
    const state = waiting(emptyState([counter(), counter({ id: 'c2', label: 'Counter 2', isOpen: false })]), 'bills-payment', 3);
    expect(run(state)[0]).toMatchObject({
      priority: 1,
      kind: 'open-counter',
      counterId: 'c2',
      message: '3 waiting for Bills payment with no counter. Open Counter 2 for Bills payment.',
    });
  });

  it('rule 1: crowded line → open a closed counter (R9.2)', () => {
    const state = waiting(emptyState([counter(), counter({ id: 'c2', label: 'Counter 2', isOpen: false })]), 'pawning', 5);
    expect(run(state)[0]).toMatchObject({ kind: 'open-counter', service: 'pawning', counterId: 'c2' });
  });

  it('rule 1: uses an idle counter when none is closed', () => {
    const state = waiting(emptyState([counter(), counter({ id: 'c2', label: 'Counter 2', service: 'bills-payment' })]), 'pawning', 5);
    expect(run(state)[0]).toMatchObject({ kind: 'assign-service', counterId: 'c2', message: expect.stringContaining('Move Counter 2 to Pawning') });
  });

  it('says when no spare counter exists', () => {
    const state = waiting(emptyState([counter()]), 'pawning', 5);
    expect(run(state)[0]?.message).toContain('No spare counter');
  });

  it('rule 2: coming peak → add counters ahead (R9.3)', () => {
    const forecast = prediction('pawning', 1, [
      { hour: 11, expectedArrivals: 5, countersNeeded: 1 },
      { hour: 12, expectedArrivals: 16, countersNeeded: 3 },
    ]);
    expect(run(emptyState(), forecast)).toEqual([
      expect.objectContaining({ priority: 2, kind: 'add-ahead', message: 'Expect about 16 Pawning arrivals at 12 PM. Add 2 counters before 12 PM.' }),
    ]);
  });

  it('rule 2 ignores fewer than one expected arrival', () => {
    const forecast = prediction('insurance', 0, [
      { hour: 11, expectedArrivals: 0.4, countersNeeded: 1 },
      { hour: 12, expectedArrivals: 0.4, countersNeeded: 1 },
    ]);
    expect(run(emptyState(), forecast)).toEqual([]);
  });

  it('rule 3: idle counter while another line is busy (R9.4)', () => {
    const state = waiting(emptyState([counter(), counter({ id: 'c2', label: 'Counter 2', service: 'bills-payment' })]), 'pawning', 2);
    expect(run(state)).toEqual([expect.objectContaining({ priority: 3, kind: 'move-counter', counterId: 'c2' })]);
  });

  it(`caps output at ${MAX_RECOMMENDATIONS} (R9.5)`, () => {
    const branch: Branch = { ...BRANCH, services: ['pawning', 'bills-payment'] };
    const idle: Counter[] = Array.from({ length: 7 }, (_, i) => counter({ id: `x${i}`, label: `Counter ${i + 2}`, service: 'bills-payment' }));
    const state = waiting({ ...emptyState([counter(), ...idle]), branches: [branch] }, 'pawning', 2);
    expect(run(state)).toHaveLength(MAX_RECOMMENDATIONS);
  });

  it('never changes state (R9.6)', () => {
    const state = waiting(emptyState([counter(), counter({ id: 'c2', isOpen: false })]), 'pawning', 6);
    const before = JSON.parse(JSON.stringify(state)) as DemoState;
    run(state);
    expect(state).toEqual(before);
  });

  it('returns nothing for a calm branch', () => {
    expect(run(waiting(emptyState(), 'pawning', 1))).toEqual([]);
  });
});
