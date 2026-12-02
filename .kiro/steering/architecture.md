---
inclusion: always
---

# Architecture: BranchPulse

## Overview

BranchPulse is a single repository with a React + TypeScript frontend and an AWS
serverless backend. The frontend is hosted on **AWS Amplify Hosting**. The backend
is **API Gateway -> Lambda (Node.js, TypeScript) -> DynamoDB**.

```
 Browser (React + TS SPA)
        |
        |  HTTPS (JSON)
        v
 AWS Amplify Hosting  (static assets, CI/CD from GitHub)
        |
        v
 Amazon API Gateway  (REST API, CORS, request validation, throttling)
        |
        v
 AWS Lambda functions  (Node.js 20, TypeScript, one handler per route group)
        |
        v
 Amazon DynamoDB  (on-demand capacity)
```

Optional, decide before use (see Open decisions): Amazon Cognito for staff auth,
API Gateway WebSocket API or polling for live updates, EventBridge Scheduler for the
demo traffic generator.

## Layering and separation of concerns

The code is split into three layers. Dependencies point **inward only**:
`frontend -> api contract <- backend handlers -> business logic (domain) -> repositories`.

| Layer | Location | Responsibility | Must NOT |
| --- | --- | --- | --- |
| **Frontend** | `frontend/` | UI, routing, client state, calling the API | Contain business rules such as wait-time calculation; talk to DynamoDB or AWS SDK directly |
| **Backend handlers** | `backend/src/handlers/` | Parse and validate HTTP input, call domain services, map results/errors to HTTP responses | Contain business rules; build DynamoDB queries inline |
| **Business logic (domain)** | `backend/src/domain/` | Pure TypeScript: queue rules, wait-time estimates, ticket state machine | Import AWS SDK, read env vars, know about HTTP |
| **Data access (repositories)** | `backend/src/repositories/` | DynamoDB reads/writes, key design, mapping items to domain types | Contain business decisions |
| **Shared contract** | `shared/` | API request/response types and validation schemas used by both sides | Contain runtime logic beyond schemas |

Keeping the domain layer pure lets us unit test it without AWS and reuse it if we
later swap storage or add a WebSocket push.

## Proposed repository layout

```
/
├── .kiro/steering/            # These steering files
├── frontend/                  # React + TypeScript (Vite)
│   ├── src/
│   │   ├── app/               # App shell, routing, providers
│   │   ├── features/          # Feature folders: branches/, queue/, teller/, dashboard/
│   │   ├── components/        # Shared presentational components
│   │   ├── hooks/             # Shared hooks
│   │   ├── services/api/      # Typed API client (only place that calls fetch)
│   │   └── lib/               # Utilities, formatters
│   └── tests/
├── backend/
│   ├── src/
│   │   ├── handlers/          # Lambda entry points (thin)
│   │   ├── domain/            # Pure business logic
│   │   ├── repositories/      # DynamoDB access
│   │   ├── lib/               # Logger, error types, config loader
│   │   └── seed/              # Synthetic data generator
│   └── tests/
├── shared/                    # API types + zod schemas
├── infra/                     # IaC (see Open decisions)
└── amplify.yml                # Amplify build spec
```

## Frontend

- **React 18 + TypeScript (strict)**, bundled with **Vite**.
- Routing with React Router. Server state with TanStack Query (caching, polling,
  retries). Local UI state with React state/context; no global store unless needed.
- All HTTP calls go through `frontend/src/services/api/`, typed from `shared/`.
- API base URL comes from `import.meta.env.VITE_API_BASE_URL`, set in Amplify
  environment settings. Never hardcode URLs or keys.
- Styling: **to be decided** (Tailwind CSS recommended for speed).

## Backend

- **AWS Lambda, Node.js 20 runtime, TypeScript**, bundled with esbuild.
- **API Gateway REST API** with CORS restricted to the Amplify domain(s) and
  `localhost` for development. Enable throttling (rate and burst limits).
- One Lambda per route group (e.g. `branches`, `tickets`, `teller`, `dashboard`)
  rather than one per endpoint, to limit cold starts and IaC size.
- Every handler: validate input with the shared zod schema, call a domain service,
  return a consistent JSON envelope (see `development-standards.md`).
- Structured JSON logging (no personal data in logs).

### Draft API (v1)

| Method | Path | Purpose | Caller |
| --- | --- | --- | --- |
| GET | `/v1/branches` | List branches with live pulse summary | Public |
| GET | `/v1/branches/{branchId}` | Branch details and per-service queue | Public |
| POST | `/v1/branches/{branchId}/tickets` | Join a service queue | Public |
| GET | `/v1/tickets/{ticketToken}` | Ticket status and estimated wait | Public (token holder) |
| POST | `/v1/branches/{branchId}/counters/{counterId}/call-next` | Call next ticket | Teller |
| PATCH | `/v1/tickets/{ticketId}` | Mark served / no-show / transfer | Teller |
| GET | `/v1/branches/{branchId}/dashboard` | Manager metrics | Branch manager |
| GET | `/v1/regions/{regionId}/overview` | Multi-branch overview | Area manager |

## Data model (DynamoDB)

Single-table design, on-demand billing, table name from env var `TABLE_NAME`.

| Entity | PK | SK | Notes |
| --- | --- | --- | --- |
| Branch | `BRANCH#{branchId}` | `META` | name, region, hours, services offered |
| Service queue state | `BRANCH#{branchId}` | `QUEUE#{serviceCode}` | counters active, next number, rolling avg service time |
| Ticket | `BRANCH#{branchId}` | `TICKET#{serviceCode}#{createdAt}#{ticketId}` | status, number, timestamps, no personal data |
| Ticket lookup | GSI1PK `TICKETTOKEN#{token}` | GSI1SK `TICKET` | public status lookup by random token |
| Daily metrics | `BRANCH#{branchId}` | `METRIC#{yyyy-mm-dd}#{hour}` | counts, average waits |
| Region index | GSI2PK `REGION#{regionId}` | GSI2SK `BRANCH#{branchId}` | multi-branch overview |

- Use conditional writes / transactions when issuing ticket numbers to avoid
  duplicates.
- Use TTL on ticket items (e.g. 7 days) to keep data minimal.

## Hosting and deployment

- **AWS Amplify Hosting** connected to the GitHub repo; `main` deploys to the demo
  environment, pull requests get preview builds if enabled.
- Backend deployed by IaC (see Open decisions). Each environment (`dev`, `demo`)
  has its own stack, table and API stage.
- Region: **to be decided** (ap-southeast-1 Singapore recommended for latency to the
  Philippines).

## Live updates

MVP uses **polling via TanStack Query** (e.g. every 5 seconds on dashboards and the
ticket page). WebSocket push is a stretch goal only.

## Open decisions

1. **Infrastructure as code tool:** Amplify Gen 2 (TypeScript, CDK-based) vs. AWS CDK
   vs. AWS SAM vs. Serverless Framework. Recommendation: Amplify Gen 2 if the team
   is comfortable with it, otherwise AWS CDK.
2. **Staff authentication:** Amazon Cognito user pool with groups vs. demo role switcher.
3. **Live updates:** polling (recommended for MVP) vs. API Gateway WebSocket.
4. **AWS region** and AWS account ownership (whose account, budget alerts).
5. **Styling/UI library:** Tailwind CSS, MUI, or Chakra.
6. **Package manager and monorepo tooling:** npm workspaces vs. pnpm.
