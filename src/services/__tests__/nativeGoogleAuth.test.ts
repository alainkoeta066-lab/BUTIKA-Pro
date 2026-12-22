import { describe, expect, it } from 'vitest';
import {
  CLOUD_FALLBACK_TO_LOCAL_MSG,
  GOOGLE_CLOUD_UNAVAILABLE_NON_BLOCKING_MSG,
  hasCapacitorGoogleAuthBridge,
  LOCAL_MODE_BACKUP_REMINDER,
  signInWithCapacitorGoogleAuthPlugin,
  signInWithNativeGoogle,
  signOutNativeGoogle,
} from '../nativeGoogleAuth';

describe('nativeGoogleAuth — appels natifs Google strictement neutralisés', () => {
  it('désactive tout pont natif Capacitor GoogleAuth', () => {
    expect(hasCapacitorGoogleAuthBridge()).toBe(false);
  });

  it('signInWithNativeGoogle rejette immédiatement sans ouvrir de sélecteur natif', async () => {
    await expect(signInWithNativeGoogle()).rejects.toMatchObject({
      code: 'auth/merchant-google-disabled',
    });
  });

  it('signInWithCapacitorGoogleAuthPlugin rejette immédiatement sans ouvrir de sélecteur natif', async () => {
    await expect(signInWithCapacitorGoogleAuthPlugin()).rejects.toMatchObject({
      code: 'auth/merchant-google-disabled',
    });
  });

  it('signOutNativeGoogle s’exécute sans erreur comme no-op', async () => {
    await expect(signOutNativeGoogle()).resolves.toBeUndefined();
  });

  it('les messages d’information recommandent le mode local téléphone + PIN et la sauvegarde chiffrée', () => {
    expect(GOOGLE_CLOUD_UNAVAILABLE_NON_BLOCKING_MSG.toLowerCase()).toContain('code pin');
    expect(CLOUD_FALLBACK_TO_LOCAL_MSG.toLowerCase()).toContain('.boutika');
    expect(LOCAL_MODE_BACKUP_REMINDER.toLowerCase()).toContain('sauvegarde');
  });
});
