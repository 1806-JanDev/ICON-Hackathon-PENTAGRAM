import { describe, expect, it } from 'vitest';
import { createRandom } from '@branchpulse/shared';
import { DataSourceError } from '@/services/data-source';
import { LocalDataSource } from '@/services/local-data-source';
import { emptyState } from '../fixtures';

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
