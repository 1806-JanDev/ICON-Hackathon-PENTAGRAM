import { describe, expect, it } from 'vitest';
import {
  callNext,
  cancelTicket,
  completeCurrent,
  joinQueue,
  markNoShow,
  setCounterOpen,
  setCounterService,
  transferCurrent,
  waitingTickets,
} from '@/domain/queue';
import type { DemoState, Result } from '@/domain/types';
import { counter, emptyState } from '../fixtures';

function unwrap<T>(result: Result<T>): { state: DemoState; value: T } {
  if (!result.ok) throw new Error(result.error);
  return result;
}

const join = (state: DemoState, now: number, id = `t${now}`, service: 'pawning' | 'bills-payment' = 'pawning') =>
  unwrap(joinQueue(state, { branchId: 'b1', service, now, id, token: `tok-${id}`, source: 'app' }));

describe('joinQueue', () => {
  it('issues sequential numbers per service with a prefix', () => {
    const first = join(emptyState(), 1, 'a');
    const second = join(first.state, 2, 'b');
    const bills = join(second.state, 3, 'c', 'bills-payment');
    expect(first.value.displayNumber).toBe('P-001');
    expect(second.value.displayNumber).toBe('P-002');
    expect(bills.value.displayNumber).toBe('B-001');
    expect(bills.state.myTicketTokens).toEqual(['tok-a', 'tok-b', 'tok-c']);
  });

  it('rejects a service the branch does not offer', () => {
    const result = joinQueue(emptyState(), { branchId: 'b1', service: 'insurance', now: 1, id: 'x', token: 'x', source: 'app' });
    expect(result.ok).toBe(false);
  });

  it('rejects an unknown branch', () => {
    const result = joinQueue(emptyState(), { branchId: 'nope', service: 'pawning', now: 1, id: 'x', token: 'x', source: 'app' });
    expect(result).toEqual({ ok: false, error: 'Branch not found.' });
  });

  it('does not mutate the input state', () => {
    const state = emptyState();
    join(state, 1);
    expect(state.tickets).toHaveLength(0);
  });
});

describe('teller flow', () => {
  it('calls the earliest waiting ticket and completes it', () => {
    let state = join(emptyState(), 10, 'late').state;
    state = join(state, 5, 'early').state;
    const called = unwrap(callNext(state, 'c1', 20));
    expect(called.value.id).toBe('early');
    expect(called.value.status).toBe('serving');
    expect(called.state.counters[0]?.currentTicketId).toBe('early');

    const done = unwrap(completeCurrent(called.state, 'c1', 30));
    expect(done.value.status).toBe('served');
    expect(done.value.completedAt).toBe(30);
    expect(done.state.counters[0]?.currentTicketId).toBeNull();
  });

  it('refuses to call next while a customer is being served', () => {
    let state = join(emptyState(), 1, 'a').state;
    state = join(state, 2, 'b').state;
    state = unwrap(callNext(state, 'c1', 3)).state;
    expect(callNext(state, 'c1', 4)).toEqual({ ok: false, error: 'Finish the current customer first.' });
  });

  it('refuses to call next on a closed counter or an empty line', () => {
    expect(callNext(emptyState([counter({ isOpen: false })]), 'c1', 1).ok).toBe(false);
    expect(callNext(emptyState(), 'c1', 1)).toEqual({ ok: false, error: 'No one is waiting for this service.' });
  });

  it('marks no-shows', () => {
    const state = unwrap(callNext(join(emptyState(), 1, 'a').state, 'c1', 2)).state;
    expect(unwrap(markNoShow(state, 'c1', 3)).value.status).toBe('no-show');
  });

  it('transfers a customer to another service keeping their check-in time', () => {
    let state = join(emptyState(), 1, 'a').state;
    state = join(state, 50, 'other', 'bills-payment').state;
    state = unwrap(callNext(state, 'c1', 60)).state;
    const moved = unwrap(transferCurrent(state, 'c1', 'bills-payment'));
    expect(moved.value).toMatchObject({ status: 'waiting', service: 'bills-payment', displayNumber: 'B-002', createdAt: 1 });
    expect(waitingTickets(moved.state, 'b1', 'bills-payment').map((t) => t.id)).toEqual(['a', 'other']);
    expect(moved.state.counters[0]?.currentTicketId).toBeNull();
  });

  it('rejects transfer to the same service', () => {
    const state = unwrap(callNext(join(emptyState(), 1, 'a').state, 'c1', 2)).state;
    expect(transferCurrent(state, 'c1', 'pawning').ok).toBe(false);
  });
});

describe('cancelTicket', () => {
  it('cancels a waiting ticket by token', () => {
    const state = join(emptyState(), 1, 'a').state;
    expect(unwrap(cancelTicket(state, 'tok-a', 5)).value.status).toBe('cancelled');
  });

  it('does not cancel a ticket already being served', () => {
    const state = unwrap(callNext(join(emptyState(), 1, 'a').state, 'c1', 2)).state;
    expect(cancelTicket(state, 'tok-a', 3).ok).toBe(false);
  });
});

describe('counter management', () => {
  it('cannot close or switch a counter that is serving', () => {
    const state = unwrap(callNext(join(emptyState(), 1, 'a').state, 'c1', 2)).state;
    expect(setCounterOpen(state, 'c1', false).ok).toBe(false);
    expect(setCounterService(state, 'c1', 'bills-payment').ok).toBe(false);
  });

  it('switches service only to one the branch offers', () => {
    expect(unwrap(setCounterService(emptyState(), 'c1', 'bills-payment')).value.service).toBe('bills-payment');
    expect(setCounterService(emptyState(), 'c1', 'insurance').ok).toBe(false);
  });
});
