import { getService, type ServiceCode, type WhatIfView } from '@branchpulse/shared';
import { Card, CardBody, CardHeader } from '@/components/ui';
import { cx, formatClockTime, formatPercent } from '@/lib/format';

type Scenario = WhatIfView['a'];

/** Bar colours per service, matching the service chips. */
const SERVICE_BAR: Record<ServiceCode, string> = {
  pawning: 'bg-violet-400',
  'remittance-send': 'bg-sky-400',
  'remittance-receive': 'bg-teal-400',
  'bills-payment': 'bg-orange-400',
  insurance: 'bg-rose-400',
};

const A_BAR = 'bg-slate-400';
const B_BAR = 'bg-brand-600';

function duration(min: number | null): string {
  if (min === null) return 'Not all served';
  if (min < 60) return `${Math.round(min)} min`;
  const h = Math.floor(min / 60);
  const m = Math.round(min - h * 60);
  return m ? `${h} h ${m} min` : `${h} h`;
}

type Better = 'lower' | 'higher' | 'neutral';

interface MetricRow {
  label: string;
  hint: string;
  a: number | null;
  b: number | null;
  format: (n: number | null) => string;
  better: Better;
  unit?: string;
}

function rows(r: WhatIfView): MetricRow[] {
  const ma = r.a.metrics;
  const mb = r.b.metrics;
  const min = (n: number | null) => (n === null ? '—' : `${n} min`);
  return [
    { label: 'Average wait', hint: 'From joining the line to being called', a: ma.avgWaitMinutes, b: mb.avgWaitMinutes, format: min, better: 'lower', unit: 'min' },
    { label: '9 in 10 customers wait under', hint: '90th percentile wait', a: ma.p90WaitMinutes, b: mb.p90WaitMinutes, format: min, better: 'lower', unit: 'min' },
    { label: 'Queue clearance time', hint: 'Until the last simulated customer is finished', a: ma.clearanceMinutes, b: mb.clearanceMinutes, format: duration, better: 'lower', unit: 'min' },
    { label: 'Customer throughput', hint: `Customers finished per hour in the ${r.horizonMinutes}-minute window`, a: ma.throughputPerHour, b: mb.throughputPerHour, format: (n) => (n === null ? '—' : `${n} / hr`), better: 'higher', unit: '/ hr' },
    { label: 'Counter utilisation', hint: 'Busy time ÷ open counters × window', a: ma.utilization, b: mb.utilization, format: formatPercent, better: 'neutral' },
    { label: 'Customers no counter can serve', hint: 'Per run, average', a: ma.unserved, b: mb.unserved, format: (n) => String(n ?? 0), better: 'lower' },
  ];
}

function Difference({ row }: { row: MetricRow }) {
  if (row.a === null || row.b === null) return <span className="text-slate-500">—</span>;
  const d = Math.round((row.b - row.a) * (row.format === formatPercent ? 100 : 10)) / (row.format === formatPercent ? 1 : 10);
  if (d === 0) return <span className="text-slate-500">No change</span>;
  const good = row.better === 'neutral' ? null : (row.better === 'lower') === d < 0;
  const text = row.format === formatPercent ? `${d > 0 ? '+' : ''}${d} pts` : `${d > 0 ? '+' : ''}${d}${row.unit ? ` ${row.unit}` : ''}`;
  return <span className={cx('font-semibold', good === null ? 'text-slate-700' : good ? 'text-emerald-700' : 'text-red-700')}>{text}</span>;
}

