import { describe, expect, it } from 'vitest';
import { setCounterService } from '../src/domain/queue';
import { approveRecommendation } from '../src/domain/recommendation-approval';
import { MAX_PER_SERVICE, MAX_RECOMMENDATIONS, recommendActions } from '../src/domain/recommendations';
import { localDateKey } from '../src/domain/time';
import type { Counter, DemoState, HistoryRow, ServiceCode, StaffMember, Ticket } from '../src/domain/types';
import { assignStaff, isQualified, qualificationFor, staffStatus } from '../src/domain/workforce';
import { at, BRANCH, counter, emptyState, unwrap } from './fixtures';

/**
 * Scenarios are built so every number can be checked by hand. With no
 * history, demand comes only from people already waiting: pawning takes 9 min,
 * so 5 waiting at one counter is a 45-minute wait, and keeping the wait under
 * 15 min needs ceil(5 × 9 / 15) = 3 counters.
 */

const NOW = at(10);

function staff(id: string, label: string, qualifications: ServiceCode[] | null, onBreak = false): StaffMember {
  return { id, branchId: 'b1', label, qualifications, onBreak };
}

function waiting(state: DemoState, service: ServiceCode, count: number): DemoState {
  const tickets: Ticket[] = Array.from({ length: count }, (_, i) => ({
    id: `${service}-${i}`, token: `${service}-${i}`, deviceId: null, branchId: 'b1', service, number: i + 1, displayNumber: 'X-001',
    status: 'waiting', source: 'walk-in', createdAt: NOW - (count - i) * 60_000, calledAt: null, completedAt: null, counterId: null,
  }));
  return { ...state, tickets: [...state.tickets, ...tickets] };
}

function branch(counters: Counter[], members: StaffMember[]): DemoState {
  return { ...emptyState(counters), staff: members };
}

const PAWN_TELLER = staff('s1', 'Teller Alpha', ['pawning']);
const pawnCounter = counter({ id: 'c1', staffId: 's1' });
const closedCounter = counter({ id: 'c2', label: 'Counter 2', isOpen: false, staffId: null });

describe('detecting high workload and missing capacity', () => {
  it('recommends nothing when the line is within capacity', () => {
    const state = waiting(branch([pawnCounter, closedCounter], [PAWN_TELLER, staff('s2', 'Floater', ['pawning'])]), 'pawning', 1);
    expect(recommendActions(state, 'b1', NOW)).toEqual([]);
  });

  it('measures the gap between required and eligible capacity', () => {
    const state = waiting(branch([pawnCounter, closedCounter], [PAWN_TELLER, staff('s2', 'Floater', ['pawning'])]), 'pawning', 5);
    const [first] = recommendActions(state, 'b1', NOW);
    expect(first?.need).toMatchObject({ waiting: 5, waitMinutes: 45, effectiveCounters: 1, requiredCounters: 3, gap: 2, isHighWorkload: true });
    expect(first?.priority).toBe(1); // 45 min is past the 30-minute "crowded" mark
  });

  it('flags forecast demand even with no one waiting yet', () => {
    const history: HistoryRow[] = [];
    for (let d = 1; d <= 14; d += 1) {
      const date = localDateKey(NOW - d * 86_400_000);
      for (let hour = 8; hour <= 17; hour += 1) history.push({ branchId: 'b1', date, hour, service: 'pawning', arrivals: 12, served: 12, noShows: 0 });
    }
    // 12 × 9 / 60 = 1.8 counters of work an hour on 1 counter.
    const state = { ...branch([pawnCounter, closedCounter], [PAWN_TELLER, staff('s2', 'Floater', ['pawning'])]), history };
    const [first] = recommendActions(state, 'b1', at(8));
    expect(first).toMatchObject({ kind: 'open-counter', priority: 3, need: { requiredCounters: 3, gap: 2 } });
  });
});

