import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import { ThemeProvider } from './context/ThemeContext.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';
import { registerServiceWorker } from './services/pwa.ts';
import { initNativeShell } from './services/native.ts';
import { setDemoSeedData } from './services/storage.ts';

async function bootstrap() {
  // Demo seed data is loaded only for demo builds. The static env check lets
  // Vite drop this import (and all fictional seed content) from live builds.
  if (import.meta.env.VITE_APP_EDITION === 'demo') {
    const seed = await import('./data/seedData.ts');
    setDemoSeedData(seed);
  }

  createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <ThemeProvider>
      <App />
    </ThemeProvider>
    </ErrorBoundary>
  );
}

void bootstrap();

registerServiceWorker();
void initNativeShell(true);
