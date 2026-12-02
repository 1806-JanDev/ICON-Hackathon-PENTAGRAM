import { z } from 'zod';

/**
 * API contract (design.md section 5). Every request and response shape is a
 * zod schema; TypeScript types are derived with z.infer so the frontend and
 * Lambdas can never drift apart. Objects are strict: unknown fields are
 * rejected (SR-8).
 */

// ---------- Primitives ----------

export const ServiceCodeSchema = z.enum(['pawning', 'remittance-send', 'remittance-receive', 'bills-payment', 'insurance']);
export const RegionIdSchema = z.enum(['ncr', 'central-luzon', 'central-visayas', 'davao']);
export const TicketStatusSchema = z.enum(['waiting', 'serving', 'served', 'no-show', 'cancelled']);
export const TicketSourceSchema = z.enum(['app', 'walk-in']);
export const PulseLevelSchema = z.enum(['calm', 'busy', 'crowded', 'closed']);
export const StaffRoleSchema = z.enum(['teller', 'branch-manager', 'area-manager']);

export const BranchIdSchema = z.string().regex(/^[a-z0-9-]{2,40}$/, 'Invalid branch id');
export const CounterIdSchema = z.string().regex(/^[a-z0-9-]{2,60}$/, 'Invalid counter id');
export const TicketTokenSchema = z.string().regex(/^[a-f0-9]{32}$/, 'Invalid ticket token');
export const DeviceIdSchema = z.string().uuid();
const IsoDateTime = z.string().datetime({ offset: true });
const Minutes = z.number().nonnegative();
const Count = z.number().int().nonnegative();
const Hour = z.number().int().min(0).max(23);

// ---------- Path and query parameters ----------

export const BranchParamsSchema = z.object({ branchId: BranchIdSchema }).strict();
export const CounterParamsSchema = z.object({ branchId: BranchIdSchema, counterId: CounterIdSchema }).strict();
export const QueueParamsSchema = z.object({ branchId: BranchIdSchema, service: ServiceCodeSchema }).strict();
export const TicketParamsSchema = z.object({ token: TicketTokenSchema }).strict();
export const DeviceParamsSchema = z.object({ deviceId: DeviceIdSchema }).strict();
export const ListBranchesQuerySchema = z
  .object({ region: RegionIdSchema.optional(), service: ServiceCodeSchema.optional() })
  .strict();

// ---------- Request bodies ----------

export const CreateTicketRequestSchema = z.object({ service: ServiceCodeSchema, deviceId: DeviceIdSchema }).strict();
export const CancelTicketRequestSchema = z.object({ deviceId: DeviceIdSchema }).strict();
export const UpdateCounterRequestSchema = z
  .object({
    isOpen: z.boolean().optional(),
    /** Primary service. */
    service: ServiceCodeSchema.optional(),
    /** Every service the counter can handle. */
    capabilities: z.array(ServiceCodeSchema).min(1).max(5).optional(),
  })
  .strict()
  .refine((v) => v.isOpen !== undefined || v.service !== undefined || v.capabilities !== undefined, {
    message: 'Provide isOpen, service or capabilities',
  });
export const TicketIdSchema = z.string().regex(/^[A-Za-z0-9-]{1,64}$/, 'Invalid ticket id');
export const TicketStatusParamsSchema = z.object({ branchId: BranchIdSchema, ticketId: TicketIdSchema }).strict();
export const UpdateTicketStatusRequestSchema = z
  .object({ status: z.enum(['cancelled', 'served', 'no-show', 'waiting']) })
  .strict();
export const ServiceMinutesSchema = z.number().min(1).max(120);
export const UpdateServiceSettingsRequestSchema = z
  .object({ serviceMinutes: z.record(ServiceCodeSchema, ServiceMinutesSchema.nullable()) })
  .strict()
  .refine((v) => Object.keys(v.serviceMinutes).length > 0, { message: 'Provide at least one service' });
