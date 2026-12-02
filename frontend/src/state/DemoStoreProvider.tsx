import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createDemoState } from '@/data/seed';
import * as queue from '@/domain/queue';
import type { DemoState, Result, ServiceCode } from '@/domain/types';
import { DemoStoreContext, type DemoActions } from './demo-store-context';
import { newId, newToken } from './ids';
import { loadDemoState, saveDemoState } from './persistence';
import { runSimulationTick } from './simulation';

interface DemoStoreProviderProps {
  children: ReactNode;
  /** Injected for tests; defaults to saved or freshly seeded demo data. */
  initialState?: DemoState;
  persist?: boolean;
  /** How often the "now" clock and simulation tick, in ms. */
  tickMs?: number;
}

export function DemoStoreProvider({
  children,
  initialState,
  persist = true,
  tickMs = 5_000,
}: DemoStoreProviderProps) {
  const [state, setState] = useState<DemoState>(
    () => initialState ?? (persist ? loadDemoState() : null) ?? createDemoState(Date.now()),
  );
  const [now, setNow] = useState(() => Date.now());
  const [isSimulating, setSimulating] = useState(false);
  const stateRef = useRef(state);

  const commit = useCallback((next: DemoState) => {
    stateRef.current = next;
    setState(next);
  }, []);

  useEffect(() => {
    if (persist) saveDemoState(state);
  }, [state, persist]);

  useEffect(() => {
    const id = window.setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (isSimulating) commit(runSimulationTick(stateRef.current, current, Math.random));
    }, tickMs);
    return () => window.clearInterval(id);
  }, [tickMs, isSimulating, commit]);

  const run = useCallback(
    <T,>(operation: (current: DemoState, at: number) => Result<T>): Result<T> => {
      const at = Date.now();
      const result = operation(stateRef.current, at);
      if (result.ok) {
        commit(result.state);
        setNow(at);
      }
      return result;
    },
    [commit],
  );

  const actions = useMemo<DemoActions>(
    () => ({
      joinQueue: (branchId: string, service: ServiceCode) =>
        run((s, at) =>
          queue.joinQueue(s, { branchId, service, now: at, id: newId(), token: newToken(), source: 'app' }),
        ),
      callNext: (counterId) => run((s, at) => queue.callNext(s, counterId, at)),
      completeCurrent: (counterId) => run((s, at) => queue.completeCurrent(s, counterId, at)),
      markNoShow: (counterId) => run((s, at) => queue.markNoShow(s, counterId, at)),
      transferCurrent: (counterId, toService) => run((s) => queue.transferCurrent(s, counterId, toService)),
      cancelTicket: (token) => run((s, at) => queue.cancelTicket(s, token, at)),
      setCounterOpen: (counterId, isOpen) => run((s) => queue.setCounterOpen(s, counterId, isOpen)),
      setCounterService: (counterId, service) => run((s) => queue.setCounterService(s, counterId, service)),
      resetDemo: () => {
        commit(createDemoState(Date.now(), Math.floor(Math.random() * 1_000_000)));
        setNow(Date.now());
      },
      setSimulating,
    }),
    [run, commit],
  );

  const value = useMemo(
    () => ({ state, now, isSimulating, actions }),
    [state, now, isSimulating, actions],
  );

  return <DemoStoreContext.Provider value={value}>{children}</DemoStoreContext.Provider>;
}
