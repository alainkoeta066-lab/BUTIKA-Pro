import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  CreditCard,
  Flag,
  History,
  Phone,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { formatFCFA } from '../../data/boutikaSeed';
import type {
  AdminMerchantRecord,
  BillingSubscriptionRecord,
  MerchantBillingProfile,
  MerchantTrialRecord,
  MobileMoneyOperatorLabel,
  PaymentRequestRecord,
  SubscriptionPlan,
} from '../../types/boutika';
import {
  formatAccessStatusLabel,
  normalizeTransactionReference,
} from '../../utils/billingStateMachine';
import {
  formatTrialRemainingFr,
  recognizeMerchantDossier,
  type MerchantRecognitionResult,
} from '../../utils/merchantRecognition';
import { ValidationSpinner } from './ValidationSpinner';

function recognitionBadgeClasses(code: MerchantRecognitionResult['code']): string {
  switch (code) {
    case 'NOUVEAU_COMMERCANT':
      return 'border-[#218653] bg-[#134E32] text-[#A7F3D0]';
    case 'COMMERCANT_DEJA_CONNU':
      return 'border-[#1D5CA4] bg-[#102E4F] text-[#BFDBFE]';
    case 'ANCIEN_CLIENT_EXPIRÉ':
      return 'border-[#B7791F] bg-[#452809] text-[#FDE68A]';
    case 'ESSAI_DEJA_UTILISE':
      return 'border-[#C34242] bg-[#4A1818] text-[#FECACA]';
    case 'DOSSIER_A_VERIFIER':
    default:
      return 'border-[#D97706] bg-[#452809] text-[#F3C87D]';
  }
}

function requestStatusBadge(status: PaymentRequestRecord['status']): {
  label: string;
  className: string;
} {
  switch (status) {
    case 'CONFIRME':
      return { label: 'Confirmé', className: 'border-[#218653] bg-[#134E32] text-[#A7F3D0]' };
    case 'EN_VERIFICATION':
      return { label: 'En vérification', className: 'border-[#1D5CA4] bg-[#102E4F] text-[#BFDBFE]' };
    case 'REFUSE':
      return { label: 'Refusé', className: 'border-[#C34242] bg-[#4A1818] text-[#FECACA]' };
    default:
      return { label: 'Nouvelle', className: 'border-[#B7791F] bg-[#452809] text-[#F3C87D]' };
  }
}

