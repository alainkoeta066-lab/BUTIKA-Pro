# Procédure de compilation Android — BOUTIKA-GESTION (`com.boutika`)

> **Application :** **BOUTIKA-GESTION** (`appId: com.boutika`, Firebase `strong-gearbox-c3bk6`).
> Modes pris en charge : **Compte Google Cloud** (Firestore + Auth natif Google Sign-In) et **Compte téléphone local (+ PIN)** (100 % hors ligne sur l'appareil avec sauvegarde chiffrée `.boutika`).

---

## Prérequis techniques vérifiés

- **Node.js** : `>= 22.12.0` (`package.json`)
- **Java JDK** : **JDK 21** (Temurin) requis par Capacitor 8 / Android Gradle Plugin 8.13.0 (`android/gradle/wrapper/gradle-wrapper.properties` → Gradle `8.14.3`).
- **Android SDK** : `minSdkVersion = 24` (Android 7.0+), `compileSdkVersion = 36`, `targetSdkVersion = 36` (`android/variables.gradle`).

---

## Option A — Compiler via GitHub Actions (recommandé)

Les workflows CI signent `app-debug.apk` et `app-release.apk` avec le **même keystore fixe** pour éviter l'erreur Android *« Le package est en conflit avec la version existante »* lors des mises à jour.

1. Configurez les secrets GitHub dans **Settings → Secrets and variables → Actions** :
   - `ANDROID_KEYSTORE_BASE64`
   - `ANDROID_KEYSTORE_PASSWORD`
   - `ANDROID_KEY_ALIAS`
   - `ANDROID_KEY_PASSWORD`
   - Optionnel : `GOOGLE_SERVICES_JSON_BASE64` si vous surchargez `android/app/google-services.json` hors dépôt.
   - Variable d'environnement `VITE_API_BASE_URL` (URL publique HTTPS de votre backend Node.js/Express).
2. **Empreinte SHA-1 Google Sign-In obligatoire** :
   - L'empreinte **SHA-1** du certificat de `ANDROID_KEYSTORE_BASE64` doit être enregistrée dans **Firebase Console → Paramètres du projet → Votre application Android (`com.boutika`)**, et `android/app/google-services.json` doit contenir le client OAuth Android correspondant (`client_type: 1`) ainsi que le Web client (`client_type: 3`). Sinon, Google Sign-In natif renverra `DEVELOPER_ERROR (10)` sur téléphone.
3. Déclenchez **BOUTIKA-GESTION — Build Android Debug APK** (ou **Build Android Release APK (Signé)**) depuis l'onglet **Actions**.
4. Téléchargez l'artefact produit et relevez la taille exacte mesurée dans le log du workflow.

---

## Option B — Compiler sur PC Windows avec Android Studio

1. Installez **Node.js 22 LTS**, **Java JDK 21 (Eclipse Temurin)** et **Android Studio** (SDK Platform 36 + Build-Tools).
2. Exécutez dans le dossier du projet :
   ```powershell
   npm ci
   npm test
   npm run build
   node scripts/verify-assets.mjs
   npx cap sync android
   ```
   - `npm run build` compile `dist/` avec Vite + Workbox PWA et exécute `scripts/check-css-compat.mjs` (vérifie l'absence de syntaxe CSS incompatible Android 7–10 : `@layer`, `oklch(`, `dvh`/`svh`/`lvh`, `:has(`).
   - `node scripts/verify-assets.mjs` vérifie la présence des polices embarquées `.woff2`, des icônes PWA/Android, des images `.webp` précachées dans `dist/sw.js` et du manifeste Android.
3. Pour générer l'APK signé en ligne de commande (après avoir défini `ANDROID_KEYSTORE_FILE`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`) :
   ```powershell
   cd android
   .\gradlew assembleRelease
   ```
   Fichier produit : `android\app\build\outputs\apk\release\app-release.apk`.

---

## Règles de sécurité keystore & données commerçants

- Ne commitez **jamais** de fichier `.jks` / `.keystore`, de mot de passe keystore ni de secret `.env` dans Git.
- Conservez au moins deux sauvegardes hors ligne du keystore de production : la perte du keystore empêche toute mise à jour ultérieure des téléphones déjà installés.
- Pour la distribution hors Play Store (Bluetooth, USB, Share), signez toujours avec le keystore fixe et incrémentez `versionCode` (`ANDROID_VERSION_CODE` ou `android/app/build.gradle`) afin de préserver les données locales IndexedDB / SQLite des commerçants lors de la mise à jour.

---

## Checklist de test sur appareil Android physique

| Vérification terrain | Résultat attendu |
| :--- | :--- |
| Installation de l'APK sur Android 7.0+ / récent | Installation sans conflit de signature, icône BOUTIKA-GESTION `#17324D` visible |
| Premier lancement en **mode avion** | Splash `#17324D` puis page d'accueil sans écran blanc, polices et images `.webp` visibles |
| Parcours **Compte téléphone (+226 + PIN)** | Création, verrouillage, déverrouillage et sauvegarde `.boutika` 100 % fonctionnels hors ligne |
| Parcours **Continuer avec Google** | Sélecteur natif Google Play Services sur APK, création et synchronisation Cloud Firestore |
| Bouton **Retour Android** | Navigation arrière dans l'application, proposition de verrouillage avant sortie |
| Largeur **320 px / 360 px** & clavier virtuel | Aucun débordement horizontal, boutons tactiles >= 44 px, champs visibles au-dessus du clavier |
| **Taille réelle de l'APK** | Mesurée sur l'artefact compilé (`ls -lh` / propriétés Android) |
