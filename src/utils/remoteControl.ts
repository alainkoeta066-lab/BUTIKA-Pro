import type {
  BoutiqueRemoteOverride,
  EffectiveBoutiqueRemoteConfig,
  FeatureFlagsConfig,
  GlobalRemoteConfig,
  RegisteredDevicePlatform,
  RemoteAnnouncementSeverity,
  RemoteCommandPayload,
  RemoteCommandType,
} from '../types/boutika';

/**
 * Strict allowlist of remote commands permitted by BOUTIKA AI.
 * Any command type outside this list MUST be rejected both client-side and in Firestore rules.
 * Explicitly forbidden: arbitrary JS/code execution, shell/terminal, silent data deletion,
 * camera/microphone access, or Android permission bypasses.
 */
export const ALLOWED_REMOTE_COMMAND_TYPES: ReadonlyArray<RemoteCommandType> = [
  'refresh_config',
  'show_announcement',
  'set_maintenance',
  'toggle_feature',
  'revoke_session',
  'request_diagnostic',
  'request_sync',
] as const;

const ALLOWED_COMMAND_SET: ReadonlySet<string> = new Set(ALLOWED_REMOTE_COMMAND_TYPES);

export const REMOTE_COMMAND_LABELS: Record<RemoteCommandType, { label: string; description: string; risk: 'low' | 'medium' | 'high' }> = {
  refresh_config: {
    label: 'Rafraîchir la configuration',
    description: 'Demande à l’appareil de relire immédiatement la configuration globale et ses surcharges.',
    risk: 'low',
  },
  show_announcement: {
    label: 'Afficher une annonce',
    description: 'Affiche un bandeau d’information sécurisé (texte brut) dans l’espace commerçant.',
    risk: 'low',
  },
  set_maintenance: {
    label: 'Basculer le mode maintenance',
    description: 'Active ou désactive l’avis de maintenance en ligne sans bloquer les ventes locales.',
    risk: 'medium',
  },
  toggle_feature: {
    label: 'Activer/désactiver un module',
    description: 'Modifie temporairement la disponibilité d’un module autorisé sur l’appareil ciblé.',
    risk: 'medium',
  },
  request_diagnostic: {
    label: 'Demander un diagnostic',
    description: 'Renvoie un résumé technique minimal (version, état réseau, erreurs de synchro).',
    risk: 'low',
  },
  request_sync: {
    label: 'Demander une synchronisation',
    description: 'Déclenche une passe de synchronisation cloud avec accusé de réception.',
    risk: 'low',
  },
  revoke_session: {
    label: 'Révoquer la session distante',
    description: 'Déconnecte la session cloud de l’appareil ciblé sans JAMAIS supprimer les données locales.',
    risk: 'high',
  },
};

export const FEATURE_FLAG_KEYS: ReadonlyArray<keyof FeatureFlagsConfig> = [
  'salesEnabled',
  'productsEnabled',
  'stockEnabled',
  'ordersEnabled',
  'clientsEnabled',
  'expensesEnabled',
  'reportsEnabled',
  'assistantEnabled',
  'cloudSyncEnabled',
  'paymentsEnabled',
] as const;

export const FEATURE_FLAG_LABELS: Record<keyof FeatureFlagsConfig, string> = {
  salesEnabled: 'Ventes & Caisse',
  productsEnabled: 'Produits & Catalogue',
  stockEnabled: 'Gestion de stock',
  ordersEnabled: 'Commandes clients',
  clientsEnabled: 'Clients & Fidélité',
  expensesEnabled: 'Dépenses',
  reportsEnabled: 'Rapports & Bilans',
  assistantEnabled: 'Assistant IA (en ligne)',
  cloudSyncEnabled: 'Synchronisation Cloud',
  paymentsEnabled: 'Paiements & Abonnements',
};

const SAFE_ID_REGEX = /^[a-zA-Z0-9_\-]{1,128}$/;
const SAFE_DEVICE_ID_REGEX = /^[a-zA-Z0-9_\-]{6,96}$/;
const SAFE_VERSION_REGEX = /^[0-9]+(\.[0-9]+){0,2}$/;

