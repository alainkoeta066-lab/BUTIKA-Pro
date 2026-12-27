import type { Firestore } from 'firebase-admin/firestore';
import { INITIAL_PLANS } from '../data/boutikaSeed.ts';
import { APP_VERSION, sanitizeUpdateUrl } from './appVersion.ts';
import { isValidPlansList } from './publicTariffs.ts';

export type PublicPlatformConfigBootstrapResult =
  | 'created'
  | 'already_exists'
  | 'settings_missing'
  | 'settings_invalid'
  | 'created_from_defaults';

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

/**
 * Repairs only the public projection when it is missing.
 * It copies allowlisted public fields from platformConfig/settings and never
 * overwrites an existing public document or exposes the private platformSettings map.
 */
export async function ensurePublicPlatformConfig(
  db: Firestore,
): Promise<PublicPlatformConfigBootstrapResult> {
  const publicRef = db.collection('platformConfig').doc('public');
  const settingsRef = db.collection('platformConfig').doc('settings');

  return db.runTransaction(async (tx) => {
    const publicSnap = await tx.get(publicRef);
    if (publicSnap.exists) return 'already_exists';

    const settingsSnap = await tx.get(settingsRef);
    if (!settingsSnap.exists) return 'settings_missing';

    const settings = asRecord(settingsSnap.data());
    const platformSettings = asRecord(settings.platformSettings);
    const plans = settings.plans;

    if (!isValidPlansList(plans)) return 'settings_invalid';

    const latestAppVersionRaw = platformSettings.latestAppVersion;
    const latestAppVersion = typeof latestAppVersionRaw === 'string' && latestAppVersionRaw.trim()
      ? latestAppVersionRaw.trim().slice(0, 24)
      : APP_VERSION;
    const apkDownloadUrlRaw = platformSettings.apkDownloadUrl;
    const candidateUrl = typeof apkDownloadUrlRaw === 'string' ? apkDownloadUrlRaw.trim() : '';
    const safeUrl = candidateUrl ? sanitizeUpdateUrl(candidateUrl) : '';
    const apkDownloadUrl = safeUrl && safeUrl.length <= 1500 ? safeUrl : '';
    const releaseNotesRaw = platformSettings.releaseNotes;
    const releaseNotes = typeof releaseNotesRaw === 'string' ? releaseNotesRaw.trim().slice(0, 300) : '';
    const updatedByUid = !usingDefaults && typeof settings.updatedByUid === 'string' &&
      /^[a-zA-Z0-9_\-]{3,128}$/.test(settings.updatedByUid)
      ? settings.updatedByUid
      : 'system-bootstrap';

    const publicData: Record<string, unknown> = {
      plans,
      latestAppVersion,
      apkDownloadUrl,
      updatedByUid,
      updatedAt: new Date(),
    };
    if (releaseNotes) publicData.releaseNotes = releaseNotes;

    tx.create(publicRef, publicData);
    return usingDefaults ? 'created_from_defaults' : 'created';
  });
}
