/** Local-time helpers. All BranchPulse business times are branch-local. */

export const MINUTE_MS = 60_000;
export const HOUR_MS = 60 * MINUTE_MS;
export const DAY_MS = 24 * HOUR_MS;

/** First and last business hour (an hour h covers h:00 to h:59). */
export const BUSINESS_HOURS = { first: 8, last: 17 } as const;

export function localDateKey(timestamp: number): string {
  const d = new Date(timestamp);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
}

export function startOfLocalDay(timestamp: number): number {
  const d = new Date(timestamp);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function localHour(timestamp: number): number {
  return new Date(timestamp).getHours();
}

/** Weekday of a YYYY-MM-DD key, 0 = Sunday. */
export function weekdayOfKey(dateKey: string): number {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1).getDay();
}

export function businessHourList(): number[] {
  const hours: number[] = [];
  for (let h = BUSINESS_HOURS.first; h <= BUSINESS_HOURS.last; h += 1) hours.push(h);
  return hours;
}
