import { RouterProvider, createBrowserRouter } from 'react-router-dom';
import { ToastProvider } from '@/components/ui';
import { DemoStoreProvider } from '@/state/DemoStoreProvider';
import { routes } from './routes';

const router = createBrowserRouter(routes);

export function App() {
  return (
    <DemoStoreProvider>
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>
    </DemoStoreProvider>
  );
}
