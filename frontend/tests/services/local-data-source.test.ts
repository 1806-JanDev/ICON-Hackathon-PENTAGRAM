import { describe, expect, it } from 'vitest';
import { createRandom, type StaffActor } from '@branchpulse/shared';
import { DataSourceError } from '@/services/data-source';
import { LocalDataSource } from '@/services/local-data-source';
import { counter, emptyState } from '../fixtures';

const DEVICE = '0b8f6c2e-1d3a-4c5b-9e7f-112233445566';
const OTHER = '9b8f6c2e-1d3a-4c5b-9e7f-112233445566';

function source(clock = () => 1_000_000) {
  return new LocalDataSource({ initialState: emptyState(), persist: false, clock, random: createRandom(1) });
}

describe('LocalDataSource', () => {
  it('returns API-shaped ticket views without device ids', async () => {
    const s = source();
    const ticket = await s.createTicket('b1', 'pawning', DEVICE);
    expect(ticket).toMatchObject({ displayNumber: 'P-001', status: 'waiting', position: 1 });
    expect(JSON.stringify(ticket)).not.toContain(DEVICE);
    expect(await s.deviceTickets(DEVICE)).toHaveLength(1);
    expect(await s.deviceTickets(OTHER)).toHaveLength(0);
  });

  it('throws coded errors', async () => {
    const s = source();
    await expect(s.callNext('b1', 'c1')).rejects.toMatchObject({ code: 'QUEUE_EMPTY' });
    await expect(s.getBranch('nope')).rejects.toBeInstanceOf(DataSourceError);
    await expect(s.callNext('other-branch', 'c1')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('only lets the creating device cancel a ticket', async () => {
    const s = source();
    const t = await s.createTicket('b1', 'pawning', DEVICE);
    await expect(s.cancelTicket(t.token, OTHER)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect((await s.cancelTicket(t.token, DEVICE)).status).toBe('cancelled');
  });

  it('applies open and service changes together', async () => {
    const s = source();
    const c = await s.updateCounter('b1', 'c1', { isOpen: false, service: 'bills-payment' });
    expect(c).toMatchObject({ isOpen: false, service: 'bills-payment' });
  });

  it('ignores simulation ticks closer than 3 seconds apart', async () => {
    let now = 10_000_000;
    const s = source(() => now);
    await s.simulationTick();
    const before = s.snapshot();
    now += 1_000;
    expect(await s.simulationTick()).toEqual({ arrivals: 0, called: 0, completed: 0 });
    expect(s.snapshot()).toBe(before);
  });

  it('resets demo data with a seed', async () => {
    const s = source();
    expect(await s.demoReset(42)).toEqual({ seed: 42 });
    expect(s.snapshot().branches).toHaveLength(8);
  });
});

describe('LocalDataSource staff queue operations', () => {
  it('returns the service-aware counter queue', async () => {
    const s = new LocalDataSource({
      initialState: emptyState([counter({ capabilities: ['pawning', 'bills-payment'] })]),
      persist: false,
      clock: () => 1_000_000,
    });
    await s.createTicket('b1', 'bills-payment', DEVICE);
    await s.createTicket('b1', 'pawning', '0b8f6c2e-1d3a-4c5b-9e7f-998877665544'); // a second customer
    expect((await s.counterQueue('b1', 'c1')).map((t) => t.displayNumber)).toEqual(['P-001', 'B-001']);
  });

  it('updates capabilities, keeping the primary service', async () => {
    const c = await source().updateCounter('b1', 'c1', { capabilities: ['pawning', 'bills-payment'] });
    expect(c).toMatchObject({ service: 'pawning', capabilities: ['pawning', 'bills-payment'] });
  });

  it('leaves the counter unchanged when part of an update fails', async () => {
    const s = source();
    await expect(s.updateCounter('b1', 'c1', { isOpen: false, capabilities: ['insurance'] })).rejects.toMatchObject({ code: 'SERVICE_NOT_OFFERED' });
    expect((await s.listCounters('b1'))[0]).toMatchObject({ isOpen: true, capabilities: ['pawning'] });
  });

  it('lets staff change a ticket status through the allowed transitions', async () => {
    const s = source();
    await s.createTicket('b1', 'pawning', DEVICE);
    const [waiting] = await s.counterQueue('b1', 'c1');
    await s.callNext('b1', 'c1');
    expect(await s.updateTicketStatus('b1', waiting!.id, { status: 'waiting' })).toMatchObject({ status: 'waiting' });
    expect(await s.updateTicketStatus('b1', waiting!.id, { status: 'cancelled' })).toMatchObject({ status: 'cancelled' });
    await expect(s.updateTicketStatus('b1', waiting!.id, { status: 'served' })).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(s.updateTicketStatus('other', waiting!.id, { status: 'served' })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('saves branch service times and falls back to the network default', async () => {
    const s = source();
    expect((await s.updateServiceSettings('b1', { serviceMinutes: { pawning: 12 } })).services[0]).toMatchObject({
      service: 'pawning',
      minutes: 12,
      source: 'branch',
    });
    const reset = await s.updateServiceSettings('b1', { serviceMinutes: { pawning: null } });
    expect(reset.services[0]).toMatchObject({ minutes: 9, source: 'network' });
  });

  it('enforces role and branch scope on staff changes', async () => {
    const asRole = (actor: StaffActor) =>
      new LocalDataSource({ initialState: emptyState(), persist: false, clock: () => 1_000_000, actor });
    const teller = asRole({ role: 'teller', branchId: 'b1' });
    await expect(teller.updateServiceSettings('b1', { serviceMinutes: { pawning: 5 } })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect((await teller.updateCounter('b1', 'c1', { isOpen: false })).isOpen).toBe(false);
    const otherBranch = asRole({ role: 'teller', branchId: 'b2' });
    await expect(otherBranch.updateCounter('b1', 'c1', { isOpen: false })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    const area = asRole({ role: 'area-manager', regionIds: ['ncr'] });
    await expect(area.callNext('b1', 'c1')).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});

describe('LocalDataSource recommendations', () => {
  function busyBranch(actor?: StaffActor) {
    const state = emptyState([counter({ id: 'c1' }), counter({ id: 'c2', label: 'Counter 2', isOpen: false })]);
    state.staff = [{ id: 's1', branchId: 'b1', label: 'Floater', qualifications: ['pawning'], onBreak: false }];
    return new LocalDataSource({ initialState: state, persist: false, clock: () => 1_000_000, actor });
  }

  it('lets a branch manager approve, and only then changes the counter', async () => {
    const s = busyBranch();
    for (let i = 0; i < 5; i += 1) await s.createTicket('b1', 'pawning', `0b8f6c2e-1d3a-4c5b-9e7f-11223344556${i}`);
    const [rec] = await s.recommendations('b1');
    expect(rec).toMatchObject({ kind: 'open-counter', canApprove: true });
    expect((await s.listCounters('b1'))[1]?.isOpen).toBe(false);
    const { counter: c } = await s.approveRecommendation('b1', rec!.id);
    expect(c).toMatchObject({ isOpen: true, staffLabel: 'Floater', service: 'pawning' });
  });

  it('does not let a teller approve', async () => {
    const s = busyBranch({ role: 'teller', branchId: 'b1' });
    for (let i = 0; i < 5; i += 1) await s.createTicket('b1', 'pawning', `0b8f6c2e-1d3a-4c5b-9e7f-11223344556${i}`);
    const [rec] = await s.recommendations('b1');
    expect(rec?.canApprove).toBe(false);
    await expect(s.approveRecommendation('b1', rec!.id)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('lists staff with unknown training marked as null', async () => {
    const s = busyBranch();
    expect(await s.listStaff('b1')).toEqual([{ id: 's1', label: 'Floater', qualifications: ['pawning'], status: 'available', counterLabel: null }]);
  });
});

describe('LocalDataSource what-if simulator', () => {
  function branch(actor?: StaffActor) {
    const state = emptyState([counter({ id: 'c1', staffId: 's1' }), counter({ id: 'c2', label: 'Counter 2', isOpen: false })]);
    state.staff = [
      { id: 's1', branchId: 'b1', label: 'Teller One', qualifications: ['pawning'], onBreak: false },
      { id: 's2', branchId: 'b1', label: 'Teller Two', qualifications: ['bills-payment'], onBreak: false },
    ];
    return new LocalDataSource({ initialState: state, persist: false, clock: () => new Date(2026, 11, 2, 9, 0).getTime(), actor });
  }
  const plan = (staffId: string) => [
    { counterId: 'c1', isOpen: true, service: 'pawning' as const, capabilities: ['pawning' as const], staffId: 's1' },
    { counterId: 'c2', isOpen: true, service: 'pawning' as const, capabilities: ['pawning' as const], staffId },
  ];

  it('compares the plans without changing the branch', async () => {
    const s = branch();
    for (let i = 0; i < 6; i += 1) await s.createTicket('b1', 'pawning', `0b8f6c2e-1d3a-4c5b-9e7f-11223344556${i}`);
    const r = await s.whatIf('b1', { horizonMinutes: 60, scenarioB: [plan('x')[0]!, { ...plan('x')[1]!, staffId: 's3' }] }).catch((e: unknown) => e);
    expect(r).toMatchObject({ code: 'VALIDATION_FAILED' }); // unknown staff member
    const result = await s.whatIf('b1', { horizonMinutes: 60, scenarioB: [plan('x')[0]!, { ...plan('x')[1]!, isOpen: false, staffId: null }] });
    expect(result).toMatchObject({ runs: 30, alreadyWaiting: 6, changes: [] });
    expect(result.b.metrics).toEqual(result.a.metrics);
    expect((await s.listCounters('b1'))[1]?.isOpen).toBe(false);
  });

  it('refuses untrained staff and non-managers', async () => {
    await expect(branch().whatIf('b1', { scenarioB: plan('s2') })).rejects.toMatchObject({ code: 'NOT_QUALIFIED' });
    await expect(branch({ role: 'teller', branchId: 'b1' }).whatIf('b1', { scenarioB: plan('s1') })).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});
