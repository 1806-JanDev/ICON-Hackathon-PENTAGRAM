import { fail } from './errors';
import type { Branch, DomainFailure, StaffActor, StaffRole } from './types';

/**
 * Who may do what (requirements SR-6, R11). Checked on every staff operation;
 * the UI hiding a button is never the only protection.
 */
export type StaffPermission =
  | 'counter:operate' // call next, complete, no-show, transfer
  | 'counter:configure' // open/close, primary service, capabilities
  | 'ticket:update' // change a ticket's status directly
  | 'settings:update' // service durations
  | 'recommendation:approve' // apply a staffing recommendation
  | 'whatif:run' // compare staffing scenarios (read-only simulation)
  | 'dashboard:read';

const ROLE_PERMISSIONS: Record<StaffRole, readonly StaffPermission[]> = {
  teller: ['counter:operate', 'counter:configure', 'ticket:update'],
  'branch-manager': ['counter:operate', 'counter:configure', 'ticket:update', 'settings:update', 'recommendation:approve', 'whatif:run', 'dashboard:read'],
  'area-manager': ['dashboard:read'],
};

export function can(actor: StaffActor, permission: StaffPermission): boolean {
  return ROLE_PERMISSIONS[actor.role].includes(permission);
}

/** Returns a FORBIDDEN failure, or null when the actor may act on this branch. */
export function authorize(actor: StaffActor, permission: StaffPermission, branch: Branch): DomainFailure | null {
  if (!can(actor, permission)) return fail('FORBIDDEN', 'Your role does not allow this action.');
  const inScope =
    actor.role === 'area-manager' ? (actor.regionIds ?? []).includes(branch.regionId) : actor.branchId === branch.id;
  return inScope ? null : fail('FORBIDDEN', 'You can only manage your own branch.');
}
