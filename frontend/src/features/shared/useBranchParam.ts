import { useSearchParams } from 'react-router-dom';
import type { Branch } from '@/domain/types';
import { useDemoStore } from '@/state/demo-store-context';

/**
 * Keeps the selected branch in the URL (?branch=...) so views can be
 * bookmarked and shared, falling back to the first branch.
 */
export function useBranchParam(): [Branch, (branchId: string) => void] {
  const { state } = useDemoStore();
  const [params, setParams] = useSearchParams();
  const requested = params.get('branch');
  const fallback = state.branches[0];
  if (!fallback) throw new Error('Demo data has no branches');
  const branch = state.branches.find((b) => b.id === requested) ?? fallback;
  const setBranch = (branchId: string) => {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set('branch', branchId);
        next.delete('counter');
        return next;
      },
      { replace: true },
    );
  };
  return [branch, setBranch];
}
