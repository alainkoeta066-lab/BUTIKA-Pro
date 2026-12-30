import {
  LIFETIME_OFFER_PRODUCT_CODE,
  OWNER_LICENSE_PUBLIC_KEY_JWK,
} from './lifetimeLicensePublicKey';

export interface LifetimeActivationPayload {
  v: 1 | 2;
  product: typeof LIFETIME_OFFER_PRODUCT_CODE;
  installId: string;
  issuedAt: string;
  nonce: string;
  shopHint?: string;
  boutiqueId?: string;
  requestId?: string;
  requestCodeHash?: string;
}

export type ActivationCodeErrorCode =
  | 'EMPTY_CODE'
  | 'INVALID_FORMAT'
  | 'TAMPERED_PAYLOAD'
  | 'WRONG_PRODUCT'
  | 'WRONG_INSTALLATION'
  | 'WRONG_BOUTIQUE'
  | 'WRONG_REQUEST'
  | 'ALREADY_USED'
  | 'INVALID_SIGNATURE'
  | 'CRYPTO_UNAVAILABLE';

export type VerifyActivationCodeResult =
  | {
      ok: true;
      normalizedCode: string;
      payload: LifetimeActivationPayload;
    }
  | {
      ok: false;
      code: ActivationCodeErrorCode;
      error: string;
    };

const ACTIVATION_PREFIX = 'BTK1';

