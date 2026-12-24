import { auth, isFirebaseAuthAvailable } from '../firebase';
import type { ShopSnapshot } from './shopTools/types';
import type { AssistantHistoryTurn } from '../utils/assistantContext';
import type { TokenUsageSummary } from '../utils/assistantSecurity';
import { resolveApiBaseUrl } from '../utils/apiBaseUrl';

export type OnlineAssistantResult =
  | {
      ok: true;
      text: string;
      sources: string[];
      model: string;
      usageMetadata?: TokenUsageSummary;
    }
  | { ok: false; error: string; requiresGoogleAuth?: boolean };


export async function askShopGeminiAssistant(params: {
  query: string;
  snapshot: ShopSnapshot;
  history: AssistantHistoryTurn[];
}): Promise<OnlineAssistantResult> {
  const currentUser = isFirebaseAuthAvailable() ? auth?.currentUser : null;
  if (!currentUser) {
    return {
      ok: false,
      requiresGoogleAuth: true,
      error:
        'L’assistant IA en ligne nécessite une session serveur vérifiée. Tous vos outils locaux (bilans, stocks, crédits, ventes) restent disponibles hors ligne à 0 crédit.',
    };
  }

  let idToken = '';
  try {
    idToken = await currentUser.getIdToken();
  } catch {
    return {
      ok: false,
      requiresGoogleAuth: true,
      error: 'Impossible de vérifier votre session en ligne. Utilisez les outils locaux hors ligne.',
    };
  }

  if (!idToken) {
    return {
      ok: false,
      requiresGoogleAuth: true,
      error: 'Session serveur requise pour appeler l’assistant IA en ligne.',
    };
  }

  const endpoint = `${resolveApiBaseUrl()}/api/assistant`;
  try {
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
          : ['IA en ligne · Toute la boutique'];
        const model = typeof rec.model === 'string' ? rec.model : 'gemini-4-hydrogen';
        const rawUsage = rec.usageMetadata as Record<string, unknown> | undefined;
        const usageMetadata: TokenUsageSummary | undefined =
          rawUsage && typeof rawUsage === 'object'
            ? {
                promptTokens: Number(rawUsage.promptTokens) || 0,
                outputTokens: Number(rawUsage.outputTokens) || 0,
                totalTokens: Number(rawUsage.totalTokens) || 0,
              }
            : undefined;
        return { ok: true, text: rec.text, sources, model, usageMetadata };
      }
      if (typeof rec.error === 'string') {
        return {
          ok: false,
          requiresGoogleAuth: response.status === 401,
          error: rec.error,
        };
      }
    }

    return { ok: false, error: `Erreur serveur HTTP ${response.status}` };
  } catch {
    return {
      ok: false,
      error:
        'Impossible de joindre le serveur IA en ligne. L’assistant hors ligne reste actif pour vos chiffres et actions.',
    };
  }
}
