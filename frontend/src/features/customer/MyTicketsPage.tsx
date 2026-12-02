import { Link } from 'react-router-dom';
import { getService, type TicketView } from '@branchpulse/shared';
import { Card, EmptyState, PageHeader, ServiceIcon, TicketStatusBadge, buttonClasses } from '@/components/ui';
import { formatClock, formatWait } from '@/lib/format';
import { useMyTickets } from '@/services/queries';
import { QueryState } from '../shared/QueryState';

const isActive = (t: TicketView) => t.status === 'waiting' || t.status === 'serving';

export function MyTicketsPage() {
  const query = useMyTickets();
  return (
    <div>
      <PageHeader eyebrow="Customer" title="My tickets" description="Tickets you created on this device." />
      <QueryState query={query} loadingLabel="Loading tickets">
        {(tickets) => {
          const sorted = [...tickets].sort(
            (a, b) => Number(isActive(b)) - Number(isActive(a)) || Date.parse(b.createdAt) - Date.parse(a.createdAt),
          );
          if (sorted.length === 0) {
            return (
              <EmptyState
                title="No tickets yet"
                description="Pick a branch and service to get your first queue ticket."
                action={<Link to="/customer" className={buttonClasses('primary')}>Find a branch</Link>}
              />
            );
          }
          return (
            <ul className="grid gap-3 sm:grid-cols-2">
              {sorted.map((ticket) => (
                <li key={ticket.token}>
                  <Link to={`/customer/tickets/${ticket.token}`} className="block rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
                    <Card className="flex items-center gap-4 p-4 transition-colors hover:border-brand-300">
                      <ServiceIcon service={ticket.service} size="lg" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-lg font-bold tabular-nums text-slate-900">{ticket.displayNumber}</p>
                          <TicketStatusBadge status={ticket.status} />
                        </div>
                        <p className="truncate text-sm text-slate-600">
                          {getService(ticket.service).label} · {ticket.branchName}
                        </p>
                        <p className="text-xs text-slate-500">
                          {ticket.status === 'waiting'
                            ? `#${ticket.position} in line · ${formatWait(ticket.estimatedWaitMinutes)}`
                            : `Checked in ${formatClock(ticket.createdAt)}`}
                        </p>
                      </div>
                    </Card>
                  </Link>
                </li>
              ))}
            </ul>
          );
        }}
      </QueryState>
    </div>
  );
}
