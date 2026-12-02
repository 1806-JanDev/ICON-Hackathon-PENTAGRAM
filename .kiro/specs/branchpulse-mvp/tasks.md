# Implementation Plan: BranchPulse MVP

Each task is small, independently testable, ordered by dependency, and lists the
requirements it satisfies (`_Requirements:_`) and how we know it is done (`Done when:`).
Work tasks top to bottom; a task may start only when the tasks it depends on are done.

Legend: `[x]` done · `[ ]` to do · **Blocked by Dx** = depended on that design decision in design.md section 1 (all approved 2026-12-02).

> The frontend foundation from PR #1 (in-browser demo store, customer, teller and manager
> screens) already covers parts of R1–R7, R12 and R13. Tasks 2–3 refactor it rather than
> rebuild it.

---

## Phase 0 — Approval gate

- [x] 0. Review and approve design decisions D1–D10 (approved by Whiz, 2026-12-02)
  - Team reviews design.md section 1 and marks each decision APPROVED or CHANGED.
  - Done when: every row in design.md section 1 shows APPROVED (or the replacement decision) with reviewer name and date.
  - _Requirements: all_

## Phase 1 — Shared domain (no AWS)

- [ ] 1. Create the `shared/` workspace package — **Blocked by D7**
  - Add npm workspaces at repo root (`shared`, `frontend`, later `backend`); move `frontend/src/domain` to `shared/src/domain`; update imports.
  - Done when: `npm test`, `npm run lint` and `npm run build` pass in `frontend`, and `shared` has its own passing test script.
  - _Requirements: NFR-7, NFR-8_

- [ ] 2. Add zod schemas and API types to `shared/src/schemas.ts`
  - Schemas for every request/response in design.md section 5 and the error envelope; `.strict()` objects; derive TS types with `z.infer`.
  - Done when: schema tests accept one valid example and reject one invalid and one unknown-field example per route.
  - _Requirements: SR-8, E-1, R2.2, R3.1, R5, R6, R7, R8, R9, R10_

- [ ] 3. Extend the queue domain to the spec
  - Add `TICKET_LIMIT_REACHED` (max 3 active per device), explicit error codes matching E-codes, rolling average service time for wait estimates, "busy when unstaffed line" pulse rule.
  - Done when: unit tests cover each rule and error code; property test (fast-check) shows FIFO order, unique numbers and no ticket on two counters over 1,000 random operation sequences.
  - _Requirements: R2.5, R2.6, R2.7, R3.5, R5.4, R6.1–R6.8, design 7_

- [ ] 4. Implement the forecasting module — **Blocked by D5**
  - `forecastDay(history, today, now, queue, counters)` per design.md section 8, including weekday weighting, today ratio, fluid queue projection, counters needed and low-confidence fallback.
  - Done when: unit tests with hand-computed fixtures match expected arrivals, projected queue and counters needed; fallback test passes with < 7 days of data.
  - _Requirements: R8.1–R8.4_

- [ ] 5. Implement the recommendation module
  - `recommend(pulse, forecast, counters)` per design.md section 9: four rules, priority order, counter selection, cap 5, de-duplication.
  - Done when: one test per rule, one for the cap, one for "no spare counter", and one asserting nothing is applied automatically (pure output only).
  - _Requirements: R9.1–R9.6_

- [ ] 6. Implement the demand model, seed and simulation tick
  - Poisson arrivals and log-normal service times from design.md section 10; 28-day hourly history; `simulateTick(state, rng, Δ)`.
  - Done when: same seed gives identical output; average simulated arrivals over 1,000 hours are within 5% of the model rate; seed contains no name/phone/email fields.
  - _Requirements: R12.1–R12.3, SR-1, SR-3_

## Phase 2 — Frontend on the new domain (still no AWS)

