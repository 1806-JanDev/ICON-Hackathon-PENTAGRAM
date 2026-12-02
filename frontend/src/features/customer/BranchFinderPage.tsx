import { useMemo, useState } from 'react';
import { EmptyState, PageHeader, SelectField, TextField } from '@/components/ui';
import { branchPulse } from '@/domain/metrics';
import { REGIONS, SERVICE_CODES, getService } from '@/domain/services';
import type { RegionId, ServiceCode } from '@/domain/types';
import { useDemoStore } from '@/state/demo-store-context';
import { BranchCard } from './BranchCard';

type SortKey = 'wait' | 'name';

export function BranchFinderPage() {
  const { state } = useDemoStore();
  const [query, setQuery] = useState('');
  const [region, setRegion] = useState<RegionId | 'all'>('all');
  const [service, setService] = useState<ServiceCode | 'all'>('all');
  const [sort, setSort] = useState<SortKey>('wait');

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    const focus = service === 'all' ? undefined : service;
    return state.branches
      .filter((b) => region === 'all' || b.regionId === region)
      .filter((b) => !focus || b.services.includes(focus))
      .filter((b) => !q || `${b.name} ${b.city}`.toLowerCase().includes(q))
      .map((b) => ({ branch: b, pulse: branchPulse(state, b.id) }))
      .sort((a, b) => {
        if (sort === 'name') return a.branch.name.localeCompare(b.branch.name);
        const waitOf = (p: typeof a.pulse) =>
          (focus ? p.services.find((s) => s.service === focus)?.estimatedWaitMinutes : p.maxWaitMinutes) ?? Infinity;
        return waitOf(a.pulse) - waitOf(b.pulse);
      });
  }, [state, query, region, service, sort]);

  return (
    <div>
      <PageHeader
        eyebrow="Customer"
        title="Find a branch"
        description="Compare live wait times, then get a queue ticket before you leave home."
      />
      <div className="mb-6 grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-4">
        <TextField
          label="Search"
          placeholder="Branch or city"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          type="search"
        />
        <SelectField
          label="Region"
          value={region}
          onChange={(e) => setRegion(e.target.value as RegionId | 'all')}
          options={[{ value: 'all', label: 'All regions' }, ...REGIONS.map((r) => ({ value: r.id, label: r.name }))]}
        />
        <SelectField
          label="Service"
          value={service}
          onChange={(e) => setService(e.target.value as ServiceCode | 'all')}
          options={[
            { value: 'all', label: 'Any service' },
            ...SERVICE_CODES.map((s) => ({ value: s, label: getService(s).label })),
          ]}
        />
        <SelectField
          label="Sort by"
          value={sort}
          onChange={(e) => setSort(e.target.value as SortKey)}
          options={[
            { value: 'wait', label: 'Shortest wait' },
            { value: 'name', label: 'Name' },
          ]}
        />
      </div>
      {results.length === 0 ? (
        <EmptyState title="No branches match" description="Try another search, region or service." />
      ) : (
        <>
          <p className="mb-3 text-sm text-slate-500" aria-live="polite">
            {results.length} {results.length === 1 ? 'branch' : 'branches'}
          </p>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {results.map(({ branch, pulse }) => (
              <BranchCard key={branch.id} branch={branch} pulse={pulse} focusService={service === 'all' ? undefined : service} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
