import { formatTicketNumber } from './services';
import type { Counter, DemoState, Result, ServiceCode, Ticket, TicketSource } from './types';

/**
 * Pure queue operations. Each takes the current state and returns a new state
 * (never mutates) or an error message for the UI to show.
 */

const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });

function ok<T>(state: DemoState, value: T): Result<T> {
  return { ok: true, state, value };
}

function findCounter(state: DemoState, counterId: string): Counter | undefined {
  return state.counters.find((c) => c.id === counterId);
}

function replaceCounter(state: DemoState, next: Counter): Counter[] {
  return state.counters.map((c) => (c.id === next.id ? next : c));
}

function replaceTicket(state: DemoState, next: Ticket): Ticket[] {
  return state.tickets.map((t) => (t.id === next.id ? next : t));
}

export function queueKey(branchId: string, service: ServiceCode): string {
  return `${branchId}:${service}`;
}

/** Waiting tickets for one service at one branch, first in line first. */
export function waitingTickets(state: DemoState, branchId: string, service: ServiceCode): Ticket[] {
  return state.tickets
    .filter((t) => t.branchId === branchId && t.service === service && t.status === 'waiting')
    .sort((a, b) => a.createdAt - b.createdAt || a.number - b.number);
}

export interface JoinQueueInput {
  branchId: string;
  service: ServiceCode;
  now: number;
  id: string;
  token: string;
  source: TicketSource;
}

export function joinQueue(state: DemoState, input: JoinQueueInput): Result<Ticket> {
  const branch = state.branches.find((b) => b.id === input.branchId);
  if (!branch) return fail('Branch not found.');
  if (!branch.services.includes(input.service)) {
    return fail('This branch does not offer that service.');
  }
  const key = queueKey(input.branchId, input.service);
  const number = (state.lastNumbers[key] ?? 0) + 1;
  const ticket: Ticket = {
    id: input.id,
    token: input.token,
    branchId: input.branchId,
    service: input.service,
    number,
    displayNumber: formatTicketNumber(input.service, number),
    status: 'waiting',
    source: input.source,
    createdAt: input.now,
    calledAt: null,
    completedAt: null,
    counterId: null,
  };
  return ok(
    {
      ...state,
      tickets: [...state.tickets, ticket],
      lastNumbers: { ...state.lastNumbers, [key]: number },
      myTicketTokens:
        input.source === 'app' ? [...state.myTicketTokens, ticket.token] : state.myTicketTokens,
    },
    ticket,
  );
}

export function callNext(state: DemoState, counterId: string, now: number): Result<Ticket> {
  const counter = findCounter(state, counterId);
  if (!counter) return fail('Counter not found.');
  if (!counter.isOpen) return fail('Open the counter before calling a customer.');
  if (counter.currentTicketId) return fail('Finish the current customer first.');
  const next = waitingTickets(state, counter.branchId, counter.service)[0];
  if (!next) return fail('No one is waiting for this service.');
  const called: Ticket = { ...next, status: 'serving', calledAt: now, counterId };
  return ok(
    {
      ...state,
      tickets: replaceTicket(state, called),
      counters: replaceCounter(state, { ...counter, currentTicketId: called.id }),
    },
    called,
  );
}

function finishCurrent(
  state: DemoState,
  counterId: string,
  now: number,
  status: 'served' | 'no-show',
): Result<Ticket> {
  const counter = findCounter(state, counterId);
  if (!counter) return fail('Counter not found.');
  const current = state.tickets.find((t) => t.id === counter.currentTicketId);
  if (!current) return fail('No customer is being served at this counter.');
  const done: Ticket = { ...current, status, completedAt: now };
  return ok(
    {
      ...state,
      tickets: replaceTicket(state, done),
      counters: replaceCounter(state, { ...counter, currentTicketId: null }),
    },
    done,
  );
}

export function completeCurrent(state: DemoState, counterId: string, now: number): Result<Ticket> {
  return finishCurrent(state, counterId, now, 'served');
}

export function markNoShow(state: DemoState, counterId: string, now: number): Result<Ticket> {
  return finishCurrent(state, counterId, now, 'no-show');
}

/**
 * Sends the customer at a counter to another service queue at the same
 * branch. They keep their original check-in time, so they are not pushed to
 * the back of the new line.
 */
export function transferCurrent(
  state: DemoState,
  counterId: string,
  toService: ServiceCode,
): Result<Ticket> {
  const counter = findCounter(state, counterId);
  if (!counter) return fail('Counter not found.');
  const current = state.tickets.find((t) => t.id === counter.currentTicketId);
  if (!current) return fail('No customer is being served at this counter.');
  if (toService === current.service) return fail('Choose a different service.');
  const branch = state.branches.find((b) => b.id === counter.branchId);
  if (!branch?.services.includes(toService)) return fail('This branch does not offer that service.');
  const key = queueKey(counter.branchId, toService);
  const number = (state.lastNumbers[key] ?? 0) + 1;
  const moved: Ticket = {
    ...current,
    service: toService,
    number,
    displayNumber: formatTicketNumber(toService, number),
    status: 'waiting',
    calledAt: null,
    counterId: null,
  };
  return ok(
    {
      ...state,
      tickets: replaceTicket(state, moved),
      counters: replaceCounter(state, { ...counter, currentTicketId: null }),
      lastNumbers: { ...state.lastNumbers, [key]: number },
    },
    moved,
  );
}

export function cancelTicket(state: DemoState, token: string, now: number): Result<Ticket> {
  const ticket = state.tickets.find((t) => t.token === token);
  if (!ticket) return fail('Ticket not found.');
  if (ticket.status !== 'waiting') return fail('Only waiting tickets can be cancelled.');
  const cancelled: Ticket = { ...ticket, status: 'cancelled', completedAt: now };
  return ok({ ...state, tickets: replaceTicket(state, cancelled) }, cancelled);
}

export function setCounterOpen(state: DemoState, counterId: string, isOpen: boolean): Result<Counter> {
  const counter = findCounter(state, counterId);
  if (!counter) return fail('Counter not found.');
  if (!isOpen && counter.currentTicketId) {
    return fail('Finish the current customer before closing the counter.');
  }
  const next = { ...counter, isOpen };
  return ok({ ...state, counters: replaceCounter(state, next) }, next);
}

export function setCounterService(
  state: DemoState,
  counterId: string,
  service: ServiceCode,
): Result<Counter> {
  const counter = findCounter(state, counterId);
  if (!counter) return fail('Counter not found.');
  if (counter.currentTicketId) return fail('Finish the current customer before switching service.');
  const branch = state.branches.find((b) => b.id === counter.branchId);
  if (!branch?.services.includes(service)) return fail('This branch does not offer that service.');
  const next = { ...counter, service };
  return ok({ ...state, counters: replaceCounter(state, next) }, next);
}
