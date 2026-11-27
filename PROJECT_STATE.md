# PROJECT_STATE — BOUTIKA AI

Dernière mise à jour : 2026-11-26

## Décisions validées
- **Positionnement produit** : GCom (PWA offline-first existante : IndexedDB, PIN, rôles propriétaire/employé) reste la base de gestion classique ; **BOUTIKA AI** est la couche d'intelligence artificielle connectée construite par-dessus (pas de troisième produit créé de zéro sans accord explicite).
- **Architecture hybride** : gestion commerciale classique fonctionnelle **hors ligne** (synchronisation différée) ; assistant IA utilisable **uniquement avec Internet**.
- **Isolation & traçabilité** : séparation stricte des données par `boutiqueId` ; aucune modification de données commerciales sans confirmation explicite du commerçant ; opérations tracées.
- **Fiabilité des calculs IA** : pour toute question chiffrée, appel de fonctions prédéfinies (pas de base vectorielle en V1) ; aucun chiffre inventé ; affichage de la date/heure de mise à jour des données ; opérations structurées sans consommation de crédit IA.
- **Modèle commercial** : abonnement obligatoire en production + mode démo sur boutique fictive ; essai gratuit désactivé par défaut (interrupteur administrateur) ; validation manuelle au démarrage (vérification dans le compte marchand, jamais par simple capture d'écran) puis agrégateur avec webhook serveur ; rappels manuels Mobile Money (`J-7`, `J-3`, `J-1` + période de grâce) ; données conservées après expiration.
- **Ergonomie & budgets cibles** : saisie d'une vente en moins de 10 secondes, français simple sans jargon, smartphone Android d'entrée de gamme à Ouahigouya / Burkina Faso, tests en largeur **360 px**, images WebP < 100 Ko, aucune ressource externe bloquante.
- **Périmètre P0 validé** : authentification (et récupération de PIN/compte), boutique, produits, stock, ventes, dépenses, dettes clients, tableau de bord, abonnement, administration de base, export (CSV/PDF) et sauvegarde/restauration des données.
- **Interface Phase 1 validée** : `src/components/boutika/` conservée et non remplacée.
- **Plan par portes strict** : Porte 0 (terrain, sans code) → Porte 1 (nettoyage sans effet visuel) → Porte 2 (synthèse + modèle économique chiffré) → Porte 3 (MVP uniquement sur « GO MVP ») → Porte 4 (pilote payant ≤ 10 commerçants).

## État du code
- **Interface active (démonstration locale)** : `src/App.tsx` et `src/components/boutika/*` (page publique, inscription/abonnement démo, tableau de bord, bilans Jour/Mois/Année + partage WhatsApp manuel, bouton d'accès rapide flottant, assistant IA spécialisé commerce avec intention bilan et mémoire, produits, stock, ventes, commandes/clients/dépenses, rapports, paramètres avec bilan automatique simulé et remise à zéro démo, console administrateur).
- **Données** : états React initialisés depuis `src/data/boutikaSeed.ts` avec sauvegarde locale sécurisée (`boutika-demo-state-v1` via `safeStorage.ts`, différée 500 ms, réinitialisable) pour ne pas perdre la démonstration au rechargement ; aucune base distante ni synchronisation cloud en démo.
- **Limites explicites de la démo WhatsApp** : seul l'ouverture manuelle via lien `https://wa.me/...` fonctionne ; l'envoi automatique programmé dans l'application est **simulé** (aperçu + bannière + journal local). Un envoi automatique réel appli fermée reste pour la **Porte 3** (serveur + API WhatsApp Business de Meta, voir `docs/WHATSAPP_AUTO.md`).
- **Fonctionnalités réelles actuellement actives** : build Vite, vérification TypeScript (`tsc --noEmit`), suite de tests Vitest (`npm test` sur `bilan.ts`, `whatsapp.ts`, `digestSchedule.ts`, `bilanRequest.ts`, `safeStorage.ts`), PWA installable hors navigateur natif (`vite-plugin-pwa`, désactivée dans Capacitor natif), détection réseau en ligne/hors ligne + simulateur de test, optimisation des 4 images actives en WebP (< 60 Ko chacune, 115 Ko au total), polices WOFF2 locales dans `public/fonts/` (120 Ko au total, aucun appel Google Fonts externe), projet Capacitor Android de démonstration (`appId: com.boutika.demo`, `appName: BOUTIKA AI Démo`).
- **Nettoyage Comptoir (Porte 1 terminée)** : suppression des 19 anciens fichiers UI/services/types/images *Comptoir* + suppression des 4 reliquats Firebase/sécurité *Comptoir* (`src/firebase.ts`, `firestore.rules`, `firebase-blueprint.json`, `security_spec.md`). `firebase-applet-config.json` et les dépendances `package.json` sont conservés (`esbuild` passé à `^0.28.0` pour compatibilité `npm install` avec Vite 8 ; `__dirname` remplacé par `import.meta.dirname` dans `vite.config.ts`).
- **Exception APK de démonstration (Porte 0, sans ajout de fonctionnalité)** : ajout de `@capacitor/core`, `@capacitor/cli`, `@capacitor/android` (`8.6.3`), `@capacitor/app` (`8.1.2`), `@capacitor/status-bar` (`8.0.4`), `@capacitor/splash-screen` (`8.0.2`), `capacitor.config.ts`, dossier `android/` (`adjustResize`, icônes et splash `#080E1E`, bouton Retour Android géré dans `src/App.tsx` + `MerchantShell.tsx`), workflow `.github/workflows/android-debug.yml` et guide `docs/BUILD_APK.md`. Prérequis vérifiés dans le dépôt : Node `>= 22.0.0` et Java `JDK 21` (`build.gradle` Capacitor 8). Compilation Gradle/APK et exécution téléphone : **NON TESTÉ** (pas de SDK Android ni Java dans l'environnement).
- **Règles de sécurité (Porte 3)** : les règles de sécurité Firestore et l'authentification devront être réécrites entièrement pour le modèle **Boutika** (abonnement actif, rôle administrateur par claims, isolation stricte par `boutiqueId`) en Porte 3.
- **Absents du MVP à construire en Porte 3** : module dettes et crédits clients, persistance locale IndexedDB + file de synchronisation, saisie vente < 10 s dédiée, export CSV/PDF + sauvegarde/restauration, récupération PIN/compte, règles Firestore/Auth Boutika, validation manuelle des abonnements, proxy serveur IA (`express` + `@google/genai`), agrégateur de paiement, envoi automatique WhatsApp réel côté serveur (`docs/WHATSAPP_AUTO.md`), APK de production (nouvel `appId` distinct de `com.boutika.demo` et keystore généré par le développeur uniquement).

## Porte en cours
- **Porte 1 (Nettoyage)** : **CLÔTURÉE** (Corrections 1 à 3 exécutées et vérifiées).
- **Porte 0 (Terrain — en cours, sans code produit)** :
  - **Exception autorisée en cours** : préparation du projet Capacitor APK de DÉMONSTRATION (`com.boutika.demo`) pour montrer l'interface actuelle hors ligne sur téléphone pendant les entretiens (sans Firebase, sans IA réelle, sans paiement, sans `.env`). Ne débloque pas la Porte 3.
  - **Échantillon limité à Ouahigouya** : les 15 entretiens se feront à Ouahigouya seulement ; les résultats ne sont valables que pour cette ville, pas pour tout le Burkina Faso.
  - **Critère Go / No-Go (seuils actuels)** : ≥ 5 « OUI FERME » de prépaiement sur 15, ≥ 8 problèmes similaires sur 15, ≥ 10 smartphones Android sur 15.
  - **Définition d'un « OUI FERME » de prépaiement** : un paiement effectué, ou un engagement écrit et daté. Les phrases comme « c'est bien » ou « je prendrais peut-être » NE COMPTENT PAS.
  - **Plan B si le Go n'est pas atteint (options « à décider » ensemble, non tranchées)** :
    1. Rester sur GCom sans IA *(à décider)*.
    2. Changer de cible *(à décider)*.
    3. Changer de modèle *(à décider)*.

## Résultats de terrain
*(Vide — aucune donnée inventée ; chaque retour d'entretien sera consigné ici exactement tel que rapporté.)*

## Questions ouvertes
1. Validation finale du critère **Go / No-Go** pour la Porte 0 (5 oui fermes sur 15 à Ouahigouya, 8 problèmes similaires, 10 Android).
2. Décision après audit sur la conservation ou non des ajouts faits sur l'assistant (`aiMemoryArchitecture.ts`, `AssistantAiView.tsx`, action `add_expense`).
3. À découvrir sur le terrain (Ouahigouya uniquement) : pratiques cahier, crédits clients, usage langue/voix (français, mooré, dioula), peur de perte de données/téléphone, prix mensuel toléré et freins aux logiciels.

## Risques
- **Biais de politesse en entretien** : un commerçant peut dire « c'est bien » ou « je prendrais peut-être » sans intention réelle de payer → filtré par la définition stricte du « OUI FERME » (paiement effectué ou engagement écrit et daté).
- **Généralisation géographique** : les 15 entretiens à Ouahigouya ne reflètent que Ouahigouya, pas tout le Burkina Faso.
- **Équation économique abonnement vs IA** : si le tarif mensuel acceptable est bas (ex. 1 000–2 000 F CFA), les appels IA devront être réservés aux formules supérieures ou strictement plafonnés (à chiffrer en Porte 2 avec tarifs vérifiés).
- **Barrière d'alphabétisation / langue** : si la lecture du français est un frein fort sur le terrain, l'interface visuelle/vocale ou le mooré/dioula pourrait devenir prioritaire avant le texte libre.
- **Peur de perte du téléphone ou vol des chiffres** : les commerçants peuvent craindre de perdre leur historique ou de l'exposer → besoin d'expliquer et préparer sauvegarde + code PIN.
- **Coût des données mobiles & Android bas de gamme** : images déjà réduites à 115 Ko WebP au total ; vérifier sur vrai appareil 360 px et supprimer/remplacer la dépendance Google Fonts externe si nécessaire.
- **Conformité (à faire vérifier par un professionnel)** : protection des données personnelles des clients des commerçants (Burkina Faso / CIL), conditions générales d'utilisation/abonnement et mentions obligatoires sur les reçus.

## Journal
- **2026-11-26** : Initialisation du suivi `PROJECT_STATE.md` (Porte 1 partielle : 19 fichiers *Comptoir* supprimés, WebP < 60 Ko, identité BOUTIKA AI).
- **2026-11-26 (Instructions permanentes)** : Intégration des règles permanentes dans `PROJECT_STATE.md`.
- **2026-11-26 (Clôture Porte 1)** : Correction 1 (`esbuild` `^0.28.0` dans `package.json`, `import.meta.dirname` dans `vite.config.ts`), Correction 2 (audit des ajouts assistant sans ajout ni suppression), Correction 3 (suppression des 4 fichiers Firebase/sécurité *Comptoir* + note réécriture règles Boutika en Porte 3), Correction 4 (Porte 1 clôturée, règle stricte « OUI FERME », Plan B « à décider », limite échantillon Ouahigouya).
- **2026-11-27 (Exception autorisée — APK Démo Porte 0)** : Ajout de Capacitor 8.6.3 (`com.boutika.demo`, `BOUTIKA AI Démo`), polices WOFF2 locales (120 Ko, suppression Google Fonts externe), garde `!Capacitor.isNativePlatform()` sur le Service Worker, bouton Retour Android + barre d'état/splash `#080E1E`, icônes adaptatives et `adjustResize`, workflow GitHub Actions (`.github/workflows/android-debug.yml`) et guide `docs/BUILD_APK.md`. Compilation APK et tests sur téléphone : `NON TESTÉ`.
- **2026-11-27 (Finalisation mode démo — bilans, WhatsApp, accès rapide, sauvegarde locale)** : Ajout des modules purs (`bilan.ts`, `whatsapp.ts`, `digestSchedule.ts`, `bilanRequest.ts`, `safeStorage.ts`) et de 16 tests Vitest, de `BilanCenter`, `DailyDigestPanel` (envoi automatique simulé + mention explicite version complète), `QuickAccessFab`, `useDailyDigestScheduler`, de l'intention bilan dans l'assistant, du bandeau `MODE DÉMO : données fictives`, de la sauvegarde `localStorage` différée (`boutika-demo-state-v1`) + bouton de remise à zéro, et de `docs/WHATSAPP_AUTO.md`. Ouverture WhatsApp dans l'APK et comportement hors ligne sur téléphone : `NON TESTÉ`.
- **2026-11-27 (Correctif Vite 8 / PWA dev)** : Désactivation de `devOptions.enabled` dans `vite.config.ts` pour éviter l'erreur `[vite] SendBeforeConnectError` provoquée par `registerDevSW()` en mode développement lorsque le HMR est désactivé (la PWA reste active en production via `npm run build`).
