import { formatTicketNumber, SERVICES } from '@/domain/services';
import { queueKey } from '@/domain/queue';
import type { Branch, Counter, DemoState, ServiceCode, Ticket } from '@/domain/types';
import { createRandom, pick, randomInt, randomToken, type Random } from './random';

/**
 * Synthetic demo data. Everything here is fictional: branch names, addresses
 * and staff names do not refer to real locations or people (see security.md).
 */

export const DEMO_STATE_VERSION = 1;
const MINUTE = 60_000;

const ALL: ServiceCode[] = ['pawning', 'remittance-send', 'remittance-receive', 'bills-payment', 'insurance'];
const NO_INSURANCE: ServiceCode[] = ['pawning', 'remittance-send', 'remittance-receive', 'bills-payment'];

export const DEMO_BRANCHES: Branch[] = [
  { id: 'mnl-01', name: 'Demo Branch Sampaloc', city: 'Manila', regionId: 'ncr', address: '101 Sample Street, Manila', opensAt: '08:00', closesAt: '18:00', services: ALL },
  { id: 'qc-02', name: 'Demo Branch Cubao', city: 'Quezon City', regionId: 'ncr', address: '22 Placeholder Ave., Quezon City', opensAt: '08:00', closesAt: '18:00', services: ALL },
  { id: 'mkt-03', name: 'Demo Branch Makati Central', city: 'Makati', regionId: 'ncr', address: '3 Example Road, Makati', opensAt: '09:00', closesAt: '18:00', services: NO_INSURANCE },
  { id: 'ang-04', name: 'Demo Branch Angeles', city: 'Angeles', regionId: 'central-luzon', address: '44 Mock Street, Angeles', opensAt: '08:00', closesAt: '17:00', services: ALL },
  { id: 'sfp-05', name: 'Demo Branch San Fernando', city: 'San Fernando', regionId: 'central-luzon', address: '5 Test Lane, San Fernando', opensAt: '08:00', closesAt: '17:00', services: NO_INSURANCE },
  { id: 'ceb-06', name: 'Demo Branch Cebu Downtown', city: 'Cebu City', regionId: 'central-visayas', address: '66 Fictional Blvd., Cebu City', opensAt: '08:00', closesAt: '18:00', services: ALL },
  { id: 'mdl-07', name: 'Demo Branch Mandaue', city: 'Mandaue', regionId: 'central-visayas', address: '7 Sample Ave., Mandaue', opensAt: '08:30', closesAt: '17:30', services: NO_INSURANCE },
  { id: 'dvo-08', name: 'Demo Branch Davao Poblacion', city: 'Davao City', regionId: 'davao', address: '88 Example Street, Davao City', opensAt: '08:00', closesAt: '18:00', services: ALL },
];

const STAFF_NAMES = ['Teller Alpha', 'Teller Bravo', 'Teller Charlie', 'Teller Delta', 'Teller Echo'];

/** Which service each counter starts on; extra counters fall back to pawning. */
const COUNTER_PLAN: ServiceCode[] = ['remittance-receive', 'pawning', 'remittance-send', 'bills-payment', 'pawning'];

function buildCounters(branch: Branch, random: Random): Counter[] {
  const count = randomInt(random, 3, 5);
  return Array.from({ length: count }, (_, i) => {
    const planned = COUNTER_PLAN[i] ?? 'pawning';
    return {
      id: `${branch.id}-c${i + 1}`,
      branchId: branch.id,
      label: `Counter ${i + 1}`,
      service: branch.services.includes(planned) ? planned : 'pawning',
      // Keep the first three open so every branch is serving.
      isOpen: i < 3 || random() > 0.4,
      staffName: STAFF_NAMES[i] ?? `Teller ${i + 1}`,
      currentTicketId: null,
    };
  });
}

function historyWindow(now: number): { start: number; end: number } {
  const opening = new Date(now);
  opening.setHours(8, 0, 0, 0);
  const start = Math.max(opening.getTime(), now - 6 * 60 * MINUTE);
  const end = now - 15 * MINUTE;
  return end - start > 60 * MINUTE ? { start, end } : { start: now - 4 * 60 * MINUTE, end };
}

type Draft = Omit<Ticket, 'number' | 'displayNumber'>;

function seedBranch(branch: Branch, counters: Counter[], now: number, random: Random): Draft[] {
  const drafts: Draft[] = [];
  const { start, end } = historyWindow(now);
  let seq = 0;
  const base = (service: ServiceCode, createdAt: number): Draft => ({
    id: `${branch.id}-t${(seq += 1)}`,
    token: randomToken(random),
    branchId: branch.id,
    service,
    status: 'waiting',
    source: random() > 0.55 ? 'app' : 'walk-in',
    createdAt,
    calledAt: null,
    completedAt: null,
    counterId: null,
  });

  // Finished tickets earlier today.
  const historyCount = randomInt(random, 35, 80);
  for (let i = 0; i < historyCount; i += 1) {
    const service = pick(random, branch.services);
    const createdAt = start + random() * (end - start);
    const calledAt = Math.min(createdAt + randomInt(random, 2, 28) * MINUTE, now - 2 * MINUTE);
    const serviceMinutes = SERVICES[service].avgServiceMinutes * (0.6 + random() * 0.8);
    const completedAt = Math.min(calledAt + serviceMinutes * MINUTE, now - MINUTE);
    drafts.push({
      ...base(service, createdAt),
      status: random() > 0.07 ? 'served' : 'no-show',
      calledAt,
      completedAt,
    });
  }

  // Customers currently at a counter.
  for (const counter of counters) {
    if (!counter.isOpen || random() < 0.3) continue;
    const createdAt = now - randomInt(random, 12, 30) * MINUTE;
    const ticket = { ...base(counter.service, createdAt), status: 'serving' as const, calledAt: now - randomInt(random, 1, 6) * MINUTE, counterId: counter.id };
    drafts.push(ticket);
    counter.currentTicketId = ticket.id;
  }

  // Customers still waiting.
  for (const service of branch.services) {
    const waiting = randomInt(random, 0, service === 'pawning' || service === 'remittance-receive' ? 6 : 3);
    for (let i = 0; i < waiting; i += 1) {
      drafts.push(base(service, now - randomInt(random, 1, 24) * MINUTE));
    }
  }
  return drafts;
}

/** Ticket numbers follow check-in order per service, like a real queue machine. */
function numberTickets(drafts: Draft[], lastNumbers: Record<string, number>): Ticket[] {
  return [...drafts]
    .sort((a, b) => a.createdAt - b.createdAt)
    .map((draft) => {
      const key = queueKey(draft.branchId, draft.service);
      const number = (lastNumbers[key] ?? 0) + 1;
      lastNumbers[key] = number;
      return { ...draft, number, displayNumber: formatTicketNumber(draft.service, number) };
    });
}

export function createDemoState(now: number, seed = 20261202): DemoState {
  const random = createRandom(seed);
  const counters: Counter[] = [];
  const drafts: Draft[] = [];
  for (const branch of DEMO_BRANCHES) {
    const branchCounters = buildCounters(branch, random);
    drafts.push(...seedBranch(branch, branchCounters, now, random));
    counters.push(...branchCounters);
  }
  const lastNumbers: Record<string, number> = {};
  return {
    version: DEMO_STATE_VERSION,
    branches: DEMO_BRANCHES,
    counters,
    tickets: numberTickets(drafts, lastNumbers),
    lastNumbers,
    myTicketTokens: [],
  };
}
