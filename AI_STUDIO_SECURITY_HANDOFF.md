# AI Studio handoff — BOUTIKA AI security hardening

The active security review is being tracked on branch `security/hardening-phase-1`.

Read `SECURITY_AUDIT_AND_PLAN.md` before changing code.

Rules for the implementation:
- Never push changes to `main` directly; work on the security branch and use a pull request.
- Do not claim absolute security or production readiness.
- Do not weaken Firestore rules to make tests pass.
- Do not trust boutique IDs, owner UIDs, balances, totals, sales, stock or client data supplied by the frontend.
- Do not put secrets in source code or any `VITE_*` variable.
- Preserve offline workflows, current merchant data and existing app behavior.
- Every money-related mutation must be validated server-side or by a trusted deterministic service, be atomic where required, and be auditable.
- All AI suggestions are advisory. AI must not directly alter money, stock, credits, payments or subscriptions.
- Add automated tests for every security fix, including unauthenticated calls, expired/invalid tokens, cross-boutique access, forged snapshots, rate limits and Firestore rule boundaries.
- Do not merge until CI, Firebase Emulator tests, build and manual security review pass.

First implementation priority:
1. Secure `POST /api/assistant`: Firebase ID-token verification, verified identity, server-side boutique ownership authorization, rate limiting, request size limits, strict CORS, generic error handling.
2. Replace client-provided financial snapshot as source of truth with server-side Firestore reads scoped to the verified owner.
3. Minimize customer personal data sent to the AI provider.
4. Review Firestore write rules for immutable ownership/financial fields and admin privilege escalation.
5. Add Firestore Emulator tests and security regression tests.

Important: The current branch initially contains the audit, plan and CI checks. These are not a replacement for the runtime fixes listed above. Verify each implementation and its tests before marking an item complete.


## Mise à jour — authentification de l'API IA

La branche de sécurité ajoute maintenant :
- Envoi du Firebase ID token depuis le client connecté.
- Vérification cryptographique RS256 du jeton Firebase côté serveur avec les certificats publics Google.
- Contrôle de l'émetteur, du projet destinataire, de l'expiration, de l'heure d'émission, de l'identité et de l'adresse e-mail vérifiée.
- Lecture du document `boutiques/{boutiqueId}` avec le jeton de l'utilisateur afin de confirmer que son `ownerUid` correspond à l'UID authentifié.
- Limite provisoire de 12 requêtes par utilisateur et par minute dans chaque instance serveur.
- CORS limité à des origines exactes configurées, JSON limité à 256 Ko et réponses d'erreur génériques.
- Réduction des données personnelles envoyées au modèle : numéros de téléphone et noms des clients sont masqués, profil propriétaire et mémoires libres sont exclus.

### Variables serveur obligatoires

Configurer dans l'environnement du serveur (jamais dans une variable `VITE_*`) :
- `FIREBASE_PROJECT_ID=strong-gearbox-c3bk6`
- `FIRESTORE_DATABASE_ID=ai-studio-5ff790a9-b779-478b-92d3-2af895574b7d`
- `APP_URL` avec l'origine exacte de l'application web, et éventuellement `APP_ALLOWED_ORIGINS` avec une liste séparée par des virgules d'origines exactes.
- `GEMINI_API_KEY` côté serveur uniquement.

### Limites connues — ne pas ignorer

- Le contrôle de révocation Firebase (jetons révoqués ou comptes désactivés) n'est pas encore implémenté ; le jeton est toutefois limité par son expiration Firebase.
- Le limiteur est en mémoire locale à une instance. Il ne constitue pas un quota global sur plusieurs instances Cloud Run ; ajouter un stockage partagé ou une protection périphérique avant la production.
- Le snapshot commercial reste fourni par le client. L'API vérifie l'identité et la propriété de la boutique, mais ne certifie pas encore les chiffres envoyés. Les réponses IA ne doivent donc jamais servir de preuve comptable ni déclencher une écriture.
- La lecture serveur de toutes les données Firestore, les quotas globaux, les tests de sécurité automatisés et les tests de non-régression restent à faire.
- Cette étape ne doit pas être déployée tant que les variables serveur, le build, les tests et les essais avec comptes autorisés/non autorisés n'ont pas été validés.


## Mise à jour — synchronisation du lockfile

Le fichier `package-lock.json` a été régénéré par npm 11 sous Node.js 24.12.0, sans exécuter de scripts de cycle de vie, puis enregistré sur la branche sécurité. Le workflow temporaire utilisé pour cette opération a été supprimé immédiatement après afin de ne pas conserver une permission d'écriture automatisée inutile.

