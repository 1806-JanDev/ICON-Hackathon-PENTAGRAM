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

```bash
cd frontend
npm install
npm run dev        # http://localhost:5173
npm test           # unit + UI flow tests (Vitest)
npm run lint
npm run build      # type check + production build into frontend/dist
```

Requires Node.js 20 or newer.

## Frontend structure

```
frontend/src/
├── app/             # App root and route table
├── components/
│   ├── layout/      # AppShell (header, sub-nav, mobile menu), demo controls
│   └── ui/          # Design system: Button, Card, Badge, StatCard, fields, Switch, BarChart, Toast…
├── domain/          # Pure business logic: queue rules, wait estimates, metrics, staffing insights
├── data/            # Synthetic seed data (seeded random, repeatable)
├── state/           # Demo store (React context) + localStorage persistence + traffic simulation
├── features/        # Pages by role: home, customer, employee, manager
└── lib/             # Formatting helpers
```

`domain/` has no React or browser dependencies, so it can move to `shared/` or
`backend/src/domain/` unchanged when the API Gateway + Lambda backend is built.
The store's action functions are the seam where API calls will replace local
state.

## Design system

Colours are defined once as tokens in `frontend/tailwind.config.ts` (`brand`,
`pulse.calm|busy|crowded`). Components in `components/ui` use those tokens and
are exported from `components/ui/index.ts`; pages compose them rather than
styling raw elements.
