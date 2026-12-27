import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockGetIdToken = vi.hoisted(() => vi.fn<(forceRefresh?: boolean) => Promise<string>>());

vi.mock('../../firebase', () => ({
  auth: {
    authStateReady: async () => undefined,
    currentUser: {
      uid: 'uid-merchant-apk-1',
      getIdToken: mockGetIdToken,
    },
  },
  db: {},
}));

import {
  ackApkCommand,
  sendAdminApkCommand,
  syncLocalShopWithServer,
  type ApkSyncResponsePayload,
} from '../apkRegistryClient';
import type { BoutiqueProfile, SubscriptionRecord } from '../../types/boutika';

const sampleBoutique: BoutiqueProfile = {
  id: 'BTK-APK-001',
  subdomainSlug: 'boutique-burkina',
  name: 'Boutique Burkina',
  logoPreset: 'emerald-crown',
  ownerName: 'Oumar Sawadogo',
  phone: '+22670112233',
  city: 'Ouagadougou',
  address: 'Secteur 15',
  openingHours: '08h-20h',
  category: 'Alimentation',
  acceptedPayments: ['Espèces'],
  currency: 'F CFA',
  accountMode: 'local',
  createdAt: '2026-01-01T00:00:00.000Z',
};

const sampleSub: SubscriptionRecord = {
  planId: 'decouverte',
  status: 'En attente de paiement',
  startDate: '2026-01-01T00:00:00.000Z',
  expirationDate: '2026-01-03T00:00:00.000Z',
  autoRenew: false,
};

function makeSyncPayload(overrides?: Partial<ApkSyncResponsePayload>): ApkSyncResponsePayload {
  return {
    boutiqueId: 'BTK-APK-001',
    status: 'actif',
    statusReason: '',
    statusUpdatedAt: '2026-01-01T00:00:00.000Z',
    deviceRevoked: false,
    revokedReason: '',
    subscription: {
      authoritative: true,
      planId: 'decouverte',
      status: 'Actif',
      startDate: '2026-01-01T00:00:00.000Z',
      expirationDate: '2026-01-03T00:00:00.000Z',
    },
    pendingPaymentRequest: null,
    commands: [],
    serverNowIso: '2026-01-01T00:05:00.000Z',
    ...overrides,
  };
}

describe('apkRegistryClient — authentification Firebase et reprise sur jeton appareil expiré', () => {
  const storage = new Map<string, string>();
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    storage.clear();
    mockGetIdToken.mockReset();
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: {
        location: { protocol: 'https:', origin: 'https://boutika.example' },
        localStorage: {
          getItem: (k: string) => storage.get(k) ?? null,
          setItem: (k: string, v: string) => void storage.set(k, v),
          removeItem: (k: string) => void storage.delete(k),
        },
      },
    });
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: (globalThis.window as { localStorage: Storage }).localStorage,
    });
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { onLine: true, userAgent: 'Vitest-APK/1.0' },
    });
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('envoie X-Firebase-ID-Token sur /register, renouvelle sur 401 INVALID_FIREBASE_TOKEN, puis envoie les deux jetons sur /heartbeat et /ack', async () => {
    mockGetIdToken
      .mockResolvedValueOnce('stale-fb-token')
      .mockResolvedValueOnce('fresh-fb-token')
      .mockResolvedValue('fresh-fb-token');

    const calls: Array<{ url: string; headers: Record<string, string> }> = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const headers = (init?.headers ?? {}) as Record<string, string>;
      calls.push({ url, headers });

      if (url.endsWith('/api/apk/register') && headers['X-Firebase-ID-Token'] === 'stale-fb-token') {
        return new Response(
          JSON.stringify({ ok: false, code: 'INVALID_FIREBASE_TOKEN', error: 'Expiré' }),
          { status: 401, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/api/apk/register')) {
        return new Response(
          JSON.stringify({
            ok: true,
            deviceToken: 'device-token-1234567890abcdef',
            sync: makeSyncPayload(),
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/api/apk/heartbeat')) {
        return new Response(
          JSON.stringify({
            ok: true,
            sync: makeSyncPayload({
              commands: [
                {
                  commandId: 'CMD-1',
                  type: 'announcement',
                  message: 'Bonjour commerçant',
                  createdAt: '2026-01-01T00:00:00.000Z',
                  createdByMasked: 'a***@gmail.com',
                  ackedByDeviceIds: [],
                },
              ],
            }),
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    const first = await syncLocalShopWithServer({
      boutique: sampleBoutique,
      subscription: sampleSub,
    });
    expect(first.ok).toBe(true);
    expect(calls[0].headers['X-Firebase-ID-Token']).toBe('stale-fb-token');
    expect(calls[1].headers['X-Firebase-ID-Token']).toBe('fresh-fb-token');

    const second = await syncLocalShopWithServer({
      boutique: sampleBoutique,
      subscription: sampleSub,
    });
    expect(second.ok).toBe(true);
    expect(calls[2].url).toContain('/api/apk/heartbeat');
    expect(calls[2].headers['X-Firebase-ID-Token']).toBe('fresh-fb-token');
    expect(calls[2].headers.Authorization).toBe('Bearer device-token-1234567890abcdef');

    const ackOk = await ackApkCommand({ boutiqueId: sampleBoutique.id, commandId: 'CMD-1' });
    expect(ackOk).toBe(true);
    expect(calls[3].url).toContain('/api/apk/commands/ack');
    expect(calls[3].headers['X-Firebase-ID-Token']).toBe('fresh-fb-token');
    expect(calls[3].headers.Authorization).toBe('Bearer device-token-1234567890abcdef');
  });

  it('efface un jeton appareil invalide (401 DEVICE_TOKEN_INVALID) et se ré-enregistre proprement', async () => {
    storage.set(
      'boutika-apk-sync-creds-v1',
      JSON.stringify({
        tokensByBoutique: { 'BTK-APK-001': 'old-invalid-device-token-1234567890' },
      }),
    );
    mockGetIdToken.mockResolvedValue('valid-fb-token');

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/api/apk/heartbeat')) {
        return new Response(
          JSON.stringify({ ok: false, code: 'DEVICE_TOKEN_INVALID', error: 'Refusé' }),
          { status: 401, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({
          ok: true,
          deviceToken: 'new-valid-device-token-1234567890',
          sync: makeSyncPayload(),
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } },
      );
    }) as typeof fetch;

    const result = await syncLocalShopWithServer({
      boutique: sampleBoutique,
      subscription: sampleSub,
    });
    expect(result.ok).toBe(true);
    const saved = storage.get('boutika-apk-sync-creds-v1') || '';
    expect(saved).toContain('new-valid-device-token-1234567890');
  });

  it('envoie une commande admin APK via /api/admin/apk/commands', async () => {
    mockGetIdToken.mockResolvedValue('owner-fb-token');
    globalThis.fetch = vi.fn(async () =>
      new Response(JSON.stringify({ ok: true, queuedCount: 1 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    ) as typeof fetch;

    const res = await sendAdminApkCommand({
      adminSessionToken: 'admin-hmac-session',
      scope: 'boutique',
      boutiqueId: 'BTK-APK-001',
      type: 'announcement',
      message: 'Maintenance programmée à 22h.',
    });
    expect(res).toEqual({ ok: true, queuedCount: 1 });
  });
});
