import { useState } from 'react';
import { Link } from 'react-router-dom';
import { REGIONS, type PulseLevel, type RegionId } from '@branchpulse/shared';
import { Card, PageHeader, PulseBadge, SelectField, StatCard } from '@/components/ui';
import { formatWait } from '@/lib/format';
import { useOverview } from '@/services/queries';
import { QueryState } from '../shared/QueryState';

const LEVEL_ORDER: Record<PulseLevel, number> = { crowded: 0, busy: 1, calm: 2, closed: 3 };

export function BranchOverviewPage() {
  const query = useOverview();
  const [region, setRegion] = useState<RegionId | 'all'>('all');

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
      <QueryState query={query} loadingLabel="Loading branches">
        {(all) => {
          const rows = all
            .filter((r) => region === 'all' || r.regionId === region)
            .sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level] || (b.maxWaitMinutes ?? 0) - (a.maxWaitMinutes ?? 0));
          return (
            <>
              <section aria-label="Region totals" className="mb-6 grid grid-cols-3 gap-3">
                <StatCard label="Waiting now" value={rows.reduce((s, r) => s + r.totalWaiting, 0)} />
                <StatCard label="Served today" value={rows.reduce((s, r) => s + r.servedToday, 0)} />
                <StatCard label="Crowded" value={rows.filter((r) => r.level === 'crowded').length} hint="Branches" />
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
                      {rows.map((r) => (
                        <tr key={r.branchId} className="hover:bg-slate-50">
                          <td className="px-5 py-3">
                            <Link to={`/manager?branch=${r.branchId}`} className="font-medium text-brand-700 hover:underline">
                              {r.name}
                            </Link>
                            <p className="text-xs text-slate-500">
                              {r.city} · {REGIONS.find((x) => x.id === r.regionId)?.name}
                            </p>
                          </td>
                          <td className="px-3 py-3"><PulseBadge level={r.level} /></td>
                          <td className="px-3 py-3 text-right tabular-nums">{r.totalWaiting}</td>
                          <td className="whitespace-nowrap px-3 py-3 text-right">{formatWait(r.maxWaitMinutes)}</td>
                          <td className="px-3 py-3 text-right tabular-nums">{r.openCounters}</td>
                          <td className="px-5 py-3 text-right tabular-nums">{r.servedToday}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            </>
          );
        }}
      </QueryState>
    </div>
  );
}