const FEATURE_FLAG_KEY_SET: ReadonlySet<string> = new Set(FEATURE_FLAG_KEYS);
const SEVERITY_SET: ReadonlySet<string> = new Set<RemoteAnnouncementSeverity>(['info', 'warning', 'critical']);

export function isValidRemoteCommandType(value: unknown): value is RemoteCommandType {
  return typeof value === 'string' && ALLOWED_COMMAND_SET.has(value);
}

export function isValidSafeId(value: unknown): value is string {
  return typeof value === 'string' && SAFE_ID_REGEX.test(value);
}

export function isValidDeviceId(value: unknown): value is string {
  return typeof value === 'string' && SAFE_DEVICE_ID_REGEX.test(value);
}

export function stripDangerousText(raw: unknown, maxLength: number): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/<[^>]*>/g, '')
    .replace(/javascript:/gi, '')
    .replace(/data:/gi, '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLength);
}

export function sanitizeRemoteCommandPayload(raw: unknown): RemoteCommandPayload {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const src = raw as Record<string, unknown>;
  const out: RemoteCommandPayload = {};

  if (typeof src.title === 'string') {
    const clean = stripDangerousText(src.title, 120);
    if (clean) out.title = clean;
  }
  if (typeof src.message === 'string') {
    const clean = stripDangerousText(src.message, 600);
    if (clean) out.message = clean;
  }
  if (typeof src.severity === 'string' && SEVERITY_SET.has(src.severity)) {
    out.severity = src.severity as RemoteAnnouncementSeverity;
  }
  if (typeof src.maintenanceMode === 'boolean') {
    out.maintenanceMode = src.maintenanceMode;
  }
  if (typeof src.featureKey === 'string' && FEATURE_FLAG_KEY_SET.has(src.featureKey)) {
    out.featureKey = src.featureKey as keyof FeatureFlagsConfig;
  }
  if (typeof src.featureEnabled === 'boolean') {
    out.featureEnabled = src.featureEnabled;
  }

  return out;
}

export function isRemoteCommandExpired(expiresAtIso: string, nowMs: number = Date.now()): boolean {
  const expMs = Date.parse(expiresAtIso);
  if (!Number.isFinite(expMs)) return true;
  return expMs <= nowMs;
}

export function buildCommandReceiptId(boutiqueId: string, deviceId: string): string {
  const safeBoutique = boutiqueId.replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, 60);
  const safeDevice = deviceId.replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, 60);
  const combined = `${safeBoutique}_${safeDevice}`;
  return combined.slice(0, 128);
}

export function createDefaultFeatureFlags(): FeatureFlagsConfig {
  return {
    salesEnabled: true,
    productsEnabled: true,
    stockEnabled: true,
    ordersEnabled: true,
    clientsEnabled: true,
    expensesEnabled: true,
    reportsEnabled: true,
    assistantEnabled: true,
    cloudSyncEnabled: true,
    paymentsEnabled: true,
  };
}

export function createDefaultGlobalRemoteConfig(nowIso: string = new Date().toISOString()): GlobalRemoteConfig {
  return {
    id: 'global',
    welcomeMessage: 'Bienvenue sur BOUTIKA AI — pilotez vos ventes, stocks et marges en toute sérénité.',
    announcementActive: false,
    announcementTitle: '',
    announcementMessage: '',
    announcementSeverity: 'info',
    maintenanceMode: false,
    maintenanceMessage: 'Maintenance technique en cours sur les services en ligne. Vos ventes locales restent disponibles.',
    featureFlags: createDefaultFeatureFlags(),
    aiGlobalEnabled: true,
    aiDailyQuotaHint: 60,
    aiNoticeMessage: 'L’assistant IA nécessite une connexion Internet. Vos opérations commerciales classiques fonctionnent hors ligne.',
    minSupportedVersion: '1.0.0',
    onlineServicesAvailable: true,
    configVersion: 1,
    updatedByUid: 'system',
    updatedByEmailMasked: 'system',
    updatedAt: nowIso,
  };
}

