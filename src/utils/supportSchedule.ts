import type { SupportMessageTopic } from '../types/boutika';

export const SUPPORT_OPEN_HOUR_UTC = 8;
export const SUPPORT_CLOSE_HOUR_UTC = 18;
export const SUPPORT_MESSAGE_MAX_LENGTH = 1500;

export const SUPPORT_HOURS_HINT =
  'Assistance Admin : Lundi – Samedi de 08h00 à 18h00 (repos hebdomadaire le dimanche)';
export const SUPPORT_HOURS_SHORT_HINT = 'Lun–Sam · 08h–18h (repos dominical)';

export type SupportAvailabilityStatus = 'open' | 'closed_sunday' | 'closed_hours';

export interface SupportScheduleEvaluation {
  status: SupportAvailabilityStatus;
  isOpen: boolean;
  isSunday: boolean;
  burkinaTimeLabel: string;
  badgeLabel: string;
  headline: string;
  detail: string;
  hoursHint: string;
}

export function evaluateSupportSchedule(
  nowInput: Date | number = new Date(),
): SupportScheduleEvaluation {
  const dt = nowInput instanceof Date ? nowInput : new Date(nowInput);
  const safeDt = Number.isNaN(dt.getTime()) ? new Date() : dt;

  // Le Burkina Faso (Africa/Ouagadougou) est strictement sur UTC+0 toute l'année (sans heure d'été).
  const day = safeDt.getUTCDay(); // 0 = Dimanche, 1 = Lundi ... 6 = Samedi
  const hour = safeDt.getUTCHours();
  const minute = safeDt.getUTCMinutes();
  const totalMinutes = hour * 60 + minute;

  const hh = String(hour).padStart(2, '0');
  const mm = String(minute).padStart(2, '0');
  const burkinaTimeLabel = `${hh}h${mm} (heure Burkina)`;

  const isSunday = day === 0;
  const openMinutes = SUPPORT_OPEN_HOUR_UTC * 60;
  const closeMinutes = SUPPORT_CLOSE_HOUR_UTC * 60;
  const isOpen = !isSunday && totalMinutes >= openMinutes && totalMinutes < closeMinutes;

  if (isOpen) {
    return {
      status: 'open',
      isOpen: true,
      isSunday: false,
      burkinaTimeLabel,
      badgeLabel: 'Support ouvert',
      headline: 'Assistance Admin disponible maintenant (08h00 – 18h00)',
      detail:
        'L’administrateur est joignable du lundi au samedi de 08h00 à 18h00. Envoyez votre message ci-dessous pour recevoir une réponse directe dans votre boutique.',
      hoursHint: SUPPORT_HOURS_HINT,
    };
  }

  if (isSunday) {
    return {
      status: 'closed_sunday',
      isOpen: false,
      isSunday: true,
      burkinaTimeLabel,
      badgeLabel: 'Repos dominical',
      headline: 'Service en repos dominical · Réouverture lundi à 08h00',
      detail:
        'Afin de respecter le repos hebdomadaire du dimanche, l’envoi de messages à l’administrateur est temporairement suspendu jusqu’à lundi à 08h00.',
      hoursHint: SUPPORT_HOURS_HINT,
    };
  }

  const nextReopen =
    hour < SUPPORT_OPEN_HOUR_UTC
      ? 'aujourd’hui à 08h00'
      : day === 6
        ? 'lundi à 08h00'
        : 'demain à 08h00';

  return {
    status: 'closed_hours',
    isOpen: false,
    isSunday: false,
    burkinaTimeLabel,
    badgeLabel: 'Hors heures ouvrables',
    headline: `Hors heures ouvrables (08h00 – 18h00) · Réouverture ${nextReopen}`,
    detail: `L’envoi de messages à l’administrateur est bloqué en dehors des heures ouvrables (lundi au samedi, de 08h00 à 18h00). Merci de revenir ${nextReopen}.`,
    hoursHint: SUPPORT_HOURS_HINT,
  };
}

export function assertMerchantSupportWindowOpen(
  nowInput: Date | number = new Date(),
): SupportScheduleEvaluation {
  const schedule = evaluateSupportSchedule(nowInput);
  if (!schedule.isOpen) {
    throw new Error(`${schedule.headline}. ${schedule.detail}`);
  }
  return schedule;
}

export function sanitizeSupportMessageBody(raw: string): string {
  return raw.trim().slice(0, SUPPORT_MESSAGE_MAX_LENGTH);
}

export const SUPPORT_TOPIC_LABELS: Record<SupportMessageTopic, string> = {
  general: 'Question générale',
  trial_limit: 'Essai gratuit / Limites',
  payment: 'Abonnement / Mobile Money',
  bug: 'Problème technique',
  subscription: 'Renouvellement / Tarif',
};

export interface AdminMessageTemplate {
  id: string;
  label: string;
  topic: SupportMessageTopic;
  body: string;
}

export const ADMIN_SUPPORT_TEMPLATES: AdminMessageTemplate[] = [
  {
    id: 'trial_reuse_warning',
    label: 'Avertissement essai 2 jours (limites)',
    topic: 'trial_limit',
    body: 'Bonjour, nous avons constaté une nouvelle tentative d’activation de l’essai gratuit de 2 jours. Pour rappel, la formule Découverte gratuite est strictement limitée à 2 jours (48h) et 100 ventes par jour afin de tester BOUTIKA-GESTION. Pour continuer à vendre sans interruption, activez la formule Standard ou Premium dans « Mon abonnement ».',
  },
  {
    id: 'payment_check',
    label: 'Vérification paiement Mobile Money',
    topic: 'payment',
    body: 'Bonjour, votre demande de paiement Mobile Money est en cours de vérification. Si vous avez déjà envoyé le transfert Orange Money ou Moov Money, merci de nous confirmer ici la référence exacte de la transaction.',
  },
  {
    id: 'subscription_notice',
    label: 'Rappel renouvellement / tarif',
    topic: 'subscription',
    body: 'Bonjour, votre période d’abonnement arrive à échéance ou est bloquée. Vous pouvez renouveler directement depuis « Mon abonnement » tout en gardant 100 % de vos produits, clients et ventes.',
  },
  {
    id: 'tech_help',
    label: 'Réponse assistance technique',
    topic: 'bug',
    body: 'Bonjour, nous avons bien reçu votre signalement. Pouvez-vous nous préciser sur quel écran le souci apparaît et si vous utilisez la version Android (APK) ou le navigateur ?',
  },
];
