import type {
  AdminMerchantRecord,
  BillingSubscriptionRecord,
  MerchantAccessStatus,
  MerchantBillingProfile,
  MerchantTrialRecord,
  PaymentRequestRecord,
} from '../types/boutika.ts';
import { normalizePhoneWithCountry } from './phoneCountry.ts';

export type MerchantRecognitionCode =
  | 'NOUVEAU_COMMERCANT'
  | 'COMMERCANT_DEJA_CONNU'
  | 'ANCIEN_CLIENT_EXPIRÉ'
  | 'ESSAI_DEJA_UTILISE'
  | 'DOSSIER_A_VERIFIER';

export type MerchantRecognitionLabel =
  | 'NOUVEAU COMMERÇANT'
  | 'COMMERÇANT DÉJÀ CONNU'
  | 'ANCIEN CLIENT AVEC ABONNEMENT EXPIRÉ'
  | 'CLIENT AVEC ESSAI DÉJÀ UTILISÉ'
  | 'DOSSIER À VÉRIFIER';

export interface MerchantRecognitionResult {
  code: MerchantRecognitionCode;
  label: MerchantRecognitionLabel;
  matchedBy: Array<'merchant_id' | 'phone' | 'boutique_history' | 'trial_history' | 'payment_history' | 'similar_name'>;
  shouldAutoBlock: false;
  matchedMerchantIds: string[];
  relatedBoutiqueNames: string[];
  hasPreviousTrial: boolean;
  hasExpiredPaidSubscription: boolean;
  totalPaymentRequests: number;
  confirmedPaymentsCount: number;
  summary: string;
}

export function normalizeComparablePhone(raw?: string | null): string {
  const input = (raw ?? '').trim();
  if (!input) return '';
  const bf = normalizePhoneWithCountry(input, '+226');
  if (bf.ok) return bf.e164;
  const digits = input.replace(/\D/g, '');
  return digits.length >= 8 ? `+${digits}` : '';
}

