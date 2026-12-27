import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createAdminSecurityManager } from '../adminSecurityServer';
import type { HttpResponseLike } from '../assistantSecurity';

function createMockRes(): HttpResponseLike & { body: Record<string, unknown> } {
  const res: HttpResponseLike & { body: Record<string, unknown> } = {
    statusCode: 200,
    headers: {},
    body: {},
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    setHeader(name: string, value: string) {
      this.headers[name] = value;
    },
    json(payload: unknown) {
      this.body = (payload && typeof payload === 'object' ? payload : { payload }) as Record<
        string,
        unknown
      >;
    },
  };
  return res;
}

const tempFiles: string[] = [];

function createTempStateFile(): string {
  const filePath = path.join(
    os.tmpdir(),
    `boutika-admin-sec-test-${Date.now()}-${Math.random().toString(36).slice(2)}.json`,
  );
  tempFiles.push(filePath);
  return filePath;
}

afterEach(() => {
  for (const f of tempFiles.splice(0, tempFiles.length)) {
    try {
      if (fs.existsSync(f)) fs.unlinkSync(f);
    } catch {
      // ignore
    }
  }
});

describe('adminSecurityServer', () => {
  it('refuse en 403 tout compte Google autre que le propriétaire alainkoeta066@gmail.com', async () => {
    const manager = createAdminSecurityManager({
      verifyIdToken: async () => ({
        uid: 'uid-intruder',
        email: 'autre.commercant@gmail.com',
        emailVerified: true,
      }),
      envPasscode: 'SuperSecretAdmin#2026',
      sessionSecret: 'test-secret-hmac',
      stateFilePath: createTempStateFile(),
    });

    const res = createMockRes();
    await manager.handleStatus({ headers: { authorization: 'Bearer tok-intruder' }, body: {} }, res);
    expect(res.statusCode).toBe(403);
    expect(res.body.code).toBe('OWNER_ONLY_DENIED');
  });

  it('refuse en 403 si emailVerified est false même avec le bon email', async () => {
    const manager = createAdminSecurityManager({
      verifyIdToken: async () => ({
        uid: 'uid-owner',
        email: 'alainkoeta066@gmail.com',
        emailVerified: false,
      }),
      envPasscode: 'SuperSecretAdmin#2026',
      sessionSecret: 'test-secret-hmac',
      stateFilePath: createTempStateFile(),
    });

    const res = createMockRes();
    await manager.handleStatus({ headers: { authorization: 'Bearer tok' }, body: {} }, res);
    expect(res.statusCode).toBe(403);
    expect(res.body.code).toBe('EMAIL_NOT_VERIFIED');
  });

  it('permet initialisation du Code Maître scrypt, déverrouillage double-facteur et verrouillage session', async () => {
    const stateFile = createTempStateFile();
    const manager = createAdminSecurityManager({
      verifyIdToken: async () => ({
        uid: 'uid-owner-1',
        email: 'alainkoeta066@gmail.com',
        emailVerified: true,
      }),
      sessionSecret: 'test-secret-hmac',
      stateFilePath: stateFile,
    });

    const statusBefore = createMockRes();
    await manager.handleStatus({ headers: { authorization: 'Bearer owner-tok' }, body: {} }, statusBefore);
    expect(statusBefore.statusCode).toBe(200);
    expect(statusBefore.body.passcodeConfigured).toBe(false);

    const setupRes = createMockRes();
    await manager.handleSetupPasscode(
      { headers: { authorization: 'Bearer owner-tok' }, body: { passcode: 'MonCodeMaitre#99' } },
      setupRes,
    );
    expect(setupRes.statusCode).toBe(200);
    expect(typeof setupRes.body.token).toBe('string');

    const sessionToken = String(setupRes.body.token);

    const eventsOk = createMockRes();
    await manager.handleSecurityEvents(
      {
        headers: {
          authorization: 'Bearer owner-tok',
          'x-admin-session': sessionToken,
        },
        body: {},
      },
      eventsOk,
    );
    expect(eventsOk.statusCode).toBe(200);
    expect(Array.isArray(eventsOk.body.events)).toBe(true);

    const logoutRes = createMockRes();
    await manager.handleLogout(
      {
        headers: {
          authorization: 'Bearer owner-tok',
          'x-admin-session': sessionToken,
        },
        body: {},
      },
      logoutRes,
    );
    expect(logoutRes.statusCode).toBe(200);

    const eventsAfterLogout = createMockRes();
    await manager.handleSecurityEvents(
      {
        headers: {
          authorization: 'Bearer owner-tok',
          'x-admin-session': sessionToken,
        },
        body: {},
      },
      eventsAfterLogout,
    );
    expect(eventsAfterLogout.statusCode).toBe(401);
  });

  it('conserve le Code Maître modifié dans un stockage partagé entre redémarrages', async () => {
    const storedRecord: {
      current: { salt: string; hash: string; updatedAt: string } | null;
    } = { current: null };
    const passcodeStorage = {
      load: async () => storedRecord.current,
      save: async (record: { salt: string; hash: string; updatedAt: string }) => {
        storedRecord.current = record;
      },
    };
    const ownerOptions = {
      verifyIdToken: async () => ({
        uid: 'uid-owner-storage',
        email: 'alainkoeta066@gmail.com',
        emailVerified: true,
      }),
      sessionSecret: 'shared-test-secret',
      passcodeStorage,
    };

    const firstManager = createAdminSecurityManager(ownerOptions);
    const setupRes = createMockRes();
    await firstManager.handleSetupPasscode(
      { headers: { authorization: 'Bearer owner-tok' }, body: { passcode: 'CodeInitial#2026' } },
      setupRes,
    );
    expect(setupRes.statusCode).toBe(200);
    expect(storedRecord.current?.hash).not.toContain('CodeInitial#2026');

    const changeRes = createMockRes();
    await firstManager.handleChangePasscode(
      {
        headers: {
          authorization: 'Bearer owner-tok',
          'x-admin-session': String(setupRes.body.token),
        },
        body: { currentPasscode: 'CodeInitial#2026', newPasscode: 'CodeModifie#2027' },
      },
      changeRes,
    );
    expect(changeRes.statusCode).toBe(200);
    expect(changeRes.body.code).toBe('PASSCODE_CHANGED');

    const restartedManager = createAdminSecurityManager(ownerOptions);
    const oldCodeRes = createMockRes();
    await restartedManager.handleVerify(
      { headers: { authorization: 'Bearer owner-tok' }, body: { passcode: 'CodeInitial#2026' } },
      oldCodeRes,
    );
    expect(oldCodeRes.statusCode).toBe(403);

    const newCodeRes = createMockRes();
    await restartedManager.handleVerify(
      { headers: { authorization: 'Bearer owner-tok' }, body: { passcode: 'CodeModifie#2027' } },
      newCodeRes,
    );
    expect(newCodeRes.statusCode).toBe(200);
    expect(typeof newCodeRes.body.token).toBe('string');
  });

  it('verrouille après 5 codes Maître erronés (anti brute-force)', async () => {
    let clock = 1_700_000_000_000;
    const manager = createAdminSecurityManager({
      verifyIdToken: async () => ({
        uid: 'uid-owner-bf',
        email: 'alainkoeta066@gmail.com',
        emailVerified: true,
      }),
      envPasscode: 'CodeValide#2026',
      sessionSecret: 'test-secret-hmac',
      stateFilePath: createTempStateFile(),
      now: () => clock,
    });

    for (let i = 0; i < 4; i++) {
      const failRes = createMockRes();
      await manager.handleVerify(
        { headers: { authorization: 'Bearer owner-tok' }, body: { passcode: 'MauvaisCode123' } },
        failRes,
      );
      expect(failRes.statusCode).toBe(403);
    }

    const lockRes = createMockRes();
    await manager.handleVerify(
      { headers: { authorization: 'Bearer owner-tok' }, body: { passcode: 'MauvaisCode123' } },
      lockRes,
    );
    expect(lockRes.statusCode).toBe(429);
    expect(lockRes.body.code).toBe('ADMIN_LOCKED_OUT');

    // Même avec le bon code, bloqué pendant 15 minutes
    const stillLocked = createMockRes();
    await manager.handleVerify(
      { headers: { authorization: 'Bearer owner-tok' }, body: { passcode: 'CodeValide#2026' } },
      stillLocked,
    );
    expect(stillLocked.statusCode).toBe(429);

    // Après 16 minutes, autorisé
    clock += 16 * 60 * 1000;
    const unlockedRes = createMockRes();
    await manager.handleVerify(
      { headers: { authorization: 'Bearer owner-tok' }, body: { passcode: 'CodeValide#2026' } },
      unlockedRes,
    );
    expect(unlockedRes.statusCode).toBe(200);
    expect(unlockedRes.body.ok).toBe(true);
  });
});