- [ ] 7. Introduce the `DataSource` interface with `LocalDataSource` — **Blocked by D10**
  - Wrap the current demo store; move pages to hooks (`useBranches`, `useTicket`, `useCounterActions`, …) built on TanStack Query.
  - Done when: all existing UI flow tests pass unchanged against `LocalDataSource`.
  - _Requirements: R1–R7, NFR-7_

- [ ] 8. Add device ID and ticket limit to check-in
  - Random UUID device ID in localStorage (with in-memory fallback); show `TICKET_LIMIT_REACHED` message.
  - Done when: UI test creates 3 tickets, the 4th shows the limit message; My tickets lists only this device's tickets.
  - _Requirements: R2.6, R4.1–R4.3, SR-3, SR-4_

- [ ] 9. Add forecast panel and recommendation list to the manager dashboard
  - `ForecastChart` (arrivals vs capacity per hour) and `RecommendationList`; "estimate based on demo data" label; low-confidence badge.
  - Done when: component tests render forecast and recommendations from fixtures; Playwright screenshot at 390 px has no horizontal scroll.
  - _Requirements: R8.1, R8.3, R8.4, R9.5, R13.1_

- [ ] 10. Add loading, error and offline states everywhere
  - `Skeleton`, `ErrorState`, `ConnectionBanner`; retry GETs with backoff.
  - Done when: component tests show each state for branch finder, ticket page, teller console and dashboard.
  - _Requirements: R13.4, R13.5, E-15, E-16_

## Phase 3 — AWS foundation

- [ ] 11. Set up AWS account access and budget — **Blocked by D8**
  - IAM Identity Center users with MFA, USD 10 budget alert, region ap-southeast-1.
  - Done when: each team member can sign in with SSO; budget alert email confirmed.
  - _Requirements: NFR-5, SR-2_

- [ ] 12. Scaffold infrastructure as code — **Blocked by D1**
  - Amplify Gen 2 backend in `amplify/` with stages `dev` and `demo`; Amplify Hosting connected to GitHub `main`; security headers.
  - Done when: `demo` stage deploys from `main` and serves the SPA over HTTPS with CSP and other headers present.
  - _Requirements: BR-5, NFR-4, SR-12_

- [ ] 13. Create the DynamoDB table and indexes — **Blocked by D9**
  - Table, GSI1–GSI3, TTL `expiresAt`, on-demand billing, per stage.
  - Done when: deployed table matches design.md section 4 (checked with `aws dynamodb describe-table`).
  - _Requirements: NFR-10, design 4_

- [ ] 14. Create the Cognito user pool and demo users — **Blocked by D2**
  - Groups `teller`, `branch-manager`, `area-manager`; attributes `branchId`, `regionIds`; three synthetic demo users; passwords stored outside the repo.
  - Done when: each demo user can sign in and their ID token carries the right group and attributes.
  - _Requirements: R11.1, R11.4, SR-2, SR-5_

## Phase 4 — Backend

- [ ] 15. Backend package skeleton and cross-cutting libs
  - `backend/` workspace: `config.ts` (env validation), `errors.ts`, `http.ts` (envelope + error mapping), `logger.ts` (JSON, no tokens/bodies), `auth.ts` (claims → `StaffContext`).
  - Done when: unit tests show each AppError maps to the right HTTP status and code, unknown errors become `INTERNAL_ERROR` without details, and logs omit tokens.
  - _Requirements: E-1…E-15, NFR-9, SR-10, SR-11_

- [ ] 16. Repositories with DynamoDB Local tests
  - `BranchRepository`, `CounterRepository`, `TicketRepository` (incl. sequence, device guard), `HistoryRepository`.
  - Done when: integration tests against DynamoDB Local pass for access patterns A1–A10, including the call-next race (2 parallel calls → each ticket on one counter).
  - _Requirements: R2.5, R6.8, design 4.3_

- [ ] 17. Public customer API (`public-fn`)
  - Routes in design.md 5.1 with zod validation, throttling and CORS.
  - Done when: handler tests cover success and E-1, E-2, E-3, E-4, E-5 for each route; deployed `dev` stage answers `GET /v1/branches`.
  - _Requirements: R1, R2, R3, R4, SR-8, SR-9_

