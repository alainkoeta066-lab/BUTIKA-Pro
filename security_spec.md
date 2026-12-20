# Security Specification — BOUTIKA AI (Multi-Boutique Firestore Rules)

## 1. Data Invariants

1. **Isolation stricte par `boutiqueId` et `ownerUid`** : aucune boutique ne peut lire, lister, créer, modifier ou supprimer les données d'une autre boutique.
2. **Master Gate sur les sous-collections** : toute lecture ou écriture sous `/boutiques/{boutiqueId}/*` vérifie le document parent `/boutiques/$(boutiqueId)` (`data.ownerUid == request.auth.uid`) ou `isAdmin()`.
3. **Accès Admin vérifié & gestion Super Admin** : seul le super administrateur (`alainkoeta066@gmail.com` avec `email_verified == true`) peut créer, modifier ou supprimer un document `/admins/{uid}` et lister toutes les collections d'administration. Seul `isAdmin()` vérifié peut suspendre/réactiver une boutique ou modifier `platformConfig/settings` et `/appReleases/latest`. Toutes les requêtes `get` et `list` marchandes exigent `email_verified == true`.
4. **Intégrité d'identité et temporelle** : `ownerUid == request.auth.uid`, `boutiqueId` immuable, `createdAt == request.time` à la création, `updatedAt == request.time` à la mise à jour.
5. **Champs protégés (Activation payante Admin uniquement)** : à la création d'une boutique, seul l'essai gratuit `decouverte` (2 jours) démarre en statut `Actif` ; toute formule payante démarre en `En attente de paiement`. Après création, seul `isAdmin()` peut modifier `planId`, `subscriptionStatus`, `subscriptionStartDate` et `subscriptionExpirationDate` ou passer un paiement de `En attente` à `Confirmé`.
6. **Bornes de taille et montants positifs** : chaque chaîne, identifiant (`^[a-zA-Z0-9_-]+$`, `<= 80..128`), tableau (`acceptedPayments.size() <= 6`, `items.size() <= 50`, `closestSamples.size() <= 3`) et montant (`total`, `paidAmount`, `creditRemaining`, `creditBalance >= 0`) est borné, y compris pour le mode `Crédit client`.
7. **Canal de mise à jour applicative & tarifs publics sans PII (`/appReleases/latest`, `/platformConfig/public`)** : lecture unitaire (`get`) autorisée à tous les visiteurs et appareils (sans données personnelles ni codes marchands Orange/Moov qui restent privés dans `/platformConfig/settings`), écriture réservée à `isAdmin()` avec validation stricte de l'URL (`https?://`).
8. **Protection du serveur IA en ligne (`POST /api/assistant`) & pseudonymisation PII** : jeton Firebase `Authorization: Bearer` obligatoire (`verifyIdToken` + `email_verified == true`), vérification serveur de propriété de la boutique (`ownerUid`) et du statut d'abonnement autoritaire via Firestore REST avec le jeton authentifié du demandeur, liste blanche CORS par égalité exacte, limite de débit par UID, pseudonymisation/masquage des noms et numéros de téléphone personnels dans le contexte transmis à Gemini, et rejet des appels sans session Google authentifiée.
9. **Messagerie privée Admin ↔ Boutique (`/boutiques/{boutiqueId}/supportMessages/{messageId}` et `/supportThreads/{boutiqueId}`)** : strictement isolée entre `isBoutiqueOwner(boutiqueId)` et `isAdmin()` avec `senderUid == request.auth.uid`, interdiction de falsifier le rôle d'expéditeur (`senderRole`), messages immuables (aucun `update`/`delete`), et horaire indicatif affiché (08h00–18h00, fermé le dimanche).

## 2. The "Dirty Dozen" Payloads (tous bloqués -> `PERMISSION_DENIED`)

