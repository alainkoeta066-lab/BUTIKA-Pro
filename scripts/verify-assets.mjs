import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const errors = [];

function mustExist(relPath) {
  const abs = path.join(root, relPath);
  if (!fs.existsSync(abs)) {
    errors.push(`Fichier manquant : ${relPath}`);
    return false;
  }
  const stat = fs.statSync(abs);
  if (stat.size <= 0) {
    errors.push(`Fichier vide : ${relPath}`);
    return false;
  }
  return true;
}

// 1. Ressources PWA & polices embarquées dans dist/
const distRequired = [
  'dist/index.html',
  'dist/sw.js',
  'dist/manifest.webmanifest',
  'dist/icon.svg',
  'dist/apple-touch-icon.png',
  'dist/pwa-192x192.png',
  'dist/pwa-512x512.png',
  'dist/pwa-maskable-512x512.png',
  'dist/fonts/plus-jakarta-sans-normal.woff2',
  'dist/fonts/dm-sans-normal.woff2',
  'dist/fonts/jetbrains-mono-normal.woff2',
];
for (const rel of distRequired) {
  mustExist(rel);
}

// 2. Vérifier que les images .webp du catalogue sont bien générées dans dist/assets et précachées dans dist/sw.js
const distAssetsDir = path.join(root, 'dist/assets');
if (fs.existsSync(distAssetsDir)) {
  const assetFiles = fs.readdirSync(distAssetsDir);
  const webpFiles = assetFiles.filter((f) => f.endsWith('.webp'));
  if (webpFiles.length < 4) {
    errors.push(`Attendu au moins 4 images .webp bundlées dans dist/assets/, trouvé ${webpFiles.length}`);
  }
  const swPath = path.join(root, 'dist/sw.js');
  if (fs.existsSync(swPath)) {
    const swText = fs.readFileSync(swPath, 'utf8');
    for (const img of webpFiles) {
      if (!swText.includes(img)) {
        errors.push(`Image ${img} absente du manifeste Workbox dist/sw.js`);
      }
    }
    if (swText.includes('aistudio')) {
      errors.push('Fichiers de travail aistudio détectés dans dist/sw.js');
    }
  }
} else {
  errors.push('Dossier dist/assets manquant après vite build');
}

// 3. Vérifier que public/assets/aistudio ne contient que le QR code officiel Max it et qu'il est bien copié dans dist/
const allowedAiStudioFiles = new Set(['image_3646f2ef.png']);
const publicAiStudioDir = path.join(root, 'public/assets/aistudio');
if (fs.existsSync(publicAiStudioDir)) {
  const entries = fs.readdirSync(publicAiStudioDir);
  const unexpected = entries.filter((name) => !allowedAiStudioFiles.has(name));
  if (unexpected.length > 0) {
    errors.push(`Fichiers résiduels inattendus dans public/assets/aistudio : ${unexpected.join(', ')}`);
  }
}
const officialQrSrc = 'public/assets/aistudio/image_3646f2ef.png';
const officialQrDist = 'dist/assets/aistudio/image_3646f2ef.png';
if (mustExist(officialQrSrc) && mustExist(officialQrDist)) {
  const srcSize = fs.statSync(path.join(root, officialQrSrc)).size;
  const distSize = fs.statSync(path.join(root, officialQrDist)).size;
  const expectedQrSize = 1_237_043;
  if (srcSize !== expectedQrSize) {
    errors.push(`Taille source incorrecte pour le QR code officiel Max it : ${srcSize} octets (attendu : ${expectedQrSize})`);
  }
  if (distSize !== expectedQrSize) {
    errors.push(`Taille incorrecte du QR code Max it dans dist : ${distSize} octets (attendu : ${expectedQrSize})`);
  }
  if (srcSize !== distSize) {
    errors.push(`Taille différente pour le QR code officiel Max it (${srcSize} vs ${distSize} octets)`);
  }
}

// 4. Vérifier les icônes Android, icône adaptive v24 et splash screens
const mipmapDensities = ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi'];
for (const density of mipmapDensities) {
  mustExist(`android/app/src/main/res/mipmap-${density}/ic_launcher.png`);
  mustExist(`android/app/src/main/res/mipmap-${density}/ic_launcher_round.png`);
  mustExist(`android/app/src/main/res/mipmap-${density}/ic_launcher_foreground.png`);
}

const splashDrawables = [
  'drawable/splash.png',
  'drawable-port-mdpi/splash.png',
  'drawable-port-hdpi/splash.png',
  'drawable-port-xhdpi/splash.png',
  'drawable-port-xxhdpi/splash.png',
  'drawable-port-xxxhdpi/splash.png',
  'drawable-land-mdpi/splash.png',
  'drawable-land-hdpi/splash.png',
  'drawable-land-xhdpi/splash.png',
  'drawable-land-xxhdpi/splash.png',
  'drawable-land-xxxhdpi/splash.png',
];
for (const rel of splashDrawables) {
  mustExist(`android/app/src/main/res/${rel}`);
}

mustExist('android/app/src/main/res/drawable-v24/ic_launcher_foreground.xml');
mustExist('android/app/src/main/res/drawable/ic_launcher_background.xml');

// 5. Vérifier AndroidManifest.xml (permissions & compatibilité)
const manifestPath = path.join(root, 'android/app/src/main/AndroidManifest.xml');
if (fs.existsSync(manifestPath)) {
  const manifest = fs.readFileSync(manifestPath, 'utf8');
  if (!manifest.includes('ACCESS_NETWORK_STATE')) {
    errors.push('Permission ACCESS_NETWORK_STATE manquante dans AndroidManifest.xml');
  }
  if (!manifest.includes('android:allowBackup="false"')) {
    errors.push('android:allowBackup="false" attendu dans AndroidManifest.xml');
  }
  if (!manifest.includes('android:usesCleartextTraffic="false"')) {
    errors.push('android:usesCleartextTraffic="false" attendu dans AndroidManifest.xml');
  }
}

if (errors.length > 0) {
  console.error('Échec de vérification des ressources BOUTIKA-GESTION :');
  for (const err of errors) {
    console.error(` - ${err}`);
  }
  process.exit(1);
}

console.log('Vérification des ressources PWA, polices, images .webp et Android réussie.');
