import { describe, expect, it } from 'vitest';
import {
  buildBootDiagnosticPayload,
  createDiagnosticId,
  formatSimpleFrenchExplanation,
  sanitizeDiagnosticText,
} from '../bootDiagnostics';

describe('bootDiagnostics — Écran de secours sécurisé', () => {
  it('masque clés API, jetons JWT, Bearer, emails, téléphones et mots de passe', () => {
    const raw =
      'Error key=AIzaSyTestSecretKey123456789012345 standalone=AIzaSySecondKey098765432109876543 email=alain@gmail.com phone=+22670123456 Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjMifQ.sig password=monsecret ?token=abc123';
    const cleaned = sanitizeDiagnosticText(raw);
    expect(cleaned).not.toContain('AIzaSyTestSecretKey123456789012345');
    expect(cleaned).not.toContain('AIzaSySecondKey098765432109876543');
    expect(cleaned).not.toContain('alain@gmail.com');
    expect(cleaned).not.toContain('70123456');
    expect(cleaned).not.toContain('monsecret');
    expect(cleaned).not.toContain('abc123');
    expect(cleaned).not.toContain('eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9');
    expect(cleaned).toContain('[CLE_MASQUEE]');
    expect(cleaned).toContain('[EMAIL_MASQUE]');
    expect(cleaned).toContain('[NUMERO_MASQUE]');
    expect(cleaned).toContain('[JETON_MASQUE]');
  });

  it('génère un identifiant de diagnostic stable au format BTK-BOOT-XXXXXX', () => {
    const id1 = createDiagnosticId('ReferenceError: BigInt is not defined');
    const id2 = createDiagnosticId('ReferenceError: BigInt is not defined');
    expect(id1).toBe(id2);
    expect(id1).toMatch(/^BTK-BOOT-[0-9A-Z]{6}$/);
  });

  it('fournit le titre exact et une explication simple sans fuite de données', () => {
    const payload = buildBootDiagnosticPayload(
      new Error('ReferenceError: BigInt is not defined for alain@gmail.com'),
      { stage: 'module-load' },
    );
    expect(payload.title).toBe('BOUTIKA AI rencontre un problème de démarrage');
    expect(payload.explanation).toMatch(/Android System WebView/i);
    expect(payload.reportText).not.toContain('alain@gmail.com');
    expect(payload.reportText).toContain(payload.diagnosticId);
    expect(payload.reportText).toContain('Étape : module-load');
  });

  it('explique clairement les erreurs de module et de stockage', () => {
    expect(formatSimpleFrenchExplanation('Failed to fetch dynamically imported module', true)).toMatch(
      /fichier nécessaire/i,
    );
    expect(formatSimpleFrenchExplanation('QuotaExceededError: indexedDB full')).toMatch(
      /stockage local/i,
    );
  });
});
