# Design Document: BranchPulse MVP

This document describes **how** BranchPulse meets [requirements.md](requirements.md).
Requirement references look like `R6.7` (Requirement 6, criterion 7), `NFR-2`, `SR-6`, `E-10`.

> **Approval gate.** Section 1 lists the major design decisions. All ten were
> approved by Whiz on 2026-12-02. Any new major decision must be added to this table
> as PENDING and approved before the tasks that depend on it start.

---

## 1. Design decisions requiring approval

| ID | Decision | Recommendation | Alternatives | Status |
| --- | --- | --- | --- | --- |
| D1 | Infrastructure as code | **AWS Amplify Gen 2** (TypeScript, CDK underneath): one tool for hosting, Cognito, Lambda, DynamoDB and a REST API via its CDK escape hatch | AWS CDK app + Amplify Hosting only; AWS SAM | APPROVED (Whiz, 2026-12-02) |
| D2 | Staff authentication | **Amazon Cognito user pool** with groups `teller`, `branch-manager`, `area-manager`; custom attributes `branchId`, `regionIds`; 3 synthetic demo users | Demo role switcher with no sign-in (faster, but staff APIs would be open) | APPROVED (Whiz, 2026-12-02) |
| D3 | Live updates | **Polling every 5 s** with TanStack Query; pauses when tab hidden | API Gateway WebSocket push (more moving parts) | APPROVED (Whiz, 2026-12-02) |
| D4 | Where simulation runs | **Server-side endpoint** `POST /v1/demo/simulation/tick`, called every 5 s by the presenter's browser while "Simulate traffic" is on. All viewers see the same traffic; costs nothing when off | EventBridge Scheduler Lambda (1-minute minimum, runs even when nobody watches); client-only simulation (each viewer sees different data) | APPROVED (Whiz, 2026-12-02) |
| D5 | Forecasting method | **Hour-of-day weighted moving average** over 28 days of synthetic history, same weekday weighted higher, plus a fluid queue projection (section 7) | No forecast; Amazon Forecast / SageMaker (out of scope, slow, costly) | APPROVED (Whiz, 2026-12-02) |
| D6 | Abuse control for check-in | **Max 3 active tickets per device ID** + API Gateway throttling. Device ID is a random UUID in localStorage, never linked to a person | Throttling only; CAPTCHA | APPROVED (Whiz, 2026-12-02) |
| D7 | Shared domain code | Move `frontend/src/domain/` to a **`shared/` workspace package** used by frontend and Lambdas (npm workspaces) | Copy code into backend | APPROVED (Whiz, 2026-12-02) |
| D8 | AWS region and account | **ap-southeast-1 (Singapore)**; one team AWS account with IAM Identity Center users and a USD 10 budget alert | ap-southeast-2; personal accounts | APPROVED (Whiz, 2026-12-02) |
| D9 | Data model | **DynamoDB single table** (section 4) | One table per entity | APPROVED (Whiz, 2026-12-02) |
| D10 | Frontend data source during transition | Keep the current in-browser demo store behind a `DataSource` interface with two implementations (`local` and `api`), switched by `VITE_DATA_SOURCE` | Delete local store when API is ready | APPROVED (Whiz, 2026-12-02) |
| D11 | Call order for counters that handle several services | **Primary-first**: a counter calls its primary service in FIFO order, and serves its backup services (oldest check-in first) only when the primary line is empty. Backup counters add capacity to wait estimates at a configurable share (default 0.5) | Longest-wait: every service the counter handles in one FIFO line (fairer across services, but primary lines get slower). Both are implemented as `settings.callPolicy` | APPROVED (Whiz, 2026-12-02) |
| D12 | Staff training model | **Per-person qualification records**: each staff member lists the services they are trained for, or `null` when not recorded; unknown is never treated as trained, so the recommendation engine never proposes such staff | Treat a counter's capabilities as its teller's training | APPROVED (Whiz, 2026-12-02) |

---

## 2. System architecture

