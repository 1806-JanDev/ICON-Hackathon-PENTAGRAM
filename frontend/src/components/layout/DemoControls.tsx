import { Button, Switch, useToast } from '@/components/ui';
import { errorMessage } from '@/services/data-source';
import { useSimulation } from '@/services/data-context';
import { useDemoReset } from '@/services/queries';

export function DemoControls({ compact = false }: { compact?: boolean }) {
  const { isSimulating, setSimulating } = useSimulation();
  const reset = useDemoReset();
  const { notify } = useToast();
  return (
    <div className={compact ? 'flex items-center gap-3' : 'flex flex-col gap-3'}>
      <Switch
        checked={isSimulating}
        onChange={(on) => {
          setSimulating(on);
          notify(on ? 'Simulated branch traffic is on.' : 'Simulated branch traffic is off.');
        }}
        label="Simulate traffic"
      />
      <Button
        variant="ghost"
        size="sm"
        disabled={reset.isPending}
        onClick={() =>
          reset.mutate(undefined, {
            onSuccess: () => notify('Demo data was reset.', 'success'),
            onError: (e) => notify(errorMessage(e), 'error'),
          })
        }
      >
        Reset demo data
      </Button>
    </div>
  );
}
