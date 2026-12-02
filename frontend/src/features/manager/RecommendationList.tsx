import { useState } from 'react';
import { getService, type RecommendationView } from '@branchpulse/shared';
import { Badge, Button } from '@/components/ui';
import { cx, formatPercent, formatWait } from '@/lib/format';

const TONES: Record<1 | 2 | 3, string> = {
  1: 'border-red-200 bg-red-50',
  2: 'border-amber-200 bg-amber-50',
  3: 'border-slate-200 bg-slate-50',
};

const PRIORITY: Record<1 | 2 | 3, string> = { 1: 'Urgent', 2: 'Soon', 3: 'Plan ahead' };

type Effect = NonNullable<RecommendationView['impact']>['target'];

type RecommendationListProps = {
  recommendations: RecommendationView[];
  busy: boolean;
  onApprove: (rec: RecommendationView) => void;
};

/**
 * Staffing recommendations with their reasons and estimated effect. Nothing
 * changes until a branch manager approves an item (the server checks the role).
 */
export function RecommendationList({ recommendations, busy, onApprove }: RecommendationListProps) {
  if (recommendations.length === 0) return null;
  return (
    <section aria-label="Recommendations" className="space-y-2">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Recommendations · need your approval</h2>
      <ul className="space-y-2">
        {recommendations.map((rec) => (
          <RecommendationItem key={rec.id} rec={rec} busy={busy} onApprove={onApprove} />
        ))}
      </ul>
    </section>
  );
}

function RecommendationItem({ rec, busy, onApprove }: { rec: RecommendationView; busy: boolean; onApprove: (rec: RecommendationView) => void }) {
  const [isConfirming, setConfirming] = useState(false);
  return (
    <li className={cx('rounded-lg border px-4 py-3 text-slate-900', TONES[rec.priority])}>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">
            <Badge className="mr-2" tone={rec.priority === 1 ? 'danger' : rec.priority === 2 ? 'warning' : 'neutral'}>
              {PRIORITY[rec.priority]}
            </Badge>
            {rec.message}
          </p>
          {rec.impact ? (
            <p className="mt-1 text-xs text-slate-600">
              Estimated effect: <EffectText effect={rec.impact.target} />
              {rec.impact.donor && (
                <>
                  ; <EffectText effect={rec.impact.donor} />
                </>
              )}
              .
            </p>
          ) : (
            <p className="mt-1 text-xs text-slate-600">Advice only: no counter change can be made from here.</p>
          )}
        </div>
        {rec.canApprove && !isConfirming && (
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => setConfirming(true)}>
            Review and approve
          </Button>
        )}
      </div>
      <details className="mt-2 text-sm" open={isConfirming}>
        <summary className="cursor-pointer text-xs font-medium text-slate-700">Why this is recommended</summary>
        <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs text-slate-700">
          {rec.reasons.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      </details>
      {isConfirming && (
        <div role="group" aria-label="Confirm recommendation" className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-200 pt-3">
          <p className="flex-1 text-sm">Approve this change? It takes effect right away.</p>
          <Button size="sm" disabled={busy} onClick={() => onApprove(rec)}>
            Approve
          </Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => setConfirming(false)}>
            Cancel
          </Button>
        </div>
      )}
    </li>
  );
}

function EffectText({ effect }: { effect: Effect }) {
  return (
    <span>
      {getService(effect.service).label} wait {formatWait(effect.waitBefore)} → {formatWait(effect.waitAfter)}
      {effect.utilizationBefore !== null && (
        <>
          , next hour {formatPercent(effect.utilizationBefore)} → {formatPercent(effect.utilizationAfter)} busy
        </>
      )}
    </span>
  );
}
