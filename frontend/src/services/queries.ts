import { useMutation, useQuery } from '@tanstack/react-query';
import type {
  IntervalMinutes,
  ServiceCode,
  UpdateCounterRequest,
  UpdateServiceSettingsRequest,
  UpdateTicketStatusRequest,
  WhatIfRequest,
} from '@branchpulse/shared';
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
  counterQueue: (branchId: string, counterId: string) => ['counter-queue', branchId, counterId] as const,
  serviceSettings: (branchId: string) => ['service-settings', branchId] as const,
  dashboard: (branchId: string) => ['dashboard', branchId] as const,
  forecast: (branchId: string, interval: IntervalMinutes) => ['forecast', branchId, interval] as const,
  recommendations: (branchId: string) => ['recommendations', branchId] as const,
  staff: (branchId: string) => ['staff', branchId] as const,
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

/** Waiting customers in the order this counter will call them (service-aware). */
export function useCounterQueue(branchId: string, counterId: string) {
  const source = useDataSource();
  return useQuery({
    queryKey: queryKeys.counterQueue(branchId, counterId),
    queryFn: () => source.counterQueue(branchId, counterId),
  });
}

export function useServiceSettings(branchId: string) {
  const source = useDataSource();
  return useQuery({ queryKey: queryKeys.serviceSettings(branchId), queryFn: () => source.getServiceSettings(branchId) });
}

export function useDashboard(branchId: string | undefined) {
  const source = useDataSource();
  return useQuery({ queryKey: queryKeys.dashboard(branchId ?? ''), queryFn: () => source.dashboard(branchId ?? ''), enabled: Boolean(branchId) });
}

export function useForecast(branchId: string | undefined, intervalMinutes: IntervalMinutes = 60) {
  const source = useDataSource();
  return useQuery({
    queryKey: queryKeys.forecast(branchId ?? '', intervalMinutes),
    queryFn: () => source.forecast(branchId ?? '', intervalMinutes),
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

export function useStaff(branchId: string) {
  const source = useDataSource();
  return useQuery({ queryKey: queryKeys.staff(branchId), queryFn: () => source.listStaff(branchId) });
}

export function useApproveRecommendation(branchId: string) {
  const source = useDataSource();
  return useMutation({ mutationFn: (recommendationId: string) => source.approveRecommendation(branchId, recommendationId) });
}

/** Runs the what-if comparison. Read-only, so it is a mutation only to run on demand. */
export function useWhatIf(branchId: string) {
  const source = useDataSource();
  return useMutation({ mutationFn: (body: WhatIfRequest) => source.whatIf(branchId, body) });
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

export function useUpdateTicketStatus(branchId: string) {
  const source = useDataSource();
  return useMutation({
    mutationFn: ({ ticketId, status }: { ticketId: string; status: UpdateTicketStatusRequest['status'] }) =>
      source.updateTicketStatus(branchId, ticketId, { status }),
  });
}

export function useUpdateServiceSettings(branchId: string) {
  const source = useDataSource();
  return useMutation({ mutationFn: (body: UpdateServiceSettingsRequest) => source.updateServiceSettings(branchId, body) });
}

export function useDemoReset() {
  const source = useDataSource();
  return useMutation({ mutationFn: () => source.demoReset() });
}
