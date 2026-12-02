import { createContext, useContext } from 'react';
import type { Counter, DemoState, Result, ServiceCode, Ticket } from '@/domain/types';

export interface DemoActions {
  joinQueue: (branchId: string, service: ServiceCode) => Result<Ticket>;
  callNext: (counterId: string) => Result<Ticket>;
  completeCurrent: (counterId: string) => Result<Ticket>;
  markNoShow: (counterId: string) => Result<Ticket>;
  transferCurrent: (counterId: string, toService: ServiceCode) => Result<Ticket>;
  cancelTicket: (token: string) => Result<Ticket>;
  setCounterOpen: (counterId: string, isOpen: boolean) => Result<Counter>;
  setCounterService: (counterId: string, service: ServiceCode) => Result<Counter>;
  resetDemo: () => void;
  setSimulating: (on: boolean) => void;
}

export interface DemoStoreValue {
  state: DemoState;
  /** Current time, refreshed on a timer so wait times stay live. */
  now: number;
  isSimulating: boolean;
  actions: DemoActions;
}

export const DemoStoreContext = createContext<DemoStoreValue | null>(null);

export function useDemoStore(): DemoStoreValue {
  const value = useContext(DemoStoreContext);
  if (!value) throw new Error('useDemoStore must be used inside <DemoStoreProvider>');
  return value;
}
