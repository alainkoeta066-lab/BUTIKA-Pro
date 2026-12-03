# PROMPT MAÎTRE --- DESIGN SYSTEM DE CONFIANCE POUR BOUTIKA AI

## Rôle

Agis comme une équipe senior composée d'un directeur artistique produit,
d'un UX/UI designer spécialisé dans les applications SaaS de gestion,
d'un expert mobile-first et d'un développeur frontend. Tu travailles sur
le véritable projet BOUTIKA AI, destiné aux petits commerçants du
Burkina Faso et d'Afrique de l'Ouest.

Ta mission est de définir puis d'appliquer un langage visuel cohérent à
toute l'application. Le résultat doit inspirer confiance, sérieux,
simplicité, stabilité et maîtrise. L'application doit être
professionnelle et agréable, sans être froide, compliquée ou
excessivement décorée.

## 1. Direction artistique

Identité : **« Confiance claire --- la gestion commerciale en toute
sérénité »**.

Évoque la fiabilité d'un outil financier sérieux, la simplicité d'un
outil quotidien, la proximité avec les commerçants et la transparence
des opérations. Évite le style jouet, les effets néon, les dégradés
omniprésents, les ombres lourdes, les animations décoratives et les
tableaux surchargés.

## 2. Palette de couleurs

Centralise ces couleurs dans les variables/tokens du projet : - Bleu
nuit principal : `#17324D` --- navigation, titres structurants, boutons
principaux. - Bleu moyen : `#2864A5` --- liens, sélection, actions
secondaires. - Turquoise profond : `#087E83` --- accents discrets et
éléments actifs. - Fond général : `#F4F7FA`. - Surface/cartes :
`#FFFFFF`. - Texte principal : `#172B3A`. - Texte secondaire :
`#617282`. - Bordures : `#E1E8EF`. - Succès : `#218653`. - Attention :
`#B7791F`. - Erreur/action destructive : `#C34242`.

Le bleu nuit porte l'identité. Le turquoise reste un accent. Le vert
indique une opération réellement réussie, l'orange une attention et le
rouge une erreur ou action destructive. Ne communique jamais une
information uniquement par la couleur.

## 3. Typographie et lisibilité

Privilégie Inter ; si elle n'est pas disponible, utilise une police
système sans-serif proche plutôt que d'ajouter inutilement une
dépendance. Titres nets, texte confortable, chiffres financiers faciles
à comparer, libellés courts et français courant. Évite les textes
minuscules et le jargon. Affiche le FCFA lorsque le contexte monétaire
de la boutique le prévoit.

## 4. Composants et espacements

-   Grille régulière, espacements cohérents basés sur 4 ou 8 px.
-   Cartes aux coins modérément arrondis (10 à 14 px), bordures fines et
    ombres très légères.
-   Boutons explicites avec zones tactiles confortables.
-   Une seule famille d'icônes cohérente.
-   États distincts : normal, survol, sélectionné, désactivé,
    chargement, succès et erreur.
-   Évite d'empiler des cartes dans des cartes.
-   Tableaux lisibles sur ordinateur et adaptés au mobile (défilement
    maîtrisé ou lignes/cartes si cela améliore la lecture).

## 5. Responsive mobile-first

De nombreux commerçants utiliseront un téléphone Android. Sur téléphone
: navigation accessible au pouce, actions principales visibles,
formulaires courts, champs confortables, clavier adapté et informations
prioritaires en premier. Aucun tableau illisible ni bouton minuscule.
Sur tablette/ordinateur : navigation latérale claire, contenu de largeur
maîtrisée, tableaux complets et espaces suffisants. Conserve les mêmes
repères, noms et logique sur tous les écrans.

## 6. Principes par page

