import { describe, expect, it } from 'vitest';
import { createDemoState } from '@/data/seed';

describe('createDemoState', () => {
  const now = new Date('2026-12-02T13:00:00+08:00').getTime();
  const state = createDemoState(now, 42);

  it('is deterministic for a seed', () => {
    expect(createDemoState(now, 42)).toEqual(state);
  });

  it('links every busy counter to a serving ticket at the same branch', () => {
    for (const c of state.counters.filter((x) => x.currentTicketId)) {
      const t = state.tickets.find((x) => x.id === c.currentTicketId);
      expect(t).toMatchObject({ status: 'serving', branchId: c.branchId, counterId: c.id });
    }
  });

  it('only offers services the branch supports', () => {
    for (const t of state.tickets) {
      const branch = state.branches.find((b) => b.id === t.branchId);
      expect(branch?.services).toContain(t.service);
    }
  });

  it('never stores customer names or contact details', () => {
    const json = JSON.stringify(state.tickets);
    expect(json).not.toMatch(/name|phone|email/i);
  });
});
