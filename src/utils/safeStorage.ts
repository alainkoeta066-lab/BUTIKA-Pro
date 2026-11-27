export const SAFE_STORAGE_SCHEMA_VERSION = 1;
export const SAFE_STORAGE_MAX_CHARS = 1_000_000;

interface StoredEnvelope {
  schemaVersion: number;
  savedAt: string;
  data: unknown;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function getStorage(): Storage | null {
  try {
    if (typeof globalThis === 'undefined' || !('localStorage' in globalThis)) {
      return null;
    }
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export function safeLoad<T>(key: string, validate: (u: unknown) => u is T): T | null {
  try {
    const storage = getStorage();
    if (!storage) return null;
    const raw = storage.getItem(key);
    if (!raw) return null;

    const parsed: unknown = JSON.parse(raw);
    if (!isPlainRecord(parsed)) return null;

    const envelope = parsed as Partial<StoredEnvelope>;
    if (envelope.schemaVersion !== SAFE_STORAGE_SCHEMA_VERSION) return null;
    if (typeof envelope.savedAt !== 'string') return null;
    if (!('data' in envelope)) return null;

    return validate(envelope.data) ? envelope.data : null;
  } catch {
    return null;
  }
}

export function safeSave(key: string, value: unknown): boolean {
  try {
    const storage = getStorage();
    if (!storage) return false;

    const envelope: StoredEnvelope = {
      schemaVersion: SAFE_STORAGE_SCHEMA_VERSION,
      savedAt: new Date().toISOString(),
      data: value,
    };
    const serialized = JSON.stringify(envelope);
    if (typeof serialized !== 'string' || serialized.length > SAFE_STORAGE_MAX_CHARS) {
      return false;
    }
    storage.setItem(key, serialized);
    return true;
  } catch {
    return false;
  }
}

export function safeRemove(key: string): void {
  try {
    const storage = getStorage();
    if (!storage) return;
    storage.removeItem(key);
  } catch {
    // Stockage bloqué ou indisponible : ignoré sans lever d'exception
  }
}
