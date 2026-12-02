# BranchPulse what-if simulator

> Compares **scenario A** (the branch's counters and staff now) with
> **scenario B** (changes a branch manager is considering) by playing **the
> same simulated customers** through both. Every number is measured from the
> simulation; there are no fixed or assumed improvements. The simulator only
> reads data and never changes the branch. All branches, staff and numbers are
> synthetic demo data.

Code: `shared/src/domain/whatif.ts`. Tests: `shared/tests/whatif.test.ts`,
`frontend/tests/services/local-data-source.test.ts`, `frontend/tests/ui/flows.test.tsx`.
Screen: **Manager → What-if** (`/manager/what-if?branch=…`).
API: `POST /v1/branches/{branchId}/what-if` with `{ horizonMinutes?: 60 | 120 | 180, scenarioB: CounterPlan[] }`
(permission `whatif:run`, branch managers only).

## 1. Method (decision D13, approved)

A discrete-event simulation, run **30 times with fixed seeds** (results are averages).

For each run:

1. **Draw one customer stream.** Customers already waiting (with the time they
   have already waited) plus new arrivals for the window. Arrivals per service
   follow a Poisson process at the prediction engine's forecast rate for each
   hour ([prediction-engine.md](prediction-engine.md)): synthetic history
   adjusted by how busy today has been. Each customer's service time is drawn
   once, log-normal around the configured duration for that service.
2. **Play the same stream through A and through B.** When a counter is free it
   calls the next customer by the branch's call policy, as the live queue
   does (primary-first or longest-wait). Customers already at a counter finish
   there first. After the window, arrivals stop and the remaining line is
   served (for at most 8 hours).
3. **Measure** each scenario from what happened to the customers.

Because A and B see identical customers in every run (same arrival times,
services and service times), any difference comes only from the counter and
staff allocation. The result also reports in how many of the 30 runs B's
average wait was lower than A's.

## 2. Measures

| Measure | How it is calculated |
| --- | --- |
| Average waiting time | Mean of (called − joined) over served customers, averaged over runs. Also the 90th percentile. |
| Queue clearance time | Minutes until the last customer in the stream is finished. "Not all served" when some customers' service has no open counter. |
| Customer throughput | Customers finished within the window ÷ window hours. |
| Counter utilisation | Busy minutes within the window ÷ (open counters × window). |
| Workload distribution | Busy minutes per counter, split by service, and customers finished per counter. |
| Customers not served | Customers whose service no open counter handles (or still waiting after play-out). |

The screen shows a summary written from these measured numbers, an A/B table
with differences and bars, the waiting line over time, average wait by
service, and workload per counter.

## 3. Scenario B checks

Scenario B must list each counter once. It is refused when:
- a teller is **known not to be trained** for a service at their counter (`NOT_QUALIFIED`);
- an open counter has no teller, a teller is on a break, or one person is at two counters (`VALIDATION_FAILED`);
- a service is not offered at the branch.

A teller whose **training is not recorded** can be simulated, with a warning
that this can never be recommended or applied automatically (decision D12).

"Start from recommendations" fills B with the recommendation engine's
approvable actions, applied exactly as approval would apply them, so a manager
can test advice before approving it on the dashboard.

## 4. Assumptions and limitations

- Synthetic history and configured service times; not trained on or validated against real Cebuana data. Results are estimates for comparing options, not predictions of exact waits.
- No breaks, no-shows, transfers or mid-window changes; every teller works at the configured speed.
- A counter gives its full time to whichever customer it calls; backup services are not capped at a share (the live wait estimate uses a 50% share).
- Arrivals are random around the forecast; unusual days (holidays, paydays not in the history) are not modelled.
- Outside business hours the window is simulated as if it started at 11:00 with usual demand.
- 30 runs keep the average stable for comparison; small differences (well under a minute) should be read as "about the same".
