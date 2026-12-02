import type {
  BranchDetail,
  BranchSummary,
  CounterView,
  Dashboard,
  ErrorCode,
  ForecastView,
  IntervalMinutes,
  OverviewRow,
  RecommendationView,
  ServiceCode,
  ServiceSettingsView,
  StaffTicketView,
  StaffView,
  TicketView,
  UpdateCounterRequest,
  UpdateServiceSettingsRequest,
  UpdateTicketStatusRequest,
  WhatIfRequest,
  WhatIfView,
} from '@branchpulse/shared';

/**
 * Everything the UI needs from the backend (design.md 3.2, decision D10).
 * Shapes are the API contract from @branchpulse/shared, so the in-browser
 * LocalDataSource and the future ApiDataSource are interchangeable.
 */
export interface DataSource {
  listBranches(): Promise<BranchSummary[]>;
  getBranch(branchId: string): Promise<BranchDetail>;
  createTicket(branchId: string, service: ServiceCode, deviceId: string): Promise<TicketView>;
  getTicket(token: string): Promise<TicketView>;
  cancelTicket(token: string, deviceId: string): Promise<TicketView>;
  deviceTickets(deviceId: string): Promise<TicketView[]>;

  listCounters(branchId: string): Promise<CounterView[]>;
  updateCounter(branchId: string, counterId: string, body: UpdateCounterRequest): Promise<CounterView>;
  callNext(branchId: string, counterId: string): Promise<CounterView>;
  complete(branchId: string, counterId: string): Promise<CounterView>;
  noShow(branchId: string, counterId: string): Promise<CounterView>;
  transfer(branchId: string, counterId: string, toService: ServiceCode): Promise<{ counter: CounterView; ticket: StaffTicketView }>;
  queue(branchId: string, service: ServiceCode): Promise<StaffTicketView[]>;
  /** Waiting tickets in the order this counter will call them. */
  counterQueue(branchId: string, counterId: string): Promise<StaffTicketView[]>;
  updateTicketStatus(branchId: string, ticketId: string, body: UpdateTicketStatusRequest): Promise<StaffTicketView>;
  getServiceSettings(branchId: string): Promise<ServiceSettingsView>;
  updateServiceSettings(branchId: string, body: UpdateServiceSettingsRequest): Promise<ServiceSettingsView>;

  dashboard(branchId: string): Promise<Dashboard>;
  /** Prediction engine output for the rest of today, per interval (default 60 min). */
  forecast(branchId: string, intervalMinutes?: IntervalMinutes): Promise<ForecastView>;
  recommendations(branchId: string): Promise<RecommendationView[]>;
  /** Branch managers only. Re-checks the advice and staff training before applying. */
  approveRecommendation(branchId: string, recommendationId: string): Promise<{ recommendation: RecommendationView; counter: CounterView }>;
  listStaff(branchId: string): Promise<StaffView[]>;
  /** Branch managers only. Read-only: compares current counters (A) with a proposed plan (B) on the same simulated customers. */
  whatIf(branchId: string, body: WhatIfRequest): Promise<WhatIfView>;
  regionOverview(): Promise<OverviewRow[]>;

  demoReset(seed?: number): Promise<{ seed: number }>;
  simulationTick(speed?: number): Promise<{ arrivals: number; called: number; completed: number }>;
}

/** Error with an API error code (requirements.md, error scenarios). */
export class DataSourceError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'DataSourceError';
  }
}

export function errorMessage(error: unknown): string {
  if (error instanceof DataSourceError) return error.message;
  return 'Something went wrong. Please try again.';
}
