# Requirements Document: BranchPulse MVP

## Introduction

BranchPulse is a "Branch of the Future" prototype for the Cebuana ICON Hackathon 2026.
It gives customers a live view of branch queues and lets them join a queue from their
phone; it gives tellers a simple console to call and serve customers; and it gives branch
and area managers a live dashboard with demand forecasts and staffing recommendations.

This document defines **what** the MVP must do. It follows Kiro's spec format:
user stories with acceptance criteria written in EARS notation
(`WHEN <trigger> THEN THE SYSTEM SHALL <response>`, `IF <condition> THEN ...`,
`WHILE <state> ...`). Design is in [design.md](design.md); the build plan is in
[tasks.md](tasks.md).

### Scope guardrails (apply to every requirement)

- **No financial transactions.** BranchPulse manages queues only. It never pawns,
  sends, receives or pays anything, and never handles money, accounts or KYC.
- **Synthetic data only.** All branches, staff, tickets and history are generated
  demo data (see `.kiro/steering/security.md`).
- **MVP first.** Anything not listed here is out of scope; see "Out of scope" at the end.

### Glossary

| Term | Meaning |
| --- | --- |
| Branch | A physical service location (synthetic) |
| Service | Transaction type a branch offers: Pawning, Send money, Receive money, Bills payment, Microinsurance |
| Ticket | A customer's place in one service queue at one branch |
| Counter | A teller station; at any moment it is open or closed and assigned to one service |
| Pulse | Live status of a branch or service: Calm, Busy, Crowded or Closed |
| Forecast | Expected number of arrivals per service per hour for the rest of the day |
| Recommendation | A suggested staffing action for the branch manager |
| Device ID | Random identifier stored in the customer's browser; not linked to any person |

---

## Business requirements

| ID | Requirement | Measure for the demo |
| --- | --- | --- |
| BR-1 | Reduce time customers spend physically waiting in the branch | Customer can see wait and join a queue remotely before travelling |
| BR-2 | Help branch managers match counters to demand | Dashboard shows live queues, forecast and at least one actionable recommendation when a line is overloaded |
| BR-3 | Give area managers a multi-branch view to spot hotspots | All branches ranked by load on one screen |
| BR-4 | Make tellers' queue handling fast | Call next and complete each take one tap |
| BR-5 | Demonstrate a credible, deployable AWS serverless solution | Deployed on Amplify + API Gateway + Lambda + DynamoDB with synthetic data |
| BR-6 | Show the concept live to judges without real traffic | Simulation produces realistic, moving queues on demand |

---

## Functional requirements

### Requirement 1: Branch directory and live pulse

**User story:** As a customer, I want to compare branches by current wait time, so that
I can choose the branch where I will be served fastest.

#### Acceptance criteria

1. WHEN a customer opens the branch finder THEN THE SYSTEM SHALL list every active branch with name, city, region, opening hours, services offered, number waiting, open counters, longest estimated wait and pulse level.
2. WHEN the customer types in the search field THEN THE SYSTEM SHALL show only branches whose name or city contains the text, case-insensitively.
3. WHEN the customer selects a region or a service filter THEN THE SYSTEM SHALL show only branches in that region or offering that service.
4. WHEN a service filter is active THEN THE SYSTEM SHALL show the estimated wait for that service instead of the branch's longest wait.
5. WHEN the customer sorts by "Shortest wait" THEN THE SYSTEM SHALL order branches by ascending estimated wait, with branches that have no open counter for the relevant service last.
6. WHEN no branch matches the filters THEN THE SYSTEM SHALL show an empty state explaining how to widen the search.
7. WHILE the branch finder is open THE SYSTEM SHALL refresh pulse data at least every 10 seconds without a page reload.

### Requirement 2: Digital queue check-in

**User story:** As a customer, I want to get a queue ticket from my phone, so that I hold my place in line before I arrive.

#### Acceptance criteria

