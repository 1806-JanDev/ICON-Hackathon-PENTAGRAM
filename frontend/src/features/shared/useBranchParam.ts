import { useSearchParams } from 'react-router-dom';
import type { BranchSummary } from '@branchpulse/shared';

/**
 * Keeps the selected branch in the URL (?branch=...) so views can be
 * bookmarked and shared, falling back to the first branch.
 */
export function useBranchParam(branches: BranchSummary[] | undefined): [BranchSummary | undefined, (branchId: string) => void] {
  const [params, setParams] = useSearchParams();
  const requested = params.get('branch');
  const branch = branches?.find((b) => b.id === requested) ?? branches?.[0];
  const setBranch = (branchId: string) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set('branch', branchId);
        next.delete('counter');
        return next;
      },
      { replace: true },
    );
  return [branch, setBranch];
}
