---
inclusion: always
---

# Product: BranchPulse

**Event:** Cebuana ICON Hackathon 2026
**Category:** Branch of the Future
**Team:** PENTAGRAM

> Status: working definition. Items marked **(ASSUMPTION)** are the architect's best
> reading and must be confirmed by the team before implementation. See
> "Open decisions" at the bottom.

## One-line pitch

BranchPulse gives branch staff and managers a live "pulse" of each branch (queue,
service demand, wait times and branch health) and lets customers check in and
pick a branch before they walk in, so branches serve more people faster with the
same staff.

## Business objectives

1. **Shorten customer wait time** at the branch by making queue and demand visible
   in real time and letting customers pre-queue digitally.
2. **Improve staff allocation** by showing managers which services (pawning,
   remittance send/receive, bills payment, insurance, etc.) are driving load right now
   and at what times of day. **(ASSUMPTION: service list)**
3. **Give area/regional managers a multi-branch view** so they can spot overloaded
   or under-used branches and act early.
4. **Demonstrate a credible, deployable "branch of the future" prototype** within the
   hackathon timeframe, on AWS serverless, with zero real customer data.

### Success measures for the demo

- A customer can check in to a branch queue from a phone in under 60 seconds.
- A teller can call the next customer and mark a transaction complete in two taps.
- A branch manager dashboard updates within a few seconds of a queue change.
- Judges can see estimated wait time per branch and per service.

## Target users

| User | Description | Primary needs |
| --- | --- | --- |
| **Walk-in customer** | Person visiting a branch for a transaction | Know wait time before leaving home, join the queue remotely, get notified when it is their turn |
| **Teller / frontliner** | Staff serving customers at the counter | Simple queue control: call next, skip, complete, transfer to another service |
| **Branch manager** | Runs one branch | Live view of queue length, wait time, staff on counters, service mix; daily summary |
| **Area / regional manager** | Oversees many branches | Compare branches, find hotspots, see trends |
| **Hackathon judge** (demo audience) | Evaluates the solution | Clear story, working demo, sound architecture and security |

## Core features (MVP scope for the hackathon)

1. **Branch directory and live status**
   - List of (mock) branches with location, open hours, current queue length and
     estimated wait time per service.
2. **Digital queue check-in (customer)**
   - Choose branch and service, receive a queue ticket number and estimated wait.
   - View ticket status. No login required; ticket identified by a random token.
3. **Teller queue console**
   - Call next, mark served, mark no-show, transfer to another service queue.
4. **Branch manager dashboard**
   - Live queue per service, average wait and serve times, tickets served today,
     simple charts by hour.
5. **Multi-branch overview (area manager)**
   - Table/map of branches ranked by load, with drill-down to a branch dashboard.
6. **Wait-time estimate (business logic)**
   - Rule-based estimate from queue length, active counters and rolling average
     service time. No machine learning in MVP.
7. **Seeded demo data**
   - Scripted generator that creates fake branches, staff and queue traffic so the
     demo looks alive.

## Scope boundaries

### In scope

- Web app (responsive, mobile-first for the customer view) built in React + TypeScript.
- AWS serverless backend (API Gateway, Lambda, DynamoDB) hosted via AWS Amplify.
- Synthetic data only.
- Simple role-based access for staff views (teller, branch manager, area manager).

### Out of scope (do not build)

- Real financial transactions: no actual pawning, remittance, payments or KYC.
- Integration with Cebuana core systems, real branch databases or real customer records.
- Native iOS/Android apps.
- Real SMS/email delivery to real phone numbers (simulate or use sandbox only).
- Machine-learning forecasting (may be shown as a "future roadmap" slide only).
- Payment processing, ID verification, biometrics.
- Multi-language support beyond English (and optionally Filipino UI strings) **(ASSUMPTION)**.

### Guardrails for Kiro and contributors

- If a requested feature is not in "Core features", flag it as scope creep and ask
  before building.
- Prefer a smaller feature that works end-to-end in the demo over a larger one
  that is half done.
- Never introduce real customer, staff or branch personal data (see `security.md`).

## Glossary

| Term | Meaning |
| --- | --- |
| Branch | A physical service location (mock data only) |
| Service | A transaction type offered at a branch, e.g. pawning, remittance, bills payment |
| Ticket | A customer's place in a service queue at a branch |
| Counter | A teller station currently serving one service |
| Pulse | The live aggregate status of a branch (queue, wait, throughput) |

## Open decisions

1. Confirm the core problem statement and pitch above match the team's concept.
2. Confirm the list of services to model.
3. Confirm whether customer notification ("your turn is near") is in MVP, and how
   (in-app only vs. SMS sandbox).
4. Confirm whether staff log in (Cognito) or use a demo role switcher.
5. Hackathon deadline and demo format (live vs. recorded).
