import React, { useEffect } from 'react';
import { Capacitor } from '@capacitor/core';
import { createRoot } from 'react-dom/client';
import { ErrorBoundary } from './components/ErrorBoundary';
import './index.css';

const bootWin = window as unknown as {
  __BTK_APP_MOUNTED__?: boolean;
  __BTK_SHOW_BOOT_ERROR__?: (msg?: string, stage?: string) => void;
};

function isNativePlatformSafe(): boolean {
  try {
    return typeof Capacitor?.isNativePlatform === 'function' && Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

function MountBeacon({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    bootWin.__BTK_APP_MOUNTED__ = true;
  }, []);
  return <>{children}</>;
}

async function setupServiceWorkerForRuntime(): Promise<void> {
  if (isNativePlatformSafe()) {
    // Dans l'APK Android (Capacitor), aucun Service Worker ne doit intercepter les assets locaux
    // afin d'éviter qu'un ancien cache ne serve un index.html / bundle désynchronisé après mise à jour.
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      try {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(
          regs.map((reg) => reg.unregister().catch(() => false)),
        );
      } catch {
        // Ignoré si l'API Service Worker n'est pas exposée dans la WebView
      }
    }
    return;
  }

  try {
    const { registerSW } = await import('virtual:pwa-register');
    registerSW({ immediate: true });
  } catch {
    // L'application fonctionne normalement même si l'enregistrement PWA est bloqué
  }
}

function showStartupError(err: unknown, stage: string): void {
  const msg = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
  if (typeof bootWin.__BTK_SHOW_BOOT_ERROR__ === 'function') {
    bootWin.__BTK_SHOW_BOOT_ERROR__(msg, stage);
  }
  console.error(`[boot:${stage}] Erreur de démarrage:`, err);
}

async function bootstrap(): Promise<void> {
  const rootEl = document.getElementById('root');
  if (!rootEl) {
    throw new Error('Élément racine #root introuvable.');
  }

  void setupServiceWorkerForRuntime();

  const mod = await import('./App.tsx');
  const AppComponent = mod.default;
  if (typeof AppComponent !== 'function') {
    throw new Error('Composant principal App introuvable.');
  }

  const root = createRoot(rootEl);
  root.render(
    <ErrorBoundary stage="root">
      <MountBeacon>
        <AppComponent />
      </MountBeacon>
    </ErrorBoundary>,
  );
}

try {
  void bootstrap().catch((err) => showStartupError(err, 'module-load'));
} catch (err) {
  showStartupError(err, 'bootstrap');
}
