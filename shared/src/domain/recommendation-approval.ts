import { fail } from './errors';
import { setCounterCapabilities, setCounterOpen, setCounterService } from './queue';
import { recommendActions, type Recommendation } from './recommendations';
import type { Counter, DemoState, Result } from './types';
import { assignStaff, isQualified } from './workforce';

/**
 * Applies a recommendation a branch manager approved. The caller checks the
 * manager's role (asStaff with 'recommendation:approve'); this re-runs the
 * engine so stale advice is refused, and re-checks training before any
 * change, so no one is ever assigned to a service they are not known to be
 * trained for.
 */
export function approveRecommendation(
  state: DemoState,
  branchId: string,
  recommendationId: string,
  now: number,
): Result<{ recommendation: Recommendation; counter: Counter }> {
  const recommendation = recommendActions(state, branchId, now).find((r) => r.id === recommendationId);
  if (!recommendation) return fail('CONFLICT', 'This recommendation no longer applies. Refresh to see the current advice.');
  const { action } = recommendation;
  if (!action) return fail('CONFLICT', 'This is advice only; there is no counter change to approve.');
  const counter = state.counters.find((c) => c.id === action.counterId && c.branchId === branchId);
  if (!counter) return fail('NOT_FOUND', 'Counter not found.');
  const staffId = action.type === 'open-counter' ? action.staffId : counter.staffId;
  const staff = state.staff.find((s) => s.id === staffId);
  if (!staff || !isQualified(staff, action.service)) {
    return fail('NOT_QUALIFIED', 'The staff member is not known to be trained for this service.');
  }

  let result: Result<Counter>;
  switch (action.type) {
    case 'open-counter': {
      const steps = [
        (s: DemoState) => setCounterCapabilities(s, counter.id, [action.service]),
        (s: DemoState) => assignStaff(s, counter.id, action.staffId),
        (s: DemoState) => setCounterOpen(s, counter.id, true),
      ];
      result = steps.reduce<Result<Counter>>((r, step) => (r.ok ? step(r.state) : r), { ok: true, state, value: counter });
      break;
    }
    case 'add-capability':
      result = setCounterCapabilities(state, counter.id, [...counter.capabilities, action.service]);
      break;
    case 'reassign-counter':
      result = setCounterService(state, counter.id, action.service);
      break;
  }
  return result.ok ? { ok: true, state: result.state, value: { recommendation, counter: result.value } } : result;
}