function normalizeComparableName(raw?: string | null): string {
  return (raw ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function formatTrialRemainingFr(
  trialExpiresAtIso: string | null | undefined,
  serverNowMs: number,
): { expired: boolean; label: string; remainingMs: number } {
  if (!trialExpiresAtIso || !Number.isFinite(serverNowMs)) {
    return { expired: true, label: 'Essai expiré', remainingMs: 0 };
  }
  const expMs = Date.parse(trialExpiresAtIso);
  if (!Number.isFinite(expMs)) {
    return { expired: true, label: 'Essai expiré', remainingMs: 0 };
  }
  const diff = expMs - serverNowMs;
  if (diff <= 0) {
    return { expired: true, label: 'Essai expiré', remainingMs: 0 };
  }
  const totalMinutes = Math.ceil(diff / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0) {
    return {
      expired: false,
      label: `${hours} h ${String(minutes).padStart(2, '0')} min restante(s)`,
      remainingMs: diff,
    };
  }
  return {
    expired: false,
    label: `${minutes} min restante(s)`,
    remainingMs: diff,
  };
}

export function recognizeMerchantDossier(params: {
  candidate: {
    merchantId?: string;
    boutiqueId?: string;
    boutiqueName?: string;
    ownerName?: string;
    phone?: string;
  };
  allMerchants: MerchantBillingProfile[];
  allBoutiques: AdminMerchantRecord[];
  allTrials: MerchantTrialRecord[];
  allSubscriptions: BillingSubscriptionRecord[];
  allPaymentRequests: PaymentRequestRecord[];
}): MerchantRecognitionResult {
  const { candidate, allMerchants, allBoutiques, allTrials, allSubscriptions, allPaymentRequests } =
    params;

  const candidatePhone = normalizeComparablePhone(candidate.phone);
  const candidateMerchantId = (candidate.merchantId ?? '').trim();
  const candidateBoutiqueId = (candidate.boutiqueId ?? '').trim();
  const candidateName = normalizeComparableName(candidate.boutiqueName);

  const matchedMerchantSet = new Set<string>();
  const matchedBySet = new Set<MerchantRecognitionResult['matchedBy'][number]>();
  const relatedBoutiqueNames = new Set<string>();

  for (const m of allMerchants) {
    const isSelf = Boolean(candidateMerchantId && m.merchantId === candidateMerchantId);
    const samePhone =
      Boolean(candidatePhone) && normalizeComparablePhone(m.phoneE164 || m.phoneDisplay) === candidatePhone;

    if (isSelf) {
      matchedBySet.add('merchant_id');
      continue;
    }
    if (samePhone) {
      matchedMerchantSet.add(m.merchantId);
      matchedBySet.add('phone');
      if (m.primaryBoutiqueName) relatedBoutiqueNames.add(m.primaryBoutiqueName);
    }
  }

  for (const b of allBoutiques) {
    const isSelfBoutique = Boolean(candidateBoutiqueId && b.boutiqueId === candidateBoutiqueId);
    if (isSelfBoutique) continue;
    const bPhone = normalizeComparablePhone(b.phone);
    if (candidatePhone && bPhone === candidatePhone) {
      matchedBySet.add('phone');
      matchedBySet.add('boutique_history');
      if (b.merchantId) matchedMerchantSet.add(b.merchantId);
      if (b.boutiqueName) relatedBoutiqueNames.add(b.boutiqueName);
    } else if (
      candidateName.length >= 5 &&
      normalizeComparableName(b.boutiqueName) === candidateName
    ) {
      // Le nom similaire ne bloque jamais : simple indicateur d'attention
      matchedBySet.add('similar_name');
    }
  }

  const matchedIds = Array.from(matchedMerchantSet);
  const selfOrMatchedIds = new Set<string>(matchedIds);
  if (candidateMerchantId) selfOrMatchedIds.add(candidateMerchantId);

  const relevantTrials = allTrials.filter((t) => selfOrMatchedIds.has(t.merchantId));
  const hasPreviousTrial = relevantTrials.some(
    (t) =>
      t.status === 'ACTIF' ||
      t.status === 'EXPIRE' ||
      Boolean(t.trialStartedAt) ||
      (matchedMerchantSet.has(t.merchantId) && t.status !== 'EN_ATTENTE'),
  );
  const matchedProfileUsedTrial = allMerchants.some(
    (m) => selfOrMatchedIds.has(m.merchantId) && m.hasUsedFreeTrial,
  );
  const trialAlreadyUsed = hasPreviousTrial || matchedProfileUsedTrial;
  if (trialAlreadyUsed) {
    matchedBySet.add('trial_history');
  }

  const relevantSubs = allSubscriptions.filter((s) => selfOrMatchedIds.has(s.merchantId));
  const hasExpiredPaidSubFromHistory = relevantSubs.some(
    (s) => s.planId !== 'decouverte' && (s.status === 'EXPIRE' || s.status === 'SUSPENDU'),
  );
  const hasExpiredPaidBoutique = allBoutiques.some((b) => {
    const isSameOwner =
      (b.merchantId && matchedMerchantSet.has(b.merchantId)) ||
      (candidatePhone && normalizeComparablePhone(b.phone) === candidatePhone);
    if (!isSameOwner || b.boutiqueId === candidateBoutiqueId) return false;
    return (
      b.planId !== 'decouverte' &&
      (b.status === 'Expiré' ||
        b.accessStatus === 'ABONNEMENT_EXPIRE' ||
        b.accessStatus === 'COMPTE_SUSPENDU')
    );
  });
  const hasExpiredPaidSubscription = hasExpiredPaidSubFromHistory || hasExpiredPaidBoutique;

  const relevantRequests = allPaymentRequests.filter(
    (r) =>
      selfOrMatchedIds.has(r.merchantId) ||
      (candidatePhone && normalizeComparablePhone(r.merchantPhoneE164) === candidatePhone),
  );
  if (relevantRequests.length > 0) {
    matchedBySet.add('payment_history');
  }
  const confirmedPaymentsCount = relevantRequests.filter((r) => r.status === 'CONFIRME').length;

  const selfMerchant = allMerchants.find((m) => m.merchantId === candidateMerchantId);
  const flaggedForReview =
    Boolean(selfMerchant?.duplicateFlagged) ||
    (matchedMerchantSet.size > 0 && candidateBoutiqueId.length > 0) ||
    allMerchants.some((m) => matchedMerchantSet.has(m.merchantId) && m.duplicateFlagged);

  // Priorité de classification claire pour l'administrateur
  let code: MerchantRecognitionCode = 'NOUVEAU_COMMERCANT';
  let label: MerchantRecognitionLabel = 'NOUVEAU COMMERÇANT';
  let summary = 'Aucun historique antérieur détecté sur cet identifiant ou ce numéro de téléphone.';

  if (trialAlreadyUsed && matchedMerchantSet.size > 0) {
    code = 'ESSAI_DEJA_UTILISE';
    label = 'CLIENT AVEC ESSAI DÉJÀ UTILISÉ';
    summary =
      'Un essai gratuit a déjà été consommé sur ce numéro ou cet identifiant permanent. Vérification admin requise avant toute décision (aucun blocage automatique).';
  } else if (hasExpiredPaidSubscription) {
    code = 'ANCIEN_CLIENT_EXPIRÉ';
    label = 'ANCIEN CLIENT AVEC ABONNEMENT EXPIRÉ';
    summary =
      'Ancien compte payant expiré ou suspendu retrouvé sur ce numéro. Proposez une formule payante ou vérifiez le changement de propriétaire.';
  } else if (flaggedForReview) {
    code = 'DOSSIER_A_VERIFIER';
    label = 'DOSSIER À VÉRIFIER';
    summary =
      'Plusieurs dossiers partagent ce numéro ou un signalement manuel existe. Aucun blocage automatique : vérifiez l’identité avant validation.';
  } else if (trialAlreadyUsed) {
    code = 'ESSAI_DEJA_UTILISE';
    label = 'CLIENT AVEC ESSAI DÉJÀ UTILISÉ';
    summary = 'Ce commerçant a déjà consommé son unique essai gratuit de 48 heures.';
  } else if (matchedMerchantSet.size > 0 || relevantRequests.length > 0 || relevantSubs.length > 0) {
    code = 'COMMERCANT_DEJA_CONNU';
    label = 'COMMERÇANT DÉJÀ CONNU';
    summary = `Historique existant détecté (${matchedIds.length || 1} dossier(s), ${relevantRequests.length} demande(s) de paiement).`;
  } else if (matchedBySet.has('similar_name')) {
    code = 'DOSSIER_A_VERIFIER';
    label = 'DOSSIER À VÉRIFIER';
    summary =
      'Nom commercial proche d’une boutique existante (simple indication : plusieurs commerces peuvent porter un nom similaire).';
  }

  return {
    code,
    label,
    matchedBy: Array.from(matchedBySet),
    shouldAutoBlock: false,
    matchedMerchantIds: matchedIds,
    relatedBoutiqueNames: Array.from(relatedBoutiqueNames).slice(0, 6),
    hasPreviousTrial: trialAlreadyUsed,
    hasExpiredPaidSubscription,
    totalPaymentRequests: relevantRequests.length,
    confirmedPaymentsCount,
    summary,
  };
}

export function deriveEffectiveAccessStatus(params: {
  storedStatus: MerchantAccessStatus;
  trialExpiresAt?: string | null;
  subscriptionExpirationDate?: string | null;
  serverNowMs: number;
}): {
  effectiveStatus: MerchantAccessStatus;
  isExpiredByServerClock: boolean;
} {
  const { storedStatus, trialExpiresAt, subscriptionExpirationDate, serverNowMs } = params;
  if (!Number.isFinite(serverNowMs) || serverNowMs <= 0) {
    return { effectiveStatus: storedStatus, isExpiredByServerClock: false };
  }
  if (storedStatus === 'ESSAI_ACTIF') {
    const expIso = trialExpiresAt || subscriptionExpirationDate;
    if (expIso && Date.parse(expIso) <= serverNowMs) {
      return { effectiveStatus: 'ESSAI_EXPIRE', isExpiredByServerClock: true };
    }
  }
  if (storedStatus === 'ABONNEMENT_ACTIF' && subscriptionExpirationDate) {
    const expMs = Date.parse(subscriptionExpirationDate);
    if (Number.isFinite(expMs) && expMs <= serverNowMs) {
      return { effectiveStatus: 'ABONNEMENT_EXPIRE', isExpiredByServerClock: true };
    }
  }
  return { effectiveStatus: storedStatus, isExpiredByServerClock: false };
}