```mermaid
flowchart LR
  subgraph Client["Browser (phone or branch PC)"]
    SPA["React + TypeScript SPA"]
  end
  subgraph AWS["AWS ap-southeast-1"]
    AMP["Amplify Hosting<br/>(static SPA, CI/CD from GitHub)"]
    COG["Cognito user pool<br/>(staff only)"]
    APIGW["API Gateway REST API<br/>/v1, throttling, CORS,<br/>Cognito authorizer on staff routes"]
    subgraph Lambdas["Lambda (Node.js 20, TypeScript)"]
      L1["public-fn<br/>branches, tickets"]
      L2["staff-fn<br/>counters, teller actions"]
      L3["insights-fn<br/>dashboard, forecast,<br/>recommendations, overview"]
      L4["demo-fn<br/>seed, reset, simulation tick"]
    end
    DDB[("DynamoDB table<br/>branchpulse-{stage}")]
    CW["CloudWatch Logs<br/>(14-day retention)"]
  end
  SPA -->|HTTPS| AMP
  SPA -->|sign-in| COG
  SPA -->|JSON over HTTPS| APIGW
  APIGW --> L1 & L2 & L3 & L4
  L1 & L2 & L3 & L4 --> DDB
  Lambdas -.-> CW
```

- **Stages:** `dev` (each developer, optional) and `demo` (judging). Each stage has its own table, API stage, user pool and Amplify branch. (D1, D8)
- **Public routes** (customer) have no authorizer but are throttled (SR-9). **Staff routes** use the Cognito authorizer (SR-5) and server-side scope checks (SR-6).
- **Four Lambdas grouped by concern** keep cold starts and IAM policies small (SR-7): `public-fn` gets read on branches/tickets and write on tickets; `staff-fn` gets read/write on counters and tickets; `insights-fn` is read-only; `demo-fn` has write access and only exists in demo/dev stages (SR-13).

---

## 3. Component architecture

### 3.1 Layers

```
frontend (React)  ──calls──▶  services/api (typed client)  ──HTTP──▶  handlers (Lambda)
                                    │                                     │
                                    └──────── shared/ (types, zod schemas, domain logic) ◀──┘
                                                                          │
                                                                   repositories (DynamoDB)
```

| Layer | Location | Contents |
| --- | --- | --- |
| Shared contract and domain | `shared/src/` | `types.ts`, `schemas.ts` (zod), `domain/` (queue, wait-time, metrics, forecast, recommendations, simulation) — pure functions, no I/O (NFR-8) |
| Frontend | `frontend/src/` | `app/` routes and providers; `components/ui` design system; `components/layout`; `features/{customer,employee,manager,auth}`; `services/data-source/` (D10) |
| Handlers | `backend/src/handlers/` | `public.handler.ts`, `staff.handler.ts`, `insights.handler.ts`, `demo.handler.ts`: parse → validate → authorise → call service → respond |
| Application services | `backend/src/services/` | Orchestrate domain + repositories, e.g. `TicketService.callNext()` |
| Repositories | `backend/src/repositories/` | `BranchRepository`, `CounterRepository`, `TicketRepository`, `HistoryRepository`; only place that touches the AWS SDK |
| Cross-cutting | `backend/src/lib/` | `config.ts` (env validation), `errors.ts`, `http.ts` (envelope, error mapping), `auth.ts` (claims → `StaffContext`), `logger.ts` |
| Infra | `amplify/` (D1) | Auth, data table, functions, REST API, IAM grants |

### 3.2 Frontend components (existing in PR #1, extended)

- **Design system** (`components/ui`): Button, Card, Badge/PulseBadge/TicketStatusBadge, StatCard, PageHeader, EmptyState, SelectField, TextField, Switch, BarChart, ServiceIcon, Toast. New: `ErrorState`, `Skeleton`, `ConnectionBanner` (E-16), `ForecastChart`.
- **Customer:** BranchFinderPage, BranchCard, BranchDetailPage, TicketPage, MyTicketsPage.
- **Employee:** TellerConsolePage.
- **Manager:** BranchDashboardPage (+ `ForecastPanel`, `RecommendationList`), BranchOverviewPage.
- **Auth (new):** SignInPage, `RequireRole` route guard (R11.2).
- **Data access:** a `DataSource` interface with `LocalDataSource` (current in-browser store) and `ApiDataSource` (HTTP). Hooks (`useBranches`, `useTicket`, `useCounterActions`, …) wrap TanStack Query over the active source (D3, D10).

