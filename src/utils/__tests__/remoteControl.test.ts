import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../firebase', () => ({
  app: null,
  auth: null,
  db: null,
  isFirestoreServiceAvailable: () => false,
  getFirestoreInitError: () => 'Firestore disabled in isolated unit test',
  isAuthServiceAvailable: () => false,
  getAuthInitError: () => 'Auth disabled in isolated unit test',
}));
import {
  ALLOWED_REMOTE_COMMAND_TYPES,
  buildCommandReceiptId,
  compareSemver,
  createDefaultGlobalRemoteConfig,
  isRemoteCommandExpired,
  isValidRemoteCommandType,
  isVersionBelowMinimum,
  mergeEffectiveBoutiqueConfig,
  sanitizeRemoteCommandPayload,
  stripDangerousText,
} from '../remoteControl';
import { shouldExecuteCommandOnDevice } from '../../services/remoteControlService';
import type { BoutiqueRemoteOverride, RemoteCommandRecord } from '../../types/boutika';

describe('Contrôle à distance sécurisé — Allowlist & Assainissement', () => {
  it('autorise exclusivement les 7 commandes prévues', () => {
    expect(ALLOWED_REMOTE_COMMAND_TYPES).toEqual([
      'refresh_config',
      'show_announcement',
      'set_maintenance',
      'toggle_feature',
      'revoke_session',
      'request_diagnostic',
      'request_sync',
    ]);
    for (const cmd of ALLOWED_REMOTE_COMMAND_TYPES) {
      expect(isValidRemoteCommandType(cmd)).toBe(true);
    }
  });

  it('rejette catégoriquement les commandes interdites (code arbitraire, shell, suppression, caméra)', () => {
    const forbidden = [
      'eval_js',
      'exec_shell',
      'wipe_data',
      'delete_all',
      'open_camera',
      'record_mic',
      'bypass_android_permissions',
      '__proto__',
      '',
    ];
    for (const bad of forbidden) {
      expect(isValidRemoteCommandType(bad)).toBe(false);
    }
  });

  it('supprime HTML, javascript: et data: dans les textes distants', () => {
    const raw = '<script>alert(1)</script> Bonjour <b>boutique</b> javascript:evil() data:text/html,x';
    const cleaned = stripDangerousText(raw, 200);
    expect(cleaned).not.toContain('<script>');
    expect(cleaned).not.toContain('<b>');
    expect(cleaned.toLowerCase()).not.toContain('javascript:');
    expect(cleaned.toLowerCase()).not.toContain('data:');
    expect(cleaned).toContain('Bonjour');
  });

  it('assainit le payload de commande et ignore les propriétés inconnues', () => {
    const payload = sanitizeRemoteCommandPayload({
      title: '<b>Info</b> Mise à jour',
      message: '<img src=x onerror=alert(1)> Disponible ce soir',
      severity: 'warning',
      featureKey: 'assistantEnabled',
      featureEnabled: false,
      injectedCode: 'process.exit(1)',
      unknownFlag: true,
    });
    expect(payload.title).toBe('Info Mise à jour');
    expect(payload.message).toBe('Disponible ce soir');
    expect(payload.severity).toBe('warning');
    expect(payload.featureKey).toBe('assistantEnabled');
    expect(payload.featureEnabled).toBe(false);
    expect('injectedCode' in payload).toBe(false);
    expect('unknownFlag' in payload).toBe(false);
  });
});

describe('Fusion non destructive Config globale + Surcharge par boutique', () => {
  it('conserve les réglages globaux lorsqu’aucune surcharge active n’existe', () => {
    const globalCfg = createDefaultGlobalRemoteConfig('2026-12-01T10:00:00.000Z');
    globalCfg.welcomeMessage = 'Message global';
    globalCfg.featureFlags.ordersEnabled = false;

    const merged = mergeEffectiveBoutiqueConfig(globalCfg, null);
    expect(merged.hasOverride).toBe(false);
    expect(merged.welcomeMessage).toBe('Message global');
    expect(merged.featureFlags.ordersEnabled).toBe(false);
    expect(merged.featureFlags.salesEnabled).toBe(true);
  });

  it('priorise la surcharge boutique sans altérer les autres boutiques', () => {
    const globalCfg = createDefaultGlobalRemoteConfig('2026-12-01T10:00:00.000Z');
    globalCfg.welcomeMessage = 'Global';
    globalCfg.maintenanceMode = false;
    globalCfg.aiGlobalEnabled = true;

    const override: BoutiqueRemoteOverride = {
      boutiqueId: 'btq_test_1',
      enabled: true,
      welcomeMessageOverride: 'Bienvenue chez Fatou !',
      maintenanceModeOverride: true,
      aiEnabledOverride: false,
      featureFlagsOverride: { reportsEnabled: false },
      updatedByUid: 'admin',
      updatedByEmailMasked: 'al***@gmail.com',
      updatedAt: '2026-12-02T10:00:00.000Z',
    };

    const mergedShop = mergeEffectiveBoutiqueConfig(globalCfg, override);
    expect(mergedShop.hasOverride).toBe(true);
    expect(mergedShop.welcomeMessage).toBe('Bienvenue chez Fatou !');
    expect(mergedShop.maintenanceMode).toBe(true);
    expect(mergedShop.aiGlobalEnabled).toBe(false);
    expect(mergedShop.featureFlags.reportsEnabled).toBe(false);
    expect(mergedShop.featureFlags.salesEnabled).toBe(true);

    // Une autre boutique garde bien les valeurs globales
    const otherShop = mergeEffectiveBoutiqueConfig(globalCfg, null);
    expect(otherShop.welcomeMessage).toBe('Global');
    expect(otherShop.maintenanceMode).toBe(false);
    expect(otherShop.aiGlobalEnabled).toBe(true);
  });
});

