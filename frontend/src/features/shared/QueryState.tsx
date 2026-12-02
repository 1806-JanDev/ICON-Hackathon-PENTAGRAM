import type { UseQueryResult } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { ErrorState, PageSkeleton } from '@/components/ui';
import { DataSourceError, errorMessage } from '@/services/data-source';

interface QueryStateProps<T> {
  query: UseQueryResult<T>;
  children: (data: T) => ReactNode;
  /** Rendered instead of the generic error when the item does not exist. */
  notFound?: ReactNode;
  loadingLabel?: string;
}

/** Standard loading / error / not-found handling for a page query (R13.4). */
export function QueryState<T>({ query, children, notFound, loadingLabel }: QueryStateProps<T>) {
  if (query.data !== undefined) return <>{children(query.data)}</>;
  if (query.isError) {
    if (notFound && query.error instanceof DataSourceError && query.error.code === 'NOT_FOUND') return <>{notFound}</>;
    return <ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} />;
  }
  return <PageSkeleton label={loadingLabel} />;
}
