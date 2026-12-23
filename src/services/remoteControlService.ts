import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from '../firebase';
import type {
  BoutiqueRemoteOverride,
  EffectiveBoutiqueRemoteConfig,
  FeatureFlagsConfig,
  GlobalRemoteConfig,
  RegisteredDevicePlatform,
  RegisteredDeviceRecord,
  RemoteAnnouncementSeverity,
  RemoteCommandPayload,
  RemoteCommandReceipt,
  RemoteCommandRecord,
  RemoteCommandScope,
  RemoteCommandStatus,
  RemoteCommandType,
} from '../types/boutika';
import {
  buildCommandReceiptId,
  buildStableDeviceId,
  createDefaultFeatureFlags,
  createDefaultGlobalRemoteConfig,
  detectDevicePlatform,
  EXECUTED_COMMANDS_STORAGE_KEY,
  FEATURE_FLAG_KEYS,
  generateRemoteCommandId,
  isRemoteCommandExpired,
  isValidDeviceId,
  isValidRemoteCommandType,
  isValidSafeId,
  isVersionStringValid,
  mergeEffectiveBoutiqueConfig,
  sanitizeRemoteCommandPayload,
  stripDangerousText,
  summarizeDeviceName,
  summarizeUserAgent,
} from '../utils/remoteControl';

const REMOTE_CONFIG_CACHE_KEY = 'boutika_remote_config_cache_v1';

function maskEmail(email?: string | null): string {
  const clean = (email ?? '').trim().toLowerCase();
  const at = clean.indexOf('@');
  if (at <= 0) return 'admin';
  const local = clean.slice(0, at);
  const domain = clean.slice(at + 1);
  return `${local.slice(0, 2)}***@${domain}`.slice(0, 120);
}

