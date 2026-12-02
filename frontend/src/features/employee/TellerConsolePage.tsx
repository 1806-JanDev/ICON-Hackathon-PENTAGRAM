import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { getService, type BranchSummary, type CounterView, type ServiceCode } from '@branchpulse/shared';
import { Badge, Button, Card, CardBody, CardHeader, EmptyState, PageHeader, SelectField, ServiceIcon, Switch, useToast } from '@/components/ui';
import { formatWait, minutesSince } from '@/lib/format';
import { errorMessage } from '@/services/data-source';
import { useBranches, useCounterAction, useCounters, useQueue, type CounterAction } from '@/services/queries';
import { BranchPicker } from '../shared/BranchPicker';
import { QueryState } from '../shared/QueryState';
import { useBranchParam } from '../shared/useBranchParam';

export function TellerConsolePage() {
  const branches = useBranches();
  const [branch, setBranch] = useBranchParam(branches.data);
  return (
    <div>
      <PageHeader eyebrow="Employee" title="Teller console" description="Call, serve and transfer customers for your counter." />
      <QueryState query={branches} loadingLabel="Loading branches">
        {(list) => (branch ? <Console key={branch.id} branches={list} branch={branch} onBranch={setBranch} /> : null)}
      </QueryState>
    </div>
  );
}

interface ConsoleProps {
  branches: BranchSummary[];
  branch: BranchSummary;
  onBranch: (id: string) => void;
}

function Console({ branches, branch, onBranch }: ConsoleProps) {
  const counters = useCounters(branch.id);
  const [params, setParams] = useSearchParams();
  const selectCounter = (counterId: string) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set('branch', branch.id);
        next.set('counter', counterId);
        return next;
      },
      { replace: true },
    );

  return (
    <QueryState query={counters} loadingLabel="Loading counters">
      {(list) => {
        const counter = list.find((c) => c.id === params.get('counter')) ?? list[0];
        return (
          <>
            <div className="mb-6 grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2">
              <BranchPicker branches={branches} value={branch.id} onChange={onBranch} />
              {counter && (
                <SelectField
                  label="Counter"
                  value={counter.id}
                  onChange={(e) => selectCounter(e.target.value)}
                  options={list.map((c) => ({
                    value: c.id,
                    label: `${c.label} · ${c.staffLabel} · ${getService(c.service).shortLabel}${c.isOpen ? '' : ' (closed)'}`,
                  }))}
                />
              )}
            </div>
            {counter ? <CounterPanel branch={branch} counter={counter} /> : <EmptyState title="This branch has no counters set up" />}
          </>
        );
      }}
    </QueryState>
  );
}

