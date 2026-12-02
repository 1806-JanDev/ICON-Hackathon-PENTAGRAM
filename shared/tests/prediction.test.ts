import { describe, expect, it } from 'vitest';
import { intervalArrivals, forecastArrivals } from '../src/domain/forecast';
import { loadLevel, predictBranch, PREDICTION_DISCLAIMER, type ServicePrediction } from '../src/domain/prediction';
import { updateBranchServiceMinutes } from '../src/domain/settings';
import { localDateKey } from '../src/domain/time';
import type { Counter, DemoState, HistoryRow, Ticket } from '../src/domain/types';
import { at, counter, emptyState, unwrap } from './fixtures';

/**
 * Scenario tests for the prediction engine. Each scenario is synthetic: a
 * flat hourly arrival rate in the history, pawning at the configured 9 min,
 * and a known number of open counters, so every expected value can be
 * worked out by hand from the formulas in docs/prediction-engine.md.
 */

const DAY = 86_400_000;
const OPENING = at(8); // Wednesday 2 Dec 2026, 08:00

function history(arrivalsPerHour: number, days = 14, now = OPENING): HistoryRow[] {
  const rows: HistoryRow[] = [];
  for (let d = 1; d <= days; d += 1) {
    const date = localDateKey(now - d * DAY);
    for (let hour = 8; hour <= 17; hour += 1) {
      rows.push({ branchId: 'b1', date, hour, service: 'pawning', arrivals: arrivalsPerHour, served: arrivalsPerHour, noShows: 0 });
    }
  }
  return rows;
}

function scenario(arrivalsPerHour: number, openCounters: number, extra: Partial<DemoState> = {}): DemoState {
  const counters: Counter[] = Array.from({ length: openCounters }, (_, i) => counter({ id: `c${i + 1}`, label: `Counter ${i + 1}` }));
  return { ...emptyState(counters), history: history(arrivalsPerHour), ...extra };
}

function pawning(state: DemoState, now = OPENING, interval: 15 | 30 | 60 = 60): ServicePrediction {
  const p = predictBranch(state, 'b1', now, interval).services.find((s) => s.service === 'pawning');
  if (!p) throw new Error('no pawning prediction');
  return p;
}

function waitingTickets(count: number, createdAt: number): Ticket[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `w${i}`, token: `w${i}`, deviceId: null, branchId: 'b1', service: 'pawning', number: i + 1, displayNumber: 'P-001',
    status: 'waiting', source: 'walk-in', createdAt, calledAt: null, completedAt: null, counterId: null,
  }));
}

describe('low-demand scenario: 2 arrivals per hour, 2 counters', () => {
  const p = pawning(scenario(2, 2));

  it('forecasts the historical rate for every remaining hour', () => {
    expect(p.intervals).toHaveLength(10);
    expect(p.intervals.every((i) => i.expectedArrivals === 2)).toBe(true);
    expect(p.totals.expectedArrivals).toBe(20);
  });

  it('shows low utilisation, no queue and no wait', () => {
    // 2 x 9 min / (2 counters x 60 min) = 0.15
    expect(p.intervals[0]).toMatchObject({ utilization: 0.15, load: 'low', projectedQueue: 0, projectedWaitMinutes: 0, countersNeeded: 1 });
    expect(p.now).toEqual({ waiting: 0, estimatedWaitMinutes: 0, avgServiceMinutes: 9 });
  });

  it('expects 180 counter-minutes of work for the day', () => {
    expect(p.totals.workloadMinutes).toBe(180); // 20 arrivals x 9 min
  });
});

