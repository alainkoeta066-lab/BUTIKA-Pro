import { auth } from '../firebase';
import type { ShopSnapshot } from './shopTools/types';
import type { AssistantHistoryTurn } from '../utils/assistantContext';

export type OnlineAssistantResult =
  | { ok: true; text: string; sources: string[]; model: string }
  | { ok: false; error: string };

function resolveApiBaseUrl(): string {
  const configured =
    typeof import.meta !== 'undefined' &&
    import.meta.env &&
    typeof import.meta.env.VITE_API_BASE_URL === 'string'
      ? import.meta.env.VITE_API_BASE_URL.trim()
      : '';
  return configured.replace(/\/+$/, '');
}

export async function askShopGeminiAssistant(params: {
  query: string;
  snapshot: ShopSnapshot;
  history: AssistantHistoryTurn[];
}): Promise<OnlineAssistantResult> {
  const user = auth.currentUser;
  if (!user) {
    return { ok: false, error: 'Connectez-vous pour utiliser l’assistant IA en ligne.' };
  }

  const endpoint = `${resolveApiBaseUrl()}/api/assistant`;
  try {
    const idToken = await user.getIdToken();
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        query: params.query,
        snapshot: params.snapshot,
        history: params.history.slice(-8),
      }),
    });

    const data: unknown = await response.json().catch(() => null);
    if (typeof data === 'object' && data !== null && !Array.isArray(data)) {
      const rec = data as Record<string, unknown>;
      if (rec.ok === true && typeof rec.text === 'string') {
        const sources = Array.isArray(rec.sources)
          ? rec.sources.filter((s): s is string => typeof s === 'string')
          : ['IA en ligne · Contexte de la boutique'];
        const model = typeof rec.model === 'string' ? rec.model : 'gemini-4-hydrogen';
        return { ok: true, text: rec.text, sources, model };
      }
      if (typeof rec.error === 'string') return { ok: false, error: rec.error };
    }

    return { ok: false, error: `Erreur serveur HTTP ${response.status}` };
  } catch {
    return {
      ok: false,
      error: 'Impossible de joindre le serveur IA en ligne. L’assistant hors ligne reste disponible.',
    };
  }
}