Applique le système aux pages existantes, sans inventer de nouvelles
fonctions : - **Tableau de bord :** indicateurs hiérarchisés, période
visible, graphiques simples et légendés. Distinguer chiffres du jour, de
la période et cumuls. - **Ventes :** saisie rapide, recherche produit
visible, quantité, prix unitaire, sous-total et total faciles à lire.
Paiement comptant et vente à crédit clairement distingués. Réduire les
étapes sans supprimer les contrôles nécessaires. - **Produits/stock :**
recherche et filtres simples, nom, prix, quantité et unité visibles,
alertes de stock compréhensibles. - **Clients/crédits :** solde,
historique et échéances distingués ; protéger les données personnelles ;
confirmer les actions qui modifient un crédit. - **Dépenses/rapports :**
périodes, catégories et unités visibles. Ne jamais confondre chiffre
d'affaires, trésorerie, dettes et bénéfice. - **Paramètres/abonnement
:** sections simples, état de l'abonnement sans ambiguïté, confirmation
des actions sensibles.

## 7. Confiance et mode hors ligne

Prévois des composants cohérents pour : - Hors ligne : état clairement
signalé. - Synchronisation en cours : progression compréhensible. -
Synchronisé : confirmation discrète, datée si possible. - Échec de
synchronisation : expliquer ce qui reste à synchroniser et proposer une
démarche sûre. - Enregistrement en cours : empêcher les doubles
validations. - Enregistrement réussi : confirmation claire. - Erreur de
saisie : message près du champ concerné.

Ne masque jamais une erreur. Ne donne jamais l'impression qu'une vente
ou un paiement est enregistré si l'opération n'a pas réellement été
validée. Toute action qui modifie ventes, stocks, crédits, paiements ou
abonnement doit conserver les confirmations et contrôles métier déjà
existants.

## 8. Micro-interactions

Animations courtes et discrètes uniquement si elles aident à comprendre
: ouverture d'un panneau, changement d'onglet, confirmation,
actualisation d'un état. Ne ralentis jamais la saisie pendant une forte
activité. Respecte la réduction des animations du système si possible.

## 9. Accessibilité

Contraste suffisant, texte lisible, zones tactiles confortables,
libellés explicites, messages sans jargon, confirmation des actions
irréversibles, prévention des doubles soumissions et navigation clavier
correcte. Ne dépends pas uniquement des couleurs.

## 10. Règles impératives pour le projet réel

Avant de coder : 1. Inspecte le projet existant, son framework, son
architecture, ses composants, ses styles et ses conventions. 2. Repère
les tokens et composants réutilisables. 3. Identifie les pages et
fonctionnalités réellement présentes. 4. Présente les écarts visuels et
les composants à réutiliser avant les modifications.

Pendant le travail : - Ne reconstruis pas l'application et ne crée pas
une maquette isolée. - Ne modifie pas la logique métier, les calculs, la
sécurité, les données ou la synchronisation pour des raisons
visuelles. - Ne supprime aucune fonctionnalité. - Ne remplace pas les
services de données par des données fictives. - Évite les dépendances
lourdes si les outils existent déjà. - Centralise les tokens et
composants partagés. - Préserve le fonctionnement hors ligne et les
usages sur téléphone. - Applique progressivement le même langage visuel
à toutes les pages.

## 11. Méthode

**A --- Audit visuel :** inspecte les pages et composants ; liste les
incohérences. Ne modifie rien pendant cet audit.

**B --- Fondation :** harmonise couleurs, typographies, espacements,
bordures, rayons, boutons, champs, cartes, tableaux, badges d'état et
messages.

**C --- Application :** applique le système aux pages existantes, en
commençant par tableau de bord, ventes, produits/stock, clients/crédits,
dépenses et rapports. Ne change pas la navigation fonctionnelle sans
raison.

**D --- Vérification :** teste mobile, tablette et ordinateur,
formulaires, tableaux, états hors ligne/synchronisation et parcours de
vente. Confirme qu'aucune fonctionnalité métier n'a été cassée.

## 12. Résultat attendu

Je veux une application professionnelle et rassurante, simple à
comprendre, rapide pendant les périodes de forte activité, agréable sur
téléphone, cohérente d'une page à l'autre et transparente sur les
opérations.

**Priorité absolue : confiance, lisibilité, simplicité et fiabilité.**

Commence par l'audit visuel du projet réel. Présente tes constats et ton
plan, puis applique le design progressivement sans détruire ni remplacer
le travail existant.
