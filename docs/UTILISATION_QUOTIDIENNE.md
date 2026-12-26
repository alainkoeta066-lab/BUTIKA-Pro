# BOUTIKA-Pro — utilisation quotidienne

Ce guide décrit le fonctionnement attendu après déploiement du backend Cloud Run et configuration de `VITE_API_BASE_URL`.

## 1. Première inscription d'une boutique

1. Le commerçant installe l'APK et se connecte à Internet.
2. Il remplit le formulaire d'inscription et crée son accès local.
3. L'application enregistre d'abord la boutique auprès du registre central.
4. La boutique apparaît dans la console, onglet **Boutiques APK**, avec le statut **En attente**.
5. Tant que l'administrateur n'a pas approuvé l'essai, les fonctions de gestion restent verrouillées. Les données locales déjà présentes ne sont pas effacées.

Une inscription nouvelle n'est jamais créée hors ligne. Si le serveur central est inaccessible ou non configuré, l'application doit refuser l'inscription au lieu de créer un compte isolé.

## 2. Validation de l'essai de 48 heures

1. L'administrateur ouvre la boutique en attente dans **Boutiques APK**.
2. Il vérifie le commerçant et la demande.
3. Il choisit **Accorder l'essai gratuit de 48 h**.
4. Le serveur fixe lui-même la date de début et l'expiration, puis enregistre l'opération dans le journal d'audit.
5. La boutique récupère son autorisation à la prochaine synchronisation, ou lorsque le commerçant appuie sur **Vérifier le statut**.

L'essai ne peut être accordé qu'une seule fois par boutique. Une validation de paiement suit un parcours distinct.

## 3. Ajouter un appareil

1. Le commerçant installe l'application sur le nouvel appareil et s'identifie avec les informations de la boutique.
2. Le nouvel appareil apparaît dans la console comme **En attente d'autorisation**.
3. L'administrateur vérifie l'appareil et choisit **Restaurer / autoriser l'appareil**.
4. L'appareil récupère son autorisation à la synchronisation suivante.

Un appareil révoqué reste visible dans la console et ne peut plus synchroniser les commandes de gestion.

## 4. Utilisation quotidienne hors ligne

Après une première autorisation centrale valide :

- les ventes, produits, clients et dépenses continuent de fonctionner localement ;
- une coupure Internet temporaire n'efface pas les données ;
- la synchronisation centrale reprend au retour du réseau ;
- les commandes et changements distants sont reçus uniquement lorsque l'appareil se reconnecte.

La synchronisation de l'APK est actuellement périodique (environ toutes les 5 minutes), avec une vérification manuelle disponible. La console rafraîchit sa liste de boutiques APK toutes les 30 secondes.

## 5. Contrôle à distance depuis la console

L'administrateur peut :

- approuver l'essai de 48 heures ou un paiement ;
- suspendre, réactiver ou bloquer une boutique ;
- révoquer ou réautoriser un appareil ;
- envoyer une annonce à toutes les boutiques APK ou à une boutique précise ;
- demander le rechargement de la configuration globale et des paramètres propres à une boutique ;
- consulter les appareils, versions déclarées, photos de profil synchronisées et journaux d'audit.

Les annonces et paramètres sont livrés à la prochaine synchronisation en ligne. Les commandes sont limitées à des actions prévues par l'application : aucun code arbitraire n'est exécuté sur le téléphone.

## 6. Expiration et renouvellement

Lorsque la date d'expiration d'un abonnement autoritaire est atteinte, le serveur renvoie le statut **Expiré** et l'application verrouille l'accès de gestion. Les données locales restent intactes. L'administrateur valide le renouvellement depuis la console.

## 7. Mises à jour de l'application

Il faut distinguer deux types de changements :

- **Configuration distante** : messages, options et paramètres déjà prévus dans le code. Ils peuvent être transmis sans réinstaller l'APK.
- **Nouveau code JavaScript / interface** : une solution de mise à jour à chaud signée et auto-hébergée peut éviter une réinstallation pour les changements de la couche web.
- **Code natif Android ou nouveaux plugins** : un nouvel APK signé reste nécessaire et Android exige une installation autorisée par l'utilisateur.

Le mécanisme actuel de publication d'APK demande une installation Android ; il ne réalise pas une installation native silencieuse.

## 8. Vérifications avant ouverture aux commerçants

Ne pas distribuer l'APK de production tant que ces points ne sont pas vérifiés :

- URL Cloud Run présente dans `VITE_API_BASE_URL` ;
- Firestore Admin SDK accessible au compte de service Cloud Run ;
- secrets `ADMIN_SESSION_SECRET` et `APK_REGISTRY_TOKEN_SECRET` présents dans Secret Manager ;
- Code Maître initialisé depuis la console et modifiable ;
- test réel sur Android : inscription en ligne, approbation 48 h, ventes hors ligne, reprise réseau, annonce distante, révocation et renouvellement ;
- APK Release signé avec le bon keystore.

Le workflow de déploiement Cloud Run est manuel et protégé par une confirmation explicite. Il n'a pas été lancé automatiquement.
