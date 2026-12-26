# BOUTIKA-Pro — contrat de contrôle central Admin

**Statut :** spécification de travail, non encore implémentée intégralement.  
**Décision produit :** le serveur central et la Console Admin sont les autorités de référence pour l'identité, l'enrôlement, l'accès, les abonnements et les appareils.

## 1. Règle non négociable

Aucune nouvelle boutique ne peut être créée, activée ou utilisée comme boutique BOUTIKA-Pro sans compte Firebase Authentication vérifié et sans enregistrement central confirmé par le serveur.

Le mode de connexion local téléphone + PIN ne doit plus constituer une méthode autonome d'inscription, de connexion ou de contournement du contrôle central. Un PIN local peut éventuellement rester comme verrouillage d'écran secondaire après authentification, mais jamais comme preuve d'identité ni comme autorisation d'accès.

Toute requête de création ou de rattachement doit exiger un Firebase ID token valide côté serveur. Le serveur déduit l'UID du jeton vérifié ; il ne fait jamais confiance à un UID transmis librement par le client.

## 2. Parcours commerçant

1. Une connexion Internet est requise pour s'inscrire, se connecter à un nouveau compte, enrôler un nouvel appareil et obtenir une décision d'accès.
2. L'identité est vérifiée par Firebase Authentication : Google natif sur APK et/ou téléphone avec code SMS.
3. Le compte Google et le numéro de téléphone ne représentent qu'un même compte lorsqu'ils sont réellement liés au même UID Firebase. Aucune fusion automatique de deux UID distincts.
4. Après authentification, l'application transmet au serveur les informations minimales d'identité, de boutique, d'appareil et de version nécessaires à l'enrôlement.
5. Le serveur crée le document officiel de boutique et l'enregistrement d'appareil dans Firestore, liés à l'UID vérifié.
6. L'accès reste bloqué avec le statut « En attente de validation » jusqu'à une décision explicite de l'administrateur.
7. L'administrateur choisit soit d'accorder l'essai de 48 heures, soit de valider un paiement et d'activer l'abonnement. Aucun essai n'est accordé automatiquement.
8. Une fois autorisée, la boutique peut effectuer ses opérations courantes hors ligne. Les opérations locales restent en attente de synchronisation et sont envoyées au serveur au retour du réseau.
9. Toute première connexion d'un appareil supplémentaire crée un appareil visible dans la Console Admin et le laisse en attente d'autorisation, jusqu'à validation de l'administrateur.

## 3. Politique de synchronisation

- Valeur initiale : **7 jours maximum sans synchronisation**, configurable par l'administrateur.
- Le serveur est l'autorité temporelle ; les horodatages fournis par le téléphone ne peuvent pas prolonger l'accès.
- À l'expiration du délai, l'application bloque les opérations métier jusqu'à une synchronisation en ligne réussie et une nouvelle décision serveur.
- Une horloge locale modifiable ne doit jamais être considérée comme preuve de synchronisation.
- Une période hors ligne peut empêcher la Console Admin de connaître les opérations qui n'ont pas encore été transmises. L'interface doit afficher explicitement la dernière synchronisation et l'état « données locales en attente » ; elle ne doit pas prétendre que les données sont déjà visibles dans la console.

## 4. Contrôle des paiements et des essais

- Toute nouvelle boutique commence avec le statut « En attente de validation » / « En attente de paiement ».
- Le paiement est vérifié manuellement par l'administrateur ; le client ne peut jamais déclarer lui-même un paiement confirmé.
- L'administrateur peut accorder une seule période d'essai de 48 heures, selon les critères définis par la plateforme.
- Un code d'activation/renouvellement peut être généré côté serveur, lié à une boutique et à un plan, stocké sous forme hachée, limité dans le temps, à usage unique et protégé contre les tentatives répétées.
- Les dates, le statut, le plan et les décisions de paiement sont des champs autoritatifs écrits uniquement par des opérations serveur/admin.
- Chaque décision doit produire une entrée d'audit avec l'acteur, la boutique, l'appareil si pertinent, la date, le motif et l'état précédent/nouveau.

## 5. Console Admin — informations minimales

