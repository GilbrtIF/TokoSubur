
import { BrowserRouter } from 'react-router-dom';
import { createRoot } from 'react-dom/client';
import {
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query';

import { AuthProvider } from './contexts/AuthContext';
import './index.css';
import TokoSubur from './AppSubur';

// Buat satu instance QueryClient untuk seluruh aplikasi.
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30 * 1000,
      retry: 1,
      refetchOnWindowFocus: true,
    },
    mutations: {
      retry: false,
    },
  },
});

createRoot(document.getElementById('root')).render(
  <BrowserRouter>
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <TokoSubur />
      </AuthProvider>
    </QueryClientProvider>
  </BrowserRouter>,
);
