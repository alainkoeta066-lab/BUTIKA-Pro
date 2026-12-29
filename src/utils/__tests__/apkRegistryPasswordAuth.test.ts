import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../firebase', () => ({
  auth: { currentUser: null },
  db: {},
}));

import { createBoutikaApiApp } from '../../../server';
import type { VerifiedFirebaseUser } from '../assistantSecurity';

const tempFiles: string[] = [];
const activeServers: http.Server[] = [];

function createTempFile(prefix: string): string {
  const filePath = path.join(
    os.tmpdir(),
    `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}.json`,
  );
  tempFiles.push(filePath);
  return filePath;
}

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
      fs.unlinkSync(f);
    } catch {
      // ignore
    }
  }
});

describe('Serveur central — /api/auth/verify-session & /api/apk/register (Google, E-mail/Mot de passe, SMS bloqué)', () => {
  it('valide Google vérifié et E-mail/Mot de passe Firebase, mais refuse téléphone sans PIN et jetons absents/invalides', async () => {
    const tokenUsers: Record<string, VerifiedFirebaseUser> = {
      'tok-google': {
        uid: 'uid-google-1',
        email: 'moussa@gmail.com',
        emailVerified: true,
        signInProvider: 'google.com',
      },
      'tok-email': {
        uid: 'uid-email-1',
        email: 'amina@boutique-bf.com',
        emailVerified: false,
        signInProvider: 'password',
      },
      'tok-phone-only': {
        uid: 'uid-phone-1',
        emailVerified: false,
        signInProvider: 'phone',
        phoneNumber: '+22670123456',
        pinVerified: false,
      },
    };

    const { app } = createBoutikaApiApp({
      disableFirestoreRest: true,
      adminSecurityOptions: {
        stateFilePath: createTempFile('admin-sec'),
      },
      apkRegistryOptions: {
        stateFilePath: createTempFile('apk-reg'),
        tokenSecret: 'test-token-secret-minimum-32-chars-ok',
      },
      verifyIdToken: async (token) => {
        const user = tokenUsers[token];
        if (!user) {
          throw new Error('Invalid token');
        }
        return user;
      },
    });

    const server = http.createServer(app);
    activeServers.push(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    const base = `http://127.0.0.1:${port}`;

    // 1. Jeton manquant -> 401
    const missingRes = await fetch(`${base}/api/auth/verify-session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    expect(missingRes.status).toBe(401);

    // 2. Jeton invalide -> 401
    const invalidRes = await fetch(`${base}/api/auth/verify-session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Firebase-ID-Token': 'bad' },
      body: '{}',
    });
    expect(invalidRes.status).toBe(401);

    // 3. Google vérifié -> 200
    const googleRes = await fetch(`${base}/api/auth/verify-session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Firebase-ID-Token': 'tok-google' },
      body: '{}',
    });
    expect(googleRes.status).toBe(200);
    expect(await googleRes.json()).toMatchObject({
      ok: true,
      uid: 'uid-google-1',
      authMethod: 'google',
      emailVerified: true,
    });

    // 4. E-mail/Mot de passe -> 200 (verify-session + /api/apk/register)
    const emailRes = await fetch(`${base}/api/auth/verify-session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Firebase-ID-Token': 'tok-email' },
      body: '{}',
    });
    expect(emailRes.status).toBe(200);
    expect(await emailRes.json()).toMatchObject({
      ok: true,
      uid: 'uid-email-1',
      authMethod: 'email',
      emailVerified: false,
    });

    const regEmailRes = await fetch(`${base}/api/apk/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Firebase-ID-Token': 'tok-email' },
      body: JSON.stringify({
        boutiqueId: 'BTK-EMAIL-01',
        deviceId: 'DEV-EMAIL-01',
        shopName: 'Boutique Wend-Panga',
        ownerName: 'Aminata Traoré',
        city: 'Ouagadougou',
        platform: 'android',
        appVersion: '1.1.4',
      }),
    });
    expect(regEmailRes.status).toBe(201);
    const regEmailJson = (await regEmailRes.json()) as Record<string, unknown>;
    expect(regEmailJson.ok).toBe(true);
    expect(typeof regEmailJson.deviceToken).toBe('string');

    // 5. Phone seul (sans pinVerified) -> refusé (403 verify-session, 401 /api/apk/register)
    const phoneSessionRes = await fetch(`${base}/api/auth/verify-session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Firebase-ID-Token': 'tok-phone-only' },
      body: '{}',
    });
    expect(phoneSessionRes.status).toBe(403);

    const phoneRegRes = await fetch(`${base}/api/apk/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Firebase-ID-Token': 'tok-phone-only' },
      body: JSON.stringify({
        boutiqueId: 'BTK-PHONE-01',
        deviceId: 'DEV-PHONE-01',
        shopName: 'Boutique Test',
        ownerName: 'Test',
        city: 'Bobo',
      }),
    });
    expect(phoneRegRes.status).toBe(401);
    expect((await phoneRegRes.json()).code).toBe('VERIFIED_AUTH_METHOD_REQUIRED');
  });
});
