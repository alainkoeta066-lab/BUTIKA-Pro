import { describe, expect, it, vi } from 'vitest';
import { importWithRetry, isDynamicImportError } from '../lazyWithRetry';

describe('isDynamicImportError', () => {
  it('detecte les erreurs de chargement de modules dynamiques Vite et navigateurs', () => {
    expect(
      isDynamicImportError(
        new TypeError(
          'Failed to fetch dynamically imported module: https://example.com/src/components/boutika/AdminSecurityGate.tsx',
        ),
      ),
    ).toBe(true);
    expect(isDynamicImportError(new Error('Importing a module script failed.'))).toBe(true);
    expect(isDynamicImportError(new Error('Loading chunk 42 failed.'))).toBe(true);
    expect(isDynamicImportError(new ReferenceError('foo is not defined'))).toBe(false);
  });
});

describe('importWithRetry', () => {
  it('reessaye automatiquement et reussit apres des echecs transitoires', async () => {
    let calls = 0;
    const result = await importWithRetry(
      async () => {
        calls += 1;
        if (calls < 3) {
          throw new TypeError(
            'Failed to fetch dynamically imported module: https://example.com/AdminSecurityGate.tsx',
          );
        }
        return { ok: true };
      },
      { retryDelaysMs: [1, 1], allowAutoReload: false },
    );

    expect(calls).toBe(3);
    expect(result).toEqual({ ok: true });
  });

  it('ne reessaye pas une erreur applicative non liee au reseau ou au chunk', async () => {
    const importer = vi.fn(async () => {
      throw new ReferenceError('bad code');
    });

    await expect(
      importWithRetry(importer, { retryDelaysMs: [1, 1], allowAutoReload: false }),
    ).rejects.toThrow('bad code');
    expect(importer).toHaveBeenCalledTimes(1);
  });
});
