import type { Firestore } from 'firebase-admin/firestore';
import type {
  MerchantPhonePinAttempt,
  MerchantPhonePinCredential,
  MerchantPhonePinStore,
} from './merchantPhonePinServer.ts';

function asCredential(value: FirebaseFirestore.DocumentData | undefined): MerchantPhonePinCredential | null {
  if (!value || typeof value.uid !== 'string' || typeof value.salt !== 'string' || typeof value.pinHash !== 'string') {
    return null;
  }
  return {
    uid: value.uid,
    salt: value.salt,
    pinHash: value.pinHash,
    createdAtMs: Number(value.createdAtMs) || 0,
    updatedAtMs: Number(value.updatedAtMs) || 0,
  };
}

function asAttempt(value: FirebaseFirestore.DocumentData | undefined): MerchantPhonePinAttempt {
  return {
    failedAttempts: Math.max(0, Math.floor(Number(value?.failedAttempts) || 0)),
    lockedUntilMs: Math.max(0, Number(value?.lockedUntilMs) || 0),
  };
}

export function createFirestoreMerchantPhonePinStore(db: Firestore): MerchantPhonePinStore {
  const credentials = db.collection('merchantPhonePinCredentials');
  const attempts = db.collection('merchantPhonePinAttempts');

  return {
    async getCredential(phoneKey) {
      const snap = await credentials.doc(phoneKey).get();
      return snap.exists ? asCredential(snap.data()) : null;
    },

    async saveCredential(phoneKey, credential) {
      const ref = credentials.doc(phoneKey);
      await db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        const existing = asCredential(snap.data());
        if (existing && existing.uid !== credential.uid) {
          throw new Error('PHONE_ALREADY_LINKED');
        }
        tx.set(ref, credential, { merge: false });
      });
    },

    async getAttempt(phoneKey) {
      const snap = await attempts.doc(phoneKey).get();
      return asAttempt(snap.data());
    },

    async recordFailure(phoneKey, nowMs) {
      const ref = attempts.doc(phoneKey);
      return db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        const current = asAttempt(snap.data());
        const failedAttempts = current.failedAttempts + 1;
        const lockedUntilMs = failedAttempts >= 5 ? nowMs + 15 * 60 * 1000 : 0;
        const next = { failedAttempts, lockedUntilMs, updatedAtMs: nowMs };
        tx.set(ref, next, { merge: true });
        return { failedAttempts, lockedUntilMs };
      });
    },

    async resetAttempt(phoneKey) {
      await attempts.doc(phoneKey).set({ failedAttempts: 0, lockedUntilMs: 0, updatedAtMs: Date.now() }, { merge: true });
    },
  };
}
