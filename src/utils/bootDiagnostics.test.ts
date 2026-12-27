import { describe, expect, it } from 'vitest';
import { buildBootDiagnosticPayload, sanitizeDiagnosticTrace } from './bootDiagnostics';

describe('diagnostics de démarrage', () => {
  it('inclut la pile d’appel pour identifier le fichier et la ligne fautifs', () => {
    const error = new Error('Expected first argument to doc() to be a Firestore instance');
    error.stack = [
      'Error: Firestore invalide',
      '    at subscribeBoutique (src/services/boutikaCloud.ts:120:18)',
      '    at App (src/App.tsx:450:9)',
    ].join('\n');

    const payload = buildBootDiagnosticPayload(error, { stage: 'render' });

    expect(payload.technicalTrace).toContain('src/services/boutikaCloud.ts:120:18');
    expect(payload.reportText).toContain('Pile d’appel :');
    expect(payload.reportText).toContain('src/App.tsx:450:9');
  });

  it('masque les secrets, emails et numéros présents dans une pile d’appel', () => {
    const error = new Error('failure');
    error.stack = [
      'Error: failure',
      '    at call (AIzaSyD12345678901234567890 https://example.test/?apiKey=hiddenQueryValue)',
      '    at user (alain@example.com +226 70123456)',
    ].join('\n');

    const trace = sanitizeDiagnosticTrace(error);

    expect(trace).not.toContain('AIzaSyD12345678901234567890');
    expect(trace).not.toContain('alain@example.com');
    expect(trace).not.toContain('+226 70123456');
    expect(trace).toContain('[CLE_MASQUEE]');
    expect(trace).toContain('[EMAIL_MASQUE]');
    expect(trace).toContain('[NUMERO_MASQUE]');
  });

  it('limite la taille de la pile copiée', () => {
    const error = new Error('failure');
    error.stack = Array.from({ length: 30 }, (_, index) => 'at frame' + index).join('\n');
    expect(sanitizeDiagnosticTrace(error).length).toBeLessThanOrEqual(1600);
    expect(sanitizeDiagnosticTrace(error).split('\n').length).toBeLessThanOrEqual(14);
  });
});
