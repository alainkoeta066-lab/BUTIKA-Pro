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

import { createBoutikaApiApp } from '../../../server';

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
      if (fs.existsSync(f)) fs.unlinkSync(f);
    } catch {
      // ignore
    }
  }
});

async function startTestServer() {
  const adminStateFile = createTempFile('boutika-apk-admin-sec');
  const apkRegistryFile = createTempFile('boutika-apk-registry');

  const tokenMap: Record<
    string,
    {
      uid: string;
      email?: string;
      emailVerified: boolean;
      role?: string;
      phoneNumber?: string;
      signInProvider?: string;
      pinVerified?: boolean;
      authMethod?: string;
    }
  > = {
    'owner-token': {
      uid: 'uid-owner-001',
      email: 'alainkoeta066@gmail.com',
      emailVerified: true,
      signInProvider: 'google.com',
    },
    'merchant-token': {
      uid: 'uid-merchant-001',
      email: 'merchant@boutika.bf',
      emailVerified: true,
      signInProvider: 'google.com',
      role: 'merchant',
    },
    'other-merchant-token': {
      uid: 'uid-merchant-002',
      email: 'other@boutika.bf',
      emailVerified: true,
      signInProvider: 'google.com',
      role: 'merchant',
    },
    'phone-otp-only-token': {
      uid: 'uid-phone-otp-only',
      emailVerified: false,
      phoneNumber: '+22670112233',
      signInProvider: 'phone',
    },
    'phone-pin-token': {
      uid: 'uid-phone-pin',
      emailVerified: false,
      phoneNumber: '+22670112233',
      signInProvider: 'custom',
      pinVerified: true,
      authMethod: 'phone_pin',
    },
  };

  const { app } = createBoutikaApiApp({
    disableFirestoreRest: true,
    verifyIdToken: async (token) => {
      const found = tokenMap[token];
      if (!found) throw new Error('Invalid token');
      return found;
    },
    adminSecurityOptions: {
      ownerEmail: 'alainkoeta066@gmail.com',
      envPasscode: 'AdminSecret#2026',
      sessionSecret: 'apk-registry-test-admin-secret',
      stateFilePath: adminStateFile,
    },
    apkRegistryOptions: {
      stateFilePath: apkRegistryFile,
      tokenSecret: 'apk-registry-test-hmac-secret',
    },
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  activeServers.push(server);
  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  async function obtainAdminSessionToken(): Promise<string> {
    const res = await fetch(`${baseUrl}/api/admin/auth/verify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer owner-token',
      },
      body: JSON.stringify({ passcode: 'AdminSecret#2026' }),
    });
    expect(res.status).toBe(200);
    const data = (await res.json()) as { ok?: boolean; token?: string };
    expect(data.ok).toBe(true);
    expect(typeof data.token).toBe('string');
    return data.token!;
  }

  return { baseUrl, apkRegistryFile, obtainAdminSessionToken };
}

describe('BOUTIKA-GESTION — Registre central des boutiques APK & Contrôle Admin (HTTP E2E)', () => {
  it('refuse une inscription sans jeton Firebase valide', async () => {
    const { baseUrl } = await startTestServer();
    const response = await fetch(`${baseUrl}/api/apk/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ boutiqueId: 'BTK-NO-AUTH', deviceId: 'DEV-NO-AUTH' }),
    });
    expect(response.status).toBe(401);
    const payload = (await response.json()) as { code?: string };
    expect(payload.code).toBe('AUTH_REQUIRED');
  });

  it('refuse une session téléphone OTP seule tant que le PIN serveur n’a pas été validé', async () => {
    const { baseUrl } = await startTestServer();
    const response = await fetch(`${baseUrl}/api/apk/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Firebase-ID-Token': 'phone-otp-only-token' },
      body: JSON.stringify({ boutiqueId: 'BTK-PHONE-OTP', deviceId: 'DEV-PHONE-OTP' }),
    });
    expect(response.status).toBe(401);
    const payload = (await response.json()) as { code?: string };
    expect(payload.code).toBe('VERIFIED_AUTH_METHOD_REQUIRED');
  });

  it('accepte une session téléphone + PIN signée par le serveur', async () => {
    const { baseUrl } = await startTestServer();
    const response = await fetch(`${baseUrl}/api/apk/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Firebase-ID-Token': 'phone-pin-token' },
      body: JSON.stringify({
        boutiqueId: 'BTK-PHONE-PIN',
        deviceId: 'DEV-PHONE-PIN',
        ownerPhone: '+22670112233',
        platform: 'android',
      }),
    });
    expect(response.status).toBe(201);
    const payload = (await response.json()) as { ok?: boolean; sync?: { status?: string } };
    expect(payload.ok).toBe(true);
    expect(payload.sync?.status).toBe('en_attente');
  });

  it('enregistre plusieurs boutiques APK, protège les jetons, contrôle les abonnements, suspend/réactive et révoque les appareils', async () => {
    const { baseUrl, apkRegistryFile, obtainAdminSessionToken } = await startTestServer();
    const adminSessionToken = await obtainAdminSessionToken();

    const adminHeaders = {
      'Content-Type': 'application/json',
      Authorization: 'Bearer owner-token',
      'X-Admin-Session': adminSessionToken,
      'X-Admin-Surface': 'admin',
    };

    // Le serveur de test utilise un stockage fichier : il doit être signalé dégradé,
    // et ne doit jamais se présenter comme persistant/production-ready.
    const healthRes = await fetch(`${baseUrl}/api/health`);
    expect(healthRes.status).toBe(503);
    const healthJson = (await healthRes.json()) as {
      ok?: boolean;
      apkRegistryConfigured?: boolean;
      storeMode?: string;
    };
    expect(healthJson.ok).toBe(false);
    expect(healthJson.apkRegistryConfigured).toBe(false);
    expect(healthJson.storeMode).toBe('file');

    // 1. Enregistrement boutique 1 (BTK-TEST-1) -> 201, token brut non stocké sur disque
    const reg1Res = await fetch(`${baseUrl}/api/apk/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Firebase-ID-Token': 'merchant-token' },
      body: JSON.stringify({
        boutiqueId: 'BTK-TEST-1',
        deviceId: 'DEV-ANDROID-001',
        shopName: 'Alimentation Watinoma',
        ownerName: 'Issa Ouédraogo',
        ownerPhone: '+22670112233',
        city: 'Ouagadougou',
        category: 'Alimentation',
        platform: 'android',
        appVersion: '1.1.4',
        userAgentSummary: 'Android 9 WebView 101',
        subscriptionPlanId: 'standard',
        // Une APK ne doit jamais pouvoir s'auto-activer en envoyant "Actif".
        subscriptionStatus: 'Actif',
      }),
    });
    expect(reg1Res.status).toBe(201);
    const reg1Json = (await reg1Res.json()) as {
      ok: boolean;
      deviceToken: string;
      sync: { boutiqueId: string; status: string; subscription: { status: string; authoritative: boolean } };
    };
    expect(reg1Json.ok).toBe(true);
    expect(reg1Json.deviceToken.length).toBeGreaterThanOrEqual(20);
    expect(reg1Json.sync.boutiqueId).toBe('BTK-TEST-1');
    expect(reg1Json.sync.status).toBe('en_attente');
    expect(reg1Json.sync.subscription.status).toBe('En attente de paiement');
    expect(reg1Json.sync.subscription.authoritative).toBe(true);

    const persistedRaw = fs.readFileSync(apkRegistryFile, 'utf8');
    expect(persistedRaw).not.toContain(reg1Json.deviceToken);
    expect(persistedRaw).toContain('tokenHash');

    const wrongOwnerRegistration = await fetch(`${baseUrl}/api/apk/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Firebase-ID-Token': 'other-merchant-token',
      },
      body: JSON.stringify({
        boutiqueId: 'BTK-TEST-1',
        deviceId: 'DEV-ANDROID-HIJACK',
        shopName: 'Tentative de rattachement',
        ownerPhone: '+22670112233',
      }),
    });
    expect(wrongOwnerRegistration.status).toBe(409);

    const wrongOwnerHeartbeat = await fetch(`${baseUrl}/api/apk/heartbeat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${reg1Json.deviceToken}`,
        'X-Firebase-ID-Token': 'other-merchant-token',
      },
      body: JSON.stringify({ boutiqueId: 'BTK-TEST-1', deviceId: 'DEV-ANDROID-001' }),
    });
    expect(wrongOwnerHeartbeat.status).toBe(403);

    // 2. Enregistrement boutique 2 (BTK-TEST-2) -> toutes deux visibles séparément
    const reg2Res = await fetch(`${baseUrl}/api/apk/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Firebase-ID-Token': 'merchant-token' },
      body: JSON.stringify({
        boutiqueId: 'BTK-TEST-2',
        deviceId: 'DEV-ANDROID-002',
        shopName: 'Mercerie Kaboré',
        ownerName: 'Aïcha Kaboré',
        ownerPhone: '+22676998877',
        city: 'Bobo-Dioulasso',
        category: 'Commerce général',
        platform: 'android',
        appVersion: '1.1.4',
      }),
    });
    expect(reg2Res.status).toBe(201);
    const reg2Json = (await reg2Res.json()) as { deviceToken: string };

    const listRes = await fetch(`${baseUrl}/api/admin/apk/shops`, { headers: adminHeaders });
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as {
      ok: boolean;
      stats: { total: number; devicesCount: number };
      shops: Array<{ boutiqueId: string; shopName: string }>;
    };
    expect(listJson.ok).toBe(true);
    expect(listJson.stats.total).toBe(2);
    expect(listJson.stats.devicesCount).toBe(2);
    expect(listJson.shops.map((s) => s.boutiqueId).sort()).toEqual(['BTK-TEST-1', 'BTK-TEST-2']);

    // 3. Ré-enregistrement même appareil sans jeton valide -> 403
    const reRegRes = await fetch(`${baseUrl}/api/apk/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Firebase-ID-Token': 'merchant-token' },
      body: JSON.stringify({
        boutiqueId: 'BTK-TEST-1',
        deviceId: 'DEV-ANDROID-001',
        shopName: 'Piratage',
        ownerPhone: '+22670112233',
      }),
    });
    expect(reRegRes.status).toBe(403);

    // 4. Heartbeat avec jeton absent ou invalide -> 401
    const hbMissing = await fetch(`${baseUrl}/api/apk/heartbeat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Firebase-ID-Token': 'merchant-token' },
      body: JSON.stringify({ boutiqueId: 'BTK-TEST-1', deviceId: 'DEV-ANDROID-001' }),
    });
    expect(hbMissing.status).toBe(401);

    const hbWrong = await fetch(`${baseUrl}/api/apk/heartbeat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer invalid-token-xxxxxxxxxxxxxxxxxxxx',
        'X-Firebase-ID-Token': 'merchant-token',
      },
      body: JSON.stringify({ boutiqueId: 'BTK-TEST-1', deviceId: 'DEV-ANDROID-001' }),
    });
    expect(hbWrong.status).toBe(401);

    // 5. Non-admin / session absente sur /api/admin/apk/shops -> 401/403 sans fuite
    const unauthRes = await fetch(`${baseUrl}/api/admin/apk/shops`);
    expect([401, 403]).toContain(unauthRes.status);
    const unauthBody = await unauthRes.text();
    expect(unauthBody).not.toContain('BTK-TEST-1');

    const merchantRes = await fetch(`${baseUrl}/api/admin/apk/shops`, {
      headers: {
        Authorization: 'Bearer merchant-token',
        'X-Admin-Session': adminSessionToken,
      },
    });
    expect([401, 403]).toContain(merchantRes.status);

    // Donne à la boutique 1 un abonnement valide pour tester la suspension puis la réactivation.
    const initialTrial = await fetch(
      `${baseUrl}/api/admin/apk/shops/BTK-TEST-1/subscription`,
      {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({ decision: 'approve_trial', note: 'Essai initial du scénario de test' }),
      },
    );
    expect(initialTrial.status).toBe(200);

    // 6 & 7. Suspension sans motif -> 400 ; suspension avec motif -> 200 + audit + commande
    const suspendNoReason = await fetch(`${baseUrl}/api/admin/apk/shops/BTK-TEST-1/status`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({ status: 'suspendu', reason: '' }),
    });
    expect(suspendNoReason.status).toBe(400);

    const suspendOk = await fetch(`${baseUrl}/api/admin/apk/shops/BTK-TEST-1/status`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({ status: 'suspendu', reason: 'Facture mensuelle échue' }),
    });
    expect(suspendOk.status).toBe(200);

    const hb1Suspended = await fetch(`${baseUrl}/api/apk/heartbeat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${reg1Json.deviceToken}`,
        'X-Firebase-ID-Token': 'merchant-token',
      },
      body: JSON.stringify({ boutiqueId: 'BTK-TEST-1', deviceId: 'DEV-ANDROID-001' }),
    });
    expect(hb1Suspended.status).toBe(200);
    const hb1Json = (await hb1Suspended.json()) as {
      sync: {
        status: string;
        statusReason: string;
        commands: Array<{ commandId: string; type: string }>;
      };
    };
    expect(hb1Json.sync.status).toBe('suspendu');
    expect(hb1Json.sync.statusReason).toBe('Facture mensuelle échue');
    expect(hb1Json.sync.commands.some((c) => c.type === 'suspend_shop')).toBe(true);

    // Boutique 2 reste strictement non affectée
    const hb2StillOk = await fetch(`${baseUrl}/api/apk/heartbeat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${reg2Json.deviceToken}`,
        'X-Firebase-ID-Token': 'merchant-token',
      },
      body: JSON.stringify({ boutiqueId: 'BTK-TEST-2', deviceId: 'DEV-ANDROID-002' }),
    });
    const hb2Json = (await hb2StillOk.json()) as { sync: { status: string } };
    expect(hb2Json.sync.status).toBe('en_attente');

    const noticeRes = await fetch(`${baseUrl}/api/admin/apk/commands`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({ scope: 'all', type: 'announcement', message: 'Avis important.' }),
    });
    expect(noticeRes.status).toBe(200);
    const noticeJson = (await noticeRes.json()) as { queuedCount: number };
    expect(noticeJson.queuedCount).toBe(2);

    const noticeHeartbeat = await fetch(`${baseUrl}/api/apk/heartbeat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${reg1Json.deviceToken}`,
        'X-Firebase-ID-Token': 'merchant-token',
      },
      body: JSON.stringify({ boutiqueId: 'BTK-TEST-1', deviceId: 'DEV-ANDROID-001' }),
    });
    const noticeSync = (await noticeHeartbeat.json()) as {
      sync: { commands: Array<{ type: string; message: string }> };
    };
    expect(noticeSync.sync.commands.some((cmd) => cmd.type === 'announcement' && cmd.message === 'Avis important.')).toBe(true);

    // Une nouvelle boutique ne reçoit l'essai qu'après validation explicite de l'admin.
    const trialApproval = await fetch(
      `${baseUrl}/api/admin/apk/shops/BTK-TEST-2/subscription`,
      {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({ decision: 'approve_trial', note: 'Essai de bienvenue approuvé' }),
      },
    );
    expect(trialApproval.status).toBe(200);
    const trialApprovalJson = (await trialApproval.json()) as {
      shop: { status: string; subscriptionStatus: string; subscriptionStartDate: string; subscriptionExpirationDate: string };
    };
    expect(trialApprovalJson.shop.status).toBe('actif');
    expect(trialApprovalJson.shop.subscriptionStatus).toBe('Actif');
    expect(
      Date.parse(trialApprovalJson.shop.subscriptionExpirationDate) -
      Date.parse(trialApprovalJson.shop.subscriptionStartDate),
    ).toBe(48 * 60 * 60 * 1000);

    const duplicateTrialApproval = await fetch(
      `${baseUrl}/api/admin/apk/shops/BTK-TEST-2/subscription`,
      {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({ decision: 'approve_trial' }),
      },
    );
    expect(duplicateTrialApproval.status).toBe(409);

    // 8. Accusé de réception de commande -> ne revient plus au heartbeat suivant
    const suspendCmd = hb1Json.sync.commands.find((c) => c.type === 'suspend_shop')!;
    const ackRes = await fetch(`${baseUrl}/api/apk/commands/ack`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${reg1Json.deviceToken}`,
        'X-Firebase-ID-Token': 'merchant-token',
      },
      body: JSON.stringify({
        boutiqueId: 'BTK-TEST-1',
        deviceId: 'DEV-ANDROID-001',
        commandId: suspendCmd.commandId,
      }),
    });
    expect(ackRes.status).toBe(200);

    const hb1AfterAck = await fetch(`${baseUrl}/api/apk/heartbeat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${reg1Json.deviceToken}`,
        'X-Firebase-ID-Token': 'merchant-token',
      },
      body: JSON.stringify({ boutiqueId: 'BTK-TEST-1', deviceId: 'DEV-ANDROID-001' }),
    });
    const hb1AfterAckJson = (await hb1AfterAck.json()) as {
      sync: { commands: Array<{ commandId: string }> };
    };
    expect(
      hb1AfterAckJson.sync.commands.some((c) => c.commandId === suspendCmd.commandId),
    ).toBe(false);

    // 9. Réactivation -> statut actif + commande reactivate_shop
    const reactivateRes = await fetch(`${baseUrl}/api/admin/apk/shops/BTK-TEST-1/status`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({ status: 'actif', reason: 'Régularisation effectuée' }),
    });
    expect(reactivateRes.status).toBe(200);
    const hb1Reactivated = await fetch(`${baseUrl}/api/apk/heartbeat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${reg1Json.deviceToken}`,
        'X-Firebase-ID-Token': 'merchant-token',
      },
      body: JSON.stringify({ boutiqueId: 'BTK-TEST-1', deviceId: 'DEV-ANDROID-001' }),
    });
    const hb1ReactJson = (await hb1Reactivated.json()) as {
      sync: { status: string; commands: Array<{ type: string }> };
    };
    expect(hb1ReactJson.sync.status).toBe('actif');
    expect(hb1ReactJson.sync.commands.some((c) => c.type === 'reactivate_shop')).toBe(true);

    // 10. Demande de paiement commerçant -> Validation Admin -> abonnement authoritative=true Actif
    const payReqRes = await fetch(`${baseUrl}/api/apk/subscription-request`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${reg1Json.deviceToken}`,
        'X-Firebase-ID-Token': 'merchant-token',
      },
      body: JSON.stringify({
        boutiqueId: 'BTK-TEST-1',
        deviceId: 'DEV-ANDROID-001',
        planId: 'pro',
        provider: 'Orange Money',
        reference: 'OM-2026-991122',
        amountXof: 10000,
      }),
    });
    expect(payReqRes.status).toBe(200);

    const approveSubRes = await fetch(`${baseUrl}/api/admin/apk/shops/BTK-TEST-1/subscription`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        decision: 'approve',
        planId: 'pro',
        durationDays: 30,
        note: 'Paiement Orange Money confirmé',
      }),
    });
    expect(approveSubRes.status).toBe(200);

    const hb1Sub = await fetch(`${baseUrl}/api/apk/heartbeat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${reg1Json.deviceToken}`,
        'X-Firebase-ID-Token': 'merchant-token',
      },
      body: JSON.stringify({ boutiqueId: 'BTK-TEST-1', deviceId: 'DEV-ANDROID-001' }),
    });
    const hb1SubJson = (await hb1Sub.json()) as {
      sync: {
        subscription: {
          authoritative: boolean;
          planId: string;
          status: string;
          expirationDate: string;
        };
      };
    };
    expect(hb1SubJson.sync.subscription.authoritative).toBe(true);
    expect(hb1SubJson.sync.subscription.planId).toBe('pro');
    expect(hb1SubJson.sync.subscription.status).toBe('Actif');
    expect(Date.parse(hb1SubJson.sync.subscription.expirationDate)).toBeGreaterThan(Date.now());

    // Un nouvel appareil d'une boutique existante apparaît dans la console, mais attend l'autorisation.
    const secondDeviceRes = await fetch(`${baseUrl}/api/apk/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Firebase-ID-Token': 'merchant-token' },
      body: JSON.stringify({
        boutiqueId: 'BTK-TEST-1',
        deviceId: 'DEV-ANDROID-003',
        shopName: 'Alimentation Watinoma',
        ownerPhone: '+22670112233',
        platform: 'android',
        appVersion: '1.1.5',
      }),
    });
    expect(secondDeviceRes.status).toBe(201);
    const secondDeviceJson = (await secondDeviceRes.json()) as {
      deviceToken: string;
      sync: { deviceRevoked: boolean; revokedReason: string };
    };
    expect(secondDeviceJson.sync.deviceRevoked).toBe(true);
    expect(secondDeviceJson.sync.revokedReason).toContain('attente');

    const pendingDeviceHeartbeat = await fetch(`${baseUrl}/api/apk/heartbeat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${secondDeviceJson.deviceToken}`,
        'X-Firebase-ID-Token': 'merchant-token',
      },
      body: JSON.stringify({ boutiqueId: 'BTK-TEST-1', deviceId: 'DEV-ANDROID-003' }),
    });
    const pendingDeviceSync = (await pendingDeviceHeartbeat.json()) as {
      sync: { deviceRevoked: boolean };
    };
    expect(pendingDeviceSync.sync.deviceRevoked).toBe(true);

    const approveDeviceRes = await fetch(
      `${baseUrl}/api/admin/apk/shops/BTK-TEST-1/devices/DEV-ANDROID-003/revoke`,
      {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({ revoked: false }),
      },
    );
    expect(approveDeviceRes.status).toBe(200);

    const approvedDeviceHeartbeat = await fetch(`${baseUrl}/api/apk/heartbeat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${secondDeviceJson.deviceToken}`,
        'X-Firebase-ID-Token': 'merchant-token',
      },
      body: JSON.stringify({ boutiqueId: 'BTK-TEST-1', deviceId: 'DEV-ANDROID-003' }),
    });
    const approvedDeviceSync = (await approvedDeviceHeartbeat.json()) as {
      sync: { deviceRevoked: boolean };
    };
    expect(approvedDeviceSync.sync.deviceRevoked).toBe(false);

    // 11. Révocation d'appareil + audit logs + JSON 404 strict sur route inconnue
    const revokeRes = await fetch(
      `${baseUrl}/api/admin/apk/shops/BTK-TEST-1/devices/DEV-ANDROID-001/revoke`,
      {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({ revoked: true, reason: 'Téléphone signalé perdu' }),
      },
    );
    expect(revokeRes.status).toBe(200);

    const hb1Revoked = await fetch(`${baseUrl}/api/apk/heartbeat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${reg1Json.deviceToken}`,
        'X-Firebase-ID-Token': 'merchant-token',
      },
      body: JSON.stringify({ boutiqueId: 'BTK-TEST-1', deviceId: 'DEV-ANDROID-001' }),
    });
    const hb1RevJson = (await hb1Revoked.json()) as {
      sync: { deviceRevoked: boolean; revokedReason: string };
    };
    expect(hb1RevJson.sync.deviceRevoked).toBe(true);
    expect(hb1RevJson.sync.revokedReason).toBe('Téléphone signalé perdu');

    const auditRes = await fetch(`${baseUrl}/api/admin/apk/audit-logs`, { headers: adminHeaders });
    expect(auditRes.status).toBe(200);
    const auditJson = (await auditRes.json()) as {
      ok: boolean;
      auditLogs: Array<{ action: string; boutiqueId: string }>;
    };
    expect(auditJson.ok).toBe(true);
    const actions = auditJson.auditLogs.map((l) => l.action);
    expect(actions).toContain('shop_registered');
    expect(actions).toContain('shop_status_changed');
    expect(actions).toContain('payment_request_submitted');
    expect(actions).toContain('subscription_approved');
    expect(actions).toContain('trial_approved');
    expect(actions).toContain('device_revoked');

    const unknownRes = await fetch(`${baseUrl}/api/admin/apk/unknown-route`, {
      headers: adminHeaders,
    });
    expect(unknownRes.status).toBe(404);
    expect(unknownRes.headers.get('content-type')).toContain('application/json');
    const unknownJson = (await unknownRes.json()) as { ok: boolean; code: string };
    expect(unknownJson.ok).toBe(false);
    expect(unknownJson.code).toBe('ADMIN_API_ROUTE_NOT_FOUND');
  });

  it('conserve les jetons APK après redémarrage serveur même sans APK_REGISTRY_TOKEN_SECRET', async () => {
    const sharedRegistryFile = createTempFile('boutika-apk-restart');
    const sharedAdminFile = createTempFile('boutika-admin-restart');

    const prevApkSecret = process.env.APK_REGISTRY_TOKEN_SECRET;
    const prevAdminSecret = process.env.ADMIN_SESSION_SECRET;
    delete process.env.APK_REGISTRY_TOKEN_SECRET;
    delete process.env.ADMIN_SESSION_SECRET;

    try {
      const startInstance = async () => {
        const { app } = createBoutikaApiApp({
          disableFirestoreRest: true,
          verifyIdToken: async () => ({
            uid: 'uid-owner-001',
            email: 'alainkoeta066@gmail.com',
            emailVerified: true,
            signInProvider: 'google.com',
          }),
          adminSecurityOptions: {
            ownerEmail: 'alainkoeta066@gmail.com',
            envPasscode: 'AdminSecret#2026',
            stateFilePath: sharedAdminFile,
          },
          apkRegistryOptions: {
            stateFilePath: sharedRegistryFile,
          },
        });
        const srv = http.createServer(app);
        await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()));
        activeServers.push(srv);
        const port = (srv.address() as AddressInfo).port;
        return `http://127.0.0.1:${port}`;
      };

      const url1 = await startInstance();
      const regRes = await fetch(`${url1}/api/apk/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Firebase-ID-Token': 'merchant-token' },
        body: JSON.stringify({
          boutiqueId: 'BTK-RESTART-1',
          deviceId: 'DEV-RESTART-001',
          shopName: 'Boutique Persistance',
          ownerPhone: '+22670001122',
          platform: 'android',
          appVersion: '1.1.4',
        }),
      });
      expect(regRes.status).toBe(201);
      const { deviceToken } = (await regRes.json()) as { deviceToken: string };

      const url2 = await startInstance();
      const hbRes = await fetch(`${url2}/api/apk/heartbeat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${deviceToken}`,
          'X-Firebase-ID-Token': 'merchant-token',
        },
        body: JSON.stringify({
          boutiqueId: 'BTK-RESTART-1',
          deviceId: 'DEV-RESTART-001',
        }),
      });
      expect(hbRes.status).toBe(200);
      const hbJson = (await hbRes.json()) as { ok?: boolean };
      expect(hbJson.ok).toBe(true);
    } finally {
      if (prevApkSecret !== undefined) process.env.APK_REGISTRY_TOKEN_SECRET = prevApkSecret;
      if (prevAdminSecret !== undefined) process.env.ADMIN_SESSION_SECRET = prevAdminSecret;
    }
  });

  it('distribue les tarifs normalisés sur /api/public/platform-config et dans /api/apk/heartbeat', async () => {
    const adminStateFile = createTempFile('boutika-pub-admin-sec');
    const apkRegistryFile = createTempFile('boutika-pub-apk-registry');

    const { app } = createBoutikaApiApp({
      disableFirestoreRest: true,
      verifyIdToken: async () => ({
        uid: 'uid-merchant-001',
        email: 'merchant@boutika.bf',
        emailVerified: true,
        signInProvider: 'google.com',
        role: 'merchant',
      }),
      adminSecurityOptions: {
        ownerEmail: 'alainkoeta066@gmail.com',
        envPasscode: 'AdminSecret#2026',
        sessionSecret: 'apk-public-config-test-secret',
        stateFilePath: adminStateFile,
      },
      apkRegistryOptions: {
        stateFilePath: apkRegistryFile,
        loadPublicPlatformConfig: async () => ({
          plans: [
            {
              id: 'decouverte',
              name: 'Essai Gratuit',
              tagline: 'Ensuite dès 2 000 F CFA / mois.',
              priceFCFA: 0,
              durationDays: 2,
              maxBoutiques: 1,
              maxProducts: 500,
              aiDailyQuota: 5,
              aiMonthlyQuota: 10,
              maxDailySales: 100,
              aiTier: 'Standard',
              dashboardAccess: true,
              features: ['Puis 2 000 F CFA'],
            },
            {
              id: 'standard',
              name: 'Formule Standard',
              tagline: 'Standard',
              priceFCFA: 2000,
              durationDays: 30,
              maxBoutiques: 1,
              maxProducts: 500,
              aiDailyQuota: 15,
              aiMonthlyQuota: 200,
              aiTier: 'Standard',
              dashboardAccess: true,
              features: ['Gestion complète'],
            },
          ],
          latestAppVersion: '1.2.0',
          apkDownloadUrl: '',
          releaseNotes: 'Mise à jour auto',
          paymentOperators: null,
        }),
      },
    });

    const srv = http.createServer(app);
    await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()));
    activeServers.push(srv);
    const baseUrl = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;

    const pubRes = await fetch(`${baseUrl}/api/public/platform-config`);
    expect(pubRes.status).toBe(200);
    const pubJson = (await pubRes.json()) as {
      ok?: boolean;
      plans?: Array<{ id: string; priceFCFA: number; durationDays: number }>;
    };
    expect(pubJson.ok).toBe(true);
    expect(pubJson.plans?.find((p) => p.id === 'standard')?.priceFCFA).toBe(2500);
    expect(pubJson.plans?.find((p) => p.id === 'premium')?.durationDays).toBe(60);
    expect(pubJson.plans?.find((p) => p.id === 'business')?.durationDays).toBe(150);

    const regRes = await fetch(`${baseUrl}/api/apk/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Firebase-ID-Token': 'merchant-token' },
      body: JSON.stringify({
        boutiqueId: 'BTK-PUB-SYNC-1',
        deviceId: 'DEV-PUB-SYNC-1',
        shopName: 'Boutique Sync Tarifs',
        ownerPhone: '+22670112233',
        platform: 'android',
        appVersion: '1.1.4',
      }),
    });
    expect(regRes.status).toBe(201);
    const regJson = (await regRes.json()) as {
      deviceToken: string;
      sync?: {
        publicPlatformConfig?: {
          plans: Array<{ id: string; priceFCFA: number; durationDays: number }>;
        } | null;
      };
    };
    expect(
      regJson.sync?.publicPlatformConfig?.plans.find((p) => p.id === 'standard')?.priceFCFA,
    ).toBe(2500);

    const hbRes = await fetch(`${baseUrl}/api/apk/heartbeat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${regJson.deviceToken}`,
        'X-Firebase-ID-Token': 'merchant-token',
      },
      body: JSON.stringify({
        boutiqueId: 'BTK-PUB-SYNC-1',
        deviceId: 'DEV-PUB-SYNC-1',
      }),
    });
    expect(hbRes.status).toBe(200);
    const hbJson = (await hbRes.json()) as {
      sync?: {
        publicPlatformConfig?: {
          latestAppVersion?: string;
          plans: Array<{ id: string; priceFCFA: number; durationDays: number }>;
        } | null;
      };
    };
    expect(hbJson.sync?.publicPlatformConfig?.latestAppVersion).toBe('1.2.0');
    expect(
      hbJson.sync?.publicPlatformConfig?.plans.find((p) => p.id === 'business')?.durationDays,
    ).toBe(150);
  });
});