export const TransferRequestSchema = z.object({ toService: ServiceCodeSchema }).strict();
export const DemoResetRequestSchema = z.object({ seed: z.number().int().min(0).max(2 ** 31 - 1).optional() }).strict();
export const SimulationTickRequestSchema = z.object({ speed: z.number().int().min(1).max(5).optional() }).strict();

// ---------- Response payloads ----------

export const ServicePulseSchema = z
  .object({
    service: ServiceCodeSchema,
    waiting: Count,
    openCounters: Count,
    backupCounters: Count,
    effectiveCounters: z.number().nonnegative(),
    estimatedWaitMinutes: Minutes.nullable(),
    level: PulseLevelSchema,
  })
  .strict();

export const BranchPulseSchema = z
  .object({
    level: PulseLevelSchema,
    totalWaiting: Count,
    openCounters: Count,
    maxWaitMinutes: Minutes.nullable(),
    services: z.array(ServicePulseSchema),
  })
  .strict();

export const BranchSummarySchema = z
  .object({
    id: BranchIdSchema,
    name: z.string().min(1).max(80),
    city: z.string().min(1).max(60),
    regionId: RegionIdSchema,
    opensAt: z.string().regex(/^\d{2}:\d{2}$/),
    closesAt: z.string().regex(/^\d{2}:\d{2}$/),
    services: z.array(ServiceCodeSchema).min(1),
    pulse: BranchPulseSchema,
  })
  .strict();

export const BranchDetailSchema = BranchSummarySchema.extend({ address: z.string().min(1).max(120) }).strict();

/** Customer-facing ticket. Never contains deviceId or the internal ticket id (SR-3, SR-10). */
export const TicketViewSchema = z
  .object({
    token: TicketTokenSchema,
    branchId: BranchIdSchema,
    branchName: z.string(),
    branchAddress: z.string(),
    service: ServiceCodeSchema,
    displayNumber: z.string().regex(/^[A-Z]-\d{3,}$/),
    status: TicketStatusSchema,
    source: TicketSourceSchema,
    createdAt: IsoDateTime,
    calledAt: IsoDateTime.nullable(),
    completedAt: IsoDateTime.nullable(),
    position: z.number().int().positive().nullable(),
    estimatedWaitMinutes: Minutes.nullable(),
    counterLabel: z.string().nullable(),
  })
  .strict();

export const StaffTicketViewSchema = z
  .object({
    id: z.string().min(1),
    displayNumber: z.string(),
    service: ServiceCodeSchema,
    status: TicketStatusSchema,
    source: TicketSourceSchema,
    createdAt: IsoDateTime,
    calledAt: IsoDateTime.nullable(),
  })
  .strict();

export const CounterViewSchema = z
  .object({
    id: CounterIdSchema,
    label: z.string(),
    staffId: z.string().nullable(),
    staffLabel: z.string(),
    service: ServiceCodeSchema,
    capabilities: z.array(ServiceCodeSchema).min(1),
    isOpen: z.boolean(),
    current: StaffTicketViewSchema.nullable(),
  })
  .strict();

export const TransferResponseSchema = z.object({ counter: CounterViewSchema, ticket: StaffTicketViewSchema }).strict();

export const StaffMeSchema = z
  .object({
    role: StaffRoleSchema,
    branchId: BranchIdSchema.optional(),
    regionIds: z.array(RegionIdSchema).optional(),
  })
  .strict();

export const DashboardSchema = z
  .object({
    pulse: BranchPulseSchema,
    today: z
      .object({
        servedToday: Count,
        noShowsToday: Count,
        avgWaitMinutes: Minutes.nullable(),
        avgServiceMinutes: Minutes.nullable(),
        hourly: z.array(z.object({ hour: Hour, served: Count, arrivals: Count }).strict()),
      })
      .strict(),
    counters: z.array(CounterViewSchema),
  })
  .strict();

const ClockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Expected HH:MM');
export const IntervalMinutesSchema = z.union([z.literal(15), z.literal(30), z.literal(60)]);
export const LoadLevelSchema = z.enum(['idle', 'low', 'normal', 'busy', 'overloaded', 'unstaffed']);
const Ratio = z.number().nonnegative();

/** Query string for the prediction engine; the interval arrives as text. */
export const ForecastQuerySchema = z
  .object({ interval: z.coerce.number().pipe(IntervalMinutesSchema).optional() })
  .strict();

export const PredictedIntervalSchema = z
  .object({
    start: ClockTime,
    expectedArrivals: Ratio,
    projectedQueue: Count,
    projectedWaitMinutes: Minutes.nullable(),
    workloadMinutes: Minutes,
    utilization: Ratio.nullable(),
    load: LoadLevelSchema,
    countersNeeded: Count,
  })
  .strict();

export const ServicePredictionSchema = z
  .object({
    service: ServiceCodeSchema,
    confidence: z.enum(['normal', 'low']),
    now: z.object({ waiting: Count, estimatedWaitMinutes: Minutes.nullable(), avgServiceMinutes: Minutes }).strict(),
    totals: z
      .object({ expectedArrivals: Ratio, workloadMinutes: Minutes, peakUtilization: Ratio.nullable(), peakStart: ClockTime.nullable() })
      .strict(),
    basis: z
      .object({
        arrivalSource: z.enum(['branch-history', 'network-history']),
        historyDays: Count,
        sameWeekdayWeight: Ratio,
        todayExpected: Ratio,
        todayActual: Count,
        todayRatio: Ratio,
        serviceMinutes: Minutes,
        serviceMinutesSource: z.enum(['branch', 'network']),
        primaryCounters: Count,
        backupCounters: Count,
        effectiveCounters: Ratio,
        startQueue: Count,
      })
      .strict(),
    explanation: z.array(z.string()),
    intervals: z.array(PredictedIntervalSchema),
  })
  .strict();

/** Prediction engine output (docs/prediction-engine.md). */
export const ForecastSchema = z
  .object({
    generatedAt: IsoDateTime,
    intervalMinutes: IntervalMinutesSchema,
    confidence: z.enum(['normal', 'low']),
    disclaimer: z.string().min(1),
    services: z.array(ServicePredictionSchema),
  })
  .strict();

const CapacityEffectSchema = z
  .object({
    service: ServiceCodeSchema,
    waitBefore: Minutes.nullable(),
    waitAfter: Minutes.nullable(),
    utilizationBefore: z.number().nonnegative().nullable(),
    utilizationAfter: z.number().nonnegative().nullable(),
  })
  .strict();

export const RecommendationIdSchema = z.string().regex(/^[a-z-]+:[a-z-]+(:[a-z0-9-]+)?$/, 'Invalid recommendation id');

export const RecommendationSchema = z
  .object({
    id: RecommendationIdSchema,
    priority: z.union([z.literal(1), z.literal(2), z.literal(3)]),
    kind: z.enum(['open-counter', 'add-capability', 'reassign-counter', 'call-in-staff']),
    message: z.string().min(1),
    service: ServiceCodeSchema,
    counterId: CounterIdSchema.optional(),
    staffId: z.string().optional(),
    /** Only branch managers can approve; advice-only items cannot be approved. */
    canApprove: z.boolean(),
    reasons: z.array(z.string()).min(1),
    need: z
      .object({
        waiting: Count,
        waitMinutes: Minutes.nullable(),
        effectiveCounters: z.number().nonnegative(),
        requiredCounters: Count,
        gap: z.number(),
      })
      .strict(),
    impact: z.object({ target: CapacityEffectSchema, donor: CapacityEffectSchema.nullable() }).strict().nullable(),
  })
  .strict();

export const RecommendationParamsSchema = z.object({ branchId: BranchIdSchema, recommendationId: RecommendationIdSchema }).strict();

