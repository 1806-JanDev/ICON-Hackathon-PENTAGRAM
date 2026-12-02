interface BarDatum {
  label: string;
  value: number;
}

interface BarChartProps {
  data: BarDatum[];
  /** Accessible summary of what the chart shows. */
  title: string;
  highlightLabel?: string;
}

/** Lightweight bar chart (no chart library) for small dashboard series. */
export function BarChart({ data, title, highlightLabel }: BarChartProps) {
  const max = Math.max(1, ...data.map((d) => d.value));
  return (
    <figure>
      <figcaption className="sr-only">{title}</figcaption>
      <div className="flex h-40 items-end gap-1.5 sm:gap-2" role="list">
        {data.map((d) => (
          <div key={d.label} role="listitem" className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1">
            <span className="text-[11px] font-medium tabular-nums text-slate-600">{d.value}</span>
            <div
              className={d.label === highlightLabel ? 'w-full rounded-t bg-brand-600' : 'w-full rounded-t bg-brand-300'}
              style={{ height: `${(d.value / max) * 100}%`, minHeight: d.value > 0 ? 4 : 2 }}
              aria-label={`${d.label}: ${d.value}`}
            />
            <span className="w-full truncate text-center text-[10px] text-slate-500 sm:text-[11px]">{d.label}</span>
          </div>
        ))}
      </div>
    </figure>
  );
}