Pour chaque boutique :
- identifiant, nom, propriétaire, contact masqué, ville et date d'inscription ;
- UID Firebase propriétaire et état du compte ;
- statut d'accès, statut/plan/dates d'abonnement et essai accordé ;
- dernière activité serveur, dernière synchronisation, âge des données et nombre d'opérations en attente si disponible ;
- liste de tous les appareils : identifiant, plateforme, version, première/dernière activité, état autorisé/révoqué et historique ;
- demandes de paiement, décisions administratives et journal d'audit ;
- messages administrateur non lus et commandes distantes en attente.

Actions administrateur :
- approuver/refuser une boutique et un appareil ;
- accorder/refuser l'essai de 48 heures ;
- confirmer/refuser un paiement et activer/renouveler un abonnement ;
- suspendre/réactiver une boutique ou révoquer un appareil ;
- publier une mise à jour et suivre son téléchargement/accusé de réception ;
- envoyer un message privé à une boutique ;
- régler le délai maximal sans synchronisation.

## 6. Architecture de sécurité attendue

- Firebase Authentication est obligatoire pour toutes les routes d'enrôlement et de synchronisation initiale.
- Le serveur vérifie le Firebase ID token et utilise l'UID vérifié comme propriétaire ; il refuse les incohérences boutique/UID.
- Un registre d'appareils séparé ne doit pas devenir une seconde source d'identité : il doit être lié au document officiel de boutique et à l'UID Firebase.
- Firestore Rules et API serveur doivent interdire au commerçant toute modification des champs d'abonnement, paiement, approbation, statut d'appareil et paramètres de contrôle.
- Les endpoints IA exigent un ID token valide, une boutique rattachée à l'UID, un abonnement actif et des quotas.
- Les règles Firestore, les API et le client doivent être livrés ensemble ; aucun déploiement partiel en production.
- Les secrets, clés de signature et empreintes de certificats ne doivent pas être ajoutés au dépôt.

## 7. Migration des boutiques locales existantes

- Au prochain accès en ligne, l'application demande une authentification Firebase.
- Le rattachement d'une ancienne boutique nécessite une preuve de contrôle du compte et des données locales ; les données sont transférées vers le document central après validation.
- Aucune boutique n'est dupliquée en cas de collision d'identité.
- Aucun rapprochement automatique de deux UID Firebase distincts. Une procédure de réauthentification des deux méthodes ou une intervention administrateur est requise.
- Les données locales ne sont pas supprimées avant confirmation serveur de la migration et vérification de l'intégrité du transfert.

## 8. Mises à jour APK

La Console Admin peut publier une version, un numéro de build, une URL HTTPS vérifiée, une empreinte cryptographique et des notes de version. L'application peut vérifier, télécharger et proposer l'installation. Android conserve son mécanisme de confirmation d'installation ; aucune installation silencieuse ni prise de contrôle du téléphone n'est promise.

## 9. Critères d'acceptation et tests obligatoires

- Inscription sans réseau : refusée, aucun compte boutique local créé.
- Inscription sans Firebase ID token valide : refusée par le serveur.
- UID transmis par le client différent de l'UID du jeton : refusé.
- Nouvelle boutique : document Firestore officiel et appareil visibles dans la Console Admin, statut en attente.
- Avant décision admin : aucune opération métier autorisée.
- Essai de 48 h : inaccessible au client, accordé uniquement par admin, une seule fois, expiration serveur.
- Paiement : seul admin/serveur peut confirmer et activer.
- Appareil supplémentaire : visible, en attente, non autorisé avant approbation si la politique d'appareil est activée.
- Révocation d'appareil ou suspension boutique : refus au prochain appel serveur et verrouillage local lors de la prochaine vérification.
- Synchronisation : dernière date calculée côté serveur ; blocage au-delà du délai configurable de 7 jours.
- Mode hors ligne autorisé uniquement après autorisation initiale, avec synchronisation des opérations au retour du réseau.
- Migration locale : aucune perte de données et aucune duplication.
- Test des règles Firestore, des API, des tests unitaires, TypeScript, build web et compilation APK Android.
- Vérifier que les écrans et services ne conservent aucun chemin alternatif de connexion locale autonome.

## 10. Limites opérationnelles à afficher clairement

- Tant qu'un appareil est hors ligne, la Console Admin ne peut pas afficher en temps réel les ventes ou modifications non encore synchronisées.
- Android exige la confirmation utilisateur pour l'installation normale d'une mise à jour APK.
- Les empreintes SHA-1/SHA-256 dépendent du certificat réellement utilisé pour signer l'APK ; elles doivent être récupérées et configurées dans Firebase avant de certifier Google Sign-In natif.
- Les clés, paramètres Firebase et secrets de production doivent être configurés dans l'environnement de déploiement, jamais devinés ni committés dans Git.


