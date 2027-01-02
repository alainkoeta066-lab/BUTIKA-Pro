/**
 * Chiffrement standard PDF 1.4 (ISO 32000-1 §7.6.3 — Standard Security Handler V=2, R=3, RC4 128 bits).
 * Implémentation autonome sans dépendance externe (compatible navigateur, Android WebView et Node.js).
 * Utilisé pour verrouiller réellement le PDF de confirmation afin que le commerçant ne puisse pas l'ouvrir
 * sans le mot de passe aléatoire transmis exclusivement dans l'enveloppe chiffrée du propriétaire.
 */

const PDF_PASSWORD_PADDING = new Uint8Array([
  0x28, 0xbf, 0x4e, 0x5e, 0x4e, 0x75, 0x8a, 0x41,
  0x64, 0x00, 0x4e, 0x56, 0xff, 0xfa, 0x01, 0x08,
  0x2e, 0x2e, 0x00, 0xb6, 0xd0, 0x68, 0x3e, 0x80,
  0x2f, 0x0c, 0xa9, 0xfe, 0x64, 0x53, 0x69, 0x7a,
]);

// RFC 1321 MD5
const MD5_S = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
  5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
  6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
];

const MD5_K = new Uint32Array(64);
for (let i = 0; i < 64; i += 1) {
  MD5_K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0;
}

function add32(a: number, b: number): number {
  return (a + b) >>> 0;
}

function rotl(x: number, c: number): number {
  return ((x << c) | (x >>> (32 - c))) >>> 0;
}

export function md5Bytes(input: Uint8Array): Uint8Array {
  const len = input.length;
  const bitLenLo = (len * 8) >>> 0;
  const bitLenHi = Math.floor((len * 8) / 0x100000000) >>> 0;

  const paddedLen = (((len + 8) >>> 6) + 1) << 6;
  const buf = new Uint8Array(paddedLen);
  buf.set(input, 0);
  buf[len] = 0x80;

  const view = new DataView(buf.buffer);
  view.setUint32(paddedLen - 8, bitLenLo, true);
  view.setUint32(paddedLen - 4, bitLenHi, true);

  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;

  for (let offset = 0; offset < paddedLen; offset += 64) {
    const M = new Uint32Array(16);
    for (let j = 0; j < 16; j += 1) {
      M[j] = view.getUint32(offset + j * 4, true);
    }

    let A = a0;
    let B = b0;
    let C = c0;
    let D = d0;

    for (let i = 0; i < 64; i += 1) {
      let F: number;
      let g: number;
      if (i < 16) {
        F = ((B & C) | (~B & D)) >>> 0;
        g = i;
      } else if (i < 32) {
        F = ((D & B) | (~D & C)) >>> 0;
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        F = (B ^ C ^ D) >>> 0;
        g = (3 * i + 5) % 16;
      } else {
        F = (C ^ (B | ~D)) >>> 0;
        g = (7 * i) % 16;
      }
      const temp = D;
      D = C;
      C = B;
      const sum = add32(add32(A, F), add32(MD5_K[i], M[g]));
      B = add32(B, rotl(sum, MD5_S[i]));
      A = temp;
    }

    a0 = add32(a0, A);
    b0 = add32(b0, B);
    c0 = add32(c0, C);
    d0 = add32(d0, D);
  }

  const out = new Uint8Array(16);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, a0, true);
  outView.setUint32(4, b0, true);
  outView.setUint32(8, c0, true);
  outView.setUint32(12, d0, true);
  return out;
}

export function rc4Transform(key: Uint8Array, data: Uint8Array): Uint8Array {
  const s = new Uint8Array(256);
  for (let i = 0; i < 256; i += 1) s[i] = i;

  let j = 0;
  for (let i = 0; i < 256; i += 1) {
    j = (j + s[i] + key[i % key.length]) & 0xff;
    const tmp = s[i];
    s[i] = s[j];
    s[j] = tmp;
  }

  const out = new Uint8Array(data.length);
  let i = 0;
  j = 0;
  for (let k = 0; k < data.length; k += 1) {
    i = (i + 1) & 0xff;
    j = (j + s[i]) & 0xff;
    const tmp = s[i];
    s[i] = s[j];
    s[j] = tmp;
    out[k] = data[k] ^ s[(s[i] + s[j]) & 0xff];
  }
  return out;
}

function concatU8(arrays: Uint8Array[]): Uint8Array {
  let len = 0;
  for (const a of arrays) len += a.length;
  const out = new Uint8Array(len);
  let offset = 0;
  for (const a of arrays) {
    out.set(a, offset);
    offset += a.length;
  }
  return out;
}

function padPdfPassword(password: string): Uint8Array {
  const raw = new Uint8Array(Math.min(password.length, 32));
  for (let i = 0; i < raw.length; i += 1) {
    raw[i] = password.charCodeAt(i) & 0xff;
  }
  const out = new Uint8Array(32);
  out.set(raw, 0);
  if (raw.length < 32) {
    out.set(PDF_PASSWORD_PADDING.subarray(0, 32 - raw.length), raw.length);
  }
  return out;
}