1. WHEN a customer opens a branch THEN THE SYSTEM SHALL show each offered service with its description, number waiting, open counters and estimated wait.
2. WHEN the customer selects "Get ticket" for a service THEN THE SYSTEM SHALL create a ticket with status `waiting`, a display number made of the service prefix and the next sequential number for that branch and service (for example `P-024`), and a random unguessable token.
3. WHEN a ticket is created THEN THE SYSTEM SHALL show the ticket page with its number, position in line and estimated wait.
4. THE SYSTEM SHALL NOT ask for or store the customer's name, phone number, email or any ID number.
5. IF two customers request a ticket for the same branch and service at the same moment THEN THE SYSTEM SHALL give them different numbers.
6. IF the device already holds 3 active (`waiting` or `serving`) tickets THEN THE SYSTEM SHALL refuse a new ticket with error `TICKET_LIMIT_REACHED`.
7. IF the branch does not offer the requested service THEN THE SYSTEM SHALL refuse with error `SERVICE_NOT_OFFERED`.

### Requirement 3: Ticket status tracking and cancellation

**User story:** As a customer with a ticket, I want to see my place in line and be told when it is my turn, so that I arrive on time.

#### Acceptance criteria

1. WHEN a customer opens a ticket page by its token THEN THE SYSTEM SHALL show the ticket number, service, branch, status, check-in time and branch address.
2. WHILE the ticket is `waiting` THE SYSTEM SHALL show its 1-based position among waiting tickets of the same service and branch, and its estimated wait.
3. WHEN a teller calls the ticket THEN THE SYSTEM SHALL change the ticket page within 10 seconds to say it is the customer's turn and name the counter.
4. WHEN the customer cancels a `waiting` ticket THEN THE SYSTEM SHALL set it to `cancelled` and remove it from the line.
5. IF the customer tries to cancel a ticket that is not `waiting` THEN THE SYSTEM SHALL refuse with error `TICKET_NOT_CANCELLABLE`.
6. IF the token does not match a ticket THEN THE SYSTEM SHALL show a "Ticket not found" page with a link to the branch finder.

### Requirement 4: My tickets

**User story:** As a customer, I want to find the tickets I created, so that I do not lose them if I close the page.

#### Acceptance criteria

1. WHEN a customer opens "My tickets" THEN THE SYSTEM SHALL list tickets created from this device, active tickets first, newest first.
2. WHEN the customer selects a ticket THEN THE SYSTEM SHALL open its ticket page.
3. WHEN no tickets exist for the device THEN THE SYSTEM SHALL show an empty state with a link to the branch finder.

### Requirement 5: Counter management

**User story:** As a teller, I want to open, close and switch my counter's service, so that the system knows what I am serving.

#### Acceptance criteria

1. WHEN a teller signs in THEN THE SYSTEM SHALL let them choose a counter only at their assigned branch.
2. WHEN a teller or branch manager opens a counter THEN THE SYSTEM SHALL include it in wait-time estimates for its service.
3. WHEN a teller or branch manager changes a counter's service THEN THE SYSTEM SHALL only allow a service the branch offers.
4. IF the counter is serving a customer THEN THE SYSTEM SHALL refuse to close it or change its service with error `COUNTER_BUSY`.

### Requirement 6: Teller queue actions

**User story:** As a teller, I want to call, complete, skip and transfer customers in one tap, so that I can focus on the customer.

#### Acceptance criteria

