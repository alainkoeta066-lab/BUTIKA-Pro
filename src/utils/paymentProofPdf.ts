import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import type { LifetimePaymentMethod } from '../types/boutika';
import {
  buildOwnerWhatsAppUrl,
  getOfficialOwnerWhatsAppNumber,
  LIFETIME_PRICE_FCFA,
  OWNER_PROOF_ENCRYPTION_PUBLIC_KEY_JWK,
} from './lifetimeLicensePublicKey';
import { sha256HexSync } from './ownerSecurity';
import { validatePdfBytes } from './pdfDailyActions';
import {
  createPdfStandardEncryptionContext,
  generatePdfOpenPassword,
  type PdfStandardEncryptionContext,
} from './pdfStandardEncrypt';

export const PROOF_ENVELOPE_PREFIX = 'BTKENC1:';
export const PROOF_ENVELOPE_BEGIN_MARKER = '%%BTKENC_BEGIN%%';
export const PROOF_ENVELOPE_END_MARKER = '%%BTKENC_END%%';
export const PROOF_HKDF_INFO = 'BOUTIKA-PRO-PROOF-PDF-V1';

export interface PaymentProofMetadata {
  version: 1;
  requestId: string;
  requestCode: string;
  requestCodeHash: string;
  declaredAt: string;
  amountFCFA: number;
  paymentMethod: LifetimePaymentMethod;
  transactionReference: string;
  merchantName: string;
  merchantPhone: string;
  hasIdentityPhoto: boolean;
  boutiqueName: string;
  boutiqueCity: string;
  boutiqueLocation?: string;
  boutiqueId: string;
  installationId: string;
}

export interface GeneratedEncryptedProofPdf {
  fileName: string;
  wrapperPdfBytes: Uint8Array;
  envelope: string;
  requestId: string;
  requestCodeHash: string;
  whatsAppMessage: string;
  whatsAppUrl: string;
  ownerWhatsAppNumber: string;
}

export interface ShareProofOutcome {
  status: 'awaiting_user_confirmation' | 'cancelled' | 'error';
  message: string;
  fileName: string;
  whatsAppUrl: string;
  nativeUri?: string;
  downloadedLocally?: boolean;
}

const WIN_ANSI_SPECIAL: Record<string, number> = {
  '€': 0x80,
  '‚': 0x82,
  '„': 0x84,
  '…': 0x85,
  '•': 0x95,
  '–': 0x96,
  '—': 0x97,
  '‘': 0x91,
  '’': 0x92,
  '“': 0x93,
  '”': 0x94,
  'Œ': 0x8c,
  'œ': 0x9c,
  'Ÿ': 0x9f,
};

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const clean = b64.replace(/\s+/g, '');
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(clean, 'base64'));
  }
  const binary = atob(clean);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function asciiToBytes(text: string): Uint8Array {
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i += 1) {
    out[i] = text.charCodeAt(i) & 0xff;
  }
  return out;
}

function concatBytes(chunks: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

function toWinAnsiBytes(text: string): number[] {
  const bytes: number[] = [];
  for (const ch of text) {
    const code = ch.charCodeAt(0);
    if (code >= 0x20 && code <= 0x7e) {
      bytes.push(code);
    } else if (code >= 0xa0 && code <= 0xff) {
      bytes.push(code);
    } else if (WIN_ANSI_SPECIAL[ch] !== undefined) {
      bytes.push(WIN_ANSI_SPECIAL[ch]);
    } else {
      const asciiFallback = ch
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^\x20-\x7e]/g, '-');
      for (const c of asciiFallback) {
        bytes.push(c.charCodeAt(0));
      }
    }
  }
  return bytes;
}

function pdfLiteralString(text: string): string {
  const bytes = toWinAnsiBytes(String(text || ''));
  let out = '(';
  for (const b of bytes) {
    if (b === 0x28 || b === 0x29 || b === 0x5c) {
      out += `\\${String.fromCharCode(b)}`;
    } else if (b < 0x20 || b > 0x7e) {
      out += `\\${b.toString(8).padStart(3, '0')}`;
    } else {
      out += String.fromCharCode(b);
    }
  }
  out += ')';
  return out;
}

function wrapText(text: string, maxChars: number): string[] {
  const clean = String(text || '—').replace(/\s+/g, ' ').trim();
  if (!clean) return ['—'];
  if (clean.length <= maxChars) return [clean];
  const words = clean.split(' ');
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    if (!line) {
      if (word.length <= maxChars) {
        line = word;
      } else {
        for (let i = 0; i < word.length; i += maxChars) {
          lines.push(word.slice(i, i + maxChars));
        }
      }
      continue;
    }
    if (`${line} ${word}`.length <= maxChars) {
      line = `${line} ${word}`;
    } else {
      lines.push(line);
      if (word.length <= maxChars) {
        line = word;
      } else {
        line = '';
        for (let i = 0; i < word.length; i += maxChars) {
          const piece = word.slice(i, i + maxChars);
          if (piece.length === maxChars) lines.push(piece);
          else line = piece;
        }
      }
    }
  }
  if (line) lines.push(line);
  return lines.length > 0 ? lines : ['—'];
}