function PairedBars({ row }: { row: MetricRow }) {
  const max = Math.max(row.a ?? 0, row.b ?? 0, 0.0001);
  return (
    <div className="space-y-1" aria-hidden="true">
      {(['a', 'b'] as const).map((k) => (
        <div key={k} className="flex items-center gap-2">
          <span className="w-3 text-[10px] font-semibold uppercase text-slate-500">{k}</span>
          <div className="h-2.5 flex-1 rounded bg-slate-100">
            <div className={cx('h-2.5 rounded', k === 'a' ? A_BAR : B_BAR)} style={{ width: `${((row[k] ?? 0) / max) * 100}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

export function WhatIfResults({ result: r }: { result: WhatIfView }) {
  return (
    <section aria-label="Simulation results" className="min-w-0 space-y-6">
      <Card>
        <CardHeader
          title="Result"
          description={`${r.runs} simulated runs of the next ${r.horizonMinutes / 60} hour${r.horizonMinutes > 60 ? 's' : ''} from ${formatClockTime(r.startsAt)}, about ${Math.round(r.customersPerRun)} customers each (${r.alreadyWaiting} already waiting). A and B saw the same customers in every run.`}
        />
        <CardBody className="space-y-4">
          {r.changes.length > 0 ? (
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">What B changes</h3>
              <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm text-slate-700">
                {r.changes.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="text-sm text-slate-600">B is the same as A. Change a counter above to compare.</p>
          )}
          <ul className="space-y-1 rounded-lg bg-slate-50 px-4 py-3 text-sm text-slate-900">
            {r.summary.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
          {r.warnings.map((w) => (
            <p key={w.message} className="rounded-lg bg-amber-50 px-4 py-2 text-sm text-amber-900">
              {w.message}
            </p>
          ))}
        </CardBody>
        <div className="relative overflow-x-auto border-t border-slate-100">
          <table className="w-full text-sm">
            <caption className="sr-only">Scenario A compared with scenario B</caption>
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th scope="col" className="px-3 py-2 font-medium sm:px-5">Measure</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">A · now</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">B · proposed</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Difference</th>
                <th scope="col" className="hidden w-40 px-5 py-2 font-medium sm:table-cell">
                  <span className="sr-only">Comparison bars</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows(r).map((row) => (
                <tr key={row.label}>
                  <th scope="row" className="px-3 py-3 text-left font-medium text-slate-900 sm:px-5">
                    {row.label}
                    <span className="hidden text-xs font-normal text-slate-500 sm:block">{row.hint}</span>
                  </th>
                  <td className="px-2 py-3 text-right tabular-nums sm:whitespace-nowrap sm:px-3">{row.format(row.a)}</td>
                  <td className="px-2 py-3 text-right tabular-nums sm:whitespace-nowrap sm:px-3">{row.format(row.b)}</td>
                  <td className="px-2 py-3 text-right tabular-nums sm:whitespace-nowrap sm:px-3"><Difference row={row} /></td>
                  <td className="hidden px-5 py-3 sm:table-cell"><PairedBars row={row} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card className="min-w-0">
          <CardHeader title="Customers waiting over time" description="Average across runs" />
          <CardBody>
            <QueueChart r={r} />
          </CardBody>
        </Card>
        <Card className="min-w-0">
          <CardHeader title="Average wait by service" />
          <CardBody>
            <ServiceWaits r={r} />
          </CardBody>
        </Card>
      </div>

      <Card>
        <CardHeader title="Workload distribution" description="Share of the window each counter spends serving, split by service. The number is customers finished in the window." />
        <CardBody>
          <Workload r={r} />
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="How this is calculated" description={r.disclaimer} />
        <CardBody>
          <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">
            {r.assumptions.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-slate-500">
            Expected new arrivals in the window (from the forecast):{' '}
            {Object.entries(r.expectedArrivals)
              .map(([s, n]) => `${getService(s as ServiceCode).label} ${n}`)
              .join(', ')}
            . Random seed {r.seed}.
          </p>
        </CardBody>
      </Card>
    </section>
  );
}

function Legend() {
  return (
    <div className="mb-2 flex gap-4 text-xs text-slate-600">
      <span className="flex items-center gap-1.5"><span className={cx('h-2.5 w-2.5 rounded-sm', A_BAR)} />A · now</span>
      <span className="flex items-center gap-1.5"><span className={cx('h-2.5 w-2.5 rounded-sm', B_BAR)} />B · proposed</span>
    </div>
  );
}

function QueueChart({ r }: { r: WhatIfView }) {
  const W = 600;
  const H = 180;
  const pad = { l: 32, r: 8, t: 8, b: 22 };
  const n = r.a.queueTimeline.length;
  const max = Math.max(1, ...r.a.queueTimeline, ...r.b.queueTimeline);
  const x = (i: number) => pad.l + (i / Math.max(1, n - 1)) * (W - pad.l - pad.r);
  const y = (v: number) => pad.t + (1 - v / max) * (H - pad.t - pad.b);
  const line = (vals: number[]) => vals.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const [h = 0, m = 0] = r.startsAt.split(':').map(Number);
  const tick = (minute: number) => {
    const t = h * 60 + m + minute;
    return formatClockTime(`${String(Math.floor(t / 60) % 24).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`);
  };
  const ticks = [0, r.horizonMinutes / 2, r.horizonMinutes];
  return (
    <figure>
      <Legend />
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`Customers waiting: A peaks at ${Math.max(...r.a.queueTimeline)}, B peaks at ${Math.max(...r.b.queueTimeline)}.`}>
        {[0, max / 2, max].map((v) => (
          <g key={v}>
            <line x1={pad.l} x2={W - pad.r} y1={y(v)} y2={y(v)} className="stroke-slate-200" strokeWidth={1} />
            <text x={pad.l - 6} y={y(v) + 4} textAnchor="end" className="fill-slate-500 text-[11px]">{Math.round(v)}</text>
          </g>
        ))}
        {ticks.map((t) => (
          <text key={t} x={x((t / r.horizonMinutes) * (n - 1))} y={H - 4} textAnchor={t === 0 ? 'start' : t === r.horizonMinutes ? 'end' : 'middle'} className="fill-slate-500 text-[11px]">
            {tick(t)}
          </text>
        ))}
        <path d={line(r.a.queueTimeline)} fill="none" className="stroke-slate-400" strokeWidth={2.5} strokeDasharray="6 4" />
        <path d={line(r.b.queueTimeline)} fill="none" className="stroke-brand-600" strokeWidth={2.5} />
      </svg>
    </figure>
  );
}

function ServiceWaits({ r }: { r: WhatIfView }) {
  const rowsOf = r.a.services.map((sa) => ({ sa, sb: r.b.services.find((x) => x.service === sa.service) }));
  const max = Math.max(1, ...r.a.services.map((s) => s.avgWaitMinutes ?? 0), ...r.b.services.map((s) => s.avgWaitMinutes ?? 0));
  return (
    <div>
      <Legend />
      <ul className="space-y-3">
        {rowsOf.map(({ sa, sb }) => (
          <li key={sa.service}>
            <p className="text-sm font-medium text-slate-900">
              {getService(sa.service).label} <span className="font-normal text-slate-500">· {sa.customers} customers per run</span>
            </p>
            {([['A', sa, A_BAR], ['B', sb, B_BAR]] as const).map(([k, s, color]) => (
              <div key={k} className="mt-1 flex items-center gap-2 text-xs">
                <span className="w-3 font-semibold text-slate-500">{k}</span>
                <div className="h-3 flex-1 rounded bg-slate-100">
                  {s?.avgWaitMinutes !== null && s?.avgWaitMinutes !== undefined && (
                    <div className={cx('h-3 rounded', color)} style={{ width: `${(s.avgWaitMinutes / max) * 100}%` }} />
                  )}
                </div>
                <span className="w-28 text-right tabular-nums text-slate-700">
                  {s?.avgWaitMinutes === null || s?.avgWaitMinutes === undefined ? 'No counter' : `${s.avgWaitMinutes} min`}
                </span>
              </div>
            ))}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Workload({ r }: { r: WhatIfView }) {
  const services = Array.from(
    new Set([...r.a.counters, ...r.b.counters].flatMap((c) => Object.keys(c.busyMinutesByService) as ServiceCode[])),
  );
  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-3 text-xs text-slate-600">
        {services.map((s) => (
          <span key={s} className="flex items-center gap-1.5">
            <span className={cx('h-2.5 w-2.5 rounded-sm', SERVICE_BAR[s])} />
            {getService(s).label}
          </span>
        ))}
      </div>
      <ul className="space-y-3">
        {r.a.counters.map((ca) => {
          const cb = r.b.counters.find((c) => c.counterId === ca.counterId);
          return (
            <li key={ca.counterId}>
              <p className="text-sm font-medium text-slate-900">{ca.label}</p>
              <CounterBar k="A" c={ca} horizon={r.horizonMinutes} />
              {cb && <CounterBar k="B" c={cb} horizon={r.horizonMinutes} />}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function CounterBar({ k, c, horizon }: { k: string; c: Scenario['counters'][number]; horizon: number }) {
  const parts = Object.entries(c.busyMinutesByService) as Array<[ServiceCode, number]>;
  return (
    <div className="mt-1 flex items-center gap-2 text-xs">
      <span className="w-3 font-semibold text-slate-500">{k}</span>
      <div
        className="flex h-3 flex-1 overflow-hidden rounded bg-slate-100"
        role="img"
        aria-label={`${c.label}, scenario ${k}: ${c.isOpen ? `${formatPercent(c.utilization)} busy, ${c.served} customers` : 'closed'}`}
      >
        {parts.map(([s, m]) => (
          <div key={s} className={SERVICE_BAR[s]} style={{ width: `${(m / horizon) * 100}%` }} />
        ))}
      </div>
      <span className="w-36 text-right tabular-nums text-slate-700">
        {c.isOpen ? `${formatPercent(c.utilization)} · ${c.served} served` : 'Closed'}
      </span>
    </div>
  );
}
