import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  AlertTriangle,
  BellOff,
  BellRing,
  Check,
  Cloud,
  Copy,
  Download,
  Eye,
  FileText,
  Info,
  MessageCircle,
  RefreshCw,
  RotateCcw,
  Share2,
  Smartphone,
  Sparkles,
  Upload,
} from 'lucide-react';
import {
  BoutikaClient,
  BoutikaExpense,
  BoutikaOrder,
  BoutikaProduct,
  BoutikaSale,
  BoutiqueProfile,
  DigestLogEntry,
  DigestLogStatus,
  StockMovement,
} from '../../types/boutika';
import { APP_VERSION, isUpdateAvailable, sanitizeUpdateUrl } from '../../utils/appVersion';
import type { BlankShopInput, ParseBackupResult } from '../../utils/backup';
import { computeBilan, DateKey } from '../../utils/bilan';
import { analyzeStockStatus, collectDailyActions } from '../../utils/boutiqueKnowledge';
import { summarizeClientDebts } from '../../utils/credits';
import {
  DailyDigestSettings,
  describeNextDigestSchedule,
  digestPeriods,
  isValidTime,
  shouldResetTriggerForTimeChange,
} from '../../utils/digestSchedule';
import { formatDailyActionsWhatsAppText } from '../../utils/pdfDailyActions';
import { downloadDailyActionsPdf, shareDailyActionsPdf } from '../../utils/pdfDownloadShare';
import type {
  NormalizedPermissionState,
  SyncScheduleOutcome,
} from '../../services/localDigestNotifications';
import { parseChromeMajor } from '../../utils/webviewCompat';
import { buildWhatsAppLink, formatBilanMessage, normalizeBfPhone } from '../../utils/whatsapp';
import { useDelayedValidation } from '../../hooks/useDelayedValidation';
import { ValidationSpinner } from './ValidationSpinner';
import { StatusBadge, TrustCallout } from './ui/TrustPrimitives';

interface Props {
  boutique: BoutiqueProfile;
  products: BoutikaProduct[];
  sales: BoutikaSale[];
  expenses: BoutikaExpense[];
  orders?: BoutikaOrder[];
  movements?: StockMovement[];
  clients?: BoutikaClient[];
  today: DateKey;
  settings: DailyDigestSettings;
  digestLogs: DigestLogEntry[];
  digestScheduleOutcome?: SyncScheduleOutcome | null;
  onChangeSettings: (next: DailyDigestSettings) => void;
  onRecordDigestAction: (params: {
    dateKey: DateKey;
    recipientPhone: string;
    periodsLabel: string;
    message: string;
    status: DigestLogStatus;
  }) => void;
  onSyncDigestSchedule?: (next?: DailyDigestSettings) => Promise<SyncScheduleOutcome>;
  onTestDigestNotification?: () => Promise<{
    ok: boolean;
    permission: NormalizedPermissionState;
    message: string;
  }>;
  onResetLocalShop: () => void;
  isCloudMode?: boolean;
  cloudUserEmail?: string | null;
  isOnline?: boolean;
  onBackupLocalShopToCloud?: () => Promise<{ ok: boolean; text: string }>;
  latestAppVersion?: string;
  apkDownloadUrl?: string;
  onStartAppUpdate?: () => void;
  onStartBlankShop?: (input: Omit<BlankShopInput, 'today'>) => void;
  onExportBackup?: () => void;
  onRestoreBackup?: (rawJson: string) => ParseBackupResult;
  hideLegacyBackupSection?: boolean;
  notificationPermission?: NormalizedPermissionState;
  onRequestNotificationPermission?: () => void;
}