function parseJpegDataUrl(dataUrl?: string | null): { bytes: Uint8Array; width: number; height: number } | null {
  if (!dataUrl || !dataUrl.startsWith('data:image/jpeg;base64,') && !dataUrl.startsWith('data:image/jpg;base64,')) {
    return null;
  }
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return null;
  let bytes: Uint8Array;
  try {
    bytes = base64ToBytes(dataUrl.slice(commaIdx + 1));
  } catch {
    return null;
  }
  if (bytes.length < 24 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  // Parse JPEG SOF marker to read width/height cleanly
  let offset = 2;
  while (offset + 8 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = bytes[offset + 1];
    if (
      marker === 0xc0 ||
      marker === 0xc1 ||
      marker === 0xc2
    ) {
      const height = (bytes[offset + 5] << 8) | bytes[offset + 6];
      const width = (bytes[offset + 7] << 8) | bytes[offset + 8];
      if (width > 0 && height > 0) {
        return { bytes, width, height };
      }
      return null;
    }
    if (marker === 0xd8 || marker === 0xd9) {
      offset += 2;
      continue;
    }
    const segLen = (bytes[offset + 2] << 8) | bytes[offset + 3];
    if (segLen < 2) break;
    offset += 2 + segLen;
  }
  return null;
}

/**
 * Assemble un document PDF 1.4 valide avec table xref exacte (offsets en octets).
 */
function assemblePdfDocument(params: {
  pageStream: string;
  jpegImage?: { bytes: Uint8Array; width: number; height: number } | null;
  trailingComment?: string;
  encryption?: PdfStandardEncryptionContext;
}): Uint8Array {
  const parts: Uint8Array[] = [];
  const offsets: number[] = [0]; // 1-indexed objects
  let cursor = 0;

  const pushStr = (s: string) => {
    const b = asciiToBytes(s);
    parts.push(b);
    cursor += b.length;
  };
  const pushBytes = (b: Uint8Array) => {
    parts.push(b);
    cursor += b.length;
  };

  pushStr('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');

  const addObj = (id: number, body: string) => {
    offsets[id] = cursor;
    pushStr(`${id} 0 obj\n${body}\nendobj\n`);
  };

  addObj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  addObj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');

  const resources = params.jpegImage
    ? '<< /Font << /F1 4 0 R /F2 5 0 R >> /XObject << /Im1 7 0 R >> >>'
    : '<< /Font << /F1 4 0 R /F2 5 0 R >> >>';

  addObj(
    3,
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources ${resources} /Contents 6 0 R >>`,
  );
  addObj(4, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  addObj(5, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');

  const rawStreamBytes = asciiToBytes(params.pageStream);
  const streamBytes = params.encryption
    ? params.encryption.encryptStream(6, 0, rawStreamBytes)
    : rawStreamBytes;
  offsets[6] = cursor;
  pushStr(`6 0 obj\n<< /Length ${streamBytes.length} >>\nstream\n`);
  pushBytes(streamBytes);
  pushStr('\nendstream\nendobj\n');

  let totalObjects = 6;
  if (params.jpegImage) {
    totalObjects = 7;
    const imgBytes = params.encryption
      ? params.encryption.encryptStream(7, 0, params.jpegImage.bytes)
      : params.jpegImage.bytes;
    offsets[7] = cursor;
    pushStr(
      `7 0 obj\n<< /Type /XObject /Subtype /Image /Width ${params.jpegImage.width} /Height ${params.jpegImage.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${imgBytes.length} >>\nstream\n`,
    );
    pushBytes(imgBytes);
    pushStr('\nendstream\nendobj\n');
  }

  let encryptObjId: number | null = null;
  if (params.encryption) {
    totalObjects += 1;
    encryptObjId = totalObjects;
    addObj(encryptObjId, params.encryption.encryptObjectBody);
  }

  if (params.trailingComment) {
    pushStr(`${params.trailingComment}\n`);
  }

  const xrefOffset = cursor;
  pushStr(`xref\n0 ${totalObjects + 1}\n`);
  pushStr('0000000000 65535 f \n');
  for (let i = 1; i <= totalObjects; i += 1) {
    pushStr(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  const encryptTrailer =
    params.encryption && encryptObjId !== null
      ? ` /Encrypt ${encryptObjId} 0 R /ID [<${params.encryption.fileIdHex}> <${params.encryption.fileIdHex}>]`
      : '';
  pushStr(
    `trailer\n<< /Size ${totalObjects + 1} /Root 1 0 R${encryptTrailer} >>\nstartxref\n${xrefOffset}\n%%EOF\n`,
  );

  return concatBytes(parts);
}

/**
 * Génère un code unique aléatoire et cryptographiquement sécurisé (128 bits).
 * Ne doit JAMAIS être affiché dans l'interface commerçant ni dans les journaux.
 */
export function generateCryptographicRequestCode(): string {
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    throw new Error('Générateur cryptographique indisponible sur cet appareil.');
  }
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
  return `${hex.slice(0, 8)}-${hex.slice(8, 16)}-${hex.slice(16, 24)}-${hex.slice(24, 32)}`;
}

/**
 * Normalise un code d'activation personnel généré aléatoirement par l'APK (tolère espaces,
 * minuscules et absence de tirets).
 */
export function normalizePersonalRequestCode(raw: string): string | null {
  const compact = String(raw || '')
    .toUpperCase()
    .replace(/[\s\-_]+/g, '')
    .trim();
  if (!/^[A-F0-9]{32}$/.test(compact)) {
    return null;
  }
  return `${compact.slice(0, 8)}-${compact.slice(8, 16)}-${compact.slice(16, 24)}-${compact.slice(24, 32)}`;
}

/**
 * Génère un identifiant lisible et unique pour la demande d'activation.
 */
export function generateActivationRequestId(nowMs: number = Date.now()): string {
  const d = new Date(nowMs);
  const ymd = `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(
    d.getUTCDate(),
  ).padStart(2, '0')}`;
  const rnd = new Uint8Array(4);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(rnd);
  }
  const suffix = Array.from(rnd, (b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
  return `ARQ-${ymd}-${suffix}`;
}

export function formatProofFileName(requestId: string): string {
  const safe = String(requestId || 'DEMANDE').replace(/[^A-Za-z0-9_-]/g, '');
  return `confirmation-paiement-${safe}.pdf`;
}

export function formatDeclarationDateFr(isoDate: string): string {
  const ms = Date.parse(isoDate);
  if (!Number.isFinite(ms)) return isoDate;
  const d = new Date(ms);
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(
    2,
    '0',
  )}/${d.getFullYear()} ${String(d.getHours()).padStart(2, '0')}:${String(
    d.getMinutes(),
  ).padStart(2, '0')}`;
}

/**
 * Construit le PDF tabulaire complet (sections A, B, C, D + photo d'identité JPEG si disponible).
 * Ce PDF complet est chiffré avant d'être embarqué dans le fichier remis à WhatsApp.
 */
export function buildProofTabularPdfBytes(
  metadata: PaymentProofMetadata,
  photoDataUrl?: string | null,
  options?: {
    encryption?: PdfStandardEncryptionContext;
    trailingComment?: string;
  },
): Uint8Array {
  const jpegImage = parseJpegDataUrl(photoDataUrl);
  const cmds: string[] = [];

  // Cadre fin élégant sur toute la page A4
  cmds.push('0.863 0.894 0.929 RG 0.7 w 22 22 551 798 re S');

  // En-tête prestige : Noir profond (#090B10) + panneau Bleu élégant (#1D5CA4) + double filet Doré (#D4AF37)
  cmds.push('0.035 0.043 0.063 rg 22 722 551 98 re f');
  cmds.push('0.114 0.361 0.643 rg 385 722 188 98 re f');
  cmds.push('0.067 0.173 0.314 rg 365 722 20 98 re f');
  cmds.push('0.831 0.686 0.216 rg 22 718 551 4 re f');
  cmds.push('0.953 0.851 0.478 rg 22 715.5 551 1 re f');

  // Monogramme doré discret dans l'en-tête
  cmds.push('0.114 0.361 0.643 rg 38 773 32 32 re f');
  cmds.push('0.831 0.686 0.216 RG 1.2 w 38 773 32 32 re S');
  cmds.push('BT /F2 17 Tf 0.953 0.851 0.478 rg 48 783 Td ' + pdfLiteralString('B') + ' Tj ET');

  // Titres principaux côté noir
  cmds.push('BT /F2 19 Tf 1 1 1 rg 80 788 Td ' + pdfLiteralString('BOUTIKA-Pro') + ' Tj ET');
  cmds.push(
    'BT /F2 9.5 Tf 0.953 0.851 0.478 rg 80 770 Td ' +
      pdfLiteralString('DOSSIER OFFICIEL DE PAIEMENT — LICENCE À VIE') +
      ' Tj ET',
  );
  cmds.push(
    'BT /F1 8 Tf 0.82 0.875 0.935 rg 38 746 Td ' +
      pdfLiteralString(`N° de suivi : ${metadata.requestId}   |   Déclaré le : ${formatDeclarationDateFr(metadata.declaredAt)}`) +
      ' Tj ET',
  );
  cmds.push(
    'BT /F1 7.5 Tf 0.72 0.8 0.89 rg 38 733 Td ' +
      pdfLiteralString('Usage exclusif du propriétaire — Vérification manuelle avant remise du code') +
      ' Tj ET',
  );

  // Encart montant / statut côté bleu élégant
  cmds.push('0.035 0.043 0.063 rg 401 740 156 64 re f');
  cmds.push('0.831 0.686 0.216 RG 1 w 401 740 156 64 re S');
  cmds.push(
    'BT /F2 7 Tf 0.953 0.851 0.478 rg 415 789 Td ' +
      pdfLiteralString('MONTANT UNIQUE — À VIE') +
      ' Tj ET',
  );
  cmds.push(
    'BT /F2 15.5 Tf 1 1 1 rg 415 768 Td ' +
      pdfLiteralString(`${metadata.amountFCFA.toLocaleString('fr-FR')} F CFA`) +
      ' Tj ET',
  );
  cmds.push('0.831 0.686 0.216 rg 415 758 128 0.8 re f');
  cmds.push(
    'BT /F2 6.8 Tf 0.569 0.914 0.733 rg 415 747 Td ' +
      pdfLiteralString('EN ATTENTE DE VALIDATION') +
      ' Tj ET',
  );

  let y = 696;
  const x = 36;
  const fullW = 523;

  const drawSection = (
    title: string,
    rows: Array<{ label: string; value: string; highlight?: 'gold' | 'blue' }>,
    photoBox?: boolean,
  ) => {
    // Bandeau de section : Noir profond + accent doré à gauche + ligne bleue inférieure
    cmds.push(`0.035 0.043 0.063 rg ${x} ${y - 23} ${fullW} 23 re f`);
    cmds.push(`0.831 0.686 0.216 rg ${x} ${y - 23} 4 23 re f`);
    cmds.push(`0.114 0.361 0.643 rg ${x} ${y - 25} ${fullW} 2 re f`);
    cmds.push(`BT /F2 9.2 Tf 1 1 1 rg ${x + 12} ${y - 15} Td ${pdfLiteralString(title)} Tj ET`);
    y -= 25;

    const tableWidth = photoBox ? 412 : fullW;
    const labelW = 168;
    const maxChars = photoBox ? 39 : 56;
    const sectionStartY = y;

    rows.forEach((row, idx) => {
      const lines = wrapText(row.value, maxChars);
      const rowH = Math.max(24, lines.length * 12.5 + 10);

      if (row.highlight === 'gold') {
        cmds.push(`1 0.976 0.89 rg ${x} ${y - rowH} ${tableWidth} ${rowH} re f`);
      } else if (row.highlight === 'blue') {
        cmds.push(`0.933 0.961 0.996 rg ${x} ${y - rowH} ${tableWidth} ${rowH} re f`);
      } else if (idx % 2 === 1) {
        cmds.push(`0.961 0.973 0.988 rg ${x} ${y - rowH} ${tableWidth} ${rowH} re f`);
      } else {
        cmds.push(`1 1 1 rg ${x} ${y - rowH} ${tableWidth} ${rowH} re f`);
      }

      cmds.push(`0.796 0.835 0.882 RG 0.55 w ${x} ${y - rowH} ${tableWidth} ${rowH} re S`);
      cmds.push(`0.796 0.835 0.882 RG 0.55 w ${x + labelW} ${y} m ${x + labelW} ${y - rowH} l S`);

      if (row.highlight === 'gold') {
        cmds.push(`0.831 0.686 0.216 rg ${x} ${y - rowH} 3 ${rowH} re f`);
      } else if (row.highlight === 'blue') {
        cmds.push(`0.114 0.361 0.643 rg ${x} ${y - rowH} 3 ${rowH} re f`);
      }

      cmds.push(
        `BT /F2 8.5 Tf 0.118 0.161 0.231 rg ${x + 10} ${y - 15} Td ${pdfLiteralString(row.label)} Tj ET`,
      );

      const valueFont = row.highlight ? 'F2' : 'F1';
      const valueColor =
        row.highlight === 'blue'
          ? '0.078 0.278 0.525 rg'
          : row.highlight === 'gold'
            ? '0.035 0.043 0.063 rg'
            : '0.059 0.09 0.165 rg';
      lines.forEach((ln, li) => {
        cmds.push(
          `BT /${valueFont} 8.6 Tf ${valueColor} ${x + labelW + 10} ${y - 15 - li * 12} Td ${pdfLiteralString(ln)} Tj ET`,
        );
      });

      y -= rowH;
    });

    if (photoBox) {
      const boxX = x + tableWidth + 11;
      const boxW = fullW - tableWidth - 11;
      const boxH = Math.max(sectionStartY - y, 80);
      const boxBottomY = sectionStartY - boxH;
      if (boxBottomY < y) y = boxBottomY;

      cmds.push(`0.973 0.98 0.988 rg ${boxX} ${boxBottomY} ${boxW} ${boxH} re f`);
      cmds.push(`0.796 0.835 0.882 RG 0.7 w ${boxX} ${boxBottomY} ${boxW} ${boxH} re S`);
      cmds.push(`0.831 0.686 0.216 rg ${boxX} ${boxBottomY} ${boxW} 3 re f`);

      if (jpegImage) {
        const availW = boxW - 10;
        const availH = boxH - 22;
        const ratio = Math.min(availW / jpegImage.width, availH / jpegImage.height);
        const drawW = jpegImage.width * ratio;
        const drawH = jpegImage.height * ratio;
        const drawX = boxX + (boxW - drawW) / 2;
        const drawY = boxBottomY + 15 + (availH - drawH) / 2;
        cmds.push(`q ${drawW.toFixed(2)} 0 0 ${drawH.toFixed(2)} ${drawX.toFixed(2)} ${drawY.toFixed(2)} cm /Im1 Do Q`);
        cmds.push(`BT /F2 6.5 Tf 0.118 0.161 0.231 rg ${boxX + 18} ${boxBottomY + 6} Td ${pdfLiteralString('Photo identité')} Tj ET`);
      } else {
        cmds.push(
          `BT /F2 7.2 Tf 0.35 0.42 0.5 rg ${boxX + 18} ${boxBottomY + boxH / 2 + 3} Td ${pdfLiteralString(
            metadata.hasIdentityPhoto ? 'Photo fournie' : 'Aucune photo',
          )} Tj ET`,
        );
        cmds.push(
          `BT /F1 6.5 Tf 0.45 0.52 0.6 rg ${boxX + 14} ${boxBottomY + boxH / 2 - 9} Td ${pdfLiteralString(
            metadata.hasIdentityPhoto ? '(format non JPEG)' : 'renseignée',
          )} Tj ET`,
        );
      }
    }

    y -= 20;
  };

  drawSection(
    'A. INFORMATIONS DU COMMERÇANT',
    [
      { label: 'Nom et prénom', value: metadata.merchantName || 'Non renseigné' },
      { label: 'Numéro de téléphone', value: metadata.merchantPhone || 'Non renseigné' },
      {
        label: 'Photo d’identité',
        value: metadata.hasIdentityPhoto
          ? jpegImage
            ? 'Jointe dans le cadre ci-contre'
            : 'Fournie (format non JPEG)'
          : 'Non renseignée',
      },
    ],
    true,
  );

  drawSection('B. INFORMATIONS DE LA BOUTIQUE', [
    { label: 'Nom de la boutique', value: metadata.boutiqueName || 'Non renseigné' },
    { label: 'Ville', value: metadata.boutiqueCity || 'Non renseignée' },
    { label: 'Localisation', value: metadata.boutiqueLocation || 'Non renseignée' },
    { label: 'Identifiant boutique', value: metadata.boutiqueId },
    { label: 'Identifiant installation', value: metadata.installationId, highlight: 'blue' },
  ]);

  const methodLabel =
    metadata.paymentMethod === 'MAX_IT'
      ? 'Max it Burkina (QR officiel — MAX_IT)'
      : 'Orange Money (ORANGE_MONEY)';

  drawSection('C. INFORMATIONS DU PAIEMENT', [
    {
      label: 'Montant déclaré',
      value: `${metadata.amountFCFA.toLocaleString('fr-FR')} F CFA (paiement unique à vie)`,
      highlight: 'gold',
    },
    { label: 'Moyen de paiement', value: methodLabel },
    {
      label: 'Référence / Transaction ID',
      value: metadata.transactionReference,
      highlight: 'blue',
    },
    { label: 'Date de déclaration', value: formatDeclarationDateFr(metadata.declaredAt) },
  ]);

  drawSection('D. INFORMATIONS TECHNIQUES & CODE D’ACTIVATION PERSONNEL', [
    { label: 'ID demande d’activation', value: metadata.requestId, highlight: 'blue' },
    { label: 'Code d’activation personnel', value: metadata.requestCode, highlight: 'gold' },
    { label: 'Empreinte SHA-256 (contrôle)', value: metadata.requestCodeHash },
    { label: 'Offre concernée', value: 'ACCÈS À VIE BOUTIKA-PRO (PRO3000)' },
  ]);

  // Pied de page structuré Noir / Bleu / Doré
  cmds.push('0.035 0.043 0.063 rg 22 22 551 54 re f');
  cmds.push('0.831 0.686 0.216 rg 22 76 551 2.5 re f');
  cmds.push('0.114 0.361 0.643 rg 22 22 8 54 re f');

  cmds.push(
    'BT /F2 8.2 Tf 0.953 0.851 0.478 rg 40 56 Td ' +
      pdfLiteralString('VERIFICATION MANUELLE REQUISE — NE JAMAIS ACTIVER SUR SIMPLE DECLARATION') +
      ' Tj ET',
  );
  cmds.push(
    'BT /F1 7.6 Tf 0.84 0.89 0.95 rg 40 41 Td ' +
      pdfLiteralString(
        `Confirmez la réception des ${metadata.amountFCFA.toLocaleString('fr-FR')} F CFA avant d’envoyer le code d’activation personnel au commerçant.`,
      ) +
      ' Tj ET',
  );
  cmds.push(
    'BT /F1 7 Tf 0.63 0.72 0.82 rg 40 29 Td ' +
      pdfLiteralString(`BOUTIKA-Pro  |  Dossier ${metadata.requestId}  |  Page 1/1`) +
      ' Tj ET',
  );

  return assemblePdfDocument({
    pageStream: cmds.join('\n'),
    jpegImage,
    encryption: options?.encryption,
    trailingComment: options?.trailingComment,
  });
}

/**
 * Chiffre le PDF tabulaire + ses métadonnées avec la clé publique EC P-256 du propriétaire
 * (ECDH P-256 éphémère + HKDF-SHA-256 + AES-256-GCM).
 * Aucune clé privée n'est utilisée côté application.
 */
export async function encryptProofPayloadForOwner(params: {
  innerPdfBytes: Uint8Array;
  metadata: PaymentProofMetadata;
  pdfOpenPassword?: string;
  ownerPublicKeyJwk?: JsonWebKey;
}): Promise<string> {
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    throw new Error('Chiffrement WebCrypto indisponible sur cet appareil.');
  }

  const publicKeyJwk = params.ownerPublicKeyJwk ?? OWNER_PROOF_ENCRYPTION_PUBLIC_KEY_JWK;
  const ownerPubKey = await crypto.subtle.importKey(
    'jwk',
    { kty: publicKeyJwk.kty, crv: publicKeyJwk.crv, x: publicKeyJwk.x, y: publicKeyJwk.y, ext: true },
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    [],
  );

  const ephemeral = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveBits'],
  );

  const sharedBits = await crypto.subtle.deriveBits(
    { name: 'ECDH', public: ownerPubKey },
    ephemeral.privateKey,
    256,
  );

  const hkdfKey = await crypto.subtle.importKey('raw', sharedBits, 'HKDF', false, ['deriveKey']);
  const salt = new Uint8Array(16);
  const iv = new Uint8Array(12);
  crypto.getRandomValues(salt);
  crypto.getRandomValues(iv);

  const aesKey = await crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: toArrayBuffer(salt),
      info: toArrayBuffer(new TextEncoder().encode(PROOF_HKDF_INFO)),
    },
    hkdfKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt'],
  );

  const plaintextObj = {
    v: 1,
    metadata: params.metadata,
    innerPdfBase64: bytesToBase64(params.innerPdfBytes),
    ...(params.pdfOpenPassword ? { pdfOpenPassword: params.pdfOpenPassword } : {}),
  };
  const plaintextBytes = new TextEncoder().encode(JSON.stringify(plaintextObj));

  const ciphertextBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    aesKey,
    toArrayBuffer(plaintextBytes),
  );

  const epkJwk = await crypto.subtle.exportKey('jwk', ephemeral.publicKey);

  const envelopeObj = {
    v: 1,
    alg: 'ECDH-P256+HKDF-SHA256+AES-256-GCM',
    epk: { kty: epkJwk.kty, crv: epkJwk.crv, x: epkJwk.x, y: epkJwk.y },
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ct: bytesToBase64(new Uint8Array(ciphertextBuf)),
  };

  const envelopeJsonBytes = new TextEncoder().encode(JSON.stringify(envelopeObj));
  return `${PROOF_ENVELOPE_PREFIX}${bytesToBase64(envelopeJsonBytes)}`;
}

