#!/usr/bin/env node
/**
 * Outil propriétaire BOUTIKA-Pro (usage hors APK / serveur uniquement).
 * Permet au propriétaire de :
 *  1. Générer sa paire de clés ECDSA P-256 (keygen)
 *  2. Générer un code d'activation individuel lié à une installation (sign)
 *  3. Vérifier un code côté poste propriétaire (verify)
 *
 * Exemples :
 *   node scripts/owner-license-cli.mjs sign --install BTK-INST-XXXX-YYYY-ZZZZ --shop "Alimentation Faso"
 *   node scripts/owner-license-cli.mjs verify --code "BTK1...." --install BTK-INST-XXXX-YYYY-ZZZZ
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const DEFAULT_PRIVATE_KEY_PATH = path.resolve(
  process.cwd(),
  '.boutika-owner-keys',
  'owner-private-key.jwk.json',
);

function toBase64Url(buf) {
  return Buffer.from(buf)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function fromBase64Url(str) {
  const clean = str.replace(/-/g, '+').replace(/_/g, '/');
  const pad = clean.length % 4 === 0 ? '' : '='.repeat(4 - (clean.length % 4));
  return Buffer.from(clean + pad, 'base64');
}

export function generateOwnerKeyPair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', {
    namedCurve: 'prime256v1',
  });
  return {
    publicKeyJwk: { ...publicKey.export({ format: 'jwk' }), ext: true, key_ops: ['verify'] },
    privateKeyJwk: { ...privateKey.export({ format: 'jwk' }), ext: true, key_ops: ['sign'] },
  };
}

const PROOF_ENVELOPE_PREFIX = 'BTKENC1:';
const PROOF_ENVELOPE_BEGIN_MARKER = '%%BTKENC_BEGIN%%';
const PROOF_ENVELOPE_END_MARKER = '%%BTKENC_END%%';
const PROOF_HKDF_INFO = 'BOUTIKA-PRO-PROOF-PDF-V1';

export function sha256Hex(value) {
  return crypto.createHash('sha256').update(String(value || ''), 'utf8').digest('hex');
}

export function extractEncryptedEnvelopeFromPdfBytes(pdfBytes) {
  const raw = Buffer.from(pdfBytes).toString('latin1');
  const startIdx = raw.indexOf(PROOF_ENVELOPE_BEGIN_MARKER);
  const endIdx = raw.indexOf(PROOF_ENVELOPE_END_MARKER);
  if (startIdx === -1 || endIdx === -1 || endIdx <= startIdx) {
    throw new Error('Enveloppe chiffrée BTKENC1 introuvable dans ce fichier PDF.');
  }
  const section = raw.slice(startIdx + PROOF_ENVELOPE_BEGIN_MARKER.length, endIdx);
  const envelope = section
    .split(/\r?\n/)
    .map((line) => (line.startsWith('%') ? line.slice(1) : line))
    .join('')
    .trim();
  if (!envelope.startsWith(PROOF_ENVELOPE_PREFIX)) {
    throw new Error('Format d’enveloppe chiffrée non reconnu.');
  }
  return envelope;
}

export function decryptProofEnvelope({ envelope, privateKeyJwk }) {
  if (!envelope || !String(envelope).startsWith(PROOF_ENVELOPE_PREFIX)) {
    throw new Error('Préfixe d’enveloppe BTKENC1 manquant.');
  }
  if (!privateKeyJwk || typeof privateKeyJwk !== 'object') {
    throw new Error('Clé privée JWK propriétaire requise pour déchiffrer la preuve.');
  }

  const envelopeJson = Buffer.from(
    String(envelope).slice(PROOF_ENVELOPE_PREFIX.length),
    'base64',
  ).toString('utf8');
  const parsed = JSON.parse(envelopeJson);
  if (parsed.v !== 1 || parsed.alg !== 'ECDH-P256+HKDF-SHA256+AES-256-GCM') {
    throw new Error('Algorithme de chiffrement non pris en charge.');
  }

  const ownerPrivKey = crypto.createPrivateKey({ key: privateKeyJwk, format: 'jwk' });
  const epkPubKey = crypto.createPublicKey({ key: parsed.epk, format: 'jwk' });

  const sharedSecret = crypto.diffieHellman({
    privateKey: ownerPrivKey,
    publicKey: epkPubKey,
  });

  const salt = Buffer.from(parsed.salt, 'base64');
  const iv = Buffer.from(parsed.iv, 'base64');
  const ctWithTag = Buffer.from(parsed.ct, 'base64');
  if (ctWithTag.length < 17) {
    throw new Error('Contenu chiffré corrompu.');
  }
  const tag = ctWithTag.subarray(ctWithTag.length - 16);
  const ciphertext = ctWithTag.subarray(0, ctWithTag.length - 16);

  const aesKey = Buffer.from(
    crypto.hkdfSync('sha256', sharedSecret, salt, Buffer.from(PROOF_HKDF_INFO, 'utf8'), 32),
  );

  const decipher = crypto.createDecipheriv('aes-256-gcm', aesKey, iv);
  decipher.setAuthTag(tag);
  const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  const payload = JSON.parse(plaintext);

  return {
    metadata: payload.metadata,
    innerPdfBytes: Buffer.from(payload.innerPdfBase64, 'base64'),
    ...(payload.pdfOpenPassword ? { pdfOpenPassword: String(payload.pdfOpenPassword) } : {}),
  };
}

export function decryptProofPdfBytes({ pdfBytes, privateKeyJwk }) {
  const envelope = extractEncryptedEnvelopeFromPdfBytes(pdfBytes);
  return decryptProofEnvelope({ envelope, privateKeyJwk });
}

/**
 * @param {{
 *   installationId: string;
 *   privateKeyJwk: JsonWebKey;
 *   shopHint?: string;
 *   boutiqueId?: string;
 *   requestId?: string;
 *   requestCode?: string;
 *   requestCodeHash?: string;
 *   issuedAt?: string;
 *   nonce?: string;
 * }} params
 */
