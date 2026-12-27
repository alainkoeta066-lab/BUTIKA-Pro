# BOUTIKA-Pro — authentification centralisée et fonctionnement hors ligne

Statut : contrat fonctionnel de référence. Ce document remplace toute interprétation autorisant la création d'une nouvelle boutique autonome, sans identité vérifiée ni registre central.

## Décision produit non négociable

BOUTIKA-Pro propose deux méthodes d'authentification commerçant, mais **un seul processus d'enregistrement central** :

1. **Google** : authentification Firebase avec un compte Google dont l'adresse est vérifiée.
2. **Téléphone + PIN** : vérification initiale du numéro par OTP Firebase, définition du PIN côté serveur, puis émission d'une session Firebase personnalisée portant le claim serveur `pinVerified`.

Aucune nouvelle boutique ne peut être créée comme compte local autonome. Une panne Internet, Firebase, Google, SMS ou du serveur ne doit jamais déclencher de création locale de secours.

## Parcours d'inscription

Pour les deux méthodes :

1. L'utilisateur s'authentifie avec Google ou téléphone + OTP.
2. Le téléphone + PIN est validé par le backend ; le PIN n'est jamais enregistré en clair dans l'application.
3. L'application transmet les données de boutique au service central par HTTPS, avec le jeton Firebase approprié.
4. Le serveur vérifie l'identité, l'unicité et les droits, puis crée/réutilise de manière idempotente le dossier boutique et l'appareil dans le registre central.
5. La boutique apparaît dans la Console Admin avec le statut **en attente**.
6. L'accès commercial n'est ouvert qu'après approbation explicite de l'administrateur et activation valide de l'essai ou de l'abonnement.

Si une étape échoue, l'inscription reste inachevée : aucun compte local autonome, aucune boutique fantôme, aucune auto-activation et aucun doublon au nouvel essai.

## Fonctionnement local après approbation

Après l'enregistrement central et l'approbation :

- Les ventes, produits, stocks, dépenses et autres opérations courantes peuvent fonctionner hors ligne selon les règles de synchronisation.
- Les données locales restent rattachées au même identifiant de boutique, au propriétaire Firebase et à l'appareil enregistré.
- Les changements effectués hors ligne sont marqués comme non synchronisés jusqu'à leur confirmation par le serveur.
- La reconnexion synchronise les opérations autorisées ; elle ne crée pas une nouvelle boutique.
- L'application ne doit jamais présenter une opération locale comme validée par la Console avant l'accusé de réception du serveur.

## PIN et sécurité de session

- Le numéro est vérifié initialement par OTP Firebase.
- Le PIN doit contenir de 6 à 12 chiffres et être haché côté serveur avec sel aléatoire et secret serveur.
- Le PIN ne doit apparaître ni dans Firestore, ni dans les journaux, ni dans la Console Admin.
- Les tentatives sont limitées côté serveur ; le verrouillage ne dépend pas uniquement du téléphone.
- Le serveur émet un jeton Firebase personnalisé avec le claim `pinVerified` après validation.
- Les deux méthodes doivent aboutir à une identité Firebase vérifiée et au même contrôle central des boutiques.

## Abonnement, activation et expiration

- Le choix d'une formule pendant l'inscription ne donne aucun droit d'accès.
- L'essai ou l'abonnement est accordé/validé par l'administrateur ou par le processus de paiement serveur autorisé.
- Le téléphone ne peut ni changer le statut, ni prolonger la date, ni s'accorder un essai.
- L'état d'accès et son échéance proviennent du serveur et sont mis en cache localement pour appliquer les droits hors ligne.
- À expiration ou suspension, les opérations protégées d'écriture sont bloquées. La consultation en lecture seule et l'export chiffré restent disponibles.
- Aucune donnée commerciale ne doit être supprimée en raison d'une expiration ou d'une suspension.

## Anciennes boutiques locales et migration

Les anciennes boutiques locales déjà présentes sur certains appareils ne constituent pas une méthode d'inscription nouvelle.

- Elles restent accessibles uniquement par les parcours explicites de récupération/restauration ou de migration.
- Une migration vers le registre central exige une identité Firebase vérifiée, une preuve de propriété et l'approbation serveur.
- Une erreur de connexion Cloud ne doit jamais ouvrir silencieusement une session locale.
- Les sauvegardes chiffrées doivent rester exportables et restaurables selon le processus de vérification prévu.

## Critères de recette obligatoires

1. Google réussi -> email vérifié -> enrôlement central confirmé -> boutique et appareil visibles dans la Console Admin.
2. Google annulé/échoué -> diagnostic visible ; aucune boutique créée localement.
3. OTP téléphone réussi -> PIN enregistré côté serveur -> session Firebase `pinVerified` -> enrôlement central confirmé.
4. Échec OTP, PIN, Firebase, réseau ou API -> aucune création locale de secours.
5. Enrôlement central interrompu -> aucune entrée locale considérée comme boutique enregistrée ; reprise idempotente sans doublon.
6. Boutique en attente -> toutes les opérations commerciales protégées sont refusées.
7. Approbation Admin -> accès accordé selon l'état d'abonnement serveur.
8. Fonctionnement hors ligne après approbation -> opérations locales conservées et synchronisation correctement signalée.
9. Expiration/suspension -> écritures bloquées, lecture seule et export conservés.
10. Ancienne boutique locale -> restauration/migration explicite uniquement ; aucune conversion silencieuse en nouveau compte autonome.

## Garde-fous de livraison

- Ne pas modifier directement `main`.
- Ne pas fusionner ni déployer le backend dans le cadre de cette étape.
- Ne pas publier d'APK avant CI verte, configuration Firebase réelle vérifiée et recette sur appareil Android.
- Ne jamais embarquer de secret serveur, de PIN maître ou de clé privée de signature dans l'APK.
