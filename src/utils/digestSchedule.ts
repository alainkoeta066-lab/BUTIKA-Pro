import { BilanPeriod, DateKey, isDateKey, lastDayOfMonth } from './bilan';

export interface DailyDigestSettings {
  enabled: boolean;
  time: string; // 'HH:MM' 24 h, valide de 00:00 à 23:59
  recipientPhone: string;
  appendMonthEnd: boolean;
  appendYearEnd: boolean;
  includePdf?: boolean;
  lastTriggeredDate: DateKey | null;
  lastTriggeredSlot?: string | null; // 'YYYY-MM-DD@HH:MM'
  lastTriggeredBoutiqueId?: string | null;
}

export function isValidTime(t: string): boolean {
  if (typeof t !== 'string') return false;
  return /^([01]\d|2[0-3]):([0-5]\d)$/.test(t);
}

export function todayKey(now: Date): DateKey {
  const y = String(now.getFullYear()).padStart(4, '0');
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function timeToMinutes(t: string): number {
  if (!isValidTime(t)) return -1;
  const [hhStr, mmStr] = t.split(':');
  return Number(hhStr) * 60 + Number(mmStr);
}

export function digestSlotKey(dateKey: DateKey, time: string): string {
  return `${dateKey}@${time}`;
}

export function isDigestDue(
  now: Date,
  s: DailyDigestSettings,
  boutiqueId?: string,
): boolean {
  if (!s.enabled) return false;
  if (!isValidTime(s.time)) return false;

  const today = todayKey(now);
  const sameBoutique =
    !boutiqueId || !s.lastTriggeredBoutiqueId || s.lastTriggeredBoutiqueId === boutiqueId;
  if (sameBoutique && s.lastTriggeredDate === today) {
    if (!s.lastTriggeredSlot || s.lastTriggeredSlot === digestSlotKey(today, s.time)) {
      return false;
    }
  }

  const targetMinutes = timeToMinutes(s.time);
  const currentMinutes = now.getHours() * 60 + now.getMinutes();

  return currentMinutes >= targetMinutes;
}

export function shouldResetTriggerForTimeChange(now: Date, newTime: string): boolean {
  const targetMinutes = timeToMinutes(newTime);
  if (targetMinutes < 0) return false;
  const currentMinutes = now.getHours() * 60 + now.getMinutes();
  return targetMinutes > currentMinutes;
}

export function describeNextDigestSchedule(
  now: Date,
  s: DailyDigestSettings,
): {
  active: boolean;
  alreadySentToday: boolean;
  remainingLabel: string;
} {
  if (!s.enabled || !isValidTime(s.time)) {
    return { active: false, alreadySentToday: false, remainingLabel: 'Désactivé' };
  }

  const today = todayKey(now);
  const alreadySentToday =
    s.lastTriggeredDate === today &&
    (!s.lastTriggeredSlot || s.lastTriggeredSlot === digestSlotKey(today, s.time));

  const targetMinutes = timeToMinutes(s.time);
  const currentMinutes = now.getHours() * 60 + now.getMinutes();

  if (alreadySentToday) {
    return {
      active: true,
      alreadySentToday: true,
      remainingLabel: `Déjà préparé aujourd'hui (${s.time}) · Prochain envoi demain à ${s.time}`,
    };
  }

  if (currentMinutes >= targetMinutes) {
    return {
      active: true,
      alreadySentToday: false,
      remainingLabel: `Heure atteinte (${s.time}) · Déclenchement immédiat`,
    };
  }

  const diffMin = targetMinutes - currentMinutes;
  const h = Math.floor(diffMin / 60);
  const m = diffMin % 60;
  const duration = h > 0 ? `${h}h ${String(m).padStart(2, '0')}min` : `${m} min`;
  return {
    active: true,
    alreadySentToday: false,
    remainingLabel: `Aujourd'hui à ${s.time} (dans ${duration})`,
  };
}

export function digestPeriods(today: DateKey, s: DailyDigestSettings): BilanPeriod[] {
  if (!isDateKey(today)) return [];
  const [yearStr, monthStr, dayStr] = today.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);

  const periods: BilanPeriod[] = [{ kind: 'day', date: today }];

  if (s.appendMonthEnd && day === lastDayOfMonth(year, month)) {
    periods.push({ kind: 'month', year, month });
  }

  if (s.appendYearEnd && month === 12 && day === 31) {
    periods.push({ kind: 'year', year });
  }

  return periods;
}

export async function syncDailyDigestWithServiceWorker(payload: {
  enabled: boolean;
  time: string;
  recipientPhone: string;
  boutiqueName: string;
  whatsappUrl: string | null;
  summaryText: string;
  lastTriggeredDate: DateKey | null;
}): Promise<void> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  try {
    const reg = await navigator.serviceWorker.ready;
    reg.active?.postMessage({
      type: 'BOUTIKA_SYNC_DIGEST',
      payload,
    });
  } catch {
    // Ignore when Service Worker is unavailable
  }
}

export async function dispatchDailyDigestNotification(params: {
  boutiqueName: string;
  time: string;
  whatsappUrl: string | null;
  summaryPreview: string;
  pdfReady?: boolean;
  pdfFailed?: boolean;
  errorReason?: string;
}): Promise<boolean> {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') return false;
  if (Notification.permission !== 'granted') return false;

  const shop = params.boutiqueName?.trim() || 'Ma boutique';
  const title = params.pdfFailed
    ? `BOUTIKA-GESTION — Échec PDF (${shop})`
    : `BOUTIKA-GESTION — Bilan quotidien (${params.time})`;
  const body = params.pdfFailed
    ? params.errorReason ||
      'La génération du bilan PDF a échoué. Ouvrez BOUTIKA pour vérifier vos données.'
    : params.pdfReady
      ? `${shop} : Votre bilan quotidien est prêt. Touchez pour le partager.`
      : `${shop} : Rappel de ${params.time}. Touchez pour préparer et partager le bilan sur WhatsApp.`;

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.ready;
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(title, {
          body,
          icon: '/pwa-192x192.png',
          badge: '/pwa-192x192.png',
          tag: 'boutika-daily-digest',
          data: {
            whatsappUrl: params.whatsappUrl,
            url: '/?section=reports',
          },
        });
        return true;
      }
    }
    new Notification(title, {
      body,
      icon: '/pwa-192x192.png',
      tag: 'boutika-daily-digest',
    });
    return true;
  } catch {
    return false;
  }
}
