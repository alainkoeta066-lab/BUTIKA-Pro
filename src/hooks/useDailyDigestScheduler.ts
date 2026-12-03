import { useEffect, useRef } from 'react';
import { DateKey } from '../utils/bilan';
import { DailyDigestSettings, isDigestDue, todayKey } from '../utils/digestSchedule';

interface UseDailyDigestSchedulerParams {
  boutiqueId?: string;
  settings: DailyDigestSettings;
  onDue: (today: DateKey) => void;
}

export function useDailyDigestScheduler({
  boutiqueId,
  settings,
  onDue,
}: UseDailyDigestSchedulerParams): void {
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const boutiqueIdRef = useRef(boutiqueId);
  boutiqueIdRef.current = boutiqueId;

  const onDueRef = useRef(onDue);
  onDueRef.current = onDue;

  useEffect(() => {
    const check = () => {
      try {
        const now = new Date();
        if (isDigestDue(now, settingsRef.current, boutiqueIdRef.current)) {
          onDueRef.current(todayKey(now));
        }
      } catch {
        // Ne jamais lever d'exception depuis le planificateur
      }
    };

    check();

    // Vérification toutes les 5 secondes pour déclencher dès la minute programmée
    const timerId = globalThis.setInterval(check, 5_000);
    const handleVisibility = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        check();
      }
    };
    const handleFocus = () => {
      check();
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibility);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('focus', handleFocus);
    }

    return () => {
      globalThis.clearInterval(timerId);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibility);
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('focus', handleFocus);
      }
    };
  }, [
    boutiqueId,
    settings.enabled,
    settings.time,
    settings.recipientPhone,
    settings.lastTriggeredDate,
    settings.lastTriggeredSlot,
    settings.lastTriggeredBoutiqueId,
  ]);
}
