import { Link, useNavigate, useParams } from 'react-router-dom';
import { REGIONS, getService, type ServiceCode } from '@branchpulse/shared';
import { Button, Card, CardHeader, EmptyState, PageHeader, PulseBadge, ServiceIcon, buttonClasses, useToast } from '@/components/ui';
import { formatWait } from '@/lib/format';
import { errorMessage } from '@/services/data-source';
import { useBranch, useCreateTicket } from '@/services/queries';
import { QueryState } from '../shared/QueryState';

export function BranchDetailPage() {
  const { branchId = '' } = useParams();
  const query = useBranch(branchId);
  const create = useCreateTicket(branchId);
  const { notify } = useToast();
  const navigate = useNavigate();

  const getTicket = (service: ServiceCode) =>
    create.mutate(service, {
      onSuccess: (ticket) => {
        notify(`You're in line. Your ticket is ${ticket.displayNumber}.`, 'success');
        navigate(`/customer/tickets/${ticket.token}`);
      },
      onError: (e) => notify(errorMessage(e), 'error'),
    });

  return (
    <div>
      <Link to="/customer" className="mb-4 inline-block text-sm font-medium text-brand-700 hover:underline">
        ← All branches
      </Link>
      <QueryState
        query={query}
        notFound={<EmptyState title="Branch not found" action={<Link to="/customer" className={buttonClasses('primary')}>Back to branches</Link>} />}
      >
        {(branch) => (
          <>
            <PageHeader
              eyebrow={`${branch.city} · ${REGIONS.find((r) => r.id === branch.regionId)?.name ?? ''}`}
              title={branch.name}
              description={`${branch.address} · Open ${branch.opensAt}–${branch.closesAt}`}
              actions={<PulseBadge level={branch.pulse.level} />}
            />
            <Card>
              <CardHeader title="Choose a service" description="Estimates update live as tellers call customers." />
              <ul className="divide-y divide-slate-100">
                {branch.pulse.services.map((s) => {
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
                        <Button onClick={() => getTicket(s.service)} disabled={create.isPending} aria-label={`Get a ticket for ${def.label}`}>
                          Get ticket
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </Card>
            <p className="mt-4 text-xs text-slate-500">
              No name or phone number needed. Up to 3 active tickets per device.
            </p>
          </>
        )}
      </QueryState>
    </div>
  );
}
