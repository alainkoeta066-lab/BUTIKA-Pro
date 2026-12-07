import {
  extractBearerToken,
  formatBlockedSubscriptionMessage,
  type HttpRequestLike,
  type HttpResponseLike,
  type SubscriptionCheckResult,
  type UidRateLimiter,
  type VerifiedFirebaseUser,
} from './assistantSecurity.ts';
import { normalizeBfPhone } from './whatsapp.ts';

export const WHATSAPP_REPORT_MAX_BODY_BYTES = 2 * 1024 * 1024;
export const WHATSAPP_MAX_PDF_BYTES = 1400 * 1024;
export const DEFAULT_WHATSAPP_CLOUD_API_VERSION = 'v21.0';

export interface WhatsAppCloudConfig {
  accessToken: string;
  phoneNumberId: string;
  apiVersion: string;
}

export interface ValidatedWhatsAppReportPayload {
  boutiqueId: string;
  recipientPhone: string;
  message: string;
  pdfBytes: Uint8Array | null;
  fileName: string;
  clientOwnerUid?: string;
}

export interface WhatsAppReportHandlerDependencies {
  verifyIdToken: (token: string) => Promise<VerifiedFirebaseUser>;
  checkSubscription?: (params: {
    uid: string;
    email?: string;
    boutiqueId: string;
    idToken: string;
    clientOwnerUid?: string;
  }) => Promise<SubscriptionCheckResult>;
  rateLimiter: UidRateLimiter;
  getWhatsAppConfig: () => WhatsAppCloudConfig | null;
  fetchImpl?: typeof fetch;
  maxBodyBytes?: number;
  onReportSent?: (entry: {
    uid: string;
    boutiqueId: string;
    pdfSent: boolean;
  }) => void;
}

export function getWhatsAppCloudConfigFromEnv(env: {
  WHATSAPP_CLOUD_ACCESS_TOKEN?: string;
  WHATSAPP_PHONE_NUMBER_ID?: string;
  WHATSAPP_CLOUD_API_VERSION?: string;
}): WhatsAppCloudConfig | null {
  const accessToken =
    typeof env.WHATSAPP_CLOUD_ACCESS_TOKEN === 'string'
      ? env.WHATSAPP_CLOUD_ACCESS_TOKEN.trim()
      : '';
  const phoneNumberId =
    typeof env.WHATSAPP_PHONE_NUMBER_ID === 'string'
      ? env.WHATSAPP_PHONE_NUMBER_ID.trim()
      : '';
  const rawVersion =
    typeof env.WHATSAPP_CLOUD_API_VERSION === 'string'
      ? env.WHATSAPP_CLOUD_API_VERSION.trim()
      : '';

  if (
    !accessToken ||
    accessToken === 'MY_WHATSAPP_TOKEN' ||
    !phoneNumberId ||
    !/^\d{5,30}$/.test(phoneNumberId)
  ) {
    return null;
  }

  const apiVersion = /^v\d{1,3}\.\d$/.test(rawVersion)
    ? rawVersion
    : DEFAULT_WHATSAPP_CLOUD_API_VERSION;

  return {
    accessToken,
    phoneNumberId,
    apiVersion,
  };
}

function sanitizePdfFileName(raw: unknown): string {
  if (typeof raw !== 'string') return 'boutika-rapport.pdf';
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9._-]/g, '-').slice(0, 80);
  if (!cleaned) return 'boutika-rapport.pdf';
  return cleaned.toLowerCase().endsWith('.pdf') ? cleaned : `${cleaned}.pdf`;
}

function decodeValidPdfBase64(raw: unknown):
  | { ok: true; bytes: Uint8Array | null }
  | { ok: false; error: string } {
  if (raw === undefined || raw === null || raw === '') {
    return { ok: true, bytes: null };
  }
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Pièce jointe PDF invalide (format attendu : base64).' };
  }

  const compact = raw.replace(/\s+/g, '');
  if (!compact) {
    return { ok: true, bytes: null };
  }
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(compact) || compact.length % 4 !== 0) {
    return { ok: false, error: 'Pièce jointe PDF corrompue (encodage base64 invalide).' };
  }

  const buf = Buffer.from(compact, 'base64');
  if (buf.length < 16 || buf.length > WHATSAPP_MAX_PDF_BYTES) {
    return {
      ok: false,
      error: 'Taille du fichier PDF invalide (maximum 1,4 Mo pour WhatsApp Cloud).',
    };
  }

  if (
    buf[0] !== 0x25 ||
    buf[1] !== 0x50 ||
    buf[2] !== 0x44 ||
    buf[3] !== 0x46 ||
    buf[4] !== 0x2d
  ) {
    return { ok: false, error: 'Le fichier joint doit être un document PDF valide (%PDF-).' };
  }

  return { ok: true, bytes: new Uint8Array(buf) };
}