---

## 4. Database design (DynamoDB single table, D9)

Table `branchpulse-{stage}`, on-demand billing, point-in-time recovery off (demo), TTL attribute `expiresAt`, encryption at rest (default).

### 4.1 Items

| Entity | PK | SK | Key attributes |
| --- | --- | --- | --- |
| Branch | `BRANCH#{branchId}` | `META` | name, city, regionId, address, opensAt, closesAt, services[] |
| Counter | `BRANCH#{branchId}` | `COUNTER#{counterId}` | label, staffLabel, service, isOpen, currentTicketId?, version |
| Queue sequence | `BRANCH#{branchId}` | `SEQ#{service}#{yyyy-mm-dd}` | lastNumber (atomic `ADD`) |
| Ticket | `BRANCH#{branchId}` | `TICKET#{ticketId}` | token, deviceId, service, number, displayNumber, status, source, createdAt, calledAt?, completedAt?, counterId?, expiresAt |
| Hourly history | `BRANCH#{branchId}` | `HIST#{yyyy-mm-dd}#{hh}#{service}` | arrivals, served, noShows, totalWaitSec, totalServiceSec |
| Device ticket guard | `DEVICE#{deviceId}` | `ACTIVE` | activeTicketIds[] (max 3), expiresAt |
| Demo control | `DEMO` | `STATE` | seed, simulationOn, lastTickAt |

### 4.2 Indexes

| Index | PK | SK | Purpose |
| --- | --- | --- | --- |
| GSI1 `byToken` | `GSI1PK = TOKEN#{token}` | — | Ticket lookup by public token (R3.1) |
| GSI2 `waitingQueue` | `GSI2PK = QUEUE#{branchId}#{service}` (only set while `waiting`) | `GSI2SK = {createdAt padded}#{ticketId}` | FIFO queue read, position, call next (R6.1). Attribute removed when ticket leaves `waiting` (sparse index) |
| GSI3 `byRegion` | `GSI3PK = REGION#{regionId}` (branch META only) | `BRANCH#{branchId}` | Area overview (R10.1) |

### 4.3 Access patterns

| # | Pattern | How |
| --- | --- | --- |
| A1 | List branches with pulse | Scan META items (8 rows, cached 5 s in Lambda) + Query counters per branch + GSI2 count per queue |
| A2 | Branch detail | Query `PK=BRANCH#id` (META, counters) + GSI2 per service |
| A3 | Create ticket | `UpdateItem ADD lastNumber` on SEQ → `TransactWrite` [Put ticket (condition not exists), Update DEVICE guard (condition size < 3)] |
| A4 | Ticket by token | GSI1 query |
| A5 | Position in line | GSI2 query `SK < own SK`, `Select=COUNT` |
| A6 | Call next | GSI2 query `Limit 1` → `TransactWrite` [Update ticket (condition status=waiting), Update counter (condition currentTicketId not exists AND isOpen)] — retry once on `TransactionCanceled` with next ticket (R6.8) |
| A7 | Complete / no-show / transfer | `TransactWrite` [Update ticket (condition status=serving AND counterId=c), Update counter (condition currentTicketId=t), Update HIST counters, Update DEVICE guard] |
| A8 | Dashboard today | Query `PK=BRANCH#id, SK begins_with HIST#{today}` + live A2 |
| A9 | Forecast | Query `HIST#` for last 28 days (≤ 28×10×5 = 1,400 small items) |
| A10 | Overview | GSI3 per region + A1 data |

---

## 5. API contracts

Base path `/v1`. JSON, camelCase. Success: `{ "data": … }`. Error: `{ "error": { "code", "message", "requestId", "fields?" } }` (E-1…E-15). Request/response schemas are zod schemas in `shared/src/schemas.ts`; the types below are `z.infer` of them.

### 5.1 Public (customer) routes — no auth, throttled