1. WHEN the teller selects "Call next" on an open, idle counter THEN THE SYSTEM SHALL assign the earliest-checked-in `waiting` ticket for the counter's service and branch, set it to `serving`, and record the call time.
2. IF the counter is closed THEN THE SYSTEM SHALL refuse "Call next" with error `COUNTER_CLOSED`.
3. IF the counter is already serving a ticket THEN THE SYSTEM SHALL refuse "Call next" with error `COUNTER_BUSY`.
4. IF no ticket is waiting for the service THEN THE SYSTEM SHALL refuse "Call next" with error `QUEUE_EMPTY` and the console SHALL disable the button.
5. WHEN the teller selects "Complete" THEN THE SYSTEM SHALL set the ticket to `served`, record the completion time and free the counter.
6. WHEN the teller selects "No-show" THEN THE SYSTEM SHALL set the ticket to `no-show`, record the time and free the counter.
7. WHEN the teller transfers the current ticket to another offered service THEN THE SYSTEM SHALL return it to `waiting` in the new service with a new display number, keep its original check-in time for ordering, and free the counter.
8. IF two tellers call next for the same service at the same moment THEN THE SYSTEM SHALL assign each ticket to at most one counter.
9. WHILE the console is open THE SYSTEM SHALL show the upcoming waiting tickets for the counter's service with their wait so far and whether they checked in by app or walk-in.

### Requirement 7: Branch manager live dashboard

**User story:** As a branch manager, I want a live picture of my branch, so that I can react before lines get long.

#### Acceptance criteria

1. WHEN a branch manager opens the dashboard THEN THE SYSTEM SHALL show: waiting now, longest estimated wait, open counters out of total, served today, no-shows today, average wait (check-in to call) and average service time (call to completion) for today.
2. THE SYSTEM SHALL show a per-service table with waiting count, open counters, estimated wait and pulse level.
3. THE SYSTEM SHALL show a chart of customers served per hour today.
4. THE SYSTEM SHALL list every counter with its staff label, status (closed, idle or serving ticket number) and service, and let the manager open, close and reassign it (Requirement 5 rules apply).
5. WHILE the dashboard is open THE SYSTEM SHALL refresh data at least every 10 seconds.
6. A branch manager SHALL only see and change their own branch.

### Requirement 8: Demand forecast

**User story:** As a branch manager, I want to see expected demand for the rest of the day, so that I can plan counters ahead.

#### Acceptance criteria

1. WHEN the dashboard loads THEN THE SYSTEM SHALL show, for each service and each remaining business hour today, the forecast number of arrivals and the projected wait if current counters stay the same.
2. THE SYSTEM SHALL compute the forecast from the branch's synthetic history using the algorithm in design.md section 7, with no machine-learning service.
3. IF the branch has fewer than 7 days of history for a service THEN THE SYSTEM SHALL fall back to the network-wide average profile for that service and label the forecast "low confidence".
4. THE SYSTEM SHALL label forecasts as estimates based on demo data.

### Requirement 9: Staffing recommendations

**User story:** As a branch manager, I want clear suggestions on where to put counters, so that I can act without analysing numbers.

#### Acceptance criteria

1. IF customers are waiting for a service with no open counter THEN THE SYSTEM SHALL show a high-priority recommendation to open or assign a counter to that service.
2. IF a service's estimated wait is 30 minutes or more THEN THE SYSTEM SHALL recommend opening a closed counter for it, or moving an idle counter from a service with no queue.
3. IF the forecast for the next hour needs more counters than are open for a service THEN THE SYSTEM SHALL recommend adding counters before that hour.
4. IF a counter has been idle with no queue for its service and another service is Busy or Crowded THEN THE SYSTEM SHALL recommend moving that counter.
5. THE SYSTEM SHALL show at most 5 recommendations, ordered by priority, each naming the counter and service concerned.
6. THE SYSTEM SHALL never perform a recommendation automatically; the manager applies it.

### Requirement 10: Multi-branch overview

**User story:** As an area manager, I want to see all my branches ranked by load, so that I can find hotspots quickly.

#### Acceptance criteria

1. WHEN an area manager opens the overview THEN THE SYSTEM SHALL list branches in their region(s) with pulse, waiting, longest wait, open counters and served today.
2. THE SYSTEM SHALL order branches Crowded first, then Busy, Calm and Closed, and by longest wait within a level.
3. WHEN the area manager selects a branch THEN THE SYSTEM SHALL open that branch's dashboard in read-only mode.
4. THE SYSTEM SHALL show totals for waiting now, served today and number of crowded branches.

