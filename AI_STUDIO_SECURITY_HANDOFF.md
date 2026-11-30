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
