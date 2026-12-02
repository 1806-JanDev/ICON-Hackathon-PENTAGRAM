import { Link } from 'react-router-dom';
import {
  BarChart,
  Card,
  CardBody,
  CardHeader,
  PageHeader,
  PulseBadge,
  ServiceIcon,
  SelectField,
  StatCard,
  Switch,
  useToast,
} from '@/components/ui';
import { staffingInsights } from '@/domain/insights';
import { branchMetrics, branchPulse } from '@/domain/metrics';
import { getService } from '@/domain/services';
import type { ServiceCode } from '@/domain/types';
import { cx, formatHour, formatMinutes, formatWait } from '@/lib/format';
import { useDemoStore } from '@/state/demo-store-context';
import { BranchPicker } from '../shared/BranchPicker';
import { useBranchParam } from '../shared/useBranchParam';

const INSIGHT_TONES = {
  danger: 'border-red-200 bg-red-50 text-red-800',
  warning: 'border-amber-200 bg-amber-50 text-amber-900',
  info: 'border-slate-200 bg-slate-50 text-slate-700',
};

export function BranchDashboardPage() {
  const { state, now, actions } = useDemoStore();
  const { notify } = useToast();
  const [branch, setBranch] = useBranchParam();
  const pulse = branchPulse(state, branch.id);
  const metrics = branchMetrics(state, branch.id, now);
  const counters = state.counters.filter((c) => c.branchId === branch.id);
  const insights = staffingInsights(pulse, counters);
  const currentHour = formatHour(new Date(now).getHours());

  return (
    <div>
      <PageHeader
        eyebrow="Branch manager"
        title={branch.name}
        description="Live queues, counters and today's performance."
        actions={<PulseBadge level={pulse.level} />}
      />
      <div className="mb-6 max-w-md">
        <BranchPicker value={branch.id} onChange={setBranch} />
      </div>

      <section aria-label="Key figures" className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <StatCard label="Waiting now" value={pulse.totalWaiting} />
        <StatCard label="Longest wait" value={formatWait(pulse.maxWaitMinutes)} hint="Estimated" />
        <StatCard label="Open counters" value={`${pulse.openCounters}/${counters.length}`} />
        <StatCard label="Served today" value={metrics.servedToday} hint={`${metrics.noShowsToday} no-shows`} />
        <StatCard label="Avg. wait" value={formatMinutes(metrics.avgWaitMinutes)} hint="Check-in to call" />
        <StatCard label="Avg. service" value={formatMinutes(metrics.avgServiceMinutes)} hint="At the counter" />
      </section>

      {insights.length > 0 && (
        <section aria-label="Suggestions" className="mt-6 space-y-2">
          {insights.map((i) => (
            <p key={i.id} className={cx('rounded-lg border px-4 py-3 text-sm font-medium', INSIGHT_TONES[i.tone])}>
              {i.message}
            </p>
          ))}
        </section>
      )}

      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        <Card className="min-w-0">
          <CardHeader title="Queues by service" />
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th scope="col" className="px-5 py-2 font-medium">Service</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Waiting</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Counters</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Est. wait</th>
                  <th scope="col" className="px-5 py-2 text-right font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pulse.services.map((s) => (
                  <tr key={s.service}>
                    <td className="px-5 py-3">
                      <span className="flex items-center gap-2 font-medium text-slate-900">
                        <ServiceIcon service={s.service} size="sm" />
                        {getService(s.service).label}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">{s.waiting}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{s.openCounters}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-right">{formatWait(s.estimatedWaitMinutes)}</td>
                    <td className="px-5 py-3 text-right"><PulseBadge level={s.level} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <Card className="min-w-0">
          <CardHeader title="Customers served by hour" description="Today" />
          <CardBody>
            <BarChart
              title="Customers served per hour today"
              highlightLabel={currentHour}
              data={metrics.hourly.map((h) => ({ label: formatHour(h.hour), value: h.served }))}
            />
          </CardBody>
        </Card>
      </div>

      <Card className="mt-6">
        <CardHeader
          title="Counters"
          description="Open, close or reassign counters to balance the lines."
          action={
            <Link to={`/employee?branch=${branch.id}`} className="text-sm font-medium text-brand-700 hover:underline">
              Open teller console →
            </Link>
          }
        />
        <ul className="divide-y divide-slate-100">
          {counters.map((c) => {
            const current = state.tickets.find((t) => t.id === c.currentTicketId);
            return (
              <li key={c.id} className="grid gap-3 px-5 py-4 sm:grid-cols-[1fr_auto_14rem] sm:items-center">
                <div>
                  <p className="font-medium text-slate-900">
                    {c.label} · <span className="font-normal text-slate-600">{c.staffName}</span>
                  </p>
                  <p className="text-sm text-slate-500">
                    {!c.isOpen ? 'Closed' : current ? `Serving ${current.displayNumber}` : 'Idle'}
                  </p>
                </div>
                <Switch
                  checked={c.isOpen}
                  label={`${c.label} open`}
                  hideLabel
                  onChange={(open) => {
                    const result = actions.setCounterOpen(c.id, open);
                    notify(result.ok ? `${c.label} is ${open ? 'open' : 'closed'}.` : result.error, result.ok ? 'success' : 'error');
                  }}
                />
                <SelectField
                  label={`${c.label} service`}
                  value={c.service}
                  onChange={(e) => {
                    const service = e.target.value as ServiceCode;
                    const result = actions.setCounterService(c.id, service);
                    notify(
                      result.ok ? `${c.label} now serves ${getService(service).label}.` : result.error,
                      result.ok ? 'success' : 'error',
                    );
                  }}
                  options={branch.services.map((s) => ({ value: s, label: getService(s).label }))}
                />
              </li>
            );
          })}
        </ul>
      </Card>
    </div>
  );
}
