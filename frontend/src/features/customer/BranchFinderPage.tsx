import { useMemo, useState } from 'react';
import { REGIONS, SERVICE_CODES, getService, type BranchSummary, type RegionId, type ServiceCode } from '@branchpulse/shared';
import { EmptyState, PageHeader, SelectField, TextField } from '@/components/ui';
import { useBranches } from '@/services/queries';
import { QueryState } from '../shared/QueryState';
import { BranchCard } from './BranchCard';

type SortKey = 'wait' | 'name';

function waitFor(b: BranchSummary, focus: ServiceCode | undefined): number {
  const wait = focus ? b.pulse.services.find((s) => s.service === focus)?.estimatedWaitMinutes : b.pulse.maxWaitMinutes;
  return wait ?? Infinity; // no open counter sorts last (R1.5)
}

export function BranchFinderPage() {
  const query = useBranches();
  const [text, setText] = useState('');
  const [region, setRegion] = useState<RegionId | 'all'>('all');
  const [service, setService] = useState<ServiceCode | 'all'>('all');
  const [sort, setSort] = useState<SortKey>('wait');
  const focus = service === 'all' ? undefined : service;

  const results = useMemo(() => {
    const q = text.trim().toLowerCase();
    return (query.data ?? [])
      .filter((b) => region === 'all' || b.regionId === region)
      .filter((b) => !focus || b.services.includes(focus))
      .filter((b) => !q || `${b.name} ${b.city}`.toLowerCase().includes(q))
      .sort((a, b) => (sort === 'name' ? a.name.localeCompare(b.name) : waitFor(a, focus) - waitFor(b, focus)));
  }, [query.data, text, region, focus, sort]);

  return (
    <div>
      <PageHeader
        eyebrow="Customer"
        title="Find a branch"
        description="Compare live wait times, then get a queue ticket before you leave home."
      />
      <div className="mb-6 grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-4">
        <TextField label="Search" placeholder="Branch or city" value={text} onChange={(e) => setText(e.target.value)} type="search" />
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
          options={[{ value: 'all', label: 'Any service' }, ...SERVICE_CODES.map((s) => ({ value: s, label: getService(s).label }))]}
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
      <QueryState query={query} loadingLabel="Loading branches">
        {() =>
          results.length === 0 ? (
            <EmptyState title="No branches match" description="Try another search, region or service." />
          ) : (
            <>
              <p className="mb-3 text-sm text-slate-500" aria-live="polite">
                {results.length} {results.length === 1 ? 'branch' : 'branches'}
              </p>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {results.map((branch) => (
                  <BranchCard key={branch.id} branch={branch} focusService={focus} />
                ))}
              </div>
            </>
          )
        }
      </QueryState>
    </div>
  );
}