| Method & path | Request | Response `data` | Errors | Req |
| --- | --- | --- | --- | --- |
| `GET /branches?region=&service=` | query enums optional | `BranchSummary[]` | E-1 | R1 |
| `GET /branches/{branchId}` | — | `BranchDetail` | E-2 | R2.1 |
| `POST /branches/{branchId}/tickets` | `{ service: ServiceCode, deviceId: uuid }` | `TicketView` (incl. `token`) | E-1, E-2, E-3, E-4 | R2 |
| `GET /tickets/{token}` | — | `TicketView` | E-2 | R3 |
| `POST /tickets/{token}/cancel` | `{ deviceId }` | `TicketView` | E-2, E-5 | R3.4 |
| `GET /devices/{deviceId}/tickets` | — | `TicketView[]` | E-1 | R4 |

```ts
type BranchSummary = {
  id: string; name: string; city: string; regionId: RegionId;
  opensAt: string; closesAt: string; services: ServiceCode[];
  pulse: { level: PulseLevel; totalWaiting: number; openCounters: number; maxWaitMinutes: number | null;
           services: { service: ServiceCode; waiting: number; openCounters: number; estimatedWaitMinutes: number | null; level: PulseLevel }[] };
};
type BranchDetail = BranchSummary & { address: string };
type TicketView = {
  token: string; branchId: string; branchName: string; branchAddress: string;
  service: ServiceCode; displayNumber: string; status: TicketStatus; source: 'app' | 'walk-in';
  createdAt: string; calledAt: string | null; completedAt: string | null;
  position: number | null; estimatedWaitMinutes: number | null; counterLabel: string | null;
};
```

`TicketView` never contains `deviceId` or internal `ticketId` (SR-3, SR-10).

### 5.2 Staff routes — Cognito authorizer + scope check

| Method & path | Role | Request | Response `data` | Errors | Req |
| --- | --- | --- | --- | --- | --- |
| `GET /staff/me` | any staff | — | `{ role, branchId?, regionIds? }` | E-11 | R11 |
| `GET /branches/{branchId}/counters` | teller, branch-manager | — | `CounterView[]` | E-11, E-12 | R5, R7.4 |
| `PATCH /branches/{branchId}/counters/{counterId}` | teller, branch-manager | `{ isOpen?: boolean, service?: ServiceCode, capabilities?: ServiceCode[] }` (at least one field) | `CounterView` | E-1, E-7, E-3 | R5 |
| `POST /branches/{branchId}/counters/{counterId}/call-next` | teller, branch-manager | — | `CounterView` | E-6, E-7, E-8, E-10 | R6.1–6.4, 6.8 |
| `POST /branches/{branchId}/counters/{counterId}/complete` | teller, branch-manager | — | `CounterView` | E-9, E-10 | R6.5 |
| `POST /branches/{branchId}/counters/{counterId}/no-show` | teller, branch-manager | — | `CounterView` | E-9, E-10 | R6.6 |
| `POST /branches/{branchId}/counters/{counterId}/transfer` | teller, branch-manager | `{ toService: ServiceCode }` | `{ counter: CounterView, ticket: StaffTicketView }` | E-1, E-3, E-9 | R6.7 |
| `GET /branches/{branchId}/queues/{service}` | teller, branch-manager | — | `StaffTicketView[]` (waiting, ordered) | E-12 | R6.9 |
| `GET /branches/{branchId}/counters/{counterId}/queue` | teller, branch-manager | — | `StaffTicketView[]` in this counter's call order (section 7) | E-12 | R6.9 |
| `PATCH /branches/{branchId}/tickets/{ticketId}` | teller, branch-manager | `{ status: 'cancelled' \| 'served' \| 'no-show' \| 'waiting' }` | `StaffTicketView` | E-1, E-2, CONFLICT, E-12 | R6 |
| `GET /branches/{branchId}/settings` | teller, branch-manager | — | `ServiceSettings` | E-12 | R7 |
| `PATCH /branches/{branchId}/settings` | branch-manager | `{ serviceMinutes: { [service]: number (1–120) \| null } }` (null = use network default) | `ServiceSettings` | E-1, E-3, E-12 | R7 |
| `GET /branches/{branchId}/dashboard` | branch-manager, area-manager (read) | — | `Dashboard` | E-12 | R7 |
| `GET /branches/{branchId}/forecast` | branch-manager, area-manager | — | `Forecast` | E-12 | R8 |
| `GET /branches/{branchId}/recommendations` | branch-manager | — | `Recommendation[]` (with reasons, need, impact, canApprove) | E-12 | R9 |
| `POST /branches/{branchId}/recommendations/{recommendationId}/approve` | branch-manager | — | `{ recommendation, counter: CounterView }` | CONFLICT, NOT_QUALIFIED, E-11, E-12 | R9.6 |
| `GET /branches/{branchId}/staff` | branch-manager | — | `StaffView[]` | E-12 | R9 |
| `GET /regions/overview` | area-manager | — | `OverviewRow[]` for caller's regions | E-12 | R10 |

