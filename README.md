# BranchPulse

Cebuana ICON Hackathon 2026 · Category: Branch of the Future · Team PENTAGRAM

BranchPulse shows live branch queues and wait times, lets customers get a queue
ticket from their phone, and gives tellers and branch managers the tools to keep
lines moving. Product, architecture, coding and security rules live in
[`.kiro/steering/`](.kiro/steering/).

> **Demo data only.** Every branch, staff member and ticket in this app is
> synthetic. Do not add real customer or branch data (see `security.md`).

## Current status

The **frontend foundation** is in [`frontend/`](frontend/). It runs entirely in
the browser on synthetic demo data; there is no backend yet. Queue state is kept
in `localStorage` so a ticket survives a refresh.

| Area | Route | What works |
| --- | --- | --- |
| Home | `/` | Network summary, entry to each role |
| Customer | `/customer` | Search, filter by region and service, sort by shortest wait |
| | `/customer/branches/:branchId` | Live wait per service, get a ticket |
| | `/customer/tickets/:token` | Ticket number, place in line, estimated wait, "it's your turn", cancel |
| | `/customer/tickets` | Tickets created on this device |
| Employee | `/employee` | Pick branch and counter, open/close counter, call next, complete, no-show, transfer, switch service, live queue |
| Manager | `/manager` | KPIs, staffing suggestions, queues by service, served-per-hour chart, open/close and reassign counters |
| | `/manager/branches` | All branches ranked by load, filter by region |

Header controls: **Simulate traffic** (fake walk-ins and tellers so the demo moves
on its own) and **Reset demo data**.

## Run it

The repo is an npm workspace with two packages: `shared/` (domain logic, API
schemas) and `frontend/` (React app).

```bash
npm install                       # from the repo root
npm run dev --workspace frontend  # http://localhost:5173
npm test                          # all workspaces (Vitest)
npm run lint
npm run typecheck
npm run build                     # production build into frontend/dist
```

Requires Node.js 20 or newer.

## Shared package (`shared/`)

Pure TypeScript with no React or AWS dependencies, used by the frontend now and
by the Lambda backend later (spec decision D7):

- `src/domain/`: queue rules, wait estimates, metrics, forecast, staffing
  recommendations, demand model, seed data and simulation
  (spec design.md sections 7 to 10)
- `src/schemas.ts`: zod schemas and types for every API route (design.md section 5)
- `src/views.ts`: maps domain state to API response shapes

## Frontend structure

```
frontend/src/
├── app/             # App root and route table
├── components/
│   ├── layout/      # AppShell (header, sub-nav, mobile menu), demo controls
│   └── ui/          # Design system: Button, Card, Badge, StatCard, fields, Switch, BarChart, Toast…
├── services/        # DataSource interface, LocalDataSource (in-browser demo backend), TanStack Query hooks
├── features/        # Pages by role: home, customer, employee, manager
└── lib/             # Formatting helpers
```

Pages read data only through the hooks in `services/queries.ts`, which call a
`DataSource`. Today that is `LocalDataSource` (demo data in the browser); the
AWS API will plug in as `ApiDataSource` without page changes (decision D10).

## Design system

Colours are defined once as tokens in `frontend/tailwind.config.ts` (`brand`,
`pulse.calm|busy|crowded`). Components in `components/ui` use those tokens and
are exported from `components/ui/index.ts`; pages compose them rather than
styling raw elements.
