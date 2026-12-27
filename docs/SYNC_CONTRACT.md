# Contrat de synchronisation universelle — BOUTIKA-Pro

## Statut et portée

Ce document définit le contrat fonctionnel et technique que toute synchronisation BOUTIKA-Pro doit respecter. Il complète la PR #10 sans remplacer son authentification Firebase, son registre central des boutiques, ses règles Firestore ni ses contrôles d'abonnement.

**Important :** l'enregistrement d'une boutique et de son appareil dans le registre APK (/api/apk/register, /api/apk/heartbeat) confirme l'identité et l'état de l'appareil. Il ne prouve pas, à lui seul, que les données commerciales (ventes, produits, stocks, dépenses, clients) sont intégralement synchronisées.

## 1. Objectif

Toutes les boutiques officiellement enregistrées doivent utiliser le même mécanisme de synchronisation multiappareil, sur Android, tablette et Web. Les données doivent être isolées par identifiant de boutique et par propriétaire Firebase.

## 2. Architecture cible

- Firebase Authentication : identité de l'utilisateur et session vérifiée.
- Cloud Run : validation serveur des identités, droits, opérations sensibles et autorisations d'appareils.
- Firestore : stockage central des données synchronisées.
- SQLite / IndexedDB : stockage local et file d'attente hors connexion.
- Console Admin : visibilité sur les boutiques, appareils, états et erreurs de synchronisation.

Le serveur et les règles Firestore constituent les frontières de confiance. Une vérification effectuée uniquement dans l'interface cliente n'est jamais suffisante.

## 3. Enregistrement central préalable

Toute nouvelle boutique doit être créée avec Internet et confirmée par le serveur central avant d'être considérée comme officiellement enregistrée.

Le serveur doit :
1. vérifier le jeton Firebase et les claims requis ;
2. vérifier le propriétaire et l'identifiant de boutique ;
3. attribuer ou confirmer un identifiant unique et permanent ;
4. enregistrer la boutique et l'appareil autorisé ;
5. retourner un état explicite d'acceptation.

En cas d'indisponibilité du serveur, conserver les informations temporaires localement, mais ne pas afficher la boutique comme enregistrée ou synchronisée. Ne jamais créer un compte local autonome de secours.

Les boutiques historiques sans ownerUid doivent suivre une procédure de migration contrôlée et auditée. Ne pas les rattacher automatiquement à un compte sur la seule base d'un identifiant local ou d'un numéro non vérifié.

## 4. Données concernées

Le périmètre fonctionnel comprend, lorsque ces modules existent dans le produit : profil et paramètres de boutique ; produits, catégories, prix et unités ; niveaux de stock et mouvements de stock ; ventes et lignes de vente ; dépenses ; clients ; dettes et créances ; paiements et historiques associés ; journaux d'opérations et métadonnées nécessaires à la synchronisation.

Les documents de contrôle de la plateforme, abonnements, décisions administratives et journaux d'audit ne doivent pas devenir modifiables par le commerçant au moyen de la synchronisation commerciale.

## 5. Fonctionnement hors connexion

Après enregistrement central et autorisation, l'application doit permettre les opérations commerciales locales prévues par les droits de la boutique, même sans Internet.

Chaque opération locale validée doit être conservée durablement dans SQLite ou IndexedDB et placée dans une file d'attente. La fermeture ou le redémarrage de l'application ne doit pas effacer cette file.

L'interface doit distinguer clairement : enregistré localement ; en attente d'envoi ; envoyé, en attente de confirmation ; synchronisé et confirmé par le serveur ; en conflit ou en erreur, à reprendre.

Ne jamais présenter une opération locale comme synchronisée avant confirmation serveur.

## 6. Protocole de synchronisation

À la reconnexion, le client doit vérifier la connectivité et le jeton Firebase, faire confirmer l'autorisation de la boutique et de l'appareil, envoyer les opérations locales en attente par lots bornés, recevoir un accusé serveur par opération ou lot, marquer comme confirmées uniquement les opérations acceptées, récupérer les changements distants depuis un curseur/version serveur, appliquer les changements dans une transaction locale et conserver les opérations non confirmées pour reprise avec temporisation progressive.

Le protocole doit être reprenable après perte réseau, arrêt du processus ou redémarrage de l'appareil. Il doit limiter la consommation de données mobiles : lots bornés, transferts incrémentaux, absence de rechargement intégral inutile et reprise depuis un curseur validé.

## 7. Identifiants, idempotence et intégrité

