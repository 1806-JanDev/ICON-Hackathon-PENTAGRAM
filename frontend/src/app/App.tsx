import { RouterProvider, createBrowserRouter, createHashRouter } from 'react-router-dom';
import { ToastProvider } from '@/components/ui';
import { DataProvider } from '@/services/DataProvider';
import { LocalDataSource } from '@/services/local-data-source';
import { routes } from './routes';

// Static hosts without server rewrites (GitHub Pages) build with VITE_ROUTER=hash.
const router = import.meta.env.VITE_ROUTER === 'hash' ? createHashRouter(routes) : createBrowserRouter(routes);
// Until the AWS API is deployed the app runs on in-browser demo data (D10).
const source = new LocalDataSource();

export function App() {
  return (
    <DataProvider source={source}>
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>
    </DataProvider>
  );
}
