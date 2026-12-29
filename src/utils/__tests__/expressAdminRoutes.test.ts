import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';

const mockFirebaseAuth = vi.hoisted(() => ({
  authStateReady: async () => undefined,
  currentUser: null as {
    uid: string;
    email: string;
    getIdToken: () => Promise<string>;
  } | null,
}));

vi.mock('../../firebase', () => ({
  auth: mockFirebaseAuth,
  db: {},
}));

import {
  createBoutikaApiApp,
  inspectRegisteredApiRoutes,
  logApiRouteDiagnostics,
  verifyFirebaseIdTokenWithSafeFallback,
} from '../../../server';
import { parseStrictAdminJsonResponse } from '../../services/adminSecurityApi';

const tempFiles: string[] = [];

function createTempStateFile(): string {
  const filePath = path.join(
    os.tmpdir(),
    `boutika-express-sec-${Date.now()}-${Math.random().toString(36).slice(2)}.json`,
  );
  tempFiles.push(filePath);
  return filePath;
}

const activeServers: http.Server[] = [];

afterEach(async () => {
  await Promise.all(
    activeServers.splice(0, activeServers.length).map(
      (srv) =>
        new Promise<void>((resolve) => {
          srv.close(() => resolve());
        }),
    ),
  );
  for (const f of tempFiles.splice(0, tempFiles.length)) {
    try {
      if (fs.existsSync(f)) fs.unlinkSync(f);
    } catch {
      // ignore
    }
  }
});

