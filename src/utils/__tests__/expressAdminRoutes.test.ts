import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createBoutikaApiApp } from '../../../server';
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
    { uid: string; email: string; emailVerified: boolean; role?: string; platformOwner?: boolean }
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

describe('BOUTIKA AI — Tests Express réels & Contrôle Admin (HTTP 200, Sessions, Rôles)', () => {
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

  it('rejette explicitement une réponse HTML même avec HTTP 200 côté client', async () => {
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

    vi.resetModules();
    vi.doMock('../../firebase', () => ({
      auth: {
        authStateReady: async () => undefined,
        currentUser: {
          uid: 'uid-owner-1',
          email: 'alainkoeta066@gmail.com',
          getIdToken: async () => 'mock-firebase-id-token',
        },
      },
    }));

    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async () =>
      new Response('<!doctype html><html><title>BOUTIKA AI</title></html>', {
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
      vi.doUnmock('../../firebase');
      vi.resetModules();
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
});