```ts
type CounterView = { id: string; label: string; staffLabel: string; service: ServiceCode; capabilities: ServiceCode[]; isOpen: boolean;
                     current: StaffTicketView | null };
type StaffTicketView = { id: string; displayNumber: string; service: ServiceCode; status: TicketStatus;
                         source: 'app' | 'walk-in'; createdAt: string; calledAt: string | null };
type Dashboard = { pulse: BranchSummary['pulse']; today: { servedToday: number; noShowsToday: number;
                   avgWaitMinutes: number | null; avgServiceMinutes: number | null;
                   hourly: { hour: number; served: number; arrivals: number }[] }; counters: CounterView[] };
type Forecast = { generatedAt: string; confidence: 'normal' | 'low';
                  hours: { hour: number; service: ServiceCode; expectedArrivals: number;
                           projectedQueue: number; projectedWaitMinutes: number | null; countersNeeded: number }[] };
type Recommendation = { id: string; priority: 1 | 2 | 3; kind: 'open-counter' | 'assign-service' | 'move-counter' | 'add-ahead';
                        message: string; counterId?: string; service: ServiceCode };
type ServiceSettings = { branchId: string; services: { service: ServiceCode; minutes: number;
                         source: 'branch' | 'network'; networkMinutes: number }[] };
```

### 5.3 Demo routes — demo/dev stages only (SR-13)

| Method & path | Role | Request | Response | Req |
| --- | --- | --- | --- | --- |
| `POST /demo/reset` | branch-manager, area-manager | `{ seed?: number }` | `{ seed }` | R12.4 |
| `POST /demo/simulation/tick` | branch-manager, area-manager | `{ speed?: 1–5 }` | `{ arrivals, called, completed }` | R12.3 (D4) |

---

## 6. Application workflows

### 6.1 Customer check-in and being called

```mermaid
sequenceDiagram
  actor C as Customer
  participant UI as SPA
  participant API as API Gateway + public-fn
  participant DB as DynamoDB
  actor T as Teller
  C->>UI: Choose branch, "Get ticket" (Pawning)
  UI->>API: POST /branches/ceb-06/tickets {service, deviceId}
  API->>DB: ADD SEQ#pawning#today.lastNumber
  API->>DB: TransactWrite Put TICKET + Update DEVICE guard (size<3)
  API-->>UI: TicketView P-024, position 4, ~27 min
  loop every 5 s (D3)
    UI->>API: GET /tickets/{token}
  end
  T->>API: POST .../counters/c1/call-next (staff-fn)
  API->>DB: TransactWrite ticket→serving, counter.currentTicketId
  UI->>API: GET /tickets/{token}
  API-->>UI: status serving, counterLabel "Counter 1"
  UI-->>C: "It's your turn. Please go to Counter 1."
```

### 6.2 Teller cycle

`idle (open)` → **Call next** → `serving T` → **Complete** | **No-show** | **Transfer** → `idle`.
Closing or switching service is allowed only in `idle` or `closed` (R5.4).

### 6.3 Ticket state machine

```mermaid
stateDiagram-v2
  [*] --> waiting: check-in / walk-in
  waiting --> serving: call next
  waiting --> cancelled: customer cancels
  serving --> served: complete
  serving --> no_show: no-show
  serving --> waiting: transfer (new service, keeps createdAt)
  serving --> waiting: staff "back to line" (keeps createdAt)
  waiting --> cancelled: staff removes
  served --> [*]
  no_show --> [*]
  cancelled --> [*]
```

