import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { DataSourceError, type DataSource } from './data-source';
import { ConnectionContext, DataSourceContext, SimulationContext } from './data-context';

/** Live views poll every 5 s (decision D3); the forecast every 60 s. */
export const LIVE_REFRESH_MS = 5_000;
export const FORECAST_REFRESH_MS = 60_000;
export const SIMULATION_TICK_MS = 5_000;

/** Network/server failures count as "disconnected"; domain errors (409, 404…) do not. */
function isConnectivityError(error: unknown): boolean {
  return !(error instanceof DataSourceError) || error.code === 'INTERNAL_ERROR' || error.code === 'RATE_LIMITED';
}

interface DataProviderProps {
  source: DataSource;
  children: ReactNode;
  /** Tests pass false to disable polling and retries. */
  live?: boolean;
}

export function DataProvider({ source, children, live = true }: DataProviderProps) {
  const [failing, setFailing] = useState(false);
  const [offline, setOffline] = useState(() => typeof navigator !== 'undefined' && navigator.onLine === false);
  const [isSimulating, setSimulating] = useState(false);

  const client = useMemo((): QueryClient => {
    const created: QueryClient = new QueryClient({
        queryCache: new QueryCache({
          onError: (error) => setFailing(isConnectivityError(error)),
          onSuccess: () => setFailing(false),
        }),
        mutationCache: new MutationCache({
          onSuccess: () => {
            void created.invalidateQueries();
          },
          onError: (error) => {
            if (isConnectivityError(error)) setFailing(true);
          },
        }),
        defaultOptions: {
          queries: {
            refetchInterval: live ? LIVE_REFRESH_MS : false,
            refetchIntervalInBackground: false,
            // Retry GETs with backoff, but not "not found"-type answers.
            retry: (count, error) => live && count < 3 && isConnectivityError(error),
            staleTime: 1_000,
          },
          mutations: { retry: false },
        },
      });
    return created;
    // A new data source gets a fresh cache.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, live]);

  useEffect(() => {
    const on = () => setOffline(false);
    const off = () => setOffline(true);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);

  // Simulation runs on the data source (server in production, D4) while switched on.
  useEffect(() => {
    if (!isSimulating) return;
    const id = window.setInterval(() => {
      source
        .simulationTick(1)
        .then(() => client.invalidateQueries())
        .catch(() => setSimulating(false));
    }, SIMULATION_TICK_MS);
    return () => window.clearInterval(id);
  }, [isSimulating, source, client]);

  const connection = useMemo(() => ({ isDisconnected: failing || offline }), [failing, offline]);
  const simulation = useMemo(() => ({ isSimulating, setSimulating }), [isSimulating]);

  return (
    <DataSourceContext.Provider value={source}>
      <QueryClientProvider client={client}>
        <ConnectionContext.Provider value={connection}>
          <SimulationContext.Provider value={simulation}>{children}</SimulationContext.Provider>
        </ConnectionContext.Provider>
      </QueryClientProvider>
    </DataSourceContext.Provider>
  );
}