### Requirement 11: Staff sign-in and roles

**User story:** As a staff member, I want to sign in so that only staff can change queues and see dashboards.

#### Acceptance criteria

1. THE SYSTEM SHALL support three staff roles: `teller`, `branch-manager` and `area-manager`.
2. WHEN an unauthenticated user opens an employee or manager page THEN THE SYSTEM SHALL redirect them to sign in.
3. THE SYSTEM SHALL check role and branch or region scope on the server for every staff API call (see SR-6).
4. THE SYSTEM SHALL provide one synthetic demo account per role for judges, with credentials shared outside the repository.
5. Customer pages SHALL NOT require sign-in.

### Requirement 12: Demo data and traffic simulation

**User story:** As a presenter, I want realistic data and moving queues on demand, so that the demo looks alive.

#### Acceptance criteria

1. WHEN the demo environment is seeded THEN THE SYSTEM SHALL create 8 synthetic branches in 4 regions, 3 to 5 counters each, 28 days of synthetic ticket history, and a realistic current queue.
2. THE SYSTEM SHALL produce the same data for the same seed value.
3. WHEN a manager turns simulation on THEN THE SYSTEM SHALL generate walk-in arrivals and teller actions following the hour-of-day demand profile (design.md section 9) until it is turned off.
4. WHEN a manager resets demo data THEN THE SYSTEM SHALL replace all tickets with a freshly seeded set.
5. Simulation and reset SHALL only be available in the `demo` and `dev` stages, never in a stage marked production.

### Requirement 13: Responsive, accessible interface

**User story:** As any user, I want the app to work on my phone or a branch PC.

#### Acceptance criteria

1. THE SYSTEM SHALL lay out every page without horizontal scrolling from 360 px to 1920 px wide.
2. THE SYSTEM SHALL provide a mobile menu below 768 px with every navigation link.
3. THE SYSTEM SHALL meet WCAG 2.1 AA for colour contrast, keyboard navigation, focus visibility and form labels.
4. THE SYSTEM SHALL show loading, empty and error states for every data view.
5. THE SYSTEM SHALL show a confirmation or error message after every staff action.

---

## Non-functional requirements

| ID | Category | Requirement |
| --- | --- | --- |
| NFR-1 | Performance | Read APIs respond in under 500 ms at p95 when warm; write APIs under 800 ms at p95. |
| NFR-2 | Freshness | Customer, teller and manager views reflect changes within 10 seconds. |
| NFR-3 | Load | Handle the demo load of 8 branches, 40 counters and 50 concurrent viewers with no errors. |
| NFR-4 | Availability | Use managed serverless services only; no servers to patch. Demo stage target: available during judging hours. |
| NFR-5 | Cost | Stay within AWS Free Tier or under USD 10 for the hackathon; on-demand DynamoDB; budget alert configured. |
| NFR-6 | Frontend size | Initial JS bundle under 300 KB gzipped; first load under 3 s on a 4G phone. |
| NFR-7 | Maintainability | TypeScript strict mode, layered structure and naming per `development-standards.md`. |
| NFR-8 | Testability | Domain logic has no AWS or React dependencies; at least 80% line coverage on domain code. |
| NFR-9 | Observability | Structured JSON logs with request ID for every Lambda call; CloudWatch log retention 14 days. |
| NFR-10 | Data retention | Ticket items expire through DynamoDB TTL 35 days after creation (history needs 28 days). |
| NFR-11 | Browser support | Latest two versions of Chrome, Edge, Safari and Firefox, plus Chrome on Android. |

---

## Security requirements

