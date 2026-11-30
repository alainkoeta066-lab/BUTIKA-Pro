# AI Studio — À lire avant toute intervention sur BOUTIKA AI

Tu interviens sur le dépôt GitHub `alainkoeta066-lab/BUTIKA-Pro`. Avant de proposer ou modifier du code :

1. Synchronise le dépôt et vérifie que tu es sur `security/hardening-phase-1` (pas `main`). N'écrase aucune modification locale.
2. Lis intégralement `COLLABORATION_PROTOCOL.md`, `AI_STUDIO_SECURITY_HANDOFF.md` et `SECURITY_AUDIT_AND_PLAN.md` depuis cette branche.
3. Vérifie les derniers commits et les diffs. Le handoff documente le travail déjà réalisé par ChatGPT ; confirme que tu vois ces changements dans les fichiers réels et que ta copie locale les contient.
4. Ne duplique pas les fonctions et ne remplace pas de fichiers par une ancienne version. En cas de changement concurrent, arrête-toi et réconcilie les diffs.
5. Ne modifie ni `main`, ni le déploiement, ni le PR (pas de merge) sans autorisation explicite.

## Travail déjà réalisé par ChatGPT — à vérifier dans le code

- API IA : ajout de l'envoi du Firebase ID token côté client et d'une vérification serveur RS256 des jetons Firebase (claims issuer/audience/expiration/émission/identité/email vérifié).
- Autorisation : contrôle de propriété de `boutiques/{boutiqueId}` à partir de l'UID authentifié.
- Protection HTTP : CORS par origines exactes, JSON limité à 256 Ko, limite provisoire de 12 requêtes/minute/UID/instance, réponses d'erreur génériques et en-têtes de sécurité.
- Confidentialité : minimisation/pseudonymisation de données client transmises à Gemini ; le snapshot commercial client reste toutefois non fiable et non certifié.
- Dépendances : lockfile régénéré et overrides de dépendances documentés.
- Firestore : création/mise à jour des documents admins réservée au super-admin ; création de questions non prises en charge liée à l'ownership réel ; règles de lecture list renforcées par contrôle du propriétaire et cohérence du boutiqueId.
- Documentation : handoff, audit sécurité et constats CI mis à jour.

## Ta mission maintenant : audit de réception, pas réécriture

Réponds en distinguant clairement :
A. **Vu sur GitHub** : fichiers et sections exactes que tu as lus, branche et SHA du dernier commit observé.
B. **Présent dans ta copie AI Studio** : oui/non pour chaque changement ci-dessus. Si non, explique comment synchroniser sans écraser le travail local.
C. **Pris en compte** : quels changements ton contexte/projet utilise effectivement ; ne prétends pas qu'une simple lecture signifie que le code a été intégré ou testé.
D. **Contrôle indépendant** : vérifie dans les sources réelles que les modifications sont présentes et cohérentes ; signale toute divergence, régression ou doublon potentiel.
E. **Validation** : tests exécutés avec résultats précis ; tests manquants (notamment Firebase Emulator, tests de règles, CI et revue de sécurité).
F. **Prochaine étape proposée** : liste les actions ciblées, sans modifier de fichier avant de présenter les divergences et d'obtenir l'accord du propriétaire.

Important : ne dis pas « tout est pris en compte » sans preuve. Ne marque pas la sécurité comme terminée : révocation des jetons, rate limiting global, lecture serveur Firestore des données commerciales et tests Emulator restent des points ouverts. Ne fusionne et ne déploie rien.