describe('finding trained, available staff', () => {
  it('opens a closed counter with an available teller trained for the service', () => {
    const state = waiting(branch([pawnCounter, closedCounter], [PAWN_TELLER, staff('s2', 'Floater', ['pawning'])]), 'pawning', 5);
    const [first] = recommendActions(state, 'b1', NOW);
    expect(first).toMatchObject({
      kind: 'open-counter',
      message: 'Open Counter 2 for Pawning with Floater.',
      action: { type: 'open-counter', counterId: 'c2', staffId: 's2', service: 'pawning' },
      impact: { target: { waitBefore: 45, waitAfter: 23 }, donor: null },
    });
  });

  it('never proposes staff whose training is unknown, and says so', () => {
    const state = waiting(branch([pawnCounter, closedCounter], [PAWN_TELLER, staff('s2', 'New hire', null)]), 'pawning', 5);
    const recs = recommendActions(state, 'b1', NOW);
    expect(recs.some((r) => r.staffId === 's2')).toBe(false);
    expect(recs[0]).toMatchObject({ kind: 'call-in-staff', action: null, impact: null });
    expect(recs[0]?.reasons.at(-1)).toBe('Not proposed: New hire (training not recorded).');
  });

  it('skips staff trained for other services or on a break', () => {
    const members = [PAWN_TELLER, staff('s2', 'Bills only', ['bills-payment']), staff('s3', 'Resting', ['pawning'], true)];
    const recs = recommendActions(waiting(branch([pawnCounter, closedCounter], members), 'pawning', 5), 'b1', NOW);
    expect(recs.map((r) => r.kind)).toEqual(['call-in-staff']);
    expect(recs[0]?.reasons.at(-1)).toBe('Not proposed: Bills only (not trained for Pawning), Resting (on a break).');
  });

  it('lets a cross-trained counter with spare time take the busy service as a backup', () => {
    const billsCounter = counter({ id: 'c2', label: 'Counter 2', service: 'bills-payment', staffId: 's2' });
    const state = waiting(branch([pawnCounter, billsCounter], [PAWN_TELLER, staff('s2', 'Teller Bravo', ['bills-payment', 'pawning'])]), 'pawning', 5);
    const [first] = recommendActions(state, 'b1', NOW);
    expect(first).toMatchObject({
      kind: 'add-capability',
      action: { type: 'add-capability', counterId: 'c2', service: 'pawning' },
      impact: { target: { waitBefore: 45, waitAfter: 30 } }, // 5 × 9 / 1.5 counters
    });
  });

  it('does not take time from a service that is itself busy', () => {
    const billsCounter = counter({ id: 'c2', label: 'Counter 2', service: 'bills-payment', staffId: 's2' });
    let state = branch([pawnCounter, billsCounter], [PAWN_TELLER, staff('s2', 'Teller Bravo', ['bills-payment', 'pawning'])]);
    state = waiting(waiting(state, 'pawning', 5), 'bills-payment', 5); // bills wait 15 min
    expect(recommendActions(state, 'b1', NOW).some((r) => r.counterId === 'c2' && r.service === 'pawning')).toBe(false);
  });

  it('switches an idle counter that already handles the service as a backup', () => {
    const billsCounter = counter({ id: 'c2', label: 'Counter 2', service: 'bills-payment', capabilities: ['bills-payment', 'pawning'], staffId: 's2' });
    const state = waiting(branch([pawnCounter, billsCounter], [PAWN_TELLER, staff('s2', 'Teller Bravo', ['bills-payment', 'pawning'])]), 'pawning', 5);
    const [first] = recommendActions(state, 'b1', NOW);
    expect(first).toMatchObject({
      kind: 'reassign-counter',
      message: 'Switch Counter 2 (Teller Bravo) from Bills payment to Pawning.',
      impact: { target: { waitBefore: 30, waitAfter: 23 }, donor: { service: 'bills-payment', waitBefore: 0, waitAfter: 0 } },
    });
  });
});