export const StaffViewSchema = z
  .object({
    id: z.string(),
    label: z.string(),
    /** null: training not recorded; never recommended for any service. */
    qualifications: z.array(ServiceCodeSchema).nullable(),
    status: z.enum(['on-counter', 'available', 'on-break']),
    counterLabel: z.string().nullable(),
  })
  .strict();

// ---------- What-if simulator (D13) ----------

export const CounterPlanSchema = z
  .object({
    counterId: CounterIdSchema,
    isOpen: z.boolean(),
    service: ServiceCodeSchema,
    capabilities: z.array(ServiceCodeSchema).min(1).max(5),
    staffId: z.string().regex(/^[a-z0-9-]{1,60}$/, 'Invalid staff id').nullable(),
  })
  .strict();

export const WhatIfRequestSchema = z
  .object({
    horizonMinutes: z.union([z.literal(60), z.literal(120), z.literal(180)]).optional(),
    scenarioB: z.array(CounterPlanSchema).min(1).max(20),
  })
  .strict();

const ServiceMinutesMap = z.record(ServiceCodeSchema, z.number().nonnegative());

const ScenarioResultSchema = z
  .object({
    metrics: z
      .object({
        avgWaitMinutes: Minutes,
        p90WaitMinutes: Minutes,
        maxWaitMinutes: Minutes,
        clearanceMinutes: Minutes.nullable(),
        servedInHorizon: z.number().nonnegative(),
        throughputPerHour: z.number().nonnegative(),
        unserved: z.number().nonnegative(),
        utilization: z.number().nonnegative().nullable(),
        openCounters: Count,
      })
      .strict(),
    counters: z.array(
      z
        .object({
          counterId: CounterIdSchema,
          label: z.string(),
          staffLabel: z.string().nullable(),
          isOpen: z.boolean(),
          service: ServiceCodeSchema,
          served: z.number().nonnegative(),
          busyMinutesByService: ServiceMinutesMap,
          utilization: z.number().nonnegative().nullable(),
        })
        .strict(),
    ),
    services: z.array(
      z
        .object({ service: ServiceCodeSchema, customers: z.number().nonnegative(), avgWaitMinutes: Minutes.nullable(), unserved: z.number().nonnegative() })
        .strict(),
    ),
    queueTimeline: z.array(z.number().nonnegative()),
  })
  .strict();

export const WhatIfResultSchema = z
  .object({
    branchId: BranchIdSchema,
    generatedAt: IsoDateTime,
    startsAt: z.string().regex(/^\d{2}:\d{2}$/),
    offHours: z.boolean(),
    horizonMinutes: z.union([z.literal(60), z.literal(120), z.literal(180)]),
    runs: Count,
    seed: Count,
    customersPerRun: z.number().nonnegative(),
    alreadyWaiting: Count,
    expectedArrivals: ServiceMinutesMap,
    changes: z.array(z.string()),
    a: ScenarioResultSchema,
    b: ScenarioResultSchema,
    bWaitLowerRuns: Count,
    bWaitHigherRuns: Count,
    summary: z.array(z.string()),
    assumptions: z.array(z.string()).min(1),
    warnings: z.array(z.object({ counterId: CounterIdSchema.nullable(), severity: z.enum(['error', 'warning']), message: z.string() }).strict()),
    disclaimer: z.string().min(1),
  })
  .strict();

export const OverviewRowSchema = z
  .object({
    branchId: BranchIdSchema,
    name: z.string(),
    city: z.string(),
    regionId: RegionIdSchema,
    level: PulseLevelSchema,
    totalWaiting: Count,
    maxWaitMinutes: Minutes.nullable(),
    openCounters: Count,
    servedToday: Count,
  })
  .strict();

export const ServiceSettingsSchema = z
  .object({
    branchId: BranchIdSchema,
    services: z.array(
      z
        .object({
          service: ServiceCodeSchema,
          minutes: ServiceMinutesSchema,
          source: z.enum(['branch', 'network']),
          networkMinutes: ServiceMinutesSchema,
        })
        .strict(),
    ),
  })
  .strict();

