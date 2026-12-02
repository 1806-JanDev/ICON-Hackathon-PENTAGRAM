/**
 * Core BranchPulse domain types. Names follow the glossary in
 * .kiro/steering/product.md and .kiro/specs/branchpulse-mvp/requirements.md.
 * Pure data types: no UI, storage or AWS concerns.
 */

export type ServiceCode =
  | 'pawning'
  | 'remittance-send'
  | 'remittance-receive'
  | 'bills-payment'
  | 'insurance';

export type RegionId = 'ncr' | 'central-luzon' | 'central-visayas' | 'davao';

export type TicketStatus = 'waiting' | 'serving' | 'served' | 'no-show' | 'cancelled';

export type TicketSource = 'app' | 'walk-in';

export type PulseLevel = 'calm' | 'busy' | 'crowded' | 'closed';

export interface ServiceDefinition {
  code: ServiceCode;
  label: string;
  shortLabel: string;
  /** Letter shown in front of the ticket number, e.g. "P-012". */
  prefix: string;
  description: string;
  /** Default minutes per customer, used until enough live samples exist. */
  avgServiceMinutes: number;
}

export interface Region {
  id: RegionId;
  name: string;
}

export interface Branch {
  id: string;
  name: string;
  city: string;
  regionId: RegionId;
  /** Synthetic address. Never a real branch address. */
  address: string;
  opensAt: string;
  closesAt: string;
  services: ServiceCode[];
  /** Synthetic demand multiplier (0.7 to 1.4) used by the demo data model. */
  demandFactor: number;
}

export interface Counter {
  id: string;
  branchId: string;
  label: string;
  service: ServiceCode;
  isOpen: boolean;
  /** Synthetic staff display label. */
  staffName: string;
  currentTicketId: string | null;
}

export interface Ticket {
  id: string;
  /** Random, unguessable token the customer uses to look up the ticket. */
  token: string;
  /** Random device identifier for app check-ins; null for walk-ins. Never linked to a person. */
  deviceId: string | null;
  branchId: string;
  service: ServiceCode;
  number: number;
  displayNumber: string;
  status: TicketStatus;
  source: TicketSource;
  createdAt: number;
  calledAt: number | null;
  completedAt: number | null;
  counterId: string | null;
}

/** Aggregated history for one branch, service and business hour of a past day. */
export interface HistoryRow {
  branchId: string;
  /** Local calendar date, YYYY-MM-DD. */
  date: string;
  hour: number;
  service: ServiceCode;
  arrivals: number;
  served: number;
  noShows: number;
}

export interface DemoState {
  version: number;
  branches: Branch[];
  counters: Counter[];
  tickets: Ticket[];
  /** Last issued ticket number, keyed by `${branchId}:${service}`. */
  lastNumbers: Record<string, number>;
  /** 28 days of synthetic hourly history used by the forecast. */
  history: HistoryRow[];
}

/** Error codes shared with the API (requirements.md, error scenarios). */
export type ErrorCode =
  | 'VALIDATION_FAILED'
  | 'NOT_FOUND'
  | 'SERVICE_NOT_OFFERED'
  | 'TICKET_LIMIT_REACHED'
  | 'TICKET_NOT_CANCELLABLE'
  | 'COUNTER_CLOSED'
  | 'COUNTER_BUSY'
  | 'QUEUE_EMPTY'
  | 'NO_CURRENT_TICKET'
  | 'CONFLICT'
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'RATE_LIMITED'
  | 'NOT_AVAILABLE'
  | 'INTERNAL_ERROR';

export interface DomainFailure {
  ok: false;
  code: ErrorCode;
  error: string;
}

export type Result<T = undefined> = { ok: true; state: DemoState; value: T } | DomainFailure;
