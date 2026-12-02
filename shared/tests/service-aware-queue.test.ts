import { describe, expect, it } from 'vitest';
import { serviceCapacity, servicePulse, ticketPosition } from '../src/domain/metrics';
import {
  callNext,
  counterQueue,
  joinQueue,
  setCounterCapabilities,
  setCounterService,
  STAFF_TICKET_TRANSITIONS,
  updateTicketStatus,
} from '../src/domain/queue';
import { updateBranchServiceMinutes, updateQueueSettings } from '../src/domain/settings';
import type { CallPolicy, DemoState, ServiceCode } from '../src/domain/types';
import { counter, emptyState, unwrap } from './fixtures';

const join = (state: DemoState, now: number, id: string, service: ServiceCode) =>
  unwrap(joinQueue(state, { branchId: 'b1', service, now, id, token: `tok-${id}`, source: 'walk-in', deviceId: null })).state;

const withPolicy = (state: DemoState, callPolicy: CallPolicy) => unwrap(updateQueueSettings(state, { callPolicy })).state;

/** A pawning counter that can also take bills payment, with a mixed line. */
function mixedLine(): DemoState {
  let state = emptyState([counter({ capabilities: ['pawning', 'bills-payment'] })]);
  state = join(state, 1, 'bill-old', 'bills-payment');
  state = join(state, 2, 'pawn-a', 'pawning');
  state = join(state, 3, 'pawn-b', 'pawning');
  return state;
}

describe('counterQueue (service-aware queue)', () => {
  it('primary-first: serves the primary service FIFO, then backup services', () => {
    const state = mixedLine();
    const ids = counterQueue(state, state.counters[0]!).map((t) => t.id);
    expect(ids).toEqual(['pawn-a', 'pawn-b', 'bill-old']);
  });

  it('longest-wait: serves every capable service by check-in time', () => {
    const state = withPolicy(mixedLine(), 'longest-wait');
    const ids = counterQueue(state, state.counters[0]!).map((t) => t.id);
    expect(ids).toEqual(['bill-old', 'pawn-a', 'pawn-b']);
  });

  it('never includes services the counter cannot handle', () => {
    let state = emptyState([counter()]);
    state = join(state, 1, 'bill', 'bills-payment');
    expect(counterQueue(state, state.counters[0]!)).toEqual([]);
  });

  it('ignores other branches and non-waiting tickets', () => {
    let state = mixedLine();
    state = { ...state, tickets: state.tickets.map((t) => (t.id === 'pawn-a' ? { ...t, branchId: 'other' } : t)) };
    state = unwrap(callNext(state, 'c1', 10)).state; // calls pawn-b
    expect(counterQueue(state, state.counters[0]!).map((t) => t.id)).toEqual(['bill-old']);
  });
});

describe('callNext with capabilities', () => {
  it('calls a backup-service customer when the primary line is empty', () => {
    let state = emptyState([counter({ capabilities: ['pawning', 'bills-payment'] })]);
    state = join(state, 1, 'bill', 'bills-payment');
    const r = unwrap(callNext(state, 'c1', 5));
    expect(r.value).toMatchObject({ id: 'bill', status: 'serving', counterId: 'c1', calledAt: 5 });
    expect(r.state.counters[0]!.currentTicketId).toBe('bill');
  });

  it('reports QUEUE_EMPTY when only services it cannot handle are waiting', () => {
    let state = emptyState([counter()]);
    state = join(state, 1, 'bill', 'bills-payment');
    expect(callNext(state, 'c1', 5)).toMatchObject({ ok: false, code: 'QUEUE_EMPTY' });
  });
});

describe('setCounterCapabilities', () => {
  it('sets capabilities and keeps the primary when still listed', () => {
    const r = unwrap(setCounterCapabilities(emptyState(), 'c1', ['bills-payment', 'pawning', 'pawning']));
    expect(r.value).toMatchObject({ service: 'pawning', capabilities: ['bills-payment', 'pawning'] });
  });

  it('moves the primary to the first listed service when it is dropped', () => {
    const r = unwrap(setCounterCapabilities(emptyState(), 'c1', ['bills-payment']));
    expect(r.value).toMatchObject({ service: 'bills-payment', capabilities: ['bills-payment'] });
  });

  it('rejects an empty list, unknown counter and services not offered', () => {
    expect(setCounterCapabilities(emptyState(), 'c1', [])).toMatchObject({ ok: false, code: 'VALIDATION_FAILED' });
    expect(setCounterCapabilities(emptyState(), 'nope', ['pawning'])).toMatchObject({ ok: false, code: 'NOT_FOUND' });
    expect(setCounterCapabilities(emptyState(), 'c1', ['insurance'])).toMatchObject({ ok: false, code: 'SERVICE_NOT_OFFERED' });
  });

  it('while serving, allows adding services but not removing the current one', () => {
    const busy = unwrap(callNext(join(emptyState(), 1, 'p', 'pawning'), 'c1', 2)).state;
    expect(setCounterCapabilities(busy, 'c1', ['pawning', 'bills-payment']).ok).toBe(true);
    expect(setCounterCapabilities(busy, 'c1', ['bills-payment'])).toMatchObject({ ok: false, code: 'COUNTER_BUSY' });
  });

  it('switching the primary service adds it to the capabilities', () => {
    const r = unwrap(setCounterService(emptyState(), 'c1', 'bills-payment'));
    expect(r.value.capabilities).toEqual(['bills-payment', 'pawning']);
  });
});

