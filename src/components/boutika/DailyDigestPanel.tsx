import React, { useMemo, useState } from 'react';
import { AlertTriangle, BellRing, Check, Copy, Info, MessageCircle, Play, RotateCcw, Smartphone } from 'lucide-react';
import {
  BoutikaExpense,
  BoutikaProduct,
  BoutikaSale,
  BoutiqueProfile,
  DigestLogEntry,
  DigestLogStatus,
} from '../../types/boutika';
import { computeBilan, DateKey } from '../../utils/bilan';
import { DailyDigestSettings, digestPeriods, isValidTime } from '../../utils/digestSchedule';
import { parseChromeMajor } from '../../utils/webviewCompat';
import { buildWhatsAppLink, formatBilanMessage, normalizeBfPhone } from '../../utils/whatsapp';

const DEMO_APP_VERSION = '1.0 (Démo)';

interface Props {
  boutique: BoutiqueProfile;
  products: BoutikaProduct[];
  sales: BoutikaSale[];
  expenses: BoutikaExpense[];
  today: DateKey;
  settings: DailyDigestSettings;
  digestLogs: DigestLogEntry[];
  onChangeSettings: (next: DailyDigestSettings) => void;
  onRecordDigestAction: (params: {
    dateKey: DateKey;
    recipientPhone: string;
    periodsLabel: string;
    message: string;
    status: DigestLogStatus;
  }) => void;
  onResetDemo: () => void;
}