describe('Expiration, Semver et Idempotence des commandes', () => {
  it('construit un ID de reçu idempotent {boutiqueId}_{deviceId}', () => {
    expect(buildCommandReceiptId('btq_01', 'dev_abc123')).toBe('btq_01_dev_abc123');
    expect(buildCommandReceiptId('btq!@#', 'dev$%^')).toBe('btq_dev');
  });

  it('évalue correctement l’expiration et la version minimale', () => {
    const now = Date.parse('2026-12-10T12:00:00.000Z');
    expect(isRemoteCommandExpired('2026-12-10T11:59:59.000Z', now)).toBe(true);
    expect(isRemoteCommandExpired('2026-12-10T12:05:00.000Z', now)).toBe(false);
    expect(isRemoteCommandExpired('date-invalide', now)).toBe(true);

    expect(compareSemver('1.2.0', '1.10.0')).toBe(-1);
    expect(isVersionBelowMinimum('1.0.4', '1.1.0')).toBe(true);
    expect(isVersionBelowMinimum('1.2.0', '1.1.0')).toBe(false);
  });

  it('empêche la double exécution, le mauvais ciblage et les commandes expirées', () => {
    const now = Date.parse('2026-12-10T12:00:00.000Z');
    const baseCmd: RemoteCommandRecord = {
      commandId: 'CMD-1',
      type: 'refresh_config',
      targetScope: 'boutique',
      targetBoutiqueId: 'btq_a',
      targetDeviceId: 'dev_1',
      payload: {},
      reason: 'Rafraîchissement de test',
      status: 'en_attente',
      createdByUid: 'admin',
      createdByEmailMasked: 'al***@gmail.com',
      createdAt: '2026-12-10T11:50:00.000Z',
      expiresAt: '2026-12-10T15:00:00.000Z',
      updatedAt: '2026-12-10T11:50:00.000Z',
    };

    expect(shouldExecuteCommandOnDevice(baseCmd, 'btq_a', 'dev_1', new Set(), now).execute).toBe(true);
    expect(shouldExecuteCommandOnDevice(baseCmd, 'btq_a', 'dev_1', new Set(['CMD-1']), now)).toEqual({
      execute: false,
      reason: 'already_executed',
    });
    expect(shouldExecuteCommandOnDevice(baseCmd, 'btq_b', 'dev_1', new Set(), now)).toEqual({
      execute: false,
      reason: 'wrong_target',
    });
    expect(
      shouldExecuteCommandOnDevice(
        { ...baseCmd, expiresAt: '2026-12-10T11:00:00.000Z' },
        'btq_a',
        'dev_1',
        new Set(),
        now,
      ),
    ).toEqual({
      execute: false,
      reason: 'expired',
    });
  });
});

describe('Vérification statique de firestore.rules (contrôle à distance)', () => {
  const rulesText = readFileSync(resolve(process.cwd(), 'firestore.rules'), 'utf8');

  it('protège remoteConfig, boutiqueOverrides, registeredDevices et remoteCommands', () => {
    expect(rulesText).toContain('match /remoteConfig/{configId}');
    expect(rulesText).toContain('match /boutiqueOverrides/{boutiqueId}');
    expect(rulesText).toContain('match /registeredDevices/{deviceId}');
    expect(rulesText).toContain('match /remoteCommands/{commandId}');
    expect(rulesText).toContain('match /receipts/{receiptId}');
    expect(rulesText).toContain('isAllowedRemoteCommandType');
    expect(rulesText).toContain('isBoutiqueOwner(resource.data.targetBoutiqueId)');
    // Vérifie qu'un commerçant ne peut pas modifier son statut revoked
    expect(rulesText).toContain('incoming().revoked == existing().revoked');
  });
});
