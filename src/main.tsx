import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { initPwaListeners, registerPwaServiceWorker } from './lib/pwa';
import './styles/theme.css';

// Capture beforeinstallprompt before React mounts so it is never missed.
initPwaListeners();
// Register service worker only in production builds.
registerPwaServiceWorker(import.meta.env.PROD);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
