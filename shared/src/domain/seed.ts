import { arrivalRate, NO_SHOW_PROBABILITY, sampleArrivals, sampleServiceMinutes } from './demand';
import { queueKey } from './queue';
import { createRandom, randomInt, randomToken, type Random } from './random';
import { formatTicketNumber } from './services';
import { defaultQueueSettings } from './settings';
import { BUSINESS_HOURS, DAY_MS, HOUR_MS, localDateKey, localHour, MINUTE_MS, startOfLocalDay } from './time';
import type { Branch, Counter, DemoState, HistoryRow, QueueSettings, ServiceCode, StaffMember, Ticket } from './types';

/**
 * Synthetic demo data (R12.1–R12.2). Everything here is fictional: branch
 * names, addresses and staff labels do not refer to real places or people,
 * and tickets carry no personal data (SR-1, SR-3).
 */

export const DEMO_STATE_VERSION = 4;
export const HISTORY_DAYS = 28;
export const DEFAULT_SEED = 20261202;

const ALL: ServiceCode[] = ['pawning', 'remittance-send', 'remittance-receive', 'bills-payment', 'insurance'];
const NO_INSURANCE: ServiceCode[] = ['pawning', 'remittance-send', 'remittance-receive', 'bills-payment'];

type BranchTemplate = Omit<Branch, 'demandFactor'>;

export const DEMO_BRANCHES: BranchTemplate[] = [
  { id: 'mnl-01', name: 'Demo Branch Sampaloc', city: 'Manila', regionId: 'ncr', address: '101 Sample Street, Manila', opensAt: '08:00', closesAt: '18:00', services: ALL },
  { id: 'qc-02', name: 'Demo Branch Cubao', city: 'Quezon City', regionId: 'ncr', address: '22 Placeholder Ave., Quezon City', opensAt: '08:00', closesAt: '18:00', services: ALL },
  { id: 'mkt-03', name: 'Demo Branch Makati Central', city: 'Makati', regionId: 'ncr', address: '3 Example Road, Makati', opensAt: '09:00', closesAt: '18:00', services: NO_INSURANCE },
  { id: 'ang-04', name: 'Demo Branch Angeles', city: 'Angeles', regionId: 'central-luzon', address: '44 Mock Street, Angeles', opensAt: '08:00', closesAt: '17:00', services: ALL },
  { id: 'sfp-05', name: 'Demo Branch San Fernando', city: 'San Fernando', regionId: 'central-luzon', address: '5 Test Lane, San Fernando', opensAt: '08:00', closesAt: '17:00', services: NO_INSURANCE },
  { id: 'ceb-06', name: 'Demo Branch Cebu Downtown', city: 'Cebu City', regionId: 'central-visayas', address: '66 Fictional Blvd., Cebu City', opensAt: '08:00', closesAt: '18:00', services: ALL },
  { id: 'mdl-07', name: 'Demo Branch Mandaue', city: 'Mandaue', regionId: 'central-visayas', address: '7 Sample Ave., Mandaue', opensAt: '08:30', closesAt: '17:30', services: NO_INSURANCE },
  { id: 'dvo-08', name: 'Demo Branch Davao Poblacion', city: 'Davao City', regionId: 'davao', address: '88 Example Street, Davao City', opensAt: '08:00', closesAt: '18:00', services: ALL },
];

const STAFF_LABELS = ['Teller Alpha', 'Teller Bravo', 'Teller Charlie', 'Teller Delta', 'Teller Echo'];
const FLOATER_LABEL = 'Floater Foxtrot';
const NEW_HIRE_LABEL = 'Teller Golf (new)';
const COUNTER_PLAN: ServiceCode[] = ['remittance-receive', 'pawning', 'remittance-send', 'bills-payment', 'pawning'];

