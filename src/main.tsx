import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

try {
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    const hadController = Boolean(navigator.serviceWorker.controller);
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hadController && !reloaded) {
        reloaded = true;
        window.location.reload();
      }
    });
  }
} catch {
  // Ignore restricted storage/iframe ServiceWorker access errors
}

registerSW({
  immediate: true,
  onRegisterError() {
    // Non-fatal if browser/iframe blocks Service Worker registration
  },
  onRegisteredSW(_swUrl, registration) {
    if (!registration) return;
    const safeUpdate = () => {
      registration.update().catch(() => {});
    };
    safeUpdate();

    const checkUpdate = () => {
      if (document.visibilityState === 'visible') {
        safeUpdate();
      }
    };

    document.addEventListener('visibilitychange', checkUpdate);
    window.addEventListener('online', safeUpdate);
    window.setInterval(safeUpdate, 60 * 1000);
  },
});

createRoot(document.getElementById('root')!).render(<App />);
