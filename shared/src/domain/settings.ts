import { fail } from './errors';
import { SERVICE_CODES, SERVICES } from './services';
import type { CallPolicy, DemoState, QueueSettings, Result, ServiceCode } from './types';

/**
 * Queue configuration. Durations and capacity rules come from settings, never
 * from constants inside the queue logic.
 */

export const SERVICE_MINUTES_RANGE = { min: 1, max: 120 } as const;

export function defaultQueueSettings(): QueueSettings {
  const serviceMinutes = Object.fromEntries(
    SERVICE_CODES.map((code) => [code, SERVICES[code].defaultServiceMinutes]),
  ) as Record<ServiceCode, number>;
  return { serviceMinutes, backupCapacityShare: 0.5, callPolicy: 'primary-first' };
}

/** Configured minutes per customer: branch override, else network setting. */
export function configuredServiceMinutes(state: DemoState, branchId: string, service: ServiceCode): number {
  const branch = state.branches.find((b) => b.id === branchId);
  return branch?.serviceMinutes?.[service] ?? state.settings.serviceMinutes[service];
}

function validMinutes(minutes: number): boolean {
  return Number.isFinite(minutes) && minutes >= SERVICE_MINUTES_RANGE.min && minutes <= SERVICE_MINUTES_RANGE.max;
}

/**
 * Sets branch-specific durations. `null` removes an override so the branch
 * falls back to the network setting.
 */
export function updateBranchServiceMinutes(
  state: DemoState,
  branchId: string,
  changes: Partial<Record<ServiceCode, number | null>>,
): Result<Partial<Record<ServiceCode, number>>> {
  const branch = state.branches.find((b) => b.id === branchId);
  if (!branch) return fail('NOT_FOUND', 'Branch not found.');
  const next: Partial<Record<ServiceCode, number>> = { ...branch.serviceMinutes };
  for (const [code, minutes] of Object.entries(changes) as Array<[ServiceCode, number | null]>) {
    if (!branch.services.includes(code)) return fail('SERVICE_NOT_OFFERED', 'This branch does not offer that service.');
    if (minutes === null) {
      delete next[code];
    } else if (!validMinutes(minutes)) {
      return fail('VALIDATION_FAILED', `Service time must be between ${SERVICE_MINUTES_RANGE.min} and ${SERVICE_MINUTES_RANGE.max} minutes.`);
    } else {
      next[code] = Math.round(minutes * 10) / 10;
    }
  }
  return {
    ok: true,
    state: { ...state, branches: state.branches.map((b) => (b.id === branchId ? { ...b, serviceMinutes: next } : b)) },
    value: next,
  };
}

export function updateQueueSettings(
  state: DemoState,
  changes: Partial<{ serviceMinutes: Partial<Record<ServiceCode, number>>; backupCapacityShare: number; callPolicy: CallPolicy }>,
): Result<QueueSettings> {
  const serviceMinutes = { ...state.settings.serviceMinutes, ...changes.serviceMinutes };
  if (!Object.values(serviceMinutes).every(validMinutes)) {
    return fail('VALIDATION_FAILED', `Service time must be between ${SERVICE_MINUTES_RANGE.min} and ${SERVICE_MINUTES_RANGE.max} minutes.`);
  }
  const share = changes.backupCapacityShare ?? state.settings.backupCapacityShare;
  if (!(share >= 0 && share <= 1)) return fail('VALIDATION_FAILED', 'Backup capacity share must be between 0 and 1.');
  const settings: QueueSettings = { serviceMinutes, backupCapacityShare: share, callPolicy: changes.callPolicy ?? state.settings.callPolicy };
  return { ok: true, state: { ...state, settings }, value: settings };
}
