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

export function signLifetimeActivationCode({
  installationId,
  privateKeyJwk,
  shopHint,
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

  const payload = {
    v: 1,
    product: 'PRO3000',
    installId: cleanInstallId,
    issuedAt,
    nonce,
    ...(shopHint && String(shopHint).trim() ? { shopHint: String(shopHint).trim().slice(0, 48) } : {}),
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

function loadPrivateKeyJwk(argv) {
  const envJwk = process.env.BOUTIKA_OWNER_PRIVATE_KEY_JWK;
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
        '  node scripts/owner-license-cli.mjs sign --install BTK-INST-... [--shop "Nom boutique"] [--key-file path]',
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

  if (cmd === 'sign') {
    const installId = readArgValue(argv, '--install');
    const shopHint = readArgValue(argv, '--shop') || undefined;
    const privateKeyJwk = loadPrivateKeyJwk(argv);
    const { code, payload } = signLifetimeActivationCode({
      installationId: installId,
      privateKeyJwk,
      shopHint,
    });
    console.log('\n=== CODE D’ACTIVATION INDIVIDUEL BOUTIKA-Pro (3 000 F CFA) ===');
    console.log('Installation :', payload.installId);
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
