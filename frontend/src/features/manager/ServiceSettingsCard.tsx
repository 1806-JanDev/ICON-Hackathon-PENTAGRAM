import { useState, type FormEvent } from 'react';
import { getService, type ServiceCode, type ServiceSettingsView } from '@branchpulse/shared';
import { Badge, Button, Card, CardHeader, TextField, useToast } from '@/components/ui';
import { errorMessage } from '@/services/data-source';
import { useServiceSettings, useUpdateServiceSettings } from '@/services/queries';
import { QueryState } from '../shared/QueryState';

/** Branch service durations used for wait estimates until enough live samples exist. */
export function ServiceSettingsCard({ branchId }: { branchId: string }) {
  const settings = useServiceSettings(branchId);
  return (
    <Card>
      <CardHeader
        title="Service times"
        description="Expected minutes per customer. Used for wait estimates until today's live average takes over."
      />
      <QueryState query={settings} loadingLabel="Loading service times">
        {(view) => <SettingsForm branchId={branchId} view={view} />}
      </QueryState>
    </Card>
  );
}

function SettingsForm({ branchId, view }: { branchId: string; view: ServiceSettingsView }) {
  const update = useUpdateServiceSettings(branchId);
  const { notify } = useToast();
  const [draft, setDraft] = useState<Partial<Record<ServiceCode, string>>>({});
  const valueOf = (service: ServiceCode, minutes: number) => draft[service] ?? String(minutes);

  const changes = (): Partial<Record<ServiceCode, number | null>> => {
    const out: Partial<Record<ServiceCode, number | null>> = {};
    for (const s of view.services) {
      const raw = draft[s.service];
      if (raw === undefined || Number(raw) === s.minutes) continue;
      out[s.service] = raw.trim() === '' ? null : Number(raw);
    }
    return out;
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const serviceMinutes = changes();
    if (Object.keys(serviceMinutes).length === 0) return;
    update.mutate(
      { serviceMinutes },
      {
        onSuccess: () => {
          setDraft({});
          notify('Service times saved.', 'success');
        },
        onError: (err) => notify(errorMessage(err), 'error'),
      },
    );
  };

  return (
    <form onSubmit={submit} className="space-y-4 px-5 py-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {view.services.map((s) => (
          <TextField
            key={s.service}
            label={`${getService(s.service).label} (min)`}
            type="number"
            inputMode="decimal"
            min={1}
            max={120}
            step={0.5}
            value={valueOf(s.service, s.minutes)}
            onChange={(e) => setDraft((d) => ({ ...d, [s.service]: e.target.value }))}
            hint={
              s.source === 'branch' ? (
                <>
                  <Badge tone="brand">Branch setting</Badge> Network default {s.networkMinutes} min. Clear to use it.
                </>
              ) : (
                'Network default'
              )
            }
          />
        ))}
      </div>
      <div className="flex justify-end">
        <Button type="submit" disabled={update.isPending || Object.keys(changes()).length === 0}>
          Save service times
        </Button>
      </div>
    </form>
  );
}
