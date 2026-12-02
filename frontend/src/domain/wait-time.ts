import type { PulseLevel } from './types';

export interface WaitEstimateInput {
  /** Customers in front of this person (0 means next). */
  peopleAhead: number;
  openCounters: number;
  avgServiceMinutes: number;
}

/**
 * Rule-based wait estimate in minutes (see product.md, feature 6).
 * Returns null when no counter is open for the service, because no honest
 * estimate is possible.
 */
export function estimateWaitMinutes({
  peopleAhead,
  openCounters,
  avgServiceMinutes,
}: WaitEstimateInput): number | null {
  if (openCounters <= 0) return null;
  if (peopleAhead <= 0) return 0;
  return Math.ceil((peopleAhead * avgServiceMinutes) / openCounters);
}

/** Thresholds (minutes) used to colour a branch or service pulse. */
export const PULSE_THRESHOLDS = { busy: 15, crowded: 30 } as const;

export function pulseLevelFor(waitMinutes: number | null): PulseLevel {
  if (waitMinutes === null) return 'closed';
  if (waitMinutes >= PULSE_THRESHOLDS.crowded) return 'crowded';
  if (waitMinutes >= PULSE_THRESHOLDS.busy) return 'busy';
  return 'calm';
}
