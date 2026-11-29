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
