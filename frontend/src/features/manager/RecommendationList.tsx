import type { CounterView, RecommendationView } from '@branchpulse/shared';
import { Button } from '@/components/ui';
import { cx } from '@/lib/format';

const TONES: Record<1 | 2 | 3, string> = {
  1: 'border-red-200 bg-red-50 text-red-900',
  2: 'border-amber-200 bg-amber-50 text-amber-900',
  3: 'border-slate-200 bg-slate-50 text-slate-800',
};

interface RecommendationListProps {
  recommendations: RecommendationView[];
  counters: CounterView[];
  busy: boolean;
  onApply: (rec: RecommendationView) => void;
}

/** Staffing suggestions (R9). The manager applies them; nothing happens automatically (R9.6). */
export function RecommendationList({ recommendations, counters, busy, onApply }: RecommendationListProps) {
  if (recommendations.length === 0) return null;
  return (
    <section aria-label="Recommendations" className="space-y-2">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Recommendations</h2>
      <ul className="space-y-2">
        {recommendations.map((rec) => {
          const counter = counters.find((c) => c.id === rec.counterId);
          const canApply = Boolean(counter) && rec.kind !== 'add-ahead' && !counter?.current;
          return (
            <li key={rec.id} className={cx('flex flex-col gap-2 rounded-lg border px-4 py-3 sm:flex-row sm:items-center', TONES[rec.priority])}>
              <p className="flex-1 text-sm font-medium">{rec.message}</p>
              {canApply && (
                <Button size="sm" variant="secondary" disabled={busy} onClick={() => onApply(rec)}>
                  Apply
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
