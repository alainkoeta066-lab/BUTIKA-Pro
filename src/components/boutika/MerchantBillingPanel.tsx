import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  ShieldCheck,
  Smartphone,
  WifiOff,
} from 'lucide-react';
import type {
  BoutiqueProfile,
  MerchantAccessStatus,
  MerchantBillingProfile,
  MerchantTrialRecord,
  MobileMoneyOperatorLabel,
  PaymentRequestRecord,
  PlanId,
  PublicPaymentConfig,
  SubscriptionPlan,
  SubscriptionRecord,
} from '../../types/boutika';
import {
  canMerchantSubmitPaymentRequest,
  formatAccessStatusLabel,
  isValidTransactionReference,
  normalizeTransactionReference,
} from '../../utils/billingStateMachine';
import { deriveEffectiveAccessStatus, formatTrialRemainingFr } from '../../utils/merchantRecognition';
import { formatFCFA } from '../../data/boutikaSeed';
import { formatPlanDurationLabel } from '../../utils/publicTariffs';
import { ValidationSpinner } from './ValidationSpinner';

interface MerchantBillingPanelProps {
  isCloudMode: boolean;
  boutique: BoutiqueProfile;
  subscription: SubscriptionRecord;
  plans: SubscriptionPlan[];
  publicPaymentConfig: PublicPaymentConfig | null;
  merchantProfile: MerchantBillingProfile | null;
  merchantTrial: MerchantTrialRecord | null;
  paymentRequests: PaymentRequestRecord[];
  serverNowMs: number;
  serverClockSynced: boolean;
  onSubmitPaymentRequest?: (input: {
    plan: SubscriptionPlan;
    provider: MobileMoneyOperatorLabel;
    declaredAmountFCFA: number;
    transactionReference: string;
    declaredPaymentDate: string;
  }) => Promise<PaymentRequestRecord>;
  onInitializeMerchantProfile?: () => Promise<void>;
}

function statusToneClasses(status: MerchantAccessStatus): string {
  if (status === 'ABONNEMENT_ACTIF' || status === 'ESSAI_ACTIF') {
    return 'border-[#218653] bg-[#ECFDF5] text-[#065F46]';
  }
  if (
    status === 'ESSAI_EXPIRE' ||
    status === 'ABONNEMENT_EXPIRE' ||
    status === 'COMPTE_SUSPENDU' ||
    status === 'COMPTE_REFUSE'
  ) {
    return 'border-[#DC2626] bg-[#FEF2F2] text-[#991B1B]';
  }
  return 'border-[#D97706] bg-[#FFFBEB] text-[#92400E]';
}

function paymentStatusBadge(status: PaymentRequestRecord['status']): {
  label: string;
  className: string;
} {
  switch (status) {
    case 'CONFIRME':
      return { label: 'Confirmé', className: 'bg-[#DCFCE7] text-[#166534] border-[#86EFAC]' };
    case 'EN_VERIFICATION':
      return { label: 'En vérification', className: 'bg-[#DBEAFE] text-[#1E40AF] border-[#93C5FD]' };
    case 'REFUSE':
      return { label: 'Refusé', className: 'bg-[#FEE2E2] text-[#991B1B] border-[#FCA5A5]' };
    default:
      return { label: 'En attente', className: 'bg-[#FEF3C7] text-[#92400E] border-[#FCD34D]' };
  }
}

function todayDateInput(): string {
  return new Date().toISOString().slice(0, 10);
}

