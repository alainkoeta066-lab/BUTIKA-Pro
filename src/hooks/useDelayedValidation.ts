import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Délai rassurant de 2 secondes appliqué avant toute validation/enregistrement
 * afin de laisser le temps de vérifier les données et d'éviter les doubles clics.
 */
export const VALIDATION_DELAY_MS = 2000;

/**
 * Attend un délai exact (annulable via signal si besoin) et garantit
 * qu'une opération asynchrone rapide dure au moins `minMs`.
 */
export async function waitMinimumDelay(
  startMs: number,
  minMs: number = VALIDATION_DELAY_MS,
): Promise<void> {
  const elapsed = Date.now() - startMs;
  const remaining = Math.max(0, minMs - elapsed);
  if (remaining <= 0) return;
  await new Promise<void>((resolve) => {
    globalThis.setTimeout(resolve, remaining);
  });
}

export function useDelayedValidation(delayMs: number = VALIDATION_DELAY_MS) {
  const [pendingKey, setPendingKey] = useState<string | null>(null);
  const timerRef = useRef<ReturnType<typeof globalThis.setTimeout> | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (timerRef.current !== null) {
        globalThis.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

  /**
   * Lance une attente de 2 secondes avant d'exécuter `action`.
   * Empêche toute double validation pendant l'attente et nettoie le timer au démontage.
   */
  const runDelayed = useCallback(
    (key: string, action: () => void | Promise<void>) => {
      if (pendingKey !== null) return;
      setPendingKey(key);
      if (timerRef.current !== null) {
        globalThis.clearTimeout(timerRef.current);
      }
      timerRef.current = globalThis.setTimeout(() => {
        timerRef.current = null;
        if (!mountedRef.current) return;
        Promise.resolve(action()).finally(() => {
          if (mountedRef.current) {
            setPendingKey(null);
          }
        });
      }, delayMs);
    },
    [pendingKey, delayMs],
  );

  /**
   * Exécute immédiatement une action asynchrone (ex. popup OAuth, hashing WebCrypto,
   * écriture Firestore) tout en garantissant au minimum `delayMs` (2s) d'indicateur visuel.
   */
  const runWithMinDelay = useCallback(
    async <T,>(key: string, action: () => Promise<T>): Promise<T | undefined> => {
      if (pendingKey !== null) return undefined;
      const startedAt = Date.now();
      setPendingKey(key);
      try {
        const result = await action();
        await waitMinimumDelay(startedAt, delayMs);
        return result;
      } finally {
        if (mountedRef.current) {
          setPendingKey(null);
        }
      }
    },
    [pendingKey, delayMs],
  );

  return {
    pendingKey,
    isPending: pendingKey !== null,
    isPendingKey: (key: string) => pendingKey === key,
    runDelayed,
    runWithMinDelay,
  };
}
