import { useConnection } from '@/services/data-context';

/** Shown while requests fail or the browser is offline; data keeps its last values (E-16). */
export function ConnectionBanner() {
  const { isDisconnected } = useConnection();
  if (!isDisconnected) return null;
  return (
    <div role="status" className="bg-amber-100 px-4 py-2 text-center text-sm font-medium text-amber-900">
      Reconnecting… Showing the last data we received.
    </div>
  );
}