async function startTestExpressApp(opts?: {
  now?: () => number;
  envPasscode?: string;
  revokedTokens?: Set<string>;
}) {
  const tokenMap: Record<
    string,
    { uid: string; email: string; emailVerified: boolean; role?: string; platformOwner?: boolean; signInProvider?: string; phoneNumber?: string; pinVerified?: boolean; phoneVerified?: boolean; authMethod?: string }
  > = {
    'owner-token': {
      uid: 'uid-owner-001',
      email: 'alainkoeta066@gmail.com',
      emailVerified: true,
    },
    'owner-unverified-token': {
      uid: 'uid-owner-001',
      email: 'alainkoeta066@gmail.com',
      emailVerified: false,
    },
    'merchant-token': {
      uid: 'uid-merchant-1',
      email: 'commercant@boutique.bf',
      emailVerified: true,
      role: 'merchant',
    },
    'employee-token': {
      uid: 'uid-employee-1',
      email: 'caissier@boutique.bf',
      emailVerified: true,
      role: 'employee',
    },
    'spoofed-employee-token': {
      uid: 'uid-employee-2',
      email: 'alainkoeta066@gmail.com',
      emailVerified: true,
      role: 'employee',
    },
    'google-merchant-token': {
      uid: 'uid-merchant-google-1',
      email: 'shop.owner@gmail.com',
      emailVerified: true,
      signInProvider: 'google.com',
    },
    'google-unverified-token': {
      uid: 'uid-merchant-google-2',
      email: 'unverified@gmail.com',
      emailVerified: false,
      signInProvider: 'google.com',
    },
    'password-merchant-token': {
      uid: 'uid-merchant-password-1',
      email: 'password.owner@gmail.com',
      emailVerified: true,
      signInProvider: 'password',
    },
    'phone-merchant-token': {
      uid: 'uid-merchant-phone-1',
      email: '',
      emailVerified: false,
      phoneNumber: '+22670000000',
      signInProvider: 'custom',
      pinVerified: true,
      phoneVerified: true,
      authMethod: 'phone_pin',
    },
  };

  const { app, adminSecurity } = createBoutikaApiApp({
    disableFirestoreRest: true,
    verifyIdToken: async (token) => {
      if (opts?.revokedTokens?.has(token)) {
        const err = new Error('Revoked token') as Error & { code?: string };
        err.code = 'TOKEN_REVOKED';
        throw err;
      }
      const found = tokenMap[token];
      if (!found) throw new Error('Invalid or expired token');
      return found;
    },
    adminSecurityOptions: {
      ownerEmail: 'alainkoeta066@gmail.com',
      envPasscode: opts?.envPasscode,
      sessionSecret: 'express-route-test-secret',
      stateFilePath: createTempStateFile(),
      inactivityTimeoutMs: 15 * 60 * 1000,
      sessionTtlMs: 30 * 60 * 1000,
      now: opts?.now,
    },
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  activeServers.push(server);
  const port = (server.address() as AddressInfo).port;
  return { baseUrl: `http://127.0.0.1:${port}`, adminSecurity };
}

describe('BOUTIKA-GESTION — Tests Express réels & Contrôle Admin (HTTP 200, Sessions, Rôles)', () => {
  it('reçoit 404 JSON (jamais HTML HTTP 200) sur toute route /api/admin/* inexistante', async () => {
    const { baseUrl } = await startTestExpressApp({ envPasscode: 'PassAdmin#2026' });

    const resGet = await fetch(`${baseUrl}/api/admin/inexistant`, { method: 'GET' });
    expect(resGet.status).toBe(404);
    expect(resGet.headers.get('content-type')).toContain('application/json');
    const jsonGet = (await resGet.json()) as Record<string, unknown>;
    expect(jsonGet.ok).toBe(false);
    expect(jsonGet.authorized).toBe(false);
    expect(jsonGet.code).toBe('ADMIN_API_ROUTE_NOT_FOUND');

    const resPost = await fetch(`${baseUrl}/api/admin/auth/route-fictive`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    expect(resPost.status).toBe(404);
    expect(resPost.headers.get('content-type')).toContain('application/json');
    const jsonPost = (await resPost.json()) as Record<string, unknown>;
    expect(jsonPost.ok).toBe(false);
    expect(jsonPost.code).toBe('ADMIN_API_ROUTE_NOT_FOUND');
  });

  it('vérifie deux fois l’identité commerçant : jeton Firebase, fournisseur et UID exacts', async () => {
    const { baseUrl } = await startTestExpressApp();

    const noAuth = await fetch(`${baseUrl}/api/auth/verify-merchant`, { method: 'POST' });
    expect(noAuth.status).toBe(401);
    expect(((await noAuth.json()) as Record<string, unknown>).code).toBe('AUTH_REQUIRED');

    const invalid = await fetch(`${baseUrl}/api/auth/verify-merchant`, {
      method: 'POST',
      headers: { Authorization: 'Bearer unknown-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ expectedUid: 'uid-merchant-google-1' }),
    });
    expect(invalid.status).toBe(401);
    expect(((await invalid.json()) as Record<string, unknown>).code).toBe('INVALID_FIREBASE_TOKEN');

    const unverified = await fetch(`${baseUrl}/api/auth/verify-merchant`, {
      method: 'POST',
      headers: { Authorization: 'Bearer google-unverified-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ expectedUid: 'uid-merchant-google-2' }),
    });
    expect(unverified.status).toBe(403);
    expect(((await unverified.json()) as Record<string, unknown>).code).toBe('MERCHANT_IDENTITY_NOT_VERIFIED');

    const wrongProvider = await fetch(`${baseUrl}/api/auth/verify-merchant`, {
      method: 'POST',
      headers: { Authorization: 'Bearer merchant-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ expectedUid: 'uid-merchant-1' }),
    });
    expect(wrongProvider.status).toBe(403);

    const uidMismatch = await fetch(`${baseUrl}/api/auth/verify-merchant`, {
      method: 'POST',
      headers: { Authorization: 'Bearer google-merchant-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ expectedUid: 'uid-forged' }),
    });
    expect(uidMismatch.status).toBe(403);
    expect(((await uidMismatch.json()) as Record<string, unknown>).code).toBe('IDENTITY_MISMATCH');

    const validGoogle = await fetch(`${baseUrl}/api/auth/verify-merchant`, {
      method: 'POST',
      headers: { Authorization: 'Bearer google-merchant-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ expectedUid: 'uid-merchant-google-1' }),
    });
    expect(validGoogle.status).toBe(200);
    expect(validGoogle.headers.get('cache-control')).toBe('no-store');
    expect(await validGoogle.json()).toMatchObject({
      ok: true,
      uid: 'uid-merchant-google-1',
      email: 'shop.owner@gmail.com',
      provider: 'google.com',
      emailVerified: true,
    });

    const validPassword = await fetch(`${baseUrl}/api/auth/verify-merchant`, {
      method: 'POST',
      headers: { Authorization: 'Bearer password-merchant-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ expectedUid: 'uid-merchant-password-1' }),
    });
    expect(validPassword.status).toBe(200);

    const validPhone = await fetch(`${baseUrl}/api/auth/verify-merchant`, {
      method: 'POST',
      headers: { Authorization: 'Bearer phone-merchant-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ expectedUid: 'uid-merchant-phone-1' }),
    });
    expect(validPhone.status).toBe(200);
  });

  it('rejette explicitement une réponse HTML (HTTP 200 ou HTTP 404) et tout Content-Type non JSON côté client', async () => {
    const htmlRes = new Response('<!doctype html><html><body>SPA</body></html>', {
      status: 200,
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    });
    const parsed = await parseStrictAdminJsonResponse(htmlRes);
    expect(parsed.kind).toBe('html_error');
    if (parsed.kind === 'html_error') {
      expect(parsed.code).toBe('INVALID_HTML_RESPONSE');
      expect(parsed.error).toContain('HTML');
    }

    const html404Res = new Response('<!doctype html><html><body>Cannot POST /api/admin/auth/verify-owner</body></html>', {
      status: 404,
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    });
    const parsed404 = await parseStrictAdminJsonResponse(html404Res);
    expect(parsed404.kind).toBe('html_error');
    if (parsed404.kind === 'html_error') {
      expect(parsed404.code).toBe('INVALID_HTML_RESPONSE');
      expect(parsed404.error).toContain('HTTP 404');
      expect(parsed404.error).toContain('VITE_API_BASE_URL');
    }

    const plainRes = new Response('Not JSON plain text', {
      status: 404,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
    const parsedPlain = await parseStrictAdminJsonResponse(plainRes);
    expect(parsedPlain.kind).toBe('invalid_json');
    if (parsedPlain.kind === 'invalid_json') {
      expect(parsedPlain.code).toBe('INVALID_CONTENT_TYPE');
      expect(parsedPlain.error).toContain('non JSON');
    }

    mockFirebaseAuth.currentUser = {
      uid: 'uid-owner-1',
      email: 'alainkoeta066@gmail.com',
      getIdToken: async () => 'mock-firebase-id-token',
    };

    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async () =>
      new Response('<!doctype html><html><title>BOUTIKA-GESTION</title></html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      }),
    ) as unknown as typeof fetch;

    try {
      const { verifyServerAdminRole } = await import('../../services/adminSecurityApi');
      const result = await verifyServerAdminRole();
      expect(result.ok).toBe(false);
      expect(result.authorized).toBe(false);
      expect(result.denied).toBe(false);
      expect(result.code).toBe('INVALID_HTML_RESPONSE');
      expect(result.error).toContain('HTML');
    } finally {
      globalThis.fetch = originalFetch;
      mockFirebaseAuth.currentUser = null;
    }
  });

  it('POST /api/admin/auth/verify-owner refuse 401/403 et ignore tout email envoyé dans le body', async () => {
    const revokedTokens = new Set<string>(['revoked-owner-token']);
    const { baseUrl } = await startTestExpressApp({
      envPasscode: 'PassAdmin#2026',
      revokedTokens,
    });

    // 1. Sans Authorization -> 401
    const noAuth = await fetch(`${baseUrl}/api/admin/auth/verify-owner`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'alainkoeta066@gmail.com' }),
    });
    expect(noAuth.status).toBe(401);
    expect(((await noAuth.json()) as Record<string, unknown>).authorized).toBe(false);

    // 2. Jeton révoqué -> 401 TOKEN_REVOKED
    const revoked = await fetch(`${baseUrl}/api/admin/auth/verify-owner`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer revoked-owner-token',
      },
      body: '{}',
    });
    expect(revoked.status).toBe(401);
    expect(((await revoked.json()) as Record<string, unknown>).code).toBe('TOKEN_REVOKED');

    // 3. email_verified=false -> 403 EMAIL_NOT_VERIFIED
    const unverified = await fetch(`${baseUrl}/api/admin/auth/verify-owner`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer owner-unverified-token',
      },
      body: '{}',
    });
    expect(unverified.status).toBe(403);
    expect(((await unverified.json()) as Record<string, unknown>).code).toBe('EMAIL_NOT_VERIFIED');

    // 4. Commerçant tentant d'envoyer l'e-mail propriétaire dans le body -> 403 ADMIN_FORBIDDEN
    const bodySpoof = await fetch(`${baseUrl}/api/admin/auth/verify-owner`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer merchant-token',
      },
      body: JSON.stringify({ email: 'alainkoeta066@gmail.com', role: 'platform_owner' }),
    });
    expect(bodySpoof.status).toBe(403);
    const bodySpoofJson = (await bodySpoof.json()) as Record<string, unknown>;
    expect(bodySpoofJson.ok).toBe(false);
    expect(bodySpoofJson.authorized).toBe(false);
    expect(bodySpoofJson.code).toBe('ADMIN_FORBIDDEN');

    // 5. Employé avec claim role=employee -> 403 ADMIN_FORBIDDEN
    const empSpoof = await fetch(`${baseUrl}/api/admin/auth/verify-owner`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer spoofed-employee-token',
        'X-Admin-Surface': 'direct-url',
      },
      body: '{}',
    });
    expect(empSpoof.status).toBe(403);

    // 6. Propriétaire légitime -> 200 JSON contractuel + diagnostics
    const ownerOk = await fetch(`${baseUrl}/api/admin/auth/verify-owner`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer owner-token',
      },
      body: '{}',
    });
    expect(ownerOk.status).toBe(200);
    expect(ownerOk.headers.get('content-type')).toContain('application/json');
    const ownerJson = (await ownerOk.json()) as Record<string, unknown>;
    expect(ownerJson.ok).toBe(true);
    expect(ownerJson.authorized).toBe(true);
    expect(ownerJson.code).toBe('ADMIN_VERIFIED');
    expect(ownerJson.role).toBe('platform_owner');
    expect(ownerJson.emailMasked).not.toBe('alainkoeta066@gmail.com');
  });

  it('applique la session unique exclusive, le conflit 409, le remplacement et le timeout d’inactivité (15 min)', async () => {
    let clock = 1_760_000_000_000;
    const { baseUrl } = await startTestExpressApp({
      envPasscode: 'PassAdmin#2026',
      now: () => clock,
    });

    // Connexion #1
    const login1 = await fetch(`${baseUrl}/api/admin/auth/verify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer owner-token',
      },
      body: JSON.stringify({ passcode: 'PassAdmin#2026' }),
    });
    expect(login1.status).toBe(200);
    const token1 = String(((await login1.json()) as Record<string, unknown>).token);

    // Connexion #2 concurrente sans reprise explicite -> 409 ADMIN_SESSION_ALREADY_ACTIVE
    const login2 = await fetch(`${baseUrl}/api/admin/auth/verify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer owner-token',
      },
      body: JSON.stringify({ passcode: 'PassAdmin#2026' }),
    });
    expect(login2.status).toBe(409);
    expect(((await login2.json()) as Record<string, unknown>).code).toBe(
      'ADMIN_SESSION_ALREADY_ACTIVE',
    );

    // Connexion #2 avec takeoverActiveSession=true -> 200 et invalide immédiatement token1
    const takeover = await fetch(`${baseUrl}/api/admin/auth/verify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer owner-token',
      },
      body: JSON.stringify({ passcode: 'PassAdmin#2026', takeoverActiveSession: true }),
    });
    expect(takeover.status).toBe(200);
    const token2 = String(((await takeover.json()) as Record<string, unknown>).token);

    // Ancien token1 révoqué immédiatement
    const oldAccess = await fetch(`${baseUrl}/api/admin/security-events`, {
      headers: {
        Authorization: 'Bearer owner-token',
        'X-Admin-Session': token1,
      },
    });
    expect(oldAccess.status).toBe(401);
    expect(((await oldAccess.json()) as Record<string, unknown>).code).toBe('ADMIN_SESSION_REVOKED');

    // Nouveau token2 actif
    const activeAccess = await fetch(`${baseUrl}/api/admin/security-events`, {
      headers: {
        Authorization: 'Bearer owner-token',
        'X-Admin-Session': token2,
      },
    });
    expect(activeAccess.status).toBe(200);

    // Expiration après 16 minutes d'inactivité (même si max TTL = 30 min)
    clock += 16 * 60 * 1000;
    const inactiveRes = await fetch(`${baseUrl}/api/admin/security-events`, {
      headers: {
        Authorization: 'Bearer owner-token',
        'X-Admin-Session': token2,
      },
    });
    expect(inactiveRes.status).toBe(401);
    expect(((await inactiveRes.json()) as Record<string, unknown>).code).toBe(
      'ADMIN_SESSION_EXPIRED',
    );
  });

  it('révoque la session active dès le changement de Code Maître et oblige à se réauthentifier', async () => {
    const { baseUrl } = await startTestExpressApp();

    // Configuration initiale du Code Maître
    const setupRes = await fetch(`${baseUrl}/api/admin/auth/setup-passcode`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer owner-token',
      },
      body: JSON.stringify({ passcode: 'InitialCode#2026' }),
    });
    expect(setupRes.status).toBe(200);
    const firstSession = String(((await setupRes.json()) as Record<string, unknown>).token);

    // Tentative de reconfiguration -> 409 PASSCODE_ALREADY_SET
    const secondSetup = await fetch(`${baseUrl}/api/admin/auth/setup-passcode`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer owner-token',
      },
      body: JSON.stringify({ passcode: 'AutreCode#2026' }),
    });
    expect(secondSetup.status).toBe(409);

    // Changement de Code Maître -> révoque immédiatement firstSession
    const changeRes = await fetch(`${baseUrl}/api/admin/auth/change-passcode`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer owner-token',
        'X-Admin-Session': firstSession,
      },
      body: JSON.stringify({
        currentPasscode: 'InitialCode#2026',
        newPasscode: 'NouveauCode#2026',
      }),
    });
    expect(changeRes.status).toBe(200);
    const changeJson = (await changeRes.json()) as Record<string, unknown>;
    expect(changeJson.sessionRevoked).toBe(true);

    // L'ancienne session est refusée -> réauthentification exigée
    const afterChange = await fetch(`${baseUrl}/api/admin/audit-logs`, {
      headers: {
        Authorization: 'Bearer owner-token',
        'X-Admin-Session': firstSession,
      },
    });
    expect(afterChange.status).toBe(401);

    // Ancien Code Maître refusé, nouveau Code Maître accepté
    const oldCodeLogin = await fetch(`${baseUrl}/api/admin/auth/verify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer owner-token',
      },
      body: JSON.stringify({ passcode: 'InitialCode#2026' }),
    });
    expect(oldCodeLogin.status).toBe(403);

    const newCodeLogin = await fetch(`${baseUrl}/api/admin/auth/verify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer owner-token',
      },
      body: JSON.stringify({ passcode: 'NouveauCode#2026' }),
    });
    expect(newCodeLogin.status).toBe(200);
  });

  it('valide verifyFirebaseIdTokenWithSafeFallback même si checkRevoked=true échoue (auth/internal-error / identitytoolkit) tout en bloquant jetons expirés et révoqués', async () => {
    let revocationFlag: boolean | null = null;
    const mockAuthSandbox = {
      verifyIdToken: vi.fn(async (_token: string, checkRevoked?: boolean) => {
        if (checkRevoked) {
          const err = new Error(
            '//console.developers.google.com/apis/api/identitytoolkit.googleapis.com/overview?project=142585068757',
          ) as Error & { code?: string };
          err.code = 'auth/internal-error';
          throw err;
        }
        return {
          uid: 'uid-owner-real',
          email: 'alainkoeta066@gmail.com',
          email_verified: true,
        } as never;
      }),
    };

    const user = await verifyFirebaseIdTokenWithSafeFallback(mockAuthSandbox, 'valid-jwt', {
      shouldProbeRevocation: true,
      onRevocationStatus: (ok) => {
        revocationFlag = ok;
      },
    });
    expect(user.uid).toBe('uid-owner-real');
    expect(user.email).toBe('alainkoeta066@gmail.com');
    expect(user.emailVerified).toBe(true);
    expect(revocationFlag).toBe(false);

    // Un jeton réellement expiré/invalide échoue dès l'étape 1 (verifyIdToken(false))
    const mockAuthExpired = {
      verifyIdToken: vi.fn(async () => {
        const err = new Error('Firebase ID token has expired.') as Error & { code?: string };
        err.code = 'auth/id-token-expired';
        throw err;
      }),
    };
    await expect(verifyFirebaseIdTokenWithSafeFallback(mockAuthExpired, 'expired-jwt')).rejects.toThrow(
      /expired/i,
    );
    expect(mockAuthExpired.verifyIdToken).toHaveBeenCalledTimes(1);

    // Un jeton explicitement révoqué reste rejeté en TOKEN_REVOKED
    const mockAuthRevoked = {
      verifyIdToken: vi.fn(async (_token: string, checkRevoked?: boolean) => {
        if (checkRevoked) {
          const err = new Error('Token revoked') as Error & { code?: string };
          err.code = 'auth/id-token-revoked';
          throw err;
        }
        return {
          uid: 'uid-owner-real',
          email: 'alainkoeta066@gmail.com',
          email_verified: true,
        } as never;
      }),
    };
    await expect(
      verifyFirebaseIdTokenWithSafeFallback(mockAuthRevoked, 'revoked-jwt'),
    ).rejects.toMatchObject({ code: 'TOKEN_REVOKED' });
  });

  it('diagnostique toutes les routes API actives avant le fallback index.html et vérifie /api/admin/verify-admin-role + JSON 404 sur /api/*', async () => {
    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {});
    try {
      const { app } = createBoutikaApiApp({
        disableFirestoreRest: true,
        verifyIdToken: async (token) => {
          if (token === 'owner-token') {
            return {
              uid: 'uid-owner-diag',
              email: 'alainkoeta066@gmail.com',
              emailVerified: true,
            };
          }
          if (token === 'merchant-token') {
            return {
              uid: 'uid-merchant-diag',
              email: 'boutique@bf.com',
              emailVerified: true,
              role: 'merchant',
            };
          }
          throw new Error('Invalid token');
        },
        adminSecurityOptions: {
          envPasscode: 'PassAdmin#2026',
          sessionSecret: 'diag-secret-hmac',
          stateFilePath: createTempStateFile(),
        },
      });

      // Simule un fallback SPA index.html monté après les routes API comme en production
      app.get('*', (_req, res) => {
        res.status(200).type('text/html').send('<!doctype html><html><body>SPA</body></html>');
      });

      const report = inspectRegisteredApiRoutes(app);
      expect(report.verifyAdminRoleRegistered).toBe(true);
      expect(report.verifyOwnerRegistered).toBe(true);
      expect(report.fallbackIndex).toBeGreaterThan(-1);
      expect(report.verifyAdminRoleIndex).toBeLessThan(report.fallbackIndex);
      expect(report.verifyAdminRoleReachableBeforeFallback).toBe(true);
      expect(report.apiJsonGuardBeforeFallback).toBe(true);
      expect(report.apiRoutes.some((r) => r.path === '/api/admin/verify-admin-role')).toBe(true);

      logApiRouteDiagnostics(app, 'post-fallback');
      expect(
        infoSpy.mock.calls.some((args) =>
          String(args[0]).includes('VERIFIED: /api/admin/verify-admin-role is registered'),
        ),
      ).toBe(true);

      const server = http.createServer(app);
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
      activeServers.push(server);
      const port = (server.address() as AddressInfo).port;
      const baseUrl = `http://127.0.0.1:${port}`;

      // 1. /api/admin/verify-admin-role atteignable et autoritaire avant index.html
      const ownerRes = await fetch(`${baseUrl}/api/admin/verify-admin-role`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer owner-token',
        },
        body: '{}',
      });
      expect(ownerRes.status).toBe(200);
      expect(ownerRes.headers.get('content-type')).toContain('application/json');
      expect(((await ownerRes.json()) as Record<string, unknown>).authorized).toBe(true);

      const merchantRes = await fetch(`${baseUrl}/api/admin/verify-admin-role`, {
        method: 'GET',
        headers: { Authorization: 'Bearer merchant-token' },
      });
      expect(merchantRes.status).toBe(403);
      expect(merchantRes.headers.get('content-type')).toContain('application/json');
      expect(((await merchantRes.json()) as Record<string, unknown>).authorized).toBe(false);

      // 2. Toute route /api/* inconnue renvoie un objet JSON 404, jamais HTML
      const unknownApiGet = await fetch(`${baseUrl}/api/route-inconnue-test`, { method: 'GET' });
      expect(unknownApiGet.status).toBe(404);
      expect(unknownApiGet.headers.get('content-type')).toContain('application/json');
      const unknownJson = (await unknownApiGet.json()) as Record<string, unknown>;
      expect(unknownJson.ok).toBe(false);
      expect(unknownJson.code).toBe('API_ROUTE_NOT_FOUND');

      // 3. Une route frontend non-API continue bien à recevoir le fallback HTML
      const spaRes = await fetch(`${baseUrl}/admin`, { method: 'GET' });
      expect(spaRes.status).toBe(200);
      expect(spaRes.headers.get('content-type')).toContain('text/html');
    } finally {
      infoSpy.mockRestore();
    }
  });

  it('autorise via HTTP Express le propriétaire avec role=merchant, refuse employee/autre merchant et renvoie 503 JSON sur FIREBASE_CONFIG_MISSING', async () => {
    const { app } = createBoutikaApiApp({
      disableFirestoreRest: true,
      verifyIdToken: async (token) => {
        if (token === 'owner-merchant-jwt') {
          return {
            uid: 'uid-owner-dual',
            email: 'alainkoeta066@gmail.com',
            emailVerified: true,
            role: 'merchant',
          };
        }
        if (token === 'missing-config-jwt') {
          const err = new Error('FIREBASE_CONFIG_MISSING') as Error & { code?: string };
          err.code = 'FIREBASE_CONFIG_MISSING';
          throw err;
        }
        throw new Error('Invalid token');
      },
      adminSecurityOptions: {
        ownerEmail: 'alainkoeta066@gmail.com',
        sessionSecret: 'dual-express-secret',
        stateFilePath: createTempStateFile(),
      },
    });

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    activeServers.push(server);
    const port = (server.address() as AddressInfo).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    // 1. verify-owner -> 200 JSON platform_owner
    const verifyRes = await fetch(`${baseUrl}/api/admin/auth/verify-owner`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer owner-merchant-jwt',
      },
      body: '{}',
    });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.headers.get('content-type')).toContain('application/json');
    const verifyJson = (await verifyRes.json()) as Record<string, unknown>;
    expect(verifyJson.authorized).toBe(true);
    expect(verifyJson.role).toBe('platform_owner');

    // 2. status -> 200 JSON
    const statusRes = await fetch(`${baseUrl}/api/admin/auth/status`, {
      headers: { Authorization: 'Bearer owner-merchant-jwt' },
    });
    expect(statusRes.status).toBe(200);
    expect(((await statusRes.json()) as Record<string, unknown>).passcodeConfigured).toBe(false);

    // 3. setup-passcode -> 200 JSON avec session HMAC
    const setupRes = await fetch(`${baseUrl}/api/admin/auth/setup-passcode`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer owner-merchant-jwt',
      },
      body: JSON.stringify({ passcode: 'OwnerDual#2026' }),
    });
    expect(setupRes.status).toBe(200);
    expect(typeof ((await setupRes.json()) as Record<string, unknown>).token).toBe('string');

    // 4. FIREBASE_CONFIG_MISSING -> 503 JSON (jamais HTML)
    const cfgRes = await fetch(`${baseUrl}/api/admin/auth/verify-owner`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer missing-config-jwt',
      },
      body: '{}',
    });
    expect(cfgRes.status).toBe(503);
    expect(cfgRes.headers.get('content-type')).toContain('application/json');
    expect(((await cfgRes.json()) as Record<string, unknown>).code).toBe('FIREBASE_CONFIG_MISSING');
  });

  it('retourne API_BASE_URL_MISSING en WebView Capacitor lorsque VITE_API_BASE_URL est vide', async () => {
    vi.resetModules();
    const originalWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = {
      location: { protocol: 'capacitor:', origin: 'capacitor://localhost' },
    };
    try {
      const { verifyServerAdminRole, resolveApiBaseUrl } = await import(
        '../../services/adminSecurityApi'
      );
      expect(resolveApiBaseUrl()).toBe('');
      const res = await verifyServerAdminRole();
      expect(res.ok).toBe(false);
      expect(res.authorized).toBe(false);
      expect(res.code).toBe('API_BASE_URL_MISSING');
      expect(res.error).toContain('VITE_API_BASE_URL');
    } finally {
      if (originalWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window?: unknown }).window = originalWindow;
      }
      vi.resetModules();
    }
  });

  it('ignore toute valeur VITE_API_BASE_URL non-URL (ex: clé saisie par erreur) et conserve uniquement les URLs http/https valides', async () => {
    const { normalizeApiBaseUrl } = await import('../../utils/apiBaseUrl');
    expect(normalizeApiBaseUrl('')).toBe('');
    expect(normalizeApiBaseUrl('   ')).toBe('');
    expect(normalizeApiBaseUrl('some-api-key-without-protocol')).toBe('');
    expect(normalizeApiBaseUrl('javascript:alert(1)')).toBe('');
    expect(normalizeApiBaseUrl('https://user:pass@api.example.com')).toBe('');
    expect(normalizeApiBaseUrl('https://api.example.com/')).toBe('https://api.example.com');
    expect(normalizeApiBaseUrl('https://api.example.com/backend///')).toBe(
      'https://api.example.com/backend',
    );
    expect(normalizeApiBaseUrl('http://localhost:3000/')).toBe('http://localhost:3000');
  });
});
