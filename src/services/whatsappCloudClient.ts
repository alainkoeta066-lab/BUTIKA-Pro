import { auth, isFirebaseAuthAvailable } from '../firebase';
import { resolveApiBaseUrl } from '../utils/apiBaseUrl';

export interface ServerCapabilities {
  reachable: boolean;
  whatsappConfigured: boolean;
  aiConfigured: boolean;
}

export type WhatsAppCloudSendResult =
  | {
      ok: true;
      pdfSent: boolean;
      warning?: string;
    }
  | {
      ok: false;
      code?: string;
      error: string;
    };


export function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function createFetchTimeout(timeoutMs: number): { signal?: AbortSignal; clear: () => void } {
  if (typeof AbortController === 'undefined') {
    return { signal: undefined, clear: () => undefined };
  }
  const controller = new AbortController();
  const timerId = setTimeout(() => {
    try {
      controller.abort();
    } catch {
      // Ignore abort errors on legacy engines
    }
  }, timeoutMs);
  return {
    signal: controller.signal,
    clear: () => clearTimeout(timerId),
  };
}

export async function fetchServerCapabilities(): Promise<ServerCapabilities> {
  const endpoint = `${resolveApiBaseUrl()}/api/health`;
  const timeout = createFetchTimeout(4000);
  try {
    const response = await fetch(endpoint, {
      method: 'GET',
      signal: timeout.signal,
    });
    if (!response.ok) {
      return { reachable: false, whatsappConfigured: false, aiConfigured: false };
    }
    const data = (await response.json().catch(() => null)) as {
      ok?: unknown;
      whatsappConfigured?: unknown;
      aiConfigured?: unknown;
    } | null;
    if (!data || data.ok !== true) {
      return { reachable: false, whatsappConfigured: false, aiConfigured: false };
    }
    return {
      reachable: true,
      whatsappConfigured: data.whatsappConfigured === true,
      aiConfigured: data.aiConfigured === true,
    };
  } catch {
    return { reachable: false, whatsappConfigured: false, aiConfigured: false };
  } finally {
    timeout.clear();
  }
}

export async function sendReportViaWhatsAppCloud(params: {
  boutiqueId: string;
  clientOwnerUid?: string;
  recipientPhone: string;
  message: string;
  pdfBytes?: Uint8Array;
  fileName?: string;
}): Promise<WhatsAppCloudSendResult> {
  const currentUser = isFirebaseAuthAvailable() ? auth?.currentUser : null;
  if (!currentUser) {
    return {
      ok: false,
      code: 'AUTH_REQUIRED',
      error:
        'Connectez votre compte Google pour activer l’envoi automatique silencieux via le serveur sans ouvrir l’app WhatsApp.',
    };
  }

  let idToken = '';
  try {
    idToken = await currentUser.getIdToken();
  } catch {
    return {
      ok: false,
      code: 'AUTH_REQUIRED',
      error: 'Session Google expirée. Reconnectez-vous pour réactiver l’envoi automatique WhatsApp.',
    };
  }

  if (!idToken) {
    return {
      ok: false,
      code: 'AUTH_REQUIRED',
      error: 'Session Google invalide pour l’envoi automatique WhatsApp.',
    };
  }

  const endpoint = `${resolveApiBaseUrl()}/api/whatsapp/send-report`;
  const timeout = createFetchTimeout(20000);
  try {
    const pdfBase64 =
      params.pdfBytes && params.pdfBytes.length > 0
        ? uint8ArrayToBase64(params.pdfBytes)
        : undefined;

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        boutiqueId: params.boutiqueId,
        clientOwnerUid: params.clientOwnerUid,
        recipientPhone: params.recipientPhone,
        message: params.message,
        pdfBase64,
        fileName: params.fileName,
      }),
      signal: timeout.signal,
    });

    const data = (await response.json().catch(() => null)) as {
      ok?: unknown;
      pdfSent?: unknown;
      warning?: unknown;
      code?: unknown;
      error?: unknown;
    } | null;

    if (data && data.ok === true) {
      return {
        ok: true,
        pdfSent: data.pdfSent === true,
        warning: typeof data.warning === 'string' ? data.warning : undefined,
      };
    }

    return {
      ok: false,
      code: typeof data?.code === 'string' ? data.code : undefined,
      error:
        typeof data?.error === 'string'
          ? data.error
          : `Erreur HTTP ${response.status} lors de l’envoi WhatsApp Cloud.`,
    };
  } catch {
    return {
      ok: false,
      code: 'NETWORK_ERROR',
      error: 'Serveur BOUTIKA-GESTION inaccessible (hors ligne). Aucun onglet WhatsApp ouvert.',
    };
  } finally {
    timeout.clear();
  }
}