### 6.4 Manager loop

Dashboard polls `dashboard` (5 s), `recommendations` (5 s) and `forecast` (60 s) → manager applies a recommendation with the existing counter PATCH → next poll reflects it. Recommendations are never auto-applied (R9.6).

### 6.5 Staff sign-in

Cognito hosted UI or Amplify `Authenticator` → ID token in memory (Amplify library) → `Authorization` header on staff calls → API Gateway authorizer validates → handler maps claims to `StaffContext { role, branchId?, regionIds? }` and checks scope (SR-6).

---

Staff status changes (`PATCH /tickets/{ticketId}`) are limited to `STAFF_TICKET_TRANSITIONS`: waiting → cancelled; serving → served, no-show or waiting. Anything else is `CONFLICT`. Calling a customer always goes through call-next so a counter is assigned.

**Authorization (SR-6):** every staff change runs through `asStaff(state, actor, permission, branchId, op)` in `shared/`. Permissions: teller = operate counter, configure counter, update ticket; branch manager = all, plus settings and dashboard; area manager = dashboard read only. Tellers and branch managers are scoped to their `branchId`, area managers to their `regionIds`. The Lambda handlers call the same function with the Cognito claims; the local data source uses a demo branch-manager actor until sign-in (task 23).

## 7. Queue algorithm

**Discipline:** FIFO per `(branch, service)` by `createdAt`, ties by `ticketId`. Transferred tickets keep `createdAt`, so they slot in by original arrival (R6.7). There is no priority lane in the MVP.

**Service-aware counters:** each counter has a primary `service` and a list of `capabilities` (all services it can handle, always including the primary). A counter's call order (`counterQueue`) depends on `settings.callPolicy` (D11):
- `primary-first` (default): waiting primary-service tickets FIFO, then the other capable services, oldest check-in first.
- `longest-wait`: all capable services in one FIFO line.

**Configuration, not constants:** `settings.serviceMinutes` holds the network default minutes per service; `branch.serviceMinutes` holds optional branch overrides (1–120 min). `settings.backupCapacityShare` (0–1, default 0.5) sets how much a backup counter counts towards a service's capacity.

**Capacity:** `effectiveCounters(service) = primaryCounters + backupCounters × backupCapacityShare`, counting open counters only. Wait estimates, the forecast and recommendations use `effectiveCounters`.

**Numbering:** `number = ADD 1` on `SEQ#{service}#{date}` (atomic, R2.5); `displayNumber = prefix + "-" + zero-pad(number, 3)`. Numbers restart daily.

**Call next (A6):**
```
candidates = first 2 of counterQueue(counter)   # GSI2 query per capable service, merged by policy
for t in candidates:
  try TransactWrite:
     ticket t: status waiting -> serving, set calledAt, counterId; REMOVE GSI2PK   (cond: status = waiting)
     counter c: set currentTicketId = t                                             (cond: isOpen AND attribute_not_exists(currentTicketId))
     return
  on ConditionalCheckFailed for ticket: continue        # another counter took it
  on ConditionalCheckFailed for counter: throw COUNTER_BUSY / COUNTER_CLOSED
throw QUEUE_EMPTY or CONFLICT
```

**Wait estimate** (existing `wait-time.ts`):
```
estimateWait(peopleAhead, effectiveCounters, avgServiceMin) =
   null                                    if effectiveCounters = 0
   0                                       if peopleAhead = 0
   ceil(peopleAhead × avgServiceMin / effectiveCounters)
```
`avgServiceMin` = branch's rolling average service time for that service over the last 2 hours if ≥ 5 samples, else the configured minutes: branch override, else network default (seeded as Pawning 9, Send 5, Receive 4, Bills 3, Insurance 8).

**Pulse level:** `closed` if no open counter; `crowded` if wait ≥ 30; `busy` if wait ≥ 15 or any line has customers and no counter; else `calm`. Branch level is the worst service level.

---

## 8. Forecasting algorithm (D5)

Goal: expected arrivals per service for each remaining interval of today, and the projected queue, wait, workload and counter utilisation if staffing stays the same (R8). Synthetic data only; no accuracy claim about real branches.

