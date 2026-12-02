import { getService, type StaffView } from '@branchpulse/shared';
import { Badge, Card, CardHeader, type BadgeTone } from '@/components/ui';
import { useStaff } from '@/services/queries';
import { QueryState } from '../shared/QueryState';

const STATUS: Record<StaffView['status'], { label: string; tone: BadgeTone }> = {
  'on-counter': { label: 'On counter', tone: 'success' },
  available: { label: 'Available', tone: 'brand' },
  'on-break': { label: 'On break', tone: 'neutral' },
};

/** Who is on shift and what they are trained for (synthetic staff, decision D12). */
export function StaffPanel({ branchId }: { branchId: string }) {
  const staff = useStaff(branchId);
  return (
    <Card>
      <CardHeader
        title="Staff and training"
        description="Recommendations only use staff for services they are recorded as trained for."
      />
      <QueryState query={staff} loadingLabel="Loading staff">
        {(list) => (
          <ul className="divide-y divide-slate-100">
            {list.map((s) => (
              <li key={s.id} className="flex flex-col gap-1 px-5 py-3 sm:flex-row sm:items-center sm:gap-3">
                <span className="min-w-0 flex-1 font-medium text-slate-900">
                  {s.label}
                  {s.counterLabel && <span className="font-normal text-slate-500"> · {s.counterLabel}</span>}
                </span>
                <span className="flex flex-wrap items-center gap-1.5">
                  {s.qualifications === null ? (
                    <Badge tone="warning">Training not recorded · not recommended</Badge>
                  ) : (
                    s.qualifications.map((q) => <Badge key={q}>{getService(q).shortLabel}</Badge>)
                  )}
                  <Badge tone={STATUS[s.status].tone}>{STATUS[s.status].label}</Badge>
                </span>
              </li>
            ))}
          </ul>
        )}
      </QueryState>
    </Card>
  );
}
