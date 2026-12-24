import { Capacitor } from '@capacitor/core';
import { createRoot } from 'react-dom/client';
import { useEffect } from 'react';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary';
import './index.css';

const bootWin = window as unknown as {
  __BTK_APP_MOUNTED__?: boolean;
  __BTK_SHOW_BOOT_ERROR__?: (msg?: string) => void;
};

/**
 * Do not declare the application ready immediately after root.render().
 * React commits asynchronously; marking it ready too early hides boot errors
 * from the diagnostic fallback in index.html.
 */
function BootCommitMarker() {
  useEffect(() => {
    bootWin.__BTK_APP_MOUNTED__ = true;
  }, []);
  return null;
}

try {
  // The service worker is for the PWA only. Native Capacitor builds use
  // their packaged web assets and must not register a browser SW here.
  if (!Capacitor.isNativePlatform()) {
    registerSW({ immediate: true });
  }

  const rootEl = document.getElementById('root');
  if (!rootEl) {
    throw new Error('Élément racine #root introuvable.');
  }

  const root = createRoot(rootEl);
  root.render(
    <ErrorBoundary>
      <>
        <BootCommitMarker />
        <App />
      </>
    </ErrorBoundary>,
  );
} catch (err) {
  const msg = err instanceof Error ? err.message : String(err);
  bootWin.__BTK_SHOW_BOOT_ERROR__?.(msg);
  console.error('[boot] Erreur de démarrage:', err);
}
