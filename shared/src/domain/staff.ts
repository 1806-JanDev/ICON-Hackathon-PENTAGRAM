import { authorize, type StaffPermission } from './auth';
import { fail } from './errors';
import type { DemoState, Result, StaffActor } from './types';

/**
 * Runs a staff operation only if the actor may do it at the branch that owns
 * the counter or ticket (SR-6). Every staff change goes through here.
 */
export function asStaff<T>(
  state: DemoState,
  actor: StaffActor,
  permission: StaffPermission,
  branchId: string,
  operation: (state: DemoState) => Result<T>,
): Result<T> {
  const branch = state.branches.find((b) => b.id === branchId);
  if (!branch) return fail('NOT_FOUND', 'Branch not found.');
  const denied = authorize(actor, permission, branch);
  return denied ?? operation(state);
}

/** Branch that owns a counter, for authorization. */
export function branchOfCounter(state: DemoState, counterId: string): string {
  return state.counters.find((c) => c.id === counterId)?.branchId ?? '';
}

/** Branch that owns a ticket, for authorization. */
export function branchOfTicket(state: DemoState, ticketId: string): string {
  return state.tickets.find((t) => t.id === ticketId)?.branchId ?? '';
}