/**
 * Merges global remote configuration with an optional per-boutique override.
 * Per-boutique overrides ALWAYS take precedence when `override.enabled === true`,
 * so saving global settings never silently wipes boutique-specific overrides.
 */
export function mergeEffectiveBoutiqueConfig(
  globalCfg: GlobalRemoteConfig | null | undefined,
  override: BoutiqueRemoteOverride | null | undefined,
): EffectiveBoutiqueRemoteConfig {
  const base = globalCfg ?? createDefaultGlobalRemoteConfig();
  const baseFlags: FeatureFlagsConfig = {
    ...createDefaultFeatureFlags(),
    ...(base.featureFlags || {}),
  };

  if (!override || !override.enabled) {
    return {
      welcomeMessage: base.welcomeMessage,
      announcementActive: base.announcementActive,
      announcementTitle: base.announcementTitle,
      announcementMessage: base.announcementMessage,
      announcementSeverity: base.announcementSeverity,
      maintenanceMode: base.maintenanceMode,
      maintenanceMessage: base.maintenanceMessage,
      featureFlags: baseFlags,
      aiGlobalEnabled: base.aiGlobalEnabled,
      aiDailyQuotaHint: base.aiDailyQuotaHint,
      aiNoticeMessage: base.aiNoticeMessage,
      minSupportedVersion: base.minSupportedVersion,
      onlineServicesAvailable: base.onlineServicesAvailable,
      configVersion: base.configVersion,
      hasOverride: false,
      updatedAt: base.updatedAt,
    };
  }

  const mergedFlags: FeatureFlagsConfig = { ...baseFlags };
  if (override.featureFlagsOverride) {
    for (const key of FEATURE_FLAG_KEYS) {
      const val = override.featureFlagsOverride[key];
      if (typeof val === 'boolean') {
        mergedFlags[key] = val;
      }
    }
  }

  return {
    welcomeMessage:
      typeof override.welcomeMessageOverride === 'string' && override.welcomeMessageOverride.trim().length > 0
        ? override.welcomeMessageOverride.trim()
        : base.welcomeMessage,
    announcementActive:
      typeof override.announcementActiveOverride === 'boolean'
        ? override.announcementActiveOverride
        : base.announcementActive,
    announcementTitle:
      typeof override.announcementTitleOverride === 'string' && override.announcementTitleOverride.trim().length > 0
        ? override.announcementTitleOverride.trim()
        : base.announcementTitle,
    announcementMessage:
      typeof override.announcementMessageOverride === 'string' && override.announcementMessageOverride.trim().length > 0
        ? override.announcementMessageOverride.trim()
        : base.announcementMessage,
    announcementSeverity: base.announcementSeverity,
    maintenanceMode:
      typeof override.maintenanceModeOverride === 'boolean'
        ? override.maintenanceModeOverride
        : base.maintenanceMode,
    maintenanceMessage:
      typeof override.maintenanceMessageOverride === 'string' && override.maintenanceMessageOverride.trim().length > 0
        ? override.maintenanceMessageOverride.trim()
        : base.maintenanceMessage,
    featureFlags: mergedFlags,
    aiGlobalEnabled:
      typeof override.aiEnabledOverride === 'boolean'
        ? override.aiEnabledOverride
        : base.aiGlobalEnabled,
    aiDailyQuotaHint: base.aiDailyQuotaHint,
    aiNoticeMessage: base.aiNoticeMessage,
    minSupportedVersion: base.minSupportedVersion,
    onlineServicesAvailable: base.onlineServicesAvailable,
    configVersion: base.configVersion,
    hasOverride: true,
    updatedAt: override.updatedAt || base.updatedAt,
  };
}

export function isVersionStringValid(version: string): boolean {
  return SAFE_VERSION_REGEX.test(version.trim());
}

