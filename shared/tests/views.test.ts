import { describe, expect, it } from 'vitest';
import { createDemoState } from '../src/domain/seed';
import * as s from '../src/schemas';
import * as v from '../src/views';
import { at } from './fixtures';

/** Every view must satisfy its API schema, so local and API data sources agree. */
describe('views match API schemas', () => {
  const now = at(13);
  const state = createDemoState(now, 11);
  const branch = state.branches[0]!;
  const waiting = state.tickets.find((t) => t.status === 'waiting')!;
  const app = { ...waiting, deviceId: '0b8f6c2e-1d3a-4c5b-9e7f-112233445566' };

  it.each([
    ['BranchSummary', s.BranchSummarySchema, () => v.toBranchSummary(state, branch, now)],
    ['BranchDetail', s.BranchDetailSchema, () => v.toBranchDetail(state, branch, now)],
    ['TicketView', s.TicketViewSchema, () => v.toTicketView(state, app, now)],
    ['CounterView', s.CounterViewSchema, () => v.toCounterView(state, state.counters[0]!)],
    ['Dashboard', s.DashboardSchema, () => v.toDashboard(state, branch.id, now)],
    ['Forecast', s.ForecastSchema, () => v.toForecastView(state, branch.id, now)],
    ['Recommendations', s.RecommendationSchema.array(), () => v.toRecommendations(state, branch.id, now)],
    ['OverviewRow', s.OverviewRowSchema, () => v.toOverviewRow(state, branch, now)],
  ] as const)('%s', (_name, schema, build) => {
    const result = schema.safeParse(build());
    expect(result.error?.issues ?? []).toEqual([]);
  });

  it('never exposes the device id in a ticket view', () => {
    expect(JSON.stringify(v.toTicketView(state, app, now))).not.toContain(app.deviceId);
  });
});
