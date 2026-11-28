# Procédure de compilation — APK de démonstration BOUTIKA AI

> **Statut :** version **DÉMO uniquement** (`appId: com.boutika.demo`, données fictives locales, aucune connexion Firebase, aucun appel IA distant, aucun paiement réel, aucun `.env` embarqué).
> **Ne pas publier sur Google Play :** cette APK sert uniquement aux tests et entretiens terrain de la Porte 0.

---

## Prérequis techniques vérifiés

- **Node.js** : `>= 22.0.0` (vérifié dans `node_modules/@capacitor/cli/package.json`)
- **Java JDK** : **JDK 21** (vérifié dans `node_modules/@capacitor/android/capacitor/build.gradle` : `JavaVersion.VERSION_21`)
- **Android SDK** : `minSdk 24` (Android 7.0+), `compileSdk 36` / `targetSdk 36` (vérifiés dans `@capacitor/android`)

---

## Option A — Compiler sans installer Android Studio (via GitHub Actions, recommandé si connexion limitée)

Cette méthode utilise les serveurs gratuits de GitHub pour compiler l'APK : vous n'avez à télécharger que l'APK final sur votre PC Windows ou téléphone.

1. Créez un dépôt GitHub **privé** et envoyez-y le code du projet (sans aucun fichier `.env` ; `.gitignore` les exclut déjà).
2. Le workflow `.github/workflows/android-debug.yml` est déjà prêt dans le dépôt et ne contient **aucun secret**.
3. Sur GitHub, ouvrez l'onglet **Actions** → **BOUTIKA AI Démo — Build Android Debug APK** → cliquez sur **Run workflow** (ou poussez sur `main`).
4. Une fois l'exécution terminée (environ 3 à 5 minutes), descendez tout en bas de la page du run et téléchargez l'artefact **`boutika-ai-demo-debug-apk`** contenant **`app-debug.apk`**.

---

## Option B — Compiler sur votre PC Windows (avec Android Studio)

> **Attention données mobiles :** prévoyez environ **1,5 Go à 2,5 Go** de téléchargement total la première fois (Android Studio ~1,1 Go + Android SDK/émulateur facultatif ~500 Mo à 1 Go + Gradle et dépendances Java ~300–500 Mo). Si votre forfait est limité, privilégiez l'**Option A** ou téléchargez en Wi-Fi.

