import React, { useEffect } from 'react';
import { Capacitor } from '@capacitor/core';
import { createRoot } from 'react-dom/client';
import { ErrorBoundary } from './components/ErrorBoundary';
import {
  clearCacheBustParam,
  isDynamicChunkLoadError,
  purgeRuntimeAssetCaches,
  triggerOneTimeCleanReload,
} from './utils/startupRecovery';
import './index.css';

const bootWin = window as unknown as {
  __BTK_APP_MOUNTED__?: boolean;
  __BTK_BOOT_STAGE__?: string;
  __BTK_SET_BOOT_STAGE__?: (stage: string) => void;
  __BTK_CANCEL_BOOT_WATCHDOG__?: () => void;
  __BTK_SHOW_BOOT_ERROR__?: (msg?: string, stage?: string) => void;
};

function setBootStage(stage: string): void {
  try {
    if (typeof bootWin.__BTK_SET_BOOT_STAGE__ === 'function') {
      bootWin.__BTK_SET_BOOT_STAGE__(stage);
    } else {
      bootWin.__BTK_BOOT_STAGE__ = stage;
    }
  } catch {
    // Ignore si window est figé
  }
}

function isNativePlatformSafe(): boolean {
  try {
    return typeof Capacitor?.isNativePlatform === 'function' && Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

// Intercepte les échecs de préchargement de chunks Vite (après déploiement ou cache obsolète)
// et tente une seule fois un rechargement propre sans toucher aux données commerçant.
try {
  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault();
    void triggerOneTimeCleanReload({ unregisterServiceWorkers: !isNativePlatformSafe() });
  });
} catch {
  // Ignore si addEventListener n'est pas disponible
}

async function setupServiceWorkerForRuntime(): Promise<void> {
  if (isNativePlatformSafe()) {
    // Dans l'APK Android (Capacitor), aucun Service Worker ni cache HTTP ne doit intercepter
    // les assets locaux afin d'éviter un bundle désynchronisé après mise à jour.
    await purgeRuntimeAssetCaches({ unregisterServiceWorkers: true, timeoutMs: 2500 });
    return;
  }

  try {
    const { registerSW } = await import('virtual:pwa-register');
    registerSW({ immediate: true });
  } catch {
    // L'application fonctionne normalement même si l'enregistrement PWA est bloqué
  }
}

function MountBeacon({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    try {
      bootWin.__BTK_APP_MOUNTED__ = true;
    } catch {
      // Ignore si window est figé
    }
    setBootStage('mounted');
    try {
      bootWin.__BTK_CANCEL_BOOT_WATCHDOG__?.();
    } catch {
      // Ignore
    }
    clearCacheBustParam();
    // Diffère l'enregistrement du Service Worker web pour ne jamais ralentir le premier affichage
    if (!isNativePlatformSafe()) {
      const timer = window.setTimeout(() => {
        void setupServiceWorkerForRuntime();
      }, 1500);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, []);
  return <>{children}</>;
}

function showStartupError(err: unknown, stage: string): void {
  setBootStage(`error:${stage}`);
  const msg = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
  if (typeof bootWin.__BTK_SHOW_BOOT_ERROR__ === 'function') {
    bootWin.__BTK_SHOW_BOOT_ERROR__(msg, stage);
  }
  if (isNativePlatformSafe()) {
    void import('@capacitor/splash-screen')
      .then(({ SplashScreen }) => SplashScreen.hide())
      .catch(() => {});
  }
  console.error(`[boot:${stage}] Erreur de démarrage:`, err);
}

async function loadAppModuleWithRecovery() {
  try {
    return await import('./App.tsx');
  } catch (firstErr) {
    if (!isDynamicChunkLoadError(firstErr)) {
      throw firstErr;
    }
    setBootStage('app-import-retry');
    await new Promise((resolve) => setTimeout(resolve, 450));
    try {
      return await import('./App.tsx');
    } catch (retryErr) {
      const reloaded = await triggerOneTimeCleanReload({
        unregisterServiceWorkers: true,
      });
      if (reloaded) {
        await new Promise((resolve) => setTimeout(resolve, 2500));
      }
      throw retryErr;
    }
  }
}

async function bootstrap(): Promise<void> {
  setBootStage('main-start');
  const rootEl = document.getElementById('root');
  if (!rootEl) {
    throw new Error('Élément racine #root introuvable.');
  }

  // Sur Android natif, désinscrire immédiatement d'éventuels anciens Service Workers et caches HTTP
  if (isNativePlatformSafe()) {
    void setupServiceWorkerForRuntime();
  }

  setBootStage('before-app-import');
  const mod = await loadAppModuleWithRecovery();
  setBootStage('app-imported');
  const AppComponent = mod.default;
  if (typeof AppComponent !== 'function') {
    throw new Error('Composant principal App introuvable.');
  }

  setBootStage('render-called');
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