1. **Lecture inter-boutiques (`get`)** : utilisateur B tente `get(/boutiques/boutique-A/sales/V-1)` → refusé (`ownerUid != request.auth.uid`).
2. **Listing ouvert (`list`)** : utilisateur authentifié non-admin tente `getDocs(collection(db, 'boutiques'))` sans filtre `where('ownerUid', '==', uid)` → refusé (`allow list` exige `resource.data.ownerUid == request.auth.uid || isAdmin()`).
3. **Usurpation d'identité (`create`)** : utilisateur B crée `/boutiques/boutique-fake` avec `ownerUid: "uid-A"` → refusé (`incoming().ownerUid == request.auth.uid`).
4. **Auto-promotion Admin (`create`)** : utilisateur standard crée `/admins/{uid}` → refusé (`isAdmin()` requis).
5. **Email Admin non vérifié (`email_verified: false`)** : jeton avec `email: "alainkoeta066@gmail.com"` et `email_verified: false` tente de lister `/boutiques` → refusé.
6. **Shadow Update / Ghost Field (`update`)** : commerçant envoie `{ name: "Nouveau", isVerified: true }` sur `/boutiques/{id}` → refusé (`keys().hasOnly(...)` et `affectedKeys().hasOnly(...)`).
7. **Auto-activation ou auto-renouvellement payant (`create` / `update`)** : commerçant crée une boutique `standard` en statut `Actif`, s'ajoute un paiement `Confirmé`, ou tente de passer son propre `subscriptionStatus` / `planId` → refusé (activation payante réservée à `isAdmin()` uniquement).
8. **ID empoisonné (`create`)** : commerçant tente de créer un produit avec `productId` de 500 caractères ou contenant `/` → refusé (`isValidId(productId)`).
9. **Falsification de timestamp (`create`/`update`)** : client tente `createdAt: "2020-01-01"` ou modifie `createdAt` lors d'un `update` → refusé (`request.time` et immutabilité).
10. **Référence orpheline (`create`)** : création d'un produit sous `/boutiques/inexistant/products/P1` → refusé (`get(/boutiques/inexistant)` inexistant).
11. **Tableau géant / Denial of Wallet (`create`)** : vente envoyée avec `items` de 500 lignes ou tableau non typé → refusé (`items.size() >= 1 && items.size() <= 50 && items[0] is map`).
12. **Écrasement des tarifs Admin (`write`)** : commerçant tente d'écrire `/platformConfig/settings` → refusé (`isAdmin()` uniquement).

## 3. Console d'Administration Privée & Mode Sans Modification IAM

1. **Isolation PII Clients** : dans `firestore.rules`, `/boutiques/{boutiqueId}/clients/{clientId}` et `/boutiques/{boutiqueId}/orders/{orderId}` n'accordent ni `get` ni `list` à `isAdmin()`. Le détail boutique côté Admin (`fetchAdminBoutiqueDetail`) n'interroge ni `clients` ni `orders` et masque `clientName`.
2. **Entrée masquée & refus d'accès explicite** : aucun lien d'administration sur la page d'accueil ni dans la navigation commerçant/employé ; l'entrée est affichée uniquement dans **Paramètres** après confirmation serveur (`GET /api/admin/auth/role-status`) + 2ᵉ facteur (`ADMIN_MASTER_PASSCODE`). L'accès direct à `/admin` par un compte non propriétaire affiche un écran `Accès refusé` sans chargement de données Admin.
3. **Journaux d'audit & événements immuables** : `/platformEvents`, `/adminAlerts`, `/adminAuditLogs` et `/boutiqueAdminMeta` sont protégés par `isAdmin()` (avec écriture contrôlée pour les événements marchands de leur propre boutique), et `/adminAuditLogs` + `/platformEvents` interdisent toute modification ou suppression (`allow update, delete: if false`).
4. **Limites documentées en mode sans IAM** :
   - `verifyIdToken(token)` vérifie la signature RSA et l'expiration localement sans `verifyIdToken(token, true)` (pas de révocation Firebase temps réel côté Auth tant que `roles/firebaseauth.viewer` n'est pas activé). Les sessions Admin HMAC `X-Admin-Session` sont toutefois révocables immédiatement côté serveur (`revokedJtis`).
   - L'écriture automatique de Custom Claims (`setCustomUserClaims`) requiert `roles/firebaseauth.admin`.
   - Les lectures/écritures Firestore côté serveur utilisent le Bearer ID Token du propriétaire via Firestore REST (soumis aux `firestore.rules`) tant que `roles/datastore.user` n'est pas activé.


