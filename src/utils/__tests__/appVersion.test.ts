import { describe, expect, it } from 'vitest';
import {
  APP_VERSION,
  compareSemver,
  evaluateReleasePublishConfig,
  isDeveloperWorkspaceUrl,
  isDirectApkUrl,
  isUpdateAvailable,
  normalizeUpdateUrlInput,
  sanitizeUpdateUrl,
  shouldShowUpdateAlert,
  suggestNextPatchVersion,
} from '../appVersion';

describe('appVersion (gestion des mises à jour)', () => {
  it('compare correctement les numéros de version sémantiques', () => {
    expect(compareSemver('1.1.0', '1.1.0')).toBe(0);
    expect(compareSemver('1.2.0', '1.1.9')).toBe(1);
    expect(compareSemver('1.0.9', '1.1.0')).toBe(-1);
    expect(compareSemver('2.0.0', '1.9.9')).toBe(1);
    expect(compareSemver('1.2', '1.1.0')).toBe(1);
    expect(compareSemver('v2', '1.9.9')).toBe(1);
  });

  it('détecte si une mise à jour plus récente est disponible', () => {
    expect(isUpdateAvailable(APP_VERSION, APP_VERSION)).toBe(false);
    expect(isUpdateAvailable('1.1.0', '1.2.0')).toBe(true);
    expect(isUpdateAvailable('1.1.0', '1.2')).toBe(true);
    expect(isUpdateAvailable('1.2.0', '1.1.0')).toBe(false);
    expect(isUpdateAvailable('1.1.0', undefined)).toBe(false);
  });

  it('valide uniquement les liens publics http/https et bloque les espaces développeur', () => {
    expect(sanitizeUpdateUrl('https://github.com/org/app/releases/latest')).toBe(
      'https://github.com/org/app/releases/latest',
    );
    expect(
      sanitizeUpdateUrl('https://github.com/org/app/releases/download/v1.2.0/boutika.apk'),
    ).toBe('https://github.com/org/app/releases/download/v1.2.0/boutika.apk');
    expect(sanitizeUpdateUrl('  http://192.168.1.10:3000/boutika.apk  ')).toBe(
      'http://192.168.1.10:3000/boutika.apk',
    );

    // Schémas dangereux
    expect(sanitizeUpdateUrl('javascript:alert(1)')).toBeNull();
    expect(sanitizeUpdateUrl('data:text/html,<script>')).toBeNull();
    expect(sanitizeUpdateUrl('')).toBeNull();
    expect(sanitizeUpdateUrl(null)).toBeNull();

    // Liens d'espace développeur systématiquement bloqués
    expect(isDeveloperWorkspaceUrl('https://aistudio.google.com/apps/drive/123')).toBe(true);
    expect(
      isDeveloperWorkspaceUrl(
        'https://ais-dev-4pmzjhi5qrex6cbgffbzet-142585068757.europe-west2.run.app/',
      ),
    ).toBe(true);
    expect(isDeveloperWorkspaceUrl('https://console.firebase.google.com/project/demo')).toBe(true);
    expect(isDeveloperWorkspaceUrl('https://github.com/org/app/actions/runs/42')).toBe(true);
    expect(isDeveloperWorkspaceUrl('https://github.com/org/app')).toBe(true);
    expect(isDeveloperWorkspaceUrl('http://localhost:3000/')).toBe(true);

    expect(sanitizeUpdateUrl('https://aistudio.google.com/apps/drive/123')).toBeNull();
    expect(
      sanitizeUpdateUrl(
        'https://ais-dev-4pmzjhi5qrex6cbgffbzet-142585068757.europe-west2.run.app/',
      ),
    ).toBeNull();
    expect(sanitizeUpdateUrl('https://github.com/org/app/actions')).toBeNull();

    // Détection de lien APK direct
    expect(isDirectApkUrl('https://boutika.ai/downloads/boutika-v1.2.0.apk')).toBe(true);
    expect(
      isDirectApkUrl('https://github.com/org/app/releases/download/v1.2.0/boutika.apk'),
    ).toBe(true);
    expect(isDirectApkUrl('https://boutika.ai/')).toBe(false);
  });

  it('normalise les liens sans protocole tout en préservant le rejet des schémas dangereux', () => {
    expect(normalizeUpdateUrlInput('drive.google.com/file/d/123/view')).toBe(
      'https://drive.google.com/file/d/123/view',
    );
    expect(normalizeUpdateUrlInput('  https://boutika.ai/app.apk  ')).toBe(
      'https://boutika.ai/app.apk',
    );
    expect(sanitizeUpdateUrl(normalizeUpdateUrlInput('javascript:alert(1)'))).toBeNull();
    expect(sanitizeUpdateUrl(normalizeUpdateUrlInput('ftp://example.com/app.apk'))).toBeNull();
  });

  it('propose automatiquement la version supérieure et vérifie la publication Admin', () => {
    expect(suggestNextPatchVersion('1.1.0')).toBe('1.1.1');
    expect(suggestNextPatchVersion('1.2')).toBe('1.2.1');

    // Publication Web/PWA sans lien externe (mise à jour auto sur la page publique)
    const webOnly = evaluateReleasePublishConfig({
      currentAppVersion: '1.1.0',
      draftVersion: '1.2.0',
      draftUrl: '',
    });
    expect(webOnly.ok).toBe(true);
    expect(webOnly.normalizedVersion).toBe('1.2.0');
    expect(webOnly.normalizedUrl).toBe('');

    // Si l'admin colle un lien d'espace développeur, publication refusée avec message clair
    const devUrl = evaluateReleasePublishConfig({
      currentAppVersion: '1.1.0',
      draftVersion: '1.2.0',
      draftUrl: 'https://aistudio.google.com/apps/drive/xyz',
    });
    expect(devUrl.ok).toBe(false);
    expect(devUrl.error).toContain('développeur');

    const aisDevUrl = evaluateReleasePublishConfig({
      currentAppVersion: '1.1.0',
      draftVersion: '1.2.0',
      draftUrl: 'https://ais-dev-abc123.europe-west2.run.app',
    });
    expect(aisDevUrl.ok).toBe(false);

    // Si l'admin colle uniquement un nouveau lien en laissant 1.1.0, la version passe automatiquement à 1.1.1
    const bumped = evaluateReleasePublishConfig({
      currentAppVersion: '1.1.0',
      draftVersion: '1.1.0',
      draftUrl: 'drive.google.com/file/d/abc/view',
    });
    expect(bumped.ok).toBe(true);
    expect(bumped.autoBumped).toBe(true);
    expect(bumped.normalizedVersion).toBe('1.1.1');
    expect(bumped.normalizedUrl).toBe('https://drive.google.com/file/d/abc/view');

    // Si l'admin saisit une version déjà supérieure, aucun auto-bump
    const explicit = evaluateReleasePublishConfig({
      currentAppVersion: '1.1.0',
      draftVersion: '1.2.0',
      draftUrl: 'https://boutika.ai/boutika-v1.2.0.apk',
    });
    expect(explicit.ok).toBe(true);
    expect(explicit.autoBumped).toBe(false);
    expect(explicit.normalizedVersion).toBe('1.2.0');

    // URL invalide refusée explicitement
    const badUrl = evaluateReleasePublishConfig({
      currentAppVersion: '1.1.0',
      draftVersion: '1.2.0',
      draftUrl: 'lien invalide sans domaine',
    });
    expect(badUrl.ok).toBe(false);
  });

  it('déclenche l’alerte globale pour toute version supérieure (avec ou sans APK) non ignorée', () => {
    expect(
      shouldShowUpdateAlert('1.1.0', {
        latestAppVersion: '1.2.0',
        apkDownloadUrl: 'https://boutika.ai/app-v1.2.0.apk',
      }),
    ).toBe(true);

    // Sans lien APK externe, l'alerte Web/PWA est bien déclenchée (retour auto sur le site public)
    expect(
      shouldShowUpdateAlert('1.1.0', {
        latestAppVersion: '1.2.0',
        apkDownloadUrl: '',
      }),
    ).toBe(true);

    // Si un ancien lien développeur était enregistré en base, l'alerte bascule proprement en mode site public
    expect(
      shouldShowUpdateAlert('1.1.0', {
        latestAppVersion: '1.2.0',
        apkDownloadUrl: 'https://aistudio.google.com/apps/drive/123',
      }),
    ).toBe(true);

    expect(
      shouldShowUpdateAlert(
        '1.1.0',
        {
          latestAppVersion: '1.2.0',
          apkDownloadUrl: 'https://boutika.ai/app-v1.2.0.apk',
        },
        '1.2.0',
      ),
    ).toBe(false);

    // Une nouvelle version 1.3.0 ré-alerte même si 1.2.0 avait été reportée
    expect(
      shouldShowUpdateAlert(
        '1.1.0',
        {
          latestAppVersion: '1.3.0',
          apkDownloadUrl: 'https://boutika.ai/app-v1.3.0.apk',
        },
        '1.2.0',
      ),
    ).toBe(true);

    // Persistance d'une mise à jour déjà lancée / ignorée (même version + même lien)
    const dismissedRecord = {
      version: '1.1.1',
      url: 'https://boutika.ai/app-v1.1.1.apk',
      action: 'started' as const,
      updatedAt: '2026-11-30T10:00:00Z',
    };
    expect(
      shouldShowUpdateAlert(
        '1.1.0',
        {
          latestAppVersion: '1.1.1',
          apkDownloadUrl: 'https://boutika.ai/app-v1.1.1.apk',
        },
        dismissedRecord,
      ),
    ).toBe(false);

    // Ré-alerte si l'administrateur change le lien ou publie une version supérieure
    expect(
      shouldShowUpdateAlert(
        '1.1.0',
        {
          latestAppVersion: '1.1.1',
          apkDownloadUrl: 'https://boutika.ai/app-v1.1.1-fix.apk',
        },
        dismissedRecord,
      ),
    ).toBe(true);
    expect(
      shouldShowUpdateAlert(
        '1.1.0',
        {
          latestAppVersion: '1.1.2',
          apkDownloadUrl: 'https://boutika.ai/app-v1.1.1.apk',
        },
        dismissedRecord,
      ),
    ).toBe(true);
  });
});
