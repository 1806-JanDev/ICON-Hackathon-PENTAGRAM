import { defaultQueueSettings, type Branch, type Counter, type DemoState } from '@branchpulse/shared';

export const BRANCH: Branch = {
  id: 'b1',
  name: 'Test Branch (TEST)',
  city: 'Test City',
  regionId: 'ncr',
  address: '1 Test Street',
  opensAt: '08:00',
  closesAt: '18:00',
  services: ['pawning', 'bills-payment'],
  demandFactor: 1,
};

export function counter(overrides: Partial<Counter> = {}): Counter {
  const service = overrides.service ?? 'pawning';
  return {
    id: 'c1',
    branchId: 'b1',
    label: 'Counter 1',
    service,
    capabilities: [service],
    isOpen: true,
    staffId: null,
    currentTicketId: null,
    ...overrides,
  };
}

export function emptyState(counters: Counter[] = [counter()]): DemoState {
  return {
    version: 4,
    branches: [BRANCH],
    counters,
    staff: [],
    tickets: [],
    lastNumbers: {},
    history: [],
    settings: defaultQueueSettings(),
  };
}