function CounterPanel({ branch, counter }: { branch: BranchSummary; counter: CounterView }) {
  const { notify } = useToast();
  const action = useCounterAction(branch.id);
  const queue = useQueue(branch.id, counter.service);
  const [transferTo, setTransferTo] = useState<ServiceCode | ''>('');
  const line = queue.data ?? [];
  const current = counter.current;
  const service = getService(counter.service);
  const pulse = branch.pulse.services.find((s) => s.service === counter.service);
  const otherServices = branch.services.filter((s) => s !== current?.service);

  const run = (a: CounterAction, success: (displayNumber: string) => string) =>
    action.mutate(
      { counterId: counter.id, action: a },
      {
        onSuccess: (res) => notify(success(res.ticket?.displayNumber ?? res.counter.current?.displayNumber ?? current?.displayNumber ?? ''), 'success'),
        onError: (e) => notify(errorMessage(e), 'error'),
      },
    );

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="space-y-6 lg:col-span-2">
        <Card>
          <CardHeader
            title={`${counter.label} · ${counter.staffLabel}`}
            description={counter.isOpen ? `Serving ${service.label}` : 'Counter is closed'}
            action={
              <Switch
                checked={counter.isOpen}
                label={counter.isOpen ? 'Open' : 'Closed'}
                disabled={action.isPending}
                onChange={(open) => run({ kind: 'update', body: { isOpen: open } }, () => `${counter.label} is ${open ? 'open' : 'closed'}.`)}
              />
            }
          />
          <CardBody>
            {current ? (
              <div className="flex flex-col items-center gap-2 py-4 text-center">
                <p className="text-sm font-medium uppercase tracking-wide text-emerald-700">Now serving</p>
                <p className="text-6xl font-extrabold tabular-nums text-slate-900" data-testid="now-serving">
                  {current.displayNumber}
                </p>
                <p className="text-sm text-slate-500">
                  {getService(current.service).label} · waited {minutesSince(current.createdAt, current.calledAt ?? undefined)} min ·{' '}
                  {current.source === 'app' ? 'checked in by app' : 'walk-in'}
                </p>
                <div className="mt-4 grid w-full gap-2 sm:grid-cols-2">
                  <Button variant="success" size="lg" disabled={action.isPending} onClick={() => run({ kind: 'complete' }, (n) => `${n} marked as served.`)}>
                    Complete
                  </Button>
                  <Button variant="secondary" size="lg" disabled={action.isPending} onClick={() => run({ kind: 'no-show' }, (n) => `${n} marked as no-show.`)}>
                    No-show
                  </Button>
                </div>
                <div className="mt-2 flex w-full flex-col gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:items-end">
                  <SelectField
                    label="Transfer to another service"
                    className="flex-1 text-left"
                    value={transferTo}
                    onChange={(e) => setTransferTo(e.target.value as ServiceCode | '')}
                    options={[{ value: '', label: 'Choose a service' }, ...otherServices.map((s) => ({ value: s, label: getService(s).label }))]}
                  />
                  <Button
                    variant="secondary"
                    disabled={!transferTo || action.isPending}
                    onClick={() => {
                      if (!transferTo) return;
                      run({ kind: 'transfer', toService: transferTo }, (n) => `Transferred as ${n}.`);
                      setTransferTo('');
                    }}
                  >
                    Transfer
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-3 py-8 text-center">
                <p className="text-slate-600">
                  {!counter.isOpen
                    ? 'Open the counter to start serving.'
                    : line.length > 0
                      ? `${line.length} waiting for ${service.label}.`
                      : `No one is waiting for ${service.label}.`}
                </p>
                <Button
                  size="lg"
                  disabled={!counter.isOpen || line.length === 0 || action.isPending}
                  onClick={() => run({ kind: 'call-next' }, (n) => `Calling ${n}.`)}
                >
                  Call next{line[0] ? ` (${line[0].displayNumber})` : ''}
                </Button>
              </div>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Counter service" description="Switch when the manager reassigns you." />
          <CardBody>
            <div className="flex flex-wrap gap-2">
              {branch.services.map((s) => (
                <Button
                  key={s}
                  size="sm"
                  variant={s === counter.service ? 'primary' : 'secondary'}
                  aria-pressed={s === counter.service}
                  disabled={action.isPending}
                  onClick={() => {
                    if (s !== counter.service) run({ kind: 'update', body: { service: s } }, () => `${counter.label} now serves ${getService(s).label}.`);
                  }}
                >
                  {getService(s).label}
                </Button>
              ))}
            </div>
          </CardBody>
        </Card>
      </div>

      <Card className="self-start">
        <CardHeader
          title={`Up next · ${service.shortLabel}`}
          description={line.length === 0 ? 'No one waiting' : `${line.length} waiting · ${formatWait(pulse?.estimatedWaitMinutes ?? null)} for the last person`}
        />
        {line.length === 0 ? (
          <p className="px-5 py-6 text-sm text-slate-500">The line is empty.</p>
        ) : (
          <ol className="max-h-[28rem] divide-y divide-slate-100 overflow-y-auto" aria-label="Waiting customers">
            {line.map((t, i) => (
              <li key={t.id} className="flex items-center gap-3 px-5 py-3">
                <span className="w-5 text-right text-xs tabular-nums text-slate-400">{i + 1}</span>
                <ServiceIcon service={t.service} size="sm" />
                <span className="flex-1 font-semibold tabular-nums text-slate-900">{t.displayNumber}</span>
                <span className="text-xs text-slate-500">{minutesSince(t.createdAt)} min</span>
                {t.source === 'app' && <Badge tone="brand">App</Badge>}
              </li>
            ))}
          </ol>
        )}
      </Card>
    </div>
  );
}
