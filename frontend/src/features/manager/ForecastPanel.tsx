import { useState } from 'react';
import { getService, type ForecastView, type ServiceCode } from '@branchpulse/shared';
import { Badge, Card, CardBody, CardHeader, SelectField } from '@/components/ui';
import { cx, formatHour, formatWait } from '@/lib/format';

interface ForecastPanelProps {
  forecast: ForecastView | undefined;
  services: ServiceCode[];
  openCounters: Record<string, number>;
}

/** Expected arrivals for the rest of today and the projected wait (R8). */
export function ForecastPanel({ forecast, services, openCounters }: ForecastPanelProps) {
  const [service, setService] = useState<ServiceCode>(services[0] ?? 'pawning');
  const hours = (forecast?.hours ?? []).filter((h) => h.service === service);
  const max = Math.max(1, ...hours.map((h) => h.expectedArrivals));
  const open = openCounters[service] ?? 0;

  return (
    <Card className="min-w-0">
      <CardHeader
        title="Forecast for the rest of today"
        description="Estimate based on demo data history"
        action={forecast?.confidence === 'low' ? <Badge tone="warning">Low confidence</Badge> : undefined}
      />
      <CardBody>
        <SelectField
          label="Service"
          className="mb-4 max-w-xs"
          value={service}
          onChange={(e) => setService(e.target.value as ServiceCode)}
          options={services.map((s) => ({ value: s, label: getService(s).label }))}
        />
        {!forecast ? (
          <p className="text-sm text-slate-500">Loading forecast…</p>
        ) : hours.length === 0 ? (
          <p className="text-sm text-slate-500">The branch is closed for today. The forecast restarts tomorrow morning.</p>
        ) : (
          <>
            <div className="flex h-32 items-end gap-1.5" role="list" aria-label={`Expected ${getService(service).label} arrivals per hour`}>
              {hours.map((h) => {
                const short = h.countersNeeded > open;
                return (
                  <div key={h.hour} role="listitem" className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1">
                    <span className="text-[11px] tabular-nums text-slate-600">{Math.round(h.expectedArrivals)}</span>
                    <div
                      className={cx('w-full rounded-t', short ? 'bg-amber-400' : 'bg-brand-300')}
                      style={{ height: `${(h.expectedArrivals / max) * 100}%`, minHeight: 2 }}
                      aria-label={`${formatHour(h.hour)}: about ${Math.round(h.expectedArrivals)} arrivals${short ? ', more counters needed' : ''}`}
                    />
                    <span className="w-full truncate text-center text-[10px] text-slate-500">{formatHour(h.hour)}</span>
                  </div>
                );
              })}
            </div>
            {hours.some((h) => h.countersNeeded > open) && (
              <p className="mt-2 text-xs text-slate-500">
                <span className="mr-1 inline-block h-2 w-2 rounded-sm bg-amber-400" aria-hidden="true" />
                Amber hours need more than the {open} open {open === 1 ? 'counter' : 'counters'}.
              </p>
            )}
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th scope="col" className="py-1 pr-3 font-medium">Hour</th>
                    <th scope="col" className="py-1 pr-3 text-right font-medium">Arrivals</th>
                    <th scope="col" className="py-1 pr-3 text-right font-medium">Queue</th>
                    <th scope="col" className="py-1 pr-3 text-right font-medium">Wait</th>
                    <th scope="col" className="py-1 text-right font-medium">Counters needed</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {hours.map((h) => (
                    <tr key={h.hour}>
                      <td className="py-1.5 pr-3">{formatHour(h.hour)}</td>
                      <td className="py-1.5 pr-3 text-right tabular-nums">{h.expectedArrivals}</td>
                      <td className="py-1.5 pr-3 text-right tabular-nums">{h.projectedQueue}</td>
                      <td className="whitespace-nowrap py-1.5 pr-3 text-right">{formatWait(h.projectedWaitMinutes)}</td>
                      <td className={cx('py-1.5 text-right tabular-nums', h.countersNeeded > open && 'font-semibold text-amber-700')}>
                        {h.countersNeeded}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </CardBody>
    </Card>
  );
}