export const DailyDigestPanel: React.FC<Props> = ({
  boutique,
  products,
  sales,
  expenses,
  today,
  settings,
  digestLogs,
  onChangeSettings,
  onRecordDigestAction,
  onResetDemo,
}) => {
  const [previewOpen, setPreviewOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  const phoneNormalized = normalizeBfPhone(settings.recipientPhone);
  const phoneValid = phoneNormalized !== null;
  const timeValid = isValidTime(settings.time);
  const chromeMajor = useMemo(
    () => parseChromeMajor(typeof navigator !== 'undefined' ? navigator.userAgent : ''),
    [],
  );

  const previewData = useMemo(() => {
    const scopedSales = sales.filter((s) => s.boutiqueId === boutique.id);
    const scopedExpenses = expenses.filter((e) => e.boutiqueId === boutique.id);
    const scopedProducts = products.filter((p) => p.boutiqueId === boutique.id);
    const periods = digestPeriods(today, settings);
    const reports = periods.map((p) =>
      computeBilan(p, {
        sales: scopedSales,
        expenses: scopedExpenses,
        products: scopedProducts,
      }),
    );
    const message = formatBilanMessage(reports, {
      boutiqueName: boutique.name,
      isDemo: true,
    });
    const whatsappUrl = buildWhatsAppLink(settings.recipientPhone, message);
    const periodsLabel = periods
      .map((p) => (p.kind === 'day' ? 'Jour' : p.kind === 'month' ? 'Mois' : 'Année'))
      .join(' + ');
    return { message, whatsappUrl, periodsLabel };
  }, [sales, expenses, products, boutique.id, boutique.name, today, settings]);

  const handleTestNow = () => {
    setPreviewOpen(true);
    onRecordDigestAction({
      dateKey: today,
      recipientPhone: settings.recipientPhone,
      periodsLabel: previewData.periodsLabel,
      message: previewData.message,
      status: 'Aperçu',
    });
  };

  const handleCopyPreview = async () => {
    try {
      await navigator.clipboard.writeText(previewData.message);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard indisponible
    }
  };

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-4">
          <div className="flex items-center gap-2.5">
            <BellRing className="w-5 h-5 text-emerald-600 shrink-0" />
            <div>
              <h2 className="text-base font-display font-bold text-[#080E1E]">
                Bilan automatique WhatsApp
              </h2>
              <p className="text-xs text-slate-500">
                Préparation automatique du bilan à l’heure choisie (aperçu et simulation en mode démo).
              </p>
            </div>
          </div>

          <label className="inline-flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={settings.enabled}
              onChange={(e) => onChangeSettings({ ...settings, enabled: e.target.checked })}
              className="w-4 h-4 accent-emerald-600"
            />
            <span className="text-xs font-semibold text-[#080E1E]">
              {settings.enabled ? 'Activé' : 'Désactivé'}
            </span>
          </label>
        </div>

        <div className="rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2.5 flex items-start gap-2 text-xs text-blue-950">
          <Info className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
          <p>
            L'envoi automatique réel arrivera avec la version complète. Dans cette démo, le bilan
            est préparé localement puis ouvert dans WhatsApp pour envoi manuel.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="digest-time" className="block text-xs font-medium text-slate-700 mb-1">
              Heure quotidienne du bilan
            </label>
            <input
              id="digest-time"
              type="time"
              value={settings.time}
              onChange={(e) => onChangeSettings({ ...settings, time: e.target.value })}
              className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300"
            />
            {!timeValid && (
              <p className="text-xs text-red-600 mt-1">Indiquez une heure valide (HH:MM).</p>
            )}
          </div>

          <div>
            <label htmlFor="digest-phone" className="block text-xs font-medium text-slate-700 mb-1">
              Numéro WhatsApp du destinataire
            </label>
            <input
              id="digest-phone"
              type="text"
              value={settings.recipientPhone}
              onChange={(e) => onChangeSettings({ ...settings, recipientPhone: e.target.value })}
              placeholder="+226 70 12 34 56"
              className={`w-full px-3 py-2 text-sm font-mono rounded-lg border ${
                phoneValid ? 'border-slate-300' : 'border-red-400 bg-red-50/40'
              }`}
            />
            {!phoneValid && (
              <p className="text-xs text-red-600 mt-1">
                Numéro burkinabè invalide : utilisez 8 chiffres (ex. +226 70 12 34 56 ou 70123456).
              </p>
            )}
          </div>
        </div>

        <div className="space-y-2">
          <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.appendMonthEnd}
              onChange={(e) => onChangeSettings({ ...settings, appendMonthEnd: e.target.checked })}
              className="w-4 h-4 accent-blue-600"
            />
            <span>Ajouter le bilan du mois le dernier jour du mois</span>
          </label>
          <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.appendYearEnd}
              onChange={(e) => onChangeSettings({ ...settings, appendYearEnd: e.target.checked })}
              className="w-4 h-4 accent-blue-600"
            />
            <span>Ajouter le bilan de l'année le 31 décembre</span>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleTestNow}
            className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] text-xs sm:text-sm font-semibold text-white bg-[#080E1E] hover:bg-slate-800 rounded-xl"
          >
            <Play className="w-4 h-4 text-amber-400" />
            <span>Tester maintenant</span>
          </button>
        </div>

        {previewOpen && (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold text-[#080E1E]">
                Aperçu du bilan ({previewData.periodsLabel})
              </p>
              <span className="text-[11px] font-mono text-slate-500">
                {previewData.message.length} / 1500 car.
              </span>
            </div>
            <pre className="whitespace-pre-wrap text-xs text-slate-800 font-sans leading-relaxed bg-white border border-slate-200 rounded-lg p-3">
              {previewData.message}
            </pre>
            <div className="flex flex-wrap items-center gap-2">
              {previewData.whatsappUrl ? (
                <a
                  href={previewData.whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() =>
                    onRecordDigestAction({
                      dateKey: today,
                      recipientPhone: settings.recipientPhone,
                      periodsLabel: previewData.periodsLabel,
                      message: previewData.message,
                      status: 'Ouvert dans WhatsApp (envoi manuel)',
                    })
                  }
                  className="inline-flex items-center gap-2 px-4 py-2 min-h-[40px] text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg"
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>Ouvrir dans WhatsApp</span>
                </a>
              ) : (
                <span className="text-xs text-red-600 font-medium">
                  Corrigez le numéro WhatsApp ci-dessus pour ouvrir dans WhatsApp.
                </span>
              )}

              <button
                type="button"
                onClick={() => void handleCopyPreview()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-semibold text-[#080E1E] bg-white border border-slate-300 rounded-lg hover:bg-slate-100"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Copié' : 'Copier'}</span>
              </button>
            </div>
          </div>
        )}

        <div className="space-y-2 pt-2 border-t border-slate-100">
          <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
            Journal des envois (10 derniers)
          </h3>
          {digestLogs.length === 0 ? (
            <p className="text-xs text-slate-500">Aucun déclenchement enregistré pour le moment.</p>
          ) : (
            <div className="divide-y divide-slate-100 text-xs">
              {digestLogs.slice(0, 10).map((entry) => (
                <div
                  key={entry.id}
                  className="py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-1"
                >
                  <div>
                    <p className="font-medium text-[#080E1E]">
                      {entry.periodsLabel} · {entry.recipientPhone}
                    </p>
                    <p className="text-[11px] text-slate-500 font-mono">{entry.triggeredAt}</p>
                  </div>
                  <span className="text-[11px] font-semibold text-slate-700">{entry.status}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      <section className="rounded-2xl border border-red-200 bg-white p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-sm font-display font-bold text-[#080E1E]">
            Réinitialiser la démonstration
          </h2>
          <p className="text-xs text-slate-500">
            Efface les modifications enregistrées localement sur cet appareil et restaure les données de départ.
          </p>
        </div>

        {!confirmReset ? (
          <button
            type="button"
            onClick={() => setConfirmReset(true)}
            className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-xl shrink-0"
          >
            <RotateCcw className="w-4 h-4" />
            <span>Réinitialiser la démo</span>
          </button>
        ) : (
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                onResetDemo();
                setConfirmReset(false);
                setPreviewOpen(false);
              }}
              className="px-3.5 py-2 min-h-[40px] text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg"
            >
              Confirmer la remise à zéro
            </button>
            <button
              type="button"
              onClick={() => setConfirmReset(false)}
              className="px-3.5 py-2 min-h-[40px] text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
            >
              Annuler
            </button>
          </div>
        )}
      </section>

      <section
        className="rounded-2xl border p-5 space-y-3"
        style={{ backgroundColor: '#FFFFFF', borderColor: '#E2E8F0' }}
      >
        <div className="flex items-center gap-2.5">
          <Smartphone className="w-5 h-5 shrink-0" style={{ color: '#1D4ED8' }} />
          <h2 className="text-sm font-display font-bold" style={{ color: '#080E1E' }}>
            À propos de la démo
          </h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div
            className="rounded-xl border px-3.5 py-2.5"
            style={{ backgroundColor: '#F8FAFC', borderColor: '#E2E8F0', color: '#080E1E' }}
          >
            <span style={{ color: '#475569' }}>Version de l&apos;application : </span>
            <strong className="font-mono">{DEMO_APP_VERSION}</strong>
          </div>
          <div
            className="rounded-xl border px-3.5 py-2.5"
            style={{ backgroundColor: '#F8FAFC', borderColor: '#E2E8F0', color: '#080E1E' }}
          >
            <span>Moteur d&apos;affichage Chrome/WebView : </span>
            <strong className="font-mono">
              {chromeMajor !== null ? `version ${chromeMajor}` : 'non détecté'}
            </strong>
          </div>
        </div>
        {chromeMajor !== null && chromeMajor < 100 && (
          <div
            className="rounded-xl border px-3.5 py-2.5 flex items-start gap-2 text-xs font-medium"
            style={{ backgroundColor: '#FFFBEB', borderColor: '#F59E0B', color: '#78350F' }}
          >
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" style={{ color: '#B45309' }} />
            <p>
              Votre système est ancien : certaines couleurs peuvent mal s&apos;afficher. Mettez à jour Android System WebView.
            </p>
          </div>
        )}
      </section>
    </div>
  );
};
