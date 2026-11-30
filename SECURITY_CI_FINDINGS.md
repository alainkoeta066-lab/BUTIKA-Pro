# Résultats CI — première exécution de la branche sécurité

Date : 2026-11-29
Branche : `security/hardening-phase-1`
Exécution GitHub Actions : `46277060012`

## Résultats observés

### 1. Analyse des dépendances — échec réel à traiter
L'installation `npm ci` a réussi, mais `npm audit --audit-level=high` a détecté 8 vulnérabilités : 4 modérées et 4 élevées.

Les vulnérabilités élevées signalées concernent `@grpc/grpc-js` (version verrouillée 1.9.16, plage signalée jusqu'à 1.13.5), dépendance transitive de Firebase Firestore.

Les vulnérabilités modérées signalées concernent `glob` et `minimatch`, transitives de `workbox-build` / `vite-plugin-pwa`.

Ne pas lancer `npm audit fix --force` aveuglément : npm annonce des changements majeurs ou des rétrogradations incompatibles (notamment Firebase 9.14.0 et vite-plugin-pwa 1.1.0). La correction doit être faite par mise à jour compatible, overrides justifiés si nécessaire, puis tests de build et de fonctionnement PWA.

### 2. Analyse des secrets — échec d'autorisation du workflow, pas un résultat de fuite
Gitleaks n'a pas pu démarrer son analyse PR : GitHub a répondu 403 `Resource not accessible by integration` lors de la lecture des commits de la Pull Request. Le workflow ne disposait pas de la permission `pull-requests: read`.

Le workflow a été corrigé pour ajouter cette permission minimale. Aucun résultat de détection de secret n'a été obtenu lors de cette première exécution.

### 3. Compatibilité Node.js
La première exécution utilisait Node.js 22 alors que plusieurs paquets Firebase verrouillés déclarent Node.js `>=24.12.0`. Le workflow et `package.json` sont désormais alignés sur Node.js 24.12.0.

## Prochaine validation

- Relancer les contrôles après ce correctif de workflow.
- Lire le rapport complet `npm audit` sur Node.js 24.12.0.
- Mettre à jour les dépendances vulnérables sans `--force` et sans rétrograder les briques de l'application.
- Obtenir un résultat Gitleaks réel avant de conclure qu'aucun secret n'est exposé.
- Exécuter lint, tests unitaires et build indépendamment de l'audit afin de conserver un diagnostic complet.

## Règle de sécurité

Un pipeline rouge n'est pas à contourner en désactivant les contrôles. Il doit rester rouge tant qu'une vulnérabilité élevée n'est pas corrigée ou formellement évaluée et acceptée avec justification.


## Mise à jour — lockfile synchronisé

Le lockfile a été régénéré avec `npm install --package-lock-only --ignore-scripts --no-audit --no-fund` sous Node.js 24.12.0, puis commité sur la branche sécurité. La prochaine exécution CI doit confirmer que `npm ci` fonctionne et révéler le rapport d'audit actuel. La synchronisation du lockfile ne signifie pas que les vulnérabilités npm ont été corrigées.


## Mise à jour — correctifs de dépendances ciblés

Les avis npm identifiaient :
- `@grpc/grpc-js` vulnérable dans la version verrouillée 1.9.16 ; le projet verrouille désormais 1.14.7.
- `glob` vulnérable dans la branche Workbox ; le verrouillage force désormais glob 14.0.6.
- `minimatch` vulnérable sous 11.0.1 ; le verrouillage force désormais minimatch 11.0.9 dans la chaîne glob corrigée.

Les versions retenues dépassent les versions corrigées publiées pour les avis consultés. Les overrides ont été appliqués dans `package.json` et le lockfile a été régénéré. Le contrôle npm audit et le build doivent être relancés sur ce nouveau lockfile avant de considérer les alertes résolues.

## Mise à jour — validation CI après overrides (30 novembre 2026)

Exécution GitHub Actions : `46278566870` sur le commit `7da41d0e72e691570c125e49afaba30ca877b338`.

Résultat global : **success**.
- Installation des dépendances verrouillées : réussie.
- TypeScript : réussi.
- Tests unitaires : réussis.
- Build de production : réussi.
- `npm audit --audit-level=high` : réussi.
- Gitleaks sur l'historique du dépôt : réussi.

Cette validation confirme l'état des dépendances et du code testé à ce commit. Elle ne couvre pas les règles Firestore. Le correctif Firestore du 30 novembre a été commité après cette exécution ; une nouvelle CI et des tests Firebase Emulator restent nécessaires.