| ID | Requirement |
| --- | --- |
| SR-1 | No real customer, staff or branch data anywhere in code, seed data, tests, logs or screenshots. |
| SR-2 | No credentials, API keys or secrets in the repository or in the frontend bundle; secrets live in AWS Secrets Manager or SSM Parameter Store. |
| SR-3 | Tickets store no personal data: only service, branch, number, status, timestamps, a random token and a random device ID. |
| SR-4 | Ticket tokens and device IDs are at least 122 bits of randomness (UUID v4); ticket lookups require the full token. |
| SR-5 | Staff authentication through Amazon Cognito; API Gateway rejects staff calls without a valid token. |
| SR-6 | Every staff request is authorised server-side by role and scope: tellers and branch managers only their branch; area managers only their region(s) and read-only. |
| SR-7 | Each Lambda has its own IAM role with only the DynamoDB actions and table/index ARNs it needs; no wildcards. |
| SR-8 | All input validated with zod schemas at the API boundary; unknown fields rejected. |
| SR-9 | API Gateway throttling (default 20 req/s, burst 40) and CORS restricted to the Amplify domain and localhost. |
| SR-10 | Error responses never include stack traces, AWS error text or internal IDs. |
| SR-11 | Logs never include tokens, device IDs or request bodies. |
| SR-12 | HTTPS only; security headers (CSP, X-Content-Type-Options, Referrer-Policy, frame-ancestors) set on Amplify. |
| SR-13 | Simulation and reset endpoints are disabled outside `demo`/`dev` stages and require the `branch-manager` or `area-manager` role. |
| SR-14 | Dependency audit (`npm audit`) and secret scanning (gitleaks) run in CI; high or critical findings block merge. |

---

## Error scenarios

Every API error uses the envelope `{ "error": { "code", "message", "requestId" } }` (design.md section 5).

| ID | Scenario | Code | HTTP | Expected behaviour |
| --- | --- | --- | --- | --- |
| E-1 | Request body or parameters fail validation | `VALIDATION_FAILED` | 400 | Field-level message; nothing written |
| E-2 | Branch, counter or ticket does not exist | `NOT_FOUND` | 404 | Friendly "not found" page or message |
| E-3 | Service not offered at branch | `SERVICE_NOT_OFFERED` | 422 | Ticket not created |
| E-4 | Device already has 3 active tickets | `TICKET_LIMIT_REACHED` | 429 | Message suggests cancelling an old ticket |
| E-5 | Cancel a ticket that is not waiting | `TICKET_NOT_CANCELLABLE` | 409 | Ticket unchanged |
| E-6 | Call next on a closed counter | `COUNTER_CLOSED` | 409 | Prompt to open counter |
| E-7 | Call next / close / switch while serving | `COUNTER_BUSY` | 409 | Prompt to finish current customer |
| E-8 | Call next with empty queue | `QUEUE_EMPTY` | 409 | Button disabled; message shown |
| E-9 | Complete / no-show / transfer with no current ticket | `NO_CURRENT_TICKET` | 409 | Console refreshes |
| E-10 | Concurrent update lost a race (conditional write failed) | `CONFLICT` | 409 | Client refetches and shows latest state |
| E-11 | Missing or expired sign-in | `UNAUTHENTICATED` | 401 | Redirect to sign-in |
| E-12 | Role or branch scope not allowed | `FORBIDDEN` | 403 | "You don't have access" message |
| E-13 | Too many requests | `RATE_LIMITED` | 429 | Client backs off and retries GETs |
| E-14 | Simulation/reset called outside demo stage | `NOT_AVAILABLE` | 403 | Controls hidden in UI |
| E-15 | Unexpected server error | `INTERNAL_ERROR` | 500 | Generic message; details only in logs |
| E-16 | Network offline or API unreachable | (client) | — | Keep last data, show "Reconnecting…" banner, retry with backoff |

---

## Out of scope for the MVP

- Real pawning, remittance, payment, insurance or any money movement; integration with Cebuana systems.
- Customer accounts, KYC, ID scanning, biometrics.
- SMS, email or push notifications (the ticket page updates in the browser instead).
- Appointment booking for a future time slot.
- Machine-learning forecasting services (forecasting is statistical, see design.md).
- Native mobile apps; languages other than English.
- Queue display screens / kiosks in the branch (could reuse the ticket page later).
