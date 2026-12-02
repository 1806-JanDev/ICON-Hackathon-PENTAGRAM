import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { createDemoState } from '@branchpulse/shared';
import { LocalDataSource } from '@/services/local-data-source';
import { counter, emptyState } from '../fixtures';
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

  it('allows one active ticket per customer (R2.6)', async () => {
    const user = userEvent.setup();
    const { router } = renderApp('/customer/branches/b1', emptyState());
    await user.click(await screen.findByRole('button', { name: 'Get a ticket for Pawning' }));
    await screen.findByLabelText('Ticket P-001');

    await router.navigate('/customer/branches/b1');
    expect(await screen.findByText(/You already have ticket/)).toHaveTextContent('P-001');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Get a ticket for Pawning' })).toBeDisabled());
    expect(screen.getByRole('button', { name: 'Get a ticket for Bills payment' })).toBeDisabled();

    // Cancelling frees the customer to take another ticket.
    await user.click(screen.getByRole('link', { name: 'View my ticket' }));
    await user.click(await screen.findByRole('button', { name: 'Cancel ticket' }));
    await screen.findAllByText('Cancelled');
    await router.navigate('/customer/branches/b1');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Get a ticket for Pawning' })).toBeEnabled());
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

  it('explains a recommendation and applies it only after the manager approves', async () => {
    const user = userEvent.setup();
    const state = emptyState([counter({ id: 'c1' }), counter({ id: 'c2', label: 'Counter 2', isOpen: false })]);
    state.staff = [
      { id: 's1', branchId: 'b1', label: 'Floater Test', qualifications: ['bills-payment'], onBreak: false },
      { id: 's2', branchId: 'b1', label: 'New Hire Test', qualifications: null, onBreak: false },
    ];
    const now = Date.now();
    state.tickets = Array.from({ length: 3 }, (_, i) => ({
      id: `t${i}`, token: `${i}`.repeat(32), deviceId: null, branchId: 'b1', service: 'bills-payment' as const, number: i + 1,
      displayNumber: `B-00${i + 1}`, status: 'waiting' as const, source: 'walk-in' as const, createdAt: now - 60_000, calledAt: null, completedAt: null, counterId: null,
    }));
    renderApp('/manager?branch=b1', state);

    const rec = (await screen.findByText('Open Counter 2 for Bills payment with Floater Test.')).closest('li')!;
    expect(within(rec).getByText(/Bills payment: 3 waiting and no counter can serve them/)).toBeInTheDocument();
    expect(within(rec).getByText('Not proposed: New Hire Test (training not recorded).')).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Counter 2 open' })).toHaveAttribute('aria-checked', 'false');

    await user.click(within(rec).getByRole('button', { name: 'Review and approve' }));
    await user.click(within(rec).getByRole('button', { name: 'Approve' }));
    expect(await screen.findByText(/Approved: Open Counter 2/)).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Counter 2 open' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByLabelText('Counter 2 service')).toHaveValue('bills-payment');
    expect(await screen.findByText('Training not recorded · not recommended')).toBeInTheDocument();
  });

  it('saves a branch service time (configurable durations)', async () => {
    const user = userEvent.setup();
    renderApp('/manager?branch=b1', emptyState());
    const field = await screen.findByLabelText('Pawning (min)');
    await user.clear(field);
    await user.type(field, '12');
    await user.click(screen.getByRole('button', { name: 'Save service times' }));
    expect(await screen.findByText('Service times saved.')).toBeInTheDocument();
    expect(await screen.findByText('Branch setting')).toBeInTheDocument();
  });

  it('adds a backup service to a counter and shows it as backup capacity', async () => {
    const user = userEvent.setup();
    renderApp('/manager?branch=b1', emptyState());
    const group = await screen.findByRole('group', { name: 'Counter 1 handles' });
    await user.click(within(group).getByRole('button', { name: /Bills/ }));
    expect(await screen.findByText('Counter 1 services updated.')).toBeInTheDocument();
    expect(await screen.findByText('+1 backup')).toBeInTheDocument();
  });
});