/**
 * Construit un fichier PDF 1.4 lisible et partageable sur WhatsApp / Android,
 * dont la page visible n'expose AUCUN code secret ni donnée sensible,
 * et qui transporte l'enveloppe chiffrée BTKENC1 réservée au propriétaire.
 */
export function buildEncryptedProofWrapperPdfBytes(params: {
  requestId: string;
  declaredAt: string;
  envelope: string;
  amountFCFA?: number;
}): Uint8Array {
  const effectiveAmountFCFA =
    typeof params.amountFCFA === 'number' && Number.isFinite(params.amountFCFA) && params.amountFCFA > 0
      ? Math.round(params.amountFCFA)
      : LIFETIME_PRICE_FCFA;
  const cmds: string[] = [];

  // Cadre discret
  cmds.push('0.863 0.894 0.929 RG 0.7 w 22 22 551 798 re S');

  // En-tête prestige Noir / Bleu / Doré
  cmds.push('0.035 0.043 0.063 rg 22 722 551 98 re f');
  cmds.push('0.114 0.361 0.643 rg 385 722 188 98 re f');
  cmds.push('0.067 0.173 0.314 rg 365 722 20 98 re f');
  cmds.push('0.831 0.686 0.216 rg 22 718 551 4 re f');
  cmds.push('0.953 0.851 0.478 rg 22 715.5 551 1 re f');

  cmds.push('0.114 0.361 0.643 rg 38 773 32 32 re f');
  cmds.push('0.831 0.686 0.216 RG 1.2 w 38 773 32 32 re S');
  cmds.push('BT /F2 17 Tf 0.953 0.851 0.478 rg 48 783 Td ' + pdfLiteralString('B') + ' Tj ET');

  cmds.push('BT /F2 19 Tf 1 1 1 rg 80 788 Td ' + pdfLiteralString('BOUTIKA-Pro') + ' Tj ET');
  cmds.push(
    'BT /F2 10 Tf 0.953 0.851 0.478 rg 80 770 Td ' +
      pdfLiteralString('NOTE DE CONFIRMATION DE PAIEMENT — LICENCE À VIE') +
      ' Tj ET',
  );
  cmds.push(
    'BT /F1 8.5 Tf 0.82 0.875 0.935 rg 38 744 Td ' +
      pdfLiteralString(`Suivi : ${params.requestId}   |   Date : ${formatDeclarationDateFr(params.declaredAt)}`) +
      ' Tj ET',
  );

  // Encart montant côté bleu
  cmds.push('0.035 0.043 0.063 rg 401 740 156 64 re f');
  cmds.push('0.831 0.686 0.216 RG 1 w 401 740 156 64 re S');
  cmds.push(
    'BT /F2 7 Tf 0.953 0.851 0.478 rg 416 789 Td ' +
      pdfLiteralString('LICENCE À VIE UNIQUE') +
      ' Tj ET',
  );
  cmds.push(
    'BT /F2 15.5 Tf 1 1 1 rg 416 768 Td ' +
      pdfLiteralString(`${effectiveAmountFCFA.toLocaleString('fr-FR')} F CFA`) +
      ' Tj ET',
  );
  cmds.push('0.831 0.686 0.216 rg 416 758 126 0.8 re f');
  cmds.push(
    'BT /F2 6.8 Tf 0.569 0.914 0.733 rg 416 747 Td ' +
      pdfLiteralString('EN ATTENTE DE VALIDATION') +
      ' Tj ET',
  );

  // Carte sobre visible côté commerçant (AUCUNE mention de PDF, chiffrement ou code secret)
  cmds.push('0.961 0.973 0.988 rg 42 500 511 180 re f');
  cmds.push('0.796 0.835 0.882 RG 0.9 w 42 500 511 180 re S');
  cmds.push('0.831 0.686 0.216 rg 42 500 5 180 re f');

  cmds.push(
    'BT /F2 14 Tf 0.035 0.043 0.063 rg 62 645 Td ' +
      pdfLiteralString('Paiement terminé — En attente de validation') +
      ' Tj ET',
  );
  cmds.push(
    'BT /F1 10.5 Tf 0.118 0.161 0.231 rg 62 616 Td ' +
      pdfLiteralString('Merci. Votre confirmation de paiement a bien été préparée') +
      ' Tj ET',
  );
  cmds.push(
    'BT /F1 10.5 Tf 0.118 0.161 0.231 rg 62 599 Td ' +
      pdfLiteralString('afin de signaler que vous avez terminé votre règlement.') +
      ' Tj ET',
  );
  cmds.push(
    'BT /F1 10.5 Tf 0.118 0.161 0.231 rg 62 582 Td ' +
      pdfLiteralString('Veuillez patienter pendant la vérification manuelle et la validation.') +
      ' Tj ET',
  );

  cmds.push('0.863 0.894 0.929 rg 62 564 466 1 re f');
  cmds.push(
    'BT /F2 9.5 Tf 0.114 0.361 0.643 rg 62 544 Td ' +
      pdfLiteralString(`N° de suivi : ${params.requestId}`) +
      ' Tj ET',
  );
  cmds.push(
    'BT /F1 9.5 Tf 0.118 0.161 0.231 rg 62 526 Td ' +
      pdfLiteralString(`Date : ${formatDeclarationDateFr(params.declaredAt)}   |   Offre : ACCÈS À VIE BOUTIKA-PRO`) +
      ' Tj ET',
  );
  cmds.push(
    'BT /F1 9 Tf 0.35 0.42 0.5 rg 42 466 Td ' +
      pdfLiteralString('Envoyez cette confirmation telle quelle sur WhatsApp Business pour validation.') +
      ' Tj ET',
  );

  // Pied de page assorti
  cmds.push('0.035 0.043 0.063 rg 22 22 551 40 re f');
  cmds.push('0.831 0.686 0.216 rg 22 62 551 2 re f');
  cmds.push(
    'BT /F1 8 Tf 0.84 0.89 0.95 rg 40 38 Td ' +
      pdfLiteralString('BOUTIKA-Pro — Merci pour votre confiance. Votre activation suivra après validation.') +
      ' Tj ET',
  );

  // Split envelope into safe comment lines (max 96 chars) placed before xref/%%EOF
  const envelopeLines: string[] = [PROOF_ENVELOPE_BEGIN_MARKER];
  for (let i = 0; i < params.envelope.length; i += 96) {
    envelopeLines.push(`%${params.envelope.slice(i, i + 96)}`);
  }
  envelopeLines.push(PROOF_ENVELOPE_END_MARKER);

  const lockPassword = generatePdfOpenPassword();
  const encryption = createPdfStandardEncryptionContext({
    userPassword: lockPassword,
    ownerPassword: lockPassword,
  });

  return assemblePdfDocument({
    pageStream: cmds.join('\n'),
    trailingComment: envelopeLines.join('\n'),
    encryption,
  });
}

