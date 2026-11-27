import { useEffect, useRef } from 'react';
import { DateKey } from '../utils/bilan';
import { DailyDigestSettings, isDigestDue, todayKey } from '../utils/digestSchedule';

interface UseDailyDigestSchedulerParams {
  settings: DailyDigestSettings;
  onDue: (today: DateKey) => void;
}

export function useDailyDigestScheduler({ settings, onDue }: UseDailyDigestSchedulerParams): void {
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const onDueRef = useRef(onDue);
  onDueRef.current = onDue;

  useEffect(() => {
    const check = () => {
      try {
        const now = new Date();
        if (isDigestDue(now, settingsRef.current)) {
          onDueRef.current(todayKey(now));
        }
      } catch {
        // Ne jamais lever d'exception depuis le planificateur
      }
    };

    check();

    const timerId = window.setInterval(check, 30_000);
    const handleVisibility = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        check();
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.clearInterval(timerId);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [settings.enabled, settings.time, settings.lastTriggeredDate]);
}
