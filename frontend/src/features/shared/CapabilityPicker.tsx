import { getService, type CounterView, type ServiceCode } from '@branchpulse/shared';
import { cx } from '@/lib/format';

type CapabilityPickerProps = {
  counter: Pick<CounterView, 'label' | 'service' | 'capabilities'>;
  services: ServiceCode[];
  disabled?: boolean;
  onChange: (capabilities: ServiceCode[]) => void;
};

/**
 * Toggle chips for the services a counter can handle. The primary service
 * cannot be switched off here; change the primary service first.
 */
export function CapabilityPicker({ counter, services, disabled, onChange }: CapabilityPickerProps) {
  const toggle = (service: ServiceCode) => {
    const has = counter.capabilities.includes(service);
    onChange(has ? counter.capabilities.filter((s) => s !== service) : [...counter.capabilities, service]);
  };
  return (
    <div role="group" aria-label={`${counter.label} handles`} className="flex flex-wrap gap-1.5">
      {services.map((service) => {
        const isOn = counter.capabilities.includes(service);
        const isPrimary = service === counter.service;
        return (
          <button
            key={service}
            type="button"
            aria-pressed={isOn}
            disabled={disabled || isPrimary}
            title={isPrimary ? 'Primary service' : undefined}
            onClick={() => toggle(service)}
            className={cx(
              'rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset transition',
              'focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:cursor-not-allowed',
              isOn ? 'bg-brand-50 text-brand-800 ring-brand-300' : 'bg-white text-slate-500 ring-slate-200 hover:bg-slate-50',
              isPrimary && 'font-semibold',
            )}
          >
            {isOn ? '✓ ' : ''}
            {getService(service).shortLabel}
            {isPrimary ? ' (primary)' : ''}
          </button>
        );
      })}
    </div>
  );
}