## Mise à jour — règles Firestore renforcées (30 novembre 2026)

Une revue des règles existantes a révélé deux points sensibles, corrigés sur cette branche :
- Les opérations de création/mise à jour de `admins/{uid}` sont désormais réservées au super-administrateur. Un administrateur ordinaire ne peut plus promouvoir un autre compte en administrateur via les règles Firestore.
- La création d'une question non prise en charge exige maintenant que le compte soit réellement propriétaire de la boutique référencée, et pas seulement qu'un document boutique portant cet ID existe.
- Les règles de lecture de la boutique et de ses huit sous-collections vérifient désormais l'UID propriétaire vérifié ainsi que la cohérence entre `resource.data.boutiqueId` et l'ID de boutique présent dans le chemin Firestore.

Ces changements ont été appliqués dans `firestore.rules` sur la branche `security/hardening-phase-1`. Ils doivent encore passer les tests Firestore Emulator et une revue des flux d'administration avant toute fusion. Ne pas fusionner ni déployer sur la seule base du build TypeScript.


## Protocole anti-conflit ChatGPT ↔ AI Studio (obligatoire)

**Source de vérité :** le dépôt GitHub `alainkoeta066-lab/BUTIKA-Pro`, la branche de travail `security/hardening-phase-1` et ses commits. Une conversation, un brouillon local ou un aperçu AI Studio n'est pas la source de vérité. AI Studio ne voit pas automatiquement les changements distants : il doit synchroniser/récupérer la branche et vérifier les fichiers.

### Avant chaque session ou modification
1. Vérifier le dépôt et la branche : `git remote -v`, `git status --short --branch`, `git branch --show-current`.
2. Récupérer les nouveautés : `git fetch origin`, puis comparer la branche locale à `origin/security/hardening-phase-1`. Ne pas écraser de changements locaux non commités.
3. Lire ce fichier, `COLLABORATION_PROTOCOL.md` et `SECURITY_AUDIT_AND_PLAN.md`.
4. Examiner `git log -5 --oneline --decorate` et `git diff` (y compris la différence avec la branche distante).
5. Rechercher les fonctions/services déjà présents avant d'en créer un nouveau.

### Règles d'écriture
- Pour ce chantier, travailler uniquement sur `security/hardening-phase-1`. Ne jamais pousser directement sur `main`, fusionner le PR ou déployer sans validation explicite.
- Avant de modifier un fichier, récupérer sa version la plus récente et vérifier qu'elle n'a pas changé depuis sa lecture. Si le fichier ou sa branche a évolué, **arrêter l'écriture**, comparer les changements et les réconcilier d'abord.
- Faire des modifications ciblées/minimales. Ne jamais remplacer un fichier entier avec une copie ancienne ni supprimer le travail de l'autre assistant.
- Éviter les modifications simultanées du même fichier. Une seule session écrit/commit/push à la fois ; l'autre attend, puis refait `git fetch` et relit le diff.
- Ne pas dupliquer une fonction, un service, une règle ou un test existant : rechercher d'abord et réutiliser l'implémentation présente.
- Ne jamais retirer/contourner une règle Firestore, un contrôle d'accès, un test ou un workflow de sécurité pour faire passer le build. Toute modification de ce type exige justification, tests et documentation de l'impact.
- Ne pas toucher aux données réelles, secrets, identifiants clients ou configurations de production. Ne jamais committer de clés/API secrets.

### Après chaque lot de changements
1. Examiner `git diff --check` et `git diff`; confirmer que seuls les fichiers prévus sont modifiés.
2. Exécuter les tests pertinents et noter clairement ceux qui n'ont pas pu être exécutés.
3. Committer avec un message descriptif, pousser la branche, puis noter le SHA du commit.
4. Mettre à jour `AI_STUDIO_SECURITY_HANDOFF.md` : date, SHA, fichiers touchés, résumé, tests réussis/échoués/non exécutés et risques restants.
5. Informer l'autre assistant des fichiers et du commit ; l'autre assistant doit ensuite récupérer le dernier commit avant toute nouvelle modification.

### Désaccord ou changement concurrent
Ne pas choisir automatiquement une version et ne pas écraser. Suspendre les modifications, comparer les deux diffs, préserver les deux apports utiles, résoudre explicitement les conflits puis tester. Si l'intention d'une modification n'est pas claire, demander au propriétaire du projet avant de supprimer ou changer le comportement.

### Conditions de fusion
Le PR reste en brouillon tant que les règles Firestore n'ont pas été testées avec Firebase Emulator, que les tests de sécurité et la CI ne sont pas passés et que la revue humaine n'a pas été faite. Un build réussi seul ne valide pas la sécurité.
