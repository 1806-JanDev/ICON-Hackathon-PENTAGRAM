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
  /** Network default minutes per customer; settings and branches can override it. */
  defaultServiceMinutes: number;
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
  /** Branch-specific minutes per customer, overriding the network settings. */
  serviceMinutes?: Partial<Record<ServiceCode, number>>;
}

export interface Counter {
  id: string;
  branchId: string;
  label: string;
  /** Primary service: the line this counter serves first. Always in `capabilities`. */
  service: ServiceCode;
  /** Every service this counter's teller can handle (service-aware queue). */
  capabilities: ServiceCode[];
  isOpen: boolean;
  /** Staff member seated at this counter, if any. */
  staffId: string | null;
  currentTicketId: string | null;
}

/**
 * A (synthetic) staff member. `qualifications` lists the services they are
 * trained for; null means unknown, and such staff are never recommended for
 * any service (decision D12).
 */
export interface StaffMember {
  id: string;
  branchId: string;
  /** Synthetic display label, never a real name. */
  label: string;
  qualifications: ServiceCode[] | null;
  onBreak: boolean;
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

/** How a counter chooses the next customer among the services it can handle. */
export type CallPolicy = 'primary-first' | 'longest-wait';

/** Queue configuration (no hard-coded durations in the queue logic). */
export interface QueueSettings {
  /** Network-wide minutes per customer for each service. */
  serviceMinutes: Record<ServiceCode, number>;
  /** Share of a counter's capacity counted for a backup (non-primary) service, 0 to 1. */
  backupCapacityShare: number;
  callPolicy: CallPolicy;
}

export type StaffRole = 'teller' | 'branch-manager' | 'area-manager';

/** The signed-in staff member making a request (from Cognito claims in production). */
export interface StaffActor {
  role: StaffRole;
  branchId?: string;
  regionIds?: RegionId[];
}

export interface DemoState {
  version: number;
  settings: QueueSettings;
  branches: Branch[];
  counters: Counter[];
  staff: StaffMember[];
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
  | 'NOT_QUALIFIED'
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