describe('normal scenario: 8 arrivals per hour, 2 counters', () => {
  const p = pawning(scenario(8, 2));

  it('stays in the normal band without a growing line', () => {
    // 8 x 9 / 120 = 0.6
    expect(p.intervals.map((i) => i.load)).toEqual(Array(10).fill('normal'));
    expect(p.intervals[0]?.utilization).toBe(0.6);
    expect(p.intervals.every((i) => i.projectedQueue === 0)).toBe(true);
  });

  it('needs 2 counters to stay under 85% utilisation', () => {
    expect(p.intervals[0]?.countersNeeded).toBe(2); // ceil(72 / 51)
  });

  it('includes people already waiting in the workload and wait', () => {
    // Checked in before opening, so they do not count as this hour's arrivals.
    const withLine = pawning(scenario(8, 2, { tickets: waitingTickets(4, at(7, 55)) }));
    expect(withLine.basis.startQueue).toBe(4);
    expect(withLine.intervals[0]).toMatchObject({ projectedQueue: 4, projectedWaitMinutes: 18, workloadMinutes: 108 });
    expect(withLine.now).toEqual({ waiting: 4, estimatedWaitMinutes: 18, avgServiceMinutes: 9 }); // 4 x 9 / 2
  });
});

describe('busy scenario', () => {
  it('12 arrivals per hour on 2 counters is busy but keeps up', () => {
    const p = pawning(scenario(12, 2));
    // 12 x 9 / 120 = 0.9: at or over 85%, under 100%
    expect(p.intervals[0]).toMatchObject({ utilization: 0.9, load: 'busy', countersNeeded: 3, projectedQueue: 0 });
  });

  it('20 arrivals per hour on 2 counters overloads, and the line grows each hour', () => {
    const p = pawning(scenario(20, 2));
    // Capacity 2 x 60 / 9 = 13.33 per hour, so the line grows by 6.67 an hour.
    expect(p.intervals[0]).toMatchObject({ utilization: 1.5, load: 'overloaded', countersNeeded: 4 }); // ceil(180 / 51)
    expect(p.intervals.slice(0, 4).map((i) => i.projectedQueue)).toEqual([0, 7, 13, 20]);
    expect(p.intervals[1]?.projectedWaitMinutes).toBe(32); // ceil(7 x 9 / 2)
    expect(p.totals).toMatchObject({ peakUtilization: 1.5, peakStartMinute: 480 });
  });

  it('a busier-than-usual morning raises the rest of the day, capped at 2x', () => {
    const now = at(10);
    const today = (count: number): Ticket[] =>
      Array.from({ length: count }, (_, i) => ({ ...waitingTickets(1, at(8) + i * 60_000)[0]!, id: `t${i}`, status: 'served' as const }));
    const p1 = pawning(scenario(8, 2, { tickets: today(24) }), now); // 24 vs 16 expected -> 1.5x
    expect(p1.basis).toMatchObject({ todayExpected: 16, todayActual: 24, todayRatio: 1.5 });
    expect(p1.intervals[1]?.expectedArrivals).toBe(12);
    const p2 = pawning(scenario(8, 2, { tickets: today(80) }), now);
    expect(p2.basis.todayRatio).toBe(2);
  });
});

describe('time intervals', () => {
  it('splits an hour evenly into 30-minute intervals with the same utilisation', () => {
    const p = pawning(scenario(8, 2), OPENING, 30);
    expect(p.intervals).toHaveLength(20);
    expect(p.intervals[0]).toMatchObject({ startMinute: 480, expectedArrivals: 4, utilization: 0.6 });
    expect(p.intervals[1]?.startMinute).toBe(510);
  });

  it('subtracts arrivals already seen this hour and starts at the current interval', () => {
    const state = scenario(8, 2);
    const forecast = forecastArrivals(state, 'b1', 'pawning', at(10, 40));
    forecast.today.ratio = 1; // isolate the split from the today adjustment
    forecast.todayByHour[10] = 6;
    const rows = intervalArrivals(forecast, at(10, 40), 15);
    expect(rows[0]).toEqual({ startMinute: 630, expectedArrivals: 1 }); // (8 - 6) over 10:30 and 10:45
    expect(rows[1]).toEqual({ startMinute: 645, expectedArrivals: 1 });
    expect(rows[2]).toEqual({ startMinute: 660, expectedArrivals: 2 });
  });

  it('never gives the current hour more than the usual share per interval', () => {
    const forecast = forecastArrivals(scenario(8, 2), 'b1', 'pawning', at(10, 40));
    forecast.today.ratio = 1;
    const rows = intervalArrivals(forecast, at(10, 40), 15);
    expect(rows.slice(0, 2).map((r) => r.expectedArrivals)).toEqual([2, 2]); // not 8 / 2
  });

  it('returns no intervals after closing', () => {
    expect(pawning(scenario(8, 2), at(18, 5)).intervals).toEqual([]);
  });
});

