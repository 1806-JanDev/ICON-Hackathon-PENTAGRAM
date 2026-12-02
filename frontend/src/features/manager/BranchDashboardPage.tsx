import { Link } from 'react-router-dom';
import { getService, type BranchSummary, type RecommendationView, type ServiceCode } from '@branchpulse/shared';
import {
  BarChart,
  Card,
  CardBody,
  CardHeader,
  PageHeader,
  PulseBadge,
  SelectField,
  ServiceIcon,
  StatCard,
  Switch,
  useToast,
} from '@/components/ui';
import { formatHour, formatMinutes, formatWait } from '@/lib/format';
import { errorMessage } from '@/services/data-source';
import { useApproveRecommendation, useBranches, useCounterAction, useDashboard, useRecommendations, type CounterAction } from '@/services/queries';
import { BranchPicker } from '../shared/BranchPicker';
import { CapabilityPicker } from '../shared/CapabilityPicker';
import { QueryState } from '../shared/QueryState';
import { useBranchParam } from '../shared/useBranchParam';
import { ForecastPanel } from './ForecastPanel';
import { RecommendationList } from './RecommendationList';
import { ServiceSettingsCard } from './ServiceSettingsCard';
import { StaffPanel } from './StaffPanel';

export function BranchDashboardPage() {
  const branches = useBranches();
  const [branch, setBranch] = useBranchParam(branches.data);
  return (
    <QueryState query={branches} loadingLabel="Loading dashboard">
      {(list) => (branch ? <Dashboard key={branch.id} branches={list} branch={branch} onBranch={setBranch} /> : null)}
    </QueryState>
  );
}

interface DashboardProps {
  branches: BranchSummary[];
  branch: BranchSummary;
  onBranch: (id: string) => void;
}

function Dashboard({ branches, branch, onBranch }: DashboardProps) {
  const dashboard = useDashboard(branch.id);
  const recommendations = useRecommendations(branch.id);
  const approval = useApproveRecommendation(branch.id);
  const action = useCounterAction(branch.id);
  const { notify } = useToast();

  const run = (counterId: string, a: CounterAction, success: string) =>
    action.mutate(
      { counterId, action: a },
      { onSuccess: () => notify(success, 'success'), onError: (e) => notify(errorMessage(e), 'error') },
    );

  const approve = (rec: RecommendationView) =>
    approval.mutate(rec.id, {
      onSuccess: () => notify(`Approved: ${rec.message}`, 'success'),
      onError: (e) => notify(errorMessage(e), 'error'),
    });

  return (
    <div>
      <PageHeader
        eyebrow="Branch manager"
        title={branch.name}
        description="Live queues, counters, forecast and today's performance."
        actions={
          <>
            <Link to={`/manager/what-if?branch=${branch.id}`} className="text-sm font-medium text-brand-700 hover:underline">
              Test changes in the what-if simulator →
            </Link>
            <PulseBadge level={branch.pulse.level} />
          </>
        }
      />
      <div className="mb-6 max-w-md">
        <BranchPicker branches={branches} value={branch.id} onChange={onBranch} />
      </div>
      <QueryState query={dashboard} loadingLabel="Loading dashboard">
        {(d) => {
          const currentHour = formatHour(new Date().getHours());
          return (
            <div className="space-y-6">
              <section aria-label="Key figures" className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
                <StatCard label="Waiting now" value={d.pulse.totalWaiting} />
                <StatCard label="Longest wait" value={formatWait(d.pulse.maxWaitMinutes)} hint="Estimated" />
                <StatCard label="Open counters" value={`${d.pulse.openCounters}/${d.counters.length}`} />
                <StatCard label="Served today" value={d.today.servedToday} hint={`${d.today.noShowsToday} no-shows`} />
                <StatCard label="Avg. wait" value={formatMinutes(d.today.avgWaitMinutes)} hint="Check-in to call" />
                <StatCard label="Avg. service" value={formatMinutes(d.today.avgServiceMinutes)} hint="At the counter" />
              </section>

              <RecommendationList recommendations={recommendations.data ?? []} busy={approval.isPending} onApprove={approve} />

              <div className="grid gap-6 xl:grid-cols-2">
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
                        {d.pulse.services.map((s) => (
                          <tr key={s.service}>
                            <td className="px-5 py-3">
                              <span className="flex items-center gap-2 font-medium text-slate-900">
                                <ServiceIcon service={s.service} size="sm" />
                                {getService(s.service).label}
                              </span>
                            </td>
                            <td className="px-3 py-3 text-right tabular-nums">{s.waiting}</td>
                            <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">
                              {s.openCounters}
                              {s.backupCounters > 0 && <span className="text-slate-500"> +{s.backupCounters} backup</span>}
                            </td>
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
                      data={d.today.hourly.map((h) => ({ label: formatHour(h.hour), value: h.served }))}
                    />
                  </CardBody>
                </Card>
              </div>

              <ForecastPanel branchId={branch.id} services={branch.services} />

              <Card>
                <CardHeader
                  title="Counters"
                  description="Open, close or reassign counters. Backup services are called after the primary line."
                  action={
                    <Link to={`/employee?branch=${branch.id}`} className="text-sm font-medium text-brand-700 hover:underline">
                      Open teller console →
                    </Link>
                  }
                />
                <ul className="divide-y divide-slate-100">
                  {d.counters.map((c) => (
                    <li key={c.id} className="grid gap-3 px-5 py-4 sm:grid-cols-[1fr_auto_14rem] sm:items-center">
                      <div className="min-w-0">
                        <p className="font-medium text-slate-900">
                          {c.label} · <span className="font-normal text-slate-600">{c.staffLabel}</span>
                        </p>
                        <p className="text-sm text-slate-500">
                          {!c.isOpen ? 'Closed' : c.current ? `Serving ${c.current.displayNumber}` : 'Idle'}
                        </p>
                        <div className="mt-2">
                          <CapabilityPicker
                            counter={c}
                            services={branch.services}
                            disabled={action.isPending}
                            onChange={(capabilities) =>
                              run(c.id, { kind: 'update', body: { capabilities } }, `${c.label} services updated.`)
                            }
                          />
                        </div>
                      </div>
                      <Switch
                        checked={c.isOpen}
                        label={`${c.label} open`}
                        hideLabel
                        disabled={action.isPending}
                        onChange={(open) => run(c.id, { kind: 'update', body: { isOpen: open } }, `${c.label} is ${open ? 'open' : 'closed'}.`)}
                      />
                      <SelectField
                        label={`${c.label} service`}
                        value={c.service}
                        disabled={action.isPending}
                        onChange={(e) => {
                          const service = e.target.value as ServiceCode;
                          run(c.id, { kind: 'update', body: { service } }, `${c.label} now serves ${getService(service).label}.`);
                        }}
                        options={branch.services.map((s) => ({ value: s, label: getService(s).label }))}
                      />
                    </li>
                  ))}
                </ul>
              </Card>

              <div className="grid gap-6 xl:grid-cols-2">
                <StaffPanel branchId={branch.id} />
                <ServiceSettingsCard branchId={branch.id} />
              </div>
            </div>
          );
        }}
      </QueryState>
    </div>
  );
}
