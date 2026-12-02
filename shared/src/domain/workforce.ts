import { fail } from './errors';
import type { Counter, DemoState, DomainFailure, Result, ServiceCode, StaffMember } from './types';

/**
 * Staff training and seating (decision D12). Training is recorded per person;
 * `qualifications: null` means unknown. Unknown is never treated as trained:
 * the recommendation engine only proposes staff whose training is known and
 * includes the service.
 */

export type StaffStatus = 'on-counter' | 'available' | 'on-break';

export type Qualification = 'qualified' | 'not-qualified' | 'unknown';

export function qualificationFor(staff: StaffMember, service: ServiceCode): Qualification {
  if (staff.qualifications === null) return 'unknown';
  return staff.qualifications.includes(service) ? 'qualified' : 'not-qualified';
}

/** True only when training is known and includes the service. */
export function isQualified(staff: StaffMember, service: ServiceCode): boolean {
  return qualificationFor(staff, service) === 'qualified';
}

export function counterOfStaff(state: DemoState, staffId: string): Counter | undefined {
  return state.counters.find((c) => c.isOpen && c.staffId === staffId);
}

export function staffStatus(state: DemoState, staff: StaffMember): StaffStatus {
  if (counterOfStaff(state, staff.id)) return 'on-counter';
  return staff.onBreak ? 'on-break' : 'available';
}

export function staffAt(state: DemoState, counter: Counter): StaffMember | undefined {
  return counter.staffId ? state.staff.find((s) => s.id === counter.staffId) : undefined;
}

/**
 * Fails when the counter's teller is known not to be trained for a service.
 * Unknown training is allowed for a manager's own manual change, never for
 * an automatic one (the recommendation engine checks `isQualified`).
 */
export function checkTrained(state: DemoState, counter: Counter, services: ServiceCode[]): DomainFailure | null {
  const staff = staffAt(state, counter);
  if (!staff) return null;
  const untrained = services.find((s) => qualificationFor(staff, s) === 'not-qualified');
  return untrained ? fail('NOT_QUALIFIED', `${staff.label} is not trained for this service.`) : null;
}

/** Seats a staff member at a counter (or clears it with null). */
export function assignStaff(state: DemoState, counterId: string, staffId: string | null): Result<Counter> {
  const counter = state.counters.find((c) => c.id === counterId);
  if (!counter) return fail('NOT_FOUND', 'Counter not found.');
  if (counter.currentTicketId) return fail('COUNTER_BUSY', 'Finish the current customer before changing staff.');
  if (staffId !== null) {
    const staff = state.staff.find((s) => s.id === staffId && s.branchId === counter.branchId);
    if (!staff) return fail('NOT_FOUND', 'Staff member not found at this branch.');
    if (staff.onBreak) return fail('CONFLICT', `${staff.label} is on a break.`);
    const elsewhere = counterOfStaff(state, staffId);
    if (elsewhere && elsewhere.id !== counterId) return fail('CONFLICT', `${staff.label} is already at ${elsewhere.label}.`);
    const untrained = checkTrained(state, { ...counter, staffId }, counter.capabilities);
    if (untrained) return untrained;
  }
  const next = { ...counter, staffId };
  return { ok: true, state: { ...state, counters: state.counters.map((c) => (c.id === counterId ? next : c)) }, value: next };
}