function fromBase64Url(input: string): Uint8Array {
  const clean = input.replace(/-/g, '+').replace(/_/g, '/');
  const pad = clean.length % 4 === 0 ? '' : '='.repeat(4 - (clean.length % 4));
  const b64 = clean + pad;
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

/**
 * Normalise un code saisi (tolère espaces, retours à la ligne, tirets accidentels en bord).
 */
export function normalizeActivationCodeInput(raw: string): string {
  return String(raw || '')
    .replace(/\s+/g, '')
    .trim();
}

function decodeDerEcdsaSignatureToP1363(sig: Uint8Array): Uint8Array | null {
  if (sig.length === 64) return sig;
  if (sig.length < 8 || sig[0] !== 0x30) return null;
  let offset = 2;
  if ((sig[1] & 0x80) !== 0) {
    const lenBytes = sig[1] & 0x7f;
    offset = 2 + lenBytes;
  }
  if (offset + 2 > sig.length || sig[offset] !== 0x02) return null;
  const rLen = sig[offset + 1];
  const rStart = offset + 2;
  const rEnd = rStart + rLen;
  if (rEnd + 2 > sig.length || sig[rEnd] !== 0x02) return null;
  const sLen = sig[rEnd + 1];
  const sStart = rEnd + 2;
  const sEnd = sStart + sLen;
  if (sEnd > sig.length) return null;

  const rBytes = sig.slice(rStart, rEnd);
  const sBytes = sig.slice(sStart, sEnd);

  const out = new Uint8Array(64);
  const rTrim = rBytes.length > 32 ? rBytes.slice(rBytes.length - 32) : rBytes;
  const sTrim = sBytes.length > 32 ? sBytes.slice(sBytes.length - 32) : sBytes;
  out.set(rTrim, 32 - rTrim.length);
  out.set(sTrim, 64 - sTrim.length);
  return out;
}

export function parseLifetimeActivationPayload(
  rawCode: string,
):
  | {
      ok: true;
      normalizedCode: string;
      signingInput: string;
      signatureBytes: Uint8Array;
      payload: LifetimeActivationPayload;
    }
  | { ok: false; code: ActivationCodeErrorCode; error: string } {
  const normalized = normalizeActivationCodeInput(rawCode);
  if (!normalized) {
    return {
      ok: false,
      code: 'EMPTY_CODE',
      error: 'Veuillez saisir le code d’activation individuel fourni par le propriétaire.',
    };
  }

  const parts = normalized.split('.');
  if (parts.length !== 3 || parts[0] !== ACTIVATION_PREFIX || !parts[1] || !parts[2]) {
    return {
      ok: false,
      code: 'INVALID_FORMAT',
      error:
        'Format de code d’activation invalide. Vérifiez qu’il commence par « BTK1. » et qu’il a été copié en entier.',
    };
  }

  let payloadObj: unknown;
  try {
    const payloadBytes = fromBase64Url(parts[1]);
    const payloadJson = new TextDecoder().decode(payloadBytes);
    payloadObj = JSON.parse(payloadJson);
  } catch {
    return {
      ok: false,
      code: 'TAMPERED_PAYLOAD',
      error: 'Code d’activation illisible ou corrompu.',
    };
  }

  if (typeof payloadObj !== 'object' || payloadObj === null || Array.isArray(payloadObj)) {
    return {
      ok: false,
      code: 'TAMPERED_PAYLOAD',
      error: 'Contenu du code d’activation invalide.',
    };
  }

  const rec = payloadObj as Record<string, unknown>;
  if (rec.v !== 1 && rec.v !== 2) {
    return {
      ok: false,
      code: 'TAMPERED_PAYLOAD',
      error: 'Version du code d’activation non prise en charge.',
    };
  }
  if (rec.product !== LIFETIME_OFFER_PRODUCT_CODE) {
    return {
      ok: false,
      code: 'WRONG_PRODUCT',
      error: 'Ce code ne correspond pas à l’offre ACCÈS À VIE BOUTIKA-PRO.',
    };
  }
  if (
    typeof rec.installId !== 'string' ||
    !rec.installId.trim() ||
    typeof rec.issuedAt !== 'string' ||
    !rec.issuedAt.trim() ||
    typeof rec.nonce !== 'string' ||
    !rec.nonce.trim()
  ) {
    return {
      ok: false,
      code: 'TAMPERED_PAYLOAD',
      error: 'Informations d’installation manquantes dans le code.',
    };
  }

  if (rec.v === 2) {
    if (
      typeof rec.boutiqueId !== 'string' ||
      !rec.boutiqueId.trim() ||
      typeof rec.requestId !== 'string' ||
      !rec.requestId.trim() ||
      typeof rec.requestCodeHash !== 'string' ||
      !/^[a-f0-9]{64}$/i.test(rec.requestCodeHash.trim())
    ) {
      return {
        ok: false,
        code: 'TAMPERED_PAYLOAD',
        error: 'Informations de demande d’activation manquantes dans le code signé.',
      };
    }
  }

  let signatureRaw: Uint8Array;
  try {
    signatureRaw = fromBase64Url(parts[2]);
  } catch {
    return {
      ok: false,
      code: 'INVALID_SIGNATURE',
      error: 'Signature cryptographique du code invalide.',
    };
  }

  const p1363Sig = decodeDerEcdsaSignatureToP1363(signatureRaw);
  if (!p1363Sig) {
    return {
      ok: false,
      code: 'INVALID_SIGNATURE',
      error: 'Signature cryptographique mal formée.',
    };
  }

  return {
    ok: true,
    normalizedCode: normalized,
    signingInput: `${parts[0]}.${parts[1]}`,
    signatureBytes: p1363Sig,
    payload: {
      v: rec.v,
      product: LIFETIME_OFFER_PRODUCT_CODE,
      installId: rec.installId.trim(),
      issuedAt: rec.issuedAt.trim(),
      nonce: rec.nonce.trim(),
      ...(typeof rec.shopHint === 'string' && rec.shopHint.trim()
        ? { shopHint: rec.shopHint.trim() }
        : {}),
      ...(typeof rec.boutiqueId === 'string' && rec.boutiqueId.trim()
        ? { boutiqueId: rec.boutiqueId.trim() }
        : {}),
      ...(typeof rec.requestId === 'string' && rec.requestId.trim()
        ? { requestId: rec.requestId.trim() }
        : {}),
      ...(typeof rec.requestCodeHash === 'string' && rec.requestCodeHash.trim()
        ? { requestCodeHash: rec.requestCodeHash.trim().toLowerCase() }
        : {}),
    },
  };
}

/**
 * Vérifie hors ligne un code d'activation individuel avec la clé publique ECDSA P-256.
 * Vérifie strictement :
 *  - l'identifiant d'installation,
 *  - l'offre licence à vie (PRO3000),
 *  - pour les codes v2 liés à une preuve PDF chiffrée : l'identifiant de boutique,
 *    l'identifiant de demande et l'empreinte SHA-256 du code unique de demande.
 */
export async function verifyLifetimeActivationCode(params: {
  code: string;
  expectedInstallationId: string;
  expectedBoutiqueId?: string;
  expectedRequestId?: string | null;
  expectedRequestCodeHash?: string | null;
  publicKeyJwkOverride?: JsonWebKey;
}): Promise<VerifyActivationCodeResult> {
  const parsed = parseLifetimeActivationPayload(params.code);
  if (parsed.ok === false) {
    return parsed;
  }

  if (parsed.payload.installId !== params.expectedInstallationId.trim()) {
    return {
      ok: false,
      code: 'WRONG_INSTALLATION',
      error: `Ce code appartient à une autre installation (${parsed.payload.installId}) et ne peut pas être utilisé sur cet appareil (${params.expectedInstallationId}).`,
    };
  }

  if (parsed.payload.v === 2) {
    if (
      params.expectedBoutiqueId &&
      parsed.payload.boutiqueId !== params.expectedBoutiqueId.trim()
    ) {
      return {
        ok: false,
        code: 'WRONG_BOUTIQUE',
        error:
          'Ce code d’activation a été émis pour une autre boutique et ne peut pas être utilisé ici.',
      };
    }

    if (!params.expectedRequestId || !params.expectedRequestCodeHash) {
      return {
        ok: false,
        code: 'WRONG_REQUEST',
        error:
          'Aucune demande d’activation correspondante n’est enregistrée sur cet appareil. Veuillez d’abord générer et envoyer votre preuve de paiement chiffrée.',
      };
    }

    if (
      parsed.payload.requestId !== params.expectedRequestId.trim() ||
      parsed.payload.requestCodeHash !== params.expectedRequestCodeHash.trim().toLowerCase()
    ) {
      return {
        ok: false,
        code: 'WRONG_REQUEST',
        error:
          'Ce code ne correspond pas à la demande d’activation générée sur cet appareil.',
      };
    }
  }

  if (
    typeof crypto === 'undefined' ||
    !crypto.subtle ||
    typeof crypto.subtle.importKey !== 'function' ||
    typeof crypto.subtle.verify !== 'function'
  ) {
    return {
      ok: false,
      code: 'CRYPTO_UNAVAILABLE',
      error: 'Vérification cryptographique indisponible sur cet appareil.',
    };
  }

  try {
    const jwk = params.publicKeyJwkOverride ?? OWNER_LICENSE_PUBLIC_KEY_JWK;
    const key = await crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify'],
    );

    const dataBytes = new TextEncoder().encode(parsed.signingInput);
    const valid = await crypto.subtle.verify(
      { name: 'ECDSA', hash: { name: 'SHA-256' } },
      key,
      toArrayBuffer(parsed.signatureBytes),
      toArrayBuffer(dataBytes),
    );

    if (!valid) {
      return {
        ok: false,
        code: 'INVALID_SIGNATURE',
        error:
          'Code d’activation invalide ou falsifié. Demandez votre code personnel auprès du propriétaire BOUTIKA-Pro.',
      };
    }

    return {
      ok: true,
      normalizedCode: parsed.normalizedCode,
      payload: parsed.payload,
    };
  } catch {
    return {
      ok: false,
      code: 'INVALID_SIGNATURE',
      error: 'Impossible de valider la signature de ce code d’activation.',
    };
  }
}
