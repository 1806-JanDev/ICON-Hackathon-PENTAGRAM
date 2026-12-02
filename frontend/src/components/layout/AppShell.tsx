import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { cx } from '@/lib/format';
import { ConnectionBanner } from './ConnectionBanner';
import { DemoControls } from './DemoControls';
import { Logo } from './Logo';
import { NAV_SECTIONS, sectionForPath } from './navigation';

const topLinkClass = ({ isActive }: { isActive: boolean }) =>
  cx(
    'rounded-lg px-3 py-2 text-sm font-semibold transition-colors',
    isActive ? 'bg-brand-50 text-brand-700' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
  );

const subLinkClass = ({ isActive }: { isActive: boolean }) =>
  cx(
    'whitespace-nowrap border-b-2 px-1 py-3 text-sm font-medium transition-colors',
    isActive ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-500 hover:text-slate-800',
  );

export function AppShell() {
  const { pathname } = useLocation();
  const section = sectionForPath(pathname);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    setMenuOpen(false);
    window.scrollTo?.(0, 0);
  }, [pathname]);

  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded focus:bg-white focus:px-3 focus:py-2">
        Skip to content
      </a>
      <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
          <Logo />
          <nav aria-label="Main" className="hidden items-center gap-1 md:flex">
            {NAV_SECTIONS.map((s) => (
              <NavLink key={s.id} to={s.basePath} className={topLinkClass}>
                {s.label}
              </NavLink>
            ))}
          </nav>
          <div className="hidden lg:block">
            <DemoControls compact />
          </div>
          <button
            type="button"
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100 md:hidden"
            aria-label={menuOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={menuOpen}
            aria-controls="mobile-menu"
            onClick={() => setMenuOpen((open) => !open)}
          >
            <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              {menuOpen ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
            </svg>
          </button>
        </div>

        {section && (
          <div className="border-t border-slate-100">
            <nav aria-label={`${section.label} pages`} className="mx-auto flex max-w-7xl gap-6 overflow-x-auto px-4 sm:px-6">
              {section.links.map((link) => (
                <NavLink key={link.to} to={link.to} end={link.end} className={subLinkClass}>
                  {link.label}
                </NavLink>
              ))}
            </nav>
          </div>
        )}

        {menuOpen && (
          <div id="mobile-menu" className="border-t border-slate-200 bg-white px-4 pb-5 pt-2 md:hidden">
            <nav aria-label="Mobile">
              {NAV_SECTIONS.map((s) => (
                <div key={s.id} className="py-2">
                  <p className="px-2 text-xs font-semibold uppercase tracking-wider text-slate-400">{s.label}</p>
                  <ul className="mt-1">
                    {s.links.map((link) => (
                      <li key={link.to}>
                        <NavLink
                          to={link.to}
                          end={link.end}
                          className={({ isActive }) =>
                            cx('block rounded-lg px-2 py-2 text-sm font-medium', isActive ? 'bg-brand-50 text-brand-700' : 'text-slate-700 hover:bg-slate-100')
                          }
                        >
                          {link.label}
                        </NavLink>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </nav>
            <div className="mt-2 border-t border-slate-100 pt-4">
              <DemoControls />
            </div>
          </div>
        )}
        <ConnectionBanner />
      </header>

      <main id="main" className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
        <Outlet />
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-4 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p>BranchPulse prototype · Cebuana ICON Hackathon 2026 · All branches, staff and tickets are synthetic demo data.</p>
          <div className="hidden md:block lg:hidden">
            <DemoControls compact />
          </div>
        </div>
      </footer>
    </div>
  );
}
