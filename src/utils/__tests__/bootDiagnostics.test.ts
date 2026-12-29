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

  it('index.html watchdog expose les étapes de boot, ne blâme pas Chrome 159 et n’écrase pas ErrorBoundary', async () => {
    const fs = await import('node:fs');
    const vm = await import('node:vm');
    const html = fs.readFileSync('index.html', 'utf8');
    const match = html.match(/<script>([\s\S]*?)<\/script>/);
    expect(match).not.toBeNull();
    const scriptCode = match![1];

    let timeoutFn: (() => void) | null = null;
    const fakeRoot = {
      children: [{ textContent: 'BOUTIKA AI' }],
      textContent: 'BOUTIKA AI',
      innerHTML: '',
      querySelectorAll: () => [],
    };
    const fakeWindow: Record<string, unknown> = {
      addEventListener: () => {},
      location: { reload: () => {} },
    };
    const context = {
      window: fakeWindow,
      navigator: {
        userAgent: 'Mozilla/5.0 Chrome/159.0.0.0 Safari/537.36',
        onLine: true,
      },
      document: {
        getElementById: (id: string) => (id === 'root' ? fakeRoot : null),
      },
      setTimeout: (fn: () => void, ms: number) => {
        if (ms >= 10000) timeoutFn = fn;
        return 1;
      },
      clearTimeout: () => {
        timeoutFn = null;
      },
    };
    vm.runInNewContext(scriptCode, context);

    expect(fakeWindow.__BTK_BOOT_STAGE__).toBe('html-parsed');
    expect(typeof fakeWindow.__BTK_SET_BOOT_STAGE__).toBe('function');
    expect(typeof fakeWindow.__BTK_CANCEL_BOOT_WATCHDOG__).toBe('function');

    (fakeWindow.__BTK_SET_BOOT_STAGE__ as (s: string) => void)('before-app-import');
    expect(fakeWindow.__BTK_BOOT_STAGE__).toBe('before-app-import');

    // Simule un timeout watchdog sur Chrome 159 sans erreur capturée
    expect(timeoutFn).not.toBeNull();
    timeoutFn!();
    const report = String(fakeWindow.__BTK_LAST_REPORT__ || '');
    expect(report).toContain('Étape : watchdog:before-app-import');
    expect(report).toContain('before-app-import');
    expect(report).not.toContain('WebView incompatible');
    expect(fakeRoot.innerHTML).not.toContain('Android System WebView');

    // Simule ErrorBoundary déjà affiché : le watchdog ne doit pas écraser le diagnostic
    fakeRoot.innerHTML = '<div>ERROR_BOUNDARY_REAL_MESSAGE</div>';
    fakeWindow.__BTK_BOOT_ERROR_SHOWN__ = true;
    fakeWindow.__BTK_LAST_REPORT__ = 'REAL_ERROR_REPORT';
    (fakeWindow.__BTK_SHOW_BOOT_ERROR__ as (m?: string, s?: string) => void)('timeout', 'watchdog');
    expect(fakeRoot.innerHTML).toContain('ERROR_BOUNDARY_REAL_MESSAGE');
    expect(fakeWindow.__BTK_LAST_REPORT__).toBe('REAL_ERROR_REPORT');
  });
});