export const DailyDigestPanel: React.FC<Props> = ({
  boutique,
  products,
  sales,
  expenses,
  orders = [],
  movements = [],
  clients = [],
  today,
  settings,
  digestLogs,
  digestScheduleOutcome,
  onChangeSettings,
  onRecordDigestAction,
  onSyncDigestSchedule,
  onTestDigestNotification,
  onResetLocalShop,
  isCloudMode = false,
  cloudUserEmail = null,
  isOnline = true,
  onBackupLocalShopToCloud,
  latestAppVersion,
  apkDownloadUrl,
  onStartAppUpdate,
  onStartBlankShop,
  onExportBackup,
  onRestoreBackup,
  hideLegacyBackupSection = false,
  notificationPermission = 'unsupported',
  onRequestNotificationPermission,
}) => {
  const [previewOpen, setPreviewOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [scheduleSavedMsg, setScheduleSavedMsg] = useState<string | null>(null);
  const [testNotifFeedback, setTestNotifFeedback] = useState<{ ok: boolean; text: string } | null>(
    null,
  );
  const [pdfFeedback, setPdfFeedback] = useState<string | null>(null);
  const [nowTick, setNowTick] = useState(() => new Date());
  const [confirmReset, setConfirmReset] = useState(false);
  const [blankFormOpen, setBlankFormOpen] = useState(false);
  const [blankName, setBlankName] = useState('');
  const [blankOwner, setBlankOwner] = useState('');
  const [blankPhone, setBlankPhone] = useState('+226 ');
  const [blankCity, setBlankCity] = useState('Ouahigouya');
  const [backupFeedback, setBackupFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const { isPending, isPendingKey, runDelayed, runWithMinDelay } = useDelayedValidation();
  const cloudBackupBusy = isPendingKey('cloud-backup');
  const testNotifBusy = isPendingKey('test-digest-notif');
  const restoreInputRef = useRef<HTMLInputElement | null>(null);
  const safeApkUrl = sanitizeUpdateUrl(apkDownloadUrl);
  const updateAvailable = isUpdateAvailable(APP_VERSION, latestAppVersion);

  useEffect(() => {
    const id = globalThis.setInterval(() => setNowTick(new Date()), 15_000);
    return () => {
      globalThis.clearInterval(id);
    };
  }, []);

  const phoneNormalized = normalizeBfPhone(settings.recipientPhone);
  const phoneValid = phoneNormalized !== null;
  const timeValid = isValidTime(settings.time);
  const scheduleStatus = useMemo(
    () => describeNextDigestSchedule(nowTick, settings),
    [nowTick, settings],
  );
  const localTimeZone = useMemo(() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Heure locale';
    } catch {
      return 'Heure locale';
    }
  }, []);
  const chromeMajor = useMemo(
    () => parseChromeMajor(typeof navigator !== 'undefined' ? navigator.userAgent : ''),
    [],
  );

  const previewData = useMemo(() => {
    const scopedSales = sales.filter((s) => s.boutiqueId === boutique.id);
    const scopedExpenses = expenses.filter((e) => e.boutiqueId === boutique.id);
    const scopedProducts = products.filter((p) => p.boutiqueId === boutique.id);
    const scopedOrders = orders.filter((o) => o.boutiqueId === boutique.id);
    const scopedMovements = movements.filter((m) => m.boutiqueId === boutique.id);
    const scopedClients = clients.filter((c) => c.boutiqueId === boutique.id);
    const periods = digestPeriods(today, settings);
    const reports = periods.map((p) =>
      computeBilan(p, {
        sales: scopedSales,
        expenses: scopedExpenses,
        products: scopedProducts,
      }),
    );
    const dayBilan =
      reports[0] ??
      computeBilan(
        { kind: 'day', date: today },
        { sales: scopedSales, expenses: scopedExpenses, products: scopedProducts },
      );
    const stockStatus = analyzeStockStatus(scopedProducts);
    const creditsSummary = summarizeClientDebts(scopedClients, scopedSales);
    const message = formatBilanMessage(reports, {
      boutiqueName: boutique.name,
      isLocalMode: !isCloudMode,
    });
    const dailyReport = collectDailyActions(today, {
      boutiqueName: boutique.name,
      sales: scopedSales,
      orders: scopedOrders,
      movements: scopedMovements,
      expenses: scopedExpenses,
    });
    const whatsappUrl = buildWhatsAppLink(settings.recipientPhone, message);
    const periodsLabel = periods
      .map((p) => (p.kind === 'day' ? 'Jour' : p.kind === 'month' ? 'Mois' : 'Année'))
      .join(' + ');
    return {
      message,
      dailyReport,
      dayBilan,
      stockSummary: {
        totalProductsCount: stockStatus.totalProductsCount,
        outOfStock: stockStatus.outOfStock.map((p) => ({ name: p.name, quantity: p.quantity })),
        lowStockOnly: stockStatus.lowStockOnly.map((p) => ({
          name: p.name,
          quantity: p.quantity,
          alertThreshold: p.alertThreshold,
        })),
      },
      creditsSummary,
      whatsappUrl,
      periodsLabel,
    };
  }, [
    sales,
    expenses,
    products,
    orders,
    movements,
    clients,
    boutique.id,
    boutique.name,
    today,
    settings,
    isCloudMode,
  ]);

  const offlineNoticeText = !isOnline
    ? isCloudMode
      ? 'MODE HORS LIGNE : bilan calculé sur les données locales en cache (peut différer si d’autres appareils ont saisi des ventes).'
      : 'MODE HORS LIGNE : bilan calculé uniquement à partir des données enregistrées localement sur cet appareil.'
    : undefined;

  const pdfCtx = {
    boutiqueName: boutique.name,
    ownerName: boutique.ownerName,
    city: boutique.city,
    whatsappPhone: settings.recipientPhone,
    generatedAtStamp: today,
    isLocalMode: !isCloudMode,
    bilan: previewData.dayBilan,
    stockSummary: previewData.stockSummary,
    creditsSummary: previewData.creditsSummary,
    dataStatusNotice: offlineNoticeText,
  };

  const handlePreviewNow = () => {
    setPreviewOpen(true);
    setPdfFeedback(null);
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

  const handleValidateSchedule = () => {
    if (isPending) return;
    setScheduleSavedMsg(null);
    setTestNotifFeedback(null);
    void runWithMinDelay('save-digest-schedule', async () => {
      const resetTrigger = shouldResetTriggerForTimeChange(new Date(), settings.time);
      const nextSettings: DailyDigestSettings = {
        ...settings,
        enabled: true,
        ...(resetTrigger
          ? { lastTriggeredDate: null, lastTriggeredSlot: null, lastTriggeredBoutiqueId: null }
          : {}),
      };
      onChangeSettings(nextSettings);

      if (onSyncDigestSchedule) {
        const outcome = await onSyncDigestSchedule(nextSettings);
        setScheduleSavedMsg(
          phoneValid && timeValid
            ? outcome.detail
            : `${outcome.detail} Attention : vérifiez le numéro WhatsApp (+226…) et l’heure.`,
        );
      } else {
        setScheduleSavedMsg(
          phoneValid && timeValid
            ? `Programmation validée à ${settings.time} (${localTimeZone}).`
            : 'Programmation enregistrée : vérifiez que l’heure et le numéro (+226…) sont valides.',
        );
      }
    });
  };

  const handleDisableSchedule = () => {
    if (isPending) return;
    setScheduleSavedMsg(null);
    setTestNotifFeedback(null);
    void runWithMinDelay('disable-digest-schedule', async () => {
      const nextSettings: DailyDigestSettings = {
        ...settings,
        enabled: false,
      };
      onChangeSettings(nextSettings);
      if (onSyncDigestSchedule) {
        const outcome = await onSyncDigestSchedule(nextSettings);
        setScheduleSavedMsg(outcome.detail);
      } else {
        setScheduleSavedMsg('Rappel quotidien désactivé.');
      }
    });
  };

  const handleTestNotification = () => {
    if (isPending) return;
    setTestNotifFeedback(null);
    if (!onTestDigestNotification) {
      handlePreviewNow();
      return;
    }
    void runWithMinDelay('test-digest-notif', async () => {
      const res = await onTestDigestNotification();
      setTestNotifFeedback({ ok: res.ok, text: res.message });
    });
  };

  const permissionBadge = (() => {
    if (notificationPermission === 'granted') {
      return { tone: 'success' as const, label: 'Accordée' };
    }
    if (notificationPermission === 'denied') {
      return { tone: 'danger' as const, label: 'Refusée' };
    }
    if (notificationPermission === 'default') {
      return { tone: 'warning' as const, label: 'À autoriser' };
    }
    return { tone: 'neutral' as const, label: 'Non supportée' };
  })();

  const scheduleBadge = (() => {
    if (!settings.enabled) {
      return { tone: 'neutral' as const, label: 'Désactivée' };
    }
    if (digestScheduleOutcome?.mode === 'android_native') {
      return { tone: 'success' as const, label: `Programmée Android (${settings.time})` };
    }
    if (digestScheduleOutcome?.mode === 'web_fallback') {
      return { tone: 'info' as const, label: 'Mode navigateur / PWA' };
    }
    if (digestScheduleOutcome?.mode === 'permission_denied') {
      return { tone: 'danger' as const, label: 'Permission requise' };
    }
    if (digestScheduleOutcome?.mode === 'error' || digestScheduleOutcome?.mode === 'invalid') {
      return { tone: 'danger' as const, label: 'Action requise' };
    }
    return { tone: 'info' as const, label: `Active (${settings.time})` };
  })();

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-[#E1E8EF] bg-white p-5 sm:p-6 shadow-xs space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E1E8EF] pb-4">
          <div className="flex items-center gap-2.5">
            <BellRing className="w-5 h-5 text-[#087E83] shrink-0" />
            <div>
              <h2 className="text-base font-display font-bold text-[#17324D]">
                Rappel quotidien gratuit &amp; PDF automatique (WhatsApp manuel)
              </h2>
              <p className="text-xs text-[#617282]">
                100 % gratuit et fonctionnel hors ligne : génère votre PDF à l’heure choisie, affiche une notification locale et vous laisse confirmer manuellement l’envoi dans WhatsApp.
              </p>
            </div>
          </div>

          <label className="inline-flex items-center gap-2 cursor-pointer select-none px-3 py-2 min-h-[44px] rounded-xl border border-[#E1E8EF] bg-[#F4F7FA]">
            <input
              type="checkbox"
              checked={settings.enabled}
              onChange={(e) => {
                const nextEnabled = e.target.checked;
                setScheduleSavedMsg(null);
                setTestNotifFeedback(null);
                const resetTrigger =
                  nextEnabled && shouldResetTriggerForTimeChange(new Date(), settings.time);
                const nextSettings: DailyDigestSettings = {
                  ...settings,
                  enabled: nextEnabled,
                  ...(resetTrigger
                    ? {
                        lastTriggeredDate: null,
                        lastTriggeredSlot: null,
                        lastTriggeredBoutiqueId: null,
                      }
                    : {}),
                };
                onChangeSettings(nextSettings);
                if (nextEnabled && onSyncDigestSchedule) {
                  void onSyncDigestSchedule(nextSettings);
                }
              }}
              className="w-4 h-4 accent-[#087E83]"
            />
            <span className="text-xs font-semibold text-[#17324D]">
              {settings.enabled ? 'Rappel activé' : 'Désactivé'}
            </span>
          </label>
        </div>

        {/* 4 indicateurs d'état demandés : Heure, Destinataire, Permissions, Programmation */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="rounded-xl border border-[#E1E8EF] bg-[#F4F7FA] p-3.5 space-y-1">
            <p className="text-xs font-medium text-[#617282]">Heure programmée</p>
            <p className="text-base font-display font-bold text-[#17324D] font-mono tabular-nums">
              {timeValid ? settings.time : 'Non définie'}
            </p>
            <p className="text-xs text-[#617282] truncate" title={localTimeZone}>
              {localTimeZone}
            </p>
          </div>

          <div className="rounded-xl border border-[#E1E8EF] bg-[#F4F7FA] p-3.5 space-y-1">
            <div className="flex items-center justify-between gap-1">
              <p className="text-xs font-medium text-[#617282]">Numéro destinataire</p>
              <StatusBadge tone={phoneValid ? 'success' : 'warning'}>
                {phoneValid ? 'Valide' : 'À corriger'}
              </StatusBadge>
            </div>
            <p className="text-sm font-mono font-bold text-[#172B3A] truncate">
              {phoneNormalized || settings.recipientPhone || 'Non renseigné'}
            </p>
            <p className="text-xs text-[#617282]">Format Burkina Faso (+226)</p>
          </div>

          <div className="rounded-xl border border-[#E1E8EF] bg-[#F4F7FA] p-3.5 space-y-1.5">
            <div className="flex items-center justify-between gap-1">
              <p className="text-xs font-medium text-[#617282]">Permission alertes</p>
              <StatusBadge tone={permissionBadge.tone}>{permissionBadge.label}</StatusBadge>
            </div>
            {notificationPermission === 'default' && onRequestNotificationPermission ? (
              <button
                type="button"
                onClick={onRequestNotificationPermission}
                className="w-full px-2.5 py-1.5 min-h-[36px] text-xs font-semibold rounded-lg bg-[#17324D] hover:bg-[#1E4163] text-white transition-colors"
              >
                Autoriser les notifications
              </button>
            ) : (
              <p className="text-xs text-[#617282] leading-snug">
                {notificationPermission === 'granted'
                  ? 'Les notifications locales peuvent s’afficher.'
                  : notificationPermission === 'denied'
                    ? 'Activez-la dans Réglages > BOUTIKA-GESTION > Notifications.'
                    : 'Indisponible dans ce navigateur (partage manuel actif).'}
              </p>
            )}
          </div>

          <div className="rounded-xl border border-[#E1E8EF] bg-[#F4F7FA] p-3.5 space-y-1">
            <div className="flex items-center justify-between gap-1">
              <p className="text-xs font-medium text-[#617282]">Programmation</p>
              <StatusBadge tone={scheduleBadge.tone}>{scheduleBadge.label}</StatusBadge>
            </div>
            <p className="text-xs font-semibold text-[#17324D] leading-snug">
              {scheduleStatus.remainingLabel}
            </p>
            <p className="text-xs text-[#617282] leading-snug">
              {Capacitor.isNativePlatform()
                ? 'Notification locale Android (hors ligne)'
                : 'Mode Web/PWA + partage manuel'}
            </p>
          </div>
        </div>

        <TrustCallout tone="info" icon={<Info className="w-4 h-4" />}>
          <div className="space-y-1 text-xs">
            <p>
              <strong>Comment ça fonctionne :</strong> à l’heure prévue, BOUTIKA prépare automatiquement votre bilan PDF à partir des vraies ventes et stocks en cours puis affiche{' '}
              <em>« Votre bilan quotidien est prêt. Touchez pour le partager. »</em>.
            </p>
            <p className="text-[#17324D] font-medium">
              La notification et le bouton de partage ouvrent WhatsApp avec votre PDF et votre message : vous seul choisissez le destinataire et confirmez l’envoi.
            </p>
            {digestScheduleOutcome?.detail && (
              <p className="text-[#2864A5] font-medium">
                Statut système : {digestScheduleOutcome.detail}
              </p>
            )}
            <p className="text-[#617282]">
              Conseil Android : sur certains téléphones (Infinix, Tecno, Xiaomi, Samsung), autorisez BOUTIKA-GESTION en arrière-plan si l’économiseur de batterie retarde les alarmes.
            </p>
          </div>
        </TrustCallout>

        {!isOnline && (
          <TrustCallout tone="warning" icon={<AlertTriangle className="w-4 h-4" />}>
            <p className="text-xs font-medium">{offlineNoticeText}</p>
          </TrustCallout>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="digest-time" className="block text-xs font-medium text-[#172B3A] mb-1">
              Heure quotidienne du bilan (heure locale)
            </label>
            <input
              id="digest-time"
              type="time"
              value={settings.time}
              onChange={(e) => {
                const nextTime = e.target.value;
                setScheduleSavedMsg(null);
                setTestNotifFeedback(null);
                const resetTrigger = shouldResetTriggerForTimeChange(new Date(), nextTime);
                onChangeSettings({
                  ...settings,
                  time: nextTime,
                  ...(resetTrigger
                    ? {
                        lastTriggeredDate: null,
                        lastTriggeredSlot: null,
                        lastTriggeredBoutiqueId: null,
                      }
                    : {}),
                });
              }}
              className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-[#E1E8EF] bg-white text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#2864A5]"
            />
            {!timeValid && (
              <p className="text-xs text-[#C34242] mt-1 font-medium">
                Indiquez une heure valide (HH:MM).
              </p>
            )}
          </div>

          <div>
            <label htmlFor="digest-phone" className="block text-xs font-medium text-[#172B3A] mb-1">
              Numéro WhatsApp destinataire
            </label>
            <input
              id="digest-phone"
              type="text"
              value={settings.recipientPhone}
              onChange={(e) => {
                setScheduleSavedMsg(null);
                onChangeSettings({ ...settings, recipientPhone: e.target.value });
              }}
              placeholder="+226 70 12 34 56"
              className={`w-full px-3 py-2 text-sm font-mono rounded-lg border text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#2864A5] ${
                phoneValid ? 'border-[#E1E8EF] bg-white' : 'border-[#EFC2C2] bg-[#FDF1F1]'
              }`}
            />
            {!phoneValid && (
              <p className="text-xs text-[#C34242] mt-1 font-medium">
                Numéro burkinabè invalide : utilisez 8 chiffres (ex. +226 70 12 34 56 ou 70123456).
              </p>
            )}
          </div>
        </div>

        <div className="space-y-2">
          <label className="flex items-center gap-2 text-xs text-[#172B3A] cursor-pointer">
            <input
              type="checkbox"
              checked={settings.includePdf !== false}
              onChange={(e) =>
                onChangeSettings({ ...settings, includePdf: e.target.checked })
              }
              className="w-4 h-4 accent-[#087E83]"
            />
            <span>Générer et enregistrer automatiquement le bilan PDF à l’heure programmée</span>
          </label>
          <label className="flex items-center gap-2 text-xs text-[#172B3A] cursor-pointer">
            <input
              type="checkbox"
              checked={settings.appendMonthEnd}
              onChange={(e) => onChangeSettings({ ...settings, appendMonthEnd: e.target.checked })}
              className="w-4 h-4 accent-[#087E83]"
            />
            <span>Ajouter le bilan du mois le dernier jour du mois</span>
          </label>
          <label className="flex items-center gap-2 text-xs text-[#172B3A] cursor-pointer">
            <input
              type="checkbox"
              checked={settings.appendYearEnd}
              onChange={(e) => onChangeSettings({ ...settings, appendYearEnd: e.target.checked })}
              className="w-4 h-4 accent-[#087E83]"
            />
            <span>Ajouter le bilan de l'année le 31 décembre</span>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={isPending}
            onClick={handleValidateSchedule}
            className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] text-xs sm:text-sm font-semibold text-white bg-[#218653] hover:bg-[#1B6E44] disabled:opacity-75 rounded-xl transition-colors"
          >
            {isPendingKey('save-digest-schedule') ? (
              <>
                <ValidationSpinner size="sm" />
                <span>Programmation…</span>
              </>
            ) : (
              <>
                <Check className="w-4 h-4" />
                <span>
                  {settings.enabled ? 'Modifier / valider la programmation' : 'Activer & programmer'}
                </span>
              </>
            )}
          </button>

          <button
            type="button"
            disabled={isPending}
            onClick={handleTestNotification}
            className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] text-xs sm:text-sm font-semibold text-white bg-[#2864A5] hover:bg-[#1F538C] disabled:opacity-75 rounded-xl transition-colors"
          >
            {testNotifBusy ? (
              <>
                <ValidationSpinner size="sm" />
                <span>Envoi test…</span>
              </>
            ) : (
              <>
                <BellRing className="w-4 h-4" />
                <span>Tester la notification</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handlePreviewNow}
            className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] text-xs sm:text-sm font-semibold text-white bg-[#17324D] hover:bg-[#1E4163] rounded-xl transition-colors"
          >
            <Eye className="w-4 h-4 text-[#087E83]" />
            <span>Aperçu &amp; PDF maintenant</span>
          </button>

          {settings.enabled && (
            <button
              type="button"
              disabled={isPending}
              onClick={handleDisableSchedule}
              className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] text-xs sm:text-sm font-semibold text-[#C34242] bg-[#FDF1F1] hover:bg-[#FCE6E6] border border-[#EFC2C2] disabled:opacity-75 rounded-xl transition-colors"
            >
              <BellOff className="w-4 h-4" />
              <span>Désactiver le rappel</span>
            </button>
          )}
        </div>

        {scheduleSavedMsg && (
          <TrustCallout tone={settings.enabled ? 'success' : 'neutral'}>
            <p className="text-xs font-medium">{scheduleSavedMsg}</p>
          </TrustCallout>
        )}

        {testNotifFeedback && (
          <TrustCallout tone={testNotifFeedback.ok ? 'success' : 'warning'}>
            <p className="text-xs font-medium">{testNotifFeedback.text}</p>
          </TrustCallout>
        )}

        {previewOpen && (
          <div className="rounded-xl border border-[#E1E8EF] bg-[#F4F7FA] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold text-[#17324D]">
                Aperçu du bilan ({previewData.periodsLabel})
              </p>
              <span className="text-xs font-mono text-[#617282]">
                {previewData.message.length} / 1500 car.
              </span>
            </div>
            <pre className="whitespace-pre-wrap text-xs text-[#172B3A] font-sans leading-relaxed bg-white border border-[#E1E8EF] rounded-lg p-3">
              {previewData.message}
            </pre>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const waSummary = formatDailyActionsWhatsAppText(previewData.dailyReport, {
                    isLocalMode: !isCloudMode,
                  });
                  void shareDailyActionsPdf(previewData.dailyReport, pdfCtx, waSummary).then(
                    (res) => {
                      setPdfFeedback(res.message);
                      if (res.status === 'shared') {
                        onRecordDigestAction({
                          dateKey: today,
                          recipientPhone: settings.recipientPhone,
                          periodsLabel: 'PDF + Bilan du jour',
                          message: previewData.message,
                          status: 'PDF partagé sur WhatsApp (confirmation manuelle)',
                        });
                      }
                    },
                  );
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[44px] text-xs font-semibold text-white bg-[#218653] hover:bg-[#1B6E44] rounded-lg transition-colors"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>Partager PDF sur WhatsApp</span>
              </button>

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
                  className="inline-flex items-center gap-2 px-4 py-2 min-h-[44px] text-xs font-semibold text-white bg-[#2864A5] hover:bg-[#1F538C] rounded-lg transition-colors"
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>Ouvrir WhatsApp (message texte)</span>
                </a>
              ) : (
                <span className="text-xs text-[#C34242] font-medium">
                  Corrigez le numéro WhatsApp ci-dessus pour ouvrir avec destinataire prérempli.
                </span>
              )}

              <button
                type="button"
                onClick={() => {
                  const res = downloadDailyActionsPdf(previewData.dailyReport, pdfCtx);
                  setPdfFeedback(res.message);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[44px] text-xs font-semibold text-white bg-[#17324D] hover:bg-[#1E4163] rounded-lg transition-colors"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Télécharger PDF (tableaux)</span>
              </button>

              <button
                type="button"
                onClick={() => void handleCopyPreview()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[44px] text-xs font-semibold text-[#17324D] bg-white border border-[#E1E8EF] rounded-lg hover:bg-[#F4F7FA] transition-colors"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-[#218653]" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Copié' : 'Copier'}</span>
              </button>
            </div>
            {pdfFeedback && (
              <TrustCallout tone="info">
                <p className="text-xs">{pdfFeedback}</p>
              </TrustCallout>
            )}
          </div>
        )}

        <div className="space-y-2 pt-2 border-t border-[#E1E8EF]">
          <h3 className="text-xs font-bold text-[#17324D]">
            Journal des bilans &amp; rappels (10 derniers)
          </h3>
          {digestLogs.length === 0 ? (
            <p className="text-xs text-[#617282]">Aucun déclenchement enregistré pour le moment.</p>
          ) : (
            <div className="divide-y divide-[#E1E8EF] text-xs">
              {digestLogs.slice(0, 10).map((entry) => (
                <div
                  key={entry.id}
                  className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5"
                >
                  <div>
                    <p className="font-medium text-[#172B3A]">
                      {entry.periodsLabel} · {entry.recipientPhone || 'Destinataire libre'}
                    </p>
                    <p className="text-xs text-[#617282] font-mono">{entry.triggeredAt}</p>
                  </div>
                  <StatusBadge
                    tone={
                      entry.status.includes('Échec')
                        ? 'danger'
                        : entry.status.includes('PDF') || entry.status.includes('programmée')
                          ? 'success'
                          : 'info'
                    }
                  >
                    {entry.status}
                  </StatusBadge>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {!hideLegacyBackupSection && onExportBackup && (
        <section className="rounded-xl border border-[#E1E8EF] bg-white p-5 shadow-xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <h2 className="text-sm font-display font-bold text-[#17324D]">
                Sauvegarde Cloud &amp; fichier (.json) — Protection panne / vol
              </h2>
              <p className="text-xs text-[#617282] leading-relaxed">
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
                  className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] text-xs font-semibold rounded-xl bg-[#218653] hover:bg-[#1B6E44] text-white disabled:opacity-75 transition-colors"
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
                className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] text-xs font-semibold rounded-xl bg-[#17324D] hover:bg-[#1E4163] text-white transition-colors"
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
                    className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] text-xs font-semibold rounded-xl border border-[#E1E8EF] bg-[#F4F7FA] hover:bg-[#E1E8EF] text-[#17324D] transition-colors"
                  >
                    <Upload className="w-4 h-4" />
                    <span>Restaurer un fichier</span>
                  </button>
                </>
              )}
            </div>
          </div>
          {backupFeedback && (
            <TrustCallout tone={backupFeedback.ok ? 'success' : 'danger'}>
              <p className="text-xs font-medium">{backupFeedback.text}</p>
            </TrustCallout>
          )}
        </section>
      )}

      {!isCloudMode && (
        <section className="rounded-xl border border-[#EFC2C2] bg-white p-5 shadow-xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <h2 className="text-sm font-display font-bold text-[#17324D]">
                Données locales : nouvelle boutique ou réinitialisation
              </h2>
              <p className="text-xs text-[#617282] leading-relaxed">
                Pour ouvrir une nouvelle boutique vierge sur cet appareil (0 produit, 0 vente), choisissez « Nouvelle boutique vierge ».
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
                  className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] text-xs font-semibold rounded-xl border border-[#C6DAEE] bg-[#EFF5FB] text-[#2864A5] hover:bg-[#E2ECF7] transition-colors"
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
                  className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] text-xs font-semibold text-[#C34242] bg-[#FDF1F1] hover:bg-[#FCE6E6] border border-[#EFC2C2] rounded-xl shrink-0 transition-colors"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Réinitialiser l’espace local</span>
                </button>
              ) : (
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={() =>
                      runDelayed('reset-local-shop', () => {
                        onResetLocalShop();
                        setConfirmReset(false);
                        setPreviewOpen(false);
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[44px] text-xs font-semibold text-white bg-[#C34242] hover:bg-[#A63535] disabled:opacity-75 rounded-lg transition-colors"
                  >
                    {isPendingKey('reset-local-shop') ? (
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
                    className="px-3.5 py-2 min-h-[44px] text-xs font-medium text-[#172B3A] bg-[#F4F7FA] hover:bg-[#E1E8EF] border border-[#E1E8EF] disabled:opacity-50 rounded-lg transition-colors"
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
              className="rounded-xl border border-[#E1E8EF] bg-[#F4F7FA] p-4 space-y-3"
            >
              <p className="text-xs font-semibold text-[#17324D]">
                Créer une boutique vierge (réinitialise les données locales de cet appareil)
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  required
                  value={blankName}
                  onChange={(e) => setBlankName(e.target.value)}
                  placeholder="Nom de la boutique *"
                  className="px-3 py-2 text-sm rounded-lg border border-[#E1E8EF] bg-white text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#2864A5]"
                />
                <input
                  type="text"
                  required
                  value={blankOwner}
                  onChange={(e) => setBlankOwner(e.target.value)}
                  placeholder="Nom du commerçant *"
                  className="px-3 py-2 text-sm rounded-lg border border-[#E1E8EF] bg-white text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#2864A5]"
                />
                <input
                  type="text"
                  value={blankPhone}
                  onChange={(e) => setBlankPhone(e.target.value)}
                  placeholder="Téléphone (+226 ...)"
                  className="px-3 py-2 text-sm font-mono rounded-lg border border-[#E1E8EF] bg-white text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#2864A5]"
                />
                <input
                  type="text"
                  value={blankCity}
                  onChange={(e) => setBlankCity(e.target.value)}
                  placeholder="Ville"
                  className="px-3 py-2 text-sm rounded-lg border border-[#E1E8EF] bg-white text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#2864A5]"
                />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="submit"
                  disabled={isPending}
                  className="inline-flex items-center gap-2 px-4 py-2 min-h-[44px] text-xs font-semibold rounded-lg bg-[#2864A5] hover:bg-[#1F538C] text-white disabled:opacity-75 transition-colors"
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
                  className="px-4 py-2 min-h-[44px] text-xs font-medium rounded-lg border border-[#E1E8EF] bg-white text-[#172B3A] hover:bg-[#F4F7FA] disabled:opacity-50 transition-colors"
                >
                  Annuler
                </button>
              </div>
            </form>
          )}
        </section>
      )}

      <section className="rounded-xl border border-[#E1E8EF] bg-white p-5 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Smartphone className="w-5 h-5 text-[#2864A5] shrink-0" />
            <h2 className="text-sm font-display font-bold text-[#17324D]">
              À propos &amp; Mise à jour de l&apos;application
            </h2>
          </div>

          <StatusBadge tone={updateAvailable ? 'warning' : 'success'}>
            {updateAvailable ? `Mise à jour v${latestAppVersion} disponible` : 'Application à jour'}
          </StatusBadge>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="rounded-xl border border-[#E1E8EF] bg-[#F4F7FA] px-3.5 py-2.5 text-[#172B3A]">
            <span className="text-[#617282]">Version installée : </span>
            <strong className="font-mono text-[#17324D]">v{APP_VERSION}</strong>
            {latestAppVersion && (
              <span className="ml-1.5 text-[#617282]">(dernière : v{latestAppVersion})</span>
            )}
          </div>
          <div className="rounded-xl border border-[#E1E8EF] bg-[#F4F7FA] px-3.5 py-2.5 text-[#172B3A]">
            <span className="text-[#617282]">Moteur d&apos;affichage Chrome/WebView : </span>
            <strong className="font-mono text-[#17324D]">
              {chromeMajor !== null ? `version ${chromeMajor}` : 'non détecté'}
            </strong>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {updateAvailable ? (
            <button
              type="button"
              onClick={() => {
                if (onStartAppUpdate) {
                  onStartAppUpdate();
                } else {
                  window.location.reload();
                }
              }}
              className="inline-flex items-center gap-2 px-4 py-2 min-h-[44px] text-xs font-semibold rounded-lg bg-[#2864A5] hover:bg-[#1F538C] text-white transition-colors"
            >
              <Download className="w-4 h-4" />
              <span>Mettre à jour maintenant (v{latestAppVersion})</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                if (onStartAppUpdate) {
                  onStartAppUpdate();
                } else {
                  window.location.reload();
                }
              }}
              className="inline-flex items-center gap-2 px-3.5 py-2 min-h-[44px] text-xs font-semibold rounded-lg border border-[#E1E8EF] bg-[#F4F7FA] hover:bg-[#E1E8EF] text-[#17324D] transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Vérifier / actualiser l&apos;application</span>
            </button>
          )}
          {updateAvailable && (
            <span className="text-[11px] text-[#218653] font-medium">
              {safeApkUrl
                ? 'Téléchargement auto sur le site public — sans perte de données ni réinscription.'
                : 'Mise à jour auto sur le site public — sans perte de données ni réinscription.'}
            </span>
          )}
        </div>

        {chromeMajor !== null && chromeMajor < 100 && (
          <TrustCallout tone="warning" icon={<AlertTriangle className="w-4 h-4" />}>
            <p className="text-xs font-medium">
              Votre système est ancien : certaines couleurs peuvent mal s&apos;afficher. Mettez à jour Android System WebView.
            </p>
          </TrustCallout>
        )}
      </section>
    </div>
  );
};
