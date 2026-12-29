const CLEAN_RELOAD_KEY = 'boutika-clean-boot-reload-ts-v1';
const CLEAN_RELOAD_COOLDOWN_MS = 25_000;
const CACHE_BUST_PARAM = '_btk_r';

/**
 * Supprime uniquement les caches HTTP (Cache Storage) et les Service Workers
 * afin de corriger les bundles JS/CSS obsolètes après mise à jour.
 * Ne touche JAMAIS aux données commerçant (localStorage, IndexedDB).
 */
export async function purgeRuntimeAssetCaches(options?: {
  timeoutMs?: number;
  unregisterServiceWorkers?: boolean;
}): Promise<void> {
  const timeoutMs = options?.timeoutMs ?? 2500;
  const shouldUnregisterSw = options?.unregisterServiceWorkers !== false;

  const work = async (): Promise<void> => {
    const tasks: Promise<unknown>[] = [];

    if (
      shouldUnregisterSw &&
      typeof navigator !== 'undefined' &&
      'serviceWorker' in navigator &&
      typeof navigator.serviceWorker?.getRegistrations === 'function'
    ) {
      tasks.push(
        navigator.serviceWorker
          .getRegistrations()
          .then((regs) =>
            Promise.all(regs.map((reg) => reg.unregister().catch(() => false))),
          )
          .catch(() => []),
      );
    }

    if (
      typeof window !== 'undefined' &&
      'caches' in window &&
      typeof window.caches?.keys === 'function'
    ) {
      tasks.push(
        window.caches
          .keys()
          .then((keys) =>
            Promise.all(keys.map((key) => window.caches.delete(key).catch(() => false))),
          )
          .catch(() => []),
      );
    }

    if (tasks.length > 0) {
      await Promise.all(tasks);
    }
  };

  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    await Promise.race([
      work(),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, timeoutMs);
      }),
    ]);
  } catch {
    // Nettoyage de cache au mieux : ne bloque jamais le démarrage ni le rechargement.
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

export function buildCacheBustUrl(currentHref: string, timestamp = Date.now()): string {
  try {
    const url = new URL(currentHref);
    url.searchParams.set(CACHE_BUST_PARAM, String(timestamp));
    return url.toString();
  } catch {
    const hashIdx = currentHref.indexOf('#');
    const base = hashIdx >= 0 ? currentHref.slice(0, hashIdx) : currentHref;
    const hash = hashIdx >= 0 ? currentHref.slice(hashIdx) : '';
    const sep = base.includes('?') ? '&' : '?';
    return `${base}${sep}${CACHE_BUST_PARAM}=${encodeURIComponent(String(timestamp))}${hash}`;
  }
}

export function clearCacheBustParam(): void {
  if (typeof window === 'undefined' || !window.history || typeof window.history.replaceState !== 'function') {
    return;
  }
  try {
    const url = new URL(window.location.href);
    if (!url.searchParams.has(CACHE_BUST_PARAM)) return;
    url.searchParams.delete(CACHE_BUST_PARAM);
    window.history.replaceState(window.history.state, '', url.toString());
  } catch {
    // Ignoré sur environnements restreints (WebView / file:)
  }
}

export function canAttemptOneTimeCleanReload(nowMs = Date.now()): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const raw = window.sessionStorage?.getItem(CLEAN_RELOAD_KEY);
    if (!raw) return true;
    const lastTs = Number(raw);
    if (!Number.isFinite(lastTs)) return true;
    return nowMs - lastTs > CLEAN_RELOAD_COOLDOWN_MS;
  } catch {
    // Si sessionStorage est bloqué, refuse le rechargement automatique pour éviter toute boucle.
    return false;
  }
}

export async function triggerOneTimeCleanReload(options?: {
  unregisterServiceWorkers?: boolean;
}): Promise<boolean> {
  if (!canAttemptOneTimeCleanReload()) {
    return false;
  }
  try {
    window.sessionStorage.setItem(CLEAN_RELOAD_KEY, String(Date.now()));
  } catch {
    return false;
  }

  await purgeRuntimeAssetCaches({
    unregisterServiceWorkers: options?.unregisterServiceWorkers,
  });

  try {
    if (typeof window.location?.replace === 'function' && window.location?.href) {
      window.location.replace(buildCacheBustUrl(window.location.href));
    } else {
      window.location.reload();
    }
    return true;
  } catch {
    try {
      window.location.reload();
      return true;
    } catch {
      return false;
    }
  }
}

export function isDynamicChunkLoadError(error: unknown): boolean {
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

export interface ModuleLoadRecoveryOptions<T> {
  loadPrimary: () => Promise<T>;
  loadDevCacheBusted?: (attempt: number) => Promise<T>;
  isDev?: boolean;
  probeUrl?: string;
  delaysMs?: number[];
  onRetry?: (attempt: number, error: unknown) => void;
  purgeCaches?: () => Promise<void>;
  triggerReload?: () => Promise<boolean>;
  postReloadWaitMs?: number;
}

export async function loadModuleWithChunkRecovery<T>(
  options: ModuleLoadRecoveryOptions<T>,
): Promise<T> {
  try {
    return await options.loadPrimary();
  } catch (firstErr) {
    if (!isDynamicChunkLoadError(firstErr)) {
      throw firstErr;
    }

    const delays = options.delaysMs ?? [600, 1400, 2600];
    let lastErr: unknown = firstErr;

    for (let idx = 0; idx < delays.length; idx += 1) {
      const attempt = idx + 1;
      options.onRetry?.(attempt, lastErr);
      await new Promise((resolve) => setTimeout(resolve, delays[idx]));

      try {
        if (options.isDev && options.loadDevCacheBusted) {
          if (options.probeUrl && typeof fetch === 'function') {
            try {
              const probeRes = await fetch(options.probeUrl, { cache: 'no-store' });
              if (!probeRes.ok && idx < delays.length - 1) {
                lastErr = new TypeError(
                  `Failed to fetch dynamically imported module: ${options.probeUrl} (HTTP ${probeRes.status})`,
                );
                continue;
              }
            } catch (probeErr) {
              if (idx < delays.length - 1) {
                lastErr = probeErr;
                continue;
              }
            }
          }
          return await options.loadDevCacheBusted(attempt);
        }

        if (idx === 0) {
          if (options.purgeCaches) {
            await options.purgeCaches();
          } else {
            await purgeRuntimeAssetCaches({ unregisterServiceWorkers: false, timeoutMs: 1500 });
          }
        }
        return await options.loadPrimary();
      } catch (retryErr) {
        if (!isDynamicChunkLoadError(retryErr)) {
          throw retryErr;
        }
        lastErr = retryErr;
      }
    }

    const triggerReload =
      options.triggerReload ??
      (() => triggerOneTimeCleanReload({ unregisterServiceWorkers: true }));
    const reloaded = await triggerReload();
    if (reloaded) {
      await new Promise((resolve) => setTimeout(resolve, options.postReloadWaitMs ?? 2500));
    }
    throw lastErr;
  }
}

