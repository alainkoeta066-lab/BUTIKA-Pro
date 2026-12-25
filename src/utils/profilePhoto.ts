import { safeLoad, safeSave } from './safeStorage';

const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_RAW_FILE_BYTES = 5 * 1024 * 1024;
const TARGET_SIZE_PX = 256;
const MAX_DATA_URL_LENGTH = 120_000;
const PHOTO_STORE_KEY = 'boutika-owner-photo-v1';

interface StoredProfilePhotos {
  byBoutique: Record<string, string>;
}

function isStoredProfilePhotos(u: unknown): u is StoredProfilePhotos {
  if (typeof u !== 'object' || u === null || Array.isArray(u)) return false;
  const rec = u as Record<string, unknown>;
  return typeof rec.byBoutique === 'object' && rec.byBoutique !== null && !Array.isArray(rec.byBoutique);
}

export function isValidProfilePhotoDataUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  if (value.length < 32 || value.length > MAX_DATA_URL_LENGTH) return false;
  return /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(value);
}

export function loadStoredProfilePhoto(boutiqueId?: string | null): string | undefined {
  const store = safeLoad<StoredProfilePhotos>(PHOTO_STORE_KEY, isStoredProfilePhotos);
  if (!store) return undefined;
  const key = boutiqueId && boutiqueId.trim() ? boutiqueId.trim() : 'default';
  const hit = store.byBoutique[key] ?? store.byBoutique.default;
  return isValidProfilePhotoDataUrl(hit) ? hit : undefined;
}

export function saveStoredProfilePhoto(
  boutiqueId: string | null | undefined,
  photoDataUrl: string | null,
): void {
  const existing = safeLoad<StoredProfilePhotos>(PHOTO_STORE_KEY, isStoredProfilePhotos) ?? {
    byBoutique: {},
  };
  const key = boutiqueId && boutiqueId.trim() ? boutiqueId.trim() : 'default';
  const nextMap: Record<string, string> = { ...existing.byBoutique };
  if (photoDataUrl && isValidProfilePhotoDataUrl(photoDataUrl)) {
    nextMap[key] = photoDataUrl;
    if (key === 'BTK-VIERGE') {
      nextMap.default = photoDataUrl;
    }
  } else {
    delete nextMap[key];
    if (key === 'default' || key === 'BTK-VIERGE') {
      delete nextMap.default;
    }
  }
  safeSave(PHOTO_STORE_KEY, { byBoutique: nextMap });
}

export async function processProfilePhotoFile(
  file: File,
): Promise<{ ok: true; dataUrl: string } | { ok: false; error: string }> {
  if (!ALLOWED_MIME_TYPES.has(file.type)) {
    return {
      ok: false,
      error: 'Format non supporté. Choisissez une image JPG, PNG ou WebP.',
    };
  }
  if (file.size <= 0) {
    return { ok: false, error: 'Le fichier image est vide.' };
  }
  if (file.size > MAX_RAW_FILE_BYTES) {
    return {
      ok: false,
      error: 'Image trop volumineuse (maximum 5 Mo).',
    };
  }

  const rawDataUrl = await new Promise<string | null>((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(file);
  });

  if (!rawDataUrl) {
    return { ok: false, error: 'Impossible de lire le fichier image.' };
  }

  const img = await new Promise<HTMLImageElement | null>((resolve) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => resolve(null);
    el.src = rawDataUrl;
  });

  if (!img || img.naturalWidth <= 0 || img.naturalHeight <= 0) {
    return { ok: false, error: 'Image corrompue ou illisible.' };
  }

  const canvas = document.createElement('canvas');
  canvas.width = TARGET_SIZE_PX;
  canvas.height = TARGET_SIZE_PX;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { ok: false, error: 'Votre navigateur ne peut pas redimensionner la photo.' };
  }

  const side = Math.min(img.naturalWidth, img.naturalHeight);
  const sx = Math.floor((img.naturalWidth - side) / 2);
  const sy = Math.floor((img.naturalHeight - side) / 2);

  ctx.fillStyle = '#071B3A';
  ctx.fillRect(0, 0, TARGET_SIZE_PX, TARGET_SIZE_PX);
  ctx.drawImage(img, sx, sy, side, side, 0, 0, TARGET_SIZE_PX, TARGET_SIZE_PX);

  let compressed = canvas.toDataURL('image/jpeg', 0.82);
  if (compressed.length > MAX_DATA_URL_LENGTH) {
    compressed = canvas.toDataURL('image/jpeg', 0.62);
  }
  if (!isValidProfilePhotoDataUrl(compressed)) {
    return {
      ok: false,
      error: 'La photo reste trop lourde après compression. Essayez une image plus légère.',
    };
  }

  return { ok: true, dataUrl: compressed };
}
