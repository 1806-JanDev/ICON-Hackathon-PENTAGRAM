import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  getService,
  planFromRecommendations,
  type BranchSummary,
  type CounterPlanView,
  type CounterView,
  type Recommendation,
  type RecommendationView,
  type ServiceCode,
  type StaffView,
  type WhatIfView,
} from '@branchpulse/shared';
import { Button, Card, CardHeader, PageHeader, SelectField, Switch } from '@/components/ui';
import { cx } from '@/lib/format';
import { errorMessage } from '@/services/data-source';
import { useBranches, useCounters, useRecommendations, useStaff, useWhatIf } from '@/services/queries';
import { BranchPicker } from '../shared/BranchPicker';
import { CapabilityPicker } from '../shared/CapabilityPicker';
import { QueryState } from '../shared/QueryState';
import { useBranchParam } from '../shared/useBranchParam';
import { WhatIfResults } from './WhatIfResults';

type Horizon = 60 | 120 | 180;

export function WhatIfPage() {
  const branches = useBranches();
  const [branch, setBranch] = useBranchParam(branches.data);
  return (
    <div>
      <PageHeader
        eyebrow="Branch manager"
        title="What-if simulator"
        description="Compare the counters and staff you have now (A) with changes you are considering (B). Both are played with the same simulated customers, so the difference comes only from the change. Nothing in the branch changes here."
      />
      <QueryState query={branches} loadingLabel="Loading branches">
        {(list) =>
          branch ? (
            <>
              <div className="mb-6 max-w-md">
                <BranchPicker branches={list} value={branch.id} onChange={setBranch} />
              </div>
              <BranchWhatIf key={branch.id} branch={branch} />
            </>
          ) : null
        }
      </QueryState>
    </div>
  );
}

function toPlan(c: CounterView): CounterPlanView {
  return { counterId: c.id, isOpen: c.isOpen, service: c.service, capabilities: [...c.capabilities], staffId: c.staffId };
}

/** Recommendation views back to engine actions, so B starts exactly where approval would leave it. */
function fromRecommendations(plan: CounterPlanView[], recs: RecommendationView[]): CounterPlanView[] {
  const actions = recs
    .filter((r) => r.kind !== 'call-in-staff' && r.counterId)
    .map((r) => ({ action: { type: r.kind, counterId: r.counterId, staffId: r.staffId, service: r.service } }) as unknown as Recommendation);
  return planFromRecommendations(plan, actions);
}