function buildCounters(branch: Branch, random: Random): Counter[] {
  const count = randomInt(random, 3, 5);
  return Array.from({ length: count }, (_, i) => {
    const planned = COUNTER_PLAN[i] ?? 'pawning';
    const service = branch.services.includes(planned) ? planned : 'pawning';
    // Most tellers are cross-trained for one more service.
    const others = branch.services.filter((s) => s !== service);
    const capabilities: ServiceCode[] =
      random() < 0.7 && others.length > 0 ? [service, others[Math.floor(random() * others.length)] as ServiceCode] : [service];
    return {
      id: `${branch.id}-c${i + 1}`,
      branchId: branch.id,
      label: `Counter ${i + 1}`,
      service,
      capabilities,
      isOpen: i < 3 || random() > 0.4,
      staffId: `${branch.id}-s${i + 1}`,
      currentTicketId: null,
    };
  });
}

/**
 * One teller per counter, trained for what their counter handles (sometimes
 * one more service), plus a floater trained for two services and a new hire
 * whose training is not recorded yet (D12). Closed counters have no one seated.
 */
function buildStaff(branch: Branch, counters: Counter[], random: Random): StaffMember[] {
  const extra = (have: ServiceCode[]): ServiceCode[] => {
    const others = branch.services.filter((s) => !have.includes(s));
    return random() < 0.4 && others.length > 0 ? [...have, others[Math.floor(random() * others.length)] as ServiceCode] : have;
  };
  const tellers = counters.map((c, i) => ({
    id: `${branch.id}-s${i + 1}`,
    branchId: branch.id,
    label: STAFF_LABELS[i] ?? `Teller ${i + 1}`,
    qualifications: extra([...c.capabilities]),
    onBreak: false,
  }));
  for (const c of counters) if (!c.isOpen) c.staffId = null;
  const first = Math.floor(random() * branch.services.length);
  const second = (first + 1 + Math.floor(random() * (branch.services.length - 1))) % branch.services.length;
  const floaterSkills = [branch.services[first], branch.services[second]].filter((x): x is ServiceCode => x !== undefined);
  return [
    ...tellers,
    { id: `${branch.id}-s${tellers.length + 1}`, branchId: branch.id, label: FLOATER_LABEL, qualifications: floaterSkills, onBreak: false },
    { id: `${branch.id}-s${tellers.length + 2}`, branchId: branch.id, label: NEW_HIRE_LABEL, qualifications: null, onBreak: false },
  ];
}

function buildHistory(branch: Branch, now: number, random: Random): HistoryRow[] {
  const rows: HistoryRow[] = [];
  const today = startOfLocalDay(now);
  for (let d = HISTORY_DAYS; d >= 1; d -= 1) {
    // Noon avoids daylight-saving edge cases when stepping back whole days.
    const day = today - d * DAY_MS + 12 * HOUR_MS;
    const date = localDateKey(day);
    const weekday = new Date(day).getDay();
    for (const service of branch.services) {
      for (let hour = BUSINESS_HOURS.first; hour <= BUSINESS_HOURS.last; hour += 1) {
        const arrivals = sampleArrivals(random, arrivalRate(service, branch.demandFactor, hour, weekday), 60);
        let noShows = 0;
        for (let i = 0; i < arrivals; i += 1) if (random() < NO_SHOW_PROBABILITY) noShows += 1;
        rows.push({ branchId: branch.id, date, hour, service, arrivals, served: arrivals - noShows, noShows });
      }
    }
  }
  return rows;
}

type Draft = Omit<Ticket, 'number' | 'displayNumber'>;

/**
 * Today's tickets up to `now`, generated hour by hour from the demand model.
 * Outside business hours a short recent queue is still generated so the demo
 * is never empty.
 */
