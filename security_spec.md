# Security Specification — BOUTIKA AI (Multi-Boutique Firestore Rules)

## 1. Data Invariants

1. **Isolation stricte par `boutiqueId` et `ownerUid`** : aucune boutique ne peut lire, lister, créer, modifier ou supprimer les données d'une autre boutique.
2. **Master Gate sur les sous-collections** : toute lecture ou écriture sous `/boutiques/{boutiqueId}/*` vérifie le document parent `/boutiques/$(boutiqueId)` (`data.ownerUid == request.auth.uid`) ou `isAdmin()`.
3. **Accès Admin vérifié & gestion Super Admin** : seul le super administrateur (`alainkoeta066@gmail.com` avec `email_verified == true`) peut créer, modifier ou supprimer un document `/admins/{uid}` et lister toutes les collections d'administration. Seul `isAdmin()` vérifié peut suspendre/réactiver une boutique ou modifier `platformConfig/settings` et `/appReleases/latest`. Toutes les requêtes `get` et `list` marchandes exigent `email_verified == true`.
4. **Intégrité d'identité et temporelle** : `ownerUid == request.auth.uid`, `boutiqueId` immuable, `createdAt == request.time` à la création, `updatedAt == request.time` à la mise à jour.
5. **Champs protégés (Activation payante Admin uniquement)** : à la création d'une boutique, seul l'essai gratuit `decouverte` (2 jours) démarre en statut `Actif` ; toute formule payante démarre en `En attente de paiement`. Après création, seul `isAdmin()` peut modifier `planId`, `subscriptionStatus`, `subscriptionStartDate` et `subscriptionExpirationDate` ou passer un paiement de `En attente` à `Confirmé`.
6. **Bornes de taille et montants positifs** : chaque chaîne, identifiant (`^[a-zA-Z0-9_-]+$`, `<= 80..128`), tableau (`acceptedPayments.size() <= 6`, `items.size() <= 50`, `closestSamples.size() <= 3`) et montant (`total`, `paidAmount`, `creditRemaining`, `creditBalance >= 0`) est borné, y compris pour le mode `Crédit client`.
7. **Canal de mise à jour applicative sans PII (`/appReleases/latest`)** : lecture unitaire (`get`) autorisée à tous les appareils (y compris mode local/démo) sur le document `latest` uniquement (sans données personnelles ni codes marchands), écriture réservée à `isAdmin()` avec validation stricte de l'URL (`https?://`).
8. **Protection du serveur IA en ligne (`POST /api/assistant`) & pseudonymisation PII** : jeton Firebase `Authorization: Bearer` obligatoire (`verifyIdToken` + `email_verified == true`), vérification serveur de propriété de la boutique (`ownerUid`) et du statut d'abonnement autoritaire via Firestore REST avec le jeton authentifié du demandeur, liste blanche CORS par égalité exacte, limite de débit par UID, pseudonymisation/masquage des noms et numéros de téléphone personnels dans le contexte transmis à Gemini, et rejet des appels sans session Google authentifiée.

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

