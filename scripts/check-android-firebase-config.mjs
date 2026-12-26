import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const googleServicesPath = path.join(root, 'android', 'app', 'google-services.json');
const appConfigPath = path.join(root, 'firebase-applet-config.json');
const expectedPackage = 'com.boutika';

function fail(message) {
  console.error(`::error::${message}`);
  process.exit(1);
}

if (!fs.existsSync(googleServicesPath)) {
  fail(
    'android/app/google-services.json absent. Téléchargez la configuration Android du projet Firebase strong-gearbox-c3bk6 (application Android com.boutika), puis placez le fichier à cet emplacement. Ne remplacez pas ce fichier par la configuration Web.',
  );
}

let googleServices;
let appConfig;
try {
  googleServices = JSON.parse(fs.readFileSync(googleServicesPath, 'utf8'));
  appConfig = JSON.parse(fs.readFileSync(appConfigPath, 'utf8'));
} catch {
  fail('Configuration Firebase JSON illisible. Vérifiez google-services.json et firebase-applet-config.json.');
}

const projectId = googleServices?.project_info?.project_id;
if (!projectId || projectId !== appConfig?.projectId) {
  fail(`Le projet Firebase Android (${projectId || 'absent'}) ne correspond pas au projet Web (${appConfig?.projectId || 'absent'}).`);
}

const clients = Array.isArray(googleServices?.client) ? googleServices.client : [];
const androidClient = clients.find((client) =>
  client?.client_info?.android_client_info?.package_name === expectedPackage,
);
if (!androidClient) {
  fail(`Aucun client Android Firebase ne correspond à l’identifiant ${expectedPackage}.`);
}

const appId = androidClient?.client_info?.mobilesdk_app_id;
if (typeof appId !== 'string' || !/^1:\\d+:android:[a-f0-9]+$/i.test(appId)) {
  fail('mobilesdk_app_id Android invalide : enregistrez une vraie application Android dans Firebase Console.');
}

const oauthClients = Array.isArray(androidClient?.oauth_client) ? androidClient.oauth_client : [];
const androidOAuth = oauthClients.some((client) =>
  client?.client_type === 1 &&
  client?.android_info?.package_name === expectedPackage &&
  typeof client?.android_info?.certificate_hash === 'string' &&
  client.android_info.certificate_hash.length > 0,
);
const webOAuth = oauthClients.some((client) => client?.client_type === 3);
if (!androidOAuth || !webOAuth) {
  fail('Configuration OAuth Google incomplète : ajoutez les empreintes SHA-1/SHA-256 des clés Android et vérifiez les clients OAuth Android + Web dans Firebase Console.');
}

console.log(`Configuration Firebase Android valide pour ${expectedPackage} (projet ${projectId}).`);