export function signLifetimeActivationCode({
  installationId,
  privateKeyJwk,
  shopHint = undefined,
  boutiqueId = undefined,
  requestId = undefined,
  requestCode = undefined,
  requestCodeHash = undefined,
  issuedAt = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
  nonce = crypto.randomBytes(6).toString('hex').toUpperCase(),
}) {
  const cleanInstallId = String(installationId || '').trim();
  if (!cleanInstallId) {
    throw new Error('installationId requis pour générer un code d’activation individuel.');
  }
  if (!privateKeyJwk || typeof privateKeyJwk !== 'object') {
    throw new Error('Clé privée JWK propriétaire requise.');
  }

  const resolvedHash = requestCodeHash
    ? String(requestCodeHash).trim().toLowerCase()
    : requestCode
      ? sha256Hex(String(requestCode).trim())
      : null;

  const isV2 = Boolean(boutiqueId && requestId && resolvedHash);

  const payload = isV2
    ? {
        v: 2,
        product: 'PRO3000',
        installId: cleanInstallId,
        boutiqueId: String(boutiqueId).trim(),
        requestId: String(requestId).trim(),
        requestCodeHash: resolvedHash,
        issuedAt,
        nonce,
        ...(shopHint && String(shopHint).trim()
          ? { shopHint: String(shopHint).trim().slice(0, 48) }
          : {}),
      }
    : {
        v: 1,
        product: 'PRO3000',
        installId: cleanInstallId,
        issuedAt,
        nonce,
        ...(shopHint && String(shopHint).trim()
          ? { shopHint: String(shopHint).trim().slice(0, 48) }
          : {}),
      };

  const signingInput = `BTK1.${toBase64Url(Buffer.from(JSON.stringify(payload), 'utf8'))}`;
  const keyObj = crypto.createPrivateKey({ key: privateKeyJwk, format: 'jwk' });
  const signature = crypto.sign('sha256', Buffer.from(signingInput, 'utf8'), {
    key: keyObj,
    dsaEncoding: 'ieee-p1363',
  });

  return {
    code: `${signingInput}.${toBase64Url(signature)}`,
    payload,
  };
}

export function verifyActivationCodeWithPublicKey({ code, expectedInstallationId, publicKeyJwk }) {
  const parts = String(code || '').replace(/\s+/g, '').split('.');
  if (parts.length !== 3 || parts[0] !== 'BTK1') {
    return { ok: false, reason: 'FORMAT_INVALID' };
  }
  const payload = JSON.parse(fromBase64Url(parts[1]).toString('utf8'));
  if (payload.installId !== expectedInstallationId) {
    return { ok: false, reason: 'WRONG_INSTALLATION' };
  }
  const pubKeyObj = crypto.createPublicKey({ key: publicKeyJwk, format: 'jwk' });
  const valid = crypto.verify(
    'sha256',
    Buffer.from(`${parts[0]}.${parts[1]}`, 'utf8'),
    { key: pubKeyObj, dsaEncoding: 'ieee-p1363' },
    fromBase64Url(parts[2]),
  );
  return valid ? { ok: true, payload } : { ok: false, reason: 'INVALID_SIGNATURE' };
}