describe('updateTicketStatus (staff transitions)', () => {
  const serving = () => unwrap(callNext(join(emptyState(), 1, 'p', 'pawning'), 'c1', 2)).state;

  it('marks a serving ticket served and frees the counter', () => {
    const r = unwrap(updateTicketStatus(serving(), 'p', 'served', 9));
    expect(r.value).toMatchObject({ status: 'served', completedAt: 9 });
    expect(r.state.counters[0]!.currentTicketId).toBeNull();
  });

  it('marks a serving ticket as no-show', () => {
    expect(unwrap(updateTicketStatus(serving(), 'p', 'no-show', 9)).value.status).toBe('no-show');
  });

  it('returns a serving ticket to the line, keeping its check-in time', () => {
    const r = unwrap(updateTicketStatus(serving(), 'p', 'waiting', 9));
    expect(r.value).toMatchObject({ status: 'waiting', createdAt: 1, calledAt: null, counterId: null });
    expect(r.state.counters[0]!.currentTicketId).toBeNull();
    expect(counterQueue(r.state, r.state.counters[0]!).map((t) => t.id)).toEqual(['p']);
  });

  it('lets staff cancel a waiting ticket', () => {
    const r = unwrap(updateTicketStatus(join(emptyState(), 1, 'p', 'pawning'), 'p', 'cancelled', 4));
    expect(r.value).toMatchObject({ status: 'cancelled', completedAt: 4 });
  });

  it('rejects transitions outside the table', () => {
    const waiting = join(emptyState(), 1, 'p', 'pawning');
    expect(updateTicketStatus(waiting, 'p', 'served', 2)).toMatchObject({ ok: false, code: 'CONFLICT' });
    const done = unwrap(updateTicketStatus(serving(), 'p', 'served', 3)).state;
    for (const to of ['waiting', 'cancelled', 'no-show', 'served'] as const) {
      expect(updateTicketStatus(done, 'p', to, 4)).toMatchObject({ ok: false, code: 'CONFLICT' });
    }
    expect(updateTicketStatus(waiting, 'missing', 'cancelled', 2)).toMatchObject({ ok: false, code: 'NOT_FOUND' });
  });

  it('final statuses have no outgoing transitions', () => {
    expect(STAFF_TICKET_TRANSITIONS.served).toEqual([]);
    expect(STAFF_TICKET_TRANSITIONS['no-show']).toEqual([]);
    expect(STAFF_TICKET_TRANSITIONS.cancelled).toEqual([]);
  });
});

describe('serviceCapacity and wait estimates', () => {
  const counters = [
    counter({ id: 'c1', service: 'pawning' }),
    counter({ id: 'c2', service: 'bills-payment', capabilities: ['bills-payment', 'pawning'] }),
    counter({ id: 'c3', service: 'pawning', isOpen: false }),
  ];

  it('counts open primary counters fully and backups by the configured share', () => {
    expect(serviceCapacity(emptyState(counters), 'b1', 'pawning')).toEqual({
      primaryCounters: 1,
      backupCounters: 1,
      effectiveCounters: 1.5,
    });
  });

  it('follows a changed backup share', () => {
    const state = unwrap(updateQueueSettings(emptyState(counters), { backupCapacityShare: 0 })).state;
    expect(serviceCapacity(state, 'b1', 'pawning').effectiveCounters).toBe(1);
  });

  it('a backup-only service still gets an estimate', () => {
    let state = emptyState([counter({ capabilities: ['pawning', 'bills-payment'] })]);
    state = join(state, 1, 'b1t', 'bills-payment');
    state = join(state, 2, 'b2t', 'bills-payment');
    const second = state.tickets.find((t) => t.id === 'b2t')!;
    // 1 person ahead × 3 configured minutes ÷ 0.5 effective counters = 6 minutes.
    expect(ticketPosition(state, second, 3)).toEqual({ position: 2, estimatedWaitMinutes: 6 });
  });

  it('uses the branch service-time override in the estimate', () => {
    let state = emptyState([counter()]);
    state = unwrap(updateBranchServiceMinutes(state, 'b1', { pawning: 20 })).state;
    state = join(state, 1, 'a', 'pawning');
    state = join(state, 2, 'b', 'pawning');
    expect(servicePulse(state, 'b1', 'pawning', 3)).toMatchObject({ avgServiceMinutes: 20, estimatedWaitMinutes: 40 });
  });
});
