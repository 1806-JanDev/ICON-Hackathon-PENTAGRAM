import { describe, expect, it } from 'vitest';
import type { ZodTypeAny } from 'zod';
import * as s from '../src/schemas';

const UUID = '0b8f6c2e-1d3a-4c5b-9e7f-112233445566';
const TOKEN = 'a'.repeat(32);
const ISO = '2026-12-02T11:00:00+08:00';
const pulse = { level: 'busy', totalWaiting: 4, openCounters: 2, maxWaitMinutes: 18, services: [{ service: 'pawning', waiting: 4, openCounters: 1, backupCounters: 1, effectiveCounters: 1.5, estimatedWaitMinutes: 18, level: 'busy' }] };
const branch = { id: 'ceb-06', name: 'Demo Branch', city: 'Cebu City', regionId: 'central-visayas', opensAt: '08:00', closesAt: '18:00', services: ['pawning'], pulse };
const staffTicket = { id: 't1', displayNumber: 'P-001', service: 'pawning', status: 'serving', source: 'app', createdAt: ISO, calledAt: ISO };
const counterView = { id: 'ceb-06-c1', label: 'Counter 1', staffId: 'ceb-06-s1', staffLabel: 'Teller Alpha', service: 'pawning', capabilities: ['pawning', 'bills-payment'], isOpen: true, current: staffTicket };
const ticketView = {
  token: TOKEN, branchId: 'ceb-06', branchName: 'Demo Branch', branchAddress: '1 Sample St', service: 'pawning', displayNumber: 'P-024',
  status: 'waiting', source: 'app', createdAt: ISO, calledAt: null, completedAt: null, position: 3, estimatedWaitMinutes: 18, counterLabel: null,
};

const forecast = {
  generatedAt: ISO, intervalMinutes: 60, confidence: 'normal', disclaimer: 'Synthetic demo data.',
  services: [{
    service: 'pawning', confidence: 'normal', now: { waiting: 2, estimatedWaitMinutes: 9, avgServiceMinutes: 9 },
    totals: { expectedArrivals: 7.5, workloadMinutes: 85.5, peakUtilization: 0.6, peakStart: '12:00' },
    basis: {
      arrivalSource: 'branch-history', historyDays: 28, sameWeekdayWeight: 3, todayExpected: 16, todayActual: 18, todayRatio: 1.13,
      serviceMinutes: 9, serviceMinutesSource: 'network', primaryCounters: 1, backupCounters: 1, effectiveCounters: 1.5, startQueue: 2,
    },
    explanation: ['Arrivals: ...'],
    intervals: [{ start: '12:00', expectedArrivals: 7.5, projectedQueue: 2, projectedWaitMinutes: 12, workloadMinutes: 85.5, utilization: 0.6, load: 'normal', countersNeeded: 2 }],
  }],
};

const recommendation = {
  id: 'open-counter:pawning:ceb-06-c4', priority: 1, kind: 'open-counter', message: 'Open Counter 4 for Pawning with Floater Foxtrot.',
  service: 'pawning', counterId: 'ceb-06-c4', staffId: 'ceb-06-s6', canApprove: true, reasons: ['Pawning: 5 waiting.'],
  need: { waiting: 5, waitMinutes: 45, effectiveCounters: 1, requiredCounters: 3, gap: 2 },
  impact: { target: { service: 'pawning', waitBefore: 45, waitAfter: 23, utilizationBefore: null, utilizationAfter: null }, donor: null },
};

