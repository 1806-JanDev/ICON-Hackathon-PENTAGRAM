import type { RouteObject } from 'react-router-dom';
import { AppShell } from '@/components/layout/AppShell';
import { BranchDetailPage } from '@/features/customer/BranchDetailPage';
import { BranchFinderPage } from '@/features/customer/BranchFinderPage';
import { MyTicketsPage } from '@/features/customer/MyTicketsPage';
import { TicketPage } from '@/features/customer/TicketPage';
import { TellerConsolePage } from '@/features/employee/TellerConsolePage';
import { HomePage } from '@/features/home/HomePage';
import { BranchDashboardPage } from '@/features/manager/BranchDashboardPage';
import { BranchOverviewPage } from '@/features/manager/BranchOverviewPage';
import { WhatIfPage } from '@/features/manager/WhatIfPage';
import { NotFoundPage } from '@/features/NotFoundPage';

export const routes: RouteObject[] = [
  {
    element: <AppShell />,
    children: [
      { index: true, element: <HomePage /> },
      { path: 'customer', element: <BranchFinderPage /> },
      { path: 'customer/branches/:branchId', element: <BranchDetailPage /> },
      { path: 'customer/tickets', element: <MyTicketsPage /> },
      { path: 'customer/tickets/:token', element: <TicketPage /> },
      { path: 'employee', element: <TellerConsolePage /> },
      { path: 'manager', element: <BranchDashboardPage /> },
      { path: 'manager/branches', element: <BranchOverviewPage /> },
      { path: 'manager/what-if', element: <WhatIfPage /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
];
