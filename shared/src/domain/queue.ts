import { fail } from './errors';
import { formatTicketNumber } from './services';
import { startOfLocalDay } from './time';
import type { Counter, DemoState, Result, ServiceCode, Ticket, TicketSource, TicketStatus } from './types';
import { checkTrained } from './workforce';

/**
 * Pure queue operations (design.md section 7). Each takes the current state
 * and returns a new state (never mutates), or a failure with an error code.
 */

/** Requirement 2.6: at most this many waiting/serving tickets per device. */
/**
 * One active ticket per customer (device) at a time, across all branches and
 * services. Finishing or cancelling the ticket frees the customer to take
 * another. Tickets from earlier days never count.
 */
export const MAX_ACTIVE_TICKETS_PER_DEVICE = 1;

function ok<T>(state: DemoState, value: T): Result<T> {
  return { ok: true, state, value };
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

export function isActive(ticket: Ticket): boolean {
  return ticket.status === 'waiting' || ticket.status === 'serving';
}

/** FIFO order: check-in time, then ticket id as a stable tie-breaker. */
export function compareQueueOrder(a: Ticket, b: Ticket): number {
  return a.createdAt - b.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/** Waiting tickets for one service at one branch, first in line first. */
export function waitingTickets(state: DemoState, branchId: string, service: ServiceCode): Ticket[] {
  return state.tickets
    .filter((t) => t.branchId === branchId && t.service === service && t.status === 'waiting')
    .sort(compareQueueOrder);
}

export function ticketsForDevice(state: DemoState, deviceId: string): Ticket[] {
  return state.tickets.filter((t) => t.deviceId === deviceId);
}

/** The device's tickets still waiting or being served today. */
export function activeTicketsForDevice(state: DemoState, deviceId: string, now: number): Ticket[] {
  const today = startOfLocalDay(now);
  return ticketsForDevice(state, deviceId).filter((t) => isActive(t) && t.createdAt >= today);
}

function nextNumber(state: DemoState, branchId: string, service: ServiceCode) {
  const key = queueKey(branchId, service);
  const number = (state.lastNumbers[key] ?? 0) + 1;
  return { number, lastNumbers: { ...state.lastNumbers, [key]: number } };
}

export interface JoinQueueInput {
  branchId: string;
  service: ServiceCode;
  now: number;
  id: string;
  token: string;
  source: TicketSource;
  /** Required for app check-ins (device limit); null for walk-ins. */
  deviceId: string | null;
}

export function joinQueue(state: DemoState, input: JoinQueueInput): Result<Ticket> {
  const branch = state.branches.find((b) => b.id === input.branchId);
  if (!branch) return fail('NOT_FOUND', 'Branch not found.');
  if (!branch.services.includes(input.service)) {
    return fail('SERVICE_NOT_OFFERED', 'This branch does not offer that service.');
  }
  if (input.deviceId !== null) {
    const active = activeTicketsForDevice(state, input.deviceId, input.now);
    if (active.length >= MAX_ACTIVE_TICKETS_PER_DEVICE) {
      const current = active[0];
      const branchName = state.branches.find((b) => b.id === current?.branchId)?.name ?? 'a branch';
      return fail(
        'TICKET_LIMIT_REACHED',
        `You already have ticket ${current?.displayNumber ?? ''} at ${branchName}. Only one ticket per customer: cancel it or wait until you are served to get another.`,
      );
    }
  }
  const { number, lastNumbers } = nextNumber(state, input.branchId, input.service);
  const ticket: Ticket = {
    id: input.id,
    token: input.token,
    deviceId: input.deviceId,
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
  return ok({ ...state, tickets: [...state.tickets, ticket], lastNumbers }, ticket);
}

/**
 * Waiting tickets a counter can serve, in the order it will call them
 * (design.md section 7, service-aware queue):
 * - `primary-first`: its primary service in FIFO order, then the other
 *   services it can handle, oldest check-in first;
 * - `longest-wait`: every service it can handle, oldest check-in first.
 */
export function counterQueue(state: DemoState, counter: Counter): Ticket[] {
  const capable = new Set(counter.capabilities);
  const waiting = state.tickets
    .filter((t) => t.branchId === counter.branchId && t.status === 'waiting' && capable.has(t.service))
    .sort(compareQueueOrder);
  if (state.settings.callPolicy === 'longest-wait') return waiting;
  return [...waiting.filter((t) => t.service === counter.service), ...waiting.filter((t) => t.service !== counter.service)];
}

export function callNext(state: DemoState, counterId: string, now: number): Result<Ticket> {
  const counter = state.counters.find((c) => c.id === counterId);
  if (!counter) return fail('NOT_FOUND', 'Counter not found.');
  if (!counter.isOpen) return fail('COUNTER_CLOSED', 'Open the counter before calling a customer.');
  if (counter.currentTicketId) return fail('COUNTER_BUSY', 'Finish the current customer first.');
  const next = counterQueue(state, counter)[0];
  if (!next) return fail('QUEUE_EMPTY', 'No one is waiting for the services this counter handles.');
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

function currentOf(state: DemoState, counterId: string): { counter: Counter; ticket: Ticket } | Result<never> {
  const counter = state.counters.find((c) => c.id === counterId);
  if (!counter) return fail('NOT_FOUND', 'Counter not found.');
  const ticket = state.tickets.find((t) => t.id === counter.currentTicketId);
  if (!ticket) return fail('NO_CURRENT_TICKET', 'No customer is being served at this counter.');
  return { counter, ticket };
}

function finishCurrent(
  state: DemoState,
  counterId: string,
  now: number,
  status: 'served' | 'no-show',
): Result<Ticket> {
  const found = currentOf(state, counterId);
  if ('ok' in found) return found;
  const done: Ticket = { ...found.ticket, status, completedAt: now };
  return ok(
    {
      ...state,
      tickets: replaceTicket(state, done),
      counters: replaceCounter(state, { ...found.counter, currentTicketId: null }),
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
 * Sends the customer at a counter to another service at the same branch.
 * They keep their original check-in time, so they keep their place by
 * arrival order in the new line (R6.7).
 */
export function transferCurrent(state: DemoState, counterId: string, toService: ServiceCode): Result<Ticket> {
  const found = currentOf(state, counterId);
  if ('ok' in found) return found;
  const { counter, ticket } = found;
  if (toService === ticket.service) return fail('VALIDATION_FAILED', 'Choose a different service.');
  const branch = state.branches.find((b) => b.id === counter.branchId);
  if (!branch?.services.includes(toService)) {
    return fail('SERVICE_NOT_OFFERED', 'This branch does not offer that service.');
  }
  const { number, lastNumbers } = nextNumber(state, counter.branchId, toService);
  const moved: Ticket = {
    ...ticket,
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
      lastNumbers,
    },
    moved,
  );
}

export function cancelTicket(state: DemoState, token: string, now: number): Result<Ticket> {
  const ticket = state.tickets.find((t) => t.token === token);
  if (!ticket) return fail('NOT_FOUND', 'Ticket not found.');
  if (ticket.status !== 'waiting') return fail('TICKET_NOT_CANCELLABLE', 'Only waiting tickets can be cancelled.');
  const cancelled: Ticket = { ...ticket, status: 'cancelled', completedAt: now };
  return ok({ ...state, tickets: replaceTicket(state, cancelled) }, cancelled);
}

export function setCounterOpen(state: DemoState, counterId: string, isOpen: boolean): Result<Counter> {
  const counter = state.counters.find((c) => c.id === counterId);
  if (!counter) return fail('NOT_FOUND', 'Counter not found.');
  if (!isOpen && counter.currentTicketId) {
    return fail('COUNTER_BUSY', 'Finish the current customer before closing the counter.');
  }
  const next = { ...counter, isOpen };
  return ok({ ...state, counters: replaceCounter(state, next) }, next);
}

/** Changes a counter's primary service; the counter becomes capable of it if it was not already. */
export function setCounterService(state: DemoState, counterId: string, service: ServiceCode): Result<Counter> {
  const counter = state.counters.find((c) => c.id === counterId);
  if (!counter) return fail('NOT_FOUND', 'Counter not found.');
  if (counter.currentTicketId) return fail('COUNTER_BUSY', 'Finish the current customer before switching service.');
  const branch = state.branches.find((b) => b.id === counter.branchId);
  if (!branch?.services.includes(service)) {
    return fail('SERVICE_NOT_OFFERED', 'This branch does not offer that service.');
  }
  const capabilities = counter.capabilities.includes(service) ? counter.capabilities : [service, ...counter.capabilities];
  const untrained = checkTrained(state, counter, [service]);
  if (untrained) return untrained;
  const next = { ...counter, service, capabilities };
  return ok({ ...state, counters: replaceCounter(state, next) }, next);
}

/**
 * Sets every service a counter can handle. The list must be non-empty, offered
 * by the branch and (when known) within the seated teller's training; if it
 * drops the primary service, the first listed service becomes primary.
 */
export function setCounterCapabilities(state: DemoState, counterId: string, services: ServiceCode[]): Result<Counter> {
  const counter = state.counters.find((c) => c.id === counterId);
  if (!counter) return fail('NOT_FOUND', 'Counter not found.');
  const unique = [...new Set(services)];
  // While serving, services may be added but the current customer's service and the primary must stay.
  const current = state.tickets.find((t) => t.id === counter.currentTicketId);
  if (current && (!unique.includes(current.service) || !unique.includes(counter.service))) {
    return fail('COUNTER_BUSY', 'Finish the current customer before removing services.');
  }
  if (unique.length === 0) return fail('VALIDATION_FAILED', 'A counter must handle at least one service.');
  const branch = state.branches.find((b) => b.id === counter.branchId);
  if (!unique.every((s) => branch?.services.includes(s))) {
    return fail('SERVICE_NOT_OFFERED', 'This branch does not offer that service.');
  }
  const untrained = checkTrained(state, counter, unique);
  if (untrained) return untrained;
  const service = unique.includes(counter.service) ? counter.service : (unique[0] as ServiceCode);
  const next = { ...counter, service, capabilities: unique };
  return ok({ ...state, counters: replaceCounter(state, next) }, next);
}

/**
 * Ticket status changes staff may make directly (design.md 6.3). Calling a
 * customer goes through callNext so a counter is always assigned.
 */
export const STAFF_TICKET_TRANSITIONS: Readonly<Record<TicketStatus, readonly TicketStatus[]>> = {
  waiting: ['cancelled'],
  serving: ['served', 'no-show', 'waiting'],
  served: [],
  'no-show': [],
  cancelled: [],
};

export function updateTicketStatus(state: DemoState, ticketId: string, to: TicketStatus, now: number): Result<Ticket> {
  const ticket = state.tickets.find((t) => t.id === ticketId);
  if (!ticket) return fail('NOT_FOUND', 'Ticket not found.');
  if (!STAFF_TICKET_TRANSITIONS[ticket.status].includes(to)) {
    return fail('CONFLICT', `A ${ticket.status} ticket cannot be changed to ${to}.`);
  }
  if (ticket.status === 'waiting') {
    const cancelled: Ticket = { ...ticket, status: 'cancelled', completedAt: now };
    return ok({ ...state, tickets: replaceTicket(state, cancelled) }, cancelled);
  }
  const counterId = ticket.counterId ?? '';
  if (to === 'served') return completeCurrent(state, counterId, now);
  if (to === 'no-show') return markNoShow(state, counterId, now);
  // Back to the line (e.g. customer stepped away): keeps the original check-in time.
  const counter = state.counters.find((c) => c.id === counterId);
  const requeued: Ticket = { ...ticket, status: 'waiting', calledAt: null, counterId: null };
  return ok(
    {
      ...state,
      tickets: replaceTicket(state, requeued),
      counters: counter ? replaceCounter(state, { ...counter, currentTicketId: null }) : state.counters,
    },
    requeued,
  );
}
