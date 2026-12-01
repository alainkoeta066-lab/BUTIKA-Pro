export const APP_VERSION = '1.1.0';
export const MAX_UPDATE_URL_LENGTH = 1500;

export interface AppReleaseInfo {
  latestAppVersion: string;
  apkDownloadUrl: string;
  releaseNotes?: string;
}

export interface ReleasePublishEvaluation {
  ok: boolean;
  normalizedVersion: string;
  normalizedUrl: string;
  autoBumped: boolean;
  error?: string;
}

function parseSemverParts(version: string): [number, number, number] | null {
  const cleaned = version.trim().replace(/^v/i, '').split(/[-+]/)[0];
  const m = /^(\d+)(?:\.(\d+))?(?:\.(\d+))?$/.exec(cleaned);
  if (!m) return null;
  return [Number(m[1]), Number(m[2] ?? '0'), Number(m[3] ?? '0')];
}

export function compareSemver(a: string, b: string): number {
  const pa = parseSemverParts(a);
  const pb = parseSemverParts(b);
  if (!pa || !pb) return 0;
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] > pb[i]) return 1;
    if (pa[i] < pb[i]) return -1;
  }
  return 0;
}

export function isUpdateAvailable(currentVersion: string, latestVersion?: string | null): boolean {
  if (typeof latestVersion !== 'string' || !latestVersion.trim()) return false;
  return compareSemver(latestVersion, currentVersion) > 0;
}

export function normalizeUpdateUrlInput(raw?: string | null): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) && !trimmed.startsWith('/') && trimmed.includes('.')) {
    return `https://${trimmed}`;
  }
  return trimmed;
}

export function sanitizeUpdateUrl(raw?: string | null): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_UPDATE_URL_LENGTH) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function suggestNextPatchVersion(version?: string | null): string {
  const parts = typeof version === 'string' ? parseSemverParts(version) : null;
  if (!parts) return '1.1.1';
  return `${parts[0]}.${parts[1]}.${parts[2] + 1}`;
}

export function evaluateReleasePublishConfig(params: {
  currentAppVersion: string;
  draftVersion?: string | null;
  draftUrl?: string | null;
}): ReleasePublishEvaluation {
  const rawUrl = typeof params.draftUrl === 'string' ? params.draftUrl.trim() : '';
  const rawVersion = typeof params.draftVersion === 'string' ? params.draftVersion.trim() : '';

  if (!rawUrl) {
    const cleanVer = parseSemverParts(rawVersion) ? rawVersion : params.currentAppVersion;
    return {
      ok: true,
      normalizedVersion: cleanVer.slice(0, 24),
      normalizedUrl: '',
      autoBumped: false,
    };
  }

  const candidateUrl = normalizeUpdateUrlInput(rawUrl);
  if (candidateUrl.length > MAX_UPDATE_URL_LENGTH) {
    return {
      ok: false,
      normalizedVersion: rawVersion || params.currentAppVersion,
      normalizedUrl: '',
      autoBumped: false,
      error: `Le lien de mise à jour dépasse ${MAX_UPDATE_URL_LENGTH} caractères.`,
    };
  }

  const safeUrl = sanitizeUpdateUrl(candidateUrl);
  if (!safeUrl) {
    return {
      ok: false,
      normalizedVersion: rawVersion || params.currentAppVersion,
      normalizedUrl: '',
      autoBumped: false,
      error: 'Lien de mise à jour invalide : saisissez une adresse web commençant par https:// (ou http://).',
    };
  }

  const parsedDraft = rawVersion ? parseSemverParts(rawVersion) : null;
  if (!parsedDraft || compareSemver(rawVersion, params.currentAppVersion) <= 0) {
    const bumped = suggestNextPatchVersion(params.currentAppVersion);
    return {
      ok: true,
      normalizedVersion: bumped,
      normalizedUrl: safeUrl,
      autoBumped: true,
    };
  }

  return {
    ok: true,
    normalizedVersion: rawVersion.slice(0, 24),
    normalizedUrl: safeUrl,
    autoBumped: false,
  };
}

export const DISMISSED_UPDATE_STORAGE_KEY = 'boutika-dismissed-update-v1';

export interface DismissedUpdateRecord {
  version: string;
  url: string;
  action: 'started' | 'dismissed';
  updatedAt: string;
}

export function isDismissedUpdateRecord(u: unknown): u is DismissedUpdateRecord {
  if (typeof u !== 'object' || u === null || Array.isArray(u)) return false;
  const r = u as Record<string, unknown>;
  return (
    typeof r.version === 'string' &&
    r.version.trim().length > 0 &&
    typeof r.url === 'string' &&
    (r.action === 'started' || r.action === 'dismissed') &&
    typeof r.updatedAt === 'string'
  );
}

export function shouldShowUpdateAlert(
  currentVersion: string,
  release: AppReleaseInfo | null | undefined,
  dismissed?: string | DismissedUpdateRecord | null,
): boolean {
  if (!release) return false;
  if (!isUpdateAvailable(currentVersion, release.latestAppVersion)) return false;
  const safeUrl = sanitizeUpdateUrl(release.apkDownloadUrl);
  if (safeUrl === null) return false;

  if (typeof dismissed === 'string') {
    if (dismissed.trim() && compareSemver(dismissed, release.latestAppVersion) >= 0) {
      return false;
    }
  } else if (dismissed && isDismissedUpdateRecord(dismissed)) {
    const sameOrNewerVersion = compareSemver(dismissed.version, release.latestAppVersion) >= 0;
    const newerVersionPublished = compareSemver(release.latestAppVersion, dismissed.version) > 0;
    const urlChangedForSameVersion =
      compareSemver(release.latestAppVersion, dismissed.version) === 0 &&
      dismissed.url !== safeUrl;
    if (sameOrNewerVersion && !newerVersionPublished && !urlChangedForSameVersion) {
      return false;
    }
  }
  return true;
}
