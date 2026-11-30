# BOUTIKA AI — Security audit and hardening plan

Date: 2026-11-29
Target branch: main
Working branch: security/hardening-phase-1
Status: initial source review; no runtime security fix is claimed by this document.

## Executive summary

BOUTIKA AI handles commercially sensitive information (sales, cash totals, customer contacts, credit balances, expenses, stock and subscription payments). Security must be enforced server-side and by Firestore Security Rules; frontend checks are not security boundaries.

The repository already contains a default-deny Firestore rule and detailed document validation. This is a useful foundation, but it is not proof that the deployed rules match the source or that every write path is safe.

## Confirmed findings from source review

### Critical — unauthenticated AI endpoint
- `server.ts` exposes `POST /api/assistant` without verifying a Firebase ID token.
- `src/services/assistantApi.ts` does not attach an Authorization bearer token.
- The endpoint accepts a client-supplied snapshot and history. A caller can forge the business context and trigger Gemini usage.
- The endpoint has no application-level rate limiting or per-user quota enforcement.
- The server uses a 2 MB JSON body limit, which is unnecessarily large for a text assistant request.
- CORS allows broad `.run.app` and `.web.app` origins rather than an explicit deployment allowlist.

Impact: unauthorized API use, quota/cost exhaustion, and untrusted AI answers based on forged data. The route currently appears read-only, but its output must never be treated as authoritative accounting data.

### High — client-supplied financial context
- `validateAssistantPayload` checks basic shape and normalizes arrays, but it does not prove that the caller owns the supplied boutique or that the submitted sales, balances, products and expenses are authentic.
- Filtering arrays by the submitted boutique ID is not an authorization check.
- The server should derive the authenticated UID from a verified token, verify boutique ownership against Firestore, and build assistant context from authoritative Firestore records. Never trust financial totals supplied by the browser/app.

### High — sensitive information sent to the AI provider
- `buildShopAssistantContext` includes customer names, phone numbers, cities, debt balances, sales, product prices, supplier details and shop profile information.
- Minimize data before sending it to an external model. Use pseudonymous customer references and aggregate figures unless identifying details are essential to answer a specific request.
- Document retention, provider processing and merchant consent before production use.

### Medium — broad CORS and missing HTTP hardening
- The origin check uses suffix checks for hosting domains and `startsWith(APP_URL)`; use parsed URL origins and an explicit allowlist.
- Add security headers, explicit OPTIONS handling, request timeouts and consistent generic error responses.
- Do not return raw upstream Gemini error messages to clients.

### Medium — persistent Firestore cache on shared devices
- `src/firebase.ts` enables persistent local Firestore cache. This may retain business records on a device after logout.
- Decide whether shared-device use is supported. If it is, use a safe cache strategy and a tested sign-out/device handover procedure. Do not simply clear persistence without validating offline requirements.

### Review required — Firestore rules and privileged roles
- The rules include a default deny, verified-email checks, owner checks and data-shape validators.
- Review every collection and every update transition, not just document shape. In particular, ensure users cannot change `ownerUid`, boutique identity, payment confirmation, subscription status, admin roles or historical financial values after creation.
- Verify that the `admins/{uid}` role cannot be self-created or self-escalated, and that super-admin identity is not trusted solely from a client-side email constant.
- Add emulator tests for cross-tenant reads/writes, privilege escalation, immutable fields, invalid money values and payment status transitions.

## Required architecture for a safe AI endpoint

1. Require `Authorization: Bearer <Firebase ID token>`.
2. Verify token signature, issuer, audience, expiry and revocation using Firebase Admin SDK or an equivalent supported server-side verifier.
3. Resolve the boutique ID from the request, then authorize ownership or an explicitly assigned role on the server.
4. Load the relevant boutique records from Firestore on the server using the verified identity/privileged server credentials; do not accept a financial snapshot as truth.
5. Apply per-UID and per-IP rate limits, quotas, concurrency limits and request-size limits.
6. Minimize personal data before sending context to Gemini.
7. Return generic errors; log security events without logging tokens, API keys, customer data or full prompts.
8. Keep AI strictly advisory. All money calculations and all writes must remain in validated deterministic business services, with explicit merchant confirmation.

## Implementation gates

- Do not deploy until Firebase rules emulator tests pass.
- Do not deploy until unauthenticated, expired-token, wrong-owner and forged-snapshot tests fail closed.
- Do not deploy until dependency audit, secret scanning, type-check, unit tests and production build pass.
- Rotate any credential found in repository history or logs. Firebase web API keys are identifiers intended for client use, but must be restricted to the correct APIs and application domains; server secrets must never use the `VITE_` prefix.
- Require a production backup and tested restore before migrations or financial schema changes.

## Important status

This branch currently contains the audit and automated security checks only. The vulnerable AI route is not yet fixed by this document. Do not describe BOUTIKA AI as secure or production-ready until the implementation gates above have been completed and tested.


## Mise à jour — API IA (branche de sécurité, non encore validée en CI)

Le code de la branche inclut désormais une première couche runtime :
- Firebase ID token requis et signature RS256 vérifiée avec les certificats publics Secure Token.
- Contrôle des claims issuer, audience, exp, iat, auth_time, subject et email_verified.
- Vérification de l'ownership via le document Firestore `boutiques/{boutiqueId}` lu avec le jeton utilisateur.
- CORS exact, JSON 256 Ko, limite de débit locale 12 requêtes/minute/UID, erreurs génériques.
- Minimisation des champs personnels transmis à Gemini.
- Le snapshot demeure non fiable et n'est pas recalculé depuis Firestore. Les chiffres IA restent provisoires.

### Configuration serveur à effectuer avant les tests
`FIREBASE_PROJECT_ID`, `FIRESTORE_DATABASE_ID`, `APP_URL`, `APP_ALLOWED_ORIGINS` (si plusieurs origines), `GEMINI_API_KEY`.

### Vérifications manquantes
- Vérification de révocation des jetons et comptes désactivés.
- Rate limiting partagé multi-instance.
- Lecture et agrégation des données commerciales depuis Firestore côté serveur.
- Tests automatisés de jetons invalides/expirés, ownership, CORS, rate limit et données falsifiées.
- CI complète : le lockfile est actuellement désynchronisé et bloque `npm ci`. Gitleaks a réussi sur les commits examinés, mais cela ne constitue pas un audit de tous les secrets de l'historique complet du dépôt.

## Mise à jour — revue des règles Firestore (30 novembre 2026)

Correctifs appliqués sur la branche sécurité :
- **Élévation de privilèges administrateur :** auparavant, tout compte déjà reconnu comme administrateur pouvait créer ou modifier des documents `admins/{uid}`. Les opérations create/update sont maintenant réservées au super-administrateur.
- **Questions non prises en charge :** la création vérifie maintenant l'ownership réel de la boutique ciblée et la concordance de `ownerUid`.
- **Cohérence multi-boutique :** les règles list des documents boutique et des huit sous-collections exigent maintenant que le champ `boutiqueId` corresponde au segment du chemin Firestore, en plus du contrôle du propriétaire vérifié.

### Validation encore obligatoire
La CI actuelle ne compile pas les règles Firestore et ne remplace pas le simulateur. Il faut ajouter/configurer Firebase Emulator et des tests automatisés couvrant au minimum : création d'admin par admin ordinaire (refus), création par super-admin (autorisation), question rattachée à une boutique tierce (refus), lecture inter-boutique, document dont `boutiqueId` contredit le chemin, et mutations des champs financiers/ownership immuables. Le PR reste en brouillon jusqu'à ces validations.
