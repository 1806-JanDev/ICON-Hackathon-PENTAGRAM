import { Link, useNavigate, useParams } from 'react-router-dom';
import { Button, Card, CardHeader, EmptyState, PageHeader, PulseBadge, ServiceIcon, buttonClasses, useToast } from '@/components/ui';
import { branchPulse } from '@/domain/metrics';
import { REGIONS, getService } from '@/domain/services';
import type { ServiceCode } from '@/domain/types';
import { formatWait } from '@/lib/format';
import { useDemoStore } from '@/state/demo-store-context';

export function BranchDetailPage() {
  const { branchId } = useParams();
  const { state, actions } = useDemoStore();
  const { notify } = useToast();
  const navigate = useNavigate();
  const branch = state.branches.find((b) => b.id === branchId);

  if (!branch) {
    return (
      <EmptyState
        title="Branch not found"
        action={<Link to="/customer" className={buttonClasses('primary')}>Back to branches</Link>}
      />
    );
  }

  const pulse = branchPulse(state, branch.id);

  const getTicket = (service: ServiceCode) => {
    const result = actions.joinQueue(branch.id, service);
    if (!result.ok) {
      notify(result.error, 'error');
      return;
    }
    notify(`You're in line. Your ticket is ${result.value.displayNumber}.`, 'success');
    navigate(`/customer/tickets/${result.value.token}`);
  };

  return (
    <div>
      <Link to="/customer" className="mb-4 inline-block text-sm font-medium text-brand-700 hover:underline">
        ← All branches
      </Link>
      <PageHeader
        eyebrow={`${branch.city} · ${REGIONS.find((r) => r.id === branch.regionId)?.name ?? ''}`}
        title={branch.name}
        description={`${branch.address} · Open ${branch.opensAt}–${branch.closesAt}`}
        actions={<PulseBadge level={pulse.level} />}
      />
      <Card>
        <CardHeader
          title="Choose a service"
          description="Estimates update live as tellers call customers."
        />
        <ul className="divide-y divide-slate-100">
          {pulse.services.map((s) => {
            const def = getService(s.service);
            return (
              <li key={s.service} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center">
                <div className="flex flex-1 items-center gap-3">
                  <ServiceIcon service={s.service} />
                  <div className="min-w-0">
                    <p className="font-medium text-slate-900">{def.label}</p>
                    <p className="text-sm text-slate-500">{def.description}</p>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-4 sm:justify-end">
                  <div className="text-sm sm:text-right">
                    <p className="font-semibold text-slate-900">{formatWait(s.estimatedWaitMinutes)}</p>
                    <p className="text-slate-500">
                      {s.waiting} waiting · {s.openCounters} {s.openCounters === 1 ? 'counter' : 'counters'}
                    </p>
                  </div>
                  <Button onClick={() => getTicket(s.service)} aria-label={`Get a ticket for ${def.label}`}>
                    Get ticket
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      </Card>
      <p className="mt-4 text-xs text-slate-500">
        No name or phone number needed. Your ticket is saved on this device only.
      </p>
    </div>
  );
}