## 11. Deux méthodes d'authentification obligatoires et visibles

Sur **Android, tablette et navigateur**, l'écran d'accès doit présenter les deux choix, sans cacher l'un selon la plateforme :

### Méthode A — Compte Google
- Bouton « Continuer avec Google » disponible pour les commerçants.
- Authentification par Firebase Authentication, avec le flux natif Android pris en charge sur APK et un flux navigateur compatible avec le domaine réellement utilisé.
- Après authentification, l'application récupère un Firebase ID token récent et l'envoie au serveur pour l'enrôlement ou la récupération de la boutique.
- Un retour OAuth incomplet, un domaine non autorisé, une empreinte Android manquante ou une erreur réseau doit afficher une erreur explicite et permettre de réessayer ; il ne doit jamais créer silencieusement un compte local de remplacement.

### Méthode B — Téléphone + PIN personnel, sans compte Google
- Afficher un parcours « Continuer avec mon téléphone et mon PIN » pour les commerçants qui n'utilisent pas Google.
- À la première inscription, le numéro doit être vérifié par un code OTP SMS Firebase (ou par un mécanisme serveur équivalent dont la preuve de possession du numéro est vérifiable). Le PIN seul ne prouve jamais la propriété du numéro.
- Le commerçant définit ensuite son PIN. Le PIN n'est jamais enregistré en clair : le serveur conserve uniquement un hash adaptatif avec sel unique (Argon2id ou scrypt), applique une limitation des tentatives, un délai/verrouillage progressif et une procédure de récupération sûre.
- Pour les connexions ultérieures par téléphone + PIN, le serveur vérifie le couple contre le compte déjà enrôlé, applique les protections anti-bruteforce, puis émet une session Firebase/jeton personnalisé de courte durée uniquement après vérification complète. L'UID Firebase est celui du compte déjà lié au numéro vérifié ; le client ne peut pas choisir cet UID.
- Toute récupération ou réinitialisation du PIN exige une nouvelle preuve de possession du numéro (OTP) ou une procédure d'assistance administrateur avec audit.
- Le téléphone + PIN est une véritable méthode d'accès alternative à Google, mais **pas un mode local** : Internet, Firebase, le serveur central, le contrôle de boutique et l'approbation Admin restent obligatoires.

### Règles communes aux deux méthodes
- Les deux choix aboutissent à une identité Firebase vérifiée et à un UID stable. Si le commerçant associe Google et téléphone au même compte, les identifiants doivent être liés explicitement après réauthentification ; ne jamais fusionner deux UID sur la seule base d'une adresse e-mail ou d'un numéro fourni par le client.
- Une authentification réussie ne signifie pas que la boutique est activée : elle reste en attente jusqu'à la validation Admin et, le cas échéant, la validation du paiement ou de l'essai.
- Aucun fallback vers localStorage, IndexedDB, un compte local, une boutique provisoire utilisable ou un accès hors ligne ne doit être déclenché si Firebase, le SMS, OAuth ou l'API échoue.
- Le cache local peut conserver les données d'une boutique déjà autorisée pour le fonctionnement hors ligne prévu, mais ne peut créer une identité, enrôler un appareil, renouveler une session serveur ou autoriser une boutique.

### Critères d'acceptation supplémentaires
- Les deux options sont visibles sur Android, tablette et navigateur, avec les mêmes règles de validation.
- Un commerçant sans compte Google peut s'inscrire et se reconnecter avec téléphone + PIN après vérification initiale du numéro.
- Un téléphone non vérifié, un PIN erroné, un PIN bloqué, un jeton Firebase expiré ou absent, ou une API indisponible ne crée aucun compte local et ne donne aucun accès métier.
- Les deux méthodes produisent le même type d'enregistrement central : UID Firebase vérifié, boutique, appareils, méthode(s) d'authentification liées, état d'approbation et journal d'audit.
- Tests obligatoires : OTP valide/invalide/expiré, PIN correct/incorrect, limitation et verrouillage, récupération PIN, liaison Google-téléphone, UID différent, token expiré, double inscription, absence de réseau et absence de configuration Firebase.
