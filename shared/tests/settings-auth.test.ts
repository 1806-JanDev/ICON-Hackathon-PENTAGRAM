import { describe, expect, it } from 'vitest';
import { authorize, can } from '../src/domain/auth';
import { callNext, joinQueue } from '../src/domain/queue';
import {
  configuredServiceMinutes,
  defaultQueueSettings,
  updateBranchServiceMinutes,
  updateQueueSettings,
} from '../src/domain/settings';
import { asStaff, branchOfCounter, branchOfTicket } from '../src/domain/staff';
import type { StaffActor } from '../src/domain/types';
import { BRANCH, emptyState, unwrap } from './fixtures';

describe('queue settings', () => {
  it('defaults every service to its catalogue duration', () => {
    const settings = defaultQueueSettings();
    expect(settings.serviceMinutes.pawning).toBe(9);
    expect(settings.serviceMinutes['bills-payment']).toBe(3);
    expect(settings).toMatchObject({ backupCapacityShare: 0.5, callPolicy: 'primary-first' });
  });

  it('a branch override wins over the network setting, and null removes it', () => {
    let state = unwrap(updateQueueSettings(emptyState(), { serviceMinutes: { pawning: 12 } })).state;
    expect(configuredServiceMinutes(state, 'b1', 'pawning')).toBe(12);
    state = unwrap(updateBranchServiceMinutes(state, 'b1', { pawning: 7.25 })).state;
    expect(configuredServiceMinutes(state, 'b1', 'pawning')).toBe(7.3);
    state = unwrap(updateBranchServiceMinutes(state, 'b1', { pawning: null })).state;
    expect(configuredServiceMinutes(state, 'b1', 'pawning')).toBe(12);
  });

  it('rejects out-of-range minutes, services not offered and unknown branches', () => {
    expect(updateBranchServiceMinutes(emptyState(), 'b1', { pawning: 0 })).toMatchObject({ ok: false, code: 'VALIDATION_FAILED' });
    expect(updateBranchServiceMinutes(emptyState(), 'b1', { pawning: 121 })).toMatchObject({ ok: false, code: 'VALIDATION_FAILED' });
    expect(updateBranchServiceMinutes(emptyState(), 'b1', { insurance: 5 })).toMatchObject({ ok: false, code: 'SERVICE_NOT_OFFERED' });
    expect(updateBranchServiceMinutes(emptyState(), 'nope', { pawning: 5 })).toMatchObject({ ok: false, code: 'NOT_FOUND' });
    expect(updateQueueSettings(emptyState(), { serviceMinutes: { pawning: Number.NaN } })).toMatchObject({ ok: false });
    expect(updateQueueSettings(emptyState(), { backupCapacityShare: 1.5 })).toMatchObject({ ok: false, code: 'VALIDATION_FAILED' });
  });
});

describe('staff authorization', () => {
  const teller: StaffActor = { role: 'teller', branchId: 'b1' };
  const manager: StaffActor = { role: 'branch-manager', branchId: 'b1' };
  const area: StaffActor = { role: 'area-manager', regionIds: ['ncr'] };

  it('grants permissions by role', () => {
    expect(can(teller, 'ticket:update')).toBe(true);
    expect(can(teller, 'settings:update')).toBe(false);
    expect(can(manager, 'settings:update')).toBe(true);
    expect(can(area, 'dashboard:read')).toBe(true);
    expect(can(area, 'ticket:update')).toBe(false);
    expect(can(manager, 'recommendation:approve')).toBe(true);
    expect(can(teller, 'recommendation:approve')).toBe(false);
    expect(can(area, 'recommendation:approve')).toBe(false);
    expect(can(manager, 'whatif:run')).toBe(true);
    expect(can(teller, 'whatif:run')).toBe(false);
  });

  it('limits branch staff to their branch and area managers to their regions', () => {
    expect(authorize(teller, 'ticket:update', BRANCH)).toBeNull();
    expect(authorize({ role: 'teller', branchId: 'b2' }, 'ticket:update', BRANCH)).toMatchObject({ code: 'FORBIDDEN' });
    expect(authorize(area, 'dashboard:read', BRANCH)).toBeNull();
    expect(authorize({ role: 'area-manager', regionIds: ['central-visayas'] }, 'dashboard:read', BRANCH)).toMatchObject({ code: 'FORBIDDEN' });
  });

  it('asStaff runs the operation only when allowed', () => {
    const state = unwrap(joinQueue(emptyState(), { branchId: 'b1', service: 'pawning', now: 1, id: 't1', token: 'tok', source: 'walk-in', deviceId: null })).state;
    const op = (s: typeof state) => callNext(s, 'c1', 2);
    expect(asStaff(state, teller, 'counter:operate', branchOfCounter(state, 'c1'), op).ok).toBe(true);
    expect(asStaff(state, area, 'counter:operate', 'b1', op)).toMatchObject({ ok: false, code: 'FORBIDDEN' });
    expect(asStaff(state, teller, 'counter:operate', branchOfCounter(state, 'missing'), op)).toMatchObject({ ok: false, code: 'NOT_FOUND' });
    expect(branchOfTicket(state, 't1')).toBe('b1');
  });
});