Chaque opération commerciale synchronisable doit porter au minimum : operationId globalement unique et stable ; boutiqueId ; deviceId ; entityType et entityId ; type d'action ; date de création client ; version/base de référence lorsque nécessaire ; payload validé ; état local de synchronisation.

Le serveur doit traiter operationId de manière idempotente : une répétition du même envoi ne doit pas créer une seconde vente, dépense, entrée de stock ou sortie de stock.

Les ventes, paiements et mouvements de stock sont des événements métier : ne pas les résoudre par un simple « dernier écrit gagnant ». Préserver l'historique et utiliser des transactions ou règles de résolution métier explicites. Toute correction ou annulation doit être représentée par une opération traçable, sans effacement silencieux de l'événement d'origine.

## 8. Conflits et multiappareils

Tous les appareils autorisés d'une boutique doivent converger vers le même état central. Les changements distants doivent être récupérés sans écraser des opérations locales non confirmées.

Les conflits sur les données de référence (par exemple nom ou description d'un produit) peuvent suivre une règle de version documentée. Les conflits sur quantités, ventes, paiements et mouvements de stock doivent utiliser des opérations atomiques et auditables, jamais une fusion aveugle de snapshots.

Une boutique ne peut lire ou modifier que les données de son propre boutiqueId, sous réserve des droits de son utilisateur et de l'état d'accès approuvé.

## 9. Sécurité et isolation

Chaque lecture/écriture doit être protégée côté serveur et/ou par des règles Firestore strictes : session Firebase valide ; UID propriétaire ou rôle employé explicitement autorisé ; boutique existante et autorisée ; appareil autorisé lorsque le protocole l'exige ; état d'accès et abonnement conformes ; validation de schéma et limites de taille ; isolation interboutiques par boutiqueId.

Les clients ne peuvent jamais modifier eux-mêmes ownerUid, le statut d'approbation, l'abonnement, les droits, les décisions Admin ou les journaux d'audit. Les contrôles doivent être testés avec des accès autorisés et refusés.

## 10. Console Admin et observabilité

La Console Admin doit pouvoir afficher, à partir de données réellement persistées : boutiques et UID propriétaires ; appareils enregistrés, dernière activité et révocation ; dernière synchronisation commerciale confirmée ; nombre d'opérations en attente côté serveur, si connu ; erreurs, conflits et dernières tentatives ; version de l'application.

Ne pas déduire qu'une boutique est « synchronisée » du seul heartbeat de l'appareil. Séparer explicitement l'état de présence appareil et l'état de synchronisation des données commerciales.

## 11. Préservation et reprise

- Ne supprimer aucune donnée locale tant que son accusé serveur n'a pas été persisté localement.
- Ne jamais vider la file d'attente à la simple réception d'une réponse HTTP réussie si le contenu ne confirme pas les opérations.
- Prévoir reprise idempotente après délai d'attente ambigu.
- Détecter les curseurs invalides et permettre une resynchronisation contrôlée sans effacer les opérations locales en attente.
- Journaliser les erreurs sans exposer PIN, jetons, secrets ni données sensibles.

## 12. Tests d'acceptation obligatoires

Sur un projet et des comptes de test :
1. créer au moins deux boutiques distinctes et vérifier leur isolation ;
2. enregistrer plusieurs appareils pour une même boutique ;
3. créer une vente sur l'appareil A et vérifier sa réception sur B ;
4. vérifier la mise à jour cohérente des stocks sur tous les appareils ;
5. effectuer des opérations hors ligne, fermer et redémarrer l'application, puis se reconnecter ;
6. vérifier que toutes les opérations en attente sont reprises ;
7. répéter volontairement l'envoi d'une opération et vérifier l'absence de doublon ;
8. interrompre le réseau pendant un envoi et vérifier la reprise ;
9. tester des écritures simultanées sur le stock et vérifier l'intégrité ;
10. vérifier les refus d'accès à une autre boutique ;
11. vérifier les refus d'un appareil révoqué ou d'une boutique suspendue ;
12. vérifier que l'Admin distingue heartbeat appareil et synchronisation commerciale confirmée ;
13. vérifier la conservation des données locales après toutes les erreurs simulées.

## 13. Critères de livraison

La synchronisation universelle n'est déclarée opérationnelle que lorsque les tests ci-dessus passent sur Android et Web, et que le comportement tablette est couvert par le même parcours Web ou natif correspondant.

Une compilation réussie, un heartbeat réussi ou l'inscription d'une boutique dans le registre APK ne constituent pas une preuve de synchronisation des données commerciales.

Aucune migration destructive, fusion dans main ou mise en production ne doit être effectuée avant validation des tests de sécurité, d'intégrité et de synchronisation.