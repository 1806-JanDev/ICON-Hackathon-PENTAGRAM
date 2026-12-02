import {
  cancelTicket,
  callNext,
  completeCurrent,
  createDemoState,
  createRandom,
  DEMO_STATE_VERSION,
  joinQueue,
  markNoShow,
  setCounterOpen,
  setCounterService,
  simulateTick,
  ticketsForDevice,
  toBranchDetail,
  toBranchSummary,
  toCounterView,
  toDashboard,
  toForecastView,
  toOverviewRow,
  toRecommendations,
  toStaffTicketView,
  toTicketView,
  transferCurrent,
  waitingTickets,
  type DemoState,
  type Random,
  type Result,
  type ServiceCode,
  type UpdateCounterRequest,
} from '@branchpulse/shared';
import { DataSourceError, type DataSource } from './data-source';
import { newId, newToken } from './ids';

const STORAGE_KEY = 'branchpulse.demo-state';
const MIN_TICK_GAP_MS = 3_000;

export interface LocalDataSourceOptions {
  initialState?: DemoState;
  /** Save to localStorage so tickets survive a refresh. */
  persist?: boolean;
  clock?: () => number;
  random?: Random;
}

/**
 * Runs the whole BranchPulse backend in the browser on synthetic demo data.
 * Used for offline demos and tests, and until the AWS API is deployed.
 */
export class LocalDataSource implements DataSource {
  private state: DemoState;
  private readonly persist: boolean;
  private readonly clock: () => number;
  private readonly random: Random;
  private lastTickAt = 0;

  constructor(options: LocalDataSourceOptions = {}) {
    this.persist = options.persist ?? true;
    this.clock = options.clock ?? Date.now;
    this.random = options.random ?? createRandom(Math.floor(Math.random() * 2 ** 31));
    this.state = options.initialState ?? (this.persist ? load() : null) ?? createDemoState(this.clock());
  }

  /** Current state snapshot, for tests. */
  snapshot(): DemoState {
    return this.state;
  }

  private commit(next: DemoState): void {
    this.state = next;
    if (this.persist) save(next);
  }

  private apply<T>(result: Result<T>): T {
    if (!result.ok) throw new DataSourceError(result.code, result.error);
    this.commit(result.state);
    return result.value;
  }

  private branch(branchId: string) {
    const branch = this.state.branches.find((b) => b.id === branchId);
    if (!branch) throw new DataSourceError('NOT_FOUND', 'Branch not found.');
    return branch;
  }

  private counter(branchId: string, counterId: string) {
    const counter = this.state.counters.find((c) => c.id === counterId && c.branchId === branchId);
    if (!counter) throw new DataSourceError('NOT_FOUND', 'Counter not found.');
    return counter;
  }

  private ticketByToken(token: string) {
    const ticket = this.state.tickets.find((t) => t.token === token);
    if (!ticket) throw new DataSourceError('NOT_FOUND', 'Ticket not found.');
    return ticket;
  }

  private counterView(counterId: string) {
    const counter = this.state.counters.find((c) => c.id === counterId);
    if (!counter) throw new DataSourceError('NOT_FOUND', 'Counter not found.');
    return toCounterView(this.state, counter);
  }

  async listBranches() {
    const now = this.clock();
    return this.state.branches.map((b) => toBranchSummary(this.state, b, now));
  }

  async getBranch(branchId: string) {
    return toBranchDetail(this.state, this.branch(branchId), this.clock());
  }

  async createTicket(branchId: string, service: ServiceCode, deviceId: string) {
    const now = this.clock();
    const ticket = this.apply(
      joinQueue(this.state, { branchId, service, now, id: newId(), token: newToken(), source: 'app', deviceId }),
    );
    return toTicketView(this.state, ticket, now);
  }

  async getTicket(token: string) {
    return toTicketView(this.state, this.ticketByToken(token), this.clock());
  }

  async cancelTicket(token: string, deviceId: string) {
    const ticket = this.ticketByToken(token);
    if (ticket.deviceId !== deviceId) throw new DataSourceError('FORBIDDEN', 'This ticket belongs to another device.');
    const now = this.clock();
    return toTicketView(this.state, this.apply(cancelTicket(this.state, token, now)), now);
  }

  async deviceTickets(deviceId: string) {
    const now = this.clock();
    return ticketsForDevice(this.state, deviceId).map((t) => toTicketView(this.state, t, now));
  }

  async listCounters(branchId: string) {
    this.branch(branchId);
    return this.state.counters.filter((c) => c.branchId === branchId).map((c) => toCounterView(this.state, c));
  }

  async updateCounter(branchId: string, counterId: string, body: UpdateCounterRequest) {
    const counter = this.counter(branchId, counterId);
    if (body.service !== undefined && body.service !== counter.service) {
      this.apply(setCounterService(this.state, counterId, body.service));
    }
    if (body.isOpen !== undefined && body.isOpen !== counter.isOpen) {
      this.apply(setCounterOpen(this.state, counterId, body.isOpen));
    }
    return this.counterView(counterId);
  }

  async callNext(branchId: string, counterId: string) {
    this.counter(branchId, counterId);
    this.apply(callNext(this.state, counterId, this.clock()));
    return this.counterView(counterId);
  }

  async complete(branchId: string, counterId: string) {
    this.counter(branchId, counterId);
    this.apply(completeCurrent(this.state, counterId, this.clock()));
    return this.counterView(counterId);
  }

  async noShow(branchId: string, counterId: string) {
    this.counter(branchId, counterId);
    this.apply(markNoShow(this.state, counterId, this.clock()));
    return this.counterView(counterId);
  }

  async transfer(branchId: string, counterId: string, toService: ServiceCode) {
    this.counter(branchId, counterId);
    const ticket = this.apply(transferCurrent(this.state, counterId, toService));
    return { counter: this.counterView(counterId), ticket: toStaffTicketView(ticket) };
  }

  async queue(branchId: string, service: ServiceCode) {
    this.branch(branchId);
    return waitingTickets(this.state, branchId, service).map(toStaffTicketView);
  }

  async dashboard(branchId: string) {
    this.branch(branchId);
    return toDashboard(this.state, branchId, this.clock());
  }

  async forecast(branchId: string) {
    this.branch(branchId);
    return toForecastView(this.state, branchId, this.clock());
  }

  async recommendations(branchId: string) {
    this.branch(branchId);
    return toRecommendations(this.state, branchId, this.clock());
  }

  async regionOverview() {
    const now = this.clock();
    return this.state.branches.map((b) => toOverviewRow(this.state, b, now));
  }

  async demoReset(seed?: number) {
    const value = seed ?? Math.floor(this.random() * 2 ** 31);
    this.commit(createDemoState(this.clock(), value));
    return { seed: value };
  }

  async simulationTick(speed = 1) {
    const now = this.clock();
    if (now - this.lastTickAt < MIN_TICK_GAP_MS) return { arrivals: 0, called: 0, completed: 0 };
    this.lastTickAt = now;
    const { state, summary } = simulateTick(this.state, this.random, now, speed);
    this.commit(state);
    return summary;
  }
}

function load(): DemoState | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<DemoState>;
    if (parsed.version !== DEMO_STATE_VERSION || !Array.isArray(parsed.tickets) || !Array.isArray(parsed.history)) return null;
    return parsed as DemoState;
  } catch {
    return null;
  }
}

function save(state: DemoState): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Storage full or blocked: the demo keeps working in memory.
  }
}
