import { getService } from '@branchpulse/shared';
import type { ServiceCode } from '@branchpulse/shared';
import { cx } from '@/lib/format';

const COLORS: Record<ServiceCode, string> = {
  pawning: 'bg-violet-100 text-violet-800',
  'remittance-send': 'bg-sky-100 text-sky-800',
  'remittance-receive': 'bg-teal-100 text-teal-800',
  'bills-payment': 'bg-orange-100 text-orange-800',
  insurance: 'bg-rose-100 text-rose-800',
};

/** Square letter chip identifying a service, matching the ticket prefix. */
export function ServiceIcon({ service, size = 'md' }: { service: ServiceCode; size?: 'sm' | 'md' | 'lg' }) {
  const sizes = { sm: 'h-6 w-6 text-xs', md: 'h-9 w-9 text-sm', lg: 'h-12 w-12 text-lg' };
  return (
    <span
      aria-hidden="true"
      className={cx('inline-flex shrink-0 items-center justify-center rounded-lg font-bold', COLORS[service], sizes[size])}
    >
      {getService(service).prefix}
    </span>
  );
}