function BranchWhatIf({ branch }: { branch: BranchSummary }) {
  const counters = useCounters(branch.id);
  const staff = useStaff(branch.id);
  const recommendations = useRecommendations(branch.id);
  const whatIf = useWhatIf(branch.id);
  const [plan, setPlan] = useState<CounterPlanView[] | null>(null);
  const [horizon, setHorizon] = useState<Horizon>(120);
  const [result, setResult] = useState<WhatIfView | null>(null);
  const [error, setError] = useState<string | null>(null);

  return (
    <QueryState query={counters} loadingLabel="Loading counters">
      {(list) => {
        const current = list.map(toPlan);
        const planB = plan ?? current;
        const staffList = staff.data ?? [];
        const applicable = (recommendations.data ?? []).filter((r) => r.kind !== 'call-in-staff' && r.counterId);
        const update = (counterId: string, change: Partial<CounterPlanView>) => {
          setPlan(planB.map((p) => (p.counterId === counterId ? { ...p, ...change } : p)));
          setError(null);
        };
        const run = () => {
          setError(null);
          whatIf.mutate(
            { horizonMinutes: horizon, scenarioB: planB },
            { onSuccess: (r) => setResult(r), onError: (e) => { setResult(null); setError(errorMessage(e)); } },
          );
        };
        const changed = planB.filter((p) => JSON.stringify(p) !== JSON.stringify(current.find((c) => c.counterId === p.counterId))).length;

        return (
          <div className="space-y-6">
            <Card>
              <CardHeader
                title="Scenario B: proposed changes"
                description={`Scenario A is the branch as it is now. Change counters below to build B. ${changed} counter${changed === 1 ? '' : 's'} changed.`}
                action={
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="secondary" disabled={applicable.length === 0} onClick={() => setPlan(fromRecommendations(current, applicable))}>
                      Start from recommendations{applicable.length ? ` (${applicable.length})` : ''}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => { setPlan(null); setError(null); }}>
                      Reset to current
                    </Button>
                  </div>
                }
              />
              <ul className="divide-y divide-slate-100">
                {planB.map((p) => {
                  const now = list.find((c) => c.id === p.counterId);
                  const a = current.find((c) => c.counterId === p.counterId);
                  if (!now || !a) return null;
                  const isChanged = JSON.stringify(p) !== JSON.stringify(a);
                  return (
                    <li key={p.counterId} className={cx('grid gap-3 px-5 py-4 lg:grid-cols-[minmax(0,1fr)_auto_12rem_12rem] lg:items-center', isChanged && 'bg-brand-50/60')}>
                      <div className="min-w-0">
                        <p className="font-medium text-slate-900">
                          {now.label}
                          {isChanged && <span className="ml-2 rounded bg-brand-100 px-1.5 py-0.5 text-xs font-semibold text-brand-800">Changed in B</span>}
                        </p>
                        <p className="text-xs text-slate-500">A (now): {describe(a, staffList)}</p>
                        <div className="mt-2">
                          <CapabilityPicker
                            counter={{ label: now.label, service: p.service, capabilities: p.capabilities }}
                            services={branch.services}
                            onChange={(capabilities) => update(p.counterId, { capabilities })}
                          />
                        </div>
                      </div>
                      <Switch checked={p.isOpen} label={`${now.label} open in B`} hideLabel onChange={(isOpen) => update(p.counterId, { isOpen })} />
                      <SelectField
                        label={`${now.label} teller in B`}
                        value={p.staffId ?? ''}
                        onChange={(e) => update(p.counterId, { staffId: e.target.value || null })}
                        options={[{ value: '', label: 'No one' }, ...staffList.map((s) => ({ value: s.id, label: staffOption(s) }))]}
                      />
                      <SelectField
                        label={`${now.label} primary service`}
                        value={p.service}
                        onChange={(e) => {
                          const service = e.target.value as ServiceCode;
                          update(p.counterId, { service, capabilities: p.capabilities.includes(service) ? p.capabilities : [service, ...p.capabilities] });
                        }}
                        options={branch.services.map((s) => ({ value: s, label: getService(s).label }))}
                      />
                    </li>
                  );
                })}
              </ul>
              <div className="flex flex-wrap items-end gap-3 border-t border-slate-100 px-5 py-4">
                <SelectField
                  className="w-48"
                  label="Simulate the next"
                  value={String(horizon)}
                  onChange={(e) => setHorizon(Number(e.target.value) as Horizon)}
                  options={[
                    { value: '60', label: '1 hour' },
                    { value: '120', label: '2 hours' },
                    { value: '180', label: '3 hours' },
                  ]}
                />
                <Button onClick={run} disabled={whatIf.isPending}>
                  {whatIf.isPending ? 'Simulating…' : 'Run simulation'}
                </Button>
                <p className="text-xs text-slate-500">Training is checked: a teller can’t be given a service they are known not to be trained for.</p>
              </div>
              {error && (
                <p role="alert" className="border-t border-red-100 bg-red-50 px-5 py-3 text-sm text-red-800">
                  {error}
                </p>
              )}
            </Card>

            {result && <WhatIfResults result={result} />}
            {!result && !error && (
              <p className="text-sm text-slate-500">
                Tip: press <strong>Start from recommendations</strong> to test the advice on the{' '}
                <Link className="font-medium text-brand-700 hover:underline" to={`/manager?branch=${branch.id}`}>
                  dashboard
                </Link>{' '}
                before approving it.
              </p>
            )}
          </div>
        );
      }}
    </QueryState>
  );
}

function staffOption(s: StaffView): string {
  const where = s.status === 'on-break' ? ' · on break' : s.counterLabel ? ` · now at ${s.counterLabel}` : ' · available';
  const training = s.qualifications === null ? 'training not recorded' : s.qualifications.map((q) => getService(q).shortLabel).join(', ');
  return `${s.label} (${training})${where}`;
}

function describe(p: CounterPlanView, staff: StaffView[]): string {
  if (!p.isOpen) return 'Closed';
  const who = staff.find((s) => s.id === p.staffId)?.label ?? 'No one';
  const backups = p.capabilities.filter((s) => s !== p.service).map((s) => getService(s).shortLabel);
  return `Open · ${who} · ${getService(p.service).label}${backups.length ? ` (+ ${backups.join(', ')})` : ''}`;
}