function formatDateTimeFr(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return iso;
  return d.toLocaleString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

type PaymentFilterTab = 'NOUVELLES' | 'EN_VERIFICATION' | 'VALIDEES' | 'REFUSEES' | 'TOUTES';

export interface AdminBillingPanelsActions {
  onConfirmPaymentRequest?: (
    req: PaymentRequestRecord,
    validatedAmountFCFA: number,
    decisionNote?: string,
  ) => Promise<void>;
  onMarkPaymentUnderReview?: (req: PaymentRequestRecord, decisionNote?: string) => Promise<void>;
  onRejectPaymentRequest?: (req: PaymentRequestRecord, reason: string) => Promise<void>;
  onCreateManualSmsPayment?: (input: {
    merchant: MerchantBillingProfile;
    boutiqueId: string;
    boutiqueName: string;
    plan: SubscriptionPlan;
    provider: MobileMoneyOperatorLabel;
    declaredAmountFCFA: number;
    transactionReference: string;
    declaredPaymentDate: string;
    decisionNote?: string;
  }) => Promise<void>;
  onApproveTrial48h?: (trial: MerchantTrialRecord, note?: string) => Promise<void>;
  onDecideTrial?: (
    trial: MerchantTrialRecord,
    decision: 'REFUSE' | 'INFO_DEMANDEE',
    note: string,
  ) => Promise<void>;
  onUpdateMerchantPhone?: (
    merchantId: string,
    newPhoneRaw: string,
    reason: string,
  ) => Promise<void>;
  onToggleMerchantDuplicateFlag?: (
    merchantId: string,
    flagged: boolean,
    reason: string,
  ) => Promise<void>;
}

interface AdminPaymentRequestsPanelProps extends AdminBillingPanelsActions {
  merchants: MerchantBillingProfile[];
  boutiques: AdminMerchantRecord[];
  trials: MerchantTrialRecord[];
  paymentRequests: PaymentRequestRecord[];
  subscriptions: BillingSubscriptionRecord[];
  plans: SubscriptionPlan[];
  loading?: boolean;
  error?: string | null;
  serverNowMs: number;
  isCloudAdmin?: boolean;
}

export const AdminPaymentRequestsPanel: React.FC<AdminPaymentRequestsPanelProps> = ({
  merchants,
  boutiques,
  trials,
  paymentRequests,
  subscriptions,
  plans,
  loading = false,
  error = null,
  isCloudAdmin = false,
  onConfirmPaymentRequest,
  onMarkPaymentUnderReview,
  onRejectPaymentRequest,
  onCreateManualSmsPayment,
}) => {
  const [filterTab, setFilterTab] = useState<PaymentFilterTab>('NOUVELLES');
  const [search, setSearch] = useState('');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [notesById, setNotesById] = useState<Record<string, string>>({});
  const [amountById, setAmountById] = useState<Record<string, string>>({});
  const [showSmsForm, setShowSmsForm] = useState(false);
  const [smsMerchantId, setSmsMerchantId] = useState('');
  const [smsPlanId, setSmsPlanId] = useState<string>(plans.find((p) => p.id !== 'decouverte')?.id || 'standard');
  const [smsProvider, setSmsProvider] = useState<MobileMoneyOperatorLabel>('Orange Money');
  const [smsRef, setSmsRef] = useState('');
  const [smsAmount, setSmsAmount] = useState('');
  const [smsDate, setSmsDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [smsNote, setSmsNote] = useState('');

  const counts = useMemo(() => {
    let pending = 0;
    let checking = 0;
    let confirmed = 0;
    let confirmedAmount = 0;
    let rejected = 0;
    for (const r of paymentRequests) {
      if (r.status === 'EN_ATTENTE') pending += 1;
      else if (r.status === 'EN_VERIFICATION') checking += 1;
      else if (r.status === 'CONFIRME') {
        confirmed += 1;
        confirmedAmount += r.validatedAmountFCFA || r.declaredAmountFCFA;
      } else if (r.status === 'REFUSE') rejected += 1;
    }
    const pendingTrials = trials.filter(
      (t) => t.status === 'EN_ATTENTE' || t.status === 'INFO_DEMANDEE',
    ).length;
    return { pending, checking, confirmed, confirmedAmount, rejected, pendingTrials };
  }, [paymentRequests, trials]);

  const merchantById = useMemo(() => {
    const map = new Map<string, MerchantBillingProfile>();
    for (const m of merchants) map.set(m.merchantId, m);
    return map;
  }, [merchants]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return paymentRequests.filter((r) => {
      if (filterTab === 'NOUVELLES' && r.status !== 'EN_ATTENTE') return false;
      if (filterTab === 'EN_VERIFICATION' && r.status !== 'EN_VERIFICATION') return false;
      if (filterTab === 'VALIDEES' && r.status !== 'CONFIRME') return false;
      if (filterTab === 'REFUSEES' && r.status !== 'REFUSE') return false;
      if (!q) return true;
      const m = merchantById.get(r.merchantId);
      return (
        r.requestId.toLowerCase().includes(q) ||
        r.merchantId.toLowerCase().includes(q) ||
        r.boutiqueName.toLowerCase().includes(q) ||
        r.transactionReference.toLowerCase().includes(q) ||
        r.normalizedReference.toLowerCase().includes(q) ||
        r.provider.toLowerCase().includes(q) ||
        (m?.phoneDisplay ?? '').toLowerCase().includes(q) ||
        (m?.phoneE164 ?? '').toLowerCase().includes(q) ||
        (m?.ownerName ?? '').toLowerCase().includes(q)
      );
    });
  }, [paymentRequests, filterTab, search, merchantById]);

  const handleAction = async (key: string, fn: () => Promise<void>, successText: string) => {
    if (busyKey) return;
    setBusyKey(key);
    setFeedback(null);
    try {
      await fn();
      setFeedback({ ok: true, text: successText });
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Erreur lors de la mise à jour.',
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleSubmitSmsImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onCreateManualSmsPayment || !isCloudAdmin) return;
    const merchant = merchantById.get(smsMerchantId);
    if (!merchant) {
      setFeedback({ ok: false, text: 'Sélectionnez un commerçant.' });
      return;
    }
    const plan = plans.find((p) => p.id === smsPlanId) || plans[0];
    const bMatch = boutiques.find((b) => b.boutiqueId === merchant.primaryBoutiqueId);
    const amount = Number(smsAmount || plan.priceFCFA);
    await handleAction(
      'sms-import',
      async () => {
        await onCreateManualSmsPayment({
          merchant,
          boutiqueId: merchant.primaryBoutiqueId,
          boutiqueName: bMatch?.boutiqueName || merchant.ownerName,
          plan,
          provider: smsProvider,
          declaredAmountFCFA: amount,
          transactionReference: normalizeTransactionReference(smsRef),
          declaredPaymentDate: smsDate,
          decisionNote: smsNote.trim() || undefined,
        });
        setSmsRef('');
        setSmsNote('');
        setShowSmsForm(false);
        setFilterTab('NOUVELLES');
      },
      'Référence SMS importée dans la file de vérification.',
    );
  };

  return (
    <section className="rounded-2xl border border-[#25476B] bg-[#102438] p-4 sm:p-5 space-y-4">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <h2 className="text-base sm:text-lg font-display font-bold text-white flex items-center gap-2">
            <CreditCard className="w-5 h-5 text-[#22D3EE]" />
            <span>Demandes de paiement (Mobile Money BF)</span>
          </h2>
          <p className="text-xs text-[#C6DAEE]">
            Validation atomique protégée contre les doublons de référence et les doubles clics.
            La lecture des SMS reste manuelle (import de référence SMS disponible).
          </p>
        </div>
        {onCreateManualSmsPayment && isCloudAdmin && (
          <button
            type="button"
            onClick={() => setShowSmsForm((v) => !v)}
            className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#087E83] hover:bg-[#0A989E] text-white text-xs font-semibold inline-flex items-center gap-2 shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Importer une référence SMS</span>
          </button>
        )}
      </div>

      {/* KPI synthèse Billing Phase D */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="rounded-xl border border-[#B7791F] bg-[#452809] p-3">
          <p className="text-xs text-[#F3C87D]">Nouvelles demandes</p>
          <p className="text-xl font-mono font-bold text-white">{counts.pending}</p>
        </div>
        <div className="rounded-xl border border-[#1D5CA4] bg-[#102E4F] p-3">
          <p className="text-xs text-[#BFDBFE]">En vérification</p>
          <p className="text-xl font-mono font-bold text-white">{counts.checking}</p>
        </div>
        <div className="rounded-xl border border-[#218653] bg-[#134E32] p-3">
          <p className="text-xs text-[#A7F3D0]">Validées (FCFA)</p>
          <p className="text-lg font-mono font-bold text-white tabular-nums">
            {formatFCFA(counts.confirmedAmount)}
          </p>
          <p className="text-[11px] text-[#A7F3D0]">{counts.confirmed} transaction(s)</p>
        </div>
        <div className="rounded-xl border border-[#C34242] bg-[#4A1818] p-3">
          <p className="text-xs text-[#FECACA]">Refusées</p>
          <p className="text-xl font-mono font-bold text-white">{counts.rejected}</p>
        </div>
        <div className="rounded-xl border border-[#25476B] bg-[#17324D] p-3 col-span-2 lg:col-span-1">
          <p className="text-xs text-[#C6DAEE]">Essais 48 h en attente</p>
          <p className="text-xl font-mono font-bold text-white">{counts.pendingTrials}</p>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-[#C34242] bg-[#4A1818] px-3.5 py-2.5 text-xs text-[#FECACA] flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {feedback && (
        <div
          className={`rounded-xl border px-3.5 py-2.5 text-xs flex items-center gap-2 ${
            feedback.ok
              ? 'border-[#218653] bg-[#134E32] text-[#D1FAE5]'
              : 'border-[#C34242] bg-[#4A1818] text-[#FECACA]'
          }`}
        >
          {feedback.ok ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <XCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Formulaire d'import manuel de référence SMS */}
      {showSmsForm && (
        <form
          onSubmit={(e) => void handleSubmitSmsImport(e)}
          className="rounded-xl border border-[#087E83] bg-[#17324D] p-4 space-y-3"
        >
          <p className="text-xs font-semibold text-white">
            Import manuel d’un paiement reçu par SMS (source : admin_sms_import)
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <select
              required
              value={smsMerchantId}
              onChange={(e) => setSmsMerchantId(e.target.value)}
              className="min-h-[40px] px-3 py-2 rounded-lg border border-[#25476B] bg-[#102438] text-xs text-white"
            >
              <option value="">Choisir un commerçant…</option>
              {merchants.map((m) => (
                <option key={m.merchantId} value={m.merchantId}>
                  {m.ownerName} — {m.phoneDisplay || m.merchantId}
                </option>
              ))}
            </select>
            <select
              value={smsPlanId}
              onChange={(e) => {
                setSmsPlanId(e.target.value);
                const pl = plans.find((p) => p.id === e.target.value);
                if (pl) setSmsAmount(String(pl.priceFCFA));
              }}
              className="min-h-[40px] px-3 py-2 rounded-lg border border-[#25476B] bg-[#102438] text-xs text-white"
            >
              {plans
                .filter((p) => p.id !== 'decouverte')
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({formatFCFA(p.priceFCFA)})
                  </option>
                ))}
            </select>
            <select
              value={smsProvider}
              onChange={(e) => setSmsProvider(e.target.value as MobileMoneyOperatorLabel)}
              className="min-h-[40px] px-3 py-2 rounded-lg border border-[#25476B] bg-[#102438] text-xs text-white"
            >
              <option value="Orange Money">Orange Money</option>
              <option value="Moov Money">Moov Money</option>
            </select>
            <input
              required
              type="text"
              placeholder="Référence SMS (ex: PP261223.1045)"
              value={smsRef}
              onChange={(e) => setSmsRef(e.target.value)}
              className="min-h-[40px] px-3 py-2 rounded-lg border border-[#25476B] bg-[#102438] text-xs text-white placeholder-[#9DB4CA] font-mono"
            />
            <input
              required
              type="number"
              min={1}
              placeholder="Montant FCFA"
              value={smsAmount}
              onChange={(e) => setSmsAmount(e.target.value)}
              className="min-h-[40px] px-3 py-2 rounded-lg border border-[#25476B] bg-[#102438] text-xs text-white placeholder-[#9DB4CA] font-mono"
            />
            <input
              required
              type="date"
              value={smsDate}
              onChange={(e) => setSmsDate(e.target.value)}
              className="min-h-[40px] px-3 py-2 rounded-lg border border-[#25476B] bg-[#102438] text-xs text-white"
            />
          </div>
          <input
            type="text"
            placeholder="Note interne (facultative) — ne jamais saisir de code PIN"
            value={smsNote}
            onChange={(e) => setSmsNote(e.target.value)}
            className="w-full min-h-[38px] px-3 py-2 rounded-lg border border-[#25476B] bg-[#102438] text-xs text-white placeholder-[#9DB4CA]"
          />
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowSmsForm(false)}
              className="px-3 py-2 rounded-lg border border-[#25476B] text-xs text-[#C6DAEE]"
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={busyKey === 'sms-import'}
              className="px-4 py-2 rounded-lg bg-[#087E83] hover:bg-[#0A989E] text-white text-xs font-semibold inline-flex items-center gap-2 disabled:opacity-60"
            >
              {busyKey === 'sms-import' && <ValidationSpinner size="sm" />}
              <span>Enregistrer la demande SMS</span>
            </button>
          </div>
        </form>
      )}

      {/* Filtres & recherche */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'NOUVELLES', label: `Nouvelles (${counts.pending})` },
              { id: 'EN_VERIFICATION', label: `En vérif. (${counts.checking})` },
              { id: 'VALIDEES', label: `Validées (${counts.confirmed})` },
              { id: 'REFUSEES', label: `Refusées (${counts.rejected})` },
              { id: 'TOUTES', label: `Toutes (${paymentRequests.length})` },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setFilterTab(t.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                filterTab === t.id
                  ? 'bg-[#087E83] border-[#087E83] text-white'
                  : 'bg-[#17324D] border-[#25476B] text-[#C6DAEE] hover:border-[#087E83]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="relative w-full lg:w-72">
          <Search className="w-4 h-4 text-[#9DB4CA] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Réf., téléphone, ID, boutique…"
            className="w-full min-h-[38px] pl-9 pr-3 py-1.5 rounded-xl border border-[#25476B] bg-[#17324D] text-xs text-white placeholder-[#9DB4CA]"
          />
        </div>
      </div>

      {/* Liste des demandes */}
      {loading && paymentRequests.length === 0 ? (
        <div className="rounded-xl border border-[#25476B] bg-[#17324D] p-6 text-center text-xs text-[#C6DAEE]">
          Chargement des demandes de paiement…
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-[#25476B] bg-[#17324D] p-6 text-center text-xs text-[#C6DAEE]">
          Aucune demande dans ce filtre.
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((req) => {
            const merchant = merchantById.get(req.merchantId);
            const recognition = recognizeMerchantDossier({
              candidate: {
                merchantId: req.merchantId,
                boutiqueId: req.boutiqueId,
                boutiqueName: req.boutiqueName,
                ownerName: merchant?.ownerName,
                phone: merchant?.phoneE164 || merchant?.phoneDisplay,
              },
              allMerchants: merchants,
              allBoutiques: boutiques,
              allTrials: trials,
              allSubscriptions: subscriptions,
              allPaymentRequests: paymentRequests,
            });
            const badge = requestStatusBadge(req.status);
            const isTerminal = req.status === 'CONFIRME' || req.status === 'REFUSE';
            const noteVal = notesById[req.requestId] ?? '';
            const amountVal = amountById[req.requestId] ?? String(req.declaredAmountFCFA);
            const rowBusy = busyKey?.startsWith(req.requestId) ?? false;

            return (
              <div
                key={req.requestId}
                className="rounded-xl border border-[#25476B] bg-[#17324D] p-4 space-y-3"
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-white">{req.requestId}</span>
                      <span
                        className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${badge.className}`}
                      >
                        {badge.label}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${recognitionBadgeClasses(
                          recognition.code,
                        )}`}
                      >
                        {recognition.label}
                      </span>
                      {req.source === 'admin_sms_import' && (
                        <span className="px-2 py-0.5 rounded border border-[#25476B] bg-[#102438] text-[11px] text-[#C6DAEE]">
                          Import SMS Admin
                        </span>
                      )}
                    </div>
                    <p className="text-sm font-semibold text-white">
                      {req.boutiqueName} · {merchant?.ownerName || 'Commerçant'}
                    </p>
                    <p className="text-xs text-[#C6DAEE]">
                      ID : <span className="font-mono">{req.merchantId}</span>
                      {merchant?.phoneDisplay ? ` · Tél. ${merchant.phoneDisplay}` : ''} ·{' '}
                      {req.provider} · Formule <strong>{req.planName}</strong>
                    </p>
                    <p className="text-xs text-[#9DB4CA]">{recognition.summary}</p>
                  </div>

                  <div className="text-left sm:text-right shrink-0 space-y-0.5">
                    <p className="text-lg font-mono font-bold text-white tabular-nums">
                      {formatFCFA(req.validatedAmountFCFA || req.declaredAmountFCFA)}
                    </p>
                    <p className="text-xs font-mono text-[#22D3EE]">Réf. {req.normalizedReference}</p>
                    <p className="text-[11px] text-[#9DB4CA]">
                      Payé le {req.declaredPaymentDate} · Créée {formatDateTimeFr(req.createdAt)}
                    </p>
                  </div>
                </div>

                {req.decisionNote && (
                  <p className="text-xs text-[#C6DAEE] bg-[#102438] border border-[#25476B] rounded-lg px-3 py-2">
                    <strong>Note :</strong> {req.decisionNote}
                  </p>
                )}

                {!isTerminal && isCloudAdmin && (
                  <div className="pt-2 border-t border-[#25476B] flex flex-col lg:flex-row lg:items-center gap-2">
                    <input
                      type="number"
                      min={1}
                      aria-label="Montant vérifié FCFA"
                      value={amountVal}
                      onChange={(e) =>
                        setAmountById((prev) => ({ ...prev, [req.requestId]: e.target.value }))
                      }
                      className="w-full lg:w-36 min-h-[38px] px-3 py-1.5 rounded-lg border border-[#25476B] bg-[#102438] text-xs text-white font-mono"
                    />
                    <input
                      type="text"
                      placeholder="Note de vérification / motif de refus…"
                      value={noteVal}
                      onChange={(e) =>
                        setNotesById((prev) => ({ ...prev, [req.requestId]: e.target.value }))
                      }
                      className="flex-1 min-h-[38px] px-3 py-1.5 rounded-lg border border-[#25476B] bg-[#102438] text-xs text-white placeholder-[#9DB4CA]"
                    />
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {onConfirmPaymentRequest && (
                        <button
                          type="button"
                          disabled={rowBusy || Boolean(busyKey)}
                          onClick={() =>
                            void handleAction(
                              `${req.requestId}:confirm`,
                              () =>
                                onConfirmPaymentRequest(
                                  req,
                                  Math.round(Number(amountVal) || req.declaredAmountFCFA),
                                  noteVal.trim() || undefined,
                                ),
                              `Paiement ${req.requestId} confirmé et abonnement activé.`,
                            )
                          }
                          className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-[#16794B] hover:bg-[#1A925A] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                        >
                          {busyKey === `${req.requestId}:confirm` ? (
                            <ValidationSpinner size="sm" />
                          ) : (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          )}
                          <span>Confirmer le paiement</span>
                        </button>
                      )}
                      {onMarkPaymentUnderReview && req.status === 'EN_ATTENTE' && (
                        <button
                          type="button"
                          disabled={rowBusy || Boolean(busyKey)}
                          onClick={() =>
                            void handleAction(
                              `${req.requestId}:check`,
                              () =>
                                onMarkPaymentUnderReview(
                                  req,
                                  noteVal.trim() || 'Vérification SMS en cours.',
                                ),
                              `Demande ${req.requestId} passée en vérification.`,
                            )
                          }
                          className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#1D5CA4] hover:bg-[#2570C4] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                        >
                          <Clock className="w-3.5 h-3.5" />
                          <span>Demander vérification</span>
                        </button>
                      )}
                      {onRejectPaymentRequest && (
                        <button
                          type="button"
                          disabled={rowBusy || Boolean(busyKey)}
                          onClick={() => {
                            const reason = noteVal.trim();
                            if (reason.length < 5) {
                              setFeedback({
                                ok: false,
                                text: 'Indiquez un motif de refus d’au moins 5 caractères avant de refuser.',
                              });
                              return;
                            }
                            void handleAction(
                              `${req.requestId}:reject`,
                              () => onRejectPaymentRequest(req, reason),
                              `Demande ${req.requestId} refusée.`,
                            );
                          }}
                          className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#B83737] hover:bg-[#CC4141] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Refuser</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};

interface AdminTrialAndMerchantsPanelProps extends AdminBillingPanelsActions {
  merchants: MerchantBillingProfile[];
  boutiques: AdminMerchantRecord[];
  trials: MerchantTrialRecord[];
  paymentRequests: PaymentRequestRecord[];
  subscriptions: BillingSubscriptionRecord[];
  serverNowMs: number;
  isCloudAdmin?: boolean;
}

export const AdminTrialAndMerchantsPanel: React.FC<AdminTrialAndMerchantsPanelProps> = ({
  merchants,
  boutiques,
  trials,
  paymentRequests,
  subscriptions,
  serverNowMs,
  isCloudAdmin = false,
  onApproveTrial48h,
  onDecideTrial,
  onUpdateMerchantPhone,
  onToggleMerchantDuplicateFlag,
}) => {
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [noteByTrial, setNoteByTrial] = useState<Record<string, string>>({});
  const [dossierSearch, setDossierSearch] = useState('');
  const [editingPhoneId, setEditingPhoneId] = useState<string | null>(null);
  const [newPhone, setNewPhone] = useState('');
  const [phoneReason, setPhoneReason] = useState('');

  const merchantById = useMemo(() => {
    const map = new Map<string, MerchantBillingProfile>();
    for (const m of merchants) map.set(m.merchantId, m);
    return map;
  }, [merchants]);

  const pendingTrials = useMemo(
    () =>
      trials.filter(
        (t) => t.status === 'EN_ATTENTE' || t.status === 'INFO_DEMANDEE',
      ),
    [trials],
  );

  const filteredMerchants = useMemo(() => {
    const q = dossierSearch.trim().toLowerCase();
    if (!q) return merchants;
    return merchants.filter(
      (m) =>
        m.merchantId.toLowerCase().includes(q) ||
        m.ownerName.toLowerCase().includes(q) ||
        m.phoneDisplay.toLowerCase().includes(q) ||
        m.phoneE164.toLowerCase().includes(q) ||
        m.primaryBoutiqueId.toLowerCase().includes(q),
    );
  }, [merchants, dossierSearch]);

  const runAction = async (key: string, fn: () => Promise<void>, okText: string) => {
    if (busyKey) return;
    setBusyKey(key);
    setFeedback(null);
    try {
      await fn();
      setFeedback({ ok: true, text: okText });
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Action impossible.',
      });
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="space-y-5">
      {feedback && (
        <div
          className={`rounded-xl border px-3.5 py-2.5 text-xs flex items-center gap-2 ${
            feedback.ok
              ? 'border-[#218653] bg-[#134E32] text-[#D1FAE5]'
              : 'border-[#C34242] bg-[#4A1818] text-[#FECACA]'
          }`}
        >
          {feedback.ok ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <XCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Demandes d'essai gratuit 48 h */}
      <section className="rounded-2xl border border-[#25476B] bg-[#102438] p-4 sm:p-5 space-y-4">
        <div>
          <h2 className="text-base sm:text-lg font-display font-bold text-white flex items-center gap-2">
            <UserCheck className="w-5 h-5 text-[#F3C87D]" />
            <span>Demandes d’essai gratuit 48 h ({pendingTrials.length})</span>
          </h2>
          <p className="text-xs text-[#C6DAEE]">
            Aucun essai ne démarre automatiquement. Un seul essai gratuit par commerçant ; la
            détection de doublon alerte l’Admin sans jamais bloquer automatiquement.
          </p>
        </div>

        {pendingTrials.length === 0 ? (
          <p className="rounded-xl border border-[#25476B] bg-[#17324D] p-4 text-xs text-[#C6DAEE]">
            Aucune demande d’essai gratuit en attente.
          </p>
        ) : (
          <div className="space-y-3">
            {pendingTrials.map((trial) => {
              const merchant = merchantById.get(trial.merchantId);
              const boutique = boutiques.find((b) => b.boutiqueId === trial.boutiqueId);
              const rec = recognizeMerchantDossier({
                candidate: {
                  merchantId: trial.merchantId,
                  boutiqueId: trial.boutiqueId,
                  boutiqueName: boutique?.boutiqueName,
                  ownerName: merchant?.ownerName,
                  phone: merchant?.phoneE164 || merchant?.phoneDisplay,
                },
                allMerchants: merchants,
                allBoutiques: boutiques,
                allTrials: trials,
                allSubscriptions: subscriptions,
                allPaymentRequests: paymentRequests,
              });
              const noteVal = noteByTrial[trial.trialId] ?? '';
              return (
                <div
                  key={trial.trialId}
                  className="rounded-xl border border-[#25476B] bg-[#17324D] p-4 space-y-3"
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold text-white">
                          {trial.trialId}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${recognitionBadgeClasses(
                            rec.code,
                          )}`}
                        >
                          {rec.label}
                        </span>
                        <span className="px-2 py-0.5 rounded border border-[#B7791F] bg-[#452809] text-[11px] text-[#F3C87D]">
                          {trial.status === 'INFO_DEMANDEE' ? 'Infos demandées' : 'En attente'}
                        </span>
                      </div>
                      <p className="text-sm font-semibold text-white">
                        {boutique?.boutiqueName || trial.boutiqueId} ·{' '}
                        {merchant?.ownerName || 'Commerçant'}
                      </p>
                      <p className="text-xs text-[#C6DAEE]">
                        ID : <span className="font-mono">{trial.merchantId}</span>
                        {merchant?.phoneDisplay ? ` · Tél. ${merchant.phoneDisplay}` : ''}
                      </p>
                      <p className="text-xs text-[#9DB4CA]">{rec.summary}</p>
                    </div>
                    <p className="text-[11px] text-[#9DB4CA] shrink-0">
                      Demandé le {formatDateTimeFr(trial.requestedAt)}
                    </p>
                  </div>

                  {isCloudAdmin && (
                    <div className="pt-2 border-t border-[#25476B] flex flex-col lg:flex-row lg:items-center gap-2">
                      <input
                        type="text"
                        placeholder="Note de décision / information demandée…"
                        value={noteVal}
                        onChange={(e) =>
                          setNoteByTrial((prev) => ({ ...prev, [trial.trialId]: e.target.value }))
                        }
                        className="flex-1 min-h-[38px] px-3 py-1.5 rounded-lg border border-[#25476B] bg-[#102438] text-xs text-white placeholder-[#9DB4CA]"
                      />
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {onApproveTrial48h && (
                          <button
                            type="button"
                            disabled={Boolean(busyKey)}
                            onClick={() =>
                              void runAction(
                                `${trial.trialId}:approve`,
                                () => onApproveTrial48h(trial, noteVal.trim() || undefined),
                                `Essai 48 h autorisé pour ${trial.merchantId}.`,
                              )
                            }
                            className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-[#16794B] hover:bg-[#1A925A] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                          >
                            {busyKey === `${trial.trialId}:approve` ? (
                              <ValidationSpinner size="sm" />
                            ) : (
                              <ShieldCheck className="w-3.5 h-3.5" />
                            )}
                            <span>Autoriser 48 h</span>
                          </button>
                        )}
                        {onDecideTrial && (
                          <>
                            <button
                              type="button"
                              disabled={Boolean(busyKey)}
                              onClick={() => {
                                const msg = noteVal.trim();
                                if (msg.length < 5) {
                                  setFeedback({
                                    ok: false,
                                    text: 'Précisez les informations demandées (min. 5 caractères).',
                                  });
                                  return;
                                }
                                void runAction(
                                  `${trial.trialId}:info`,
                                  () => onDecideTrial(trial, 'INFO_DEMANDEE', msg),
                                  'Demande d’informations enregistrée.',
                                );
                              }}
                              className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#1D5CA4] hover:bg-[#2570C4] text-white text-xs font-semibold disabled:opacity-50"
                            >
                              Demander infos
                            </button>
                            <button
                              type="button"
                              disabled={Boolean(busyKey)}
                              onClick={() => {
                                const msg = noteVal.trim();
                                if (msg.length < 5) {
                                  setFeedback({
                                    ok: false,
                                    text: 'Indiquez le motif du refus (min. 5 caractères).',
                                  });
                                  return;
                                }
                                void runAction(
                                  `${trial.trialId}:refuse`,
                                  () => onDecideTrial(trial, 'REFUSE', msg),
                                  `Demande d’essai ${trial.trialId} refusée.`,
                                );
                              }}
                              className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#B83737] hover:bg-[#CC4141] text-white text-xs font-semibold disabled:opacity-50"
                            >
                              Refuser
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Dossiers commerçants & reconnaissance */}
      <section className="rounded-2xl border border-[#25476B] bg-[#102438] p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-display font-bold text-white flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-[#22D3EE]" />
              <span>Dossiers commerçants &amp; historique ({merchants.length})</span>
            </h2>
            <p className="text-xs text-[#C6DAEE]">
              Identifiant permanent, suivi des essais utilisés, signalement doublon et mise à jour
              de téléphone avec historique.
            </p>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-[#9DB4CA] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={dossierSearch}
              onChange={(e) => setDossierSearch(e.target.value)}
              placeholder="ID, nom, téléphone…"
              className="w-full min-h-[38px] pl-9 pr-3 py-1.5 rounded-xl border border-[#25476B] bg-[#17324D] text-xs text-white placeholder-[#9DB4CA]"
            />
          </div>
        </div>

        {filteredMerchants.length === 0 ? (
          <p className="rounded-xl border border-[#25476B] bg-[#17324D] p-4 text-xs text-[#C6DAEE]">
            Aucun dossier commerçant enregistré.
          </p>
        ) : (
          <div className="space-y-2.5">
            {filteredMerchants.map((m) => {
              const trial = trials.find((t) => t.merchantId === m.merchantId);
              const rec = recognizeMerchantDossier({
                candidate: {
                  merchantId: m.merchantId,
                  boutiqueId: m.primaryBoutiqueId,
                  ownerName: m.ownerName,
                  phone: m.phoneE164 || m.phoneDisplay,
                },
                allMerchants: merchants,
                allBoutiques: boutiques,
                allTrials: trials,
                allSubscriptions: subscriptions,
                allPaymentRequests: paymentRequests,
              });
              const trialInfo =
                trial?.status === 'ACTIF' && trial.trialExpiresAt
                  ? formatTrialRemainingFr(trial.trialExpiresAt, serverNowMs)
                  : null;

              return (
                <div
                  key={m.merchantId}
                  className="rounded-xl border border-[#25476B] bg-[#17324D] p-3.5 space-y-2.5"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold text-white">
                          {m.merchantId}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${recognitionBadgeClasses(
                            rec.code,
                          )}`}
                        >
                          {rec.label}
                        </span>
                        {m.duplicateFlagged && (
                          <span className="px-2 py-0.5 rounded border border-[#C34242] bg-[#4A1818] text-[11px] text-[#FECACA]">
                            Doublon signalé
                          </span>
                        )}
                      </div>
                      <p className="text-sm font-semibold text-white">
                        {m.ownerName} · {m.phoneDisplay || 'Téléphone non renseigné'}
                      </p>
                      <p className="text-xs text-[#C6DAEE]">
                        Statut : <strong>{formatAccessStatusLabel(m.accessStatus)}</strong> · Essai
                        utilisé : <strong>{m.hasUsedFreeTrial ? 'Oui' : 'Non'}</strong>
                        {trialInfo ? ` (${trialInfo.label})` : ''}
                        {m.phoneChangedCount > 0
                          ? ` · Tél. modifié ${m.phoneChangedCount}×`
                          : ''}
                      </p>
                    </div>

                    {isCloudAdmin && (
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {onUpdateMerchantPhone && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingPhoneId(
                                editingPhoneId === m.merchantId ? null : m.merchantId,
                              );
                              setNewPhone(m.phoneDisplay || '');
                              setPhoneReason('');
                            }}
                            className="px-3 py-1.5 rounded-lg border border-[#25476B] bg-[#102438] text-xs text-[#C6DAEE] hover:border-[#087E83] inline-flex items-center gap-1.5"
                          >
                            <Phone className="w-3.5 h-3.5" />
                            <span>Changer n°</span>
                          </button>
                        )}
                        {onToggleMerchantDuplicateFlag && (
                          <button
                            type="button"
                            disabled={Boolean(busyKey)}
                            onClick={() =>
                              void runAction(
                                `${m.merchantId}:flag`,
                                () =>
                                  onToggleMerchantDuplicateFlag(
                                    m.merchantId,
                                    !m.duplicateFlagged,
                                    m.duplicateFlagged
                                      ? 'Vérification effectuée par Admin.'
                                      : 'Dossier signalé à vérifier (possible doublon).',
                                  ),
                                m.duplicateFlagged
                                  ? 'Signalement doublon levé.'
                                  : 'Dossier signalé à vérifier.',
                              )
                            }
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 border ${
                              m.duplicateFlagged
                                ? 'border-[#218653] bg-[#134E32] text-[#A7F3D0]'
                                : 'border-[#D97706] bg-[#452809] text-[#FDE68A]'
                            }`}
                          >
                            <Flag className="w-3.5 h-3.5" />
                            <span>{m.duplicateFlagged ? 'Lever alerte' : 'Signaler doublon'}</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {editingPhoneId === m.merchantId && onUpdateMerchantPhone && (
                    <div className="pt-2 border-t border-[#25476B] flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        placeholder="Nouveau n° BF (8 chiffres)"
                        value={newPhone}
                        onChange={(e) => setNewPhone(e.target.value)}
                        className="w-full sm:w-44 min-h-[36px] px-3 py-1.5 rounded-lg border border-[#25476B] bg-[#102438] text-xs text-white font-mono"
                      />
                      <input
                        type="text"
                        placeholder="Motif du changement (min. 5 car.)"
                        value={phoneReason}
                        onChange={(e) => setPhoneReason(e.target.value)}
                        className="flex-1 min-h-[36px] px-3 py-1.5 rounded-lg border border-[#25476B] bg-[#102438] text-xs text-white placeholder-[#9DB4CA]"
                      />
                      <button
                        type="button"
                        disabled={Boolean(busyKey)}
                        onClick={() =>
                          void runAction(
                            `${m.merchantId}:phone`,
                            async () => {
                              await onUpdateMerchantPhone(m.merchantId, newPhone, phoneReason);
                              setEditingPhoneId(null);
                            },
                            'Numéro de téléphone mis à jour avec historique.',
                          )
                        }
                        className="min-h-[36px] px-3.5 py-1.5 rounded-lg bg-[#087E83] text-white text-xs font-semibold shrink-0 disabled:opacity-50"
                      >
                        Enregistrer
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Historique des abonnements (subscriptions) */}
      <section className="rounded-2xl border border-[#25476B] bg-[#102438] p-4 sm:p-5 space-y-3">
        <h2 className="text-base font-display font-bold text-white flex items-center gap-2">
          <History className="w-4 h-4 text-[#22D3EE]" />
          <span>Historique des abonnements ({subscriptions.length})</span>
        </h2>
        {subscriptions.length === 0 ? (
          <p className="text-xs text-[#C6DAEE]">Aucun abonnement enregistré dans le grand livre.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-[#25476B] text-[#9DB4CA]">
                  <th className="py-2 pr-3 font-semibold">ID</th>
                  <th className="py-2 pr-3 font-semibold">Commerçant</th>
                  <th className="py-2 pr-3 font-semibold">Formule</th>
                  <th className="py-2 pr-3 font-semibold">Origine</th>
                  <th className="py-2 pr-3 font-semibold">Période</th>
                  <th className="py-2 font-semibold">Statut</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#25476B]/60">
                {subscriptions.slice(0, 50).map((s) => (
                  <tr key={s.subscriptionId} className="text-[#DCE6F2]">
                    <td className="py-2 pr-3 font-mono">{s.subscriptionId}</td>
                    <td className="py-2 pr-3 font-mono">{s.merchantId}</td>
                    <td className="py-2 pr-3 font-semibold text-white">{s.planName}</td>
                    <td className="py-2 pr-3">{s.sourceTrialId ? 'Essai 48 h' : 'Paiement'}</td>
                    <td className="py-2 pr-3 font-mono whitespace-nowrap">
                      {formatDateTimeFr(s.startDate)} → {formatDateTimeFr(s.expirationDate)}
                    </td>
                    <td className="py-2 font-semibold">{s.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
