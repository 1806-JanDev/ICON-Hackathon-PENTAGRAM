import { render } from '@testing-library/react';
import { RouterProvider, createMemoryRouter } from 'react-router-dom';
import { routes } from '@/app/routes';
import { ToastProvider } from '@/components/ui';
import type { DemoState } from '@/domain/types';
import { DemoStoreProvider } from '@/state/DemoStoreProvider';

export function renderApp(path: string, initialState: DemoState) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const utils = render(
    <DemoStoreProvider initialState={initialState} persist={false} tickMs={60_000}>
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>
    </DemoStoreProvider>,
  );
  return { ...utils, router };
}
