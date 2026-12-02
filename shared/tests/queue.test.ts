import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  callNext,
  cancelTicket,
  completeCurrent,
  joinQueue,
  markNoShow,
  MAX_ACTIVE_TICKETS_PER_DEVICE,
  setCounterOpen,
  setCounterService,
  transferCurrent,
  waitingTickets,
} from '../src/domain/queue';
import type { DemoState, ServiceCode } from '../src/domain/types';
import { counter, emptyState, unwrap } from './fixtures';

const DEVICE = '0b8f6c2e-1d3a-4c5b-9e7f-112233445566';

const join = (state: DemoState, now: number, id = `t${now}`, service: ServiceCode = 'pawning', deviceId: string | null = null) =>
  unwrap(joinQueue(state, { branchId: 'b1', service, now, id, token: `tok-${id}`, source: deviceId ? 'app' : 'walk-in', deviceId }));

describe('joinQueue', () => {
  it('issues sequential numbers per service with a prefix (R2.2)', () => {
    const first = join(emptyState(), 1, 'a');
    const second = join(first.state, 2, 'b');
    const bills = join(second.state, 3, 'c', 'bills-payment');
    expect(first.value.displayNumber).toBe('P-001');
    expect(second.value.displayNumber).toBe('P-002');
    expect(bills.value.displayNumber).toBe('B-001');
  });

  it('rejects a service the branch does not offer (R2.7)', () => {
    const r = joinQueue(emptyState(), { branchId: 'b1', service: 'insurance', now: 1, id: 'x', token: 'x', source: 'app', deviceId: null });
    expect(r).toMatchObject({ ok: false, code: 'SERVICE_NOT_OFFERED' });
  });

  it('rejects an unknown branch', () => {
    const r = joinQueue(emptyState(), { branchId: 'nope', service: 'pawning', now: 1, id: 'x', token: 'x', source: 'app', deviceId: null });
    expect(r).toMatchObject({ ok: false, code: 'NOT_FOUND' });
  });

  it('allows one active ticket per customer, for any branch or service (R2.6)', () => {
    expect(MAX_ACTIVE_TICKETS_PER_DEVICE).toBe(1);
    const state = join(emptyState(), 1, 'd0', 'pawning', DEVICE).state;
    const again = (service: ServiceCode) => joinQueue(state, { branchId: 'b1', service, now: 9, id: 'x', token: 'x', source: 'app', deviceId: DEVICE });
    expect(again('pawning')).toMatchObject({ ok: false, code: 'TICKET_LIMIT_REACHED', error: expect.stringContaining('P-001 at Test Branch') });
    expect(again('bills-payment')).toMatchObject({ ok: false, code: 'TICKET_LIMIT_REACHED' });
    // Another customer is not affected; walk-ins have no device.
    expect(joinQueue(state, { branchId: 'b1', service: 'pawning', now: 9, id: 'o', token: 'o', source: 'app', deviceId: 'other' }).ok).toBe(true);
    expect(joinQueue(state, { branchId: 'b1', service: 'pawning', now: 9, id: 'w', token: 'w', source: 'walk-in', deviceId: null }).ok).toBe(true);
    // Cancelling frees the customer to take another ticket.
    const freed = unwrap(cancelTicket(state, 'tok-d0', 10)).state;
    expect(joinQueue(freed, { branchId: 'b1', service: 'pawning', now: 11, id: 'y', token: 'y', source: 'app', deviceId: DEVICE }).ok).toBe(true);
  });

  it('ignores tickets left over from earlier days', () => {
    const yesterday = new Date(2026, 11, 1, 15).getTime();
    const today = new Date(2026, 11, 2, 9).getTime();
    const state = join(emptyState(), yesterday, 'old', 'pawning', DEVICE).state;
    expect(joinQueue(state, { branchId: 'b1', service: 'pawning', now: today, id: 'n', token: 'n', source: 'app', deviceId: DEVICE }).ok).toBe(true);
  });

  it('does not limit walk-ins', () => {
    let state = emptyState();
    for (let i = 0; i < 10; i += 1) state = join(state, i, `w${i}`).state;
    expect(state.tickets).toHaveLength(10);
  });

  it('does not mutate the input state', () => {
    const state = emptyState();
    join(state, 1);
    expect(state.tickets).toHaveLength(0);
  });
});

describe('teller flow (R6)', () => {
  it('calls the earliest waiting ticket and completes it', () => {
    let state = join(emptyState(), 10, 'late').state;
    state = join(state, 5, 'early').state;
    const called = unwrap(callNext(state, 'c1', 20));
    expect(called.value).toMatchObject({ id: 'early', status: 'serving', calledAt: 20, counterId: 'c1' });
    const done = unwrap(completeCurrent(called.state, 'c1', 30));
    expect(done.value).toMatchObject({ status: 'served', completedAt: 30 });
    expect(done.state.counters[0]?.currentTicketId).toBeNull();
  });

  it.each([
    ['COUNTER_CLOSED', () => callNext(join(emptyState([counter({ isOpen: false })]), 1, 'a').state, 'c1', 2)],
    ['QUEUE_EMPTY', () => callNext(emptyState(), 'c1', 1)],
    ['COUNTER_BUSY', () => callNext(unwrap(callNext(join(join(emptyState(), 1, 'a').state, 2, 'b').state, 'c1', 3)).state, 'c1', 4)],
    ['NO_CURRENT_TICKET', () => completeCurrent(emptyState(), 'c1', 1)],
    ['NOT_FOUND', () => callNext(emptyState(), 'missing', 1)],
  ] as const)('returns %s', (code, run) => {
    expect(run()).toMatchObject({ ok: false, code });
  });

  it('marks no-shows (R6.6)', () => {
    const state = unwrap(callNext(join(emptyState(), 1, 'a').state, 'c1', 2)).state;
    expect(unwrap(markNoShow(state, 'c1', 3)).value.status).toBe('no-show');
  });

  it('transfers keeping check-in time for ordering (R6.7)', () => {
    let state = join(emptyState(), 1, 'a').state;
    state = join(state, 50, 'other', 'bills-payment').state;
    state = unwrap(callNext(state, 'c1', 60)).state;
    const moved = unwrap(transferCurrent(state, 'c1', 'bills-payment'));
    expect(moved.value).toMatchObject({ status: 'waiting', service: 'bills-payment', displayNumber: 'B-002', createdAt: 1 });
    expect(waitingTickets(moved.state, 'b1', 'bills-payment').map((t) => t.id)).toEqual(['a', 'other']);
  });

  it('rejects transfer to the same or an unoffered service', () => {
    const state = unwrap(callNext(join(emptyState(), 1, 'a').state, 'c1', 2)).state;
    expect(transferCurrent(state, 'c1', 'pawning')).toMatchObject({ code: 'VALIDATION_FAILED' });
    expect(transferCurrent(state, 'c1', 'insurance')).toMatchObject({ code: 'SERVICE_NOT_OFFERED' });
  });
});

