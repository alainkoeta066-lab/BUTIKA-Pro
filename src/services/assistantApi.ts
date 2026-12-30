import type { ShopSnapshot } from './shopTools/types';
import type { AssistantHistoryTurn } from '../utils/assistantContext';
import type { TokenUsageSummary } from '../utils/assistantSecurity';
import { resolveApiBaseUrl } from '../utils/apiBaseUrl';
import { ensureInstallationIdentity } from './installationLicense';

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
  let installationId = '';
  try {
    const identity = await ensureInstallationIdentity();
    installationId = identity.installationId;
  } catch {
    installationId = '';
  }

  const endpoint = `${resolveApiBaseUrl()}/api/assistant`;
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(installationId ? { 'X-Boutika-Installation-Id': installationId } : {}),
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
        const model = typeof rec.model === 'string' ? rec.model : 'gemini-2.5-flash';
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