export const DemoResetResponseSchema = z.object({ seed: z.number().int() }).strict();
export const TickSummarySchema = z.object({ arrivals: Count, called: Count, completed: Count }).strict();

// ---------- Envelopes ----------

export const ErrorCodeSchema = z.enum([
  'VALIDATION_FAILED',
  'NOT_FOUND',
  'SERVICE_NOT_OFFERED',
  'TICKET_LIMIT_REACHED',
  'TICKET_NOT_CANCELLABLE',
  'COUNTER_CLOSED',
  'COUNTER_BUSY',
  'QUEUE_EMPTY',
  'NO_CURRENT_TICKET',
  'CONFLICT',
  'NOT_QUALIFIED',
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'RATE_LIMITED',
  'NOT_AVAILABLE',
  'INTERNAL_ERROR',
]);

export const ErrorEnvelopeSchema = z
  .object({
    error: z
      .object({
        code: ErrorCodeSchema,
        message: z.string(),
        requestId: z.string(),
        fields: z.record(z.string(), z.string()).optional(),
      })
      .strict(),
  })
  .strict();

export function dataEnvelope<T extends z.ZodTypeAny>(schema: T) {
  return z.object({ data: schema }).strict();
}

// ---------- Route catalogue ----------

/** Request and response schemas for every route, used by handlers, the API client and tests. */
export const API_ROUTES = {
  listBranches: { method: 'GET', path: '/v1/branches', query: ListBranchesQuerySchema, response: z.array(BranchSummarySchema) },
  getBranch: { method: 'GET', path: '/v1/branches/{branchId}', params: BranchParamsSchema, response: BranchDetailSchema },
  createTicket: { method: 'POST', path: '/v1/branches/{branchId}/tickets', params: BranchParamsSchema, body: CreateTicketRequestSchema, response: TicketViewSchema },
  getTicket: { method: 'GET', path: '/v1/tickets/{token}', params: TicketParamsSchema, response: TicketViewSchema },
  cancelTicket: { method: 'POST', path: '/v1/tickets/{token}/cancel', params: TicketParamsSchema, body: CancelTicketRequestSchema, response: TicketViewSchema },
  deviceTickets: { method: 'GET', path: '/v1/devices/{deviceId}/tickets', params: DeviceParamsSchema, response: z.array(TicketViewSchema) },
  staffMe: { method: 'GET', path: '/v1/staff/me', response: StaffMeSchema },
  listCounters: { method: 'GET', path: '/v1/branches/{branchId}/counters', params: BranchParamsSchema, response: z.array(CounterViewSchema) },
  updateCounter: { method: 'PATCH', path: '/v1/branches/{branchId}/counters/{counterId}', params: CounterParamsSchema, body: UpdateCounterRequestSchema, response: CounterViewSchema },
  callNext: { method: 'POST', path: '/v1/branches/{branchId}/counters/{counterId}/call-next', params: CounterParamsSchema, response: CounterViewSchema },
  complete: { method: 'POST', path: '/v1/branches/{branchId}/counters/{counterId}/complete', params: CounterParamsSchema, response: CounterViewSchema },
  noShow: { method: 'POST', path: '/v1/branches/{branchId}/counters/{counterId}/no-show', params: CounterParamsSchema, response: CounterViewSchema },
  transfer: { method: 'POST', path: '/v1/branches/{branchId}/counters/{counterId}/transfer', params: CounterParamsSchema, body: TransferRequestSchema, response: TransferResponseSchema },
  queue: { method: 'GET', path: '/v1/branches/{branchId}/queues/{service}', params: QueueParamsSchema, response: z.array(StaffTicketViewSchema) },
  counterQueue: { method: 'GET', path: '/v1/branches/{branchId}/counters/{counterId}/queue', params: CounterParamsSchema, response: z.array(StaffTicketViewSchema) },
  updateTicketStatus: { method: 'PATCH', path: '/v1/branches/{branchId}/tickets/{ticketId}', params: TicketStatusParamsSchema, body: UpdateTicketStatusRequestSchema, response: StaffTicketViewSchema },
  getServiceSettings: { method: 'GET', path: '/v1/branches/{branchId}/settings', params: BranchParamsSchema, response: ServiceSettingsSchema },
  updateServiceSettings: { method: 'PATCH', path: '/v1/branches/{branchId}/settings', params: BranchParamsSchema, body: UpdateServiceSettingsRequestSchema, response: ServiceSettingsSchema },
  dashboard: { method: 'GET', path: '/v1/branches/{branchId}/dashboard', params: BranchParamsSchema, response: DashboardSchema },
  forecast: { method: 'GET', path: '/v1/branches/{branchId}/forecast', params: BranchParamsSchema, query: ForecastQuerySchema, response: ForecastSchema },
  recommendations: { method: 'GET', path: '/v1/branches/{branchId}/recommendations', params: BranchParamsSchema, response: z.array(RecommendationSchema) },
  approveRecommendation: { method: 'POST', path: '/v1/branches/{branchId}/recommendations/{recommendationId}/approve', params: RecommendationParamsSchema, response: z.object({ recommendation: RecommendationSchema, counter: CounterViewSchema }).strict() },
  whatIf: { method: 'POST', path: '/v1/branches/{branchId}/what-if', params: BranchParamsSchema, body: WhatIfRequestSchema, response: WhatIfResultSchema },
  listStaff: { method: 'GET', path: '/v1/branches/{branchId}/staff', params: BranchParamsSchema, response: z.array(StaffViewSchema) },
  regionOverview: { method: 'GET', path: '/v1/regions/overview', response: z.array(OverviewRowSchema) },
  demoReset: { method: 'POST', path: '/v1/demo/reset', body: DemoResetRequestSchema, response: DemoResetResponseSchema },
  simulationTick: { method: 'POST', path: '/v1/demo/simulation/tick', body: SimulationTickRequestSchema, response: TickSummarySchema },
} as const;

