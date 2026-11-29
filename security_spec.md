# Security Specification — BOUTIKA AI (Multi-Boutique Firestore Rules)

## 1. Data Invariants

1. **Isolation stricte par `boutiqueId` et `ownerUid`** : aucune boutique ne peut lire, lister, créer, modifier ou supprimer les données d'une autre boutique.
2. **Master Gate sur les sous-collections** : toute lecture ou écriture sous `/boutiques/{boutiqueId}/*` vérifie le document parent `/boutiques/$(boutiqueId)` (`data.ownerUid == request.auth.uid`) ou `isAdmin()`.
3. **Accès Admin vérifié** : seul le super administrateur (`alainkoeta066@gmail.com` avec `email_verified == true`) ou un document existant dans `/admins/{uid}` peut lister toutes les boutiques, suspendre/réactiver une boutique ou modifier `platformConfig/settings`.
4. **Intégrité d'identité et temporelle** : `ownerUid == request.auth.uid`, `boutiqueId` immuable, `createdAt == request.time` à la création, `updatedAt == request.time` à la mise à jour.
5. **Champs protégés** : un commerçant ne peut pas passer son propre `subscriptionStatus` à `Actif` lorsqu'il est `Suspendu` ou `Expiré` sans intervention Admin ou paiement enregistré, ni s'auto-ajouter dans `/admins`.
6. **Bornes de taille et montants positifs** : chaque chaîne, identifiant (`^[a-zA-Z0-9_-]+$`, `<= 80..128`), tableau (`acceptedPayments.size() <= 6`, `items.size() <= 50`, `closestSamples.size() <= 3`) et montant (`total`, `paidAmount`, `creditRemaining`, `creditBalance >= 0`) est borné, y compris pour le mode `Crédit client`.
7. **Canal de mise à jour applicative sans PII (`/appReleases/latest`)** : lecture unitaire (`get`) autorisée à tous les appareils (y compris mode local/démo) sur le document `latest` uniquement (sans données personnelles ni codes marchands), écriture réservée à `isAdmin()` avec validation stricte de l'URL (`https?://`).

## 2. The "Dirty Dozen" Payloads (tous bloqués -> `PERMISSION_DENIED`)

1. **Lecture inter-boutiques (`get`)** : utilisateur B tente `get(/boutiques/boutique-A/sales/V-1)` → refusé (`ownerUid != request.auth.uid`).
2. **Listing ouvert (`list`)** : utilisateur authentifié non-admin tente `getDocs(collection(db, 'boutiques'))` sans filtre `where('ownerUid', '==', uid)` → refusé (`allow list` exige `resource.data.ownerUid == request.auth.uid || isAdmin()`).
3. **Usurpation d'identité (`create`)** : utilisateur B crée `/boutiques/boutique-fake` avec `ownerUid: "uid-A"` → refusé (`incoming().ownerUid == request.auth.uid`).
4. **Auto-promotion Admin (`create`)** : utilisateur standard crée `/admins/{uid}` → refusé (`isAdmin()` requis).
5. **Email Admin non vérifié (`email_verified: false`)** : jeton avec `email: "alainkoeta066@gmail.com"` et `email_verified: false` tente de lister `/boutiques` → refusé.
6. **Shadow Update / Ghost Field (`update`)** : commerçant envoie `{ name: "Nouveau", isVerified: true }` sur `/boutiques/{id}` → refusé (`keys().hasOnly(...)` et `affectedKeys().hasOnly(...)`).
7. **Auto-réactivation d'une boutique suspendue (`update`)** : commerçant suspendu tente `{ subscriptionStatus: "Actif" }` → refusé (seul `isAdmin()` peut modifier `subscriptionStatus` après création, hors transition encadrée).
8. **ID empoisonné (`create`)** : commerçant tente de créer un produit avec `productId` de 500 caractères ou contenant `/` → refusé (`isValidId(productId)`).
9. **Falsification de timestamp (`create`/`update`)** : client tente `createdAt: "2020-01-01"` ou modifie `createdAt` lors d'un `update` → refusé (`request.time` et immutabilité).
10. **Référence orpheline (`create`)** : création d'un produit sous `/boutiques/inexistant/products/P1` → refusé (`get(/boutiques/inexistant)` inexistant).
11. **Tableau géant / Denial of Wallet (`create`)** : vente envoyée avec `items` de 500 lignes ou tableau non typé → refusé (`items.size() >= 1 && items.size() <= 50 && items[0] is map`).
12. **Écrasement des tarifs Admin (`write`)** : commerçant tente d'écrire `/platformConfig/settings` → refusé (`isAdmin()` uniquement).
