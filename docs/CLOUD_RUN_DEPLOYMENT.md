# Déploiement du backend BOUTIKA-Pro sur Cloud Run

Le dépôt ne possédait pas de workflow de déploiement du serveur. Le workflow `.github/workflows/deploy-cloud-run.yml` a été ajouté en mode manuel et exige la confirmation `yes`.

## Variables GitHub Actions à créer

- `GCP_PROJECT_ID` : identifiant du projet Google Cloud.
- `GCP_WORKLOAD_IDENTITY_PROVIDER` : ressource Workload Identity Provider.
- `GCP_DEPLOY_SERVICE_ACCOUNT` : compte de service utilisé par GitHub Actions.
- `CLOUD_RUN_SERVICE` : nom du service Cloud Run.
- `CLOUD_RUN_REGION` : région Cloud Run.
- `CLOUD_RUN_RUNTIME_SERVICE_ACCOUNT` : compte de service utilisé par le serveur.
- `ADMIN_OWNER_EMAIL` : adresse Google du propriétaire de la console.
- `ADMIN_OWNER_UID` : UID Firebase du propriétaire (recommandé).

## Secrets Google Secret Manager requis

Créer ces secrets dans le projet Google Cloud :

- `ADMIN_SESSION_SECRET`
- `APK_REGISTRY_TOKEN_SECRET`
- `GEMINI_API_KEY`
- `MERCHANT_PIN_PEPPER` : secret aléatoire d’au moins 32 caractères, utilisé pour dériver les clés téléphone et renforcer le hachage scrypt des PIN. Ne jamais le mettre dans VITE_* ni dans l’APK.

Le compte de service de déploiement GitHub (`GCP_DEPLOY_SERVICE_ACCOUNT`) doit pouvoir déployer Cloud Run, lancer Cloud Build, utiliser le compte de service d’exécution et publier les règles Firebase (rôle `roles/firebaserules.admin`). Le compte de service d’exécution Cloud Run doit avoir accès à Firestore (`roles/datastore.user`), aux secrets (`roles/secretmanager.secretAccessor`) et le droit de signer des jetons Firebase personnalisés (`roles/iam.serviceAccountTokenCreator` sur lui-même).

## Après le premier déploiement

1. Lancer le workflow manuel avec `confirm_deploy=yes`.
2. Copier l'URL Cloud Run affichée dans les logs.
3. Créer/modifier la variable GitHub Actions `VITE_API_BASE_URL` avec cette URL.
4. Relancer le build Android pour intégrer l'adresse du serveur dans l'APK.
5. Vérifier `/api/health`, l'inscription d'une boutique de test, l'approbation de 48 heures et la réception d'une commande distante.

## Limite de session actuelle

Le gestionnaire de session administrateur conserve la session active en mémoire. Le workflow limite donc le service à une instance Cloud Run. Un redémarrage peut obliger l'administrateur à se reconnecter ; les données des boutiques, elles, sont stockées durablement dans Firestore.

## Règles Firestore

Le fichier `firebase.json` associe `firestore.rules` à la base nommée `ai-studio-5ff790a9-b779-478b-92d3-2af895574b7d`, qui est aussi celle indiquée dans `firebase-applet-config.json`. Le workflow de déploiement manuel publie ces règles avant le backend Cloud Run. Il faut garder ces deux identifiants synchronisés.

La commande utilisée pour une base Firestore nommée suit la syntaxe officielle `firebase deploy --only firestore:<databaseId>`. <https://firebase.google.com/docs/cli>

Le déploiement reste manuel et exige `confirm_deploy=yes`. Il n'a pas été exécuté dans le cadre de ces modifications.