describe('cancelTicket (R3.4, R3.5)', () => {
  it('cancels a waiting ticket', () => {
    expect(unwrap(cancelTicket(join(emptyState(), 1, 'a').state, 'tok-a', 5)).value.status).toBe('cancelled');
  });
  it('refuses a ticket being served', () => {
    const state = unwrap(callNext(join(emptyState(), 1, 'a').state, 'c1', 2)).state;
    expect(cancelTicket(state, 'tok-a', 3)).toMatchObject({ code: 'TICKET_NOT_CANCELLABLE' });
  });
});

describe('counter management (R5)', () => {
  it('cannot close or switch a busy counter', () => {
    const state = unwrap(callNext(join(emptyState(), 1, 'a').state, 'c1', 2)).state;
    expect(setCounterOpen(state, 'c1', false)).toMatchObject({ code: 'COUNTER_BUSY' });
    expect(setCounterService(state, 'c1', 'bills-payment')).toMatchObject({ code: 'COUNTER_BUSY' });
  });
  it('switches only to an offered service', () => {
    expect(unwrap(setCounterService(emptyState(), 'c1', 'bills-payment')).value.service).toBe('bills-payment');
    expect(setCounterService(emptyState(), 'c1', 'insurance')).toMatchObject({ code: 'SERVICE_NOT_OFFERED' });
  });
});

describe('queue invariants (property test)', () => {
  type Op =
    | { kind: 'join'; service: ServiceCode }
    | { kind: 'call' | 'complete' | 'noShow' | 'toggle'; counter: number }
    | { kind: 'transfer'; counter: number; service: ServiceCode };
  const service = fc.constantFrom<ServiceCode>('pawning', 'bills-payment');
  const op: fc.Arbitrary<Op> = fc.oneof(
    fc.record({ kind: fc.constant('join' as const), service }),
    fc.record({ kind: fc.constantFrom('call' as const, 'complete' as const, 'noShow' as const, 'toggle' as const), counter: fc.integer({ min: 0, max: 2 }) }),
    fc.record({ kind: fc.constant('transfer' as const), counter: fc.integer({ min: 0, max: 2 }), service }),
  );

  it('keeps FIFO order, unique numbers and one counter per ticket', () => {
    fc.assert(
      fc.property(fc.array(op, { maxLength: 60 }), (ops) => {
        let state = emptyState([
          counter({ id: 'c0' }),
          counter({ id: 'c1', service: 'bills-payment' }),
          counter({ id: 'c2', isOpen: false }),
        ]);
        const calledOrder: Record<string, number[]> = { pawning: [], 'bills-payment': [] };
        ops.forEach((o, i) => {
          const now = i + 1;
          const cid = 'counter' in o ? `c${o.counter}` : '';
          const isOpen = state.counters.find((c) => c.id === cid)?.isOpen ?? false;
          const r =
            o.kind === 'join' ? joinQueue(state, { branchId: 'b1', service: o.service, now, id: `t${i}`, token: `k${i}`, source: 'walk-in', deviceId: null })
            : o.kind === 'call' ? callNext(state, cid, now)
            : o.kind === 'complete' ? completeCurrent(state, cid, now)
            : o.kind === 'noShow' ? markNoShow(state, cid, now)
            : o.kind === 'toggle' ? setCounterOpen(state, cid, !isOpen)
            : transferCurrent(state, cid, (o as Extract<Op, { kind: 'transfer' }>).service);
          if (r.ok) {
            if (o.kind === 'call' && 'createdAt' in r.value) calledOrder[r.value.service]?.push(r.value.createdAt);
            state = r.state;
          }
        });
        // One counter per serving ticket, and counters point at serving tickets.
        const serving = state.tickets.filter((t) => t.status === 'serving');
        const pointed = state.counters.map((c) => c.currentTicketId).filter(Boolean);
        expect(new Set(pointed).size).toBe(pointed.length);
        expect(serving.map((t) => t.id).sort()).toEqual([...pointed].sort());
        // Display numbers are unique per service.
        for (const s of ['pawning', 'bills-payment'] as const) {
          const numbers = state.tickets.filter((t) => t.service === s).map((t) => t.displayNumber);
          expect(new Set(numbers).size).toBe(numbers.length);
        }
        // Without transfers, customers are called in check-in order.
        if (!ops.some((o) => o.kind === 'transfer')) {
          for (const order of Object.values(calledOrder)) expect(order).toEqual([...order].sort((a, b) => a - b));
        }
      }),
      { numRuns: 1000 },
    );
  });
});