**Inputs:** `HIST` arrivals `a(d, h, s)` for the last 28 days `d`, hour `h`, service `s`; current queue `Q₀(s)`; open counters `C(s)`; average service minutes `m(s)`.

**Step 1 — arrival profile.** For target day `D` (weekday `w`):
```
weight(d) = 3 if weekday(d) = w else 1          # same weekday counts more
λ(h, s)   = Σ_d weight(d)·a(d,h,s) / Σ_d weight(d)
```
**Step 2 — today adjustment.** Compare today's arrivals so far with the profile for the same hours:
```
ratio = clamp( Σ_{h<now} a(today,h,s) / Σ_{h<now} λ(h,s), 0.5, 2.0 )   # 1.0 if denominator is 0
forecast(h, s) = round(λ(h, s) × ratio, 1)   for h ≥ current hour
```
For the current hour, subtract arrivals already seen this hour (min 0).

**Step 3 — fluid queue projection.** Service capacity per hour `μ(s) = C(s) × 60 / m(s)`:
```
Q(h+1) = max(0, Q(h) + forecast(h, s) − μ(s))
projectedWait(h) = estimateWait(Q(h), C(s), m(s))
countersNeeded(h) = ceil( forecast(h, s) × m(s) / (60 × 0.85) )   # 85% target utilisation
```
**Step 4 — per-interval outputs (prediction engine).** The same steps run per interval `I` ∈ {15, 30, 60} minutes (`GET /forecast?interval=`, default 60). An hour's forecast is split evenly over its intervals; in the current hour each interval gets `min(usual share, remaining / intervals left)`. `C(s)` is the effective counter capacity (section 7) and `m(s)` the configured service minutes. Per interval:
```
workloadMinutes = (Q + forecast) × m(s)
utilization     = forecast × m(s) / (C(s) × I)        # null if C(s) = 0
load            = low < 0.5 ≤ normal < 0.85 ≤ busy ≤ 1 < overloaded   (idle / unstaffed edge cases)
countersNeeded  = ceil(forecast × m(s) / (I × 0.85))
```
Each service result returns its inputs (`basis`), a plain-English `explanation` and a disclaimer that the data is synthetic. Full method, assumptions and limitations: `docs/prediction-engine.md`.

**Confidence:** `low` if fewer than 7 days of history for the service; then use the network-wide λ for that service (R8.3).

**Complexity:** ≤ 1,400 history rows per branch, computed in the `insights-fn` in well under 50 ms; cached for 60 s.

---

## 9. Recommendation logic (R9, D12)

Pure engine over the hourly prediction (section 8) plus staff training records. Full write-up: `docs/recommendation-engine.md`.

1. **High workload:** wait now ≥ 15 min, or people waiting with no capacity, or utilisation ≥ 85% this hour or next.
2. **Insufficient eligible capacity:** `required = max(countersNeeded(this/next hour), ceil(waiting × m / 15))`; `gap = required − effectiveCounters`. Recommend only when workload is high and `gap > 0`.
3. **Trained, available staff:** only staff whose `qualifications` are known and include the service. Unknown training (`null`), other training and staff on break are never proposed, and are listed under "Not proposed".
4. **Adjustments, least disruptive first:** open a closed counter with an available trained teller (+1); add the service as a backup at an open counter whose teller is trained and whose own service is under 85% and 15 min (+backup share); switch an idle counter whose own service can spare it (+1). Each counter and person once; ≤ 2 per service; ≤ 5 total. No candidate → advice only ("call in trained staff").
5. **Explanation:** ordered reasons (workload, next-hour need, capacity gap, staff choice, staff not proposed).
6. **Impact:** wait and next-hour utilisation before/after for the service, and for the donor service when a counter is switched.

**Approval:** `POST /branches/{branchId}/recommendations/{id}/approve`, branch managers only. Re-runs the engine (stale → `CONFLICT`), re-checks training (`NOT_QUALIFIED`), then applies. Nothing is applied automatically. Manual counter changes also refuse services the seated teller is known not to be trained for.
---

## 10. Simulation logic (R12, D4)

**Seed (R12.1–12.2):** seeded PRNG (mulberry32). For each of 8 branches create 3–5 counters (first 3 open), then 28 days of `HIST` rows from the demand model below, then today's tickets up to now, then a current queue.

