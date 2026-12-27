# Configuration Firebase Android et téléphone + PIN

Cette configuration est nécessaire avant de produire un APK de test fonctionnel. Le dépôt contient la configuration Firebase Web, mais le fichier natif Android `android/app/google-services.json` doit provenir de la vraie application Android enregistrée dans Firebase Console.

## 1. Enregistrer l’application Android

Dans le projet Firebase `strong-gearbox-c3bk6` :

1. Ouvrir les paramètres du projet puis ajouter une application Android.
2. Utiliser exactement l’identifiant de package `com.boutika`.
3. Télécharger le fichier `google-services.json`.
4. Placer le fichier dans `android/app/google-services.json` (pas dans `android/` ni dans `src/`).

Ne pas renommer la configuration Web `firebase-applet-config.json` en `google-services.json` : les deux fichiers ont des formats et des identifiants d’application différents.

## 2. Autoriser les connexions

Dans Firebase Authentication > Sign-in method :

- Activer Google.
- Activer Phone.
- Dans la politique de région SMS, autoriser le Burkina Faso (+226) pour les numéros des commerçants.
- Ajouter le domaine Web de production aux domaines autorisés.

Dans les paramètres de l’application Android, enregistrer les empreintes SHA-1 et SHA-256 des clés réellement utilisées pour les builds Debug et Release. Les empreintes peuvent être consultées avec `cd android && ./gradlew signingReport`.

Après l’ajout des empreintes, télécharger à nouveau `google-services.json` pour qu’il contienne les clients OAuth Android correspondants. Le contrôle de build vérifie la présence du client Android et du client OAuth Web.

## 3. Préparer GitHub Actions

Le fichier `android/app/google-services.json` est présent dans la branche de correction et le workflow vérifie son projet, son package Android et ses clients OAuth. Dans ce cas, aucun secret Base64 supplémentaire n'est nécessaire. Si le fichier n'est pas conservé dans le dépôt privé, créer le secret GitHub Actions `GOOGLE_SERVICES_JSON_BASE64` avec son contenu encodé en Base64. Le workflow accepte également les anciens noms `ANDROID_GOOGLE_SERVICES_JSON_B64` et `GOOGLE_SERVICES_JSON_B64`, puis reconstitue le fichier uniquement pendant le build.

Créer la variable GitHub Actions :

- `VITE_API_BASE_URL` : URL HTTPS du backend Cloud Run, sans chemin `/api`.

Le workflow manuel refuse maintenant de compiler l’APK si cette URL ou la configuration Firebase Android est absente ou incohérente.

## 4. Sécuriser le service téléphone + PIN côté serveur

Créer le secret Google Secret Manager `MERCHANT_PIN_PEPPER` avec une valeur aléatoire d’au moins 32 caractères. Ne jamais le préfixer par `VITE_`, ne pas le mettre dans un fichier client et ne pas le transmettre à l’APK.

Le compte de service d’exécution Cloud Run doit disposer :

- de `roles/datastore.user` sur le projet Firestore ;
- de `roles/secretmanager.secretAccessor` sur les secrets utilisés ;
- de `roles/iam.serviceAccountTokenCreator` sur le compte de service qui signe les jetons Firebase personnalisés, afin que `createCustomToken` puisse fonctionner.

Le workflow `.github/workflows/deploy-cloud-run.yml` injecte `MERCHANT_PIN_PEPPER` depuis Secret Manager. Le serveur refuse les opérations téléphone + PIN si le secret ou le stockage Firestore ne sont pas disponibles.

## 5. Contrôle avant compilation

Exécuter depuis la racine :

```bash
node scripts/check-android-firebase-config.mjs
npm ci
npm run lint
npm test
npm run build
npx cap sync android
```

Puis lancer le workflow `Android CI (PR & Checks)` avec `build_android_apk=true`. La compilation Debug est autorisée uniquement après le contrôle Firebase/API.
