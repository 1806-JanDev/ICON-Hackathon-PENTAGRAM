import type { ReactNode } from 'react';
import type { PulseLevel, TicketStatus } from '@branchpulse/shared';
import { cx, PULSE_LABELS } from '@/lib/format';

export type BadgeTone = 'neutral' | 'brand' | 'success' | 'warning' | 'danger';

const TONES: Record<BadgeTone, string> = {
  neutral: 'bg-slate-100 text-slate-700 ring-slate-200',
  brand: 'bg-brand-50 text-brand-700 ring-brand-200',
  success: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  warning: 'bg-amber-50 text-amber-800 ring-amber-200',
  danger: 'bg-red-50 text-red-700 ring-red-200',
};

interface BadgeProps {
  tone?: BadgeTone;
  children: ReactNode;
  className?: string;
}

export function Badge({ tone = 'neutral', children, className }: BadgeProps) {
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset',
        TONES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

const PULSE_TONES: Record<PulseLevel, BadgeTone> = {
  calm: 'success',
  busy: 'warning',
  crowded: 'danger',
  closed: 'neutral',
};

const PULSE_DOTS: Record<PulseLevel, string> = {
  calm: 'bg-pulse-calm',
  busy: 'bg-pulse-busy',
  crowded: 'bg-pulse-crowded',
  closed: 'bg-slate-400',
};

export function PulseBadge({ level }: { level: PulseLevel }) {
  return (
    <Badge tone={PULSE_TONES[level]}>
      <span className={cx('h-1.5 w-1.5 rounded-full', PULSE_DOTS[level])} aria-hidden="true" />
      {PULSE_LABELS[level]}
    </Badge>
  );
}

const STATUS: Record<TicketStatus, { label: string; tone: BadgeTone }> = {
  waiting: { label: 'Waiting', tone: 'brand' },
  serving: { label: 'Now serving', tone: 'success' },
  served: { label: 'Served', tone: 'neutral' },
  'no-show': { label: 'No-show', tone: 'warning' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
};

export function TicketStatusBadge({ status }: { status: TicketStatus }) {
  const { label, tone } = STATUS[status];
  return <Badge tone={tone}>{label}</Badge>;
}
