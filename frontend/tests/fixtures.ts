import type { Branch, Counter, DemoState } from '@/domain/types';

export const BRANCH: Branch = {
  id: 'b1',
  name: 'Test Branch (TEST)',
  city: 'Test City',
  regionId: 'ncr',
  address: '1 Test Street',
  opensAt: '08:00',
  closesAt: '18:00',
  services: ['pawning', 'bills-payment'],
};

export function counter(overrides: Partial<Counter> = {}): Counter {
  return {
    id: 'c1',
    branchId: 'b1',
    label: 'Counter 1',
    service: 'pawning',
    isOpen: true,
    staffName: 'Teller Test',
    currentTicketId: null,
    ...overrides,
  };
}

export function emptyState(counters: Counter[] = [counter()]): DemoState {
  return { version: 1, branches: [BRANCH], counters, tickets: [], lastNumbers: {}, myTicketTokens: [] };
}
