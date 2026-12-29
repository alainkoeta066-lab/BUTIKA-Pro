import fs from 'node:fs';
import vm from 'node:vm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildCacheBustUrl,
  canAttemptOneTimeCleanReload,
  clearCacheBustParam,
  isDynamicChunkLoadError,
  loadModuleWithChunkRecovery,
  purgeRuntimeAssetCaches,
  triggerOneTimeCleanReload,
} from '../startupRecovery';

function loadIndexHtmlInlineScript(): string {
  const html = fs.readFileSync('index.html', 'utf8');
  const match = html.match(/<script>([\s\S]*?)<\/script>/);
  if (!match) {
    throw new Error('Inline script not found in index.html');
  }
  return match[1];
}

function runIndexHtmlScript(options?: {
  caches?: { keys: () => Promise<string[]>; delete: (k: string) => Promise<boolean> };
  serviceWorker?: { getRegistrations: () => Promise<Array<{ unregister: () => Promise<boolean> }>> };
  locationHref?: string;
}) {
  const listeners = new Map<string, Array<(ev: unknown) => void>>();
  const scheduled: Array<{ fn: () => void; ms: number }> = [];
  const replacedUrls: string[] = [];
  let reloaded = 0;

  const fakeRoot = {
    children: [{ textContent: 'BOUTIKA AI' }],
    textContent: 'BOUTIKA AI',
    innerHTML: '',
    querySelectorAll: () => [],
  };

  const fakeWindow: Record<string, unknown> = {
    addEventListener: (name: string, fn: (ev: unknown) => void) => {
      const list = listeners.get(name) ?? [];
      list.push(fn);
      listeners.set(name, list);
    },
    location: {
      href: options?.locationHref ?? 'https://boutika.app/?tab=sales#top',
      replace: (url: string) => {
        replacedUrls.push(url);
      },
      reload: () => {
        reloaded += 1;
      },
    },
    caches: options?.caches,
  };

  const context = {
    window: fakeWindow,
    navigator: {
      userAgent: 'Mozilla/5.0 (Linux; Android 11) Chrome/120.0.0.0 Mobile Safari/537.36',
      onLine: true,
      serviceWorker: options?.serviceWorker,
    },
    document: {
      getElementById: (id: string) => (id === 'root' ? fakeRoot : null),
    },
    setTimeout: (fn: () => void, ms: number) => {
      scheduled.push({ fn, ms });
      return scheduled.length;
    },
    clearTimeout: () => {},
  };

  vm.runInNewContext(loadIndexHtmlInlineScript(), context);

  return {
    fakeWindow,
    fakeRoot,
    listeners,
    scheduled,
    replacedUrls,
    getReloaded: () => reloaded,
  };
}

