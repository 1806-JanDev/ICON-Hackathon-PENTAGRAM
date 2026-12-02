import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  PageHeader,
  SelectField,
  ServiceIcon,
  Switch,
  useToast,
} from '@/components/ui';
import { servicePulse } from '@/domain/metrics';
import { waitingTickets } from '@/domain/queue';
import { getService } from '@/domain/services';
import type { Result, ServiceCode } from '@/domain/types';
import { formatWait, minutesSince } from '@/lib/format';
import { useDemoStore } from '@/state/demo-store-context';
import { BranchPicker } from '../shared/BranchPicker';
import { useBranchParam } from '../shared/useBranchParam';

export function TellerConsolePage() {
  const { state, now, actions } = useDemoStore();
  const { notify } = useToast();
  const [branch, setBranch] = useBranchParam();
  const [params, setParams] = useSearchParams();
  const counters = state.counters.filter((c) => c.branchId === branch.id);
  const counter = counters.find((c) => c.id === params.get('counter')) ?? counters[0];
  const [transferTo, setTransferTo] = useState<ServiceCode | ''>('');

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

  const handle = <T,>(result: Result<T>, success: string) => {
    notify(result.ok ? success : result.error, result.ok ? 'success' : 'error');
  };

  if (!counter) {
    return <EmptyState title="This branch has no counters set up" />;
  }

  const current = state.tickets.find((t) => t.id === counter.currentTicketId);
  const line = waitingTickets(state, branch.id, counter.service);
  const pulse = servicePulse(state, branch.id, counter.service);
  const service = getService(counter.service);
  const otherServices = branch.services.filter((s) => s !== current?.service);

  return (
    <div>
      <PageHeader
        eyebrow="Employee"
        title="Teller console"
        description="Call, serve and transfer customers for your counter."
      />
      <div className="mb-6 grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2">
        <BranchPicker value={branch.id} onChange={setBranch} />
        <SelectField
          label="Counter"
          value={counter.id}
          onChange={(e) => selectCounter(e.target.value)}
          options={counters.map((c) => ({
            value: c.id,
            label: `${c.label} · ${c.staffName} · ${getService(c.service).shortLabel}${c.isOpen ? '' : ' (closed)'}`,
          }))}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader
              title={`${counter.label} · ${counter.staffName}`}
              description={counter.isOpen ? `Serving ${service.label}` : 'Counter is closed'}
              action={
                <Switch
                  checked={counter.isOpen}
                  label={counter.isOpen ? 'Open' : 'Closed'}
                  onChange={(open) =>
                    handle(actions.setCounterOpen(counter.id, open), open ? `${counter.label} is open.` : `${counter.label} is closed.`)
                  }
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
                    {getService(current.service).label} · waited {minutesSince(current.createdAt, current.calledAt ?? now)} min ·{' '}
                    {current.source === 'app' ? 'checked in by app' : 'walk-in'}
                  </p>
                  <div className="mt-4 grid w-full gap-2 sm:grid-cols-2">
                    <Button
                      variant="success"
                      size="lg"
                      onClick={() => handle(actions.completeCurrent(counter.id), `${current.displayNumber} marked as served.`)}
                    >
                      Complete
                    </Button>
                    <Button
                      variant="secondary"
                      size="lg"
                      onClick={() => handle(actions.markNoShow(counter.id), `${current.displayNumber} marked as no-show.`)}
                    >
                      No-show
                    </Button>
                  </div>
                  <div className="mt-2 flex w-full flex-col gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:items-end">
                    <SelectField
                      label="Transfer to another service"
                      className="flex-1 text-left"
                      value={transferTo}
                      onChange={(e) => setTransferTo(e.target.value as ServiceCode | '')}
                      options={[
                        { value: '', label: 'Choose a service' },
                        ...otherServices.map((s) => ({ value: s, label: getService(s).label })),
                      ]}
                    />
                    <Button
                      variant="secondary"
                      disabled={!transferTo}
                      onClick={() => {
                        if (!transferTo) return;
                        const result = actions.transferCurrent(counter.id, transferTo);
                        handle(result, result.ok ? `Transferred as ${result.value.displayNumber}.` : '');
                        if (result.ok) setTransferTo('');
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
                    disabled={!counter.isOpen || line.length === 0}
                    onClick={() => {
                      const result = actions.callNext(counter.id);
                      handle(result, result.ok ? `Calling ${result.value.displayNumber}.` : '');
                    }}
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
                    onClick={() => {
                      if (s === counter.service) return;
                      handle(actions.setCounterService(counter.id, s), `${counter.label} now serves ${getService(s).label}.`);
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
            description={
              pulse.waiting === 0
                ? 'No one waiting'
                : `${pulse.waiting} waiting · ${formatWait(pulse.estimatedWaitMinutes)} for the last person`
            }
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
                  <span className="text-xs text-slate-500">{minutesSince(t.createdAt, now)} min</span>
                  {t.source === 'app' && <Badge tone="brand">App</Badge>}
                </li>
              ))}
            </ol>
          )}
        </Card>
      </div>
    </div>
  );
}
