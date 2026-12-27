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

describe('nativeGoogleAuth — Google Auth integration', () => {
  it('detects native bridge status', () => {
    expect(typeof hasCapacitorGoogleAuthBridge()).toBe('boolean');
  });

  it('signInWithNativeGoogle and signInWithCapacitorGoogleAuthPlugin are exported and callable', () => {
    expect(typeof signInWithNativeGoogle).toBe('function');
    expect(typeof signInWithCapacitorGoogleAuthPlugin).toBe('function');
  });

  it('signOutNativeGoogle s’exécute sans erreur', async () => {
    await expect(signOutNativeGoogle()).resolves.toBeUndefined();
  });

  it('les messages d’information sont corrects', () => {
    expect(GOOGLE_CLOUD_UNAVAILABLE_NON_BLOCKING_MSG).toBeTruthy();
    expect(CLOUD_FALLBACK_TO_LOCAL_MSG).toBeTruthy();
    expect(LOCAL_MODE_BACKUP_REMINDER.toLowerCase()).toContain('sauvegarde');
  });
});
