import { describe, expect, it } from 'vitest';
import { createAdminPlatformService, type AdminFirestoreAdapter } from '../adminPlatformServer';
import { createAdminSecurityManager } from '../adminSecurityServer';

describe('adminPlatformServer — synchronisation accessStatus boutique & marchand', () => {
  it('synchronise accessStatus sur boutiques et merchants lors de la suspension puis réactivation', async () => {
    const patches: Array<{
      collectionPath: string;
      docId: string;
      data: Record<string, unknown>;
      mask: string[];
      serverTs?: string[];
    }> = [];

    const mockAdapter: AdminFirestoreAdapter = {
      mode: 'caller-id-token-rest',
      async getDocument(collectionPath, docId) {
        if (collectionPath === 'boutiques' && docId === 'BTK-SYNC-1') {
          return {
            ok: true,
            status: 200,
            data: {
              name: 'Alimentation Ouaga',
              merchantId: 'MCH-BTK-SYNC01',
              planId: 'standard',
            },
          };
        }
        return { ok: false, status: 404, error: 'HTTP 404' };
      },
      async listDocuments() {
        return { ok: true, status: 200, data: [] };
      },
      async upsertDocument() {
        return { ok: true, status: 200 };
      },
      async patchDocument(collectionPath, docId, data, mask, _idToken, serverTs) {
        patches.push({ collectionPath, docId, data, mask, serverTs });
        return { ok: true, status: 200 };
      },
    };

    const nowMs = 1_800_000_000_000;
    const ownerUser = {
      uid: 'uid-owner',
      email: 'alainkoeta066@gmail.com',
      emailVerified: true,
    };

    const security = createAdminSecurityManager({
      ownerEmail: 'alainkoeta066@gmail.com',
      envPasscode: 'SecretPass#2026',
      sessionSecret: 'test-session-secret-001',
      verifyIdToken: async () => ownerUser,
      now: () => nowMs,
    });

    const verifyRes = {
      statusCode: 200,
      headers: {} as Record<string, string>,
      payload: {} as Record<string, unknown>,
      status(code: number) {
        this.statusCode = code;
        return this;
      },
      setHeader(name: string, value: string) {
        this.headers[name] = value;
      },
      json(payload: unknown) {
        this.payload = payload as Record<string, unknown>;
      },
    };
    await security.handleVerify(
      {
        headers: {
          authorization: 'Bearer owner-token',
          'x-admin-surface': 'admin',
        },
        body: { passcode: 'SecretPass#2026' },
      },
      verifyRes,
    );
    const sessionToken = String(verifyRes.payload.token || '');
    expect(sessionToken).toBeTruthy();

    const platform = createAdminPlatformService({
      authenticateSignedInUser: security.authenticateSignedInUser,
      authenticateOwnerSession: security.authenticateOwnerSession,
      resolveUserOwnerStatus: security.resolveUserOwnerStatus,
      getSecurityEvents: security.getSecurityEvents,
      firestoreAdapter: mockAdapter,
      now: () => nowMs,
    });

    const callChangeStatus = async (nextStatus: 'Suspendu' | 'Actif', reason: string) => {
      const res = {
        statusCode: 200,
        headers: {} as Record<string, string>,
        payload: {} as Record<string, unknown>,
        status(code: number) {
          this.statusCode = code;
          return this;
        },
        setHeader(name: string, value: string) {
          this.headers[name] = value;
        },
        json(payload: unknown) {
          this.payload = payload as Record<string, unknown>;
        },
      };
      await platform.handleChangeShopStatus(
        {
          headers: {
            authorization: 'Bearer owner-token',
            'x-admin-session': sessionToken,
            'x-admin-surface': 'admin',
          },
          params: { boutiqueId: 'BTK-SYNC-1' },
          body: { nextStatus, confirmed: true, reason },
        },
        res,
      );
      return res;
    };

    const suspRes = await callChangeStatus('Suspendu', 'Retard de règlement mensuel');
    expect(suspRes.statusCode).toBe(200);
    expect(patches[0]).toEqual({
      collectionPath: 'boutiques',
      docId: 'BTK-SYNC-1',
      data: { subscriptionStatus: 'Suspendu', accessStatus: 'COMPTE_SUSPENDU' },
      mask: ['subscriptionStatus', 'accessStatus'],
      serverTs: ['updatedAt'],
    });
    expect(patches[1]).toEqual({
      collectionPath: 'merchants',
      docId: 'MCH-BTK-SYNC01',
      data: {
        accessStatus: 'COMPTE_SUSPENDU',
        lastDecisionNote: 'Retard de règlement mensuel',
      },
      mask: ['accessStatus', 'lastDecisionNote'],
      serverTs: ['updatedAt'],
    });

    patches.length = 0;
    const reactRes = await callChangeStatus('Actif', 'Paiement confirmé par support');
    expect(reactRes.statusCode).toBe(200);
    expect(patches[0].data).toEqual({
      subscriptionStatus: 'Actif',
      accessStatus: 'ABONNEMENT_ACTIF',
    });
    expect(patches[1].data).toEqual({
      accessStatus: 'ABONNEMENT_ACTIF',
      lastDecisionNote: 'Paiement confirmé par support',
    });
  });
});
