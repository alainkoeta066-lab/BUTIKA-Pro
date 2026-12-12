const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '0.0.0.0', '::1', '[::1]']);

export interface NormalizeApiBaseUrlOptions {
  /** En production, exige HTTPS et interdit les adresses locales (localhost / 127.0.0.1). */
  isProd?: boolean;
  /** Lève une erreur explicite si une URL non-HTTPS ou locale est fournie en production. */
  throwOnInvalidProd?: boolean;
}

export function normalizeApiBaseUrl(
  raw: unknown,
  options?: NormalizeApiBaseUrlOptions,
): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (!/^https?:\/\//i.test(trimmed)) {
    return '';
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return '';
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return '';
  }
  if (!parsed.hostname || parsed.username || parsed.password) {
    return '';
  }

  const isProd = Boolean(options?.isProd);
  const hostLower = parsed.hostname.toLowerCase();

  if (isProd && parsed.protocol !== 'https:') {
    if (options?.throwOnInvalidProd) {
      throw new Error('L’API de production doit utiliser HTTPS.');
    }
    return '';
  }

  if (isProd && LOCAL_HOSTNAMES.has(hostLower)) {
    if (options?.throwOnInvalidProd) {
      throw new Error('Adresse API locale interdite en production.');
    }
    return '';
  }

  const basePath = parsed.pathname.replace(/\/+$/, '');
  return `${parsed.origin}${basePath}`;
}

export function resolveApiBaseUrl(): string {
  const env = typeof import.meta !== 'undefined' ? import.meta.env : undefined;
  const configured = env?.VITE_API_BASE_URL;
  const isProd = Boolean(env?.PROD);
  return normalizeApiBaseUrl(configured, { isProd, throwOnInvalidProd: true });
}
