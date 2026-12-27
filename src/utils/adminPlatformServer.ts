import crypto from 'node:crypto';
import type {
  AdminAlertRecord,
  AdminAlertStatus,
  AdminAuditLogAction,
  AdminAuditLogRecord,
  BoutiqueAdminMetaRecord,
  PlatformEventRecord,
  PlatformEventSeverity,
  PlatformEventType,
  PlatformUserRole,
} from '../types/boutika.ts';
import type { HttpRequestLike, HttpResponseLike, VerifiedFirebaseUser } from './assistantSecurity.ts';
import {
  maskEmailForAudit,
  type AdminSecurityEvent,
  type AdminSessionPayload,
} from './adminSecurityServer.ts';

const MAX_IN_MEMORY_LOGS = 250;
const SAFE_ID_REGEX = /^[a-zA-Z0-9_\-]{1,128}$/;

export const ALLOWED_PLATFORM_EVENT_TYPES: ReadonlySet<PlatformEventType> = new Set([
  'shop_created',
  'login_success',
  'login_failed',
  'unauthorized_admin_attempt',
  'settings_changed',
  'pin_changed',
  'sync_error',
  'quota_alert',
  'shop_status_changed',
  'subscription_updated',
  'rule_anomaly',
  'admin_console_accessed',
]);

export const MERCHANT_ALLOWED_EVENT_TYPES: ReadonlySet<PlatformEventType> = new Set([
  'shop_created',
  'login_success',
  'login_failed',
  'unauthorized_admin_attempt',
  'settings_changed',
  'pin_changed',
  'sync_error',
  'quota_alert',
]);

export const ALLOWED_ALERT_STATUSES: ReadonlySet<AdminAlertStatus> = new Set([
  'nouvelle',
  'en_examen',
  'resolue',
  'classee',
]);

export const ALLOWED_AUDIT_ACTIONS: ReadonlySet<AdminAuditLogAction> = new Set([
  'admin_console_opened',
  'admin_shop_inspected',
  'admin_shop_status_changed',
  'admin_alert_updated',
  'admin_shop_note_saved',
  'admin_platform_config_updated',
  'admin_payment_reviewed',
  'admin_passcode_updated',
  'admin_access_denied',
  'admin_payment_settings_updated',
  'admin_trial_approved',
  'admin_trial_rejected',
  'admin_trial_info_requested',
  'admin_payment_requested_check',
  'admin_payment_confirmed',
  'admin_payment_rejected',
  'admin_merchant_duplicate_flagged',
  'admin_merchant_phone_changed',
  'admin_merchant_status_changed',
  'admin_remote_config_updated',
  'admin_boutique_override_updated',
  'admin_remote_command_sent',
  'admin_device_revoked',
  'admin_device_restored',
]);

export interface FirestoreAdapterResult<T> {
  ok: boolean;
  status: number;
  data?: T;
  error?: string;
}

export interface AdminFirestoreAdapter {
  readonly mode: 'caller-id-token-rest' | 'admin-sdk';
  getDocument: (
    collectionPath: string,
    docId: string,
    idToken?: string,
  ) => Promise<FirestoreAdapterResult<Record<string, unknown>>>;
  listDocuments: (
    collectionPath: string,
    idToken?: string,
    pageSize?: number,
  ) => Promise<FirestoreAdapterResult<Array<{ id: string; data: Record<string, unknown> }>>>;
  upsertDocument: (
    collectionPath: string,
    docId: string,
    data: Record<string, unknown>,
    idToken?: string,
  ) => Promise<FirestoreAdapterResult<void>>;
  patchDocument: (
    collectionPath: string,
    docId: string,
    data: Record<string, unknown>,
    updateMaskPaths: string[],
    idToken?: string,
    serverTimestampFields?: string[],
  ) => Promise<FirestoreAdapterResult<void>>;
}

type FirestoreRestValue =
  | { stringValue: string }
  | { integerValue: string }
  | { doubleValue: number }
  | { booleanValue: boolean }
  | { timestampValue: string }
  | { nullValue: null }
  | { arrayValue: { values?: FirestoreRestValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreRestValue> } };

function toFirestoreRestValue(value: unknown): FirestoreRestValue {
  if (value === null || value === undefined) return { nullValue: null };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (typeof value === 'number') {
    return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  }
  if (value instanceof Date) return { timestampValue: value.toISOString() };
  if (Array.isArray(value)) {
    return { arrayValue: { values: value.map((item) => toFirestoreRestValue(item)) } };
  }
  if (typeof value === 'object') {
    const fields: Record<string, FirestoreRestValue> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        fields[k] = toFirestoreRestValue(v);
      }
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(value) };
}

function fromFirestoreRestValue(val: FirestoreRestValue | undefined): unknown {
  if (!val) return undefined;
  if ('stringValue' in val) return val.stringValue;
  if ('timestampValue' in val) return val.timestampValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return val.doubleValue;
  if ('booleanValue' in val) return val.booleanValue;
  if ('nullValue' in val) return null;
  if ('arrayValue' in val) {
    return (val.arrayValue.values ?? []).map((item) => fromFirestoreRestValue(item));
  }
  if ('mapValue' in val) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val.mapValue.fields ?? {})) {
      out[k] = fromFirestoreRestValue(v);
    }
    return out;
  }
  return undefined;
}

export function fromFirestoreRestFields(
  fields?: Record<string, FirestoreRestValue>,
): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  if (!fields) return result;
  for (const [key, val] of Object.entries(fields)) {
    result[key] = fromFirestoreRestValue(val);
  }
  return result;
}

