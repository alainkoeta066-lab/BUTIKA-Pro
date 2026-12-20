import React, { lazy } from 'react';

const CHUNK_RELOAD_KEY = 'boutika-chunk-reload-ts-v1';
const CHUNK_RELOAD_COOLDOWN_MS = 20_000;

export function isDynamicImportError(error: unknown): boolean {
  const msg = (
    error instanceof Error
      ? `${error.name}: ${error.message}`
      : typeof error === 'string'
        ? error
        : ''
  ).toLowerCase();

  return (
    msg.includes('failed to fetch dynamically imported module') ||
    msg.includes('importing a module script failed') ||
    msg.includes('error loading dynamically imported module') ||
    msg.includes('loading chunk') ||
    msg.includes('loading css chunk') ||
    msg.includes('unable to preload css') ||
    msg.includes('chunkloaderror') ||
    msg.includes('outdated optimize dep')
  );
}

function delayMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function importWithRetry<T>(
  importer: () => Promise<T>,
  options?: {
    retryDelaysMs?: readonly number[];
    allowAutoReload?: boolean;
  },
): Promise<T> {
  const retryDelays = options?.retryDelaysMs ?? [350, 900, 1600];
  let lastError: unknown;

  for (let attempt = 0; attempt <= retryDelays.length; attempt += 1) {
    try {
      return await importer();
    } catch (err) {
      lastError = err;
      if (!isDynamicImportError(err) || attempt >= retryDelays.length) {
        break;
      }
      await delayMs(retryDelays[attempt]);
    }
  }

  if (
    options?.allowAutoReload !== false &&
    isDynamicImportError(lastError) &&
    typeof window !== 'undefined'
  ) {
    try {
      const lastReloadRaw = window.sessionStorage.getItem(CHUNK_RELOAD_KEY);
      const lastReloadTs = lastReloadRaw ? Number(lastReloadRaw) : 0;
      if (!Number.isFinite(lastReloadTs) || Date.now() - lastReloadTs > CHUNK_RELOAD_COOLDOWN_MS) {
        window.sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()));
        window.location.reload();
        await delayMs(2500);
      }
    } catch {
      // sessionStorage indisponible : remonte à ErrorBoundary
    }
  }

  throw lastError;
}

export function lazyWithRetry<T extends React.ComponentType<any>>(
  importer: () => Promise<{ default: T }>,
): React.LazyExoticComponent<T> {
  return lazy(() => importWithRetry(importer));
}
