import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { createDemoState } from '@/data/seed';
import { emptyState } from '../fixtures';
import { renderApp } from './renderApp';

describe('navigation', () => {
  it('reaches every main section from the header', async () => {
    const user = userEvent.setup();
    renderApp('/', createDemoState(Date.now(), 1));
    const nav = screen.getByRole('navigation', { name: 'Main' });

    await user.click(within(nav).getByRole('link', { name: 'Customer' }));
    expect(screen.getByRole('heading', { name: 'Find a branch' })).toBeInTheDocument();

    await user.click(within(nav).getByRole('link', { name: 'Employee' }));
    expect(screen.getByRole('heading', { name: 'Teller console' })).toBeInTheDocument();

    await user.click(within(nav).getByRole('link', { name: 'Manager' }));
    expect(screen.getByText('Live queues, counters and today\'s performance.')).toBeInTheDocument();

    await user.click(screen.getByRole('link', { name: 'All branches' }));
    expect(screen.getByRole('heading', { name: 'All branches' })).toBeInTheDocument();
  });

  it('shows a not-found page for unknown routes', () => {
    renderApp('/nowhere', emptyState());
    expect(screen.getByText('Page not found')).toBeInTheDocument();
  });

  it('opens the mobile menu', async () => {
    const user = userEvent.setup();
    renderApp('/', emptyState());
    await user.click(screen.getByRole('button', { name: 'Open menu' }));
    const menu = screen.getByRole('navigation', { name: 'Mobile' });
    expect(within(menu).getByRole('link', { name: 'Teller console' })).toBeInTheDocument();
  });
});

describe('customer and teller flow', () => {
  it('customer gets a ticket, teller calls it, ticket shows it is their turn', async () => {
    const user = userEvent.setup();
    const { router } = renderApp('/customer/branches/b1', emptyState());

    await user.click(screen.getByRole('button', { name: 'Get a ticket for Pawning' }));
    expect(await screen.findByLabelText('Ticket P-001')).toBeInTheDocument();
    expect(screen.getByText('Waiting')).toBeInTheDocument();
    const ticketPath = router.state.location.pathname;

    await router.navigate('/employee?branch=b1');
    await user.click(await screen.findByRole('button', { name: /Call next/ }));
    expect(screen.getByTestId('now-serving')).toHaveTextContent('P-001');

    await router.navigate(ticketPath);
    expect(await screen.findByText(/It's your turn. Please go to Counter 1./)).toBeInTheDocument();

    await router.navigate('/employee?branch=b1');
    await user.click(await screen.findByRole('button', { name: 'Complete' }));
    expect(screen.getByText('No one is waiting for Pawning.')).toBeInTheDocument();

    await router.navigate('/customer/tickets');
    expect(await screen.findByText('Served')).toBeInTheDocument();
  });

  it('customer can cancel a waiting ticket', async () => {
    const user = userEvent.setup();
    renderApp('/customer/branches/b1', emptyState());
    await user.click(screen.getByRole('button', { name: 'Get a ticket for Bills payment' }));
    await user.click(await screen.findByRole('button', { name: 'Cancel ticket' }));
    expect(screen.getAllByText('Cancelled').length).toBeGreaterThan(0);
  });

  it('filters branches by search', async () => {
    const user = userEvent.setup();
    renderApp('/customer', createDemoState(Date.now(), 1));
    await user.type(screen.getByLabelText('Search'), 'Davao');
    expect(screen.getByText('1 branch')).toBeInTheDocument();
    expect(screen.getByText('Demo Branch Davao Poblacion')).toBeInTheDocument();
  });
});

describe('manager dashboard', () => {
  it('opens a closed counter and reassigns its service', async () => {
    const user = userEvent.setup();
    const state = emptyState();
    state.counters = [{ ...state.counters[0]!, isOpen: false }];
    renderApp('/manager?branch=b1', state);

    await user.click(screen.getByRole('switch', { name: 'Counter 1 open' }));
    expect(screen.getByRole('switch', { name: 'Counter 1 open' })).toHaveAttribute('aria-checked', 'true');

    await user.selectOptions(screen.getByLabelText('Counter 1 service'), 'bills-payment');
    expect(await screen.findByText('Counter 1 now serves Bills payment.')).toBeInTheDocument();
  });
});
