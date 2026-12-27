# Plan de recette BOUTIKA-Pro — après configuration Firebase

Ce plan est à exécuter sur un projet de test et avec un compte commerçant de test. Ne pas utiliser une boutique réelle avant la validation des règles et du backend.

## Préconditions

- [ ] `android/app/google-services.json` ajouté pour `com.boutika`.
- [ ] Fournisseurs Google et Téléphone activés dans Firebase Authentication.
- [ ] Compte Cloud Billing associé au projet Firebase pour l’envoi de SMS (exigence Firebase applicable depuis septembre 2024).
- [ ] Burkina Faso (+226) explicitement autorisé dans la politique de régions SMS ; vérifier également les quotas et les limites anti-abus.
- [ ] Domaines Web réellement utilisés ajoutés à Firebase Authentication → Paramètres → Domaines autorisés.
- [ ] Empreintes SHA-1/SHA-256 de la clé qui signe réellement l’APK (debug et release séparément) enregistrées dans Firebase/Google Cloud OAuth.
- [ ] Empreintes SHA-1/SHA-256 et clients OAuth vérifiés.
- [ ] `VITE_API_BASE_URL` pointe vers le backend HTTPS.
- [ ] Secret Manager contient `MERCHANT_PIN_PEPPER`.
- [ ] Les règles Firestore ont été publiées sur la base nommée BOUTIKA.
- [ ] Le compte de service possède les rôles documentés dans `CLOUD_RUN_DEPLOYMENT.md`.

## Parcours Google

- [ ] Se connecter avec un compte Google vérifié.
- [ ] Créer une nouvelle boutique.
- [ ] Vérifier que l'inscription reste en attente de validation Admin.
- [ ] Vérifier dans la Console Admin le propriétaire Firebase UID et le nouvel appareil.
- [ ] Vérifier qu'aucune opération commerciale n'est possible avant approbation.

## Parcours téléphone + PIN

- [ ] Demander un code SMS Firebase sur un numéro de test autorisé.
- [ ] Sur Android, tester le cas `phoneCodeSent` et le cas `phoneVerificationCompleted` (validation automatique), sans laisser le formulaire en attente.
- [ ] Sur Web, vérifier le rendu reCAPTCHA avant l’envoi du SMS.
- [ ] Vérifier le code et définir un PIN de 6 à 12 chiffres.
- [ ] Vérifier que le backend Cloud Run répond en JSON aux routes `/api/auth/phone-pin/enroll` et `/api/auth/phone-pin/login`.
- [ ] Vérifier qu'un dossier PIN est créé côté serveur sans PIN en clair.
- [ ] Terminer la création de boutique et vérifier le propriétaire UID dans l'Admin.
- [ ] Fermer puis rouvrir l'application.
- [ ] Se reconnecter par numéro + PIN et vérifier que la boutique est retrouvée.
- [ ] Tester un mauvais PIN cinq fois sur un compte de test : le serveur doit appliquer le verrouillage temporaire.
- [ ] Vérifier qu'un compte Firebase désactivé ne peut pas obtenir de jeton de session.

## Approbation et droits

- [ ] Refuser un essai : l'accès aux données commerciales doit rester bloqué.
- [ ] Approuver manuellement un essai de 48 h : l'accès doit être accordé.
- [ ] Valider un paiement de test : `subscriptionStatus` et `accessStatus` doivent être cohérents.
- [ ] Suspendre la boutique : les écritures commerciales doivent être refusées.
- [ ] Réactiver la boutique : les droits doivent revenir selon le statut serveur.

## Synchronisation et mode hors ligne

- [ ] Effectuer des ventes/entrées de stock après activation, puis passer hors ligne.
- [ ] Vérifier que les opérations locales sont mises en attente et ne sont pas présentées comme synchronisées.
- [ ] Revenir en ligne et vérifier la synchronisation.
- [ ] Vérifier le blocage après dépassement du délai maximal de synchronisation configuré par l’Admin.
- [ ] Vérifier que l’Admin ne voit pas les opérations locales non synchronisées.

## Synchronisation universelle multiappareil — critères supplémentaires

Consulter le contrat détaillé dans `docs/SYNC_CONTRACT.md`. Exécuter les essais sur un projet de test et avec des comptes de test.

- [ ] Créer au moins deux boutiques distinctes et vérifier l'isolation stricte de leurs données.
- [ ] Enregistrer au moins deux appareils autorisés pour une même boutique.
- [ ] Créer une vente sur l'appareil A et vérifier sa réception sur l'appareil B.
- [ ] Vérifier la cohérence des stocks et mouvements sur tous les appareils autorisés.
- [ ] Effectuer des opérations hors ligne, fermer et redémarrer l'application, puis vérifier leur reprise après reconnexion.
- [ ] Réenvoyer volontairement le même operationId et vérifier qu'aucune vente, dépense ou opération de stock n'est dupliquée.
- [ ] Interrompre le réseau pendant un transfert et vérifier la reprise idempotente.
- [ ] Tester des opérations simultanées sur le stock et vérifier l'absence de perte ou d'écrasement silencieux.
- [ ] Vérifier qu'un utilisateur ou appareil d'une boutique ne peut lire ni modifier les données d'une autre boutique.
- [ ] Vérifier qu'un appareil révoqué et une boutique suspendue ne peuvent plus synchroniser.
- [ ] Vérifier que la Console Admin distingue le heartbeat appareil de la dernière synchronisation commerciale confirmée.
- [ ] Vérifier qu'aucune donnée locale en attente n'est supprimée avant confirmation serveur persistée localement.
- [ ] Répéter les tests sur Android et Web ; vérifier le parcours tablette correspondant.

**Critère de preuve :** un heartbeat réussi, une inscription au registre APK ou une compilation réussie ne prouvent pas la synchronisation des ventes, produits, stocks et dépenses. La synchronisation commerciale n'est déclarée opérationnelle qu'après réussite des tests multiappareils ci-dessus.

## Validation finale

- [ ] `npm run lint`
- [ ] `npm test`
- [ ] `npm run build`
- [ ] `npx cap sync android`
- [ ] `node scripts/check-android-firebase-config.mjs`
- [ ] Compilation APK Debug par le workflow manuel.
- [ ] Installation et essais sur un vrai appareil Android.
- [ ] Remédiation des vulnérabilités npm restantes avant tout déploiement de production.
