export interface NavLinkItem {
  to: string;
  label: string;
  /** Match only this exact path (used for section index pages). */
  end?: boolean;
}

export interface NavSection {
  id: 'customer' | 'employee' | 'manager';
  label: string;
  basePath: string;
  description: string;
  links: NavLinkItem[];
}

export const NAV_SECTIONS: NavSection[] = [
  {
    id: 'customer',
    label: 'Customer',
    basePath: '/customer',
    description: 'Find a branch, join a queue, track your ticket',
    links: [
      { to: '/customer', label: 'Find a branch', end: true },
      { to: '/customer/tickets', label: 'My tickets' },
    ],
  },
  {
    id: 'employee',
    label: 'Employee',
    basePath: '/employee',
    description: 'Teller console for calling and serving customers',
    links: [{ to: '/employee', label: 'Teller console', end: true }],
  },
  {
    id: 'manager',
    label: 'Manager',
    basePath: '/manager',
    description: 'Live branch dashboard and multi-branch overview',
    links: [
      { to: '/manager', label: 'Branch dashboard', end: true },
      { to: '/manager/what-if', label: 'What-if' },
      { to: '/manager/branches', label: 'All branches' },
    ],
  },
];

export function sectionForPath(pathname: string): NavSection | undefined {
  return NAV_SECTIONS.find((s) => pathname === s.basePath || pathname.startsWith(`${s.basePath}/`));
}