export function compareSemver(a: string, b: string): number {
  const pa = a.trim().split('.').map((n) => Number.parseInt(n, 10) || 0);
  const pb = b.trim().split('.').map((n) => Number.parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i += 1) {
    const va = pa[i] ?? 0;
    const vb = pb[i] ?? 0;
    if (va < vb) return -1;
    if (va > vb) return 1;
  }
  return 0;
}

export function isVersionBelowMinimum(currentVersion: string, minSupportedVersion: string): boolean {
  if (!currentVersion || !minSupportedVersion) return false;
  if (!isVersionStringValid(minSupportedVersion)) return false;
  const normalizedCurrent = currentVersion.replace(/[^0-9.]/g, '').split('.').slice(0, 3).join('.') || '0.0.0';
  return compareSemver(normalizedCurrent, minSupportedVersion) < 0;
}

export const DEVICE_ID_STORAGE_KEY = 'boutika_device_id_v1';
export const EXECUTED_COMMANDS_STORAGE_KEY = 'boutika_executed_remote_cmds_v1';

// Le fallback doit rester identique pendant toute la session si localStorage est bloqué.
// Sans cela, chaque heartbeat génère un nouvel ID et le serveur rejette le jeton précédent.
let volatileStableDeviceId: string | null = null;

export function buildStableDeviceId(): string {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const existing = window.localStorage.getItem(DEVICE_ID_STORAGE_KEY);
      if (existing && isValidDeviceId(existing)) {
        volatileStableDeviceId = existing;
        return existing;
      }
      const randomPart = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
        : Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
      const id = `dev_${randomPart}`.slice(0, 48);
      window.localStorage.setItem(DEVICE_ID_STORAGE_KEY, id);
      volatileStableDeviceId = id;
      return id;
    }
  } catch {
    // Fallback en mémoire si le stockage est bloqué.
  }
  if (!volatileStableDeviceId) {
    volatileStableDeviceId = `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`.slice(0, 48);
  }
  return volatileStableDeviceId;
}

export function detectDevicePlatform(): RegisteredDevicePlatform {
  if (typeof window === 'undefined') return 'web';
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string } }).Capacitor;
  if (cap?.isNativePlatform?.()) {
    const plat = cap.getPlatform?.();
    if (plat === 'android') return 'android';
    if (plat === 'ios') return 'ios';
  }
  const isStandalone = window.matchMedia?.('(display-mode: standalone)')?.matches
    || (window.navigator as unknown as { standalone?: boolean }).standalone === true;
  if (isStandalone) return 'pwa';
  const ua = (window.navigator?.userAgent || '').toLowerCase();
  if (/android/.test(ua)) return 'web';
  if (/iphone|ipad|ipod/.test(ua)) return 'web';
  return 'desktop';
}

export function summarizeDeviceName(platform: RegisteredDevicePlatform): string {
  if (typeof window === 'undefined') return 'Appareil BOUTIKA';
  const ua = window.navigator?.userAgent || '';
  if (platform === 'android') return 'Téléphone Android (App)';
  if (platform === 'ios') return 'iPhone / iPad (App)';
  if (/Android/i.test(ua)) return platform === 'pwa' ? 'Android (PWA)' : 'Navigateur Android';
  if (/iPhone|iPad|iPod/i.test(ua)) return platform === 'pwa' ? 'iOS (PWA)' : 'Navigateur iOS';
  if (/Windows/i.test(ua)) return 'Ordinateur Windows';
  if (/Mac OS X/i.test(ua)) return 'Ordinateur Mac';
  if (/Linux/i.test(ua)) return 'Ordinateur Linux';
  return platform === 'pwa' ? 'Application PWA' : 'Navigateur Web';
}

export function summarizeUserAgent(): string {
  if (typeof window === 'undefined') return 'unknown';
  return stripDangerousText(window.navigator?.userAgent || 'unknown', 180);
}

export function generateRemoteCommandId(): string {
  const rand = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase()
    : Math.random().toString(36).slice(2, 10).toUpperCase();
  const stamp = Date.now().toString(36).toUpperCase();
  return `CMD-${stamp}-${rand}`.slice(0, 64);
}
