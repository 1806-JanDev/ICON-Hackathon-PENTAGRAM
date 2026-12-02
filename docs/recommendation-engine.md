# BranchPulse operational recommendation engine

> Recommendations are **advice**. Nothing changes until a **branch manager
> approves** an item, and the engine **never proposes a staff member for a
> service their training does not cover, or when their training is not
> recorded**. All staff, branches and numbers are synthetic demo data.

Code: `shared/src/domain/recommendations.ts` (engine),
`shared/src/domain/recommendation-approval.ts` (approval),
`shared/src/domain/workforce.ts` (staff training and seating).
Tests: `shared/tests/recommendations.test.ts`.
API: `GET /v1/branches/{branchId}/recommendations`,
`POST /v1/branches/{branchId}/recommendations/{recommendationId}/approve`,
`GET /v1/branches/{branchId}/staff`.

## 1. Staff training (decision D12)

Each staff member has `qualifications`: the services they are trained for, or
`null` when training is not recorded. The engine treats `null` the same as
"not trained" (`isQualified` is true only for a known match). Status is
derived: **on counter** (seated at an open counter), **available**, or **on break**.

Manual counter changes are also checked: a manager cannot give a counter a
service its seated teller is known not to be trained for (`NOT_QUALIFIED`).

## 2. Steps

The engine runs on the prediction engine's hourly output
([prediction-engine.md](prediction-engine.md)) for each service.

**Step 1: high workload.** A service has high workload if any of:
- the wait for someone joining now is 15 min or more (the "busy" threshold);
- people are waiting and no counter can serve them;
- this hour or next is forecast at 85% utilisation or more;
- arrivals are expected next hour and no counter can serve them.

**Step 2: insufficient eligible capacity.**

    required = max(counters needed this hour or next at 85% utilisation,
                   ceil(waiting × service minutes / 15))      # wait under 15 min
    gap      = required − effective counters                   # primary + backup × share

A recommendation is made only when workload is high **and** `gap > 0`.

**Step 3: trained, available staff.** Candidates for a service, least
disruptive first:

| Order | Change | Who qualifies | Capacity gained |
| --- | --- | --- | --- |
| 1 | **Open a closed counter** with an available teller | Available (not seated, not on break) and trained for the service | 1 counter |
| 2 | **Add the service as a backup** at an open counter | Seated teller trained for it; their own service is under 85% busy next hour and under a 15-min wait | backup share (default 0.5) |
| 3 | **Switch an idle counter** to the service | Seated teller trained for it; idle; their service still stays under 85% and 15 min after losing the counter (it keeps that service as a backup) | 1 (0.5 if already a backup) |

Each counter and each person is used at most once. Up to 2 changes per
service, until the gap is covered, and at most 5 overall, most urgent first
(priority 1: wait 30+ min or no counter; 2: wait 15+ min; 3: forecast only).

If no change is possible, the engine gives **advice only** ("consider calling
in trained staff"), which cannot be approved.

**Step 4: explanation.** Every item lists, in order: the workload now, the
next-hour need, the capacity gap, why this person and counter were chosen,
and who was not proposed and why (training not recorded, not trained for the
service, on a break).

**Step 5: estimated impact.** Using the same wait and utilisation formulas as
the prediction engine:

    wait before/after        = ceil(waiting × S / c)  vs  ceil(waiting × S / (c + gain))
    utilisation before/after = next-hour arrivals × S / (c × 60)  vs  … / ((c + gain) × 60)

A counter switched away also shows the effect on its own service. When several
items target one service, each item's "before" includes the items above it.

## 3. Approval

`POST …/approve` (branch managers only; tellers and area managers get `FORBIDDEN`):
1. re-runs the engine and refuses an item that no longer applies (`CONFLICT`);
2. refuses advice-only items (`CONFLICT`);
3. re-checks that the staff member is trained for the service (`NOT_QUALIFIED`);
4. applies the change: set the counter's service, seat the teller, open the counter;
   or add the backup service; or switch the primary service.

The dashboard shows "Review and approve", then the reasons and an explicit
"Approve" / "Cancel" step.

## 4. Assumptions and limitations

- Training records are synthetic and assumed accurate when present; the engine cannot know about skills that are not recorded, by design.
- Impact is a model estimate (fluid queue, average service time, no breaks); real waits vary.
- A backup counter is assumed to give a fixed share of its time (default 50%) to backup services.
- The engine looks one hour ahead; it does not plan shifts or breaks, and does not move people between branches.
- Staff on break are never proposed; the engine does not suggest ending a break.
- It does not consider staff preferences, fatigue, labour rules or seniority. Those stay with the manager, which is why approval is required.
