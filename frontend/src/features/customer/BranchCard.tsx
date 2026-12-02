import { Link } from 'react-router-dom';
import { Card, PulseBadge, ServiceIcon, buttonClasses } from '@/components/ui';
import type { BranchPulse } from '@/domain/metrics';
import { REGIONS } from '@/domain/services';
import type { Branch, ServiceCode } from '@/domain/types';
import { formatWait } from '@/lib/format';

interface BranchCardProps {
  branch: Branch;
  pulse: BranchPulse;
  /** When set, show the wait for this service instead of the branch maximum. */
  focusService?: ServiceCode;
}

export function BranchCard({ branch, pulse, focusService }: BranchCardProps) {
  const focus = focusService ? pulse.services.find((s) => s.service === focusService) : undefined;
  const wait = focus ? focus.estimatedWaitMinutes : pulse.maxWaitMinutes;
  const level = focus ? focus.level : pulse.level;
  return (
    <Card className="flex flex-col p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate font-semibold text-slate-900">{branch.name}</h3>
          <p className="text-sm text-slate-500">
            {branch.city} · {REGIONS.find((r) => r.id === branch.regionId)?.name}
          </p>
        </div>
        <PulseBadge level={level} />
      </div>
      <dl className="mt-4 grid grid-cols-3 gap-2 text-center">
        <div className="rounded-lg bg-slate-50 py-2">
          <dt className="text-[11px] uppercase tracking-wide text-slate-500">{focus ? 'Est. wait' : 'Longest wait'}</dt>
          <dd className="text-sm font-semibold text-slate-900">{formatWait(wait)}</dd>
        </div>
        <div className="rounded-lg bg-slate-50 py-2">
          <dt className="text-[11px] uppercase tracking-wide text-slate-500">Waiting</dt>
          <dd className="text-sm font-semibold text-slate-900">{focus ? focus.waiting : pulse.totalWaiting}</dd>
        </div>
        <div className="rounded-lg bg-slate-50 py-2">
          <dt className="text-[11px] uppercase tracking-wide text-slate-500">Counters</dt>
          <dd className="text-sm font-semibold text-slate-900">{pulse.openCounters} open</dd>
        </div>
      </dl>
      <div className="mt-4 flex flex-wrap gap-1.5" aria-label="Services offered">
        {branch.services.map((s) => (
          <ServiceIcon key={s} service={s} size="sm" />
        ))}
      </div>
      <p className="mt-3 text-xs text-slate-500">
        Open {branch.opensAt}–{branch.closesAt}
      </p>
      <Link
        to={`/customer/branches/${branch.id}`}
        className={buttonClasses('primary', 'md', true) + ' mt-4'}
        aria-label={`View ${branch.name} and get a ticket`}
      >
        View and get a ticket
      </Link>
    </Card>
  );
}