1. **Installer les outils sur Windows :**
   - Installez **Node.js 22 LTS** et **Java JDK 21 (Eclipse Temurin)**.
   - Installez **Android Studio** (pendant l'assistant, gardez *Android SDK Platform 36* et *Android SDK Build-Tools*).
2. **Préparer et synchroniser le projet dans un terminal PowerShell (dans le dossier du projet) :**
   ```powershell
   npm install
   npm run build
   npx cap sync android
   ```
   *(Si le dossier `android/` n'était pas encore présent, exécutez `npx cap add android` avant `npx cap sync android`.)*
3. **Ouvrir dans Android Studio et générer l'APK de débogage :**
   - Ouvrez le dossier **`android/`** dans Android Studio (*File → Open → sélectionnez `android`* ).
   - Attendez la fin de la synchronisation Gradle en bas de l'écran.
   - Dans le menu du haut : **Build → Build Bundle(s) / APK(s) → Build APK(s)**.
4. **Emplacement du fichier produit :**
   - `android\app\build\outputs\apk\debug\app-debug.apk`

---

## Alternative PWABuilder (3 lignes)

**PWABuilder** permet aussi de générer un paquet Android (TWA) si l'application web est déjà déployée publiquement en **HTTPS** avec son manifeste PWA. **Principal inconvénient :** en TWA, l'application dépend du navigateur Chrome et charge son contenu depuis l'URL web (cache service worker), ce qui est moins fiable hors ligne au tout premier lancement sur un téléphone vierge qu'une APK Capacitor qui embarque `dist/` en local.

---

## Installation sur téléphone Android et partage sans Internet

- **Version de TEST uniquement :** `app-debug.apk` est signée avec une clé de débogage automatique. Ne la diffusez pas largement et ne la publiez pas sur Google Play.
- **Autoriser l'installation :** transférez `app-debug.apk` sur le téléphone, appuyez dessus dans le gestionnaire de fichiers → Android demandera d'activer **« Autoriser cette source »** (*Installer des applis inconnues* pour Chrome ou Fichiers).
- **Avertissement Google Play Protect :** Android affiche souvent *« Analyse de sécurité / Application bloquée ou non reconnue »* car l'APK de test n'est pas signée pour le Play Store. Appuyez sur **« Plus de détails » → « Installer quand même »** (ou **« Analyser l'app »** si demandé). Expliquez clairement aux commerçants qu'il s'agit d'une version de démonstration avant la sortie officielle.
- **Partage sans Internet (entre téléphones / PC) :**
  - **Bluetooth** (envoi direct du fichier `app-debug.apk`).
  - **Câble USB** depuis votre PC Windows vers le dossier `Download` du téléphone.
  - **Partage à proximité / Wi-Fi Direct / Xender / Nearby Share** sans consommer de données mobiles.

---

## Recompiler proprement l'APK et mettre à jour sur téléphone

1. **Avant chaque génération d'APK**, exécutez dans l'ordre :
   ```powershell
   npm install
   npm run build
   npx cap sync android
   ```
   *(Le script `npm run build` vérifie automatiquement avec `scripts/check-css-compat.mjs` que le CSS généré ne contient ni `oklch(`, ni `dvh`/`svh`/`lvh`, ni `:has(` incompatibles avec d'anciens moteurs Android WebView.)*
2. **Dans Android Studio (si Option B)** : lancez **Build → Clean Project**, puis **Build → Build Bundle(s) / APK(s) → Build APK(s)**.
3. **Remplacer l'ancienne APK sur le téléphone** :
   - Si Android refuse la mise à jour (*« Application non installée / conflit de signature »*, par exemple entre un build GitHub Actions et un build PC), **désinstallez d'abord l'ancienne version `BOUTIKA AI Démo`** puis installez le nouvel `app-debug.apk`.
   - **Attention — perte des données locales de démo :** la désinstallation efface les modifications enregistrées localement sur le téléphone (`localStorage`, profil propriétaire, ventes ou dépenses saisies pendant les tests) et remet les données fictives de départ.

---

## Signature de production (Porte 3 — documentation uniquement)

**Ne générez aucun keystore maintenant.** En Porte 3 (après « GO MVP » et validation du modèle) :
- Vous générerez un fichier de signature privé (`release.keystore` / `.jks`) localement avec `keytool` ou Android Studio pour signer l'APK/AAB de production (avec un `appId` final distinct de `com.boutika.demo`).
- **Règle de sécurité absolue :** le fichier keystore, son alias et ses mots de passe ne doivent **JAMAIS** être envoyés dans Git, dans le code ou dans une conversation IA.
- **Sauvegarde critique :** copiez le keystore et ses identifiants dans au moins deux sauvegardes hors ligne sûres (clé USB chiffrée + coffre personnel) : si vous perdez ce fichier, Google Play refusera toute mise à jour future de votre application.

---

## Checklist de test sur un vrai téléphone Android (Porte 0)

| Test à réaliser sur appareil physique | Résultat attendu | Fait (Oui / Non) | Observations (modèle tél., taille réelle, bugs) |
| :--- | :--- | :---: | :--- |
| Installation de `app-debug.apk` | S'installe sans erreur après autorisation source inconnue | | |
| Premier lancement en **mode avion** | S'ouvre sans écran blanc, toutes les vues démo répondent | | |
| Navigation complète de la démo | Page publique, inscription démo, tableau de bord, ventes, stocks, assistant, admin | | |
| **Bouton Retour** Android | Revient à l'écran précédent (section → dashboard → accueil) et quitte seulement depuis l'accueil | | |
| Rotation d'écran (portrait / paysage) | Pas de blocage ni d'interface cassée | | |
| Clavier sur les champs de saisie | Le champ tapé reste visible au-dessus du clavier | | |
| Affichage des images | Hero et photos produits `.webp` visibles hors ligne | | |
| Lisibilité en largeur **360 px** | Textes lisibles, pas de chevauchement avec la barre d'état (`#080E1E`) ni débordement horizontal | | |
| Fluidité sur téléphone d'entrée de gamme | Transitions rapides, aucun blocage à la saisie | | |
| **Taille réelle de l'APK** | À relever directement dans les propriétés du fichier `app-debug.apk` (ne pas deviner) | | Taille mesurée : ____ Mo |
| Coupure puis retour de connexion | Bandeau hors ligne visible sur l'assistant IA, reprise automatique au retour Internet | | |