describe('prediction engine on the manager dashboard', () => {
  it('switches to 30-minute intervals and explains the method', async () => {
    const user = userEvent.setup();
    const nineAm = new Date(2026, 11, 2, 9, 0).getTime();
    const state = createDemoState(nineAm, 1);
    const branchId = state.branches[0]!.id;
    renderApp(`/manager?branch=${branchId}`, new LocalDataSource({ initialState: state, persist: false, clock: () => nineAm }));
    expect(await screen.findByText(/Not trained on or validated against real Cebuana data/)).toBeInTheDocument();
    await user.selectOptions(await screen.findByLabelText('Time interval'), '30');
    expect(await screen.findByRole('list', { name: /arrivals per 30 minutes/ })).toBeInTheDocument();
    await user.click(screen.getByText('How this is calculated'));
    expect(screen.getByText('Wait = people ahead x service minutes / effective counters.')).toBeVisible();
  });
});

describe('teller service-aware queue', () => {
  function mixedState() {
    const state = emptyState([counter({ capabilities: ['pawning', 'bills-payment'] })]);
    const now = Date.now();
    const ticket = (id: string, service: 'pawning' | 'bills-payment', displayNumber: string, ageMs: number) => ({
      id, token: id.repeat(32).slice(0, 32), deviceId: null, branchId: 'b1', service, number: 1, displayNumber,
      status: 'waiting' as const, source: 'walk-in' as const, createdAt: now - ageMs, calledAt: null, completedAt: null, counterId: null,
    });
    state.tickets = [ticket('a', 'bills-payment', 'B-001', 120_000), ticket('b', 'pawning', 'P-001', 60_000)];
    return state;
  }

  it('calls the primary service first, then backup, and staff can remove a ticket', async () => {
    const user = userEvent.setup();
    renderApp('/employee?branch=b1', mixedState());
    const list = await screen.findByRole('list', { name: 'Waiting customers' });
    expect(within(list).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      expect.stringContaining('P-001'),
      expect.stringContaining('B-001'),
    ]);
    expect(within(list).getByText('Backup')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Remove B-001 from the line' }));
    expect(await screen.findByText('B-001 removed from the line.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Call next \(P-001\)/ }));
    await user.click(await screen.findByRole('button', { name: 'Back to line' }));
    expect(await screen.findByText('P-001 is back in the line.')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /Call next \(P-001\)/ })).toBeInTheDocument();
  });
});

describe('what-if simulator', () => {
  it('compares opening a closed counter with the current set-up', async () => {
    const user = userEvent.setup();
    const state = emptyState([counter({ id: 'c1', staffId: 's1' }), counter({ id: 'c2', label: 'Counter 2', isOpen: false })]);
    state.staff = [
      { id: 's1', branchId: 'b1', label: 'Teller One', qualifications: ['pawning'], onBreak: false },
      { id: 's2', branchId: 'b1', label: 'Teller Two', qualifications: ['pawning'], onBreak: false },
    ];
    renderApp('/manager/what-if?branch=b1', state);
    await user.click(await screen.findByRole('switch', { name: 'Counter 2 open in B' }));
    await user.selectOptions(screen.getByLabelText('Counter 2 teller in B'), 's2');
    expect(screen.getByText('Changed in B')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Run simulation' }));
    expect(await screen.findByText('Counter 2: open with Teller Two, serving Pawning.')).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Scenario A compared with scenario B' })).toBeInTheDocument();
    expect(screen.getByText('Queue clearance time')).toBeInTheDocument();
    expect(screen.getByText(/same simulated customers in each run/)).toBeInTheDocument();
  });

  it('shows why a plan is refused', async () => {
    const user = userEvent.setup();
    const state = emptyState([counter({ id: 'c1', staffId: 's1' }), counter({ id: 'c2', label: 'Counter 2', isOpen: false })]);
    state.staff = [{ id: 's1', branchId: 'b1', label: 'Teller One', qualifications: ['pawning'], onBreak: false }];
    renderApp('/manager/what-if?branch=b1', state);
    await user.click(await screen.findByRole('switch', { name: 'Counter 2 open in B' }));
    await user.click(screen.getByRole('button', { name: 'Run simulation' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Counter 2: an open counter needs a teller.');
  });
});
