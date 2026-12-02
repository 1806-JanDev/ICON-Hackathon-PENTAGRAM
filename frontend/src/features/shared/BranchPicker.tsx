import { SelectField } from '@/components/ui';
import { REGIONS } from '@/domain/services';
import { useDemoStore } from '@/state/demo-store-context';

interface BranchPickerProps {
  value: string;
  onChange: (branchId: string) => void;
  className?: string;
}

export function BranchPicker({ value, onChange, className }: BranchPickerProps) {
  const { state } = useDemoStore();
  const options = state.branches.map((b) => ({
    value: b.id,
    label: `${b.name} (${REGIONS.find((r) => r.id === b.regionId)?.name ?? b.regionId})`,
  }));
  return (
    <SelectField
      label="Branch"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      options={options}
      className={className}
    />
  );
}