/**
 * Pipeline complet :
 *  1. Construit le PDF tabulaire complet (A, B, C, D + photo si présente)
 *  2. Chiffre le PDF + les métadonnées avec la clé publique du propriétaire
 *  3. Génère le PDF wrapper chiffré prêt à partager sur WhatsApp Business
 *  4. Prépare le message WhatsApp (SANS jamais inclure le code secret en clair)
 */
export async function generateEncryptedActivationProofPdf(params: {
  requestId: string;
  requestCode: string;
  declaredAt: string;
  paymentMethod: LifetimePaymentMethod;
  transactionReference: string;
  merchantName: string;
  merchantPhone: string;
  boutiqueName: string;
  boutiqueCity: string;
  boutiqueLocation?: string;
  boutiqueId: string;
  installationId: string;
  photoDataUrl?: string | null;
  amountFCFA?: number;
  promoLabel?: string;
  ownerPublicKeyJwk?: JsonWebKey;
  ownerWhatsAppNumber?: string;
}): Promise<GeneratedEncryptedProofPdf> {
  const effectiveAmountFCFA =
    typeof params.amountFCFA === 'number' && Number.isFinite(params.amountFCFA) && params.amountFCFA > 0
      ? Math.round(params.amountFCFA)
      : LIFETIME_PRICE_FCFA;
  const requestCodeHash = sha256HexSync(params.requestCode);
  const metadata: PaymentProofMetadata = {
    version: 1,
    requestId: params.requestId,
    requestCode: params.requestCode,
    requestCodeHash,
    declaredAt: params.declaredAt,
    amountFCFA: effectiveAmountFCFA,
    paymentMethod: params.paymentMethod,
    transactionReference: params.transactionReference.trim(),
    merchantName: params.merchantName.trim() || 'Non renseigné',
    merchantPhone: params.merchantPhone.trim() || 'Non renseigné',
    hasIdentityPhoto: Boolean(params.photoDataUrl),
    boutiqueName: params.boutiqueName.trim() || 'Ma Boutique',
    boutiqueCity: params.boutiqueCity.trim() || 'Non renseignée',
    ...(params.boutiqueLocation?.trim()
      ? { boutiqueLocation: params.boutiqueLocation.trim() }
      : {}),
    boutiqueId: params.boutiqueId.trim(),
    installationId: params.installationId.trim(),
  };

  const pdfOpenPassword = generatePdfOpenPassword();
  const pdfEncryption = createPdfStandardEncryptionContext({
    userPassword: pdfOpenPassword,
    ownerPassword: pdfOpenPassword,
  });

  // PDF interne non verrouillé conservé exclusivement dans l'enveloppe chiffrée propriétaire
  const innerPdfBytes = buildProofTabularPdfBytes(metadata, params.photoDataUrl);
  const envelope = await encryptProofPayloadForOwner({
    innerPdfBytes,
    metadata,
    pdfOpenPassword,
    ownerPublicKeyJwk: params.ownerPublicKeyJwk,
  });

  const envelopeLines: string[] = [PROOF_ENVELOPE_BEGIN_MARKER];
  for (let i = 0; i < envelope.length; i += 96) {
    envelopeLines.push(`%${envelope.slice(i, i + 96)}`);
  }
  envelopeLines.push(PROOF_ENVELOPE_END_MARKER);

  // PDF envoyé sur WhatsApp Business : dossier structuré complet (A, B, C, D + code personnel)
  // RÉELLEMENT verrouillé par mot de passe aléatoire (/Encrypt V=2 R=3 RC4-128) :
  // le commerçant NE peut PAS l'ouvrir sans le mot de passe détenu par le propriétaire.
  const wrapperPdfBytes = buildProofTabularPdfBytes(metadata, params.photoDataUrl, {
    encryption: pdfEncryption,
    trailingComment: envelopeLines.join('\n'),
  });

  const fileName = formatProofFileName(metadata.requestId);
  const methodLabel =
    metadata.paymentMethod === 'MAX_IT' ? 'Max it Burkina' : 'Orange Money';
  const ownerWhatsAppNumber = getOfficialOwnerWhatsAppNumber(params.ownerWhatsAppNumber);
  const promoSuffix = params.promoLabel?.trim() ? ` (${params.promoLabel.trim()})` : '';

  // Message WhatsApp sobre : simple note indiquant que le paiement est terminé et en attente de validation.
  // Aucune mention de PDF, chiffrement ou code secret.
  const whatsAppMessage = [
    `Bonjour, j’ai terminé mon paiement de ${effectiveAmountFCFA.toLocaleString('fr-FR')} F CFA${promoSuffix} pour la licence à vie BOUTIKA-Pro et j’attends votre validation.`,
    `• Boutique : ${metadata.boutiqueName}`,
    `• N° de suivi : ${metadata.requestId}`,
    `• Moyen de paiement : ${methodLabel}`,
    `• Référence de paiement : ${metadata.transactionReference}`,
    `Merci de vérifier mon paiement et de m’envoyer mon code d’activation.`,
  ].join('\n');

  const whatsAppUrl = buildOwnerWhatsAppUrl(whatsAppMessage, ownerWhatsAppNumber);

  return {
    fileName,
    wrapperPdfBytes,
    envelope,
    requestId: metadata.requestId,
    requestCodeHash,
    whatsAppMessage,
    whatsAppUrl,
    ownerWhatsAppNumber,
  };
}

