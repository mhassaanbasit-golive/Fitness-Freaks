import '@fontsource/unbounded/700.css';
import '@fontsource/unbounded/800.css';
import '@fontsource-variable/inter/opsz.css';
import '@fontsource-variable/geist/wght.css';
import './index.css';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.tsx';
import { ToastProvider } from './components/ui/Toast.tsx';
import { registerServiceWorker } from './lib/pwa.ts';
import { LenisProvider } from './motion/LenisProvider.tsx';

registerServiceWorker();

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 25_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    <BrowserRouter>
      <LenisProvider>
        <ToastProvider>
          <App />
        </ToastProvider>
      </LenisProvider>
    </BrowserRouter>
  </QueryClientProvider>
);
