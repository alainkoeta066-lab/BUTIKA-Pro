import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SAFE_STORAGE_MAX_CHARS, safeLoad, safeRemove, safeSave } from '../safeStorage';

interface DemoPayload {
  count: number;
}

function isDemoPayload(u: unknown): u is DemoPayload {
  return (
    typeof u === 'object' &&
    u !== null &&
    !Array.isArray(u) &&
    typeof (u as Partial<DemoPayload>).count === 'number'
  );
}

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length(): number {
    return this.map.size;
  }
  clear(): void {
    this.map.clear();
  }
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null;
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
}

const originalDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');

function setMockLocalStorage(impl: Storage | undefined) {
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    writable: true,
    value: impl,
  });
}

describe('safeStorage — résilience et validation', () => {
  beforeEach(() => {
    setMockLocalStorage(new MemoryStorage());
  });

  afterEach(() => {
    if (originalDescriptor) {
      Object.defineProperty(globalThis, 'localStorage', originalDescriptor);
    } else {
      Reflect.deleteProperty(globalThis, 'localStorage');
    }
  });

  it('sauvegarde et recharge une donnée valide', () => {
    expect(safeSave('test-key', { count: 42 })).toBe(true);
    expect(safeLoad('test-key', isDemoPayload)).toEqual({ count: 42 });
    safeRemove('test-key');
    expect(safeLoad('test-key', isDemoPayload)).toBeNull();
  });

  it('retourne null sur JSON corrompu ou mauvaise schemaVersion sans lever d’exception', () => {
    globalThis.localStorage.setItem('corrupted', '{non-json');
    expect(safeLoad('corrupted', isDemoPayload)).toBeNull();

    globalThis.localStorage.setItem(
      'old-version',
      JSON.stringify({ schemaVersion: 99, savedAt: '2026-11-27', data: { count: 1 } }),
    );
    expect(safeLoad('old-version', isDemoPayload)).toBeNull();
  });

  it('retourne null / false sans lever d’exception si localStorage est bloqué ou trop grand', () => {
    setMockLocalStorage(undefined);
    expect(safeLoad('k', isDemoPayload)).toBeNull();
    expect(safeSave('k', { count: 1 })).toBe(false);
    expect(() => safeRemove('k')).not.toThrow();

    setMockLocalStorage(new MemoryStorage());
    const huge = 'a'.repeat(SAFE_STORAGE_MAX_CHARS + 10);
    expect(safeSave('huge', huge)).toBe(false);
  });
});
