import type { ReactNode } from 'react';
import { Button } from './Button';

interface ErrorStateProps {
  title?: string;
  message: ReactNode;
  onRetry?: () => void;
  action?: ReactNode;
}

/** Shown when a view cannot load its data (R13.4, E-15). */
export function ErrorState({ title = 'Could not load this page', message, onRetry, action }: ErrorStateProps) {
  return (
    <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-6 py-8 text-center">
      <p className="font-semibold text-red-900">{title}</p>
      <p className="mx-auto mt-1 max-w-md text-sm text-red-800">{message}</p>
      <div className="mt-4 flex justify-center gap-2">
        {onRetry && (
          <Button variant="secondary" onClick={onRetry}>
            Try again
          </Button>
        )}
        {action}
      </div>
    </div>
  );
}
