import { useMutation, useQuery } from '@tanstack/react-query';
import type { ServiceCode, UpdateCounterRequest } from '@branchpulse/shared';
import { FORECAST_REFRESH_MS } from './DataProvider';
import { useDataSource } from './data-context';
import { getDeviceId } from './device-id';

/** Query hooks: the only way pages read or change data. */

export const queryKeys = {
  branches: ['branches'] as const,
  branch: (id: string) => ['branch', id] as const,
  ticket: (token: string) => ['ticket', token] as const,
  deviceTickets: (deviceId: string) => ['device-tickets', deviceId] as const,
  counters: (branchId: string) => ['counters', branchId] as const,
  queue: (branchId: string, service: ServiceCode) => ['queue', branchId, service] as const,
  dashboard: (branchId: string) => ['dashboard', branchId] as const,
  forecast: (branchId: string) => ['forecast', branchId] as const,
  recommendations: (branchId: string) => ['recommendations', branchId] as const,
  overview: ['overview'] as const,
};

export function useBranches() {
  const source = useDataSource();
  return useQuery({ queryKey: queryKeys.branches, queryFn: () => source.listBranches() });
}

export function useBranch(branchId: string) {
  const source = useDataSource();
  return useQuery({ queryKey: queryKeys.branch(branchId), queryFn: () => source.getBranch(branchId) });
}

export function useTicket(token: string) {
  const source = useDataSource();
  return useQuery({ queryKey: queryKeys.ticket(token), queryFn: () => source.getTicket(token) });
}

export function useMyTickets() {
  const source = useDataSource();
  const deviceId = getDeviceId();
  return useQuery({ queryKey: queryKeys.deviceTickets(deviceId), queryFn: () => source.deviceTickets(deviceId) });
}

export function useCounters(branchId: string | undefined) {
  const source = useDataSource();
  return useQuery({
    queryKey: queryKeys.counters(branchId ?? ''),
    queryFn: () => source.listCounters(branchId ?? ''),
    enabled: Boolean(branchId),
  });
}

export function useQueue(branchId: string | undefined, service: ServiceCode | undefined) {
  const source = useDataSource();
  return useQuery({
    queryKey: queryKeys.queue(branchId ?? '', service ?? 'pawning'),
    queryFn: () => source.queue(branchId ?? '', service ?? 'pawning'),
    enabled: Boolean(branchId && service),
  });
}

export function useDashboard(branchId: string | undefined) {
  const source = useDataSource();
  return useQuery({ queryKey: queryKeys.dashboard(branchId ?? ''), queryFn: () => source.dashboard(branchId ?? ''), enabled: Boolean(branchId) });
}

export function useForecast(branchId: string | undefined) {
  const source = useDataSource();
  return useQuery({
    queryKey: queryKeys.forecast(branchId ?? ''),
    queryFn: () => source.forecast(branchId ?? ''),
    enabled: Boolean(branchId),
    refetchInterval: FORECAST_REFRESH_MS,
  });
}

export function useRecommendations(branchId: string | undefined) {
  const source = useDataSource();
  return useQuery({
    queryKey: queryKeys.recommendations(branchId ?? ''),
    queryFn: () => source.recommendations(branchId ?? ''),
    enabled: Boolean(branchId),
  });
}

export function useOverview() {
  const source = useDataSource();
  return useQuery({ queryKey: queryKeys.overview, queryFn: () => source.regionOverview() });
}

// ---------- Mutations (all queries refresh after success, see DataProvider) ----------

export function useCreateTicket(branchId: string) {
  const source = useDataSource();
  return useMutation({ mutationFn: (service: ServiceCode) => source.createTicket(branchId, service, getDeviceId()) });
}

export function useCancelTicket() {
  const source = useDataSource();
  return useMutation({ mutationFn: (token: string) => source.cancelTicket(token, getDeviceId()) });
}

export type CounterAction =
  | { kind: 'call-next' }
  | { kind: 'complete' }
  | { kind: 'no-show' }
  | { kind: 'transfer'; toService: ServiceCode }
  | { kind: 'update'; body: UpdateCounterRequest };

export function useCounterAction(branchId: string) {
  const source = useDataSource();
  return useMutation({
    mutationFn: async ({ counterId, action }: { counterId: string; action: CounterAction }) => {
      switch (action.kind) {
        case 'call-next':
          return { counter: await source.callNext(branchId, counterId), ticket: null };
        case 'complete':
          return { counter: await source.complete(branchId, counterId), ticket: null };
        case 'no-show':
          return { counter: await source.noShow(branchId, counterId), ticket: null };
        case 'transfer':
          return source.transfer(branchId, counterId, action.toService);
        case 'update':
          return { counter: await source.updateCounter(branchId, counterId, action.body), ticket: null };
      }
    },
  });
}

export function useDemoReset() {
  const source = useDataSource();
  return useMutation({ mutationFn: () => source.demoReset() });
}
