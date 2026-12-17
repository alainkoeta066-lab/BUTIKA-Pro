# Architecture cible Windows (`.exe`) — BOUTIKA-GESTION

Ce document définit la trajectoire technique propre pour distribuer **BOUTIKA-GESTION** comme véritable application Windows de bureau (`.exe` / `.msi`), tout en conservant **100 % du code métier React / TypeScript / Vite existant** et sans maintenir deux bases de code parallèles.

> **État actuel :** le projet cible déjà le Web/PWA, Node/Express (`server.ts`) et Android (`Capacitor 8`). Les abstractions multiplateformes sont prêtes (`src/utils/platformRuntime.ts`, `dist/` autonome avec polices `.woff2` locales et images `.webp` bundlées). Aucun binaire `.exe` partiel n'a été généré prématurément dans ce dépôt.

---

## 1. Comparatif des options Windows `.exe`

| Critère | **Tauri 2 (Recommandé)** | Electron | PWA installée (Edge / Chrome) |
| :--- | :--- | :--- | :--- |
| Taille de l'installateur `.exe` | **~8–15 Mo** (WebView2 système) | ~90–140 Mo (Chromium embarqué) | ~0 Mo (raccourci navigateur) |
| Empreinte RAM au repos | **~50–90 Mo** (adapté PC 4 Go RAM) | ~200–350 Mo | ~150–250 Mo |
| Moteur Web | Microsoft Edge WebView2 (natif Windows 10/11) | Chromium figé | Navigateur installé |
| Installateur Windows | NSIS `.exe` + `.msi` natifs | NSIS `.exe` | Dépend du navigateur |
| Accès système & `.boutika` | Natif via Rust (sauvegarde dossier local, association fichier `.boutika`, impression ticket) | Natif via Node preload IPC | Sandbox navigateur |
| Sécurité / Isolation | Sandbox strict + IPC typé (`tauri-plugin-store` / SQLite) | `contextIsolation: true` requis | Origine HTTPS uniquement |

**Recommandation retenue : Tauri 2 (`src-tauri/` isolé)** à côté du code web existant (`src/` + `dist/`), car les PC de commerçants disposent souvent de 4 Go de RAM et d'une connexion limitée pour télécharger l'installateur.

---

## 2. Frontière d'architecture & réutilisation du code existant

1. **Couche UI & logique métier partagée (`src/`)** :
   - Aucune duplication des vues (`MerchantShell`, `BoutikaSalesView`, `BoutikaProductsView`, `AuthAndBillingFlow`, etc.), ni des calculs (`bilan.ts`, `credits.ts`, `pricing.ts`, `encryptedBackup.ts`).
   - La détection d'environnement passe par `src/utils/platformRuntime.ts` (`detectPlatformRuntime()` → `'android-capacitor' | 'desktop-tauri' | 'desktop-electron' | 'pwa-standalone' | 'web-browser'`) et **jamais** par un simple User-Agent.
2. **Stockage local & parité hors ligne** :
   - `localShopDatabase.ts` (IndexedDB + schémas versionnés) et les sauvegardes chiffrées **`.boutika`** (AES-GCM + PBKDF2) fonctionnent nativement dans WebView2 sans modification.
   - En phase d'empaquetage Tauri 2, un adaptateur optionnel (`src/services/desktopStorageBridge.ts`) pourra synchroniser automatiquement une copie locale chiffrée dans `%APPDATA%\BOUTIKA-GESTION\backups\` et associer l'extension `.boutika` au double-clic Windows.
3. **Authentification sur Windows `.exe`** :
   - Le parcours **Compte téléphone + Code PIN** reste 100 % hors ligne sur PC.
   - Pour **Continuer avec Google** dans un `.exe` bureau : ne pas utiliser le flux Android Capacitor ; ouvrir soit une fenêtre OAuth système (`loopback` `http://127.0.0.1:<port>/callback` vers Firebase Auth / `signInWithCredential`), soit l'origine HTTPS autorisée sur Firebase Console.
4. **Mises à jour & signature Windows** :
   - Utiliser **Tauri Updater** signé par clé Ed25519 + signature Authenticode du `.exe` (évite l'alerte Microsoft Defender SmartScreen *« Éditeur inconnu »*).
   - Les données commerçants dans `%APPDATA%` / WebView2 UserDataFolder doivent rester **hors du répertoire d'installation** (`Program Files`) pour survivre aux mises à jour et fonctionner sans droits administrateur.
5. **Réseau & pare-feu Windows** :
   - Tous les appels API (`VITE_API_BASE_URL`), Firebase Firestore et Gemini passent exclusivement en **HTTPS port 443** (jamais de HTTP en clair ni d'ouverture de port serveur local sur la machine du commerçant).
   - Le CSP Tauri (`tauri.conf.json`) autorisera uniquement `'self'`, le domaine HTTPS `VITE_API_BASE_URL` et les endpoints Firebase/Google requis.

---

## 3. Étapes futures d'implémentation (hors périmètre immédiat)

1. Initialiser `src-tauri/` (`npx @tauri-apps/cli init`) en pointant `frontendDist` vers `../dist` et `beforeBuildCommand` vers `npm run build`.
2. Ajouter un workflow GitHub Actions dédié `.github/workflows/windows-exe.yml` sur runner `windows-latest` produisant le setup NSIS `.exe`.
3. Tester sur Windows 10 (1809+) et Windows 11 : mode hors ligne, création compte `+226` + PIN, export/import `.boutika`, impression PDF A4/ticket et mise à jour sans perte de données.

---

## 4. Compatibilité du transfert direct hors ligne (`Android <-> Windows .exe`)

Le module de transfert direct (`src/utils/directTransferProtocol.ts` + `src/services/directTransferTransport.ts`) sépare strictement le protocole métier du transport physique afin d'assurer les échanges **`Android <-> Android`**, **`Android <-> Windows`**, **`Windows <-> Android`** et **`Windows <-> Windows`** :

1. **Enveloppe & snapshot versionnés partagés** :
   - Format `boutika-direct-transfer` (`formatVersion: 2`, compatible avec les sauvegardes `.boutika` `ENCRYPTED_BACKUP_VERSION = 2`), contenant `boutiqueId`, produits, mouvements de stock, ventes, commandes, clients, crédits, dépenses, mémoire boutique et vérifications SHA-256 / intégrité relationnelle.
   - Aucun hash PIN, sel, ni jeton Firebase/Google OAuth n'est jamais inclus dans le transfert.
2. **Adaptateur transport Tauri Windows (`.exe`) futur** :
   - Sous Tauri 2, il suffira d'implémenter l'interface `DirectTransferTransportAdapter` via commandes IPC Rust (`mdns-sd` sur `_boutika._tcp.` + socket TCP local chiffré de bout en bout en **AES-256-GCM** avec code temporaire + QR code).
   - En cas d'absence de réseau Wi-Fi local commun entre un téléphone Android et un PC Windows, l'export/import chiffré **`.boutika`** reste immédiatement utilisable par câble USB ou clé USB sans aucune connexion Internet.