export function validateWhatsAppReportPayload(body: unknown):
  | { ok: true; value: ValidatedWhatsAppReportPayload }
  | { ok: false; error: string } {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return { ok: false, error: 'Corps de requête invalide.' };
  }

  const record = body as Record<string, unknown>;
  const boutiqueId = typeof record.boutiqueId === 'string' ? record.boutiqueId.trim() : '';
  if (!boutiqueId || boutiqueId.length > 120) {
    return { ok: false, error: 'Identifiant de boutique requis pour l’envoi automatique.' };
  }

  const rawPhone = typeof record.recipientPhone === 'string' ? record.recipientPhone.trim() : '';
  const normalizedPhone = normalizeBfPhone(rawPhone);
  if (!normalizedPhone) {
    return {
      ok: false,
      error: 'Numéro WhatsApp burkinabè invalide (8 chiffres ou +226XXXXXXXX requis).',
    };
  }

  const message = typeof record.message === 'string' ? record.message.trim() : '';
  if (!message || message.length > 4096) {
    return { ok: false, error: 'Le texte du rapport est requis (maximum 4096 caractères).' };
  }

  const pdfCheck = decodeValidPdfBase64(record.pdfBase64);
  if (pdfCheck.ok === false) {
    return { ok: false, error: pdfCheck.error };
  }

  const clientOwnerUid =
    typeof record.clientOwnerUid === 'string' && record.clientOwnerUid.trim().length > 0
      ? record.clientOwnerUid.trim()
      : undefined;

  return {
    ok: true,
    value: {
      boutiqueId,
      recipientPhone: normalizedPhone,
      message,
      pdfBytes: pdfCheck.bytes,
      fileName: sanitizePdfFileName(record.fileName),
      clientOwnerUid,
    },
  };
}

async function parseGraphApiError(response: Response): Promise<string> {
  try {
    const data = (await response.json()) as {
      error?: { message?: unknown; code?: unknown };
    };
    const msg =
      typeof data?.error?.message === 'string' ? data.error.message.trim().slice(0, 220) : '';
    if (msg) return msg;
  } catch {
    // Ignore JSON parse errors
  }
  return `Erreur HTTP ${response.status} de WhatsApp Business Cloud API.`;
}

function extractMessageId(payload: unknown): string | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const messages = (payload as { messages?: unknown }).messages;
  if (!Array.isArray(messages) || messages.length === 0) return null;
  const first = messages[0] as { id?: unknown } | undefined;
  return typeof first?.id === 'string' && first.id.trim().length > 0 ? first.id.trim() : null;
}