function tsToIso(value: unknown, fallback = ''): string {
  if (!value) return fallback;
  if (typeof value === 'string') return value;
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (
    typeof value === 'object' &&
    value !== null &&
    'toDate' in value &&
    typeof (value as { toDate?: () => Date }).toDate === 'function'
  ) {
    try {
      return (value as { toDate: () => Date }).toDate().toISOString();
    } catch {
      return fallback;
    }
  }
  return fallback;
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function asBool(value: unknown, fallback = false): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function asNumber(value: unknown, fallback = 0): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function mapFeatureFlags(raw: unknown): FeatureFlagsConfig {
  const defaults = createDefaultFeatureFlags();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return defaults;
  const src = raw as Record<string, unknown>;
  for (const key of FEATURE_FLAG_KEYS) {
    if (typeof src[key] === 'boolean') {
      defaults[key] = src[key] as boolean;
    }
  }
  return defaults;
}

export function mapDocToGlobalRemoteConfig(data: Record<string, unknown>): GlobalRemoteConfig {
  const fallback = createDefaultGlobalRemoteConfig();
  const sev = asString(data.announcementSeverity, fallback.announcementSeverity);
  const announcementSeverity: RemoteAnnouncementSeverity =
    sev === 'warning' || sev === 'critical' ? sev : 'info';

  return {
    id: 'global',
    welcomeMessage: stripDangerousText(data.welcomeMessage, 400) || fallback.welcomeMessage,
    announcementActive: asBool(data.announcementActive, false),
    announcementTitle: stripDangerousText(data.announcementTitle, 120),
    announcementMessage: stripDangerousText(data.announcementMessage, 600),
    announcementSeverity,
    maintenanceMode: asBool(data.maintenanceMode, false),
    maintenanceMessage: stripDangerousText(data.maintenanceMessage, 500) || fallback.maintenanceMessage,
    featureFlags: mapFeatureFlags(data.featureFlags),
    aiGlobalEnabled: asBool(data.aiGlobalEnabled, true),
    aiDailyQuotaHint: Math.max(0, Math.min(10000, Math.round(asNumber(data.aiDailyQuotaHint, 60)))),
    aiNoticeMessage: stripDangerousText(data.aiNoticeMessage, 300) || fallback.aiNoticeMessage,
    minSupportedVersion:
      isVersionStringValid(asString(data.minSupportedVersion))
        ? asString(data.minSupportedVersion).trim()
        : '1.0.0',
    onlineServicesAvailable: asBool(data.onlineServicesAvailable, true),
    configVersion: Math.max(1, Math.round(asNumber(data.configVersion, 1))),
    updatedByUid: asString(data.updatedByUid, 'system'),
    updatedByEmailMasked: asString(data.updatedByEmailMasked, 'system'),
    updatedAt: tsToIso(data.updatedAt, fallback.updatedAt),
  };
}

export function mapDocToBoutiqueOverride(
  data: Record<string, unknown>,
  docId: string,
): BoutiqueRemoteOverride {
  const out: BoutiqueRemoteOverride = {
    boutiqueId: asString(data.boutiqueId, docId),
    enabled: asBool(data.enabled, false),
    updatedByUid: asString(data.updatedByUid, 'admin'),
    updatedByEmailMasked: asString(data.updatedByEmailMasked, 'admin'),
    updatedAt: tsToIso(data.updatedAt),
  };
  if (typeof data.welcomeMessageOverride === 'string') {
    out.welcomeMessageOverride = stripDangerousText(data.welcomeMessageOverride, 400);
  }
  if (typeof data.announcementActiveOverride === 'boolean') {
    out.announcementActiveOverride = data.announcementActiveOverride;
  }
  if (typeof data.announcementTitleOverride === 'string') {
    out.announcementTitleOverride = stripDangerousText(data.announcementTitleOverride, 120);
  }
  if (typeof data.announcementMessageOverride === 'string') {
    out.announcementMessageOverride = stripDangerousText(data.announcementMessageOverride, 600);
  }
  if (typeof data.maintenanceModeOverride === 'boolean') {
    out.maintenanceModeOverride = data.maintenanceModeOverride;
  }
  if (typeof data.maintenanceMessageOverride === 'string') {
    out.maintenanceMessageOverride = stripDangerousText(data.maintenanceMessageOverride, 500);
  }
  if (data.featureFlagsOverride && typeof data.featureFlagsOverride === 'object') {
    const partial: Partial<FeatureFlagsConfig> = {};
    const src = data.featureFlagsOverride as Record<string, unknown>;
    for (const key of FEATURE_FLAG_KEYS) {
      if (typeof src[key] === 'boolean') {
        partial[key] = src[key] as boolean;
      }
    }
    out.featureFlagsOverride = partial;
  }
  if (typeof data.aiEnabledOverride === 'boolean') {
    out.aiEnabledOverride = data.aiEnabledOverride;
  }
  if (typeof data.notes === 'string') {
    out.notes = stripDangerousText(data.notes, 400);
  }
  return out;
}

export function mapDocToRegisteredDevice(
  data: Record<string, unknown>,
  docId: string,
): RegisteredDeviceRecord {
  const platRaw = asString(data.platform, 'web');
  const platform: RegisteredDevicePlatform =
    platRaw === 'android' || platRaw === 'ios' || platRaw === 'pwa' || platRaw === 'desktop'
      ? platRaw
      : 'web';
  return {
    deviceId: asString(data.deviceId, docId),
    boutiqueId: asString(data.boutiqueId),
    boutiqueName: asString(data.boutiqueName, 'Boutique'),
    ownerUid: asString(data.ownerUid),
    deviceName: asString(data.deviceName, 'Appareil BOUTIKA'),
    platform,
    appVersion: asString(data.appVersion, '1.0.0'),
    userAgentSummary: asString(data.userAgentSummary, ''),
    lastSeenAt: tsToIso(data.lastSeenAt),
    lastSyncedAt: tsToIso(data.lastSyncedAt) || undefined,
    syncErrorCount: Math.max(0, Math.round(asNumber(data.syncErrorCount, 0))),
    lastSyncError: asString(data.lastSyncError) || undefined,
    revoked: asBool(data.revoked, false),
    revokedAt: tsToIso(data.revokedAt) || undefined,
    revokedReason: asString(data.revokedReason) || undefined,
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

export function mapDocToRemoteCommand(
  data: Record<string, unknown>,
  docId: string,
): RemoteCommandRecord {
  const typeRaw = asString(data.type);
  const type: RemoteCommandType = isValidRemoteCommandType(typeRaw) ? typeRaw : 'refresh_config';
  const scopeRaw = asString(data.targetScope);
  const targetScope: RemoteCommandScope = scopeRaw === 'boutique' ? 'boutique' : 'all';
  const statusRaw = asString(data.status);
  const status: RemoteCommandStatus =
    statusRaw === 'recue' ||
    statusRaw === 'executee' ||
    statusRaw === 'refusee' ||
    statusRaw === 'expiree'
      ? statusRaw
      : 'en_attente';
  return {
    commandId: asString(data.commandId, docId),
    type,
    targetScope,
    targetBoutiqueId: asString(data.targetBoutiqueId) || undefined,
    targetDeviceId: asString(data.targetDeviceId) || undefined,
    payload: sanitizeRemoteCommandPayload(data.payload),
    reason: asString(data.reason, ''),
    status,
    createdByUid: asString(data.createdByUid, ''),
    createdByEmailMasked: asString(data.createdByEmailMasked, 'admin'),
    createdAt: tsToIso(data.createdAt),
    expiresAt: tsToIso(data.expiresAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

export function mapDocToCommandReceipt(
  data: Record<string, unknown>,
  docId: string,
): RemoteCommandReceipt {
  const statusRaw = asString(data.status);
  const status: RemoteCommandReceipt['status'] =
    statusRaw === 'recue' || statusRaw === 'refusee' || statusRaw === 'expiree'
      ? statusRaw
      : 'executee';
  return {
    receiptId: asString(data.receiptId, docId),
    commandId: asString(data.commandId),
    boutiqueId: asString(data.boutiqueId),
    deviceId: asString(data.deviceId),
    ownerUid: asString(data.ownerUid),
    status,
    resultMessage: asString(data.resultMessage),
    diagnosticSummary: asString(data.diagnosticSummary) || undefined,
    executedAt: tsToIso(data.executedAt),
  };
}

export function loadCachedEffectiveRemoteConfig(): EffectiveBoutiqueRemoteConfig | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(REMOTE_CONFIG_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as EffectiveBoutiqueRemoteConfig;
    if (!parsed || typeof parsed !== 'object' || !parsed.featureFlags) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveCachedEffectiveRemoteConfig(cfg: EffectiveBoutiqueRemoteConfig): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(REMOTE_CONFIG_CACHE_KEY, JSON.stringify(cfg));
  } catch {
    // Ignore storage quota errors silently
  }
}

export function loadExecutedCommandIds(): Set<string> {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return new Set();
    const raw = window.localStorage.getItem(EXECUTED_COMMANDS_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((x): x is string => typeof x === 'string').slice(-200));
  } catch {
    return new Set();
  }
}

export function markCommandIdExecuted(commandId: string): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const set = loadExecutedCommandIds();
    set.add(commandId);
    const trimmed = Array.from(set).slice(-200);
    window.localStorage.setItem(EXECUTED_COMMANDS_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage errors
  }
}

export function subscribeGlobalRemoteConfig(
  onUpdate: (cfg: GlobalRemoteConfig) => void,
  onError?: (err: unknown) => void,
): Unsubscribe {
  return onSnapshot(
    doc(db, 'remoteConfig', 'global'),
    (snap) => {
      if (!snap.exists()) {
        onUpdate(createDefaultGlobalRemoteConfig());
        return;
      }
      onUpdate(mapDocToGlobalRemoteConfig(snap.data() as Record<string, unknown>));
    },
    (err) => {
      console.warn('[remoteControl] global config listener:', err);
      onError?.(err);
    },
  );
}

export function subscribeBoutiqueRemoteOverride(
  boutiqueId: string,
  onUpdate: (override: BoutiqueRemoteOverride | null) => void,
  onError?: (err: unknown) => void,
): Unsubscribe {
  if (!isValidSafeId(boutiqueId)) {
    onUpdate(null);
    return () => {};
  }
  return onSnapshot(
    doc(db, 'boutiqueOverrides', boutiqueId),
    (snap) => {
      if (!snap.exists()) {
        onUpdate(null);
        return;
      }
      onUpdate(mapDocToBoutiqueOverride(snap.data() as Record<string, unknown>, snap.id));
    },
    (err) => {
      console.warn('[remoteControl] override listener:', err);
      onError?.(err);
    },
  );
}

export async function refreshEffectiveRemoteConfigOnce(
  boutiqueId?: string | null,
): Promise<EffectiveBoutiqueRemoteConfig> {
  let globalCfg: GlobalRemoteConfig | null = null;
  let override: BoutiqueRemoteOverride | null = null;
  try {
    const gSnap = await getDoc(doc(db, 'remoteConfig', 'global'));
    if (gSnap.exists()) {
      globalCfg = mapDocToGlobalRemoteConfig(gSnap.data() as Record<string, unknown>);
    }
  } catch (err) {
    console.warn('[remoteControl] refresh global failed:', err);
  }
  if (boutiqueId && isValidSafeId(boutiqueId)) {
    try {
      const oSnap = await getDoc(doc(db, 'boutiqueOverrides', boutiqueId));
      if (oSnap.exists()) {
        override = mapDocToBoutiqueOverride(oSnap.data() as Record<string, unknown>, oSnap.id);
      }
    } catch (err) {
      console.warn('[remoteControl] refresh override failed:', err);
    }
  }
  const merged = mergeEffectiveBoutiqueConfig(globalCfg, override);
  saveCachedEffectiveRemoteConfig(merged);
  return merged;
}

/**
 * Registers or refreshes the current merchant device heartbeat in `registeredDevices`.
 * Never clears or alters commercial data. Returns whether the device has been revoked by Admin.
 */
export async function registerOrHeartbeatDevice(params: {
  boutiqueId: string;
  boutiqueName: string;
  ownerUid: string;
  appVersion: string;
  syncErrorCount?: number;
  lastSyncError?: string;
}): Promise<{ deviceId: string; revoked: boolean; revokedReason?: string }> {
  const deviceId = buildStableDeviceId();
  if (!isValidSafeId(params.boutiqueId) || !isValidSafeId(params.ownerUid)) {
    return { deviceId, revoked: false };
  }
  const platform = detectDevicePlatform();
  const deviceName = summarizeDeviceName(platform);
  const userAgentSummary = summarizeUserAgent();
  const safeName = stripDangerousText(params.boutiqueName, 120) || 'Boutique';
  const safeVer = stripDangerousText(params.appVersion, 32) || '1.0.0';
  const errCount = Math.max(0, Math.min(100000, Math.round(params.syncErrorCount ?? 0)));
  const safeErr = params.lastSyncError ? stripDangerousText(params.lastSyncError, 300) : undefined;

  const ref = doc(db, 'registeredDevices', deviceId);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        deviceId,
        boutiqueId: params.boutiqueId,
        boutiqueName: safeName,
        ownerUid: params.ownerUid,
        deviceName,
        platform,
        appVersion: safeVer,
        userAgentSummary,
        lastSeenAt: serverTimestamp(),
        lastSyncedAt: serverTimestamp(),
        syncErrorCount: errCount,
        ...(safeErr ? { lastSyncError: safeErr } : {}),
        revoked: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return { deviceId, revoked: false };
    }
    const existing = snap.data() as Record<string, unknown>;
    const revoked = asBool(existing.revoked, false);
    const revokedReason = asString(existing.revokedReason) || undefined;

    await updateDoc(ref, {
      boutiqueName: safeName,
      deviceName,
      platform,
      appVersion: safeVer,
      userAgentSummary,
      lastSeenAt: serverTimestamp(),
      lastSyncedAt: serverTimestamp(),
      syncErrorCount: errCount,
      ...(safeErr ? { lastSyncError: safeErr } : {}),
      updatedAt: serverTimestamp(),
    });
    return { deviceId, revoked, revokedReason };
  } catch (err) {
    console.warn('[remoteControl] device heartbeat skipped:', err);
    return { deviceId, revoked: false };
  }
}

export function subscribeCurrentDeviceStatus(
  deviceId: string,
  onRevoked: (reason?: string) => void,
): Unsubscribe {
  if (!isValidDeviceId(deviceId)) return () => {};
  return onSnapshot(
    doc(db, 'registeredDevices', deviceId),
    (snap) => {
      if (!snap.exists()) return;
      const data = snap.data() as Record<string, unknown>;
      if (data.revoked === true) {
        onRevoked(asString(data.revokedReason) || undefined);
      }
    },
    (err) => {
      console.warn('[remoteControl] device status listener:', err);
    },
  );
}

/**
 * Listens for both global (`targetScope == 'all'`) and boutique-targeted (`targetBoutiqueId == boutiqueId`)
 * allowlisted remote commands. Deduplicates by commandId.
 */
export function subscribeMerchantRemoteCommands(
  boutiqueId: string,
  onUpdate: (commands: RemoteCommandRecord[]) => void,
): Unsubscribe {
  const byIdGlobal = new Map<string, RemoteCommandRecord>();
  const byIdShop = new Map<string, RemoteCommandRecord>();

  const emit = () => {
    const merged = new Map<string, RemoteCommandRecord>([...byIdGlobal, ...byIdShop]);
    const list = Array.from(merged.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    onUpdate(list);
  };

  const unsubAll = onSnapshot(
    query(collection(db, 'remoteCommands'), where('targetScope', '==', 'all'), limit(30)),
    (snap) => {
      byIdGlobal.clear();
      for (const d of snap.docs) {
        byIdGlobal.set(d.id, mapDocToRemoteCommand(d.data() as Record<string, unknown>, d.id));
      }
      emit();
    },
    (err) => {
      console.warn('[remoteControl] global commands listener:', err);
    },
  );

  let unsubShop: Unsubscribe = () => {};
  if (isValidSafeId(boutiqueId)) {
    unsubShop = onSnapshot(
      query(
        collection(db, 'remoteCommands'),
        where('targetScope', '==', 'boutique'),
        where('targetBoutiqueId', '==', boutiqueId),
        limit(30),
      ),
      (snap) => {
        byIdShop.clear();
        for (const d of snap.docs) {
          byIdShop.set(d.id, mapDocToRemoteCommand(d.data() as Record<string, unknown>, d.id));
        }
        emit();
      },
      (err) => {
        console.warn('[remoteControl] boutique commands listener:', err);
      },
    );
  }

  return () => {
    unsubAll();
    unsubShop();
  };
}

/**
 * Sends an idempotent acknowledgment receipt for an executed/refused/expired remote command.
 * Receipt doc ID is `{boutiqueId}_{deviceId}`, so repeated runs cannot duplicate receipts.
 */
export async function acknowledgeRemoteCommand(params: {
  commandId: string;
  boutiqueId: string;
  deviceId: string;
  ownerUid: string;
  status: Exclude<RemoteCommandStatus, 'en_attente'>;
  resultMessage: string;
  diagnosticSummary?: string;
}): Promise<boolean> {
  if (
    !isValidSafeId(params.commandId) ||
    !isValidSafeId(params.boutiqueId) ||
    !isValidDeviceId(params.deviceId) ||
    !isValidSafeId(params.ownerUid)
  ) {
    return false;
  }
  const receiptId = buildCommandReceiptId(params.boutiqueId, params.deviceId);
  const receiptRef = doc(db, 'remoteCommands', params.commandId, 'receipts', receiptId);
  try {
    const existing = await getDoc(receiptRef);
    if (existing.exists()) {
      markCommandIdExecuted(params.commandId);
      return true;
    }
    await setDoc(receiptRef, {
      receiptId,
      commandId: params.commandId,
      boutiqueId: params.boutiqueId,
      deviceId: params.deviceId,
      ownerUid: params.ownerUid,
      status: params.status,
      resultMessage: stripDangerousText(params.resultMessage, 400) || 'Traité.',
      ...(params.diagnosticSummary
        ? { diagnosticSummary: stripDangerousText(params.diagnosticSummary, 800) }
        : {}),
      executedAt: serverTimestamp(),
    });
    markCommandIdExecuted(params.commandId);
    return true;
  } catch (err) {
    console.warn('[remoteControl] ack receipt failed:', err);
    return false;
  }
}

export function shouldExecuteCommandOnDevice(
  cmd: RemoteCommandRecord,
  boutiqueId: string,
  deviceId: string,
  executedSet: Set<string>,
  nowMs: number = Date.now(),
): { execute: boolean; reason?: 'already_executed' | 'expired' | 'wrong_target' | 'disallowed_type' } {
  if (!isValidRemoteCommandType(cmd.type)) {
    return { execute: false, reason: 'disallowed_type' };
  }
  if (cmd.status === 'refusee' || cmd.status === 'expiree') {
    return { execute: false, reason: 'expired' };
  }
  if (executedSet.has(cmd.commandId)) {
    return { execute: false, reason: 'already_executed' };
  }
  if (cmd.targetScope === 'boutique' && cmd.targetBoutiqueId && cmd.targetBoutiqueId !== boutiqueId) {
    return { execute: false, reason: 'wrong_target' };
  }
  if (cmd.targetDeviceId && cmd.targetDeviceId !== deviceId) {
    return { execute: false, reason: 'wrong_target' };
  }
  if (isRemoteCommandExpired(cmd.expiresAt, nowMs)) {
    return { execute: false, reason: 'expired' };
  }
  return { execute: true };
}

// =========================================================================
// ADMIN REMOTE CONTROL OPERATIONS
// =========================================================================

export interface AdminRemoteControlState {
  loading: boolean;
  error: string | null;
  globalConfig: GlobalRemoteConfig | null;
  overrides: BoutiqueRemoteOverride[];
  devices: RegisteredDeviceRecord[];
  commands: RemoteCommandRecord[];
}

export function createEmptyAdminRemoteControlState(): AdminRemoteControlState {
  return {
    loading: false,
    error: null,
    globalConfig: null,
    overrides: [],
    devices: [],
    commands: [],
  };
}

export function subscribeAdminRemoteControlData(
  onUpdate: (state: AdminRemoteControlState) => void,
): Unsubscribe {
  const state: AdminRemoteControlState = {
    ...createEmptyAdminRemoteControlState(),
    loading: true,
  };
  const errors: Record<string, string> = {};

  const emit = () => {
    const msgs = Object.values(errors);
    state.error = msgs.length > 0 ? msgs.join(' · ') : null;
    onUpdate({ ...state });
  };

  const setErr = (key: string, label: string, err: unknown) => {
    errors[key] = `${label} : ${err instanceof Error ? err.message : String(err)}`;
    state.loading = false;
    emit();
  };

  const unsubGlobal = onSnapshot(
    doc(db, 'remoteConfig', 'global'),
    (snap) => {
      delete errors.global;
      state.globalConfig = snap.exists()
        ? mapDocToGlobalRemoteConfig(snap.data() as Record<string, unknown>)
        : createDefaultGlobalRemoteConfig();
      state.loading = false;
      emit();
    },
    (err) => setErr('global', 'Config globale', err),
  );

  const unsubOverrides = onSnapshot(
    query(collection(db, 'boutiqueOverrides'), limit(200)),
    (snap) => {
      delete errors.overrides;
      state.overrides = snap.docs
        .map((d) => mapDocToBoutiqueOverride(d.data() as Record<string, unknown>, d.id))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      emit();
    },
    (err) => setErr('overrides', 'Paramètres par boutique', err),
  );

  const unsubDevices = onSnapshot(
    query(collection(db, 'registeredDevices'), limit(300)),
    (snap) => {
      delete errors.devices;
      state.devices = snap.docs
        .map((d) => mapDocToRegisteredDevice(d.data() as Record<string, unknown>, d.id))
        .sort((a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt));
      emit();
    },
    (err) => setErr('devices', 'Appareils', err),
  );

  const unsubCommands = onSnapshot(
    query(collection(db, 'remoteCommands'), limit(150)),
    (snap) => {
      delete errors.commands;
      state.commands = snap.docs
        .map((d) => mapDocToRemoteCommand(d.data() as Record<string, unknown>, d.id))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      emit();
    },
    (err) => setErr('commands', 'Commandes distantes', err),
  );

  return () => {
    unsubGlobal();
    unsubOverrides();
    unsubDevices();
    unsubCommands();
  };
}

export async function saveGlobalRemoteConfig(params: {
  adminUid: string;
  adminEmail?: string | null;
  draft: Omit<GlobalRemoteConfig, 'id' | 'updatedByUid' | 'updatedByEmailMasked' | 'updatedAt' | 'configVersion'>;
  previousVersion: number;
}): Promise<number> {
  const minVer = params.draft.minSupportedVersion.trim();
  if (!isVersionStringValid(minVer)) {
    throw new Error('Version minimale invalide (format attendu : ex. 1.0.0).');
  }
  const nextVersion = Math.max(1, Math.round(params.previousVersion) + 1);
  const cleanFlags: FeatureFlagsConfig = createDefaultFeatureFlags();
  for (const key of FEATURE_FLAG_KEYS) {
    cleanFlags[key] = Boolean(params.draft.featureFlags?.[key]);
  }
  await setDoc(doc(db, 'remoteConfig', 'global'), {
    id: 'global',
    welcomeMessage: stripDangerousText(params.draft.welcomeMessage, 400),
    announcementActive: Boolean(params.draft.announcementActive),
    announcementTitle: stripDangerousText(params.draft.announcementTitle, 120),
    announcementMessage: stripDangerousText(params.draft.announcementMessage, 600),
    announcementSeverity:
      params.draft.announcementSeverity === 'warning' || params.draft.announcementSeverity === 'critical'
        ? params.draft.announcementSeverity
        : 'info',
    maintenanceMode: Boolean(params.draft.maintenanceMode),
    maintenanceMessage: stripDangerousText(params.draft.maintenanceMessage, 500),
    featureFlags: cleanFlags,
    aiGlobalEnabled: Boolean(params.draft.aiGlobalEnabled),
    aiDailyQuotaHint: Math.max(0, Math.min(10000, Math.round(Number(params.draft.aiDailyQuotaHint) || 0))),
    aiNoticeMessage: stripDangerousText(params.draft.aiNoticeMessage, 300),
    minSupportedVersion: minVer,
    onlineServicesAvailable: Boolean(params.draft.onlineServicesAvailable),
    configVersion: nextVersion,
    updatedByUid: params.adminUid,
    updatedByEmailMasked: maskEmail(params.adminEmail),
    updatedAt: serverTimestamp(),
  });
  return nextVersion;
}

export async function saveBoutiqueRemoteOverride(params: {
  adminUid: string;
  adminEmail?: string | null;
  boutiqueId: string;
  enabled: boolean;
  welcomeMessageOverride?: string;
  announcementActiveOverride?: boolean;
  announcementTitleOverride?: string;
  announcementMessageOverride?: string;
  maintenanceModeOverride?: boolean;
  maintenanceMessageOverride?: string;
  featureFlagsOverride?: Partial<FeatureFlagsConfig>;
  aiEnabledOverride?: boolean;
  notes?: string;
}): Promise<void> {
  if (!isValidSafeId(params.boutiqueId)) {
    throw new Error('Identifiant de boutique invalide.');
  }
  const payload: Record<string, unknown> = {
    boutiqueId: params.boutiqueId,
    enabled: Boolean(params.enabled),
    updatedByUid: params.adminUid,
    updatedByEmailMasked: maskEmail(params.adminEmail),
    updatedAt: serverTimestamp(),
  };
  if (typeof params.welcomeMessageOverride === 'string' && params.welcomeMessageOverride.trim()) {
    payload.welcomeMessageOverride = stripDangerousText(params.welcomeMessageOverride, 400);
  }
  if (typeof params.announcementActiveOverride === 'boolean') {
    payload.announcementActiveOverride = params.announcementActiveOverride;
  }
  if (typeof params.announcementTitleOverride === 'string' && params.announcementTitleOverride.trim()) {
    payload.announcementTitleOverride = stripDangerousText(params.announcementTitleOverride, 120);
  }
  if (typeof params.announcementMessageOverride === 'string' && params.announcementMessageOverride.trim()) {
    payload.announcementMessageOverride = stripDangerousText(params.announcementMessageOverride, 600);
  }
  if (typeof params.maintenanceModeOverride === 'boolean') {
    payload.maintenanceModeOverride = params.maintenanceModeOverride;
  }
  if (typeof params.maintenanceMessageOverride === 'string' && params.maintenanceMessageOverride.trim()) {
    payload.maintenanceMessageOverride = stripDangerousText(params.maintenanceMessageOverride, 500);
  }
  if (params.featureFlagsOverride && typeof params.featureFlagsOverride === 'object') {
    const cleanOverride: Partial<FeatureFlagsConfig> = {};
    for (const key of FEATURE_FLAG_KEYS) {
      if (typeof params.featureFlagsOverride[key] === 'boolean') {
        cleanOverride[key] = params.featureFlagsOverride[key];
      }
    }
    if (Object.keys(cleanOverride).length > 0) {
      payload.featureFlagsOverride = cleanOverride;
    }
  }
  if (typeof params.aiEnabledOverride === 'boolean') {
    payload.aiEnabledOverride = params.aiEnabledOverride;
  }
  if (typeof params.notes === 'string' && params.notes.trim()) {
    payload.notes = stripDangerousText(params.notes, 400);
  }
  await setDoc(doc(db, 'boutiqueOverrides', params.boutiqueId), payload);
}

export async function sendAdminRemoteCommand(params: {
  adminUid: string;
  adminEmail?: string | null;
  type: RemoteCommandType;
  targetScope: RemoteCommandScope;
  targetBoutiqueId?: string;
  targetDeviceId?: string;
  payload: RemoteCommandPayload;
  reason: string;
  ttlHours: number;
}): Promise<string> {
  if (!isValidRemoteCommandType(params.type)) {
    throw new Error('Type de commande non autorisé par la liste blanche.');
  }
  const cleanReason = stripDangerousText(params.reason, 300);
  if (cleanReason.length < 5) {
    throw new Error('Motif obligatoire (minimum 5 caractères).');
  }
  if (params.targetScope === 'boutique' && (!params.targetBoutiqueId || !isValidSafeId(params.targetBoutiqueId))) {
    throw new Error('Sélectionnez une boutique cible valide.');
  }
  if (params.targetDeviceId && !isValidDeviceId(params.targetDeviceId)) {
    throw new Error('Identifiant d’appareil cible invalide.');
  }
  const ttlMs = Math.max(5 * 60_000, Math.min(30 * 24 * 3_600_000, Math.round(params.ttlHours * 3_600_000)));
  const expiresAtTs = Timestamp.fromMillis(Date.now() + ttlMs);
  const commandId = generateRemoteCommandId();
  const cleanPayload = sanitizeRemoteCommandPayload(params.payload);

  const docData: Record<string, unknown> = {
    commandId,
    type: params.type,
    targetScope: params.targetScope,
    payload: cleanPayload,
    reason: cleanReason,
    status: 'en_attente',
    createdByUid: params.adminUid,
    createdByEmailMasked: maskEmail(params.adminEmail),
    createdAt: serverTimestamp(),
    expiresAt: expiresAtTs,
    updatedAt: serverTimestamp(),
  };
  if (params.targetScope === 'boutique' && params.targetBoutiqueId) {
    docData.targetBoutiqueId = params.targetBoutiqueId;
  }
  if (params.targetDeviceId) {
    docData.targetDeviceId = params.targetDeviceId;
  }

  await setDoc(doc(db, 'remoteCommands', commandId), docData);
  return commandId;
}

export async function updateAdminRemoteCommandStatus(
  commandId: string,
  status: RemoteCommandStatus,
): Promise<void> {
  if (!isValidSafeId(commandId)) throw new Error('Identifiant de commande invalide.');
  await updateDoc(doc(db, 'remoteCommands', commandId), {
    status,
    updatedAt: serverTimestamp(),
  });
}

export function subscribeCommandReceipts(
  commandId: string,
  onUpdate: (receipts: RemoteCommandReceipt[]) => void,
): Unsubscribe {
  if (!isValidSafeId(commandId)) {
    onUpdate([]);
    return () => {};
  }
  return onSnapshot(
    query(collection(db, 'remoteCommands', commandId, 'receipts'), limit(100)),
    (snap) => {
      const list = snap.docs
        .map((d) => mapDocToCommandReceipt(d.data() as Record<string, unknown>, d.id))
        .sort((a, b) => b.executedAt.localeCompare(a.executedAt));
      onUpdate(list);
    },
    (err) => {
      console.warn('[remoteControl] receipts listener:', err);
    },
  );
}

/**
 * Revokes or restores a registered device remotely without touching any local merchant data.
 */
export async function revokeOrRestoreDevice(params: {
  deviceId: string;
  revoked: boolean;
  reason: string;
}): Promise<void> {
  if (!isValidDeviceId(params.deviceId)) {
    throw new Error('Identifiant d’appareil invalide.');
  }
  const cleanReason = stripDangerousText(params.reason, 300);
  if (cleanReason.length < 5) {
    throw new Error('Indiquez un motif (minimum 5 caractères).');
  }
  await updateDoc(doc(db, 'registeredDevices', params.deviceId), {
    revoked: Boolean(params.revoked),
    revokedAt: serverTimestamp(),
    revokedReason: cleanReason,
    updatedAt: serverTimestamp(),
  });
}
