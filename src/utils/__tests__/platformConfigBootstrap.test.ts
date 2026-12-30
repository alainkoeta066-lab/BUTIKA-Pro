import { describe, expect, it } from 'vitest';
import type { Firestore } from 'firebase-admin/firestore';
import type { SubscriptionPlan } from '../../types/boutika';
import { ensurePublicPlatformConfig } from '../platformConfigBootstrap';
import { normalizeOfficialPlans } from '../../data/initialPlans';

function createFakeFirestore(seed: Record<string, Record<string, unknown>> = {}) {
  const docs = new Map(Object.entries(seed));
  const db = {
    collection(name: string) {
      return {
        doc(id: string) {
          const path = name + '/' + id;
          return { path };
        },
      };
    },
    async runTransaction<T>(callback: (tx: {
      get(ref: { path: string }): Promise<{ exists: boolean; data(): Record<string, unknown> | undefined }>;
      create(ref: { path: string }, value: Record<string, unknown>): void;
    }) => Promise<T>): Promise<T> {
      const writes: Array<{ path: string; value: Record<string, unknown> }> = [];
      const result = await callback({
        async get(ref) {
          const value = docs.get(ref.path);
          return { exists: Boolean(value), data: () => value };
        },
        create(ref, value) {
          writes.push({ path: ref.path, value });
        },
      });
      for (const write of writes) docs.set(write.path, write.value);
      return result;
    },
  };
  return { db: db as unknown as Firestore, docs };
}

describe('ensurePublicPlatformConfig', () => {
  it('crée uniquement le document public depuis les tarifs enregistrés, sans exposer les paramètres privés', async () => {
    const plans = [{ id: 'standard', name: 'Standard', priceFCFA: 2500, durationDays: 30 }];
    const { db, docs } = createFakeFirestore({
      'platformConfig/settings': {
        plans,
        updatedByUid: 'owner-uid-123',
        platformSettings: {
          latestAppVersion: '1.1.4',
          apkDownloadUrl: 'https://example.test/boutika.apk',
          releaseNotes: 'Correctifs',
          geminiApiKey: 'NEVER_COPY_THIS',
          internalSecret: 'NEVER_COPY_THIS_EITHER',
        },
      },
    });

    expect(await ensurePublicPlatformConfig(db)).toBe('created');
    const publicDoc = docs.get('platformConfig/public');
    expect(publicDoc?.plans).toEqual(normalizeOfficialPlans(plans as unknown as SubscriptionPlan[]));
    expect((publicDoc?.plans as Array<{ id: string; priceFCFA: number; durationDays: number }>).find((p) => p.id === 'lifetime')).toMatchObject({ priceFCFA: 3000, durationDays: 36500 });
    expect(publicDoc?.latestAppVersion).toBe('1.1.4');
    expect(publicDoc?.apkDownloadUrl).toBe('https://example.test/boutika.apk');
    expect(publicDoc).not.toHaveProperty('platformSettings');
    expect(JSON.stringify(publicDoc)).not.toContain('NEVER_COPY_THIS');
  });

  it('ne remplace jamais un document public déjà présent', async () => {
    const existing = { plans: [{ id: 'custom' }], latestAppVersion: '9.9.9' };
    const { db, docs } = createFakeFirestore({
      'platformConfig/public': existing,
      'platformConfig/settings': { plans: [{ id: 'standard' }] },
    });
    expect(await ensurePublicPlatformConfig(db)).toBe('already_exists');
    expect(docs.get('platformConfig/public')).toEqual(existing);
  });

  it('publie les tarifs intégrés si settings est absent ou invalide', async () => {
    const missing = createFakeFirestore();
    expect(await ensurePublicPlatformConfig(missing.db)).toBe('created_from_defaults');
    const missingPublic = missing.docs.get('platformConfig/public');
    expect(Array.isArray(missingPublic?.plans)).toBe(true);
    expect((missingPublic?.plans as unknown[]).length).toBeGreaterThan(0);
    expect(missingPublic?.updatedByUid).toBe('system-bootstrap');

    const invalid = createFakeFirestore({ 'platformConfig/settings': { plans: [] } });
    expect(await ensurePublicPlatformConfig(invalid.db)).toBe('created_from_defaults');
    expect(Array.isArray(invalid.docs.get('platformConfig/public')?.plans)).toBe(true);
  });
});