/**
 * Extrait l'enveloppe chiffrée BTKENC1 d'un fichier PDF wrapper généré par BOUTIKA-Pro.
 */
export function extractEncryptedEnvelopeFromPdfBytes(pdfBytes: Uint8Array): string | null {
  const raw = new TextDecoder('latin1').decode(pdfBytes);
  const startIdx = raw.indexOf(PROOF_ENVELOPE_BEGIN_MARKER);
  const endIdx = raw.indexOf(PROOF_ENVELOPE_END_MARKER);
  if (startIdx === -1 || endIdx === -1 || endIdx <= startIdx) return null;
  const section = raw.slice(startIdx + PROOF_ENVELOPE_BEGIN_MARKER.length, endIdx);
  const envelope = section
    .split(/\r?\n/)
    .map((line) => (line.startsWith('%') ? line.slice(1) : line))
    .join('')
    .trim();
  return envelope.startsWith(PROOF_ENVELOPE_PREFIX) ? envelope : null;
}

function downloadBlobSafely(fileName: string, bytes: Uint8Array): boolean {
  try {
    const buffer = bytes.slice().buffer;
    const blob = new Blob([buffer], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
    return true;
  } catch {
    return false;
  }
}

function isCancelError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  if (err.name === 'AbortError') return true;
  const msg = err.message.toLowerCase();
  return msg.includes('cancel') || msg.includes('abort');
}

