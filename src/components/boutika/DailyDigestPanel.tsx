import React, { useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  AlertTriangle,
  BellRing,
  Check,
  Cloud,
  Copy,
  Download,
  Info,
  MessageCircle,
  Play,
  RefreshCw,
  RotateCcw,
  Smartphone,
  Sparkles,
  Upload,
} from 'lucide-react';
import {
  BoutikaExpense,
  BoutikaProduct,
  BoutikaSale,
  BoutiqueProfile,
  DigestLogEntry,
  DigestLogStatus,
} from '../../types/boutika';
import { APP_VERSION, isUpdateAvailable, sanitizeUpdateUrl } from '../../utils/appVersion';
import type { BlankShopInput, ParseBackupResult } from '../../utils/backup';
import { computeBilan, DateKey } from '../../utils/bilan';
import { DailyDigestSettings, digestPeriods, isValidTime } from '../../utils/digestSchedule';
import { parseChromeMajor } from '../../utils/webviewCompat';
import { buildWhatsAppLink, formatBilanMessage, normalizeBfPhone } from '../../utils/whatsapp';
import { useDelayedValidation } from '../../hooks/useDelayedValidation';
import { ValidationSpinner } from './ValidationSpinner';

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
  isCloudMode?: boolean;
  cloudUserEmail?: string | null;
  onBackupLocalShopToCloud?: () => Promise<{ ok: boolean; text: string }>;
  latestAppVersion?: string;
  apkDownloadUrl?: string;
  onStartBlankShop?: (input: Omit<BlankShopInput, 'today'>) => void;
  onExportBackup?: () => void;
  onRestoreBackup?: (rawJson: string) => ParseBackupResult;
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
  isCloudMode = false,
  cloudUserEmail = null,
  onBackupLocalShopToCloud,
  latestAppVersion,
  apkDownloadUrl,
  onStartBlankShop,
  onExportBackup,
  onRestoreBackup,
}) => {
  const [previewOpen, setPreviewOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [blankFormOpen, setBlankFormOpen] = useState(false);
  const [blankName, setBlankName] = useState('');
  const [blankOwner, setBlankOwner] = useState('');
  const [blankPhone, setBlankPhone] = useState('+226 ');
  const [blankCity, setBlankCity] = useState('Ouahigouya');
  const [backupFeedback, setBackupFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const { isPending, isPendingKey, runDelayed, runWithMinDelay } = useDelayedValidation();
  const cloudBackupBusy = isPendingKey('cloud-backup');
  const restoreInputRef = useRef<HTMLInputElement | null>(null);
  const safeApkUrl = sanitizeUpdateUrl(apkDownloadUrl);
  const updateAvailable = isUpdateAvailable(APP_VERSION, latestAppVersion) && safeApkUrl !== null;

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
      isDemo: !isCloudMode,
    });
    const whatsappUrl = buildWhatsAppLink(settings.recipientPhone, message);
    const periodsLabel = periods
      .map((p) => (p.kind === 'day' ? 'Jour' : p.kind === 'month' ? 'Mois' : 'Année'))
      .join(' + ');
    return { message, whatsappUrl, periodsLabel };
  }, [sales, expenses, products, boutique.id, boutique.name, today, settings, isCloudMode]);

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
                Préparation automatique du bilan à l’heure choisie avec ouverture en un clic dans WhatsApp.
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
            {isCloudMode
              ? `Sauvegarde automatique Cloud active sur ${cloudUserEmail || 'Google'}. À l’heure réglée, votre bilan est prêt et s’ouvre dans WhatsApp pour envoi.`
              : 'Le bilan est préparé automatiquement à l’heure choisie puis ouvert dans WhatsApp pour envoi.'}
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

      {onExportBackup && (
        <section
          className="rounded-2xl border p-5 space-y-4"
          style={{ backgroundColor: '#FFFFFF', borderColor: '#CBD5E1' }}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <h2 className="text-sm font-display font-bold" style={{ color: '#080E1E' }}>
                Sauvegarde Cloud &amp; fichier (.json) — Protection panne / vol
              </h2>
              <p className="text-xs" style={{ color: '#475569' }}>
                {isCloudMode
                  ? `Synchronisé dans le Cloud (${cloudUserEmail || 'Google'}). En cas de vol ou panne, connectez votre compte sur un nouveau téléphone pour tout retrouver.`
                  : 'Mode local téléphone : exportez un fichier de secours (.json) ou envoyez votre boutique vers le Cloud pour éviter toute perte si le téléphone casse ou est volé.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {!isCloudMode && onBackupLocalShopToCloud && (
                <button
                  type="button"
                  disabled={isPending}
                  onClick={() => {
                    void runWithMinDelay('cloud-backup', async () => {
                      const res = await onBackupLocalShopToCloud();
                      setBackupFeedback(res);
                    });
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] text-xs font-semibold rounded-xl disabled:opacity-75"
                  style={{ backgroundColor: '#059669', color: '#FFFFFF' }}
                >
                  {cloudBackupBusy ? (
                    <>
                      <ValidationSpinner size="sm" />
                      <span>Vérification &amp; envoi Cloud…</span>
                    </>
                  ) : (
                    <>
                      <Cloud className="w-4 h-4" />
                      <span>Sauvegarder dans le Cloud</span>
                    </>
                  )}
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  onExportBackup();
                  setBackupFeedback({
                    ok: true,
                    text: 'Sauvegarde JSON générée et téléchargée sur l’appareil.',
                  });
                }}
                className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] text-xs font-semibold rounded-xl"
                style={{ backgroundColor: '#1D4ED8', color: '#FFFFFF' }}
              >
                <Download className="w-4 h-4" />
                <span>Exporter sauvegarde (.json)</span>
              </button>

              {!isCloudMode && onRestoreBackup && (
                <>
                  <input
                    ref={restoreInputRef}
                    type="file"
                    accept="application/json,.json"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      const reader = new FileReader();
                      reader.onload = () => {
                        const raw = typeof reader.result === 'string' ? reader.result : '';
                        const res = onRestoreBackup(raw);
                        setBackupFeedback(
                          res.ok
                            ? {
                                ok: true,
                                text: `Sauvegarde restaurée : ${res.backup.data.boutique.name} (${res.backup.data.products.length} produits, ${res.backup.data.sales.length} ventes).`,
                              }
                            : { ok: false, text: res.error },
                        );
                      };
                      reader.readAsText(file);
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => restoreInputRef.current?.click()}
                    className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] text-xs font-semibold rounded-xl border"
                    style={{
                      backgroundColor: '#F8FAFC',
                      color: '#080E1E',
                      borderColor: '#CBD5E1',
                    }}
                  >
                    <Upload className="w-4 h-4" />
                    <span>Restaurer un fichier</span>
                  </button>
                </>
              )}
            </div>
          </div>
          {backupFeedback && (
            <div
              className="rounded-xl border px-3.5 py-2.5 text-xs font-medium"
              style={
                backupFeedback.ok
                  ? { backgroundColor: '#ECFDF5', borderColor: '#10B981', color: '#065F46' }
                  : { backgroundColor: '#FEF2F2', borderColor: '#EF4444', color: '#991B1B' }
              }
            >
              {backupFeedback.text}
            </div>
          )}
        </section>
      )}

      {!isCloudMode && (
        <section
          className="rounded-2xl border p-5 space-y-4"
          style={{ backgroundColor: '#FFFFFF', borderColor: '#FECACA' }}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <h2 className="text-sm font-display font-bold" style={{ color: '#080E1E' }}>
                Données locales : boutique vierge ou remise à zéro démo
              </h2>
              <p className="text-xs" style={{ color: '#475569' }}>
                Pour démarrer le test réel d’une boutique (0 produit, 0 vente) sans fausses données, choisissez « Nouvelle boutique vierge ».
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {onStartBlankShop && !blankFormOpen && (
                <button
                  type="button"
                  onClick={() => {
                    setBlankFormOpen(true);
                    setConfirmReset(false);
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] text-xs font-semibold rounded-xl border"
                  style={{
                    backgroundColor: '#EFF6FF',
                    color: '#1D4ED8',
                    borderColor: '#93C5FD',
                  }}
                >
                  <Sparkles className="w-4 h-4" />
                  <span>Nouvelle boutique vierge</span>
                </button>
              )}

              {!confirmReset ? (
                <button
                  type="button"
                  onClick={() => {
                    setConfirmReset(true);
                    setBlankFormOpen(false);
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-xl shrink-0"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Réinitialiser la démo</span>
                </button>
              ) : (
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={() =>
                      runDelayed('reset-demo', () => {
                        onResetDemo();
                        setConfirmReset(false);
                        setPreviewOpen(false);
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-semibold text-white bg-red-600 hover:bg-red-700 disabled:opacity-75 rounded-lg"
                  >
                    {isPendingKey('reset-demo') ? (
                      <>
                        <ValidationSpinner size="xs" />
                        <span>Réinitialisation…</span>
                      </>
                    ) : (
                      <span>Confirmer la remise à zéro</span>
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={() => setConfirmReset(false)}
                    className="px-3.5 py-2 min-h-[40px] text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded-lg"
                  >
                    Annuler
                  </button>
                </div>
              )}
            </div>
          </div>

          {blankFormOpen && onStartBlankShop && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (isPending) return;
                const input = {
                  name: blankName,
                  ownerName: blankOwner,
                  phone: blankPhone,
                  city: blankCity,
                };
                runDelayed('blank-shop', () => {
                  onStartBlankShop(input);
                  setBlankFormOpen(false);
                  setBlankName('');
                  setBlankOwner('');
                  setBlankPhone('+226 ');
                  setPreviewOpen(false);
                  setBackupFeedback({
                    ok: true,
                    text: 'Nouvelle boutique vierge initialisée (0 produit, 0 vente).',
                  });
                });
              }}
              className="rounded-xl border p-4 space-y-3"
              style={{ backgroundColor: '#F8FAFC', borderColor: '#CBD5E1' }}
            >
              <p className="text-xs font-semibold" style={{ color: '#080E1E' }}>
                Créer une boutique vierge (efface les fausses données de démonstration sur cet appareil)
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  required
                  value={blankName}
                  onChange={(e) => setBlankName(e.target.value)}
                  placeholder="Nom de la boutique test *"
                  className="px-3 py-2 text-sm rounded-lg border border-[#CBD5E1] bg-white text-[#080E1E]"
                />
                <input
                  type="text"
                  required
                  value={blankOwner}
                  onChange={(e) => setBlankOwner(e.target.value)}
                  placeholder="Nom du commerçant *"
                  className="px-3 py-2 text-sm rounded-lg border border-[#CBD5E1] bg-white text-[#080E1E]"
                />
                <input
                  type="text"
                  value={blankPhone}
                  onChange={(e) => setBlankPhone(e.target.value)}
                  placeholder="Téléphone (+226 ...)"
                  className="px-3 py-2 text-sm font-mono rounded-lg border border-[#CBD5E1] bg-white text-[#080E1E]"
                />
                <input
                  type="text"
                  value={blankCity}
                  onChange={(e) => setBlankCity(e.target.value)}
                  placeholder="Ville"
                  className="px-3 py-2 text-sm rounded-lg border border-[#CBD5E1] bg-white text-[#080E1E]"
                />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="submit"
                  disabled={isPending}
                  className="inline-flex items-center gap-2 px-4 py-2 min-h-[40px] text-xs font-semibold rounded-lg disabled:opacity-75"
                  style={{ backgroundColor: '#1D4ED8', color: '#FFFFFF' }}
                >
                  {isPendingKey('blank-shop') ? (
                    <>
                      <ValidationSpinner size="xs" />
                      <span>Vérification &amp; création…</span>
                    </>
                  ) : (
                    <span>Démarrer avec 0 produit / 0 vente</span>
                  )}
                </button>
                <button
                  type="button"
                  disabled={isPending}
                  onClick={() => setBlankFormOpen(false)}
                  className="px-4 py-2 min-h-[40px] text-xs font-medium rounded-lg border disabled:opacity-50"
                  style={{ backgroundColor: '#FFFFFF', color: '#334155', borderColor: '#CBD5E1' }}
                >
                  Annuler
                </button>
              </div>
            </form>
          )}
        </section>
      )}

      <section
        className="rounded-2xl border p-5 space-y-3"
        style={{ backgroundColor: '#FFFFFF', borderColor: '#E2E8F0' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Smartphone className="w-5 h-5 shrink-0" style={{ color: '#1D4ED8' }} />
            <h2 className="text-sm font-display font-bold" style={{ color: '#080E1E' }}>
              À propos &amp; Mise à jour de l&apos;application
            </h2>
          </div>

          <span
            className="text-xs font-semibold px-2.5 py-1 rounded-lg border"
            style={
              updateAvailable
                ? { backgroundColor: '#FEF3C7', borderColor: '#F59E0B', color: '#92400E' }
                : { backgroundColor: '#ECFDF5', borderColor: '#10B981', color: '#065F46' }
            }
          >
            {updateAvailable ? `Mise à jour v${latestAppVersion} disponible` : 'Application à jour'}
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div
            className="rounded-xl border px-3.5 py-2.5"
            style={{ backgroundColor: '#F8FAFC', borderColor: '#E2E8F0', color: '#080E1E' }}
          >
            <span style={{ color: '#475569' }}>Version installée : </span>
            <strong className="font-mono">v{APP_VERSION}</strong>
            {latestAppVersion && (
              <span className="ml-1.5" style={{ color: '#64748B' }}>
                (dernière : v{latestAppVersion})
              </span>
            )}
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

        <div className="flex flex-wrap items-center gap-2">
          {updateAvailable && safeApkUrl ? (
            <a
              href={safeApkUrl}
              target={Capacitor.isNativePlatform() ? undefined : '_blank'}
              rel={Capacitor.isNativePlatform() ? undefined : 'noopener noreferrer'}
              className="inline-flex items-center gap-2 px-4 py-2 min-h-[40px] text-xs font-semibold rounded-lg"
              style={{ backgroundColor: '#1D4ED8', color: '#FFFFFF' }}
            >
              <Download className="w-4 h-4" />
              <span>Télécharger la mise à jour (v{latestAppVersion})</span>
            </a>
          ) : (
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-2 px-3.5 py-2 min-h-[40px] text-xs font-semibold rounded-lg border"
              style={{ backgroundColor: '#F8FAFC', borderColor: '#CBD5E1', color: '#080E1E' }}
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Vérifier / actualiser l&apos;application</span>
            </button>
          )}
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
