import { Link, useParams } from 'react-router-dom';
import { getService } from '@branchpulse/shared';
import { Button, Card, EmptyState, ServiceIcon, TicketStatusBadge, buttonClasses, useToast } from '@/components/ui';
import { formatClock, formatWait } from '@/lib/format';
import { errorMessage } from '@/services/data-source';
import { useCancelTicket, useTicket } from '@/services/queries';
import { QueryState } from '../shared/QueryState';

export function TicketPage() {
  const { token = '' } = useParams();
  const query = useTicket(token);
  const cancel = useCancelTicket();
  const { notify } = useToast();

  return (
    <QueryState
      query={query}
      loadingLabel="Loading ticket"
      notFound={
        <EmptyState
          title="Ticket not found"
          description="It may have been cleared when the demo data was reset."
          action={<Link to="/customer" className={buttonClasses('primary')}>Find a branch</Link>}
        />
      }
    >
      {(ticket) => (
        <div className="mx-auto max-w-md">
          <Card className="overflow-hidden">
            <div className={ticket.status === 'serving' ? 'bg-emerald-600 px-6 py-8 text-center text-white' : 'bg-brand-600 px-6 py-8 text-center text-white'}>
              <p className="text-sm font-medium opacity-90">{ticket.branchName}</p>
              <p className="mt-2 text-6xl font-extrabold tracking-tight tabular-nums" aria-label={`Ticket ${ticket.displayNumber}`}>
                {ticket.displayNumber}
              </p>
              <p className="mt-2 inline-flex items-center gap-2 text-sm opacity-90">
                <ServiceIcon service={ticket.service} size="sm" /> {getService(ticket.service).label}
              </p>
            </div>
            <div className="space-y-4 px-6 py-5">
              <div className="flex items-center justify-between">
                <span className="text-sm text-slate-500">Status</span>
                <TicketStatusBadge status={ticket.status} />
              </div>
              {ticket.status === 'waiting' && (
                <div className="grid grid-cols-2 gap-3 text-center">
                  <div className="rounded-lg bg-slate-50 py-3">
                    <p className="text-xs uppercase tracking-wide text-slate-500">In line</p>
                    <p className="text-2xl font-bold tabular-nums text-slate-900">#{ticket.position}</p>
                  </div>
                  <div className="rounded-lg bg-slate-50 py-3">
                    <p className="text-xs uppercase tracking-wide text-slate-500">Est. wait</p>
                    <p className="text-2xl font-bold text-slate-900">{formatWait(ticket.estimatedWaitMinutes)}</p>
                  </div>
                </div>
              )}
              {ticket.status === 'serving' && (
                <p role="status" className="rounded-lg bg-emerald-50 px-4 py-3 text-center font-semibold text-emerald-800">
                  It's your turn. Please go to {ticket.counterLabel ?? 'the counter'}.
                </p>
              )}
              {(ticket.status === 'served' || ticket.status === 'cancelled' || ticket.status === 'no-show') && (
                <p className="rounded-lg bg-slate-50 px-4 py-3 text-center text-sm text-slate-600">
                  This ticket is closed. Thank you for visiting.
                </p>
              )}
              <dl className="space-y-1 text-sm">
                <div className="flex justify-between">
                  <dt className="text-slate-500">Checked in</dt>
                  <dd className="text-slate-900">{formatClock(ticket.createdAt)}</dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="text-slate-500">Branch address</dt>
                  <dd className="text-right text-slate-900">{ticket.branchAddress}</dd>
                </div>
              </dl>
              <div className="flex flex-col gap-2 pt-2">
                {ticket.status === 'waiting' && (
                  <Button
                    variant="secondary"
                    fullWidth
                    disabled={cancel.isPending}
                    onClick={() =>
                      cancel.mutate(ticket.token, {
                        onSuccess: () => notify('Your ticket was cancelled.'),
                        onError: (e) => notify(errorMessage(e), 'error'),
                      })
                    }
                  >
                    Cancel ticket
                  </Button>
                )}
                <Link to="/customer/tickets" className={buttonClasses('ghost', 'md', true)}>
                  My tickets
                </Link>
              </div>
            </div>
          </Card>
          <p className="mt-4 text-center text-xs text-slate-500">This page updates automatically.</p>
        </div>
      )}
    </QueryState>
  );
}
