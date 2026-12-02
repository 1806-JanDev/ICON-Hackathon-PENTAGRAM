import { useState } from 'react';
import { getService, INTERVAL_OPTIONS, type ForecastView, type IntervalMinutes, type ServiceCode } from '@branchpulse/shared';
import { Badge, Card, CardBody, CardHeader, SelectField, type BadgeTone } from '@/components/ui';
import { cx, formatClockTime, formatPercent, formatWait } from '@/lib/format';
import { useForecast } from '@/services/queries';

type Prediction = ForecastView['services'][number];
type Interval = Prediction['intervals'][number];
type LoadLevel = Interval['load'];

const LOAD: Record<LoadLevel, { label: string; tone: BadgeTone; bar: string }> = {
  idle: { label: 'Idle', tone: 'neutral', bar: 'bg-slate-200' },
  low: { label: 'Low', tone: 'neutral', bar: 'bg-brand-200' },
  normal: { label: 'Normal', tone: 'success', bar: 'bg-brand-400' },
  busy: { label: 'Busy', tone: 'warning', bar: 'bg-amber-400' },
  overloaded: { label: 'Overloaded', tone: 'danger', bar: 'bg-red-500' },
  unstaffed: { label: 'No counter', tone: 'danger', bar: 'bg-red-300' },
};

type ForecastPanelProps = { branchId: string; services: ServiceCode[] };

/** Prediction engine output for the rest of today (R8). */
export function ForecastPanel({ branchId, services }: ForecastPanelProps) {
  const [service, setService] = useState<ServiceCode>(services[0] ?? 'pawning');
  const [interval, setIntervalMinutes] = useState<IntervalMinutes>(60);
  const forecast = useForecast(branchId, interval);
  const prediction = forecast.data?.services.find((s) => s.service === service);

  return (
    <Card className="min-w-0">
      <CardHeader
        title="Forecast for the rest of today"
        description={forecast.data?.disclaimer ?? 'Estimates from synthetic demo history.'}
        action={prediction?.confidence === 'low' ? <Badge tone="warning">Low confidence</Badge> : undefined}
      />
      <CardBody>
        <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:max-w-xl">
          <SelectField
            label="Service"
            value={service}
            onChange={(e) => setService(e.target.value as ServiceCode)}
            options={services.map((s) => ({ value: s, label: getService(s).label }))}
          />
          <SelectField
            label="Time interval"
            value={String(interval)}
            onChange={(e) => setIntervalMinutes(Number(e.target.value) as IntervalMinutes)}
            options={INTERVAL_OPTIONS.map((m) => ({ value: String(m), label: `${m} minutes` }))}
          />
        </div>
        {forecast.isError ? (
          <p className="text-sm text-red-700">The forecast could not be loaded. It will retry shortly.</p>
        ) : !prediction ? (
          <p className="text-sm text-slate-500">Loading forecast…</p>
        ) : prediction.intervals.length === 0 ? (
          <p className="text-sm text-slate-500">The branch is closed for today. The forecast restarts tomorrow morning.</p>
        ) : (
          <PredictionDetail prediction={prediction} interval={interval} />
        )}
      </CardBody>
    </Card>
  );
}

function PredictionDetail({ prediction, interval }: { prediction: Prediction; interval: IntervalMinutes }) {
  const { intervals, totals, now } = prediction;
  const max = Math.max(1, ...intervals.map((i) => i.expectedArrivals));
  const name = getService(prediction.service).label;
  return (
    <>
      <dl className="mb-4 grid grid-cols-2 gap-3 text-sm md:grid-cols-4">
        <Figure label="Wait if joining now" value={formatWait(now.estimatedWaitMinutes)} hint={`${now.waiting} waiting`} />
        <Figure label="Expected arrivals" value={String(Math.round(totals.expectedArrivals))} hint="Rest of today" />
        <Figure label="Workload" value={`${Math.round(totals.workloadMinutes)} min`} hint="Counter time to serve them" />
        <Figure
          label="Peak utilisation"
          value={formatPercent(totals.peakUtilization)}
          hint={totals.peakStart ? `At ${formatClockTime(totals.peakStart)}` : 'No open counter'}
        />
      </dl>

      <div className="flex h-32 items-end gap-1" role="list" aria-label={`Expected ${name} arrivals per ${interval} minutes`}>
        {intervals.map((i) => (
          <div key={i.start} role="listitem" className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1">
            {interval === 60 && <span className="text-[11px] tabular-nums text-slate-600">{Math.round(i.expectedArrivals)}</span>}
            <div
              className={cx('w-full rounded-t', LOAD[i.load].bar)}
              style={{ height: `${(i.expectedArrivals / max) * 100}%`, minHeight: 2 }}
              aria-label={`${formatClockTime(i.start)}: about ${i.expectedArrivals} arrivals, ${LOAD[i.load].label.toLowerCase()} load`}
            />
          </div>
        ))}
      </div>
      <p className="mt-1 flex justify-between text-[10px] text-slate-500">
        <span>{formatClockTime(intervals[0]?.start ?? '08:00')}</span>
        <span>{formatClockTime(intervals[intervals.length - 1]?.start ?? '17:00')}</span>
      </p>

      <div className="mt-4 max-h-80 overflow-auto">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-white text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th scope="col" className="py-1 pr-3 font-medium">Time</th>
              <th scope="col" className="py-1 pr-3 text-right font-medium">Arrivals</th>
              <th scope="col" className="py-1 pr-3 text-right font-medium">Queue</th>
              <th scope="col" className="py-1 pr-3 text-right font-medium">Wait</th>
              <th scope="col" className="py-1 pr-3 text-right font-medium">Workload</th>
              <th scope="col" className="py-1 pr-3 text-right font-medium">Utilisation</th>
              <th scope="col" className="py-1 pr-3 font-medium">Load</th>
              <th scope="col" className="py-1 text-right font-medium">Counters needed</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {intervals.map((i) => (
              <tr key={i.start}>
                <td className="whitespace-nowrap py-1.5 pr-3">{formatClockTime(i.start)}</td>
                <td className="py-1.5 pr-3 text-right tabular-nums">{i.expectedArrivals}</td>
                <td className="py-1.5 pr-3 text-right tabular-nums">{i.projectedQueue}</td>
                <td className="whitespace-nowrap py-1.5 pr-3 text-right">{formatWait(i.projectedWaitMinutes)}</td>
                <td className="whitespace-nowrap py-1.5 pr-3 text-right tabular-nums">{Math.round(i.workloadMinutes)} min</td>
                <td className="py-1.5 pr-3 text-right tabular-nums">{formatPercent(i.utilization)}</td>
                <td className="py-1.5 pr-3"><Badge tone={LOAD[i.load].tone}>{LOAD[i.load].label}</Badge></td>
                <td className="py-1.5 text-right tabular-nums">{i.countersNeeded}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <details className="mt-4 rounded-lg bg-slate-50 px-4 py-3 text-sm text-slate-700">
        <summary className="cursor-pointer font-medium text-slate-900">How this is calculated</summary>
        <ol className="mt-2 list-decimal space-y-1 pl-5">
          {prediction.explanation.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ol>
      </details>
    </>
  );
}

function Figure({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="rounded-lg border border-slate-200 px-3 py-2">
      <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</dt>
      <dd className="text-lg font-bold tabular-nums text-slate-900">{value}</dd>
      <dd className="text-xs text-slate-500">{hint}</dd>
    </div>
  );
}
