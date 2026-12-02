/**
 * Core BranchPulse domain types. Names follow the glossary in
 * .kiro/steering/product.md (Branch, Service, Ticket, Counter, Pulse).
 * These are pure data types with no UI or storage concerns.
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
  /** Typical minutes a teller spends per customer, used for wait estimates. */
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
}

export interface Counter {
  id: string;
  branchId: string;
  label: string;
  service: ServiceCode;
  isOpen: boolean;
  /** Synthetic staff display name. */
  staffName: string;
  currentTicketId: string | null;
}

export interface Ticket {
  id: string;
  /** Random, unguessable token the customer uses to look up the ticket. */
  token: string;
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

export interface DemoState {
  version: number;
  branches: Branch[];
  counters: Counter[];
  tickets: Ticket[];
  /** Last issued ticket number, keyed by `${branchId}:${service}`. */
  lastNumbers: Record<string, number>;
  /** Tokens of tickets created from this browser ("My tickets"). */
  myTicketTokens: string[];
}

export type Result<T = undefined> =
  | { ok: true; state: DemoState; value: T }
  | { ok: false; error: string };