/**
 * Prépare et partage le PDF chiffré via Capacitor Share sur Android ou téléchargement + lien WhatsApp sur le web.
 * NE prétend JAMAIS que le message a été envoyé : laisse l'utilisateur confirmer manuellement dans WhatsApp.
 */
export async function shareEncryptedProofPdfForWhatsApp(params: {
  fileName: string;
  wrapperPdfBytes: Uint8Array;
  whatsAppMessage: string;
  whatsAppUrl: string;
}): Promise<ShareProofOutcome> {
  if (!validatePdfBytes(params.wrapperPdfBytes)) {
    return {
      status: 'error',
      fileName: params.fileName,
      whatsAppUrl: params.whatsAppUrl,
      message: 'Impossible de préparer votre note de paiement pour le moment. Réessayez.',
    };
  }

  if (Capacitor.isNativePlatform()) {
    try {
      const base64 = bytesToBase64(params.wrapperPdfBytes);
      const writeRes = await Filesystem.writeFile({
        path: params.fileName,
        data: base64,
        directory: Directory.Cache,
        recursive: true,
      });
      const uri =
        writeRes.uri ||
        (
          await Filesystem.getUri({
            path: params.fileName,
            directory: Directory.Cache,
          })
        ).uri;

      const can = await Share.canShare();
      if (!can.value || !uri) {
        return {
          status: 'error',
          fileName: params.fileName,
          whatsAppUrl: params.whatsAppUrl,
          message:
            'Le partage Android n’est pas disponible sur cet appareil. Utilisez le bouton WhatsApp Business ci-dessous.',
        };
      }

      await Share.share({
        title: 'Confirmation de paiement BOUTIKA-Pro',
        text: params.whatsAppMessage,
        files: [uri],
        dialogTitle: 'Envoyer ma note de paiement sur WhatsApp Business',
      });

      return {
        status: 'awaiting_user_confirmation',
        fileName: params.fileName,
        whatsAppUrl: params.whatsAppUrl,
        nativeUri: uri,
        message:
          'Votre note de paiement est prête. Choisissez WhatsApp Business, vérifiez le destinataire et confirmez manuellement l’envoi. Vous êtes en attente de validation.',
      };
    } catch (err) {
      if (isCancelError(err)) {
        return {
          status: 'cancelled',
          fileName: params.fileName,
          whatsAppUrl: params.whatsAppUrl,
          message:
            'Envoi annulé. Votre demande reste enregistrée localement : vous pouvez réessayer quand vous voulez.',
        };
      }
      return {
        status: 'error',
        fileName: params.fileName,
        whatsAppUrl: params.whatsAppUrl,
        message:
          'Impossible d’ouvrir le partage Android. Vous pouvez ouvrir WhatsApp Business avec le bouton ci-dessous.',
      };
    }
  }

  // Fallback navigateur Web : téléchargement local + lien WhatsApp Business cliquable (sans window.open)
  const downloaded = downloadBlobSafely(params.fileName, params.wrapperPdfBytes);
  return {
    status: 'awaiting_user_confirmation',
    fileName: params.fileName,
    whatsAppUrl: params.whatsAppUrl,
    downloadedLocally: downloaded,
    message: downloaded
      ? 'Votre note de paiement est prête. Ouvrez WhatsApp Business avec le bouton ci-dessous et confirmez manuellement l’envoi pour attendre votre validation.'
      : 'Votre note de paiement est prête. Ouvrez WhatsApp Business avec le bouton ci-dessous et confirmez manuellement l’envoi pour attendre votre validation.',
  };
}