function uint32ToLeBytes(val: number): Uint8Array {
  const out = new Uint8Array(4);
  const v = val >>> 0;
  out[0] = v & 0xff;
  out[1] = (v >>> 8) & 0xff;
  out[2] = (v >>> 16) & 0xff;
  out[3] = (v >>> 24) & 0xff;
  return out;
}

export function bytesToHexUpper(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
}

export function generatePdfOpenPassword(): string {
  const bytes = new Uint8Array(12);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    throw new Error('Générateur aléatoire indisponible pour verrouiller le PDF.');
  }
  return bytesToHexUpper(bytes);
}

export interface PdfStandardEncryptionContext {
  fileId: Uint8Array;
  fileIdHex: string;
  permissions: number;
  ownerValue: Uint8Array;
  ownerValueHex: string;
  userValue: Uint8Array;
  userValueHex: string;
  encryptionKey: Uint8Array;
  encryptObjectBody: string;
  encryptStream: (objNum: number, objGen: number, data: Uint8Array) => Uint8Array;
}

/**
 * Initialise un contexte de chiffrement PDF Standard Security Handler (V=2, R=3, 128-bit RC4).
 * Permissions P = -3904 : interdit l'impression, la copie, la modification et l'extraction.
 */
export function createPdfStandardEncryptionContext(params: {
  userPassword: string;
  ownerPassword?: string;
  permissions?: number;
  fileId?: Uint8Array;
}): PdfStandardEncryptionContext {
  const permissions = params.permissions ?? -3904;
  const fileId =
    params.fileId && params.fileId.length === 16
      ? params.fileId
      : (() => {
          const id = new Uint8Array(16);
          if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
            crypto.getRandomValues(id);
          } else {
            throw new Error('Générateur aléatoire indisponible pour créer l’ID PDF.');
          }
          return id;
        })();

  const paddedUser = padPdfPassword(params.userPassword);
  const paddedOwner = padPdfPassword(params.ownerPassword ?? params.userPassword);

  // Algorithm 3 : calcul de /O (32 octets)
  let ownerHash = md5Bytes(paddedOwner);
  for (let i = 0; i < 50; i += 1) {
    ownerHash = md5Bytes(ownerHash);
  }
  const ownerBaseKey = ownerHash.subarray(0, 16);
  let ownerValue = rc4Transform(ownerBaseKey, paddedUser);
  for (let i = 1; i <= 19; i += 1) {
    const derived = new Uint8Array(16);
    for (let j = 0; j < 16; j += 1) derived[j] = ownerBaseKey[j] ^ i;
    ownerValue = rc4Transform(derived, ownerValue);
  }

  // Algorithm 2 : calcul de la clé de chiffrement du fichier (16 octets)
  const pBytes = uint32ToLeBytes(permissions);
  let fileHash = md5Bytes(concatU8([paddedUser, ownerValue, pBytes, fileId]));
  for (let i = 0; i < 50; i += 1) {
    fileHash = md5Bytes(fileHash.subarray(0, 16));
  }
  const encryptionKey = fileHash.subarray(0, 16);

  // Algorithm 5 : calcul de /U (32 octets pour R=3)
  const uInit = md5Bytes(concatU8([PDF_PASSWORD_PADDING, fileId]));
  let uEnc = rc4Transform(encryptionKey, uInit);
  for (let i = 1; i <= 19; i += 1) {
    const derived = new Uint8Array(16);
    for (let j = 0; j < 16; j += 1) derived[j] = encryptionKey[j] ^ i;
    uEnc = rc4Transform(derived, uEnc);
  }
  const uPad = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(uPad);
  }
  const userValue = concatU8([uEnc, uPad]);

  const ownerValueHex = bytesToHexUpper(ownerValue);
  const userValueHex = bytesToHexUpper(userValue);
  const fileIdHex = bytesToHexUpper(fileId);

  const encryptObjectBody = `<< /Filter /Standard /V 2 /R 3 /Length 128 /P ${permissions} /O <${ownerValueHex}> /U <${userValueHex}> >>`;

  const encryptStream = (objNum: number, objGen: number, data: Uint8Array): Uint8Array => {
    const ext = new Uint8Array(5);
    ext[0] = objNum & 0xff;
    ext[1] = (objNum >>> 8) & 0xff;
    ext[2] = (objNum >>> 16) & 0xff;
    ext[3] = objGen & 0xff;
    ext[4] = (objGen >>> 8) & 0xff;
    const objKey = md5Bytes(concatU8([encryptionKey, ext])).subarray(0, 16);
    return rc4Transform(objKey, data);
  };

  return {
    fileId,
    fileIdHex,
    permissions,
    ownerValue,
    ownerValueHex,
    userValue,
    userValueHex,
    encryptionKey,
    encryptObjectBody,
    encryptStream,
  };
}
