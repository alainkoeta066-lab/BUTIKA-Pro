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

export async function sendReportViaWhatsAppCloud(_params: {
  boutiqueId: string;
  clientOwnerUid?: string;
  recipientPhone: string;
  message: string;
  pdfBytes?: Uint8Array;
  fileName?: string;
}): Promise<WhatsAppCloudSendResult> {
  return {
    ok: false,
    code: 'LOCAL_WHATSAPP_ONLY',
    error:
      'En mode autonome BOUTIKA-Pro, le bilan PDF est généré localement et partagé directement vers votre WhatsApp sans compte Google ni serveur Cloud.',
  };
}
