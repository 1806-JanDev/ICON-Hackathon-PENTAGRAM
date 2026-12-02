import { defaultQueueSettings } from '../src/domain/settings';
import type { Branch, Counter, DemoState, Result } from '../src/domain/types';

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

export function unwrap<T>(result: Result<T>): { state: DemoState; value: T } {
  if (!result.ok) throw new Error(`${result.code}: ${result.error}`);
  return result;
}

/** A fixed local time: Wednesday 2 Dec 2026, given hour and minute. */
export function at(hour: number, minute = 0): number {
  return new Date(2026, 11, 2, hour, minute, 0, 0).getTime();
}
