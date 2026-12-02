import {
  approveRecommendation,
  asStaff,
  authorize,
  can,
  cancelTicket,
  callNext,
  counterQueue,
  completeCurrent,
  createDemoState,
  createRandom,
  DEMO_STATE_VERSION,
  joinQueue,
  markNoShow,
  setCounterCapabilities,
  setCounterOpen,
  setCounterService,
  simulateWhatIf,
  simulateTick,
  ticketsForDevice,
  toBranchDetail,
  toBranchSummary,
  toCounterView,
  toDashboard,
  toForecastView,
  toOverviewRow,
  toRecommendations,
  toRecommendationView,
  toServiceSettings,
  toStaffTicketView,
  toStaffViews,
  toTicketView,
  toWhatIfView,
  transferCurrent,
  updateBranchServiceMinutes,
  updateTicketStatus,
  waitingTickets,
  type DemoState,
  type IntervalMinutes,
  type Random,
  type Result,
  type ServiceCode,
  type StaffActor,
  type StaffPermission,
  type UpdateCounterRequest,
  type UpdateServiceSettingsRequest,
  type UpdateTicketStatusRequest,
  type WhatIfRequest,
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
  /**
   * The signed-in staff member. Without one, staff calls act as a demo branch
   * manager of the branch being changed; real sign-in arrives with Cognito
   * (tasks.md, task 23). Either way every staff change is authorized by the
   * shared domain rules, as the Lambda handlers will do.
   */
  actor?: StaffActor;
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
  private readonly actor: StaffActor | undefined;

  constructor(options: LocalDataSourceOptions = {}) {
    this.persist = options.persist ?? true;
    this.clock = options.clock ?? Date.now;
    this.random = options.random ?? createRandom(Math.floor(Math.random() * 2 ** 31));
    this.actor = options.actor;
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

  /** Runs a staff change only if the actor may make it at this branch. */
  private asStaff<T>(branchId: string, permission: StaffPermission, operation: (state: DemoState) => Result<T>): T {
    return this.apply(asStaff(this.state, this.actorFor(branchId), permission, branchId, operation));
  }

  private actorFor(branchId: string): StaffActor {
    return this.actor ?? { role: 'branch-manager', branchId };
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

  /** Applies every requested change at once, so a failure leaves the counter unchanged. */
  async updateCounter(branchId: string, counterId: string, body: UpdateCounterRequest) {
    const counter = this.counter(branchId, counterId);
    this.asStaff(branchId, 'counter:configure', (start) => {
      let result: Result<unknown> = { ok: true, state: start, value: null };
      const step = (change: (s: DemoState) => Result<unknown>) => {
        if (result.ok) result = change(result.state);
      };
      if (body.capabilities !== undefined) step((s) => setCounterCapabilities(s, counterId, body.capabilities ?? []));
      if (body.service !== undefined && body.service !== counter.service) step((s) => setCounterService(s, counterId, body.service ?? counter.service));
      if (body.isOpen !== undefined && body.isOpen !== counter.isOpen) step((s) => setCounterOpen(s, counterId, body.isOpen ?? counter.isOpen));
      return result;
    });
    return this.counterView(counterId);
  }

  async callNext(branchId: string, counterId: string) {
    this.counter(branchId, counterId);
    this.asStaff(branchId, 'counter:operate', (s) => callNext(s, counterId, this.clock()));
    return this.counterView(counterId);
  }

  async complete(branchId: string, counterId: string) {
    this.counter(branchId, counterId);
    this.asStaff(branchId, 'counter:operate', (s) => completeCurrent(s, counterId, this.clock()));
    return this.counterView(counterId);
  }

  async noShow(branchId: string, counterId: string) {
    this.counter(branchId, counterId);
    this.asStaff(branchId, 'counter:operate', (s) => markNoShow(s, counterId, this.clock()));
    return this.counterView(counterId);
  }

  async transfer(branchId: string, counterId: string, toService: ServiceCode) {
    this.counter(branchId, counterId);
    const ticket = this.asStaff(branchId, 'counter:operate', (s) => transferCurrent(s, counterId, toService));
    return { counter: this.counterView(counterId), ticket: toStaffTicketView(ticket) };
  }

  async counterQueue(branchId: string, counterId: string) {
    return counterQueue(this.state, this.counter(branchId, counterId)).map(toStaffTicketView);
  }

  async updateTicketStatus(branchId: string, ticketId: string, body: UpdateTicketStatusRequest) {
    const exists = this.state.tickets.some((t) => t.id === ticketId && t.branchId === branchId);
    if (!exists) throw new DataSourceError('NOT_FOUND', 'Ticket not found.');
    const ticket = this.asStaff(branchId, 'ticket:update', (s) => updateTicketStatus(s, ticketId, body.status, this.clock()));
    return toStaffTicketView(ticket);
  }

  async getServiceSettings(branchId: string) {
    return toServiceSettings(this.state, this.branch(branchId));
  }

  async updateServiceSettings(branchId: string, body: UpdateServiceSettingsRequest) {
    this.asStaff(branchId, 'settings:update', (s) => updateBranchServiceMinutes(s, branchId, body.serviceMinutes));
    return toServiceSettings(this.state, this.branch(branchId));
  }

  async queue(branchId: string, service: ServiceCode) {
    this.branch(branchId);
    return waitingTickets(this.state, branchId, service).map(toStaffTicketView);
  }

  async dashboard(branchId: string) {
    this.branch(branchId);
    return toDashboard(this.state, branchId, this.clock());
  }

  async forecast(branchId: string, intervalMinutes: IntervalMinutes = 60) {
    this.branch(branchId);
    return toForecastView(this.state, branchId, this.clock(), intervalMinutes);
  }

  async recommendations(branchId: string) {
    this.branch(branchId);
    return toRecommendations(this.state, branchId, this.clock(), can(this.actorFor(branchId), 'recommendation:approve'));
  }

  async approveRecommendation(branchId: string, recommendationId: string) {
    this.branch(branchId);
    const { recommendation, counter } = this.asStaff(branchId, 'recommendation:approve', (s) =>
      approveRecommendation(s, branchId, recommendationId, this.clock()),
    );
    return { recommendation: toRecommendationView(recommendation, true), counter: toCounterView(this.state, counter) };
  }

  async listStaff(branchId: string) {
    this.branch(branchId);
    return toStaffViews(this.state, branchId);
  }

  async whatIf(branchId: string, body: WhatIfRequest) {
    const branch = this.branch(branchId);
    const denied = authorize(this.actorFor(branchId), 'whatif:run', branch);
    if (denied) throw new DataSourceError(denied.code, denied.error);
    // Read-only: the simulation never changes the branch.
    const result = simulateWhatIf(this.state, branchId, body.scenarioB, this.clock(), { horizonMinutes: body.horizonMinutes });
    if (!result.ok) throw new DataSourceError(result.code, result.error);
    return toWhatIfView(result.value);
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
