import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const readJson = (file) => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
const fail = (message) => {
  console.error(`::error::${message}`);
  process.exit(1);
};

let firebaseConfig;
let appConfig;
let projectAlias;
try {
  firebaseConfig = readJson('firebase.json');
  appConfig = readJson('firebase-applet-config.json');
  projectAlias = readJson('.firebaserc');
} catch {
  fail('firebase.json, firebase-applet-config.json ou .firebaserc est absent ou invalide.');
}

const databaseId = appConfig.firestoreDatabaseId;
const firestoreTargets = Array.isArray(firebaseConfig.firestore)
  ? firebaseConfig.firestore
  : firebaseConfig.firestore ? [firebaseConfig.firestore] : [];
const target = firestoreTargets.find((entry) => entry.database === databaseId);
if (!target) fail(`La base Firestore ${databaseId} n’est pas associée à firestore.rules dans firebase.json.`);
if (typeof target.rules !== 'string' || !fs.existsSync(path.join(root, target.rules))) {
  fail('Le chemin du fichier de règles Firestore configuré est introuvable.');
}
if (projectAlias.projects?.default !== appConfig.projectId) {
  fail('Le projet par défaut de .firebaserc ne correspond pas au projet Firebase Web.');
}

const rules = fs.readFileSync(path.join(root, target.rules), 'utf8');
const requiredContracts = [
  [/rules_version\s*=\s*'2'/, 'Rules version 2'],
  [/function\s+isVerifiedSignedIn/, 'authentification vérifiée'],
  [/request\.auth\.token\.pinVerified\s*==\s*true/, 'claim serveur pinVerified'],
  [/function\s+isActiveBoutiqueOwner/, 'contrôle d’accès boutique active'],
  [/subscriptionStatus\s*==\s*'Actif'/, 'abonnement actif obligatoire'],
  [/accessStatus\s+in\s+\['ESSAI_ACTIF',\s*'ABONNEMENT_ACTIF'\]/, 'état d’accès approuvé obligatoire'],
  [/allow\s+get:\s+if\s+configId\s*==\s*'public'\s*\|\|\s*\(isValidId\(configId\)\s*&&\s*isAdmin\(\)\)/, 'paramètres privés réservés à l’administrateur'],
];
for (const [pattern, label] of requiredContracts) {
  if (!pattern.test(rules)) fail(`Contrat Firestore manquant : ${label}.`);
}

console.log(`Configuration Firebase cohérente : projet ${appConfig.projectId}, base ${databaseId}, règles ${target.rules}.`);