export function createWhatsAppReportPostHandler(deps: WhatsAppReportHandlerDependencies) {
  const maxBodyBytes = deps.maxBodyBytes ?? WHATSAPP_REPORT_MAX_BODY_BYTES;
  const fetcher = deps.fetchImpl ?? fetch;

  return async (req: HttpRequestLike, res: HttpResponseLike): Promise<void> => {
    const token = extractBearerToken(req.headers.authorization ?? req.headers.Authorization);
    if (!token) {
      res.status(401).json({
        ok: false,
        code: 'AUTH_REQUIRED',
        error:
          'Compte Google connecté requis pour envoyer automatiquement les rapports sans ouvrir WhatsApp.',
      });
      return;
    }

    let verifiedUser: VerifiedFirebaseUser;
    try {
      verifiedUser = await deps.verifyIdToken(token);
    } catch {
      res.status(401).json({
        ok: false,
        code: 'INVALID_TOKEN',
        error: 'Session Google expirée ou invalide. Reconnectez-vous pour réactiver l’envoi auto.',
      });
      return;
    }

    if (!verifiedUser.uid || !verifiedUser.emailVerified) {
      res.status(401).json({
        ok: false,
        code: 'UNVERIFIED_ACCOUNT',
        error: 'Un compte Google vérifié est requis pour l’envoi automatique WhatsApp.',
      });
      return;
    }

    let serializedSize = 0;
    try {
      serializedSize = Buffer.byteLength(JSON.stringify(req.body ?? {}), 'utf8');
    } catch {
      res.status(400).json({ ok: false, code: 'INVALID_JSON', error: 'Requête JSON invalide.' });
      return;
    }

    if (serializedSize > maxBodyBytes) {
      res.status(413).json({
        ok: false,
        code: 'PAYLOAD_TOO_LARGE',
        error: 'Le rapport PDF dépasse la taille maximale autorisée.',
      });
      return;
    }

    const validated = validateWhatsAppReportPayload(req.body);
    if (validated.ok === false) {
      res.status(400).json({ ok: false, code: 'INVALID_PAYLOAD', error: validated.error });
      return;
    }

    const payload = validated.value;
    if (
      payload.clientOwnerUid &&
      payload.clientOwnerUid !== verifiedUser.uid &&
      !deps.checkSubscription
    ) {
      res.status(403).json({
        ok: false,
        code: 'BOUTIQUE_OWNERSHIP_DENIED',
        error: 'Accès refusé : cette boutique n’appartient pas à votre compte Google connecté.',
      });
      return;
    }

    const rate = deps.rateLimiter.consume(verifiedUser.uid);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSeconds));
      res.status(429).json({
        ok: false,
        code: 'RATE_LIMITED',
        error: `Trop de rapports envoyés en peu de temps. Patientez ${rate.retryAfterSeconds} seconde(s).`,
      });
      return;
    }

    if (deps.checkSubscription) {
      const subResult = await deps.checkSubscription({
        uid: verifiedUser.uid,
        email: verifiedUser.email,
        boutiqueId: payload.boutiqueId,
        idToken: token,
        clientOwnerUid: payload.clientOwnerUid,
      });
      if (!subResult.allowed) {
        res.status(subResult.statusCode ?? 403).json({
          ok: false,
          code: subResult.code ?? 'SUBSCRIPTION_INACTIVE',
          error: subResult.error || formatBlockedSubscriptionMessage(subResult.status),
        });
        return;
      }
    }

    const waConfig = deps.getWhatsAppConfig();
    if (!waConfig) {
      res.status(503).json({
        ok: false,
        code: 'WHATSAPP_CLOUD_NOT_CONFIGURED',
        error:
          'API WhatsApp Business Cloud non configurée côté serveur (WHATSAPP_CLOUD_ACCESS_TOKEN et WHATSAPP_PHONE_NUMBER_ID requis). Aucun onglet WhatsApp ouvert.',
      });
      return;
    }

    const graphBase = `https://graph.facebook.com/${waConfig.apiVersion}/${encodeURIComponent(
      waConfig.phoneNumberId,
    )}`;

    try {
      const textResponse = await fetcher(`${graphBase}/messages`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${waConfig.accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: payload.recipientPhone,
          type: 'text',
          text: {
            preview_url: false,
            body: payload.message,
          },
        }),
        signal: AbortSignal.timeout(12000),
      });

      if (!textResponse.ok) {
        const apiError = await parseGraphApiError(textResponse);
        res.status(502).json({
          ok: false,
          code: 'WHATSAPP_API_ERROR',
          error: `Échec WhatsApp Cloud : ${apiError}`,
        });
        return;
      }

      const textJson = await textResponse.json().catch(() => null);
      const textMessageId = extractMessageId(textJson);

      let documentMessageId: string | null = null;
      let pdfSent = false;
      let warning: string | undefined;

      if (payload.pdfBytes) {
        try {
          const form = new FormData();
          form.append('messaging_product', 'whatsapp');
          form.append('type', 'application/pdf');
          const pdfBuffer = payload.pdfBytes.slice().buffer;
          form.append(
            'file',
            new Blob([pdfBuffer], { type: 'application/pdf' }),
            payload.fileName,
          );

          const mediaResponse = await fetcher(`${graphBase}/media`, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${waConfig.accessToken}`,
            },
            body: form,
            signal: AbortSignal.timeout(15000),
          });

          if (mediaResponse.ok) {
            const mediaJson = (await mediaResponse.json().catch(() => null)) as {
              id?: unknown;
            } | null;
            const mediaId =
              typeof mediaJson?.id === 'string' && mediaJson.id.trim().length > 0
                ? mediaJson.id.trim()
                : null;

            if (mediaId) {
              const docResponse = await fetcher(`${graphBase}/messages`, {
                method: 'POST',
                headers: {
                  Authorization: `Bearer ${waConfig.accessToken}`,
                  'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                  messaging_product: 'whatsapp',
                  recipient_type: 'individual',
                  to: payload.recipientPhone,
                  type: 'document',
                  document: {
                    id: mediaId,
                    filename: payload.fileName,
                    caption: 'Rapport quotidien BOUTIKA-GESTION (PDF tableaux)',
                  },
                }),
                signal: AbortSignal.timeout(12000),
              });

              if (docResponse.ok) {
                const docJson = await docResponse.json().catch(() => null);
                documentMessageId = extractMessageId(docJson);
                pdfSent = true;
              } else {
                warning = 'Résumé texte envoyé, mais la pièce jointe PDF a été refusée par WhatsApp Cloud.';
              }
            } else {
              warning = 'Résumé texte envoyé, mais identifiant média PDF absent de WhatsApp Cloud.';
            }
          } else {
            warning = 'Résumé texte envoyé, mais l’envoi du fichier PDF a échoué.';
          }
        } catch {
          warning = 'Résumé texte envoyé, mais l’envoi du fichier PDF a été interrompu.';
        }
      }

      deps.onReportSent?.({
        uid: verifiedUser.uid,
        boutiqueId: payload.boutiqueId,
        pdfSent,
      });

      res.json({
        ok: true,
        recipientPhone: payload.recipientPhone,
        textMessageId,
        documentMessageId,
        pdfSent,
        ...(warning ? { warning } : {}),
      });
    } catch {
      res.status(502).json({
        ok: false,
        code: 'WHATSAPP_NETWORK_ERROR',
        error: 'Impossible de joindre WhatsApp Business Cloud API pour le moment.',
      });
    }
  };
}
