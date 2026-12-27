# Stockage serveur durable et configuration de production

## Stockage Firestore Admin

En production, le serveur Cloud Run utilise le compte de service d'exécution et le firestoreDatabaseId défini dans firebase-applet-config.json. Le stockage local JSON n'est pas la source de vérité.

| Données | Emplacement Firestore |
| --- | --- |
| Boutiques et appareils du registre APK | apkRegistryShops/{boutiqueId} |
| Historique du registre APK | apkRegistryAuditLogs/{auditId} |
| Hash salé du Code Maître Admin | adminSecurity/masterPasscode |
| Identifiants Téléphone + PIN (UID, sel, hash scrypt) | merchantPhonePinCredentials/{phoneKey} |
| Verrouillage et tentatives PIN | merchantPhonePinAttempts/{phoneKey} |
| Tarifs et paramètres privés Admin | platformConfig/settings |
| Projection publique des tarifs/version/liens | platformConfig/public |

Les PIN en clair ne sont jamais enregistrés. Le serveur conserve un hash scrypt salé et une empreinte HMAC du numéro, avec le secret MERCHANT_PIN_PEPPER fourni par Secret Manager. Le Code Maître est également conservé sous forme de hash salé, jamais en clair.

Le serveur refuse de démarrer en production si le stockage Firestore du registre APK ou du service Téléphone + PIN n'est pas disponible. Les chemins APK_REGISTRY_PATH et PHONE_PIN_STORE_PATH ne servent pas de stockage de production.

### Limite de récupération des anciens fichiers

Un fichier JSON qui a déjà disparu d'un conteneur recyclé ne peut pas être reconstitué depuis le dépôt Git. Les boutiques et identifiants déjà perdus devront être réenregistrés si aucune sauvegarde externe n'existe. Après déploiement de cette version, les nouvelles écritures sont persistées dans Firestore et survivent au redémarrage des instances.

## Compte de service Cloud Run

Le compte de service d'exécution doit disposer au minimum de :

- roles/datastore.user sur le projet Firebase/GCP pour lire et écrire dans Firestore ;
- roles/secretmanager.secretAccessor pour les secrets injectés dans Cloud Run ;
- roles/iam.serviceAccountTokenCreator sur le compte de service utilisé pour signer les jetons Firebase personnalisés Téléphone + PIN.

Les secrets serveur à créer dans Secret Manager :

- ADMIN_SESSION_SECRET : secret aléatoire robuste, au moins 32 caractères ;
- APK_REGISTRY_TOKEN_SECRET : secret aléatoire robuste, au moins 32 caractères ;
- MERCHANT_PIN_PEPPER : secret aléatoire robuste, au moins 32 caractères ;
- GEMINI_API_KEY : clé API IA si l'assistant IA est activé.

Ne jamais placer ces valeurs dans le code client, dans un fichier VITE_*, dans le dépôt ou dans l'APK.

## Tarifs publics

Au démarrage, si platformConfig/public est absent, le backend crée cette projection :

1. à partir des tarifs valides de platformConfig/settings, si disponibles ;
2. sinon à partir de INITIAL_PLANS, les mêmes tarifs intégrés utilisés par l'application.

La projection publique ne copie jamais platformSettings ni les secrets privés. Elle n'écrase jamais un document public déjà existant. Une sauvegarde depuis la Console Admin reste la méthode pour publier les tarifs et paramètres personnalisés.

## GitHub Actions et APK Android

Configurer dans Settings → Secrets and variables → Actions :

### Variable

- VITE_API_BASE_URL : URL HTTPS publique du véritable service backend Cloud Run, sans suffixe /api. Ne pas utiliser une URL AI Studio de prévisualisation de type ais-dev-… ou ais-pre-…. Le workflow vérifie maintenant /api/health et refuse une page HTML ou une réponse qui n'est pas celle de l'API BOUTIKA.

### Secret Firebase Android

- GOOGLE_SERVICES_JSON_BASE64 : contenu Base64 du fichier android/app/google-services.json.

Le workflow accepte aussi les anciens noms ANDROID_GOOGLE_SERVICES_JSON_B64 et GOOGLE_SERVICES_JSON_B64. Le fichier doit appartenir au projet strong-gearbox-c3bk6 et contenir le package Android com.boutika, ainsi que les clients OAuth Android et Web.

Les empreintes SHA-1 et SHA-256 ne sont pas des secrets GitHub : elles doivent être ajoutées dans les paramètres de l'application Android Firebase/Google Cloud pour les clés Debug et Release réellement utilisées. Télécharger ensuite à nouveau google-services.json.

### Déploiement Cloud Run via Workload Identity Federation

Le workflow .github/workflows/deploy-cloud-run.yml utilise les variables suivantes :

- GCP_PROJECT_ID
- GCP_WORKLOAD_IDENTITY_PROVIDER
- GCP_DEPLOY_SERVICE_ACCOUNT
- CLOUD_RUN_REGION
- CLOUD_RUN_SERVICE
- CLOUD_RUN_RUNTIME_SERVICE_ACCOUNT
- ADMIN_OWNER_EMAIL (adresse du propriétaire)

Le workflow est manuel et exige la confirmation explicite yes. Après déploiement et vérification de /api/health, le workflow met automatiquement à jour la variable GitHub Actions VITE_API_BASE_URL avec l'URL Cloud Run. Lancer ensuite le workflow Android avec build_android_apk=true.

## Validation obligatoire

Avant de distribuer un APK :

1. vérifier le succès du déploiement Cloud Run et la présence des cinq collections/documents Firestore attendus ;
2. vérifier que platformConfig/public existe et contient des tarifs valides ;
3. vérifier l'inscription/connexion Téléphone + PIN, puis redémarrer une instance et vérifier que le compte reste disponible ;
4. vérifier le registre APK et le Code Maître après redémarrage ;
5. exécuter les tests, le build web et le build Gradle Android ;
6. installer l'APK sur Android 9 / WebView 101 et tester les parcours réels.

Un build vert seul ne remplace pas les tests runtime sur appareil.
