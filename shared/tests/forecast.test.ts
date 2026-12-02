import { describe, expect, it } from 'vitest';
import { arrivalProfile, todayRatio } from '../src/domain/forecast';
import { predictBranch, projectIntervals } from '../src/domain/prediction';
import { localDateKey } from '../src/domain/time';
import type { DemoState, HistoryRow, Ticket } from '../src/domain/types';
import { at, emptyState } from './fixtures';

const DAY = 86_400_000;
const NOW = at(10, 30); // Wednesday 2 Dec 2026, 10:30

/** 14 past days: 10 arrivals per hour on Wednesdays, 4 on other days. */
function history(days = 14): HistoryRow[] {
  const rows: HistoryRow[] = [];
  for (let d = 1; d <= days; d += 1) {
    const date = localDateKey(NOW - d * DAY);
    const isWednesday = new Date(NOW - d * DAY).getDay() === 3;
    for (let hour = 8; hour <= 17; hour += 1) {
      const arrivals = isWednesday ? 10 : 4;
      rows.push({ branchId: 'b1', date, hour, service: 'pawning', arrivals, served: arrivals, noShows: 0 });
    }
  }
  return rows;
}

function arrivalsToday(count: number, fromHour: number, toHour: number): Ticket[] {
  return Array.from({ length: count }, (_, i) => {
    const createdAt = at(fromHour) + Math.floor((i / count) * (toHour - fromHour) * 3_600_000);
    return {
      id: `a${i}`, token: `a${i}`, deviceId: null, branchId: 'b1', service: 'pawning', number: i + 1, displayNumber: 'P-001',
      status: 'cancelled', source: 'walk-in', createdAt, calledAt: null, completedAt: createdAt, counterId: null,
    };
  });
}

describe('arrivalProfile', () => {
  it('weights the same weekday 3x', () => {
    const { profile, days } = arrivalProfile(history(), 3);
    // 2 Wednesdays x 3 x 10 + 12 other days x 4 = 108, total weight 18 → 6.
    expect(days).toBe(14);
    expect(profile[8]).toBeCloseTo(6);
    expect(profile[17]).toBeCloseTo(6);
  });
});

describe('todayRatio', () => {
  it('compares completed hours with the profile and clamps to [0.5, 2]', () => {
    const profile = { 8: 6, 9: 6, 10: 6 };
    expect(todayRatio(profile, { 8: 9, 9: 9 }, 10)).toBe(1.5);
    expect(todayRatio(profile, { 8: 50 }, 10)).toBe(2);
    expect(todayRatio(profile, {}, 10)).toBe(0.5);
    expect(todayRatio({}, {}, 10)).toBe(1);
  });
});

describe('projectIntervals', () => {
  it('runs the fluid queue model and counters needed at 85% utilisation', () => {
    const rows = projectIntervals({
      intervals: [{ startMinute: 600, expectedArrivals: 9 }, { startMinute: 660, expectedArrivals: 9 }, { startMinute: 720, expectedArrivals: 9 }],
      intervalMinutes: 60,
      startQueue: 0,
      effectiveCounters: 1,
      serviceMinutes: 9,
    });
    expect(rows.map((r) => r.projectedQueue)).toEqual([0, 2, 5]);
    expect(rows.map((r) => r.projectedWaitMinutes)).toEqual([0, 18, 45]);
    expect(rows[0]?.countersNeeded).toBe(2);
  });

  it('returns null wait when no counter is open', () => {
    const [row] = projectIntervals({ intervals: [{ startMinute: 600, expectedArrivals: 3 }], intervalMinutes: 60, startQueue: 2, effectiveCounters: 0, serviceMinutes: 5 });
    expect(row).toMatchObject({ projectedWaitMinutes: null, utilization: null, load: 'unstaffed' });
  });
});

describe('predictBranch (hourly)', () => {
  it('forecasts the rest of today from history and today so far (R8.1)', () => {
    const state: DemoState = { ...emptyState(), history: history(), tickets: arrivalsToday(18, 8, 10) };
    const f = predictBranch(state, 'b1', NOW);
    const pawning = f.services.find((s) => s.service === 'pawning');
    expect(f.confidence).toBe('low'); // bills-payment has no history
    expect(pawning?.confidence).toBe('normal');
    expect(pawning?.intervals.map((h) => h.hour)).toEqual([10, 11, 12, 13, 14, 15, 16, 17]);
    expect(pawning?.intervals[0]?.expectedArrivals).toBe(9); // 6 x 1.5, none yet this hour
    expect(pawning?.intervals.slice(0, 3).map((h) => h.projectedQueue)).toEqual([0, 2, 5]);
  });

  it('falls back to the network profile with under 7 days of history (R8.3)', () => {
    const state: DemoState = { ...emptyState(), history: history(5) };
    const pawning = predictBranch(state, 'b1', NOW).services.find((s) => s.service === 'pawning');
    expect(pawning?.confidence).toBe('low');
  });

  it('returns no hours after closing', () => {
    const f = predictBranch({ ...emptyState(), history: history() }, 'b1', at(19));
    expect(f.services.every((s) => s.intervals.length === 0)).toBe(true);
  });
});