describe('Résilience au démarrage — index.html', () => {
  it('conserve un script inline strictement compatible ES5 (anciennes WebView Android)', () => {
    const code = loadIndexHtmlInlineScript();
    expect(code).not.toMatch(/\b(const|let)\s+/);
    expect(code).not.toContain('=>');
    expect(code).not.toContain('?.');
    expect(code).not.toContain('??');
    expect(code).not.toContain('`');
    expect(() => new vm.Script(code)).not.toThrow();
  });

  it('ignore les erreurs non critiques (images, icônes, polices externes) sans afficher l’écran fatal', () => {
    const env = runIndexHtmlScript();
    const errorListeners = env.listeners.get('error') ?? [];
    expect(errorListeners.length).toBe(1);

    errorListeners[0]({ target: { tagName: 'IMG', src: 'https://example.com/logo.png' } });
    errorListeners[0]({ target: { tagName: 'LINK', rel: 'icon', href: '/icon.svg' } });
    errorListeners[0]({ target: { tagName: 'LINK', rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=Inter' } });

    const errorScreenTimers = env.scheduled.filter((t) => t.ms === 600);
    expect(errorScreenTimers.length).toBe(0);
    expect(env.fakeWindow.__BTK_BOOT_ERROR_SHOWN__).toBe(false);
    expect((env.fakeWindow.__BTK_BOOT_ERRORS__ as string[]).length).toBe(3);
  });

  it('déclenche toujours l’écran d’erreur pour un échec de chargement de <script>', () => {
    const env = runIndexHtmlScript();
    const errorListeners = env.listeners.get('error') ?? [];

    errorListeners[0]({ target: { tagName: 'SCRIPT', src: '/assets/index-abc.js' } });

    const errorScreenTimers = env.scheduled.filter((t) => t.ms === 600);
    expect(errorScreenTimers.length).toBe(1);
    errorScreenTimers[0].fn();
    expect(env.fakeWindow.__BTK_BOOT_ERROR_SHOWN__).toBe(true);
    expect(String(env.fakeWindow.__BTK_LAST_REPORT__)).toContain('index-abc.js');
  });

  it('ignore les promesses rejetées bénignes (AbortError, Service Worker, hors-ligne Firestore)', () => {
    const env = runIndexHtmlScript();
    const rejListeners = env.listeners.get('unhandledrejection') ?? [];
    expect(rejListeners.length).toBe(1);

    rejListeners[0]({ reason: { name: 'AbortError', message: 'The operation was aborted.' } });
    rejListeners[0]({ reason: new Error('Failed to register a ServiceWorker') });
    rejListeners[0]({ reason: new Error('Failed to get document because the client is offline.') });

    const errorScreenTimers = env.scheduled.filter((t) => t.ms === 600);
    expect(errorScreenTimers.length).toBe(0);
    expect(env.fakeWindow.__BTK_BOOT_ERROR_SHOWN__).toBe(false);
  });

  it('__BTK_RETRY_CLEAN_BOOT__ nettoie SW et Cache Storage puis recharge avec cache-buster', async () => {
    const unregister = vi.fn(async () => true);
    const deleteCache = vi.fn(async () => true);
    const env = runIndexHtmlScript({
      locationHref: 'https://boutika.app/?tab=sales&_btk_r=123#top',
      serviceWorker: {
        getRegistrations: async () => [{ unregister }],
      },
      caches: {
        keys: async () => ['workbox-precache-v1', 'assets-v1'],
        delete: deleteCache,
      },
    });

    const btn = { disabled: false, textContent: 'Réessayer' };
    (env.fakeWindow.__BTK_RETRY_CLEAN_BOOT__ as (b: typeof btn) => void)(btn);

    await new Promise((r) => setTimeout(r, 20));
    expect(btn.disabled).toBe(true);
    expect(unregister).toHaveBeenCalledTimes(1);
    expect(deleteCache).toHaveBeenCalledTimes(2);
    expect(env.replacedUrls.length).toBe(1);
    expect(env.replacedUrls[0]).toMatch(/^https:\/\/boutika\.app\/\?tab=sales&_btk_r=\d+#top$/);
  });
});

describe('startupRecovery — utilitaires de récupération', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('détecte les erreurs de chargement de chunk et ignore les erreurs applicatives', () => {
    expect(isDynamicChunkLoadError(new TypeError('Failed to fetch dynamically imported module'))).toBe(true);
    expect(isDynamicChunkLoadError(new Error('ChunkLoadError: Loading chunk 12 failed'))).toBe(true);
    expect(isDynamicChunkLoadError(new ReferenceError('foo is not defined'))).toBe(false);
  });

  it('buildCacheBustUrl et clearCacheBustParam préservent query et hash', () => {
    const busted = buildCacheBustUrl('https://boutika.app/app?view=stock#panel', 999);
    expect(busted).toBe('https://boutika.app/app?view=stock&_btk_r=999#panel');

    const replaceState = vi.fn();
    vi.stubGlobal('window', {
      location: { href: busted },
      history: { state: { s: 1 }, replaceState },
    });
    clearCacheBustParam();
    expect(replaceState).toHaveBeenCalledWith(
      { s: 1 },
      '',
      'https://boutika.app/app?view=stock#panel',
    );
  });

  it('purgeRuntimeAssetCaches ne touche jamais à localStorage ni indexedDB', async () => {
    const storageRemove = vi.fn();
    const storageClear = vi.fn();
    const idbDelete = vi.fn();
    const unregister = vi.fn(async () => true);
    const cacheDelete = vi.fn(async () => true);

    vi.stubGlobal('localStorage', { removeItem: storageRemove, clear: storageClear });
    vi.stubGlobal('indexedDB', { deleteDatabase: idbDelete });
    vi.stubGlobal('navigator', {
      serviceWorker: {
        getRegistrations: async () => [{ unregister }],
      },
    });
    vi.stubGlobal('window', {
      caches: {
        keys: async () => ['workbox-precache'],
        delete: cacheDelete,
      },
    });

    await purgeRuntimeAssetCaches({ unregisterServiceWorkers: true, timeoutMs: 1000 });
    expect(unregister).toHaveBeenCalledTimes(1);
    expect(cacheDelete).toHaveBeenCalledWith('workbox-precache');
    expect(storageRemove).not.toHaveBeenCalled();
    expect(storageClear).not.toHaveBeenCalled();
    expect(idbDelete).not.toHaveBeenCalled();
  });

  it('triggerOneTimeCleanReload empêche toute boucle de rechargement grâce au cooldown sessionStorage', async () => {
    const store = new Map<string, string>();
    const replace = vi.fn();
    vi.stubGlobal('window', {
      sessionStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
      },
      location: {
        href: 'https://boutika.app/',
        replace,
        reload: vi.fn(),
      },
    });
    vi.stubGlobal('navigator', {});

    expect(canAttemptOneTimeCleanReload()).toBe(true);
    const first = await triggerOneTimeCleanReload();
    expect(first).toBe(true);
    expect(replace).toHaveBeenCalledTimes(1);

    expect(canAttemptOneTimeCleanReload()).toBe(false);
    const second = await triggerOneTimeCleanReload();
    expect(second).toBe(false);
    expect(replace).toHaveBeenCalledTimes(1);
  });

  it('loadModuleWithChunkRecovery récupère en dev via import cache-busté lorsque le serveur redémarre', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 503 })
      .mockResolvedValueOnce({ ok: true, status: 200 });
    vi.stubGlobal('fetch', fetchMock);

    const loadPrimary = vi
      .fn<() => Promise<{ default: () => null }>>()
      .mockRejectedValueOnce(new TypeError('Failed to fetch dynamically imported module: /src/App.tsx'));
    const loadDevCacheBusted = vi
      .fn<(attempt: number) => Promise<{ default: () => null }>>()
      .mockResolvedValueOnce({ default: () => null });
    const stages: number[] = [];

    const mod = await loadModuleWithChunkRecovery<{ default: () => null }>({
      loadPrimary,
      loadDevCacheBusted,
      isDev: true,
      probeUrl: '/src/App.tsx',
      delaysMs: [1, 1],
      onRetry: (attempt) => stages.push(attempt),
      triggerReload: vi.fn(async () => false),
    });

    expect(typeof mod.default).toBe('function');
    expect(stages).toEqual([1, 2]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(loadDevCacheBusted).toHaveBeenCalledTimes(1);
    expect(loadDevCacheBusted).toHaveBeenCalledWith(2);
  });

  it('loadModuleWithChunkRecovery propage immédiatement les erreurs JS non liées au chargement de module', async () => {
    const loadPrimary = vi.fn().mockRejectedValueOnce(new SyntaxError('Unexpected token'));
    const loadDevCacheBusted = vi.fn();
    const triggerReload = vi.fn(async () => true);

    await expect(
      loadModuleWithChunkRecovery({
        loadPrimary,
        loadDevCacheBusted,
        isDev: true,
        delaysMs: [1],
        triggerReload,
      }),
    ).rejects.toThrow('Unexpected token');

    expect(loadDevCacheBusted).not.toHaveBeenCalled();
    expect(triggerReload).not.toHaveBeenCalled();
  });
});
