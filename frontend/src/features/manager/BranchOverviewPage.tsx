import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Card, PageHeader, PulseBadge, SelectField, StatCard } from '@/components/ui';
import { branchMetrics, branchPulse } from '@/domain/metrics';
import { REGIONS } from '@/domain/services';
import type { PulseLevel, RegionId } from '@/domain/types';
import { formatWait } from '@/lib/format';
import { useDemoStore } from '@/state/demo-store-context';

const LEVEL_ORDER: Record<PulseLevel, number> = { crowded: 0, busy: 1, calm: 2, closed: 3 };

export function BranchOverviewPage() {
  const { state, now } = useDemoStore();
  const [region, setRegion] = useState<RegionId | 'all'>('all');

  const rows = state.branches
    .filter((b) => region === 'all' || b.regionId === region)
    .map((b) => ({ branch: b, pulse: branchPulse(state, b.id), metrics: branchMetrics(state, b.id, now) }))
    .sort(
      (a, b) =>
        LEVEL_ORDER[a.pulse.level] - LEVEL_ORDER[b.pulse.level] ||
        (b.pulse.maxWaitMinutes ?? 0) - (a.pulse.maxWaitMinutes ?? 0),
    );

  const totals = rows.reduce(
    (acc, r) => ({
      waiting: acc.waiting + r.pulse.totalWaiting,
      served: acc.served + r.metrics.servedToday,
      hotspots: acc.hotspots + (r.pulse.level === 'crowded' ? 1 : 0),
    }),
    { waiting: 0, served: 0, hotspots: 0 },
  );

  return (
    <div>
      <PageHeader
        eyebrow="Area manager"
        title="All branches"
        description="Busiest branches first. Select a branch to open its dashboard."
        actions={
          <SelectField
            label="Region"
            value={region}
            onChange={(e) => setRegion(e.target.value as RegionId | 'all')}
            options={[{ value: 'all', label: 'All regions' }, ...REGIONS.map((r) => ({ value: r.id, label: r.name }))]}
          />
        }
      />
      <section aria-label="Region totals" className="mb-6 grid grid-cols-3 gap-3">
        <StatCard label="Waiting now" value={totals.waiting} />
        <StatCard label="Served today" value={totals.served} />
        <StatCard label="Crowded" value={totals.hotspots} hint="Branches" />
      </section>
      <Card>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[40rem] text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th scope="col" className="px-5 py-2 font-medium">Branch</th>
                <th scope="col" className="px-3 py-2 font-medium">Status</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Waiting</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Longest wait</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Counters</th>
                <th scope="col" className="px-5 py-2 text-right font-medium">Served today</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map(({ branch, pulse, metrics }) => (
                <tr key={branch.id} className="hover:bg-slate-50">
                  <td className="px-5 py-3">
                    <Link to={`/manager?branch=${branch.id}`} className="font-medium text-brand-700 hover:underline">
                      {branch.name}
                    </Link>
                    <p className="text-xs text-slate-500">
                      {branch.city} · {REGIONS.find((r) => r.id === branch.regionId)?.name}
                    </p>
                  </td>
                  <td className="px-3 py-3"><PulseBadge level={pulse.level} /></td>
                  <td className="px-3 py-3 text-right tabular-nums">{pulse.totalWaiting}</td>
                  <td className="whitespace-nowrap px-3 py-3 text-right">{formatWait(pulse.maxWaitMinutes)}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{pulse.openCounters}</td>
                  <td className="px-5 py-3 text-right tabular-nums">{metrics.servedToday}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