describe('explanations and limits', () => {
  it('explains the workload, the capacity gap and the staff choice', () => {
    const state = waiting(branch([pawnCounter, closedCounter], [PAWN_TELLER, staff('s2', 'Floater', ['pawning'])]), 'pawning', 5);
    expect(recommendActions(state, 'b1', NOW)[0]?.reasons).toEqual([
      'Pawning: 5 waiting, about 45 min for someone joining now (target under 15 min).',
      'Next hour: about 0 arrivals at 9 min each. Keeping counters under 85% busy and the wait under 15 min needs 3 counters.',
      'Eligible capacity: 1 effective counter (1 primary + 0 backup at 50%), 2 short.',
      'Floater is available and trained for Pawning; Counter 2 is closed.',
    ]);
  });

  it('uses each counter and person once, and caps the list', () => {
    const counters = [pawnCounter, ...Array.from({ length: 8 }, (_, i) => counter({ id: `x${i}`, label: `Counter ${i + 2}`, isOpen: false, staffId: null }))];
    const members = [PAWN_TELLER, ...Array.from({ length: 8 }, (_, i) => staff(`f${i}`, `Floater ${i}`, ['pawning', 'bills-payment', 'insurance']))];
    let state = { ...branch(counters, members), branches: [{ ...BRANCH, services: ['pawning', 'bills-payment', 'insurance'] as ServiceCode[] }] };
    state = waiting(waiting(waiting(state, 'pawning', 20), 'bills-payment', 20), 'insurance', 20);
    const recs = recommendActions(state, 'b1', NOW);
    expect(recs).toHaveLength(MAX_RECOMMENDATIONS); // 3 services x up to 2 each, capped at 5
    for (const service of ['pawning', 'bills-payment', 'insurance']) {
      expect(recs.filter((r) => r.service === service).length).toBeLessThanOrEqual(MAX_PER_SERVICE);
    }
    expect(new Set(recs.map((r) => r.counterId)).size).toBe(recs.length);
    expect(new Set(recs.map((r) => r.staffId)).size).toBe(recs.length);
  });

  it('never changes state', () => {
    const state = waiting(branch([pawnCounter, closedCounter], [PAWN_TELLER, staff('s2', 'Floater', ['pawning'])]), 'pawning', 5);
    const before = JSON.stringify(state);
    recommendActions(state, 'b1', NOW);
    expect(JSON.stringify(state)).toBe(before);
  });
});

describe('manager approval', () => {
  const busy = () => waiting(branch([pawnCounter, closedCounter], [PAWN_TELLER, staff('s2', 'Floater', ['pawning'])]), 'pawning', 5);

  it('applies an approved recommendation', () => {
    const [rec] = recommendActions(busy(), 'b1', NOW);
    const r = unwrap(approveRecommendation(busy(), 'b1', rec!.id, NOW));
    expect(r.value.counter).toMatchObject({ id: 'c2', isOpen: true, staffId: 's2', service: 'pawning', capabilities: ['pawning'] });
    expect(recommendActions(r.state, 'b1', NOW).some((x) => x.id === rec!.id)).toBe(false);
  });

  it('refuses advice that no longer applies or cannot be applied', () => {
    expect(approveRecommendation(busy(), 'b1', 'open-counter:pawning:c9', NOW)).toMatchObject({ ok: false, code: 'CONFLICT' });
    const unknown = waiting(branch([pawnCounter, closedCounter], [PAWN_TELLER, staff('s2', 'New hire', null)]), 'pawning', 5);
    expect(approveRecommendation(unknown, 'b1', 'call-in-staff:pawning', NOW)).toMatchObject({ ok: false, code: 'CONFLICT' });
  });

  it('re-checks training at approval time', () => {
    const state = busy();
    const [rec] = recommendActions(state, 'b1', NOW);
    const changed = { ...state, staff: state.staff.map((s) => (s.id === 's2' ? { ...s, qualifications: null } : s)) };
    expect(approveRecommendation(changed, 'b1', rec!.id, NOW)).toMatchObject({ ok: false });
    expect(changed.counters.find((c) => c.id === 'c2')?.isOpen).toBe(false);
  });
});

describe('staff training rules', () => {
  it('treats unknown training as not trained', () => {
    expect(qualificationFor(staff('a', 'A', null), 'pawning')).toBe('unknown');
    expect(isQualified(staff('a', 'A', null), 'pawning')).toBe(false);
    expect(isQualified(staff('a', 'A', ['pawning']), 'pawning')).toBe(true);
  });

  it('blocks counter changes for a teller known not to be trained', () => {
    const state = branch([pawnCounter], [PAWN_TELLER]);
    expect(setCounterService(state, 'c1', 'bills-payment')).toMatchObject({ ok: false, code: 'NOT_QUALIFIED' });
  });

  it('seats staff only when free and trained for what the counter handles', () => {
    const state = branch([pawnCounter, closedCounter], [PAWN_TELLER, staff('s2', 'Bills only', ['bills-payment']), staff('s3', 'Floater', ['pawning'], true)]);
    expect(assignStaff(state, 'c2', 's2')).toMatchObject({ ok: false, code: 'NOT_QUALIFIED' });
    expect(assignStaff(state, 'c2', 's1')).toMatchObject({ ok: false, code: 'CONFLICT' }); // already at Counter 1
    expect(assignStaff(state, 'c2', 's3')).toMatchObject({ ok: false, code: 'CONFLICT' }); // on a break
    expect(staffStatus(state, PAWN_TELLER)).toBe('on-counter');
  });
});
