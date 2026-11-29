# Architecture des Outils Typés de l'Assistant (`src/services/shopTools/`)

> **Statut actuel :** couche pure TypeScript déterministe active en **mode démo (Porte 0)**. Les lectures structurées consomment **0 crédit IA** (`executionMode: 'structured_function'`) et s'appuient exclusivement sur le `ShopSnapshot` de la boutique active. L'appel de modèle LLM distant via proxy serveur reste prévu pour la **Porte 3 / Phase 5** (après « GO MVP »).

---

## 1. Principes d'architecture et garde-fous

1. **Aucune invention de chiffre** : chaque réponse chiffrée ou factuelle provient d'un outil pur `ShopTool<P>` lisant `ShopSnapshot`. Les montants sont calculés en entiers **F CFA** (`Number.isSafeInteger`), jamais en flottants. Les dates `YYYY-MM-DD` sont parsées manuellement via `Date.UTC` et validées par `isDateKey`.
2. **Séparation stricte par boutique (`assertSameBoutique`)** : chaque liste lue passe par `readBoutiqueRows(rows, snap.boutique.id, label)`, qui applique `assertSameBoutique(row.boutiqueId, snap.boutique.id, label)`. Toute tentative d'interrogation d'une autre boutique (y compris de type *prompt injection*) est immédiatement bloquée par `isCrossBoutiqueProbe`.
3. **Zéro dépendance React dans `src/services/shopTools/`** : toute la logique métier, le routage et les extracteurs sont testables directement avec Vitest sans DOM ni composants React.
4. **Limitation de sortie** : les listes longues retournées par les outils sont plafonnées à **10 lignes** via `limitLines`, avec conservation du texte complet dans `toolFullText` et un bouton « Voir plus » dans `AssistantAiView`.
5. **Ordres de traitement d'un message (`src/services/aiMemoryArchitecture.ts`)** :
   1. Export PDF des actions du jour (`asksDailyPdf`)
   2. Bilans rapides Jour / Mois / Année (`detectBilanIntent`)
   3. Intentions d'écriture existantes avec confirmation préalable et traçabilité (`save_memory`, `update_price`, `add_expense`, `create_order`, `add_stock`, `record_sale`)
   4. Rédaction d'un message WhatsApp client
   5. Routeur de lecture typé `answerQuestion(rawQuery, snapshot)` (`score >= 0.5`, `parse !== null`)
   6. En cas d'égalité (écart `< 0.01`) : réponse `clarify` avec choix cliquables ; en cas d'absence de correspondance : `unsupported` avec 3 questions proches et journalisation vers `AdminConsoleView` (« Questions sans réponse »).

---

## 2. Catalogue complet des 33 outils (`ALL_SHOP_TOOLS`)

Chaque `ShopEntity` définie dans `src/services/shopTools/types.ts` est couverte par au moins 2 outils. La complétude est vérifiée à la compilation par `ENTITY_TOOLS: Record<ShopEntity, readonly string[]>` avec `assertNever` dans `src/services/shopTools/registry.ts` et par `coverage.test.ts`.

