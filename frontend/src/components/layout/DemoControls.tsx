import { Button, Switch, useToast } from '@/components/ui';
import { useDemoStore } from '@/state/demo-store-context';

export function DemoControls({ compact = false }: { compact?: boolean }) {
  const { isSimulating, actions } = useDemoStore();
  const { notify } = useToast();
  return (
    <div className={compact ? 'flex items-center gap-3' : 'flex flex-col gap-3'}>
      <Switch
        checked={isSimulating}
        onChange={(on) => {
          actions.setSimulating(on);
          notify(on ? 'Simulated branch traffic is on.' : 'Simulated branch traffic is off.');
        }}
        label="Simulate traffic"
      />
      <Button
        variant="ghost"
        size="sm"
        onClick={() => {
          actions.resetDemo();
          notify('Demo data was reset.', 'success');
        }}
      >
        Reset demo data
      </Button>
    </div>
  );
}
