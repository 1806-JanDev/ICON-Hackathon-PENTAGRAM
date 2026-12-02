import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { DataSourceError, type DataSource } from '@/services/data-source';
import { LocalDataSource } from '@/services/local-data-source';
import { emptyState } from '../fixtures';
import { renderApp } from './renderApp';

/** A data source whose reads fail, to exercise error states (R13.4, E-15, E-16). */
function failingSource(error: Error): DataSource & { calls: string[] } {
  const real = new LocalDataSource({ initialState: emptyState(), persist: false });
  const calls: string[] = [];
  return new Proxy(real, {
    get(target, prop, receiver) {
      if (prop === 'calls') return calls;
      const value = Reflect.get(target, prop, receiver);
      if (typeof value !== 'function') return value;
      return () => {
        calls.push(String(prop));
        return Promise.reject(error);
      };
    },
  }) as unknown as DataSource & { calls: string[] };
}

describe('loading, error and offline states', () => {
  it('shows a loading state, then data', async () => {
    renderApp('/customer', emptyState());
    expect(screen.getByRole('status')).toHaveTextContent('Loading branches');
    expect(await screen.findByText('Test Branch (TEST)')).toBeInTheDocument();
  });

  it('shows an error with retry when the server fails, plus the reconnecting banner', async () => {
    const user = userEvent.setup();
    const source = failingSource(new DataSourceError('INTERNAL_ERROR', 'Server unavailable.'));
    renderApp('/customer', source);
    expect(await screen.findByRole('alert')).toHaveTextContent('Server unavailable.');
    expect(screen.getByText(/Reconnecting/)).toBeInTheDocument();
    const before = source.calls.length;
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(source.calls.length).toBeGreaterThan(before));
  });

  it('treats an unexpected error as a generic failure', async () => {
    renderApp('/manager/branches', failingSource(new TypeError('Failed to fetch')));
    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong. Please try again.');
  });

  it('shows "Ticket not found" for an unknown token (R3.6)', async () => {
    renderApp(`/customer/tickets/${'f'.repeat(32)}`, emptyState());
    expect(await screen.findByText('Ticket not found')).toBeInTheDocument();
  });

  it('shows "Branch not found" for an unknown branch', async () => {
    renderApp('/customer/branches/zzz', emptyState());
    expect(await screen.findByText('Branch not found')).toBeInTheDocument();
  });
});
