import { APP_VERSION } from './appVersion';

export interface BootDiagnosticPayload {
  diagnosticId: string;
  title: string;
  explanation: string;
  sanitizedMessage: string;
  technicalTrace: string;
  environment: string;
  reportText: string;
}

export function sanitizeDiagnosticText(raw: unknown): string {
  const input =
    raw instanceof Error
      ? `${raw.name}: ${raw.message}`
      : typeof raw === 'string'
        ? raw
        : raw == null
          ? ''
          : String(raw);

  return input
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, '[CLE_MASQUEE]')
    .replace(/eyJ[0-9A-Za-z_-]{10,}\.[0-9A-Za-z_-]{10,}\.[0-9A-Za-z_-]*/g, '[JETON_MASQUE]')
    .replace(/Bearer\s+[0-9A-Za-z._~+/-]+=*/gi, 'Bearer [JETON_MASQUE]')
    .replace(/([?&](?:token|key|apiKey|idToken|access_token|secret|password|pin)=)[^&\s"'<>]+/gi, '$1[MASQUE]')
    .replace(/((?:password|passwd|secret|apiKey|api_key|idToken|accessToken|refreshToken|pin)\s*[:=]\s*["']?)[^"',;\s}]+/gi, '$1[MASQUE]')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[EMAIL_MASQUE]')
    .replace(/(?:\+?\d[\d\s.-]{6,}\d)/g, (match) => {
      const digits = match.replace(/\D/g, '');
      return digits.length >= 8 ? '[NUMERO_MASQUE]' : match;
    })
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 320);
}

export function sanitizeDiagnosticTrace(error: unknown): string {
  const raw = error instanceof Error && typeof error.stack === 'string' ? error.stack : '';
  if (!raw) return 'Pile d’appel indisponible.';
  return raw
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, '[CLE_MASQUEE]')
    .replace(/eyJ[0-9A-Za-z_-]{10,}\.[0-9A-Za-z_-]{10,}\.[0-9A-Za-z_-]*/g, '[JETON_MASQUE]')
    .replace(/Bearer\s+[0-9A-Za-z._~+/-]+=*/gi, 'Bearer [JETON_MASQUE]')
    .replace(/([?&](?:token|key|apiKey|idToken|access_token|secret|password|pin)=)[^&\s"'<>]+/gi, '$1[MASQUE]')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[EMAIL_MASQUE]')
    .replace(/(?:\+?\d[\d\s.-]{6,}\d)/g, (match) => {
      const digits = match.replace(/\D/g, '');
      return digits.length >= 8 ? '[NUMERO_MASQUE]' : match;
    })
    .split('\n')
    .slice(0, 14)
    .join('\n')
    .slice(0, 1600);
}

export function createDiagnosticId(sanitizedMessage: string): string {
  const seed = sanitizedMessage || 'BTK_STARTUP';
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const code = (hash >>> 0).toString(36).toUpperCase().padStart(6, '0').slice(0, 6);
  return `BTK-BOOT-${code}`;
}

export function detectEnvironmentLabel(): string {
  if (typeof navigator === 'undefined') {
    return `App v${APP_VERSION}`;
  }
  const ua = navigator.userAgent || '';
  const chromeMatch = /Chrome\/(\d+(?:\.\d+)*)/.exec(ua);
  const androidMatch = /Android\s+([\d.]+)/.exec(ua);
  const onlineLabel = typeof navigator.onLine === 'boolean' ? (navigator.onLine ? 'En ligne' : 'Hors ligne') : 'Réseau inconnu';
  const parts = [`App v${APP_VERSION}`];
  if (androidMatch) parts.push(`Android ${androidMatch[1]}`);
  if (chromeMatch) parts.push(`WebView Chrome ${chromeMatch[1]}`);
  parts.push(onlineLabel);
  return parts.join(' · ');
}

export function formatSimpleFrenchExplanation(rawMessage: string, isModuleLoadError = false): string {
  const lower = rawMessage.toLowerCase();
  if (isModuleLoadError) {
    return 'Un fichier nécessaire au démarrage n’a pas pu être chargé. Vérifiez que l’application est bien à jour puis appuyez sur « Réessayer ».';
  }
  if (lower.includes('bigint') || lower.includes('unexpected token') || lower.includes('syntaxerror')) {
    return 'Le moteur web de ce téléphone (Android System WebView) est trop ancien pour exécuter cette version. Mettez à jour « Android System WebView » depuis le Play Store puis réessayez.';
  }
  if (lower.includes('indexeddb') || lower.includes('quotaexceeded') || lower.includes('securityerror')) {
    return 'Le stockage local du téléphone est temporairement bloqué ou saturé. Libérez un peu d’espace puis appuyez sur « Réessayer ».';
  }
  if (lower.includes('permission-denied') || lower.includes('missing or insufficient permissions')) {
    return 'La vérification d’accès au serveur sécurisé a été refusée. Appuyez sur « Réessayer » ou reconnectez-vous.';
  }
  if (lower.includes('network') || lower.includes('offline') || lower.includes('fetch')) {
    return 'La connexion au serveur a été interrompue pendant le démarrage. Vérifiez votre réseau puis appuyez sur « Réessayer ».';
  }
  return 'Une erreur technique a interrompu le premier affichage. Vos données locales ne sont pas supprimées. Appuyez sur « Réessayer ».';
}

export function buildBootDiagnosticPayload(
  error: unknown,
  options?: { stage?: string; isModuleLoadError?: boolean },
): BootDiagnosticPayload {
  const sanitizedMessage = sanitizeDiagnosticText(error) || 'Erreur de démarrage inconnue.';
  const diagnosticId = createDiagnosticId(sanitizedMessage);
  const environment = detectEnvironmentLabel();
  const technicalTrace = sanitizeDiagnosticTrace(error);
  const stage = options?.stage ? sanitizeDiagnosticText(options.stage) : 'render';
  const explanation = formatSimpleFrenchExplanation(sanitizedMessage, options?.isModuleLoadError);
  const reportText = [
    'BOUTIKA AI — Diagnostic de démarrage',
    `Identifiant : ${diagnosticId}`,
    `Étape : ${stage}`,
    `Environnement : ${environment}`,
    `Détail technique : ${sanitizedMessage}`,
    `Pile d’appel :\n${technicalTrace}`,
  ].join('\n');

  return {
    diagnosticId,
    title: 'BOUTIKA AI rencontre un problème de démarrage',
    explanation,
    sanitizedMessage,
    technicalTrace,
    environment,
    reportText,
  };
}

export async function copyDiagnosticText(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Poursuit vers le repli textarea compatibilité WebView Android
    }
  }
  if (typeof document === 'undefined' || !document.body) {
    return false;
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', 'true');
    textarea.style.position = 'fixed';
    textarea.style.left = '-9999px';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    const copied = document.execCommand('copy');
    document.body.removeChild(textarea);
    return Boolean(copied);
  } catch {
    return false;
  }
}
