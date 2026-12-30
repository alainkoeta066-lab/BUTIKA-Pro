import { subscriptionDaysRemaining } from '../../utils/ownerSecurity';
import {
  limitLines,
  normalizeText,
  readBoutiqueRows,
} from './extractors';
import type { ShopTool } from './types';

function makeSessionsTool(): ShopTool<Record<string, never>> {
  return {
    name: 'security.sessions',
    entities: ['session'],
    description: 'Liste les appareils et sessions actives connectées au compte commerçant.',
    samples: [
      'Quels appareils sont connectés à mon compte ?',
      'Liste les sessions actives',
      'Vérifie les connexions actives sur ma boutique',
    ],
    score(text) {
      const q = normalizeText(text);
      if (/\b(appareils?|sessions? actives?|connexions? actives?)\b/.test(q)) {
        return 0.95;
      }
      if (q.includes('session')) return 0.85;
      return 0;
    },
    parse(text) {
      const q = normalizeText(text);
      if (/\b(appareil|appareils|session|sessions|connexions actives)\b/.test(q)) {
        return {};
      }
      return null;
    },
    run(snap) {
      if (snap.sessions.length === 0) {
        return { ok: false, reason: 'no_data', text: 'Aucune session enregistrée.' };
      }

      const lines = snap.sessions.map(
        (s) =>
          `• ${s.device} — ${s.location} (IP ${s.ipMasked}) · ${s.lastActive}${s.current ? ' [ACTUELLE]' : ''}`,
      );
      const limited = limitLines(lines, 10, `Sessions connectées (${snap.sessions.length}) :`);

      return {
        ok: true,
        text: limited.displayText,
        data: { count: snap.sessions.length, lines: limited.lines },
        sources: [`Sessions sécurité (${snap.sessions.length})`],
        rowsUsed: snap.sessions.length,
      };
    },
  };
}

function makeAccountOwnerTool(): ShopTool<Record<string, never>> {
  return {
    name: 'security.account_owner',
    entities: ['boutiqueProfile', 'session', 'subscription'],
    description: 'Consulte les coordonnées du propriétaire, le numéro WhatsApp de fin de journée et l’état de sécurité/abonnement.',
    samples: [
      'Quelles sont les infos du propriétaire et son numéro WhatsApp ?',
      'Quel numéro WhatsApp reçoit les bilans de fin de journée ?',
      'Affiche les coordonnées du propriétaire',
    ],
    score(text) {
      const q = normalizeText(text);
      if (/\b(proprietaire|numero whatsapp|mon whatsapp|recoit.*bilans|coordonnees.*proprietaire)\b/.test(q)) {
        return 0.95;
      }
      return 0;
    },
    parse(text) {
      const q = normalizeText(text);
      if (/\b(proprietaire|numero whatsapp|mon whatsapp|recoit.*bilans)\b/.test(q)) {
        return {};
      }
      return null;
    },
    run(snap) {
      const ownerName = snap.ownerProfile?.fullName.trim() || snap.boutique.ownerName;
      const waPhone = snap.ownerProfile?.whatsappPhone.trim() || snap.boutique.phone;
      const hasPwd = Boolean(snap.ownerProfile?.passwordHash);
      const daysLeft = subscriptionDaysRemaining(snap.subscription.expirationDate, snap.today);
      const curSession = snap.sessions.find((s) => s.current);

      const lines = [
        `• Propriétaire : ${ownerName}`,
        `• Numéro WhatsApp (bilans fin de journée) : ${waPhone}`,
        ...(snap.ownerProfile?.secondaryPhone ? [`• Téléphone secondaire : ${snap.ownerProfile.secondaryPhone}`] : []),
        ...(snap.ownerProfile?.email ? [`• Email : ${snap.ownerProfile.email}`] : []),
        `• Protection mot de passe propriétaire : ${hasPwd ? 'Activée' : 'Non configurée (Paramètres > Espace Propriétaire)'}`,
        `• Abonnement : ${(snap.plan || { name: 'Essai / À vie' }).name} (${snap.subscription.status}, exp. ${snap.subscription.expirationDate}${daysLeft !== null ? `, ${daysLeft} j` : ''})`,
        ...(curSession ? [`• Appareil principal : ${curSession.device}`] : []),
      ];

      return {
        ok: true,
        text: `Espace Propriétaire (${snap.boutique.name}) :\n${lines.join('\n')}`,
        data: { ownerName, waPhone, hasPassword: hasPwd },
        sources: ['Profil boutique', 'Abonnement', `Sessions (${snap.sessions.length})`],
        rowsUsed: 2 + snap.sessions.length,
      };
    },
  };
}

