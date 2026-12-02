import type { PulseLevel } from '@branchpulse/shared';

export function formatWait(minutes: number | null): string {
  if (minutes === null) return 'No counter open';
  if (minutes === 0) return 'No wait';
  if (minutes < 60) return `~${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `~${h} hr` : `~${h} hr ${m} min`;
}

export function formatMinutes(value: number | null): string {
  return value === null ? '—' : `${value} min`;
}

export function formatClock(timestamp: number | string): string {
  return new Date(timestamp).toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' });
}

export function minutesSince(timestamp: number | string, now: number | string = Date.now()): number {
  return Math.max(0, Math.floor((new Date(now).getTime() - new Date(timestamp).getTime()) / 60_000));
}

export function formatHour(hour: number): string {
  const suffix = hour < 12 ? 'AM' : 'PM';
  const h = hour % 12 === 0 ? 12 : hour % 12;
  return `${h} ${suffix}`;
}

export const PULSE_LABELS: Record<PulseLevel, string> = {
  calm: 'Calm',
  busy: 'Busy',
  crowded: 'Crowded',
  closed: 'Closed',
};

/** Joins class names, skipping falsy values. */
export function cx(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(' ');
}

/** "13:30" → "1:30 PM"; whole hours drop the minutes ("1 PM"). */
export function formatClockTime(hhmm: string): string {
  const [h = 0, m = 0] = hhmm.split(':').map(Number);
  return m === 0 ? formatHour(h) : `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

export function formatPercent(ratio: number | null): string {
  return ratio === null ? '—' : `${Math.round(ratio * 100)}%`;
}