export const MerchantBillingPanel: React.FC<MerchantBillingPanelProps> = ({
  isCloudMode,
  boutique,
  subscription,
  plans,
  publicPaymentConfig,
  merchantProfile,
  merchantTrial,
  paymentRequests,
  serverNowMs,
  serverClockSynced,
  onSubmitPaymentRequest,
  onInitializeMerchantProfile,
}) => {
  const paidPlans = useMemo(
    () => plans.filter((p) => p.dashboardAccess && p.id !== 'decouverte' && p.priceFCFA > 0),
    [plans],
  );

  const [selectedPlanId, setSelectedPlanId] = useState<PlanId>(
    () => paidPlans.find((p) => p.id === subscription.planId)?.id || paidPlans[0]?.id || 'standard',
  );
  const selectedPlan = paidPlans.find((p) => p.id === selectedPlanId) ?? paidPlans[0];

  const [provider, setProvider] = useState<MobileMoneyOperatorLabel>(() =>
    publicPaymentConfig?.orangeMoney.active
      ? 'Orange Money'
      : publicPaymentConfig?.moovMoney.active
        ? 'Moov Money'
        : 'Orange Money',
  );
  const [declaredAmount, setDeclaredAmount] = useState<string>(() =>
    String(selectedPlan?.priceFCFA || 2500),
  );
  const [referenceInput, setReferenceInput] = useState('');
  const [paymentDate, setPaymentDate] = useState(todayDateInput);
  const [copiedOp, setCopiedOp] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [initializing, setInitializing] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const rawAccessStatus: MerchantAccessStatus =
    merchantProfile?.accessStatus ??
    (subscription.status === 'Actif'
      ? subscription.planId === 'decouverte'
        ? 'ESSAI_ACTIF'
        : 'ABONNEMENT_ACTIF'
      : subscription.status === 'Expiré'
        ? subscription.planId === 'decouverte'
          ? 'ESSAI_EXPIRE'
          : 'ABONNEMENT_EXPIRE'
        : subscription.status === 'Suspendu'
          ? 'COMPTE_SUSPENDU'
          : subscription.status === 'Annulé'
            ? 'COMPTE_REFUSE'
            : subscription.planId === 'decouverte'
              ? 'ESSAI_EN_ATTENTE'
              : 'ABONNEMENT_EN_ATTENTE');

  const { effectiveStatus } = deriveEffectiveAccessStatus({
    storedStatus: rawAccessStatus,
    trialExpiresAt: merchantTrial?.trialExpiresAt,
    subscriptionExpirationDate: subscription.expirationDate,
    serverNowMs,
  });

  const trialCountdown =
    effectiveStatus === 'ESSAI_ACTIF'
      ? formatTrialRemainingFr(
          merchantTrial?.trialExpiresAt || subscription.expirationDate,
          serverNowMs,
        )
      : null;

  const hasUsedTrial = Boolean(
    merchantProfile?.hasUsedFreeTrial ||
      effectiveStatus === 'ESSAI_EXPIRE' ||
      merchantTrial?.status === 'EXPIRE' ||
      merchantTrial?.status === 'ACTIF',
  );

  const paymentSystemActive = Boolean(publicPaymentConfig?.paymentSystemActive);
  const orangeOp = publicPaymentConfig?.orangeMoney;
  const moovOp = publicPaymentConfig?.moovMoney;
  const selectedOpActive =
    provider === 'Orange Money' ? Boolean(orangeOp?.active && orangeOp.number) : Boolean(moovOp?.active && moovOp.number);

  const canSubmit =
    isCloudMode &&
    Boolean(onSubmitPaymentRequest) &&
    Boolean(merchantProfile) &&
    paymentSystemActive &&
    selectedOpActive &&
    Boolean(selectedPlan) &&
    canMerchantSubmitPaymentRequest(effectiveStatus);

  const copyPhone = async (label: string, num: string) => {
    try {
      await navigator.clipboard.writeText(num);
      setCopiedOp(label);
      window.setTimeout(() => setCopiedOp(null), 2500);
    } catch {
      // Clipboard inaccessible dans certains WebViews
    }
  };

  const handlePlanChange = (nextId: PlanId) => {
    setSelectedPlanId(nextId);
    const nextPlan = paidPlans.find((p) => p.id === nextId);
    if (nextPlan) {
      setDeclaredAmount(String(nextPlan.priceFCFA));
    }
    setFeedback(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit || !selectedPlan || !onSubmitPaymentRequest || submitting) return;
    setFeedback(null);

    const parsedAmount = Math.round(Number(declaredAmount));
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setFeedback({ ok: false, text: 'Veuillez saisir un montant déclaré valide en F CFA.' });
      return;
    }
    const normRef = normalizeTransactionReference(referenceInput);
    if (!isValidTransactionReference(normRef)) {
      setFeedback({
        ok: false,
        text: 'Référence de transaction invalide (minimum 4 caractères, ex. MP260412.1422.A12345).',
      });
      return;
    }

    setSubmitting(true);
    try {
      const created = await onSubmitPaymentRequest({
        plan: selectedPlan,
        provider,
        declaredAmountFCFA: parsedAmount,
        transactionReference: referenceInput.trim(),
        declaredPaymentDate: paymentDate,
      });
      setReferenceInput('');
      setFeedback({
        ok: true,
        text: `Demande ${created.requestId} enregistrée. L’administrateur vérifiera réellement votre transfert ${provider} avant d’activer la formule.`,
      });
    } catch (err) {
      setFeedback({
        ok: false,
        text:
          err instanceof Error
            ? err.message
            : 'Impossible d’envoyer la demande de paiement pour le moment.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleInitProfile = async () => {
    if (!onInitializeMerchantProfile || initializing) return;
    setInitializing(true);
    setFeedback(null);
    try {
      await onInitializeMerchantProfile();
      setFeedback({
        ok: true,
        text: 'Votre dossier commerçant permanent a été créé. Vous pouvez maintenant suivre votre statut et soumettre une demande de paiement.',
      });
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Erreur lors de l’initialisation du dossier.',
      });
    } finally {
      setInitializing(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Statut actuel clair & compte à rebours serveur */}
      <div className={`rounded-xl border p-4 space-y-2 ${statusToneClasses(effectiveStatus)}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <p className="text-sm font-bold">{formatAccessStatusLabel(effectiveStatus)}</p>
          </div>
          {merchantProfile?.merchantId && (
            <span className="text-xs font-mono opacity-80">{merchantProfile.merchantId}</span>
          )}
        </div>

        {trialCountdown && (
          <p className="text-xs font-semibold inline-flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5" />
            <span>
              Temps restant essai 48 h : {trialCountdown.label}
              {serverClockSynced ? ' (horloge serveur vérifiée)' : ''}
            </span>
          </p>
        )}

        {effectiveStatus === 'ESSAI_EN_ATTENTE' && (
          <p className="text-xs">
            Votre dossier est transmis à l’administrateur. L’essai gratuit de 48 heures démarrera
            immédiatement après autorisation serveur.
          </p>
        )}

        {(effectiveStatus === 'ESSAI_EXPIRE' || effectiveStatus === 'ABONNEMENT_EXPIRE') && (
          <p className="text-xs font-medium">
            Vos ventes, produits, clients et historique sont intégralement conservés. Choisissez une
            formule ci-dessous et soumettez votre référence Mobile Money pour réactiver l’accès.
          </p>
        )}

        {hasUsedTrial && effectiveStatus !== 'ESSAI_ACTIF' && (
          <p className="text-[11px] opacity-85">
            L’essai gratuit unique de 48 h a déjà été utilisé pour ce compte commerçant.
          </p>
        )}

        {merchantProfile?.lastDecisionNote && (
          <p className="text-xs border-t border-current/20 pt-2">
            Message de l’administration : <strong>{merchantProfile.lastDecisionNote}</strong>
          </p>
        )}
      </div>

      {/* Numéros dynamiques configurés dans la Console Admin */}
      <div className="rounded-xl border border-[#DCE4ED] bg-white p-4 space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <Smartphone className="w-4 h-4 text-[#1D5CA4]" />
            <h3 className="text-sm font-display font-bold text-[#0B1F33]">
              Paiement à distance — Orange Money &amp; Moov Money BF
            </h3>
          </div>
          <span
            className={`text-[11px] font-semibold px-2 py-0.5 rounded-md border ${
              paymentSystemActive
                ? 'bg-[#ECFDF5] text-[#065F46] border-[#A7F3D0]'
                : 'bg-[#FFFBEB] text-[#92400E] border-[#FDE68A]'
            }`}
          >
            {paymentSystemActive ? 'Actif' : 'Indisponible'}
          </span>
        </div>

        {!paymentSystemActive ? (
          <div className="rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2.5 text-xs text-[#92400E] flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Les deux numéros de réception Orange Money BF et Moov Money BF doivent être configurés
              et activés par l’administrateur avant toute demande de paiement.
            </span>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {[
              { key: 'Orange Money' as const, label: 'Orange Money BF', data: orangeOp },
              { key: 'Moov Money' as const, label: 'Moov Money BF', data: moovOp },
            ].map((op) => {
              const isActive = Boolean(op.data?.active && op.data.number);
              return (
                <div
                  key={op.key}
                  className={`rounded-xl border p-3 space-y-1.5 ${
                    isActive
                      ? 'border-[#DCE4ED] bg-[#F8FAFC]'
                      : 'border-dashed border-[#CBD5E1] bg-[#F1F5F9] opacity-70'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#0B1F33]">{op.label}</span>
                    {isActive && op.data?.number && (
                      <button
                        type="button"
                        onClick={() => void copyPhone(op.key, op.data!.number)}
                        className="text-[11px] font-semibold text-[#1D5CA4] hover:underline inline-flex items-center gap-1"
                      >
                        {copiedOp === op.key ? (
                          <>
                            <Check className="w-3 h-3 text-[#166534]" />
                            Copié
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            Copier
                          </>
                        )}
                      </button>
                    )}
                  </div>
                  <p className="font-mono text-sm font-bold text-[#0F2336]">
                    {isActive ? op.data!.number : 'Temporairement inactif'}
                  </p>
                  {isActive && op.data?.beneficiaryName && (
                    <p className="text-xs text-[#5A6B7C]">Bénéficiaire : {op.data.beneficiaryName}</p>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {paymentSystemActive && publicPaymentConfig?.instructions && (
          <p className="text-xs text-[#5A6B7C] bg-[#F8FAFC] border border-[#DCE4ED] rounded-lg px-3 py-2">
            {publicPaymentConfig.instructions}
          </p>
        )}
      </div>

      {/* Mode local hors ligne : information claire sans auto-activation */}
      {!isCloudMode && (
        <div className="rounded-xl border border-[#BFDBFE] bg-[#EFF6FF] p-4 text-xs text-[#1E3A8A] flex items-start gap-2.5">
          <WifiOff className="w-4 h-4 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold">Mode local hors ligne</p>
            <p>
              Vos ventes, stocks et dépenses continuent de fonctionner hors ligne sans perte de
              données. Pour soumettre une demande de paiement à distance et recevoir la validation
              serveur de votre abonnement, connectez-vous à votre espace Cloud avec Internet.
            </p>
          </div>
        </div>
      )}

      {/* Initialisation du dossier commerçant permanent pour les boutiques Cloud historiques */}
      {isCloudMode && !merchantProfile && onInitializeMerchantProfile && (
        <div className="rounded-xl border border-[#DCE4ED] bg-white p-4 space-y-2.5">
          <p className="text-xs text-[#334155]">
            Activez votre identifiant commerçant permanent (<span className="font-mono">MCH-BTK</span>)
            pour soumettre vos demandes de paiement et suivre la validation par l’administrateur.
          </p>
          <button
            type="button"
            disabled={initializing}
            onClick={() => void handleInitProfile()}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-[#0B1F33] hover:bg-[#1E4163] text-white text-xs font-semibold inline-flex items-center gap-2 disabled:opacity-60"
          >
            {initializing ? <ValidationSpinner size="xs" /> : <CheckCircle2 className="w-4 h-4" />}
            <span>Créer mon dossier de facturation</span>
          </button>
        </div>
      )}

      {/* Formulaire de soumission d'une demande de paiement */}
      {isCloudMode && merchantProfile && (
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="rounded-xl border border-[#DCE4ED] bg-white p-4 space-y-3.5"
        >
          <div className="flex items-center gap-2">
            <CreditCard className="w-4 h-4 text-[#1D5CA4]" />
            <h3 className="text-sm font-display font-bold text-[#0B1F33]">
              Soumettre une référence de paiement
            </h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-[#F8FAFC] border border-[#DCE4ED] rounded-lg p-3">
            <div>
              <span className="text-[#5A6B7C] block">Commerçant</span>
              <span className="font-semibold text-[#0B1F33]">{boutique.ownerName}</span>
            </div>
            <div>
              <span className="text-[#5A6B7C] block">Boutique</span>
              <span className="font-semibold text-[#0B1F33]">{boutique.name}</span>
            </div>
            <div>
              <span className="text-[#5A6B7C] block">Téléphone</span>
              <span className="font-mono font-semibold text-[#0B1F33]">
                {merchantProfile.phoneDisplay || boutique.phone}
              </span>
            </div>
            <div>
              <span className="text-[#5A6B7C] block">Identifiant permanent</span>
              <span className="font-mono font-semibold text-[#0B1F33]">
                {merchantProfile.merchantId}
              </span>
            </div>
          </div>

          <div>
            <label htmlFor="billing-plan" className="block text-xs font-semibold text-[#0F2336] mb-1">
              Formule souhaitée
            </label>
            <select
              id="billing-plan"
              value={selectedPlanId}
              onChange={(e) => handlePlanChange(e.target.value as PlanId)}
              className="w-full min-h-[42px] px-3 py-2 text-sm rounded-lg border border-[#DCE4ED] bg-white text-[#0F2336] focus:outline-none focus:ring-2 focus:ring-[#1D5CA4]"
            >
              {paidPlans.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} — {formatFCFA(p.priceFCFA)} / {formatPlanDurationLabel(p.durationDays)}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2">
            {(['Orange Money', 'Moov Money'] as const).map((op) => {
              const active =
                op === 'Orange Money'
                  ? Boolean(orangeOp?.active && orangeOp.number)
                  : Boolean(moovOp?.active && moovOp.number);
              return (
                <button
                  key={op}
                  type="button"
                  disabled={!active}
                  onClick={() => setProvider(op)}
                  className={`min-h-[44px] px-3 py-2 rounded-lg border text-xs font-semibold transition-colors disabled:opacity-45 ${
                    provider === op && active
                      ? 'bg-[#1D5CA4] text-white border-[#1D5CA4]'
                      : 'bg-white text-[#334155] border-[#DCE4ED] hover:bg-[#F1F5F9]'
                  }`}
                >
                  {op}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="billing-amount"
                className="block text-xs font-semibold text-[#0F2336] mb-1"
              >
                Montant déclaré (F CFA)
              </label>
              <input
                id="billing-amount"
                type="number"
                min={1}
                max={10000000}
                value={declaredAmount}
                onChange={(e) => setDeclaredAmount(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 text-sm font-mono rounded-lg border border-[#DCE4ED] text-[#0F2336] focus:outline-none focus:ring-2 focus:ring-[#1D5CA4]"
              />
            </div>
            <div>
              <label
                htmlFor="billing-date"
                className="block text-xs font-semibold text-[#0F2336] mb-1"
              >
                Date du paiement
              </label>
              <input
                id="billing-date"
                type="date"
                value={paymentDate}
                onChange={(e) => setPaymentDate(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 text-sm font-mono rounded-lg border border-[#DCE4ED] text-[#0F2336] focus:outline-none focus:ring-2 focus:ring-[#1D5CA4]"
              />
            </div>
          </div>

          <div>
            <label htmlFor="billing-ref" className="block text-xs font-semibold text-[#0F2336] mb-1">
              Référence de transaction (SMS opérateur)
            </label>
            <input
              id="billing-ref"
              type="text"
              maxLength={64}
              value={referenceInput}
              onChange={(e) => setReferenceInput(e.target.value)}
              placeholder="Ex. MP260412.1422.A12345"
              className="w-full min-h-[42px] px-3 py-2 text-sm font-mono rounded-lg border border-[#DCE4ED] text-[#0F2336] focus:outline-none focus:ring-2 focus:ring-[#1D5CA4]"
            />
            <p className="text-[11px] text-[#5A6B7C] mt-1">
              Ne saisissez jamais votre code PIN Mobile Money. Une demande envoyée n’active pas
              automatiquement l’abonnement : l’administrateur vérifie la réception réelle du transfert.
            </p>
          </div>

          {feedback && (
            <div
              role={feedback.ok ? 'status' : 'alert'}
              className={`rounded-lg border px-3 py-2.5 text-xs font-medium ${
                feedback.ok
                  ? 'border-[#86EFAC] bg-[#ECFDF5] text-[#166534]'
                  : 'border-[#FCA5A5] bg-[#FEF2F2] text-[#991B1B]'
              }`}
            >
              {feedback.text}
            </div>
          )}

          <button
            type="submit"
            disabled={!canSubmit || submitting}
            className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-[#0B1F33] hover:bg-[#1E4163] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-55 transition-colors"
          >
            {submitting ? (
              <>
                <ValidationSpinner size="sm" />
                <span>Envoi de la demande…</span>
              </>
            ) : (
              <span>Envoyer ma demande de paiement ({provider})</span>
            )}
          </button>
        </form>
      )}

      {/* Suivi des demandes soumises */}
      {isCloudMode && paymentRequests.length > 0 && (
        <div className="rounded-xl border border-[#DCE4ED] bg-white p-4 space-y-2.5">
          <h3 className="text-sm font-display font-bold text-[#0B1F33]">
            Mes demandes de paiement ({paymentRequests.length})
          </h3>
          <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
            {paymentRequests.map((req) => {
              const badge = paymentStatusBadge(req.status);
              return (
                <div
                  key={req.requestId}
                  className="rounded-lg border border-[#DCE4ED] bg-[#F8FAFC] p-3 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="font-mono font-bold text-[#0B1F33]">{req.requestId}</span>
                    <span className={`px-2 py-0.5 rounded-md border font-semibold ${badge.className}`}>
                      {badge.label}
                    </span>
                  </div>
                  <p className="text-[#334155]">
                    {req.planName} · {formatFCFA(req.declaredAmountFCFA)} · {req.provider}
                  </p>
                  <p className="font-mono text-[#5A6B7C]">
                    Réf. {req.transactionReference} · Date : {req.declaredPaymentDate}
                  </p>
                  {req.decisionNote && (
                    <p className="text-[#0F2336] bg-white border border-[#DCE4ED] rounded px-2 py-1 mt-1">
                      Note admin : {req.decisionNote}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
