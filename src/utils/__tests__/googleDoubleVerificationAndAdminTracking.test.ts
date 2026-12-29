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

describe('Double vérification Google & suivi à distance dans la Console Admin', () => {
  it('valide la double vérification Google, enregistre la boutique, synchronise le heartbeat et l’expose au propriétaire Admin avec commandes à distance', async () => {
    const tokenUsers: Record<string, VerifiedFirebaseUser> = {
      'owner-google-token': {
        uid: 'owner-uid',
        email: 'alainkoeta066@gmail.com',
        emailVerified: true,
        signInProvider: 'google.com',
      },
      'merchant-google-ok': {
        uid: 'merchant-google-1',
        email: 'fatima.commercant@gmail.com',
        emailVerified: true,
        signInProvider: 'google.com',
      },
      'merchant-google-unverified': {
        uid: 'merchant-google-2',
        email: 'nonverifie@gmail.com',
        emailVerified: false,
        signInProvider: 'google.com',
      },
      'merchant-google-no-email': {
        uid: 'merchant-google-3',
        emailVerified: true,
        signInProvider: 'google.com',
      },
    };

    const { app } = createBoutikaApiApp({
      disableFirestoreRest: true,
      verifyIdToken: async (token) => {
        const found = tokenUsers[token];
        if (!found) throw new Error('Invalid token');
        return found;
      },
      adminSecurityOptions: {
        ownerEmail: 'alainkoeta066@gmail.com',
        envPasscode: 'AdminSecret#2026',
        sessionSecret: 'google-tracking-test-admin-secret-32chars',
        stateFilePath: createTempFile('admin-sec-google'),
      },
      apkRegistryOptions: {
        stateFilePath: createTempFile('apk-reg-google'),
        tokenSecret: 'google-tracking-test-hmac-secret-32chars',
      },
    });

    const server = http.createServer(app);
    activeServers.push(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    const base = `http://127.0.0.1:${port}`;

    // 1. Comptes Google incomplets / non vérifiés -> refusés
    const unverifiedRes = await fetch(`${base}/api/auth/verify-session`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Firebase-ID-Token': 'merchant-google-unverified',
      },
      body: '{}',
    });
    expect(unverifiedRes.status).toBe(403);

    const noEmailSession = await fetch(`${base}/api/auth/verify-session`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Firebase-ID-Token': 'merchant-google-no-email',
      },
      body: '{}',
    });
    expect(noEmailSession.status).toBe(403);

    const noEmailReg = await fetch(`${base}/api/apk/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Firebase-ID-Token': 'merchant-google-no-email',
      },
      body: JSON.stringify({
        boutiqueId: 'BTK-GGL-BAD',
        deviceId: 'DEV-GGL-BAD',
        shopName: 'Sans Email',
      }),
    });
    expect(noEmailReg.status).toBe(401);

    // 2. Double vérification Google valide
    const verifyRes = await fetch(`${base}/api/auth/verify-session`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Firebase-ID-Token': 'merchant-google-ok',
      },
      body: '{}',
    });
    expect(verifyRes.status).toBe(200);
    expect(await verifyRes.json()).toMatchObject({
      ok: true,
      uid: 'merchant-google-1',
      email: 'fatima.commercant@gmail.com',
      emailVerified: true,
      signInProvider: 'google.com',
      authMethod: 'google',
      doubleVerified: true,
    });

    // 2b. Alias /api/auth/verify-merchant avec vérification stricte serveur
    const verifyMerchantOk = await fetch(`${base}/api/auth/verify-merchant`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Firebase-ID-Token': 'merchant-google-ok',
      },
      body: JSON.stringify({
        expectedUid: 'merchant-google-1',
        expectedProvider: 'google.com',
        expectedEmail: 'fatima.commercant@gmail.com',
      }),
    });
    expect(verifyMerchantOk.status).toBe(200);
    expect(await verifyMerchantOk.json()).toMatchObject({
      ok: true,
      authMethod: 'google',
      doubleVerified: true,
    });

    const uidMismatchRes = await fetch(`${base}/api/auth/verify-merchant`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Firebase-ID-Token': 'merchant-google-ok',
      },
      body: JSON.stringify({ expectedUid: 'autre-uid' }),
    });
    expect(uidMismatchRes.status).toBe(403);
    expect(await uidMismatchRes.json()).toMatchObject({ ok: false, code: 'UID_MISMATCH' });

    const providerMismatchRes = await fetch(`${base}/api/auth/verify-merchant`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Firebase-ID-Token': 'merchant-google-ok',
      },
      body: JSON.stringify({ expectedProvider: 'password' }),
    });
    expect(providerMismatchRes.status).toBe(403);
    expect(await providerMismatchRes.json()).toMatchObject({ ok: false, code: 'PROVIDER_MISMATCH' });

    const emailMismatchRes = await fetch(`${base}/api/auth/verify-merchant`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Firebase-ID-Token': 'merchant-google-ok',
      },
      body: JSON.stringify({ expectedEmail: 'autre@gmail.com' }),
    });
    expect(emailMismatchRes.status).toBe(403);
    expect(await emailMismatchRes.json()).toMatchObject({ ok: false, code: 'EMAIL_MISMATCH' });

    // 3. Enregistrement central boutique + appareil Android
    const regRes = await fetch(`${base}/api/apk/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Firebase-ID-Token': 'merchant-google-ok',
      },
      body: JSON.stringify({
        boutiqueId: 'BTK-GOOGLE-TRACK-1',
        deviceId: 'DEV-ANDROID-GGL-1',
        shopName: 'Superette Fatima',
        ownerName: 'Fatima Ouédraogo',
        city: 'Ouagadougou',
        category: 'Alimentation',
        platform: 'android',
        appVersion: '1.1.4',
        // Tente d'usurper un autre e-mail côté client : doit être ignoré au profit du jeton vérifié
        ownerEmail: 'fake@evil.example',
      }),
    });
    expect(regRes.status).toBe(201);
    const regJson = (await regRes.json()) as {
      ok: boolean;
      deviceToken: string;
      sync: { boutiqueId: string; status: string };
    };
    expect(regJson.ok).toBe(true);
    expect(regJson.sync.boutiqueId).toBe('BTK-GOOGLE-TRACK-1');
    expect(regJson.sync.status).toBe('en_attente');

    // 4. Heartbeat du commerçant Google
    const hbRes = await fetch(`${base}/api/apk/heartbeat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${regJson.deviceToken}`,
        'X-Firebase-ID-Token': 'merchant-google-ok',
      },
      body: JSON.stringify({
        boutiqueId: 'BTK-GOOGLE-TRACK-1',
        deviceId: 'DEV-ANDROID-GGL-1',
        shopName: 'Superette Fatima Plus',
        appVersion: '1.1.5',
      }),
    });
    expect(hbRes.status).toBe(200);

    // 5. Un simple commerçant Google ne peut PAS accéder à la liste Admin
    const forbiddenAdminRes = await fetch(`${base}/api/admin/apk/shops`, {
      headers: {
        Authorization: 'Bearer merchant-google-ok',
        'X-Admin-Surface': 'admin',
      },
    });
    expect([401, 403]).toContain(forbiddenAdminRes.status);

    // 6. Propriétaire Admin déverrouille la console et voit la boutique Google en temps réel
    const unlockRes = await fetch(`${base}/api/admin/auth/verify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer owner-google-token',
      },
      body: JSON.stringify({ passcode: 'AdminSecret#2026' }),
    });
    expect(unlockRes.status).toBe(200);
    const unlockJson = (await unlockRes.json()) as { ok?: boolean; token?: string };
    expect(unlockJson.ok).toBe(true);
    const adminSessionToken = unlockJson.token || '';
    expect(adminSessionToken.length).toBeGreaterThan(10);

    const adminHeaders = {
      'Content-Type': 'application/json',
      Authorization: 'Bearer owner-google-token',
      'X-Admin-Session': adminSessionToken,
      'X-Admin-Surface': 'admin',
    };

    const listRes = await fetch(`${base}/api/admin/apk/shops?search=google`, {
      headers: adminHeaders,
    });
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as {
      ok: boolean;
      shops: Array<{
        boutiqueId: string;
        shopName: string;
        authProvider?: string;
        ownerEmailMasked?: string;
        syncStatus: string;
        status: string;
        devices: Array<{ deviceId: string; platform: string; appVersion: string }>;
      }>;
    };
    expect(listJson.ok).toBe(true);
    expect(listJson.shops).toHaveLength(1);
    const shop = listJson.shops[0];
    expect(shop.boutiqueId).toBe('BTK-GOOGLE-TRACK-1');
    expect(shop.shopName).toBe('Superette Fatima Plus');
    expect(shop.authProvider).toBe('google');
    expect(shop.ownerEmailMasked).toBeTruthy();
    expect(shop.ownerEmailMasked).not.toContain('fatima.commercant@gmail.com');
    expect(shop.ownerEmailMasked).not.toContain('evil.example');
    expect(shop.syncStatus).toBe('synced');
    expect(shop.devices[0]).toMatchObject({
      deviceId: 'DEV-ANDROID-GGL-1',
      platform: 'android',
      appVersion: '1.1.5',
    });

    // 7. Commande à distance depuis la Console Admin reçue au prochain heartbeat
    const cmdRes = await fetch(`${base}/api/admin/apk/commands`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        boutiqueId: 'BTK-GOOGLE-TRACK-1',
        type: 'announcement',
        message: 'Bienvenue sur BOUTIKA-Pro ! Votre suivi distant est actif.',
      }),
    });
    expect(cmdRes.status).toBe(200);

    const hbCmdRes = await fetch(`${base}/api/apk/heartbeat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${regJson.deviceToken}`,
        'X-Firebase-ID-Token': 'merchant-google-ok',
      },
      body: JSON.stringify({
        boutiqueId: 'BTK-GOOGLE-TRACK-1',
        deviceId: 'DEV-ANDROID-GGL-1',
      }),
    });
    expect(hbCmdRes.status).toBe(200);
    const hbCmdJson = (await hbCmdRes.json()) as {
      sync: { commands: Array<{ type: string; message: string }> };
    };
    expect(hbCmdJson.sync.commands).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: 'announcement',
          message: 'Bienvenue sur BOUTIKA-Pro ! Votre suivi distant est actif.',
        }),
      ]),
    );
  });
});
