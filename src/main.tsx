import { Capacitor } from '@capacitor/core';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

const bootWin = window as unknown as {
  __BTK_APP_MOUNTED__?: boolean;
  __BTK_SHOW_BOOT_ERROR__?: (msg?: string) => void;
};

try {
  if (!Capacitor.isNativePlatform()) {
    registerSW({ immediate: true });
  }
  const rootEl = document.getElementById('root');
  if (!rootEl) {
    throw new Error('Élément racine #root introuvable.');
  }
  createRoot(rootEl).render(<App />);
  bootWin.__BTK_APP_MOUNTED__ = true;
} catch (err) {
  const msg = err instanceof Error ? err.message : String(err);
  if (typeof bootWin.__BTK_SHOW_BOOT_ERROR__ === 'function') {
    bootWin.__BTK_SHOW_BOOT_ERROR__(msg);
  }
  console.error('[boot] Erreur de démarrage:', err);
}
