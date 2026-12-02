import { render } from '@testing-library/react';
import { RouterProvider, createMemoryRouter } from 'react-router-dom';
import type { DemoState } from '@branchpulse/shared';
import { routes } from '@/app/routes';
import { ToastProvider } from '@/components/ui';
import type { DataSource } from '@/services/data-source';
import { DataProvider } from '@/services/DataProvider';
import { LocalDataSource } from '@/services/local-data-source';

export function renderApp(path: string, init: DemoState | DataSource) {
  const source = 'listBranches' in init ? init : new LocalDataSource({ initialState: init, persist: false });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const utils = render(
    <DataProvider source={source} live={false}>
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>
    </DataProvider>,
  );
  return { ...utils, router, source };
}
