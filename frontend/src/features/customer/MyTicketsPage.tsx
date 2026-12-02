import { Link } from 'react-router-dom';
import { Card, EmptyState, PageHeader, ServiceIcon, TicketStatusBadge, buttonClasses } from '@/components/ui';
import { ticketPosition } from '@/domain/metrics';
import { getService } from '@/domain/services';
import type { Ticket } from '@/domain/types';
import { formatClock, formatWait } from '@/lib/format';
import { useDemoStore } from '@/state/demo-store-context';

const ACTIVE = new Set<Ticket['status']>(['waiting', 'serving']);

export function MyTicketsPage() {
  const { state } = useDemoStore();
  const mine = state.myTicketTokens
    .map((token) => state.tickets.find((t) => t.token === token))
    .filter((t): t is Ticket => t !== undefined)
    .sort((a, b) => Number(ACTIVE.has(b.status)) - Number(ACTIVE.has(a.status)) || b.createdAt - a.createdAt);

  return (
    <div>
      <PageHeader eyebrow="Customer" title="My tickets" description="Tickets you created on this device." />
      {mine.length === 0 ? (
        <EmptyState
          title="No tickets yet"
          description="Pick a branch and service to get your first queue ticket."
          action={<Link to="/customer" className={buttonClasses('primary')}>Find a branch</Link>}
        />
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {mine.map((ticket) => {
            const branch = state.branches.find((b) => b.id === ticket.branchId);
            const { position, estimatedWaitMinutes } = ticketPosition(state, ticket);
            return (
              <li key={ticket.id}>
                <Link to={`/customer/tickets/${ticket.token}`} className="block rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
                  <Card className="flex items-center gap-4 p-4 transition-colors hover:border-brand-300">
                    <ServiceIcon service={ticket.service} size="lg" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-lg font-bold tabular-nums text-slate-900">{ticket.displayNumber}</p>
                        <TicketStatusBadge status={ticket.status} />
                      </div>
                      <p className="truncate text-sm text-slate-600">
                        {getService(ticket.service).label} · {branch?.name}
                      </p>
                      <p className="text-xs text-slate-500">
                        {ticket.status === 'waiting'
                          ? `#${position} in line · ${formatWait(estimatedWaitMinutes)}`
                          : `Checked in ${formatClock(ticket.createdAt)}`}
                      </p>
                    </div>
                  </Card>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
