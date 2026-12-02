import { describe, expect, it } from 'vitest';
import { estimateWaitMinutes, pulseLevelFor } from '../src/domain/wait-time';

describe('estimateWaitMinutes', () => {
  it('returns null when no counter is open', () => {
    expect(estimateWaitMinutes({ peopleAhead: 3, openCounters: 0, avgServiceMinutes: 5 })).toBeNull();
  });

  it('returns 0 when nobody is ahead', () => {
    expect(estimateWaitMinutes({ peopleAhead: 0, openCounters: 2, avgServiceMinutes: 5 })).toBe(0);
  });

  it('divides work across open counters and rounds up', () => {
    expect(estimateWaitMinutes({ peopleAhead: 5, openCounters: 2, avgServiceMinutes: 3 })).toBe(8);
  });
});

describe('pulseLevelFor', () => {
  it.each([
    [null, 'closed'],
    [0, 'calm'],
    [14, 'calm'],
    [15, 'busy'],
    [30, 'crowded'],
  ] as const)('maps %s minutes to %s', (minutes, level) => {
    expect(pulseLevelFor(minutes)).toBe(level);
  });
});