function buildToday(branch: Branch, counters: Counter[], settings: QueueSettings, now: number, random: Random): Draft[] {
  const drafts: Draft[] = [];
  const dayStart = startOfLocalDay(now);
  const weekday = new Date(now).getDay();
  const hourNow = localHour(now);
  let seq = 0;
  const draft = (service: ServiceCode, createdAt: number): Draft => ({
    id: `${branch.id}-t${(seq += 1)}`,
    token: randomToken(random),
    deviceId: null,
    branchId: branch.id,
    service,
    status: 'waiting',
    source: random() > 0.55 ? 'app' : 'walk-in',
    createdAt,
    calledAt: null,
    completedAt: null,
    counterId: null,
  });

  const inHours = hourNow >= BUSINESS_HOURS.first && hourNow <= BUSINESS_HOURS.last;
  const windows: Array<{ hour: number; start: number; minutes: number }> = [];
  if (inHours) {
    for (let h = BUSINESS_HOURS.first; h <= hourNow; h += 1) {
      const start = dayStart + h * HOUR_MS;
      windows.push({ hour: h, start, minutes: Math.min(60, (now - start) / MINUTE_MS) });
    }
  } else {
    windows.push({ hour: 11, start: now - 25 * MINUTE_MS, minutes: 25 });
  }

  for (const service of branch.services) {
    for (const w of windows) {
      const count = sampleArrivals(random, arrivalRate(service, branch.demandFactor, w.hour, weekday), w.minutes);
      for (let i = 0; i < count; i += 1) {
        const createdAt = Math.min(now - MINUTE_MS, w.start + random() * w.minutes * MINUTE_MS);
        const t = draft(service, createdAt);
        const calledAt = createdAt + randomInt(random, 2, 25) * MINUTE_MS;
        const completedAt = calledAt + sampleServiceMinutes(random, branch.serviceMinutes?.[service] ?? settings.serviceMinutes[service]) * MINUTE_MS;
        if (completedAt < now) {
          drafts.push({ ...t, status: random() < NO_SHOW_PROBABILITY ? 'no-show' : 'served', calledAt, completedAt });
        } else if (calledAt < now) {
          drafts.push({ ...t, calledAt }); // in progress; assigned to a counter below
        } else {
          drafts.push(t);
        }
      }
    }
  }

  // Put in-progress customers on matching open counters; the rest finished just now.
  const inProgress = drafts.filter((d) => d.status === 'waiting' && d.calledAt !== null).sort((a, b) => (a.calledAt ?? 0) - (b.calledAt ?? 0));
  for (const d of inProgress) {
    const counter =
      counters.find((c) => c.isOpen && !c.currentTicketId && c.service === d.service) ??
      counters.find((c) => c.isOpen && !c.currentTicketId && c.capabilities.includes(d.service));
    if (counter) {
      d.status = 'serving';
      d.counterId = counter.id;
      counter.currentTicketId = d.id;
    } else {
      d.status = 'served';
      d.completedAt = now - MINUTE_MS;
    }
  }
  return drafts;
}

/** Ticket numbers follow check-in order per service, like a queue machine. */
function numberTickets(drafts: Draft[], lastNumbers: Record<string, number>): Ticket[] {
  return [...drafts]
    .sort((a, b) => a.createdAt - b.createdAt)
    .map((d) => {
      const key = queueKey(d.branchId, d.service);
      const number = (lastNumbers[key] ?? 0) + 1;
      lastNumbers[key] = number;
      return { ...d, number, displayNumber: formatTicketNumber(d.service, number) };
    });
}

export function createDemoState(now: number, seed = DEFAULT_SEED): DemoState {
  const random = createRandom(seed);
  const settings = defaultQueueSettings();
  const branches: Branch[] = DEMO_BRANCHES.map((b) => ({ ...b, demandFactor: Math.round((0.7 + random() * 0.7) * 100) / 100 }));
  const counters: Counter[] = [];
  const staff: StaffMember[] = [];
  const drafts: Draft[] = [];
  const history: HistoryRow[] = [];
  for (const branch of branches) {
    const branchCounters = buildCounters(branch, random);
    staff.push(...buildStaff(branch, branchCounters, random));
    history.push(...buildHistory(branch, now, random));
    drafts.push(...buildToday(branch, branchCounters, settings, now, random));
    counters.push(...branchCounters);
  }
  const lastNumbers: Record<string, number> = {};
  return {
    version: DEMO_STATE_VERSION,
    settings,
    branches,
    counters,
    staff,
    tickets: numberTickets(drafts, lastNumbers),
    lastNumbers,
    history,
  };
}
