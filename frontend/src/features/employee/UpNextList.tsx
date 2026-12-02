import { getService, type CounterView, type StaffTicketView } from '@branchpulse/shared';
import { Badge, Button, Card, CardHeader, ServiceIcon } from '@/components/ui';
import { minutesSince } from '@/lib/format';

type UpNextListProps = {
  counter: CounterView;
  line: StaffTicketView[];
  busy: boolean;
  onRemove: (ticket: StaffTicketView) => void;
};

/** The counter's own queue: every service it handles, in call order. */
export function UpNextList({ counter, line, busy, onRemove }: UpNextListProps) {
  const handles = counter.capabilities.map((s) => getService(s).shortLabel).join(', ');
  return (
    <Card className="self-start">
      <CardHeader
        title={`Up next · ${counter.label}`}
        description={line.length === 0 ? `No one waiting for ${handles}` : `${line.length} waiting for ${handles}`}
      />
      {line.length === 0 ? (
        <p className="px-5 py-6 text-sm text-slate-500">The line is empty.</p>
      ) : (
        <ol className="max-h-[28rem] divide-y divide-slate-100 overflow-y-auto" aria-label="Waiting customers">
          {line.map((t, i) => (
            <li key={t.id} className="flex items-center gap-3 px-5 py-3">
              <span className="w-5 text-right text-xs tabular-nums text-slate-400">{i + 1}</span>
              <ServiceIcon service={t.service} size="sm" />
              <span className="min-w-0 flex-1">
                <span className="font-semibold tabular-nums text-slate-900">{t.displayNumber}</span>
                {t.service !== counter.service && (
                  <Badge className="ml-2" tone="warning">
                    Backup
                  </Badge>
                )}
              </span>
              <span className="text-xs text-slate-500">{minutesSince(t.createdAt)} min</span>
              {t.source === 'app' && <Badge tone="brand">App</Badge>}
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                aria-label={`Remove ${t.displayNumber} from the line`}
                onClick={() => onRemove(t)}
              >
                Remove
              </Button>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}