function readArgValue(argv, flag) {
  const idx = argv.indexOf(flag);
  if (idx === -1 || idx + 1 >= argv.length) return null;
  return argv[idx + 1];
}

function loadPrivateKeyJwk(argv, envName = 'BOUTIKA_OWNER_PRIVATE_KEY_JWK') {
  const envJwk = process.env[envName] || process.env.BOUTIKA_OWNER_PRIVATE_KEY_JWK;
  if (envJwk && envJwk.trim()) {
    return JSON.parse(envJwk);
  }
  const keyFile = readArgValue(argv, '--key-file') || DEFAULT_PRIVATE_KEY_PATH;
  if (!fs.existsSync(keyFile)) {
    throw new Error(`Fichier de clé privée introuvable : ${keyFile}`);
  }
  return JSON.parse(fs.readFileSync(keyFile, 'utf8'));
}

async function runCli() {
  const argv = process.argv.slice(2);
  const cmd = argv[0];

  if (!cmd || cmd === '--help' || cmd === '-h') {
    console.log(
      [
        'BOUTIKA-Pro Owner License CLI',
        'Usage:',
        '  node scripts/owner-license-cli.mjs keygen [--out-dir .boutika-owner-keys]',
        '  node scripts/owner-license-cli.mjs proof-keygen [--out-dir .boutika-owner-keys]',
        '  node scripts/owner-license-cli.mjs decrypt-proof --file preuve-boutika-ARQ-....pdf [--key-file path] [--out-pdf decrypted.pdf]',
        '  node scripts/owner-license-cli.mjs sign --install BTK-INST-... [--boutique BTK-...] [--request-id ARQ-...] [--request-code CODE] [--shop "Nom boutique"] [--key-file path]',
        '  node scripts/owner-license-cli.mjs verify --code BTK1... --install BTK-INST-...',
      ].join('\n'),
    );
    return;
  }

  if (cmd === 'keygen') {
    const outDir = path.resolve(process.cwd(), readArgValue(argv, '--out-dir') || '.boutika-owner-keys');
    fs.mkdirSync(outDir, { recursive: true });
    const { publicKeyJwk, privateKeyJwk } = generateOwnerKeyPair();
    fs.writeFileSync(path.join(outDir, 'owner-private-key.jwk.json'), JSON.stringify(privateKeyJwk, null, 2));
    fs.writeFileSync(path.join(outDir, 'owner-public-key.jwk.json'), JSON.stringify(publicKeyJwk, null, 2));
    console.log('Paire de clés ECDSA P-256 générée dans:', outDir);
    console.log('Clé publique à copier dans src/utils/lifetimeLicensePublicKey.ts :');
    console.log(JSON.stringify(publicKeyJwk, null, 2));
    return;
  }

  if (cmd === 'proof-keygen') {
    const outDir = path.resolve(process.cwd(), readArgValue(argv, '--out-dir') || '.boutika-owner-keys');
    fs.mkdirSync(outDir, { recursive: true });
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const publicKeyJwk = { ...publicKey.export({ format: 'jwk' }), ext: true };
    const privateKeyJwk = { ...privateKey.export({ format: 'jwk' }), ext: true };
    fs.writeFileSync(path.join(outDir, 'owner-proof-private-key.jwk.json'), JSON.stringify(privateKeyJwk, null, 2));
    fs.writeFileSync(path.join(outDir, 'owner-proof-public-key.jwk.json'), JSON.stringify(publicKeyJwk, null, 2));
    console.log('Paire de clés de chiffrement ECDH P-256 générée dans:', outDir);
    console.log('Clé publique à copier dans OWNER_PROOF_ENCRYPTION_PUBLIC_KEY_JWK (src/utils/lifetimeLicensePublicKey.ts) :');
    console.log(JSON.stringify(publicKeyJwk, null, 2));
    return;
  }

  if (cmd === 'decrypt-proof') {
    const filePath = readArgValue(argv, '--file');
    if (!filePath || !fs.existsSync(filePath)) {
      throw new Error(`Fichier PDF de preuve introuvable : ${filePath || '(non spécifié)'}`);
    }
    const privateKeyJwk = loadPrivateKeyJwk(argv, 'BOUTIKA_OWNER_PROOF_PRIVATE_KEY_JWK');
    const pdfBytes = fs.readFileSync(filePath);
    const { metadata, innerPdfBytes, pdfOpenPassword } = decryptProofPdfBytes({
      pdfBytes,
      privateKeyJwk,
    });

    const outPdf =
      readArgValue(argv, '--out-pdf') ||
      path.resolve(process.cwd(), `preuve-dechiffree-${metadata.requestId}.pdf`);
    fs.writeFileSync(outPdf, innerPdfBytes);

    console.log('\n=== PREUVE DE PAIEMENT BOUTIKA-Pro DÉCHIFFRÉE ===');
    console.log('Commerçant       :', metadata.merchantName, '| Tél :', metadata.merchantPhone);
    console.log('Photo identité   :', metadata.hasIdentityPhoto ? 'Oui' : 'Non');
    console.log('Boutique         :', metadata.boutiqueName, `(${metadata.boutiqueCity})`);
    console.log('ID Boutique      :', metadata.boutiqueId);
    console.log('ID Installation  :', metadata.installationId);
    console.log('Montant          :', metadata.amountFCFA, 'F CFA');
    console.log('Moyen paiement   :', metadata.paymentMethod);
    console.log('Référence / ID   :', metadata.transactionReference);
    console.log('Date déclaration :', metadata.declaredAt);
    console.log('ID Demande       :', metadata.requestId);
    console.log('Empreinte SHA256 :', metadata.requestCodeHash);
    if (pdfOpenPassword) {
      console.log('Mot de passe PDF :', pdfOpenPassword);
    }
    console.log('PDF tabulaire    :', outPdf);
    console.log('\n====================================================================');
    console.log('CODE D’ACTIVATION PERSONNEL (à renvoyer sur WhatsApp Business) :');
    console.log('  ' + metadata.requestCode);
    console.log('====================================================================');
    console.log('\nOption alternative (code signé ECDSA P-256 BTK1.) :');
    console.log(
      `node scripts/owner-license-cli.mjs sign --install "${metadata.installationId}" --boutique "${metadata.boutiqueId}" --request-id "${metadata.requestId}" --request-code "${metadata.requestCode}" --shop "${metadata.boutiqueName}"\n`,
    );
    return;
  }

  if (cmd === 'sign') {
    const installId = readArgValue(argv, '--install');
    const shopHint = readArgValue(argv, '--shop') || undefined;
    const boutiqueId = readArgValue(argv, '--boutique') || undefined;
    const requestId = readArgValue(argv, '--request-id') || undefined;
    const requestCode = readArgValue(argv, '--request-code') || undefined;
    const requestCodeHash = readArgValue(argv, '--request-code-hash') || undefined;
    const privateKeyJwk = loadPrivateKeyJwk(argv);
    const { code, payload } = signLifetimeActivationCode({
      installationId: installId,
      privateKeyJwk,
      shopHint,
      boutiqueId,
      requestId,
      requestCode,
      requestCodeHash,
    });
    console.log('\n=== CODE D’ACTIVATION INDIVIDUEL BOUTIKA-Pro (3 000 F CFA) ===');
    console.log('Version      :', `v${payload.v}`);
    console.log('Installation :', payload.installId);
    if (payload.boutiqueId) console.log('Boutique ID  :', payload.boutiqueId);
    if (payload.requestId) console.log('Demande ID   :', payload.requestId);
    if (payload.shopHint) console.log('Boutique     :', payload.shopHint);
    console.log('Émis le      :', payload.issuedAt);
    console.log('Code         :\n' + code + '\n');
    return;
  }

  if (cmd === 'verify') {
    const code = readArgValue(argv, '--code');
    const installId = readArgValue(argv, '--install');
    const pubPath =
      readArgValue(argv, '--pub-file') ||
      path.resolve(process.cwd(), '.boutika-owner-keys', 'owner-public-key.jwk.json');
    const publicKeyJwk = JSON.parse(fs.readFileSync(pubPath, 'utf8'));
    const res = verifyActivationCodeWithPublicKey({
      code,
      expectedInstallationId: installId,
      publicKeyJwk,
    });
    console.log(JSON.stringify(res, null, 2));
    if (!res.ok) process.exitCode = 1;
    return;
  }

  throw new Error(`Commande inconnue: ${cmd}`);
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  runCli().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  });
}