| Domaine / Module | Nom de l'outil | Entités (`ShopEntity`) | Questions couvertes (exemples) |
| :--- | :--- | :--- | :--- |
| **Produits** (`productsTools.ts`) | `products.list` | `product` | Lister le catalogue ou une catégorie |
| | `products.lookup` | `product` | Prix, marge, stock ou fournisseur d'un article précis (tolère fautes et pluriels ; demande clarification si ambigu, ex. « sac ») |
| | `products.out_of_stock` | `product` | Produits finis / en rupture ou sous le seuil d'alerte |
| | `products.stock_value` | `product` | Valeur totale du stock (coût d'achat et potentiel de vente) |
| | `products.top_margin` | `product` | Classement des produits par marge unitaire ou rentabilité |
| **Stock** (`stockTools.ts`) | `stock.movements` | `stockMovement`, `product` | Historique des entrées et sorties de stock sur une période |
| | `stock.reorder_advice` | `stockMovement`, `product`, `supplier` | Articles à renouveler en priorité et fournisseurs associés |
| **Ventes** (`salesTools.ts`) | `sales.summary` | `sale` | Chiffre d'affaires, nombre de ventes et panier moyen (période : aujourd'hui, mois, année) |
| | `sales.by_payment` | `sale` | Répartition Orange Money / Moov Money / Espèces |
| | `sales.top_products` | `sale`, `product` | Classement des produits les plus vendus en quantité et F CFA |
| | `sales.who_bought_product` | `sale`, `client`, `product` | Liste des clients ayant acheté un article donné |
| | `sales.cancelled_and_unsold` | `sale`, `product` | Ventes annulées et articles du catalogue sans vente |
| **Commandes** (`ordersTools.ts`) | `orders.pending` | `order` | Commandes en cours / à livrer et montants attendus |
| | `orders.list` | `order`, `client` | Historique des commandes (ou filtrées par statut / client) |
| **Clients** (`clientsTools.ts`) | `clients.activity` | `client`, `sale`, `order` | Achats détaillés, commandes en cours et total dépensé pour un client nommé (ex. Ami, Mariam) |
| | `clients.top_and_regular` | `client`, `sale` | Meilleurs clients et fréquence d'achat |
| **Dépenses** (`expensesTools.ts`) | `expenses.summary` | `expense` | Total des dépenses et ventilation par catégorie sur une période |
| | `expenses.list` | `expense` | Détail des dernières dépenses ou recherche par mot-clé |
| **Finances** (`financeTools.ts`) | `finance.net_profit` | `sale`, `expense`, `product` | Calcul du chiffre d'affaires, coût d'achat, marge brute, dépenses et bénéfice net |
| **Fournisseurs** (`suppliersTools.ts`) | `suppliers.list` | `supplier` | Liste des fournisseurs enregistrés et contacts |
| | `suppliers.lookup` | `supplier`, `product` | Qui livre un produit donné / articles liés à un fournisseur |
| **Mémoire** (`memoryTools.ts`) | `memory.rules_preferences` | `memory` | Règles métier, consignes de livraison et préférences confirmées |
| | `memory.documents_search` | `memory` | Recherche dans les notes, catalogues et PDF importés |
| **Boutique** (`boutiqueTools.ts`) | `boutique.profile` | `boutiqueProfile` | Nom de boutique, ville, quartier, téléphone, propriétaire, code |
| | `boutique.overview` | `boutiqueProfile`, `product`, `sale`, `order`, `client`, `expense`, `supplier`, `memory` | Vue synthétique complète de toute la boutique |
| **Abonnement** (`subscriptionTools.ts`) | `subscription.status` | `subscription` | Formule active, statut, expiration, renouvellement auto et quota |
| | `subscription.payments` | `subscriptionPayment`, `subscription` | Historique des paiements et reçus d'abonnement |
| **Sécurité & IA** (`securityTools.ts`) | `security.sessions` | `session` | Appareils et sessions connectées |
| | `security.account_owner` | `boutiqueProfile`, `session`, `subscription` | Titulaire du compte et infos d'accès |
| | `aiUsage.quota_status` | `aiUsage`, `subscription` | Crédits IA consommés, restants et plafond mensuel |
| | `aiUsage.history` | `aiUsage` | Journal des dernières requêtes IA |
| **Dettes** (`debtsTools.ts`) | `debts.status` | `client`, `sale` | Retourne explicitement `not_available_in_demo` (module prévu en Porte 3) |
| **Aide** (`helpTools.ts`) | `help.capabilities` | `boutiqueProfile` | Présentation claire de ce que l'assistant sait faire |

---

## 3. Ajouter un nouvel outil en toute sécurité

1. **Écrire le test d'abord** dans `src/services/shopTools/__tests__/answers.test.ts` (vérifier calcul exact sur `boutikaSeed.ts`, boutique vide, et isolation multi-boutique).
2. **Créer ou enrichir** un module dans `src/services/shopTools/*Tools.ts` sans importer React ni `Date(YYYY-MM-DD)`.
   - Utiliser `readBoutiqueRows` pour toute lecture de tableau lié à une boutique.
   - Retourner un objet `ToolResult` (`ok: true` ou `ok: false` typé).
3. **Enregistrer l'outil** dans `ALL_SHOP_TOOLS` (`src/services/shopTools/registry.ts`).
4. **Vérifier le routage** : fournir au moins **3 `samples` réalistes** qui atteignent `score >= 0.5`, retournent un `parse !== null`, et gagnent `answerQuestion(sample, snap)`. `coverage.test.ts` vérifie automatiquement cette propriété pour chaque outil et chaque `ShopEntity`.
5. **Contrôle qualité** : exécuter `npx tsc --noEmit && npm test`.

---

## 4. Architecture prévue en Phase 5 (Appels de fonction serveur)

Dans la version serveur (**Porte 3 / Phase 5**, après validation « GO MVP ») :

1. **Authentification & droits côté serveur** : le backend (`server.ts` / Express) vérifie le jeton utilisateur (Firebase Auth), l'état actif de l'abonnement et résout le `boutiqueId` côté serveur (jamais fourni par le client).
2. **Déclaration des outils au modèle (`@google/genai`)** : les champs `name`, `description` et schémas de paramètres de `ALL_SHOP_TOOLS` servent directement de définitions de *function calling* pour Gemini côté serveur (clé API stockée uniquement dans l'environnement serveur, jamais dans le client Web/APK).
3. **Exécution côté serveur uniquement** : lorsqu'un modèle demande un appel de fonction (lecture ou brouillon d'écriture), le serveur charge uniquement les documents Firestore appartenant au `boutiqueId` vérifié et exécute l'outil pur correspondant avant de renvoyer la réponse finale.
4. **Éléments restant à valider sur documentation officielle avant mise en production** :
   - **NON VÉRIFIÉ** : grille tarifaire exacte et quotas par minute de l'API Gemini selon le modèle retenu (`gemini-2.5-flash` / `gemini-2.5-pro`).
   - **NON VÉRIFIÉ** : format exact des schémas OpenAPI/JSON Schema exigés par la version du SDK `@google/genai` déployée au moment de la Porte 3.
   - **NON VÉRIFIÉ** : politiques exactes de facturation et approbation des modèles WhatsApp Business (Cloud API Meta) pour les rapports automatiques.