// ---------- Derived types ----------

export type CreateTicketRequest = z.infer<typeof CreateTicketRequestSchema>;
export type CancelTicketRequest = z.infer<typeof CancelTicketRequestSchema>;
export type UpdateCounterRequest = z.infer<typeof UpdateCounterRequestSchema>;
export type TransferRequest = z.infer<typeof TransferRequestSchema>;
export type UpdateTicketStatusRequest = z.infer<typeof UpdateTicketStatusRequestSchema>;
export type UpdateServiceSettingsRequest = z.infer<typeof UpdateServiceSettingsRequestSchema>;
export type StaffView = z.infer<typeof StaffViewSchema>;
export type ServiceSettingsView = z.infer<typeof ServiceSettingsSchema>;
export type BranchSummary = z.infer<typeof BranchSummarySchema>;
export type BranchDetail = z.infer<typeof BranchDetailSchema>;
export type TicketView = z.infer<typeof TicketViewSchema>;
export type StaffTicketView = z.infer<typeof StaffTicketViewSchema>;
export type CounterView = z.infer<typeof CounterViewSchema>;
export type StaffMe = z.infer<typeof StaffMeSchema>;
export type Dashboard = z.infer<typeof DashboardSchema>;
export type ForecastView = z.infer<typeof ForecastSchema>;
export type RecommendationView = z.infer<typeof RecommendationSchema>;
export type OverviewRow = z.infer<typeof OverviewRowSchema>;
export type CounterPlanView = z.infer<typeof CounterPlanSchema>;
export type WhatIfRequest = z.infer<typeof WhatIfRequestSchema>;
export type WhatIfView = z.infer<typeof WhatIfResultSchema>;
export type ErrorEnvelope = z.infer<typeof ErrorEnvelopeSchema>;
