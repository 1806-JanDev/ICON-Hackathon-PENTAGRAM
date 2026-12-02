import { BUSINESS_HOURS, localDateKey, localHour, startOfLocalDay, weekdayOfKey } from './time';
import type { DemoState, HistoryRow, ServiceCode } from './types';

/**
 * Arrival forecast (design.md section 8, decision D5). Transparent on purpose:
 * an hour-of-day weighted moving average over the synthetic history, with the
 * same weekday weighted 3x, scaled by how busy today has been so far.
 * See docs/prediction-engine.md for assumptions and limitations.
 */

export const SAME_WEEKDAY_WEIGHT = 3;
export const MIN_HISTORY_DAYS = 7;
export const RATIO_BOUNDS = { min: 0.5, max: 2 } as const;
export const INTERVAL_OPTIONS = [15, 30, 60] as const;
export type IntervalMinutes = (typeof INTERVAL_OPTIONS)[number];

export type HourlyProfile = Record<number, number>;
export type Confidence = 'normal' | 'low';

/** λ(h): weighted mean arrivals per business hour for one service. */
export function arrivalProfile(rows: HistoryRow[], weekday: number): { profile: HourlyProfile; days: number } {
  const days = new Map<string, number>();
  for (const r of rows) days.set(r.date, weekdayOfKey(r.date) === weekday ? SAME_WEEKDAY_WEIGHT : 1);
  const totalWeight = [...days.values()].reduce((a, b) => a + b, 0);
  const profile: HourlyProfile = {};
  for (let h = BUSINESS_HOURS.first; h <= BUSINESS_HOURS.last; h += 1) profile[h] = 0;
  if (totalWeight === 0) return { profile, days: 0 };
  for (const r of rows) {
    if (profile[r.hour] === undefined) continue;
    profile[r.hour] = (profile[r.hour] ?? 0) + ((days.get(r.date) ?? 1) * r.arrivals) / totalWeight;
  }
  return { profile, days: days.size };
}

export interface TodayComparison {
  /** Arrivals the profile expected in today's completed hours. */
  expected: number;
  /** Arrivals that actually happened in those hours. */
  actual: number;
  /** actual / expected, clamped to RATIO_BOUNDS; 1 when nothing was expected. */
  ratio: number;
}

/** How today compares with the profile over completed hours. */
export function compareToday(profile: HourlyProfile, todayByHour: Record<number, number>, currentHour: number): TodayComparison {
  let expected = 0;
  let actual = 0;
  for (let h = BUSINESS_HOURS.first; h < Math.min(currentHour, BUSINESS_HOURS.last + 1); h += 1) {
    expected += profile[h] ?? 0;
    actual += todayByHour[h] ?? 0;
  }
  const ratio = expected === 0 ? 1 : Math.min(RATIO_BOUNDS.max, Math.max(RATIO_BOUNDS.min, actual / expected));
  return { expected: round1(expected), actual, ratio: Math.round(ratio * 100) / 100 };
}

export function todayRatio(profile: HourlyProfile, todayByHour: Record<number, number>, currentHour: number): number {
  return compareToday(profile, todayByHour, currentHour).ratio;
}

export interface ArrivalForecast {
  service: ServiceCode;
  profile: HourlyProfile;
  /** Distinct past days of history used. */
  historyDays: number;
  /** 'low' when the branch has under 7 days of history and the network profile is used. */
  confidence: Confidence;
  source: 'branch-history' | 'network-history';
  today: TodayComparison;
  todayByHour: Record<number, number>;
}

/** Forecast inputs for one service at one branch. */
export function forecastArrivals(state: DemoState, branchId: string, service: ServiceCode, now: number): ArrivalForecast {
  const today = localDateKey(now);
  const weekday = new Date(now).getDay();
  const past = state.history.filter((r) => r.date !== today && r.service === service);
  let { profile, days } = arrivalProfile(past.filter((r) => r.branchId === branchId), weekday);
  let source: ArrivalForecast['source'] = 'branch-history';
  if (days < MIN_HISTORY_DAYS) {
    // R8.3: fall back to the network-wide profile, divided by branch count.
    source = 'network-history';
    const network = arrivalProfile(past, weekday);
    const branchCount = Math.max(1, new Set(past.map((r) => r.branchId)).size);
    profile = Object.fromEntries(Object.entries(network.profile).map(([h, v]) => [h, v / branchCount]));
    days = network.days;
  }
  const dayStart = startOfLocalDay(now);
  const todayByHour: Record<number, number> = {};
  for (const t of state.tickets) {
    if (t.branchId !== branchId || t.service !== service || t.createdAt < dayStart || t.createdAt > now) continue;
    const h = localHour(t.createdAt);
    todayByHour[h] = (todayByHour[h] ?? 0) + 1;
  }
  return {
    service,
    profile,
    historyDays: days,
    confidence: source === 'branch-history' ? 'normal' : 'low',
    source,
    today: compareToday(profile, todayByHour, localHour(now)),
    todayByHour,
  };
}

export interface IntervalArrivals {
  /** Minutes since local midnight when the interval starts. */
  startMinute: number;
  expectedArrivals: number;
}

/**
 * Expected arrivals for each remaining interval of today. An hour's expected
 * arrivals are split evenly across its intervals (history is hourly). In the
 * current hour, arrivals already seen are subtracted and the rest is spread
 * over the intervals still to come.
 */
export function intervalArrivals(forecast: ArrivalForecast, now: number, intervalMinutes: IntervalMinutes): IntervalArrivals[] {
  const d = new Date(now);
  const nowMinute = d.getHours() * 60 + d.getMinutes();
  const firstStart = Math.max(BUSINESS_HOURS.first * 60, Math.floor(nowMinute / intervalMinutes) * intervalMinutes);
  const out: IntervalArrivals[] = [];
  for (let h = BUSINESS_HOURS.first; h <= BUSINESS_HOURS.last; h += 1) {
    const starts: number[] = [];
    for (let m = h * 60; m < (h + 1) * 60; m += intervalMinutes) if (m >= firstStart) starts.push(m);
    if (starts.length === 0) continue;
    const hourly = (forecast.profile[h] ?? 0) * forecast.today.ratio;
    const usual = (hourly * intervalMinutes) / 60;
    // Current hour: never more than the usual share, and never more than what is left of the hour's total.
    const remaining = Math.max(0, hourly - (forecast.todayByHour[h] ?? 0));
    const share = h === d.getHours() ? Math.min(usual, remaining / starts.length) : usual;
    for (const startMinute of starts) out.push({ startMinute, expectedArrivals: round1(share) });
  }
  return out;
}

export function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
