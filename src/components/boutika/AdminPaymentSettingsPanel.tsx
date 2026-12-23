import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  History,
  Lock,
  Phone,
  Save,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import type {
  MobileMoneyOperatorConfig,
  PaymentSettingsHistoryEntry,
  PaymentSettingsRecord,
} from '../../types/boutika';
import {
  areBothOperatorsConfigured,
  createEmptyPaymentSettings,
  validateBfMobileMoneyNumber,
} from '../../utils/billingStateMachine';
import { formatAuthErrorFr } from '../../services/boutikaCloud';
import { ValidationSpinner } from './ValidationSpinner';

interface Props {
  paymentSettings: PaymentSettingsRecord | null;
  history: PaymentSettingsHistoryEntry[];
  loadError?: string | null;
  isCloudAdmin: boolean;
  onSavePaymentSettings: (draft: {
    orangeMoney: MobileMoneyOperatorConfig;
    moovMoney: MobileMoneyOperatorConfig;
    instructions: string;
    paymentSystemEnabled: boolean;
  }) => Promise<void>;
}

function formatHistoryDate(iso?: string): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (!Number.isFinite(dt.getTime())) return iso;
  return new Intl.DateTimeFormat('fr-FR', {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(dt);
}

export const AdminPaymentSettingsPanel: React.FC<Props> = ({
  paymentSettings,
  history,
  loadError = null,
  isCloudAdmin,
  onSavePaymentSettings,
}) => {
  const source = paymentSettings ?? createEmptyPaymentSettings();
  const [orange, setOrange] = useState<MobileMoneyOperatorConfig>(source.orangeMoney);
  const [moov, setMoov] = useState<MobileMoneyOperatorConfig>(source.moovMoney);
  const [instructions, setInstructions] = useState(source.instructions);
  const [enabled, setEnabled] = useState(source.paymentSystemEnabled);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);

  useEffect(() => {
    if (!dirty && paymentSettings) {
      setOrange(paymentSettings.orangeMoney);
      setMoov(paymentSettings.moovMoney);
      setInstructions(paymentSettings.instructions);
      setEnabled(paymentSettings.paymentSystemEnabled);
    }
  }, [paymentSettings, dirty]);

  const orangeCheck = useMemo(
    () => (orange.number.trim() ? validateBfMobileMoneyNumber(orange.number) : null),
    [orange.number],
  );
  const moovCheck = useMemo(
    () => (moov.number.trim() ? validateBfMobileMoneyNumber(moov.number) : null),
    [moov.number],
  );

  const readiness = useMemo(
    () => areBothOperatorsConfigured({ orangeMoney: orange, moovMoney: moov }),
    [orange, moov],
  );

  const savedReadiness = useMemo(
    () =>
      areBothOperatorsConfigured({
        orangeMoney: source.orangeMoney,
        moovMoney: source.moovMoney,
      }),
    [source.orangeMoney, source.moovMoney],
  );

  const markDirty = () => {
    setDirty(true);
    setErrorMsg(null);
    setSuccessMsg(null);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isCloudAdmin || saving) return;
    setErrorMsg(null);
    setSuccessMsg(null);

    if (orange.number.trim() && orangeCheck && !orangeCheck.ok) {
      setErrorMsg(`Orange Money BF : ${orangeCheck.error}`);
      return;
    }
    if (moov.number.trim() && moovCheck && !moovCheck.ok) {
      setErrorMsg(`Moov Money BF : ${moovCheck.error}`);
      return;
    }
    if (enabled && !readiness.ready) {
      setErrorMsg(
        `Les deux opérateurs doivent être configurés avant d’activer le système de paiement (manquant : ${readiness.missingOperators.join(', ')}).`,
      );
      return;
    }
    if (enabled && !orange.active && !moov.active) {
      setErrorMsg(
        'Activez au moins un opérateur (Orange Money BF ou Moov Money BF) pour accepter les paiements.',
      );
      return;
    }

    setSaving(true);
    try {
      await onSavePaymentSettings({
        orangeMoney: {
          number: orangeCheck?.ok ? orangeCheck.display : '',
          beneficiaryName: orange.beneficiaryName.trim(),
          active: Boolean(orangeCheck?.ok && orange.active),
        },
        moovMoney: {
          number: moovCheck?.ok ? moovCheck.display : '',
          beneficiaryName: moov.beneficiaryName.trim(),
          active: Boolean(moovCheck?.ok && moov.active),
        },
        instructions: instructions.trim(),
        paymentSystemEnabled: Boolean(enabled && readiness.ready && (orange.active || moov.active)),
      });
      setDirty(false);
      setSuccessMsg(
        'Configuration des paiements enregistrée et diffusée en toute sécurité aux commerçants.',
      );
    } catch (err) {
      setErrorMsg(formatAuthErrorFr(err));
    } finally {
      setSaving(false);
    }
  };

  const activeOrangeSaved = savedReadiness.ready && source.orangeMoney.active;
  const activeMoovSaved = savedReadiness.ready && source.moovMoney.active;
  const liveActive =
    savedReadiness.ready &&
    source.paymentSystemEnabled &&
    (activeOrangeSaved || activeMoovSaved);

  return (
    <section
      id="admin-payment-settings-section"
      className="rounded-xl border border-[#25476B] bg-[#17324D] p-5 space-y-5"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Smartphone className="w-4 h-4 text-[#7FD4D7]" />
            <h2 className="text-base sm:text-lg font-display font-bold text-white">
              Configuration des paiements
            </h2>
          </div>
          <p className="text-xs text-[#C6DAEE]">
            Renseignez vos deux numéros de réception Mobile Money Burkina Faso. Aucun numéro fictif
            n’est intégré dans l’application commerçant.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowHistory((v) => !v)}
          className="min-h-[38px] px-3 py-1.5 rounded-xl border border-[#25476B] bg-[#102438] hover:bg-[#1E4163] text-xs font-semibold text-[#C6DAEE] inline-flex items-center gap-1.5 shrink-0"
        >
          <History className="w-3.5 h-3.5 text-[#7FD4D7]" />
          <span>Historique ({history.length})</span>
        </button>
      </div>

      {/* Résumé clair des numéros actuellement actifs côté commerçant */}
      <div
        className={`rounded-xl border p-3.5 text-xs space-y-2 ${
          liveActive
            ? 'border-[#218653] bg-[#134E32] text-[#D1FAE5]'
            : 'border-[#B7791F] bg-[#452809] text-[#F3C87D]'
        }`}
      >
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span className="font-semibold inline-flex items-center gap-1.5">
            {liveActive ? (
              <ShieldCheck className="w-4 h-4 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            )}
            {liveActive
              ? 'Système de paiement actif — numéros affichés aux commerçants :'
              : 'Système de paiement inactif — configurez et activez les deux opérateurs BF avant ouverture.'}
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 font-mono">
          <div className="rounded-lg bg-black/20 px-3 py-2">
            <span className="text-[11px] opacity-80 block">Orange Money BF</span>
            <span className="font-semibold text-white">
              {activeOrangeSaved
                ? `${source.orangeMoney.number}${source.orangeMoney.beneficiaryName ? ` · ${source.orangeMoney.beneficiaryName}` : ''}`
                : 'Non actif'}
            </span>
          </div>
          <div className="rounded-lg bg-black/20 px-3 py-2">
            <span className="text-[11px] opacity-80 block">Moov Money BF</span>
            <span className="font-semibold text-white">
              {activeMoovSaved
                ? `${source.moovMoney.number}${source.moovMoney.beneficiaryName ? ` · ${source.moovMoney.beneficiaryName}` : ''}`
                : 'Non actif'}
            </span>
          </div>
        </div>
      </div>

      {loadError && (
        <div
          role="alert"
          className="rounded-xl border border-[#C34242] bg-[#4A1818] px-4 py-3 text-xs text-[#FAD4D4] inline-flex items-start gap-2 w-full"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>Impossible de lire la configuration des paiements depuis Firestore : {loadError}</span>
        </div>
      )}

      {!isCloudAdmin && (
        <div className="rounded-xl border border-[#C34242] bg-[#4A1818] px-4 py-3 text-xs text-[#FAD4D4] inline-flex items-center gap-2">
          <Lock className="w-4 h-4 shrink-0" />
          <span>Accès protégé : seule une session propriétaire Admin autorisée peut modifier ces numéros.</span>
        </div>
      )}

      <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* A. Orange Money BF */}
          <div className="rounded-xl border border-[#25476B] bg-[#102438] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Phone className="w-4 h-4 text-[#F3C87D]" />
                <h3 className="text-sm font-display font-bold text-white">A. Orange Money BF</h3>
              </div>
              <button
                type="button"
                disabled={!isCloudAdmin || !orangeCheck?.ok}
                onClick={() => {
                  setOrange((prev) => ({ ...prev, active: !prev.active }));
                  markDirty();
                }}
                className={`min-h-[32px] px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors disabled:opacity-50 ${
                  orange.active && orangeCheck?.ok
                    ? 'border-[#218653] bg-[#134E32] text-[#D1FAE5]'
                    : 'border-[#3E648B] bg-[#17324D] text-[#C6DAEE]'
                }`}
              >
                {orange.active && orangeCheck?.ok ? 'Actif' : 'Inactif'}
              </button>
            </div>

            <div>
              <label
                htmlFor="orange-money-number"
                className="block text-xs font-semibold text-[#7FD4D7] mb-1"
              >
                Numéro de réception (Burkina Faso)
              </label>
              <input
                id="orange-money-number"
                type="tel"
                inputMode="tel"
                disabled={!isCloudAdmin}
                value={orange.number}
                onChange={(e) => {
                  const val = e.target.value;
                  setOrange((prev) => ({
                    ...prev,
                    number: val,
                    active: val.trim() ? prev.active : false,
                  }));
                  markDirty();
                }}
                placeholder="+226 XX XX XX XX"
                className="w-full min-h-[42px] px-3 py-2 text-sm font-mono rounded-xl border border-[#25476B] bg-[#17324D] text-white placeholder-[#9DB4CA] focus:outline-none focus:border-[#087E83]"
              />
              {orangeCheck && !orangeCheck.ok && (
                <p className="text-xs text-[#FAD4D4] mt-1">{orangeCheck.error}</p>
              )}
              {orangeCheck?.ok && (
                <p className="text-xs text-[#72D6A3] mt-1 inline-flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Format validé : <span className="font-mono">{orangeCheck.display}</span>
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="orange-money-beneficiary"
                className="block text-xs font-semibold text-[#7FD4D7] mb-1"
              >
                Nom du bénéficiaire (facultatif)
              </label>
              <input
                id="orange-money-beneficiary"
                type="text"
                maxLength={120}
                disabled={!isCloudAdmin}
                value={orange.beneficiaryName}
                onChange={(e) => {
                  setOrange((prev) => ({ ...prev, beneficiaryName: e.target.value }));
                  markDirty();
                }}
                placeholder="Ex. Nom affiché lors du transfert"
                className="w-full min-h-[42px] px-3 py-2 text-sm rounded-xl border border-[#25476B] bg-[#17324D] text-white placeholder-[#9DB4CA] focus:outline-none focus:border-[#087E83]"
              />
            </div>
          </div>

          {/* B. Moov Money BF */}
          <div className="rounded-xl border border-[#25476B] bg-[#102438] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Phone className="w-4 h-4 text-[#7FD4D7]" />
                <h3 className="text-sm font-display font-bold text-white">B. Moov Money BF</h3>
              </div>
              <button
                type="button"
                disabled={!isCloudAdmin || !moovCheck?.ok}
                onClick={() => {
                  setMoov((prev) => ({ ...prev, active: !prev.active }));
                  markDirty();
                }}
                className={`min-h-[32px] px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors disabled:opacity-50 ${
                  moov.active && moovCheck?.ok
                    ? 'border-[#218653] bg-[#134E32] text-[#D1FAE5]'
                    : 'border-[#3E648B] bg-[#17324D] text-[#C6DAEE]'
                }`}
              >
                {moov.active && moovCheck?.ok ? 'Actif' : 'Inactif'}
              </button>
            </div>

            <div>
              <label
                htmlFor="moov-money-number"
                className="block text-xs font-semibold text-[#7FD4D7] mb-1"
              >
                Numéro de réception (Burkina Faso)
              </label>
              <input
                id="moov-money-number"
                type="tel"
                inputMode="tel"
                disabled={!isCloudAdmin}
                value={moov.number}
                onChange={(e) => {
                  const val = e.target.value;
                  setMoov((prev) => ({
                    ...prev,
                    number: val,
                    active: val.trim() ? prev.active : false,
                  }));
                  markDirty();
                }}
                placeholder="+226 XX XX XX XX"
                className="w-full min-h-[42px] px-3 py-2 text-sm font-mono rounded-xl border border-[#25476B] bg-[#17324D] text-white placeholder-[#9DB4CA] focus:outline-none focus:border-[#087E83]"
              />
              {moovCheck && !moovCheck.ok && (
                <p className="text-xs text-[#FAD4D4] mt-1">{moovCheck.error}</p>
              )}
              {moovCheck?.ok && (
                <p className="text-xs text-[#72D6A3] mt-1 inline-flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Format validé : <span className="font-mono">{moovCheck.display}</span>
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="moov-money-beneficiary"
                className="block text-xs font-semibold text-[#7FD4D7] mb-1"
              >
                Nom du bénéficiaire (facultatif)
              </label>
              <input
                id="moov-money-beneficiary"
                type="text"
                maxLength={120}
                disabled={!isCloudAdmin}
                value={moov.beneficiaryName}
                onChange={(e) => {
                  setMoov((prev) => ({ ...prev, beneficiaryName: e.target.value }));
                  markDirty();
                }}
                placeholder="Ex. Nom affiché lors du transfert"
                className="w-full min-h-[42px] px-3 py-2 text-sm rounded-xl border border-[#25476B] bg-[#17324D] text-white placeholder-[#9DB4CA] focus:outline-none focus:border-[#087E83]"
              />
            </div>
          </div>
        </div>

        <div>
          <label
            htmlFor="payment-instructions"
            className="block text-xs font-semibold text-[#7FD4D7] mb-1"
          >
            Instructions affichées aux commerçants (facultatif, max 500 car.)
          </label>
          <textarea
            id="payment-instructions"
            rows={2}
            maxLength={500}
            disabled={!isCloudAdmin}
            value={instructions}
            onChange={(e) => {
              setInstructions(e.target.value);
              markDirty();
            }}
            placeholder="Ex. Envoyez le montant exact puis saisissez la référence SMS reçue. Ne partagez jamais votre code PIN Mobile Money."
            className="w-full px-3 py-2 text-xs rounded-xl border border-[#25476B] bg-[#102438] text-white placeholder-[#9DB4CA] focus:outline-none focus:border-[#087E83]"
          />
        </div>

        <div className="rounded-xl border border-[#25476B] bg-[#102438] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <p className="text-xs font-semibold text-white">
              Activation globale du système de paiement
            </p>
            <p className="text-xs text-[#9DB4CA]">
              {readiness.ready
                ? 'Les deux opérateurs BF sont configurés. Vous pouvez ouvrir les paiements.'
                : `Configuration obligatoire incomplète : ${readiness.missingOperators.join(' et ')}.`}
            </p>
          </div>
          <button
            type="button"
            disabled={!isCloudAdmin || (!readiness.ready && !enabled)}
            onClick={() => {
              setEnabled((prev) => !prev);
              markDirty();
            }}
            className={`min-h-[40px] px-4 py-2 rounded-xl text-xs font-semibold border transition-colors shrink-0 disabled:opacity-50 ${
              enabled && readiness.ready
                ? 'border-[#218653] bg-[#218653] hover:bg-[#1B6E44] text-white'
                : 'border-[#3E648B] bg-[#17324D] text-[#C6DAEE]'
            }`}
          >
            {enabled && readiness.ready ? 'Paiements activés' : 'Paiements désactivés'}
          </button>
        </div>

        {errorMsg && (
          <div className="rounded-xl border border-[#C34242] bg-[#4A1818] px-4 py-3 text-xs text-[#FAD4D4]">
            {errorMsg}
          </div>
        )}
        {successMsg && (
          <div className="rounded-xl border border-[#218653] bg-[#134E32] px-4 py-3 text-xs text-[#D1FAE5]">
            {successMsg}
          </div>
        )}

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
          <p className="text-xs text-[#9DB4CA]">
            Dernière mise à jour :{' '}
            <span className="font-mono text-[#D5E1EC]">{formatHistoryDate(source.updatedAt)}</span>
          </p>
          <button
            type="submit"
            disabled={!isCloudAdmin || saving}
            className="min-h-[42px] px-5 py-2 rounded-xl bg-[#087E83] hover:bg-[#06686C] text-white text-xs font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60 transition-colors"
          >
            {saving ? (
              <>
                <ValidationSpinner size="xs" />
                <span>Enregistrement…</span>
              </>
            ) : (
              <>
                <Save className="w-4 h-4" />
                <span>Enregistrer la configuration</span>
              </>
            )}
          </button>
        </div>
      </form>

      {showHistory && (
        <div className="border-t border-[#25476B] pt-4 space-y-2">
          <h3 className="text-xs font-semibold text-[#7FD4D7]">
            Historique immuable des modifications
          </h3>
          {history.length === 0 ? (
            <p className="text-xs text-[#9DB4CA]">Aucune modification enregistrée pour le moment.</p>
          ) : (
            <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
              {history.map((entry) => (
                <div
                  key={entry.id}
                  className="rounded-xl border border-[#25476B] bg-[#102438] p-3 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="font-mono text-[#9DB4CA]">
                      {formatHistoryDate(entry.createdAt)}
                    </span>
                    <span className="text-[#7FD4D7] font-mono">{entry.changedByEmailMasked}</span>
                  </div>
                  <p className="text-[#D5E1EC]">{entry.changeSummary}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
