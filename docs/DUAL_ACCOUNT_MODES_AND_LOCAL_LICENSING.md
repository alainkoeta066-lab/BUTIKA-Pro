# BOUTIKA-Pro — dual onboarding and local subscription specification

Status: implementation contract for branch `feat/local-mode-google-onboarding-2026-12-27`.

## Product decision

New merchants choose one of two explicit account modes. The modes must never silently fall back into one another.

### A. Google / supervised mode
- Start the native Firebase Google sign-in flow from inside the Android app (Android account chooser / native credential flow); do not open an external browser unless the platform requires a documented fallback.
- Require a Firebase authenticated user and a verified Google email.
- Do not create a local account when Google sign-in, Firebase initialization, network access, or server enrollment fails.
- Create the shop through the central server and wait for confirmed server registration before entering the merchant workspace.
- Record the Firebase UID, verified email, shop ID, device ID, registration timestamp, and enrollment status in the central registry. Never send passwords, OAuth access tokens, or ID tokens to the Admin Console as profile data. ID tokens may only be sent over TLS to authenticate API requests.
- The Admin Console supervises this mode.

### B. Local / independent mode
- Restore the existing isolated local-account capability; do not require Firebase, Google, SMS, or a server for initial local account creation.
- Use the existing `createLocalPhoneAccount` / isolated-shop database service and the existing local PIN hashing/lockout implementation.
- Explicitly label the account as local and do not register it in the central shop/device registry.
- Do not fall back to local mode automatically after a failed Google sign-in.
- A local account must not receive paid access merely because the user selected a paid plan during registration.

## Local subscriptions and activation

Plans:
- Standard: 2,000 F CFA / 30 days.
- Premium: 5,000 F CFA / 30 days.
- Business: 10,000 F CFA / 30 days.
- Optional discovery trial: 2 days, only if explicitly retained in product configuration.

For a paid local plan:
1. Create the local shop in a pending-activation state.
2. Display the administrator's configured Orange Money contact number and clear instructions to call after payment. Do not hardcode a personal phone number in source code.
3. The administrator issues a one-time activation code for the exact plan and shop after checking payment.
4. The app validates a signed, shop-bound, plan-bound, time-bounded licence. The signing private key must never be embedded in the APK; only a public verification key may ship in the app. Never store reusable plan passwords or plaintext master codes in the APK.
5. Activation lasts 30 days from the validated activation time. Renewal requires a new licence/code.
6. When the subscription expires, block write/paid operations but preserve read-only access and encrypted export/backup. Never delete merchant data because of expiry.

The activation design must include replay protection and must reject a code issued for another shop, plan, or validity period. If offline validation cannot securely enforce one-time use, document that limitation and require periodic online redemption or signed licence state.

## Expiry and updates
- Local mode stores subscription state and expiry locally and checks it at startup and before every protected write operation.
- Expired local mode: read-only viewing and export remain available; create/update/delete sales, products, stock, expenses, orders, and other paid operations are blocked with a renewal screen.
- Local mode does not receive remote admin commands or automatic remote feature updates.
- Show a non-blocking reminder at a reasonable interval that new features and updates may be available by contacting the administrator.
- Security updates must not be withheld solely because the account is local.

## Existing-code findings to address
- `src/services/localMerchantAuth.ts` already contains `createLocalPhoneAccount`, isolated shop persistence, PIN hashing, and login lockout. The registration UI currently does not expose this creation path.
- `AuthAndBillingFlow.handleRegisterSubmit` currently rejects registration unless Google or Firebase phone authentication has succeeded.
- `App.tsx.handleCompleteOnboarding` currently rejects any new shop without a Firebase authenticated user. A distinct local creation callback is required; do not weaken the Google/server enrollment guard to make local registration work.
- The current local account creation service marks the selected subscription as active. This must be changed before wiring it to paid local signup, otherwise paid access would be granted without administrator validation.
- Current Google error messages show Firebase initialization/auth failure. Diagnose Firebase app initialization, native plugin availability, Android OAuth client configuration, SHA-1/SHA-256 fingerprints, and native account chooser behavior independently of local mode.

## Required test matrix

1. Google sign-in success -> verified Firebase identity -> central enrollment confirmed -> Admin Console registry entry.
2. Google sign-in cancelled/failed or Firebase unavailable -> visible diagnostic; no local account and no shop created.
3. Server enrollment unavailable -> no success screen and no duplicate shop; retry is idempotent.
4. Local signup with no Firebase/network -> isolated local account and shop created; no central registry entry.
5. Local paid signup -> pending activation; all paid writes remain blocked until a valid licence is redeemed.
6. Wrong plan, wrong shop, expired, malformed, tampered, and replayed activation licences -> rejected.
7. Valid Standard/Premium/Business licence -> correct plan and exactly 30-day validity.
8. Expired local plan -> read-only access and export work; all protected writes are blocked; no data deletion.
9. Local update reminder appears at configured interval; no remote update or admin supervision is implied.
10. Existing local login, backup restore, and legacy migration continue to work.

## Delivery guardrails
- Work on this feature branch only; do not modify `main`, merge, or deploy Cloud Run as part of this change.
- Keep Google and local account flows isolated.
- Do not publish a new APK until CI passes and the two signup paths plus expiry behavior have been tested.