/** [name, schema, valid example, invalid example]. Each also gets an unknown-field check. */
const cases: Array<[string, ZodTypeAny, Record<string, unknown>, Record<string, unknown>]> = [
  ['listBranches query', s.ListBranchesQuerySchema, { region: 'ncr' }, { region: 'mars' }],
  ['branch params', s.BranchParamsSchema, { branchId: 'ceb-06' }, { branchId: 'CEB 06!' }],
  ['counter params', s.CounterParamsSchema, { branchId: 'ceb-06', counterId: 'ceb-06-c1' }, { branchId: 'ceb-06', counterId: '' }],
  ['queue params', s.QueueParamsSchema, { branchId: 'ceb-06', service: 'pawning' }, { branchId: 'ceb-06', service: 'loans' }],
  ['ticket params', s.TicketParamsSchema, { token: TOKEN }, { token: '123' }],
  ['device params', s.DeviceParamsSchema, { deviceId: UUID }, { deviceId: 'not-a-uuid' }],
  ['createTicket body', s.CreateTicketRequestSchema, { service: 'pawning', deviceId: UUID }, { service: 'pawning' }],
  ['cancelTicket body', s.CancelTicketRequestSchema, { deviceId: UUID }, { deviceId: 5 }],
  ['updateCounter body', s.UpdateCounterRequestSchema, { isOpen: false }, {}],
  ['transfer body', s.TransferRequestSchema, { toService: 'bills-payment' }, { toService: 'cash' }],
  ['demoReset body', s.DemoResetRequestSchema, { seed: 42 }, { seed: -1 }],
  ['simulationTick body', s.SimulationTickRequestSchema, { speed: 2 }, { speed: 9 }],
  ['updateCounter capabilities', s.UpdateCounterRequestSchema, { capabilities: ['pawning', 'bills-payment'] }, { capabilities: [] }],
  ['ticketStatus params', s.TicketStatusParamsSchema, { branchId: 'ceb-06', ticketId: 't-1' }, { branchId: 'ceb-06', ticketId: 'a b' }],
  ['updateTicketStatus body', s.UpdateTicketStatusRequestSchema, { status: 'served' }, { status: 'serving' }],
  ['updateServiceSettings body', s.UpdateServiceSettingsRequestSchema, { serviceMinutes: { pawning: 10, 'bills-payment': null } }, { serviceMinutes: { pawning: 0 } }],
  ['ServiceSettings', s.ServiceSettingsSchema,
    { branchId: 'ceb-06', services: [{ service: 'pawning', minutes: 10, source: 'branch', networkMinutes: 9 }] },
    { branchId: 'ceb-06', services: [{ service: 'pawning', minutes: 10, source: 'region', networkMinutes: 9 }] }],
  ['BranchSummary', s.BranchSummarySchema, branch, { ...branch, services: [] }],
  ['BranchDetail', s.BranchDetailSchema, { ...branch, address: '1 Sample St' }, branch],
  ['TicketView', s.TicketViewSchema, ticketView, { ...ticketView, displayNumber: 'P24' }],
  ['CounterView', s.CounterViewSchema, counterView, { ...counterView, isOpen: 'yes' }],
  ['TransferResponse', s.TransferResponseSchema, { counter: counterView, ticket: staffTicket }, { counter: counterView }],
  ['StaffMe', s.StaffMeSchema, { role: 'teller', branchId: 'ceb-06' }, { role: 'admin' }],
  ['Dashboard', s.DashboardSchema,
    { pulse, today: { servedToday: 3, noShowsToday: 0, avgWaitMinutes: 5, avgServiceMinutes: 4, hourly: [{ hour: 9, served: 3, arrivals: 4 }] }, counters: [counterView] },
    { pulse, today: { servedToday: -1, noShowsToday: 0, avgWaitMinutes: null, avgServiceMinutes: null, hourly: [] }, counters: [] }],
  ['Forecast', s.ForecastSchema, forecast, { ...forecast, intervalMinutes: 45 }],
  ['forecast query', s.ForecastQuerySchema, { interval: '30' }, { interval: '20' }],
  ['Recommendation', s.RecommendationSchema, recommendation, { ...recommendation, kind: 'auto-assign' }],
  ['recommendation params', s.RecommendationParamsSchema, { branchId: 'ceb-06', recommendationId: 'open-counter:pawning:ceb-06-c4' }, { branchId: 'ceb-06', recommendationId: 'DROP TABLE' }],
  ['StaffView', s.StaffViewSchema, { id: 's1', label: 'Teller Golf (new)', qualifications: null, status: 'available', counterLabel: null }, { id: 's1', label: 'x', qualifications: null, status: 'asleep', counterLabel: null }],
  ['OverviewRow', s.OverviewRowSchema,
    { branchId: 'ceb-06', name: 'Demo', city: 'Cebu', regionId: 'central-visayas', level: 'calm', totalWaiting: 1, maxWaitMinutes: 3, openCounters: 3, servedToday: 40 },
    { branchId: 'ceb-06', name: 'Demo', city: 'Cebu', regionId: 'central-visayas', level: 'calm', totalWaiting: 1.5, maxWaitMinutes: 3, openCounters: 3, servedToday: 40 }],
  ['ErrorEnvelope', s.ErrorEnvelopeSchema,
    { error: { code: 'QUEUE_EMPTY', message: 'No one is waiting.', requestId: 'req-1' } },
    { error: { code: 'TEAPOT', message: 'x', requestId: 'r' } }],
];

describe.each(cases)('%s schema', (_name, schema, valid, invalid) => {
  it('accepts a valid example', () => expect(schema.safeParse(valid).success).toBe(true));
  it('rejects an invalid example', () => expect(schema.safeParse(invalid).success).toBe(false));
  it('rejects unknown fields', () => expect(schema.safeParse({ ...valid, extra: 1 }).success).toBe(false));
});

describe('API_ROUTES', () => {
  it('covers every route in design.md section 5', () => {
    expect(Object.keys(s.API_ROUTES)).toHaveLength(27);
  });

  it('wraps data in an envelope', () => {
    expect(s.dataEnvelope(s.StaffMeSchema).safeParse({ data: { role: 'area-manager', regionIds: ['ncr'] } }).success).toBe(true);
  });
});
