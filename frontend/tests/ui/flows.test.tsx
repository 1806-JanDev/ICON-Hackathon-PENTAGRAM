import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { createDemoState } from '@branchpulse/shared';
import { emptyState } from '../fixtures';
import { renderApp } from './renderApp';

describe('navigation', () => {
  it('reaches every main section from the header', async () => {
    const user = userEvent.setup();
    renderApp('/', createDemoState(Date.now(), 1));
    const nav = screen.getByRole('navigation', { name: 'Main' });

    await user.click(within(nav).getByRole('link', { name: 'Customer' }));
    expect(await screen.findByRole('heading', { name: 'Find a branch' })).toBeInTheDocument();

    await user.click(within(nav).getByRole('link', { name: 'Employee' }));
    expect(await screen.findByRole('heading', { name: 'Teller console' })).toBeInTheDocument();

    await user.click(within(nav).getByRole('link', { name: 'Manager' }));
    expect(await screen.findByText("Live queues, counters, forecast and today's performance.")).toBeInTheDocument();

    await user.click(screen.getByRole('link', { name: 'All branches' }));
    expect(await screen.findByRole('heading', { name: 'All branches' })).toBeInTheDocument();
  });

  it('shows a not-found page for unknown routes', () => {
    renderApp('/nowhere', emptyState());
    expect(screen.getByText('Page not found')).toBeInTheDocument();
  });

  it('opens the mobile menu', async () => {
    const user = userEvent.setup();
    renderApp('/', emptyState());
    await user.click(screen.getByRole('button', { name: 'Open menu' }));
    expect(within(screen.getByRole('navigation', { name: 'Mobile' })).getByRole('link', { name: 'Teller console' })).toBeInTheDocument();
  });
});

describe('customer and teller flow', () => {
  it('customer gets a ticket, teller calls it, ticket shows it is their turn', async () => {
    const user = userEvent.setup();
    const { router } = renderApp('/customer/branches/b1', emptyState());

    await user.click(await screen.findByRole('button', { name: 'Get a ticket for Pawning' }));
    expect(await screen.findByLabelText('Ticket P-001')).toBeInTheDocument();
    expect(screen.getByText('Waiting')).toBeInTheDocument();
    const ticketPath = router.state.location.pathname;

    await router.navigate('/employee?branch=b1');
    await user.click(await screen.findByRole('button', { name: /Call next \(P-001\)/ }));
    expect(await screen.findByTestId('now-serving')).toHaveTextContent('P-001');

    await router.navigate(ticketPath);
    expect(await screen.findByText("It's your turn. Please go to Counter 1.")).toBeInTheDocument();

    await router.navigate('/employee?branch=b1');
    await user.click(await screen.findByRole('button', { name: 'Complete' }));
    expect(await screen.findByText('No one is waiting for Pawning.')).toBeInTheDocument();

    await router.navigate('/customer/tickets');
    expect(await screen.findByText('Served')).toBeInTheDocument();
  });

  it('customer can cancel a waiting ticket', async () => {
    const user = userEvent.setup();
    renderApp('/customer/branches/b1', emptyState());
    await user.click(await screen.findByRole('button', { name: 'Get a ticket for Bills payment' }));
    await user.click(await screen.findByRole('button', { name: 'Cancel ticket' }));
    expect((await screen.findAllByText('Cancelled')).length).toBeGreaterThan(0);
  });

  it('limits a device to 3 active tickets (R2.6)', async () => {
    const user = userEvent.setup();
    const { router } = renderApp('/customer/branches/b1', emptyState());
    for (let i = 1; i <= 3; i += 1) {
      await user.click(await screen.findByRole('button', { name: 'Get a ticket for Pawning' }));
      await screen.findByLabelText(`Ticket P-00${i}`);
      await router.navigate('/customer/branches/b1');
    }
    await user.click(await screen.findByRole('button', { name: 'Get a ticket for Pawning' }));
    expect(await screen.findByText(/You already have 3 active tickets/)).toBeInTheDocument();

    await router.navigate('/customer/tickets');
    await screen.findByText('P-003');
    expect(screen.getAllByText(/^#\d in line/)).toHaveLength(3);
  });

  it('filters branches by search', async () => {
    const user = userEvent.setup();
    renderApp('/customer', createDemoState(Date.now(), 1));
    await user.type(await screen.findByLabelText('Search'), 'Davao');
    expect(await screen.findByText('1 branch')).toBeInTheDocument();
    expect(screen.getByText('Demo Branch Davao Poblacion')).toBeInTheDocument();
  });
});

describe('manager dashboard', () => {
  it('opens a closed counter and reassigns its service', async () => {
    const user = userEvent.setup();
    const state = emptyState();
    state.counters = [{ ...state.counters[0]!, isOpen: false }];
    renderApp('/manager?branch=b1', state);

    await user.click(await screen.findByRole('switch', { name: 'Counter 1 open' }));
    expect(await screen.findByText('Counter 1 is open.')).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Counter 1 open' })).toHaveAttribute('aria-checked', 'true');

    await user.selectOptions(screen.getByLabelText('Counter 1 service'), 'bills-payment');
    expect(await screen.findByText('Counter 1 now serves Bills payment.')).toBeInTheDocument();
  });

  it('shows the forecast and applies a recommendation (R8, R9)', async () => {
    const user = userEvent.setup();
    const state = emptyState([
      { id: 'c1', branchId: 'b1', label: 'Counter 1', service: 'pawning', isOpen: true, staffName: 'T', currentTicketId: null },
      { id: 'c2', branchId: 'b1', label: 'Counter 2', service: 'pawning', isOpen: false, staffName: 'T', currentTicketId: null },
    ]);
    const now = Date.now();
    state.tickets = Array.from({ length: 3 }, (_, i) => ({
      id: `t${i}`, token: `${i}`.repeat(32), deviceId: null, branchId: 'b1', service: 'bills-payment' as const, number: i + 1,
      displayNumber: `B-00${i + 1}`, status: 'waiting' as const, source: 'walk-in' as const, createdAt: now - 60_000, calledAt: null, completedAt: null, counterId: null,
    }));
    renderApp('/manager?branch=b1', state);

    expect(await screen.findByText('Forecast for the rest of today')).toBeInTheDocument();
    const rec = await screen.findByText('3 waiting for Bills payment with no counter. Open Counter 2 for Bills payment.');
    await user.click(within(rec.closest('li')!).getByRole('button', { name: 'Apply' }));
    expect(await screen.findByText(/Applied:/)).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Counter 2 open' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByLabelText('Counter 2 service')).toHaveValue('bills-payment');
  });
});