export function createFirestoreRestAdapter(params: {
  projectId: string;
  firestoreDatabaseId?: string;
  fetchImpl?: typeof fetch;
}): AdminFirestoreAdapter {
  const fetcher = params.fetchImpl ?? fetch;
  const dbId =
    params.firestoreDatabaseId && params.firestoreDatabaseId.trim().length > 0
      ? params.firestoreDatabaseId.trim()
      : '(default)';
  const baseDocUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    params.projectId,
  )}/databases/${encodeURIComponent(dbId)}/documents`;

  const authHeaders = (idToken?: string): Record<string, string> => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (idToken) headers.Authorization = `Bearer ${idToken}`;
    return headers;
  };

  return {
    mode: 'caller-id-token-rest',

    async getDocument(collectionPath, docId, idToken) {
      try {
        const url = `${baseDocUrl}/${collectionPath}/${encodeURIComponent(docId)}`;
        const response = await fetcher(url, {
          method: 'GET',
          headers: authHeaders(idToken),
          signal: AbortSignal.timeout(5000),
        });
        if (!response.ok) {
          return { ok: false, status: response.status, error: `HTTP ${response.status}` };
        }
        const json = (await response.json()) as { fields?: Record<string, FirestoreRestValue> };
        return { ok: true, status: response.status, data: fromFirestoreRestFields(json.fields) };
      } catch (err) {
        return {
          ok: false,
          status: 503,
          error: err instanceof Error ? err.message : 'Erreur Firestore REST',
        };
      }
    },

    async listDocuments(collectionPath, idToken, pageSize = 80) {
      try {
        const url = `${baseDocUrl}/${collectionPath}?pageSize=${Math.min(200, Math.max(1, pageSize))}`;
        const response = await fetcher(url, {
          method: 'GET',
          headers: authHeaders(idToken),
          signal: AbortSignal.timeout(6000),
        });
        if (!response.ok) {
          return { ok: false, status: response.status, error: `HTTP ${response.status}` };
        }
        const json = (await response.json()) as {
          documents?: Array<{ name?: string; fields?: Record<string, FirestoreRestValue> }>;
        };
        const docs = (json.documents ?? []).map((doc) => {
          const id = doc.name ? doc.name.split('/').pop() || '' : '';
          return { id, data: fromFirestoreRestFields(doc.fields) };
        });
        return { ok: true, status: response.status, data: docs };
      } catch (err) {
        return {
          ok: false,
          status: 503,
          error: err instanceof Error ? err.message : 'Erreur Firestore REST',
        };
      }
    },

    async upsertDocument(collectionPath, docId, data, idToken) {
      try {
        const url = `${baseDocUrl}/${collectionPath}/${encodeURIComponent(docId)}`;
        const fields: Record<string, FirestoreRestValue> = {};
        for (const [k, v] of Object.entries(data)) {
          if (v !== undefined) fields[k] = toFirestoreRestValue(v);
        }
        const response = await fetcher(url, {
          method: 'PATCH',
          headers: authHeaders(idToken),
          body: JSON.stringify({ fields }),
          signal: AbortSignal.timeout(5000),
        });
        if (!response.ok) {
          return { ok: false, status: response.status, error: `HTTP ${response.status}` };
        }
        return { ok: true, status: response.status };
      } catch (err) {
        return {
          ok: false,
          status: 503,
          error: err instanceof Error ? err.message : 'Erreur Firestore REST',
        };
      }
    },

    async patchDocument(
      collectionPath,
      docId,
      data,
      updateMaskPaths,
      idToken,
      serverTimestampFields,
    ) {
      try {
        const transformFields = (serverTimestampFields ?? []).filter(
          (f) => typeof f === 'string' && f.trim().length > 0,
        );
        const transformSet = new Set(transformFields);
        const fields: Record<string, FirestoreRestValue> = {};
        for (const [k, v] of Object.entries(data)) {
          if (v !== undefined && !transformSet.has(k)) {
            fields[k] = toFirestoreRestValue(v);
          }
        }
        const filteredMaskPaths = updateMaskPaths.filter((p) => !transformSet.has(p));

        if (transformFields.length > 0) {
          const docName = `projects/${params.projectId}/databases/${dbId}/documents/${collectionPath}/${docId}`;
          const commitUrl = `${baseDocUrl}:commit`;
          const write: Record<string, unknown> = {
            update: { name: docName, fields },
            updateMask: { fieldPaths: filteredMaskPaths },
            updateTransforms: transformFields.map((fieldPath) => ({
              fieldPath,
              setToServerValue: 'REQUEST_TIME',
            })),
            currentDocument: { exists: true },
          };
          const response = await fetcher(commitUrl, {
            method: 'POST',
            headers: authHeaders(idToken),
            body: JSON.stringify({ writes: [write] }),
            signal: AbortSignal.timeout(5000),
          });
          if (!response.ok) {
            return { ok: false, status: response.status, error: `HTTP ${response.status}` };
          }
          return { ok: true, status: response.status };
        }

        const maskQuery = filteredMaskPaths
          .map((p) => `updateMask.fieldPaths=${encodeURIComponent(p)}`)
          .join('&');
        const url = `${baseDocUrl}/${collectionPath}/${encodeURIComponent(docId)}?${maskQuery}`;
        const response = await fetcher(url, {
          method: 'PATCH',
          headers: authHeaders(idToken),
          body: JSON.stringify({ fields }),
          signal: AbortSignal.timeout(5000),
        });
        if (!response.ok) {
          return { ok: false, status: response.status, error: `HTTP ${response.status}` };
        }
        return { ok: true, status: response.status };
      } catch (err) {
        return {
          ok: false,
          status: 503,
          error: err instanceof Error ? err.message : 'Erreur Firestore REST',
        };
      }
    },
  };
}

export function sanitizeTextForAdminLog(input: unknown, maxLen = 280): string {
  if (typeof input !== 'string') return '';
  return input
    .replace(/\b[\w.+-]+@[\w-]+\.[\w.-]+\b/g, '[email-masqué]')
    .replace(/(\+?\d[\d\s\-()]{6,}\d)/g, '[téléphone-masqué]')
    .replace(/(bearer|token|passcode|password|secret)\s*[:=]\s*\S+/gi, '$1=[masqué]')
    .trim()
    .slice(0, maxLen);
}

export function stripCustomerPiiFromPayload<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const forbiddenKeys = new Set([
    'clientname',
    'clientphone',
    'customername',
    'customerphone',
    'clients',
    'orders',
    'password',
    'passwordhash',
    'passwordsalt',
    'pin',
    'passcode',
    'idtoken',
    'token',
    'secret',
  ]);
  const clean: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(obj)) {
    if (forbiddenKeys.has(key.toLowerCase())) continue;
    clean[key] = typeof val === 'string' ? sanitizeTextForAdminLog(val, 500) : val;
  }
  return clean;
}

export interface AdminPlatformServiceDeps {
  authenticateSignedInUser: (
    req: HttpRequestLike,
    res: HttpResponseLike,
  ) => Promise<{ user: VerifiedFirebaseUser; idToken: string } | null>;
  authenticateOwnerSession: (
    req: HttpRequestLike,
    res: HttpResponseLike,
  ) => Promise<{
    user: VerifiedFirebaseUser;
    idToken: string;
    sessionPayload: AdminSessionPayload;
    verifiedVia: string[];
  } | null>;
  resolveUserOwnerStatus: (
    user: VerifiedFirebaseUser,
    idToken: string,
  ) => Promise<{ authorized: boolean; role: PlatformUserRole; verifiedVia: string[] }>;
  getSecurityEvents: () => AdminSecurityEvent[];
  firestoreAdapter?: AdminFirestoreAdapter | null;
  now?: () => number;
}

function getQueryParam(req: HttpRequestLike, key: string): string {
  const query = (req as { query?: Record<string, unknown> }).query;
  if (!query || typeof query !== 'object') return '';
  const val = query[key];
  return typeof val === 'string' ? val.trim() : '';
}

function getParamId(req: HttpRequestLike, key: string): string {
  const params = (req as { params?: Record<string, unknown> }).params;
  if (!params || typeof params !== 'object') return '';
  const val = params[key];
  return typeof val === 'string' ? val.trim() : '';
}

export function createAdminPlatformService(deps: AdminPlatformServiceDeps) {
  const now = deps.now ?? (() => Date.now());
  const inMemoryEvents: PlatformEventRecord[] = [];
  const inMemoryAuditLogs: AdminAuditLogRecord[] = [];
  const inMemoryAlerts = new Map<string, AdminAlertRecord>();
  const inMemoryShopMeta = new Map<string, BoutiqueAdminMetaRecord>();

  const pushMemoryEvent = (evt: PlatformEventRecord) => {
    inMemoryEvents.unshift(evt);
    if (inMemoryEvents.length > MAX_IN_MEMORY_LOGS) {
      inMemoryEvents.length = MAX_IN_MEMORY_LOGS;
    }
  };

  const pushMemoryAudit = (log: AdminAuditLogRecord) => {
    inMemoryAuditLogs.unshift(log);
    if (inMemoryAuditLogs.length > MAX_IN_MEMORY_LOGS) {
      inMemoryAuditLogs.length = MAX_IN_MEMORY_LOGS;
    }
  };

  const appendAuditLog = async (
    entry: Omit<AdminAuditLogRecord, 'id' | 'createdAt'>,
    idToken?: string,
  ): Promise<AdminAuditLogRecord> => {
    const record: AdminAuditLogRecord = {
      id: `AUD-${now()}-${crypto.randomBytes(3).toString('hex')}`,
      createdAt: new Date(now()).toISOString(),
      ...entry,
      detail: sanitizeTextForAdminLog(entry.detail, 400),
      reason: entry.reason ? sanitizeTextForAdminLog(entry.reason, 300) : undefined,
    };
    pushMemoryAudit(record);
    if (deps.firestoreAdapter && idToken) {
      const writeRes = await deps.firestoreAdapter.upsertDocument(
        'adminAuditLogs',
        record.id,
        {
          id: record.id,
          action: record.action,
          actorUid: record.actorUid,
          actorEmailMasked: record.actorEmailMasked,
          ...(record.targetBoutiqueId ? { targetBoutiqueId: record.targetBoutiqueId } : {}),
          ...(record.targetAlertId ? { targetAlertId: record.targetAlertId } : {}),
          ...(record.reason ? { reason: record.reason } : {}),
          detail: record.detail,
          createdAt: new Date(record.createdAt),
        },
        idToken,
      );
      if (!writeRes.ok) {
        console.warn('[adminPlatform] Échec persistance adminAuditLogs:', writeRes.status, writeRes.error);
      }
    }
    return record;
  };

  const appendPlatformEvent = async (
    entry: Omit<PlatformEventRecord, 'id' | 'createdAt'>,
    idToken?: string,
  ): Promise<PlatformEventRecord> => {
    const record: PlatformEventRecord = {
      id: `EVT-${now()}-${crypto.randomBytes(3).toString('hex')}`,
      createdAt: new Date(now()).toISOString(),
      ...entry,
      boutiqueName: sanitizeTextForAdminLog(entry.boutiqueName || 'Plateforme', 120),
      message: sanitizeTextForAdminLog(entry.message, 280),
      detail: entry.detail ? sanitizeTextForAdminLog(entry.detail, 350) : undefined,
    };
    pushMemoryEvent(record);
    if (deps.firestoreAdapter && idToken) {
      const writeRes = await deps.firestoreAdapter.upsertDocument(
        'platformEvents',
        record.id,
        {
          id: record.id,
          boutiqueId: record.boutiqueId,
          boutiqueName: record.boutiqueName,
          ...(record.ownerUid ? { ownerUid: record.ownerUid } : {}),
          type: record.type,
          severity: record.severity,
          actorRole: record.actorRole,
          actorMasked: record.actorMasked,
          message: record.message,
          ...(record.detail ? { detail: record.detail } : {}),
          createdAt: new Date(record.createdAt),
        },
        idToken,
      );
      if (!writeRes.ok) {
        console.warn('[adminPlatform] Échec persistance platformEvents:', writeRes.status, writeRes.error);
      }
    }
    return record;
  };

  const recordSecurityMirror = (secEvt: AdminSecurityEvent) => {
    if (secEvt.type === 'OWNER_ACCESS_DENIED') {
      pushMemoryEvent({
        id: `PE-${secEvt.id}`,
        boutiqueId: 'platform',
        boutiqueName: 'Console Admin',
        type: 'unauthorized_admin_attempt',
        severity: 'critical',
        actorRole: 'merchant',
        actorMasked: secEvt.actorEmail,
        message: 'Tentative d’accès non autorisé à la Console Admin',
        detail: secEvt.detail,
        createdAt: secEvt.timestamp,
      });
      pushMemoryAudit({
        id: `AUD-${secEvt.id}`,
        action: 'admin_access_denied',
        actorUid: 'unknown',
        actorEmailMasked: secEvt.actorEmail,
        detail: secEvt.detail,
        createdAt: secEvt.timestamp,
      });
    } else if (secEvt.type === 'ADMIN_LOGIN_SUCCESS') {
      pushMemoryAudit({
        id: `AUD-${secEvt.id}`,
        action: 'admin_console_opened',
        actorUid: 'owner',
        actorEmailMasked: secEvt.actorEmail,
        detail: secEvt.detail,
        createdAt: secEvt.timestamp,
      });
    } else if (secEvt.type === 'PASSCODE_CHANGED' || secEvt.type === 'PASSCODE_CONFIGURED') {
      pushMemoryAudit({
        id: `AUD-${secEvt.id}`,
        action: 'admin_passcode_updated',
        actorUid: 'owner',
        actorEmailMasked: secEvt.actorEmail,
        detail: secEvt.detail,
        createdAt: secEvt.timestamp,
      });
    }
  };

  return {
    recordSecurityMirror,
    appendAuditLog,
    appendPlatformEvent,

    handlePostPlatformEvent: async (req: HttpRequestLike, res: HttpResponseLike): Promise<void> => {
      const auth = await deps.authenticateSignedInUser(req, res);
      if (!auth) return;

      const { user, idToken } = auth;
      const roleInfo = await deps.resolveUserOwnerStatus(user, idToken);
      const body =
        typeof req.body === 'object' && req.body !== null ? (req.body as Record<string, unknown>) : {};

      const rawType = typeof body.type === 'string' ? (body.type.trim() as PlatformEventType) : '';
      if (!rawType || !ALLOWED_PLATFORM_EVENT_TYPES.has(rawType)) {
        res.status(400).json({ ok: false, code: 'INVALID_EVENT_TYPE', error: 'Type d’événement invalide.' });
        return;
      }

      if (!roleInfo.authorized && !MERCHANT_ALLOWED_EVENT_TYPES.has(rawType)) {
        res.status(403).json({
          ok: false,
          code: 'EVENT_FORBIDDEN',
          error: 'Ce type d’événement système est réservé au propriétaire de la plateforme.',
        });
        return;
      }

      const boutiqueId =
        typeof body.boutiqueId === 'string' && SAFE_ID_REGEX.test(body.boutiqueId.trim())
          ? body.boutiqueId.trim()
          : 'platform';
      const boutiqueName =
        typeof body.boutiqueName === 'string' && body.boutiqueName.trim()
          ? body.boutiqueName.trim()
          : 'BOUTIKA-GESTION';
      const severity: PlatformEventSeverity =
        body.severity === 'critical' || body.severity === 'warning' || body.severity === 'info'
          ? body.severity
          : 'info';
      const message = typeof body.message === 'string' ? body.message.trim() : '';
      if (!message) {
        res.status(400).json({ ok: false, code: 'MISSING_MESSAGE', error: 'Message d’événement requis.' });
        return;
      }

      // Vérifie l'isolation boutique pour les comptes non-propriétaires
      if (!roleInfo.authorized && boutiqueId !== 'platform' && deps.firestoreAdapter) {
        const shopDoc = await deps.firestoreAdapter.getDocument('boutiques', boutiqueId, idToken);
        if (!shopDoc.ok || shopDoc.data?.ownerUid !== user.uid) {
          res.status(403).json({
            ok: false,
            code: 'BOUTIQUE_ISOLATION_DENIED',
            error: 'Impossible d’enregistrer un événement pour une autre boutique.',
          });
          return;
        }
      }

      const saved = await appendPlatformEvent(
        {
          boutiqueId,
          boutiqueName,
          ownerUid: user.uid,
          type: rawType,
          severity,
          actorRole: roleInfo.role,
          actorMasked: maskEmailForAudit(user.email),
          message,
          detail: typeof body.detail === 'string' ? body.detail : undefined,
        },
        idToken,
      );

      res.json({ ok: true, event: saved });
    },

    handleGetPlatformEvents: async (req: HttpRequestLike, res: HttpResponseLike): Promise<void> => {
      const session = await deps.authenticateOwnerSession(req, res);
      if (!session) return;

      const filterBoutiqueId = getQueryParam(req, 'boutiqueId');
      const filterType = getQueryParam(req, 'type');
      const filterSeverity = getQueryParam(req, 'severity');

      const mergedMap = new Map<string, PlatformEventRecord>();

      if (deps.firestoreAdapter) {
        const remote = await deps.firestoreAdapter.listDocuments('platformEvents', session.idToken, 100);
        if (remote.ok && remote.data) {
          for (const doc of remote.data) {
            const d = doc.data;
            mergedMap.set(doc.id, {
              id: doc.id,
              boutiqueId: String(d.boutiqueId ?? 'platform'),
              boutiqueName: sanitizeTextForAdminLog(d.boutiqueName ?? 'Plateforme', 120),
              ownerUid: typeof d.ownerUid === 'string' ? d.ownerUid : undefined,
              type: (ALLOWED_PLATFORM_EVENT_TYPES.has(d.type as PlatformEventType)
                ? d.type
                : 'rule_anomaly') as PlatformEventType,
              severity:
                d.severity === 'critical' || d.severity === 'warning' || d.severity === 'info'
                  ? d.severity
                  : 'info',
              actorRole:
                d.actorRole === 'platform_owner' || d.actorRole === 'employee'
                  ? d.actorRole
                  : 'merchant',
              actorMasked: sanitizeTextForAdminLog(d.actorMasked ?? 'inconnu', 120),
              message: sanitizeTextForAdminLog(d.message ?? '', 280),
              detail: typeof d.detail === 'string' ? sanitizeTextForAdminLog(d.detail, 350) : undefined,
              createdAt: typeof d.createdAt === 'string' ? d.createdAt : new Date(now()).toISOString(),
            });
          }
        }
      }

      for (const evt of inMemoryEvents) {
        if (!mergedMap.has(evt.id)) mergedMap.set(evt.id, evt);
      }

      for (const secEvt of deps.getSecurityEvents()) {
        const mappedId = `SEC-${secEvt.id}`;
        if (!mergedMap.has(mappedId)) {
          mergedMap.set(mappedId, {
            id: mappedId,
            boutiqueId: 'platform',
            boutiqueName: 'Console Admin',
            type:
              secEvt.type === 'OWNER_ACCESS_DENIED'
                ? 'unauthorized_admin_attempt'
                : secEvt.type === 'ADMIN_LOGIN_FAILED' || secEvt.type === 'ADMIN_BRUTE_FORCE_LOCKED'
                  ? 'login_failed'
                  : 'admin_console_accessed',
            severity: secEvt.severity,
            actorRole: secEvt.type === 'OWNER_ACCESS_DENIED' ? 'merchant' : 'platform_owner',
            actorMasked: secEvt.actorEmail,
            message: secEvt.detail,
            createdAt: secEvt.timestamp,
          });
        }
      }

      let events = Array.from(mergedMap.values()).sort((a, b) =>
        b.createdAt.localeCompare(a.createdAt),
      );

      if (filterBoutiqueId) events = events.filter((e) => e.boutiqueId === filterBoutiqueId);
      if (filterType) events = events.filter((e) => e.type === filterType);
      if (filterSeverity) events = events.filter((e) => e.severity === filterSeverity);

      res.json({ ok: true, events });
    },

    handleGetAuditLogs: async (req: HttpRequestLike, res: HttpResponseLike): Promise<void> => {
      const session = await deps.authenticateOwnerSession(req, res);
      if (!session) return;

      const merged = new Map<string, AdminAuditLogRecord>();
      if (deps.firestoreAdapter) {
        const remote = await deps.firestoreAdapter.listDocuments('adminAuditLogs', session.idToken, 100);
        if (remote.ok && remote.data) {
          for (const doc of remote.data) {
            const d = doc.data;
            merged.set(doc.id, {
              id: doc.id,
              action: (ALLOWED_AUDIT_ACTIONS.has(d.action as AdminAuditLogAction)
                ? d.action
                : 'admin_console_opened') as AdminAuditLogAction,
              actorUid: String(d.actorUid ?? ''),
              actorEmailMasked: sanitizeTextForAdminLog(d.actorEmailMasked ?? 'propriétaire', 120),
              targetBoutiqueId:
                typeof d.targetBoutiqueId === 'string' ? d.targetBoutiqueId : undefined,
              targetAlertId: typeof d.targetAlertId === 'string' ? d.targetAlertId : undefined,
              reason: typeof d.reason === 'string' ? sanitizeTextForAdminLog(d.reason, 300) : undefined,
              detail: sanitizeTextForAdminLog(d.detail ?? '', 400),
              createdAt: typeof d.createdAt === 'string' ? d.createdAt : new Date(now()).toISOString(),
            });
          }
        }
      }
      for (const local of inMemoryAuditLogs) {
        if (!merged.has(local.id)) merged.set(local.id, local);
      }

      const logs = Array.from(merged.values()).sort((a, b) =>
        b.createdAt.localeCompare(a.createdAt),
      );
      res.json({ ok: true, logs });
    },

    handlePostAuditLog: async (req: HttpRequestLike, res: HttpResponseLike): Promise<void> => {
      const session = await deps.authenticateOwnerSession(req, res);
      if (!session) return;

      const body =
        typeof req.body === 'object' && req.body !== null ? (req.body as Record<string, unknown>) : {};
      const action = typeof body.action === 'string' ? (body.action.trim() as AdminAuditLogAction) : '';
      if (!action || !ALLOWED_AUDIT_ACTIONS.has(action)) {
        res.status(400).json({ ok: false, code: 'INVALID_AUDIT_ACTION', error: 'Action d’audit invalide.' });
        return;
      }

      const detail = typeof body.detail === 'string' ? body.detail.trim() : '';
      if (!detail) {
        res.status(400).json({ ok: false, code: 'MISSING_DETAIL', error: 'Détail d’audit requis.' });
        return;
      }

      const log = await appendAuditLog(
        {
          action,
          actorUid: session.user.uid,
          actorEmailMasked: maskEmailForAudit(session.user.email),
          targetBoutiqueId:
            typeof body.targetBoutiqueId === 'string' && SAFE_ID_REGEX.test(body.targetBoutiqueId.trim())
              ? body.targetBoutiqueId.trim()
              : undefined,
          targetAlertId:
            typeof body.targetAlertId === 'string' && SAFE_ID_REGEX.test(body.targetAlertId.trim())
              ? body.targetAlertId.trim()
              : undefined,
          reason: typeof body.reason === 'string' ? body.reason.trim() : undefined,
          detail,
        },
        session.idToken,
      );

      res.json({ ok: true, log });
    },

    handleChangeShopStatus: async (req: HttpRequestLike, res: HttpResponseLike): Promise<void> => {
      const session = await deps.authenticateOwnerSession(req, res);
      if (!session) return;

      const boutiqueId = getParamId(req, 'boutiqueId');
      if (!boutiqueId || !SAFE_ID_REGEX.test(boutiqueId)) {
        res.status(400).json({ ok: false, code: 'INVALID_BOUTIQUE_ID', error: 'Identifiant boutique invalide.' });
        return;
      }

      const body =
        typeof req.body === 'object' && req.body !== null ? (req.body as Record<string, unknown>) : {};
      const nextStatus = body.nextStatus;
      const confirmed = body.confirmed === true;
      const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
      const boutiqueName =
        typeof body.boutiqueName === 'string' && body.boutiqueName.trim()
          ? body.boutiqueName.trim()
          : boutiqueId;

      if (nextStatus !== 'Actif' && nextStatus !== 'Suspendu') {
        res.status(400).json({
          ok: false,
          code: 'INVALID_STATUS',
          error: 'Seuls les statuts « Actif » ou « Suspendu » sont acceptés.',
        });
        return;
      }

      if (!confirmed) {
        res.status(400).json({
          ok: false,
          code: 'CONFIRMATION_REQUIRED',
          error: 'Une confirmation explicite est obligatoire pour modifier le statut d’une boutique.',
        });
        return;
      }

      if (reason.length < 5) {
        res.status(400).json({
          ok: false,
          code: 'REASON_REQUIRED',
          error: 'Un motif administratif d’au moins 5 caractères est obligatoire.',
        });
        return;
      }

      let resolvedName = boutiqueName;
      if (deps.firestoreAdapter) {
        const shopDoc = await deps.firestoreAdapter.getDocument('boutiques', boutiqueId, session.idToken);
        if (!shopDoc.ok) {
          res.status(shopDoc.status === 404 ? 404 : 502).json({
            ok: false,
            code: shopDoc.status === 404 ? 'BOUTIQUE_NOT_FOUND' : 'FIRESTORE_ERROR',
            error:
              shopDoc.status === 404
                ? 'Boutique introuvable dans Firestore.'
                : 'Impossible de charger la boutique depuis Firestore.',
          });
          return;
        }
        if (typeof shopDoc.data?.name === 'string' && shopDoc.data.name.trim()) {
          resolvedName = shopDoc.data.name.trim();
        }
        const shopData = shopDoc.data ?? {};
        const merchantId =
          typeof shopData.merchantId === 'string' ? shopData.merchantId.trim() : '';
        const planId = typeof shopData.planId === 'string' ? shopData.planId.trim() : '';
        const nextAccessStatus =
          nextStatus === 'Suspendu'
            ? 'COMPTE_SUSPENDU'
            : planId === 'decouverte'
              ? 'ESSAI_ACTIF'
              : 'ABONNEMENT_ACTIF';
        const nowDate = new Date(now());
        // Firestore rules exigent incoming().updatedAt == request.time sur boutiques :
        // on passe donc updatedAt en transformation serveur REQUEST_TIME.
        const patchResult = await deps.firestoreAdapter.patchDocument(
          'boutiques',
          boutiqueId,
          {
            subscriptionStatus: nextStatus,
            accessStatus: nextAccessStatus,
          },
          ['subscriptionStatus', 'accessStatus'],
          session.idToken,
          ['updatedAt'],
        );
        if (!patchResult.ok) {
          res.status(patchResult.status || 502).json({
            ok: false,
            code: 'FIRESTORE_UPDATE_FAILED',
            error: `Échec de la mise à jour Firestore du statut de la boutique (${patchResult.error || `HTTP ${patchResult.status}`}).`,
          });
          return;
        }

        if (/^MCH-BTK-[A-Za-z0-9_\-]{4,40}$/.test(merchantId)) {
          const merchantPatch = await deps.firestoreAdapter.patchDocument(
            'merchants',
            merchantId,
            {
              accessStatus: nextAccessStatus,
              lastDecisionNote: sanitizeTextForAdminLog(reason, 300),
            },
            ['accessStatus', 'lastDecisionNote'],
            session.idToken,
            ['updatedAt'],
          );
          if (!merchantPatch.ok && merchantPatch.status !== 404) {
            console.warn(
              '[adminPlatform] Échec synchronisation accessStatus marchand:',
              merchantPatch.status,
              merchantPatch.error,
            );
          }
        }

        const prevMeta = inMemoryShopMeta.get(boutiqueId);
        const nextMeta: BoutiqueAdminMetaRecord = {
          boutiqueId,
          internalNote: prevMeta?.internalNote ?? '',
          lastStatusReason: sanitizeTextForAdminLog(reason, 300),
          updatedAt: nowDate.toISOString(),
          updatedByUid: session.user.uid,
        };
        inMemoryShopMeta.set(boutiqueId, nextMeta);
        const metaRes = await deps.firestoreAdapter.upsertDocument(
          'boutiqueAdminMeta',
          boutiqueId,
          {
            boutiqueId,
            internalNote: nextMeta.internalNote,
            lastStatusReason: nextMeta.lastStatusReason ?? '',
            updatedAt: nowDate,
            updatedByUid: session.user.uid,
          },
          session.idToken,
        );
        if (!metaRes.ok) {
          console.warn('[adminPlatform] Échec persistance boutiqueAdminMeta:', metaRes.status, metaRes.error);
        }
      }

      const auditLog = await appendAuditLog(
        {
          action: 'admin_shop_status_changed',
          actorUid: session.user.uid,
          actorEmailMasked: maskEmailForAudit(session.user.email),
          targetBoutiqueId: boutiqueId,
          reason,
          detail: `Statut boutique ${resolvedName} basculé vers « ${nextStatus} » (données marchandes préservées).`,
        },
        session.idToken,
      );

      await appendPlatformEvent(
        {
          boutiqueId,
          boutiqueName: resolvedName,
          type: 'shop_status_changed',
          severity: nextStatus === 'Suspendu' ? 'warning' : 'info',
          actorRole: 'platform_owner',
          actorMasked: maskEmailForAudit(session.user.email),
          message: `Statut modifié vers ${nextStatus} par le propriétaire`,
          detail: reason,
        },
        session.idToken,
      );

      res.json({
        ok: true,
        boutiqueId,
        nextStatus,
        reason: sanitizeTextForAdminLog(reason, 300),
        dataPreserved: true,
        auditLog,
      });
    },

    handleGetAlerts: async (req: HttpRequestLike, res: HttpResponseLike): Promise<void> => {
      const session = await deps.authenticateOwnerSession(req, res);
      if (!session) return;

      const merged = new Map<string, AdminAlertRecord>(inMemoryAlerts);
      if (deps.firestoreAdapter) {
        const remote = await deps.firestoreAdapter.listDocuments('adminAlerts', session.idToken, 100);
        if (remote.ok && remote.data) {
          for (const doc of remote.data) {
            const d = doc.data;
            merged.set(doc.id, {
              id: doc.id,
              boutiqueId: String(d.boutiqueId ?? ''),
              boutiqueName: sanitizeTextForAdminLog(d.boutiqueName ?? '', 120),
              code: sanitizeTextForAdminLog(d.code ?? '', 80),
              category: sanitizeTextForAdminLog(d.category ?? '', 80),
              severity:
                d.severity === 'critical' ||
                d.severity === 'high' ||
                d.severity === 'medium' ||
                d.severity === 'low'
                  ? d.severity
                  : 'medium',
              title: sanitizeTextForAdminLog(d.title ?? '', 180),
              detail: sanitizeTextForAdminLog(d.detail ?? '', 400),
              recommendedAction: sanitizeTextForAdminLog(d.recommendedAction ?? '', 300),
              status: (ALLOWED_ALERT_STATUSES.has(d.status as AdminAlertStatus)
                ? d.status
                : 'nouvelle') as AdminAlertStatus,
              internalNote: sanitizeTextForAdminLog(d.internalNote ?? '', 500),
              createdAt: typeof d.createdAt === 'string' ? d.createdAt : new Date(now()).toISOString(),
              updatedAt: typeof d.updatedAt === 'string' ? d.updatedAt : new Date(now()).toISOString(),
              updatedByMasked:
                typeof d.updatedByMasked === 'string' ? d.updatedByMasked : undefined,
            });
          }
        }
      }

      const alerts = Array.from(merged.values()).sort((a, b) =>
        b.updatedAt.localeCompare(a.updatedAt),
      );
      res.json({ ok: true, alerts });
    },

    handleAlertDecision: async (req: HttpRequestLike, res: HttpResponseLike): Promise<void> => {
      const session = await deps.authenticateOwnerSession(req, res);
      if (!session) return;

      const body =
        typeof req.body === 'object' && req.body !== null ? (req.body as Record<string, unknown>) : {};
      const alertIdRaw = typeof body.alertId === 'string' ? body.alertId.trim() : '';
      const alertId = alertIdRaw.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 120);
      const rawStatus = typeof body.status === 'string' ? body.status.trim() : '';
      const internalNote = typeof body.internalNote === 'string' ? body.internalNote.trim() : '';
      const boutiqueId =
        typeof body.boutiqueId === 'string' && SAFE_ID_REGEX.test(body.boutiqueId.trim())
          ? body.boutiqueId.trim()
          : 'platform';

      if (!alertId || !ALLOWED_ALERT_STATUSES.has(rawStatus as AdminAlertStatus)) {
        res.status(400).json({ ok: false, code: 'INVALID_ALERT_DECISION', error: 'Statut d’alerte invalide.' });
        return;
      }
      const status = rawStatus as AdminAlertStatus;

      const existing = inMemoryAlerts.get(alertId);
      const nowIso = new Date(now()).toISOString();
      const updated: AdminAlertRecord = {
        id: alertId,
        boutiqueId,
        boutiqueName: sanitizeTextForAdminLog(
          typeof body.boutiqueName === 'string' ? body.boutiqueName : existing?.boutiqueName ?? boutiqueId,
          120,
        ),
        code: sanitizeTextForAdminLog(
          typeof body.code === 'string' ? body.code : existing?.code ?? 'RULE_SIGNAL',
          80,
        ),
        category: sanitizeTextForAdminLog(
          typeof body.category === 'string' ? body.category : existing?.category ?? 'Conformité',
          80,
        ),
        severity:
          body.severity === 'critical' ||
          body.severity === 'high' ||
          body.severity === 'medium' ||
          body.severity === 'low'
            ? body.severity
            : existing?.severity ?? 'medium',
        title: sanitizeTextForAdminLog(
          typeof body.title === 'string' ? body.title : existing?.title ?? 'Signalement système',
          180,
        ),
        detail: sanitizeTextForAdminLog(
          typeof body.detail === 'string' ? body.detail : existing?.detail ?? '',
          400,
        ),
        recommendedAction: sanitizeTextForAdminLog(
          typeof body.recommendedAction === 'string'
            ? body.recommendedAction
            : existing?.recommendedAction ?? '',
          300,
        ),
        status,
        internalNote: sanitizeTextForAdminLog(internalNote, 500),
        createdAt: existing?.createdAt ?? nowIso,
        updatedAt: nowIso,
        updatedByMasked: maskEmailForAudit(session.user.email),
      };

      if (deps.firestoreAdapter) {
        const writeRes = await deps.firestoreAdapter.upsertDocument(
          'adminAlerts',
          alertId,
          {
            ...updated,
            createdAt: new Date(updated.createdAt),
            updatedAt: new Date(updated.updatedAt),
          },
          session.idToken,
        );
        if (!writeRes.ok) {
          console.warn('[adminPlatform] Échec persistance adminAlerts:', writeRes.status, writeRes.error);
          res.status(writeRes.status || 502).json({
            ok: false,
            code: 'FIRESTORE_UPDATE_FAILED',
            error: `Échec de l’enregistrement Firestore de la décision d’alerte (${writeRes.error || `HTTP ${writeRes.status}`}).`,
          });
          return;
        }
      }
      inMemoryAlerts.set(alertId, updated);

      await appendAuditLog(
        {
          action: 'admin_alert_updated',
          actorUid: session.user.uid,
          actorEmailMasked: maskEmailForAudit(session.user.email),
          targetBoutiqueId: boutiqueId,
          targetAlertId: alertId,
          reason: internalNote || undefined,
          detail: `Alerte ${updated.code} passée au statut « ${status} ».`,
        },
        session.idToken,
      );

      res.json({ ok: true, alert: updated });
    },

    handleSaveShopNote: async (req: HttpRequestLike, res: HttpResponseLike): Promise<void> => {
      const session = await deps.authenticateOwnerSession(req, res);
      if (!session) return;

      const boutiqueId = getParamId(req, 'boutiqueId');
      if (!boutiqueId || !SAFE_ID_REGEX.test(boutiqueId)) {
        res.status(400).json({ ok: false, code: 'INVALID_BOUTIQUE_ID', error: 'Identifiant boutique invalide.' });
        return;
      }

      const body =
        typeof req.body === 'object' && req.body !== null ? (req.body as Record<string, unknown>) : {};
      const internalNote = sanitizeTextForAdminLog(
        typeof body.internalNote === 'string' ? body.internalNote : '',
        800,
      );
      const nowDate = new Date(now());
      const prev = inMemoryShopMeta.get(boutiqueId);
      const record: BoutiqueAdminMetaRecord = {
        boutiqueId,
        internalNote,
        lastStatusReason: prev?.lastStatusReason,
        updatedAt: nowDate.toISOString(),
        updatedByUid: session.user.uid,
      };
      if (deps.firestoreAdapter) {
        const writeRes = await deps.firestoreAdapter.upsertDocument(
          'boutiqueAdminMeta',
          boutiqueId,
          {
            boutiqueId,
            internalNote,
            ...(record.lastStatusReason ? { lastStatusReason: record.lastStatusReason } : {}),
            updatedAt: nowDate,
            updatedByUid: session.user.uid,
          },
          session.idToken,
        );
        if (!writeRes.ok) {
          console.warn('[adminPlatform] Échec persistance boutiqueAdminMeta (note):', writeRes.status, writeRes.error);
          res.status(writeRes.status || 502).json({
            ok: false,
            code: 'FIRESTORE_UPDATE_FAILED',
            error: `Échec de l’enregistrement Firestore de la note interne (${writeRes.error || `HTTP ${writeRes.status}`}).`,
          });
          return;
        }
      }
      inMemoryShopMeta.set(boutiqueId, record);

      await appendAuditLog(
        {
          action: 'admin_shop_note_saved',
          actorUid: session.user.uid,
          actorEmailMasked: maskEmailForAudit(session.user.email),
          targetBoutiqueId: boutiqueId,
          detail: `Note interne mise à jour pour la boutique ${boutiqueId}.`,
        },
        session.idToken,
      );

      res.json({ ok: true, meta: record });
    },
  };
}
