import { subscriptionDaysRemaining } from '../../utils/ownerSecurity';
import {
  formatFCFA,
  limitLines,
  normalizeText,
  safeNonNegInt,
} from './extractors';
import type { ShopTool } from './types';

function makeSubscriptionStatusTool(): ShopTool<Record<string, never>> {
  return {
    name: 'subscription.status',
    entities: ['subscription', 'subscriptionPayment'],
    description: 'Indique la formule d’abonnement active, la date d’expiration, les jours restants et le dernier règlement.',
    samples: [
      'Quel est l’état de mon abonnement ?',
      'Quand expire mon abonnement Boutika ?',
      'Quelle formule d’abonnement j’utilise actuellement ?',
    ],
    score(text) {
      const q = normalizeText(text);
      if (/\b(historique.*paiement|mes paiements d abonnement|combien.*paye.*abonnement|recus?.*forfait)\b/.test(q)) {
        return 0.1;
      }
      if (/\b(etat.*abonnement|quand expire.*abonnement|quelle formule|statut.*abonnement|mon abonnement)\b/.test(q)) {
        return 0.94;
      }
      if (/\b(abonnement|formule|expiration|expire|forfait)\b/.test(q) && !/\b(credit|quota)\b/.test(q)) {
        return 0.85;
      }
      return 0;
    },
    parse(text) {
      const q = normalizeText(text);
      if (/\b(paiements?|recus?|paye pour|historique|credit|quota|proprietaire|whatsapp)\b/.test(q)) {
        return null;
      }
      if (/\b(abonnement|formule|expire|expiration|forfait)\b/.test(q)) {
        return {};
      }
      return null;
    },
    run(snap) {
      const sub = snap.subscription;
      const plan = snap.plan || {
        name: 'Essai / À vie',
        priceFCFA: 3000,
        durationDays: 3650,
        maxBoutiques: 1,
        maxProducts: 9999,
        aiMonthlyQuota: 500,
        id: 'lifetime',
      };
      const daysLeft = subscriptionDaysRemaining(sub.expirationDate, snap.today);
      const lastPay = snap.payments[0];

      const daysLine =
        daysLeft === null
          ? ''
          : daysLeft >= 0
            ? ` (${daysLeft} jour(s) restant(s) au ${snap.today})`
            : ` (expiré depuis ${Math.abs(daysLeft)} jour(s))`;

      const lines = [
        `• Formule : ${plan.name} (${formatFCFA(plan.priceFCFA)} / ${plan.durationDays} jours)`,
        `• Statut : ${sub.status}`,
        `• Période : du ${sub.startDate} au ${sub.expirationDate}${daysLine}`,
        `• Capacités : max ${plan.maxBoutiques} boutique(s), ${plan.maxProducts} produits, ${plan.aiMonthlyQuota} crédits IA/mois`,
        ...(lastPay
          ? [`• Dernier paiement : ${lastPay.date} · ${formatFCFA(lastPay.amountFCFA)} (${lastPay.provider}, réf. ${lastPay.reference})`]
          : []),
      ];

      return {
        ok: true,
        text: `Suivi d'abonnement (${snap.boutique.name}) :\n${lines.join('\n')}`,
        data: { planId: plan.id, status: sub.status, expirationDate: sub.expirationDate, daysLeft },
        sources: [`Abonnement (${plan.name})`, `Paiements (${snap.payments.length})`],
        rowsUsed: 1 + (lastPay ? 1 : 0),
      };
    },
  };
}

function makeSubscriptionPaymentsTool(): ShopTool<Record<string, never>> {
  return {
    name: 'subscription.payments',
    entities: ['subscriptionPayment', 'subscription'],
    description: 'Affiche l’historique des paiements d’abonnement (dates, opérateurs, références et montants).',
    samples: [
      'Historique de mes paiements d’abonnement',
      'Combien j’ai payé pour mes abonnements ?',
      'Montre mes reçus de paiement de forfait',
    ],
    score(text) {
      const q = normalizeText(text);
      if (/\b(paiements?.*abonnement|paye.*abonnement|recus?.*forfait|factures?.*abonnement)\b/.test(q)) {
        return 0.95;
      }
      if ((q.includes('abonnement') || q.includes('forfait')) && /\b(paiements?|paye|recus?|historique)\b/.test(q)) {
        return 0.92;
      }
      return 0;
    },
    parse(text) {
      const q = normalizeText(text);
      if ((q.includes('abonnement') || q.includes('abonnements') || q.includes('forfait')) && /\b(paiement|paiements|paye|recu|recus|historique)\b/.test(q)) {
        return {};
      }
      return null;
    },
    run(snap) {
      if (snap.payments.length === 0) {
        return {
          ok: false,
          reason: 'no_data',
          text: `Aucun paiement d'abonnement enregistré pour ${snap.boutique.name}.`,
        };
      }

      const totalPaid = snap.payments.reduce((sum, p) => sum + safeNonNegInt(p.amountFCFA), 0);
      const lines = snap.payments.map(
        (p) =>
          `• ${p.date} — ${p.planName} : ${formatFCFA(p.amountFCFA)} via ${p.provider} (réf. ${p.reference} · ${p.status})`,
      );
      const limited = limitLines(
        lines,
        10,
        `Paiements d'abonnement (${snap.payments.length} · Total ${formatFCFA(totalPaid)}) :`,
      );

      return {
        ok: true,
        text: limited.displayText,
        data: { totalPaid, count: snap.payments.length, lines: limited.lines },
        sources: [`Paiements abonnement (${snap.payments.length})`, `Abonnement (${snap.subscription.planId})`],
        rowsUsed: snap.payments.length,
      };
    },
  };
}

export const SUBSCRIPTION_TOOLS: readonly ShopTool<unknown>[] = [
  makeSubscriptionStatusTool() as ShopTool<unknown>,
  makeSubscriptionPaymentsTool() as ShopTool<unknown>,
];