**Demand model:** arrivals per hour for service `s` at branch `b`:
```
rate(b, s, h, weekday) = base(s) × size(b) × hourShape(h) × dayShape(weekday)
hourShape  = [8:0.6, 9:0.9, 10:1.2, 11:1.3, 12:1.0, 13:1.1, 14:1.0, 15:0.9, 16:0.8, 17:0.5]
dayShape   = Mon 1.1, Tue–Thu 1.0, Fri 1.2 (payday), Sat 1.3, Sun 0.7
base(s)    = Pawning 6, Receive 7, Send 4, Bills 5, Insurance 1 per hour
size(b)    ∈ [0.7, 1.4] fixed per branch
arrivals   ~ Poisson(rate)            # Knuth's method with the seeded PRNG
service time ~ m(s) × LogNormal(0, 0.35)
no-show probability 5%
```

**Tick (`POST /demo/simulation/tick`, every 5 s while on):** a tick represents `Δ = 1 minute × speed` of branch time.
1. For each branch and service: draw `Poisson(rate × Δ/60)` walk-in tickets (`source = walk-in`).
2. For each open serving counter: complete its ticket with probability `Δ / m(s)` (5% of completions are no-shows).
3. For each open idle counter with a queue: call next.
4. Update `HIST` and `DEMO.lastTickAt`. Skip if the previous tick was less than 3 s ago (protects against several presenters).

The same pure functions (`simulateTick(state, rng, Δ)`) run in `LocalDataSource` for offline demos and tests.

---

## 11. Testing strategy

| Level | Tool | Scope | Gate |
| --- | --- | --- | --- |
| Domain unit | Vitest | queue, wait-time, pulse, metrics, forecast, recommendations, simulation, seed determinism; property tests with fast-check for queue invariants (no ticket on two counters, FIFO order, numbers unique) | ≥ 80% line coverage on `shared/src/domain` (NFR-8) |
| Schema | Vitest | zod schemas accept valid and reject invalid/unknown-field payloads for every route | All routes covered |
| Handler | Vitest | each handler with in-memory repository fakes: success, every error code it can return, auth/scope checks | Each E-code has at least one test |
| Repository integration | Vitest + DynamoDB Local (Docker) | key design, conditional writes, transactions, call-next race (two parallel calls → one wins) | Runs in CI |
| Component | Vitest + Testing Library | design-system components, loading/empty/error states, forms | Key pages covered |
| End-to-end | Playwright (`--trace off`) | customer check-in → teller call → ticket "your turn"; manager applies recommendation; area overview; mobile 390 px layout without horizontal scroll | Runs against `dev` stage before merging to `main` |
| Accessibility | axe-core in Playwright | no serious/critical violations on every page | R13.3 |
| Security | gitleaks, npm audit, IAM policy review checklist | SR-2, SR-7, SR-14 | Blocks merge |
| Load (smoke) | k6 or Artillery, 50 virtual users, 5 min | NFR-1, NFR-3 | Run once before judging |

Every test uses synthetic fixtures, injected clocks and seeded random numbers so results are deterministic.

---

## 12. Requirement traceability

| Requirement | Design sections |
| --- | --- |
| R1 Branch directory | 4.3 A1, 5.1, 7 |
| R2 Check-in | 4.3 A3, 5.1, 6.1, 7 |
| R3 Ticket status | 4.3 A4–A5, 5.1, 6.1, 6.3 |
| R4 My tickets | 5.1, D6 |
| R5 Counters | 4.1, 5.2, 6.2 |
| R6 Teller actions | 4.3 A6–A7, 5.2, 6.2, 6.3, 7 |
| R7 Dashboard | 4.3 A8, 5.2, 6.4 |
| R8 Forecast | 8, 5.2 |
| R9 Recommendations | 9, 5.2 |
| R10 Overview | 4.2 GSI3, 5.2 |
| R11 Sign-in | 2, 6.5, D2 |
| R12 Demo data | 10, 5.3, D4 |
| R13 UI | 3.2, 11 |
| NFR / SR | 2, 4, 5, 11 |
