import { Link } from 'react-router-dom';
import { Card, StatCard, buttonClasses } from '@/components/ui';
import { NAV_SECTIONS } from '@/components/layout/navigation';
import { branchPulse } from '@/domain/metrics';
import { useDemoStore } from '@/state/demo-store-context';

const ROLE_CTA: Record<string, string> = {
  customer: 'Find a branch',
  employee: 'Open teller console',
  manager: 'View dashboard',
};

export function HomePage() {
  const { state } = useDemoStore();
  const pulses = state.branches.map((b) => branchPulse(state, b.id));
  const waiting = pulses.reduce((sum, p) => sum + p.totalWaiting, 0);
  const counters = pulses.reduce((sum, p) => sum + p.openCounters, 0);
  const crowded = pulses.filter((p) => p.level === 'crowded').length;

  return (
    <div className="space-y-10">
      <section className="overflow-hidden rounded-2xl bg-gradient-to-br from-brand-700 via-brand-600 to-brand-500 px-6 py-10 text-white sm:px-10 sm:py-14">
        <p className="text-sm font-semibold uppercase tracking-wider text-brand-100">Branch of the Future</p>
        <h1 className="mt-2 max-w-2xl text-3xl font-bold tracking-tight sm:text-4xl">
          Know the branch's pulse before you walk in.
        </h1>
        <p className="mt-3 max-w-2xl text-brand-50">
          BranchPulse shows live queues and wait times, lets customers check in from their phone, and gives tellers
          and managers the tools to keep every line moving.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link to="/customer" className={buttonClasses('secondary', 'lg')}>
            Find a branch
          </Link>
          <Link to="/manager/branches" className="inline-flex h-12 items-center rounded-lg px-5 font-semibold text-white ring-1 ring-inset ring-white/40 hover:bg-white/10">
            See all branches
          </Link>
        </div>
      </section>

      <section aria-label="Network right now" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatCard label="Branches" value={state.branches.length} hint="Demo network" />
        <StatCard label="Waiting now" value={waiting} hint="Across all branches" />
        <StatCard label="Open counters" value={counters} />
        <StatCard label="Crowded branches" value={crowded} hint="Wait of 30 min or more" />
      </section>

      <section>
        <h2 className="text-lg font-semibold text-slate-900">Choose a view</h2>
        <div className="mt-3 grid gap-4 md:grid-cols-3">
          {NAV_SECTIONS.map((s) => (
            <Card key={s.id} className="flex flex-col p-5">
              <h3 className="text-base font-semibold text-slate-900">{s.label}</h3>
              <p className="mt-1 flex-1 text-sm text-slate-600">{s.description}</p>
              <Link to={s.basePath} className={buttonClasses('primary', 'md', true) + ' mt-4'}>
                {ROLE_CTA[s.id]}
              </Link>
            </Card>
          ))}
        </div>
      </section>
    </div>
  );
}
