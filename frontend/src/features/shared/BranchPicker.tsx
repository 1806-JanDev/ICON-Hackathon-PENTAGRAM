import { REGIONS, type BranchSummary } from '@branchpulse/shared';
import { SelectField } from '@/components/ui';

interface BranchPickerProps {
  branches: BranchSummary[];
  value: string;
  onChange: (branchId: string) => void;
  className?: string;
}

export function BranchPicker({ branches, value, onChange, className }: BranchPickerProps) {
  return (
    <SelectField
      label="Branch"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      options={branches.map((b) => ({
        value: b.id,
        label: `${b.name} (${REGIONS.find((r) => r.id === b.regionId)?.name ?? b.regionId})`,
      }))}
      className={className}
    />
  );
}
