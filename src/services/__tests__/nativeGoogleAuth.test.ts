import { describe, expect, it, vi } from 'vitest';
import { Capacitor } from '@capacitor/core';
import {
  CLOUD_FALLBACK_TO_LOCAL_MSG,
  GOOGLE_CLOUD_UNAVAILABLE_NON_BLOCKING_MSG,
  hasCapacitorGoogleAuthBridge,
  LOCAL_MODE_BACKUP_REMINDER,
  signInWithCapacitorGoogleAuthPlugin,
  signInWithNativeGoogle,
  signOutNativeGoogle,
} from '../nativeGoogleAuth';

describe('nativeGoogleAuth — pont Google Firebase natif', () => {
  it('n’active le pont natif que dans un runtime Capacitor', () => {
    expect(hasCapacitorGoogleAuthBridge()).toBe(false);
  });

  it('signale un plugin Firebase Authentication absent dans un runtime natif', async () => {
    const nativeSpy = vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
    const pluginSpy = vi.spyOn(Capacitor, 'isPluginAvailable').mockReturnValue(false);
    try {
      await expect(signInWithNativeGoogle()).rejects.toMatchObject({
        code: 'auth/native-plugin-missing',
      });
    } finally {
      nativeSpy.mockRestore();
      pluginSpy.mockRestore();
    }
  });

  it('refuse le parcours natif dans un environnement de test Web', async () => {
    await expect(signInWithNativeGoogle()).rejects.toMatchObject({
      code: 'auth/native-google-unavailable',
    });
  });

  it('ne lance pas le sélecteur natif hors d’Android/iOS', async () => {
    await expect(signInWithCapacitorGoogleAuthPlugin()).rejects.toMatchObject({
      code: 'auth/native-google-unavailable',
    });
  });

  it('signOutNativeGoogle s’exécute sans erreur comme no-op', async () => {
    await expect(signOutNativeGoogle()).resolves.toBeUndefined();
  });

  it('les messages expliquent les exigences de connexion et de sauvegarde', () => {
    expect(GOOGLE_CLOUD_UNAVAILABLE_NON_BLOCKING_MSG.toLowerCase()).toContain('internet');
    expect(CLOUD_FALLBACK_TO_LOCAL_MSG.toLowerCase()).toContain('.boutika');
    expect(LOCAL_MODE_BACKUP_REMINDER.toLowerCase()).toContain('sauvegarde');
  });
});