describe('configurable service durations', () => {
  it('uses the branch service time and says so', () => {
    const state = unwrap(updateBranchServiceMinutes(scenario(8, 2), 'b1', { pawning: 15 })).state;
    const p = pawning(state);
    expect(p.basis).toMatchObject({ serviceMinutes: 15, serviceMinutesSource: 'branch' });
    expect(p.intervals[0]?.utilization).toBe(1); // 8 x 15 / 120
    expect(p.explanation).toContain('Service time: 15 min per Pawning customer (branch setting).');
  });
});

describe('edge cases', () => {
  it('marks a service with demand but no counter as unstaffed', () => {
    const p = pawning(scenario(8, 0));
    expect(p.intervals[0]).toMatchObject({ utilization: null, load: 'unstaffed', projectedWaitMinutes: null });
  });

  it('classifies load bands at the thresholds', () => {
    expect(loadLevel(0, 0, 0)).toBe('idle');
    expect(loadLevel(0.49, 1, 0)).toBe('low');
    expect(loadLevel(0.5, 1, 0)).toBe('normal');
    expect(loadLevel(0.85, 1, 0)).toBe('busy');
    expect(loadLevel(1, 1, 0)).toBe('busy');
    expect(loadLevel(1.01, 1, 0)).toBe('overloaded');
    expect(loadLevel(null, 1, 0)).toBe('unstaffed');
  });

  it('falls back to network history with low confidence and says so', () => {
    const p = pawning(scenario(8, 2, { history: history(8, 3) }));
    expect(p.confidence).toBe('low');
    expect(p.basis.arrivalSource).toBe('network-history');
    expect(p.explanation[0]).toContain('Low confidence');
  });

  it('is deterministic and never changes the state', () => {
    const state = scenario(12, 2, { tickets: waitingTickets(3, OPENING) });
    const before = JSON.stringify(state);
    expect(predictBranch(state, 'b1', OPENING)).toEqual(predictBranch(state, 'b1', OPENING));
    expect(JSON.stringify(state)).toBe(before);
  });
});

describe('transparency', () => {
  it('explains every input in plain English', () => {
    const p = pawning(scenario(8, 2));
    expect(p.explanation).toEqual([
      "Arrivals: average for each hour over 14 past days of this branch's synthetic history, with the same weekday counted 3x.",
      'Today: no completed business hours yet, so no adjustment (1x).',
      'Service time: 9 min per Pawning customer (network setting).',
      'Capacity: 2 effective counters (2 primary + 0 backup at 50%).',
      'Wait = people ahead x service minutes / effective counters.',
      'Queue: each interval adds expected arrivals and removes what open counters can serve.',
      'Utilisation = arrivals x service minutes / counter minutes available. Counters needed keep it at or under 85%.',
    ]);
  });

  it('states that results are not based on real Cebuana data', () => {
    const p = predictBranch(scenario(8, 2), 'b1', OPENING);
    expect(p.disclaimer).toBe(PREDICTION_DISCLAIMER);
    expect(p.disclaimer).toMatch(/synthetic/);
    expect(p.disclaimer).toMatch(/Not trained on or validated against real Cebuana data/);
  });
});
