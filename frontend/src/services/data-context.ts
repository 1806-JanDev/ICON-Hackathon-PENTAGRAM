import { createContext, useContext } from 'react';
import type { DataSource } from './data-source';

export const DataSourceContext = createContext<DataSource | null>(null);

export function useDataSource(): DataSource {
  const source = useContext(DataSourceContext);
  if (!source) throw new Error('useDataSource must be used inside <DataProvider>');
  return source;
}

export interface ConnectionState {
  /** True when the last request failed or the browser is offline (E-16). */
  isDisconnected: boolean;
}

export const ConnectionContext = createContext<ConnectionState>({ isDisconnected: false });

export function useConnection(): ConnectionState {
  return useContext(ConnectionContext);
}

export interface SimulationState {
  isSimulating: boolean;
  setSimulating: (on: boolean) => void;
}

export const SimulationContext = createContext<SimulationState>({ isSimulating: false, setSimulating: () => {} });

export function useSimulation(): SimulationState {
  return useContext(SimulationContext);
}