- [ ] 18. Staff counter and teller API (`staff-fn`)
  - Routes in design.md 5.2 for counters, call-next, complete, no-show, transfer, queue; scope checks.
  - Done when: handler tests cover every error code (E-6…E-12) and a teller from branch A gets `FORBIDDEN` on branch B.
  - _Requirements: R5, R6, R11.3, SR-6_

- [ ] 19. Insights API (`insights-fn`)
  - Dashboard, forecast (60 s cache), recommendations, region overview; read-only IAM.
  - Done when: handler tests return expected payloads from seeded fixtures; area-manager is read-only and region-scoped.
  - _Requirements: R7, R8, R9, R10, SR-6, SR-7_

- [ ] 20. Demo API (`demo-fn`) — **Blocked by D4**
  - `POST /demo/reset` and `POST /demo/simulation/tick`; disabled outside demo/dev; 3-second tick guard.
  - Done when: tests show reset reseeds, tick changes queues, and calls in a stage flagged production return `NOT_AVAILABLE`.
  - _Requirements: R12.3–R12.5, SR-13, E-14_

- [ ] 21. Least-privilege IAM review
  - One role per function with explicit actions and table/index ARNs; no `*`.
  - Done when: checklist in security.md is ticked for each function and a reviewer signs off in the PR.
  - _Requirements: SR-7_

## Phase 5 — Connect frontend to API

- [ ] 22. Implement `ApiDataSource` and typed API client
  - Uses shared schemas to parse responses; `VITE_API_BASE_URL`, `VITE_DATA_SOURCE`.
  - Done when: the same UI flow tests pass against `ApiDataSource` with a mocked fetch, and against the `dev` stage manually.
  - _Requirements: R1–R10, D10_

- [ ] 23. Staff sign-in and route guards — **Blocked by D2**
  - Sign-in page, `RequireRole`, sign-out, `/staff/me`; hide demo controls for non-managers.
  - Done when: unauthenticated visit to `/employee` redirects to sign-in; teller cannot open `/manager`; each demo user lands on their view.
  - _Requirements: R11.1–R11.5, E-11, E-12_

- [ ] 24. Polling and freshness — **Blocked by D3**
  - 5 s polling for live views, 60 s for forecast, pause when tab hidden.
  - Done when: E2E test shows a teller call reflected on the customer ticket page within 10 s.
  - _Requirements: R1.7, R3.3, R7.5, NFR-2_

- [ ] 25. Server-driven simulation toggle
  - "Simulate traffic" calls `/demo/simulation/tick` every 5 s while on.
  - Done when: two browsers watching the same branch see the same queue changes.
  - _Requirements: R12.3, BR-6_

## Phase 6 — Quality and demo readiness

- [ ] 26. CI pipeline
  - GitHub Actions: lint, type check, unit/handler tests, DynamoDB Local integration tests, gitleaks, npm audit.
  - Done when: a PR shows all checks; a planted fake secret in a test branch fails gitleaks.
  - _Requirements: SR-14, NFR-7_

- [ ] 27. End-to-end and accessibility tests
  - Playwright flows from design.md section 11 plus axe-core on every page; mobile 390 px.
  - Done when: all E2E tests pass against `dev`; zero serious/critical axe violations.
  - _Requirements: R13.1–R13.3, BR-1–BR-4_

- [ ] 28. Load smoke test
  - 50 virtual users for 5 minutes on `demo`.
  - Done when: p95 read < 500 ms, p95 write < 800 ms, error rate 0%.
  - _Requirements: NFR-1, NFR-3_

- [ ] 29. Seed the demo stage and rehearse the pitch
  - Reset with a fixed seed; run the scripted demo (customer → teller → manager recommendation → overview) twice.
  - Done when: the full script runs end to end with no errors and judges' demo accounts work.
  - _Requirements: BR-1–BR-6, R12.1_