function makeAiQuotaStatusTool(): ShopTool<Record<string, never>> {
  return {
    name: 'aiUsage.quota_status',
    entities: ['aiUsage', 'subscription'],
    description: 'Indique la consommation de crédits IA du mois, le quota restant et les appels gratuits.',
    samples: [
      'Combien de crédits IA il me reste ce mois-ci ?',
      'Quel est mon quota IA utilisé ?',
      'Suivi de ma consommation IA',
    ],
    score(text) {
      const q = normalizeText(text);
      if (/\b(credits? ia|quota ia|consommation ia|combien de credits)\b/.test(q)) {
        return 0.95;
      }
      return 0;
    },
    parse(text) {
      const q = normalizeText(text);
      if (/\b(credits? ia|quota ia|consommation ia|combien de credits)\b/.test(q)) {
        return {};
      }
      return null;
    },
    run(snap) {
      const logs = readBoutiqueRows(snap.boutique.id, snap.aiUsage, 'aiUsage');
      const used = logs.reduce((sum, u) => sum + u.creditsUsed, 0);
      const planName = snap.plan?.name ?? 'BOUTIKA-Pro';
      const quota = Math.max(0, snap.plan?.aiMonthlyQuota ?? 0);
      const remaining = Math.max(0, quota - used);
      const freeCalls = logs.filter((u) => u.creditsUsed === 0).length;

      return {
        ok: true,
        text: `Quota IA (${planName}) :\n• Crédits utilisés : ${used} / ${quota}\n• Crédits restants : ${remaining}\n• Appels métier sans crédit (0 crédit) : ${freeCalls} sur ${logs.length} requête(s)`,
        data: { used, quota, remaining, freeCalls },
        sources: [`Journal IA (${logs.length})`, `Formule ${planName}`],
        rowsUsed: logs.length,
      };
    },
  };
}

function makeAiHistoryTool(): ShopTool<Record<string, never>> {
  return {
    name: 'aiUsage.history',
    entities: ['aiUsage'],
    description: 'Liste l’historique récent des requêtes exécutées par l’assistant et leur coût en crédits.',
    samples: [
      'Historique des requêtes de l’assistant IA',
      'Quelles sont mes dernières utilisations de l’IA ?',
      'Affiche le journal des requêtes IA',
    ],
    score(text) {
      const q = normalizeText(text);
      if (/\b(historique.*requetes.*ia|journal.*requetes ia|utilisations de l ia|historique.*assistant)\b/.test(q)) {
        return 0.95;
      }
      return 0;
    },
    parse(text) {
      const q = normalizeText(text);
      if (/\b(historique|journal|utilisations)\b/.test(q) && /\b(ia|assistant|requetes)\b/.test(q)) {
        return {};
      }
      return null;
    },
    run(snap) {
      const logs = readBoutiqueRows(snap.boutique.id, snap.aiUsage, 'aiUsage');
      if (logs.length === 0) {
        return {
          ok: false,
          reason: 'no_data',
          text: `Aucune requête IA enregistrée pour ${snap.boutique.name}.`,
        };
      }
      const lines = logs.map(
        (l) => `• ${l.date} — ${l.queryLabel} · ${l.mode} (${l.creditsUsed} crédit)`,
      );
      const limited = limitLines(lines, 10, `Historique des requêtes IA (${logs.length}) :`);

      return {
        ok: true,
        text: limited.displayText,
        data: { count: logs.length, lines: limited.lines },
        sources: [`Journal IA (${logs.length})`],
        rowsUsed: logs.length,
      };
    },
  };
}

export const SECURITY_AND_AI_TOOLS: readonly ShopTool<unknown>[] = [
  makeSessionsTool() as ShopTool<unknown>,
  makeAccountOwnerTool() as ShopTool<unknown>,
  makeAiQuotaStatusTool() as ShopTool<unknown>,
  makeAiHistoryTool() as ShopTool<unknown>,
];
