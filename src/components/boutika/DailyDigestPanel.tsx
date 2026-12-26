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
  Lock,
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
import { verifyClosingPin, type ShopLockConfig } from '../../utils/shopLock';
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
  shopLockConfig?: ShopLockConfig;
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
  shopLockConfig,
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
  const [confirmResetStep, setConfirmResetStep] = useState<0 | 1 | 2>(0);
  const [resetPinInput, setResetPinInput] = useState('');
  const [resetPinError, setResetPinError] = useState<string | null>(null);
  const [resetAckChecked, setResetAckChecked] = useState(false);
  const [resetVerifying, setResetVerifying] = useState(false);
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
      <section className="rounded-xl border border-[#DCE4ED] bg-white p-5 sm:p-6 shadow-xs space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#DCE4ED] pb-4">
          <div className="flex items-center gap-2.5">
            <BellRing className="w-5 h-5 text-[#1D5CA4] shrink-0" />
            <div>
              <h2 className="text-base font-display font-bold text-[#0B1F33]">
                Rappel quotidien gratuit &amp; PDF automatique (WhatsApp manuel)
              </h2>
              <p className="text-xs text-[#5A6B7C]">
                100 % gratuit et fonctionnel hors ligne : génère votre PDF à l’heure choisie, affiche une notification locale et vous laisse confirmer manuellement l’envoi dans WhatsApp.
              </p>
            </div>
          </div>

          <label className="inline-flex items-center gap-2 cursor-pointer select-none px-3 py-2 min-h-[44px] rounded-xl border border-[#DCE4ED] bg-[#F1F5F9]">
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
              className="w-4 h-4 accent-[#1D5CA4]"
            />
            <span className="text-xs font-semibold text-[#0B1F33]">
              {settings.enabled ? 'Rappel activé' : 'Désactivé'}
            </span>
          </label>
        </div>

        {/* 4 indicateurs d'état demandés : Heure, Destinataire, Permissions, Programmation */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="rounded-xl border border-[#DCE4ED] bg-[#F1F5F9] p-3.5 space-y-1">
            <p className="text-xs font-medium text-[#5A6B7C]">Heure programmée</p>
            <p className="text-base font-display font-bold text-[#0B1F33] font-mono tabular-nums">
              {timeValid ? settings.time : 'Non définie'}
            </p>
            <p className="text-xs text-[#5A6B7C] truncate" title={localTimeZone}>
              {localTimeZone}
            </p>
          </div>

          <div className="rounded-xl border border-[#DCE4ED] bg-[#F1F5F9] p-3.5 space-y-1">
            <div className="flex items-center justify-between gap-1">
              <p className="text-xs font-medium text-[#5A6B7C]">Numéro destinataire</p>
              <StatusBadge tone={phoneValid ? 'success' : 'warning'}>
                {phoneValid ? 'Valide' : 'À corriger'}
              </StatusBadge>
            </div>
            <p className="text-sm font-mono font-bold text-[#0F2336] truncate">
              {phoneNormalized || settings.recipientPhone || 'Non renseigné'}
            </p>
            <p className="text-xs text-[#5A6B7C]">Format Burkina Faso (+226)</p>
          </div>

          <div className="rounded-xl border border-[#DCE4ED] bg-[#F1F5F9] p-3.5 space-y-1.5">
            <div className="flex items-center justify-between gap-1">
              <p className="text-xs font-medium text-[#5A6B7C]">Permission alertes</p>
              <StatusBadge tone={permissionBadge.tone}>{permissionBadge.label}</StatusBadge>
            </div>
            {notificationPermission === 'default' && onRequestNotificationPermission ? (
              <button
                type="button"
                onClick={onRequestNotificationPermission}
                className="w-full px-2.5 py-1.5 min-h-[36px] text-xs font-semibold rounded-lg bg-[#0B1F33] hover:bg-[#1E4163] text-white transition-colors"
              >
                Autoriser les notifications
              </button>
            ) : (
              <p className="text-xs text-[#5A6B7C] leading-snug">
                {notificationPermission === 'granted'
                  ? 'Les notifications locales peuvent s’afficher.'
                  : notificationPermission === 'denied'
                    ? 'Activez-la dans Réglages > BOUTIKA-GESTION > Notifications.'
                    : 'Indisponible dans ce navigateur (partage manuel actif).'}
              </p>
            )}
          </div>

          <div className="rounded-xl border border-[#DCE4ED] bg-[#F1F5F9] p-3.5 space-y-1">
            <div className="flex items-center justify-between gap-1">
              <p className="text-xs font-medium text-[#5A6B7C]">Programmation</p>
              <StatusBadge tone={scheduleBadge.tone}>{scheduleBadge.label}</StatusBadge>
            </div>
            <p className="text-xs font-semibold text-[#0B1F33] leading-snug">
              {scheduleStatus.remainingLabel}
            </p>
            <p className="text-xs text-[#5A6B7C] leading-snug">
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
            <p className="text-[#0B1F33] font-medium">
              La notification et le bouton de partage ouvrent WhatsApp avec votre PDF et votre message : vous seul choisissez le destinataire et confirmez l’envoi.
            </p>
            {digestScheduleOutcome?.detail && (
              <p className="text-[#1D5CA4] font-medium">
                Statut système : {digestScheduleOutcome.detail}
              </p>
            )}
            <p className="text-[#5A6B7C]">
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
            <label htmlFor="digest-time" className="block text-xs font-medium text-[#0F2336] mb-1">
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
              className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-[#DCE4ED] bg-white text-[#0F2336] focus:outline-none focus:ring-2 focus:ring-[#1D5CA4]"
            />
            {!timeValid && (
              <p className="text-xs text-[#B83737] mt-1 font-medium">
                Indiquez une heure valide (HH:MM).
              </p>
            )}
          </div>

          <div>
            <label htmlFor="digest-phone" className="block text-xs font-medium text-[#0F2336] mb-1">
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
              className={`w-full px-3 py-2 text-sm font-mono rounded-lg border text-[#0F2336] focus:outline-none focus:ring-2 focus:ring-[#1D5CA4] ${
                phoneValid ? 'border-[#DCE4ED] bg-white' : 'border-[#EFC2C2] bg-[#FDF1F1]'
              }`}
            />
            {!phoneValid && (
              <p className="text-xs text-[#B83737] mt-1 font-medium">
                Numéro burkinabè invalide : utilisez 8 chiffres (ex. +226 70 12 34 56 ou 70123456).
              </p>
            )}
          </div>
        </div>

        <div className="space-y-2">
          <label className="flex items-center gap-2 text-xs text-[#0F2336] cursor-pointer">
            <input
              type="checkbox"
              checked={settings.includePdf !== false}
              onChange={(e) =>
                onChangeSettings({ ...settings, includePdf: e.target.checked })
              }
              className="w-4 h-4 accent-[#1D5CA4]"
            />
            <span>Générer et enregistrer automatiquement le bilan PDF à l’heure programmée</span>
          </label>
          <label className="flex items-center gap-2 text-xs text-[#0F2336] cursor-pointer">
            <input
              type="checkbox"
              checked={settings.appendMonthEnd}
              onChange={(e) => onChangeSettings({ ...settings, appendMonthEnd: e.target.checked })}
              className="w-4 h-4 accent-[#1D5CA4]"
            />
            <span>Ajouter le bilan du mois le dernier jour du mois</span>
          </label>
          <label className="flex items-center gap-2 text-xs text-[#0F2336] cursor-pointer">
            <input
              type="checkbox"
              checked={settings.appendYearEnd}
              onChange={(e) => onChangeSettings({ ...settings, appendYearEnd: e.target.checked })}
              className="w-4 h-4 accent-[#1D5CA4]"
            />
            <span>Ajouter le bilan de l'année le 31 décembre</span>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={isPending}
            onClick={handleValidateSchedule}
            className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] text-xs sm:text-sm font-semibold text-white bg-[#16794B] hover:bg-[#12623D] disabled:opacity-75 rounded-xl transition-colors"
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
            className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] text-xs sm:text-sm font-semibold text-white bg-[#1D5CA4] hover:bg-[#1F538C] disabled:opacity-75 rounded-xl transition-colors"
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
            className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] text-xs sm:text-sm font-semibold text-white bg-[#0B1F33] hover:bg-[#1E4163] rounded-xl transition-colors"
          >
            <Eye className="w-4 h-4 text-[#1D5CA4]" />
            <span>Aperçu &amp; PDF maintenant</span>
          </button>

          {settings.enabled && (
            <button
              type="button"
              disabled={isPending}
              onClick={handleDisableSchedule}
              className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] text-xs sm:text-sm font-semibold text-[#B83737] bg-[#FDF1F1] hover:bg-[#FCE6E6] border border-[#EFC2C2] disabled:opacity-75 rounded-xl transition-colors"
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
          <div className="rounded-xl border border-[#DCE4ED] bg-[#F1F5F9] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold text-[#0B1F33]">
                Aperçu du bilan ({previewData.periodsLabel})
              </p>
              <span className="text-xs font-mono text-[#5A6B7C]">
                {previewData.message.length} / 1500 car.
              </span>
            </div>
            <pre className="whitespace-pre-wrap text-xs text-[#0F2336] font-sans leading-relaxed bg-white border border-[#DCE4ED] rounded-lg p-3">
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
                className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[44px] text-xs font-semibold text-white bg-[#16794B] hover:bg-[#12623D] rounded-lg transition-colors"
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
                  className="inline-flex items-center gap-2 px-4 py-2 min-h-[44px] text-xs font-semibold text-white bg-[#1D5CA4] hover:bg-[#1F538C] rounded-lg transition-colors"
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>Ouvrir WhatsApp (message texte)</span>
                </a>
              ) : (
                <span className="text-xs text-[#B83737] font-medium">
                  Corrigez le numéro WhatsApp ci-dessus pour ouvrir avec destinataire prérempli.
                </span>
              )}

              <button
                type="button"
                onClick={() => {
                  const res = downloadDailyActionsPdf(previewData.dailyReport, pdfCtx);
                  setPdfFeedback(res.message);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[44px] text-xs font-semibold text-white bg-[#0B1F33] hover:bg-[#1E4163] rounded-lg transition-colors"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Télécharger PDF (tableaux)</span>
              </button>

              <button
                type="button"
                onClick={() => void handleCopyPreview()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[44px] text-xs font-semibold text-[#0B1F33] bg-white border border-[#DCE4ED] rounded-lg hover:bg-[#F1F5F9] transition-colors"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-[#16794B]" /> : <Copy className="w-3.5 h-3.5" />}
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

        <div className="space-y-2 pt-2 border-t border-[#DCE4ED]">
          <h3 className="text-xs font-bold text-[#0B1F33]">
            Journal des bilans &amp; rappels (10 derniers)
          </h3>
          {digestLogs.length === 0 ? (
            <p className="text-xs text-[#5A6B7C]">Aucun déclenchement enregistré pour le moment.</p>
          ) : (
            <div className="divide-y divide-[#DCE4ED] text-xs">
              {digestLogs.slice(0, 10).map((entry) => (
                <div
                  key={entry.id}
                  className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5"
                >
                  <div>
                    <p className="font-medium text-[#0F2336]">
                      {entry.periodsLabel} · {entry.recipientPhone || 'Destinataire libre'}
                    </p>
                    <p className="text-xs text-[#5A6B7C] font-mono">{entry.triggeredAt}</p>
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
        <section className="rounded-xl border border-[#DCE4ED] bg-white p-5 shadow-xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <h2 className="text-sm font-display font-bold text-[#0B1F33]">
                Sauvegarde Cloud &amp; fichier (.json) — Protection panne / vol
              </h2>
              <p className="text-xs text-[#5A6B7C] leading-relaxed">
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
                  className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] text-xs font-semibold rounded-xl bg-[#16794B] hover:bg-[#12623D] text-white disabled:opacity-75 transition-colors"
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
                className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] text-xs font-semibold rounded-xl bg-[#0B1F33] hover:bg-[#1E4163] text-white transition-colors"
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
                    className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] text-xs font-semibold rounded-xl border border-[#DCE4ED] bg-[#F1F5F9] hover:bg-[#DCE4ED] text-[#0B1F33] transition-colors"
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
              <h2 className="text-sm font-display font-bold text-[#0B1F33]">
                Données locales : nouvelle boutique ou réinitialisation
              </h2>
              <p className="text-xs text-[#5A6B7C] leading-relaxed">
                Pour ouvrir une nouvelle boutique vierge sur cet appareil (0 produit, 0 vente), choisissez « Nouvelle boutique vierge ».
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {onStartBlankShop && !blankFormOpen && (
                <button
                  type="button"
                  onClick={() => {
                    setBlankFormOpen(true);
                    setConfirmResetStep(0);
                    setResetPinInput('');
                    setResetPinError(null);
                    setResetAckChecked(false);
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] text-xs font-semibold rounded-xl border border-[#C6DAEE] bg-[#EFF5FB] text-[#1D5CA4] hover:bg-[#E2ECF7] transition-colors"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>Nouvelle boutique vierge</span>
                </button>
              )}

              {confirmResetStep === 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setConfirmResetStep(1);
                    setResetPinInput('');
                    setResetPinError(null);
                    setResetAckChecked(false);
                    setBlankFormOpen(false);
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] text-xs font-semibold text-[#B83737] bg-[#FDF1F1] hover:bg-[#FCE6E6] border border-[#EFC2C2] rounded-xl shrink-0 transition-colors"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Réinitialiser la boutique</span>
                </button>
              )}
            </div>
          </div>

          {confirmResetStep === 1 && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (resetVerifying) return;
                setResetPinError(null);
                const lockEnabled = Boolean(
                  shopLockConfig?.enabled && shopLockConfig.pinHash && shopLockConfig.pinSalt,
                );
                if (lockEnabled && shopLockConfig) {
                  if (!resetPinInput.trim()) {
                    setResetPinError('Saisissez le code de verrou de la boutique.');
                    return;
                  }
                  setResetVerifying(true);
                  try {
                    const ok = await verifyClosingPin(resetPinInput, shopLockConfig);
                    if (!ok) {
                      setResetPinError('Code de verrou incorrect. Réinitialisation bloquée.');
                      return;
                    }
                  } finally {
                    setResetVerifying(false);
                  }
                } else if (!resetAckChecked) {
                  setResetPinError(
                    'Cochez la case de confirmation avant de passer à la validation finale.',
                  );
                  return;
                }
                setConfirmResetStep(2);
              }}
              className="rounded-xl border border-[#F3D19E] bg-[#FFF8EB] p-4 space-y-3"
            >
              <div className="flex items-start gap-2.5">
                <Lock className="w-4 h-4 text-[#9A5B06] shrink-0 mt-0.5" />
                <div className="space-y-1 text-xs text-[#5C3A06]">
                  <p className="font-bold">
                    Confirmation 1/2 — Vérification de sécurité avant réinitialisation
                  </p>
                  <p>
                    Cette action efface les données locales de <strong>{boutique.name}</strong> ({products.length} produits, {sales.length} ventes). Exportez d&apos;abord une sauvegarde chiffrée (.boutika) si nécessaire.
                  </p>
                </div>
              </div>

              {shopLockConfig?.enabled && shopLockConfig.pinHash && shopLockConfig.pinSalt ? (
                <div className="max-w-xs space-y-1">
                  <label
                    htmlFor="reset-shop-lock-pin"
                    className="block text-xs font-semibold text-[#5C3A06]"
                  >
                    Code de verrou de la boutique *
                  </label>
                  <input
                    id="reset-shop-lock-pin"
                    type="password"
                    inputMode="numeric"
                    value={resetPinInput}
                    onChange={(e) => {
                      setResetPinInput(e.target.value);
                      setResetPinError(null);
                    }}
                    placeholder="Saisissez votre code secret"
                    className="w-full px-3 py-2 min-h-[42px] text-sm font-mono tracking-widest rounded-lg border border-[#E5C07B] bg-white text-[#0F2336]"
                  />
                </div>
              ) : (
                <div className="space-y-2">
                  <p className="text-xs text-[#9A5B06] font-medium">
                    Aucun code de verrou n&apos;est encore défini sur cette boutique (recommandé : activez-le ci-dessus dans « Code de fermeture de la boutique »).
                  </p>
                  <label className="flex items-start gap-2 text-xs text-[#5C3A06] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={resetAckChecked}
                      onChange={(e) => {
                        setResetAckChecked(e.target.checked);
                        setResetPinError(null);
                      }}
                      className="w-4 h-4 mt-0.5 accent-[#B83737]"
                    />
                    <span>
                      Je comprends que cette réinitialisation supprimera les données locales non sauvegardées.
                    </span>
                  </label>
                </div>
              )}

              {resetPinError && (
                <TrustCallout tone="danger">
                  <p className="text-xs font-medium">{resetPinError}</p>
                </TrustCallout>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="submit"
                  disabled={resetVerifying}
                  className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[42px] text-xs font-semibold text-white bg-[#B83737] hover:bg-[#9E2D2D] disabled:opacity-75 rounded-lg transition-colors"
                >
                  {resetVerifying ? (
                    <>
                      <ValidationSpinner size="xs" />
                      <span>Vérification du code…</span>
                    </>
                  ) : (
                    <span>Continuer vers la confirmation finale (1/2)</span>
                  )}
                </button>
                <button
                  type="button"
                  disabled={resetVerifying}
                  onClick={() => {
                    setConfirmResetStep(0);
                    setResetPinInput('');
                    setResetPinError(null);
                    setResetAckChecked(false);
                  }}
                  className="px-3.5 py-2 min-h-[42px] text-xs font-medium text-[#0F2336] bg-white hover:bg-[#F1F5F9] border border-[#DCE4ED] rounded-lg transition-colors"
                >
                  Annuler
                </button>
              </div>
            </form>
          )}

          {confirmResetStep === 2 && (
            <div className="rounded-xl border-2 border-[#B83737] bg-[#FDF1F1] p-4 space-y-3">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-5 h-5 text-[#B83737] shrink-0 mt-0.5" />
                <div className="space-y-1 text-xs text-[#7B1E1E]">
                  <p className="font-display font-bold text-sm">
                    Confirmation finale 2/2 — Action irréversible
                  </p>
                  <p>
                    Êtes-vous absolument certain de vouloir réinitialiser <strong>{boutique.name}</strong> ({products.length} produits, {sales.length} ventes) ? Sans sauvegarde chiffrée (.boutika), ces données seront définitivement perdues sur cet appareil.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isPending}
                  onClick={() =>
                    runDelayed('reset-local-shop', () => {
                      onResetLocalShop();
                      setConfirmResetStep(0);
                      setResetPinInput('');
                      setResetPinError(null);
                      setResetAckChecked(false);
                      setPreviewOpen(false);
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] text-xs font-bold text-white bg-[#B83737] hover:bg-[#9E2D2D] disabled:opacity-75 rounded-lg transition-colors"
                >
                  {isPendingKey('reset-local-shop') ? (
                    <>
                      <ValidationSpinner size="xs" />
                      <span>Réinitialisation en cours…</span>
                    </>
                  ) : (
                    <span>Oui, réinitialiser définitivement (2/2)</span>
                  )}
                </button>
                <button
                  type="button"
                  disabled={isPending}
                  onClick={() => {
                    setConfirmResetStep(0);
                    setResetPinInput('');
                    setResetPinError(null);
                    setResetAckChecked(false);
                  }}
                  className="px-4 py-2.5 min-h-[44px] text-xs font-semibold text-[#0F2336] bg-white hover:bg-[#F1F5F9] border border-[#DCE4ED] disabled:opacity-50 rounded-lg transition-colors"
                >
                  Annuler et garder mes données
                </button>
              </div>
            </div>
          )}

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
              className="rounded-xl border border-[#DCE4ED] bg-[#F1F5F9] p-4 space-y-3"
            >
              <p className="text-xs font-semibold text-[#0B1F33]">
                Créer une boutique vierge (réinitialise les données locales de cet appareil)
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  required
                  value={blankName}
                  onChange={(e) => setBlankName(e.target.value)}
                  placeholder="Nom de la boutique *"
                  className="px-3 py-2 text-sm rounded-lg border border-[#DCE4ED] bg-white text-[#0F2336] focus:outline-none focus:ring-2 focus:ring-[#1D5CA4]"
                />
                <input
                  type="text"
                  required
                  value={blankOwner}
                  onChange={(e) => setBlankOwner(e.target.value)}
                  placeholder="Nom du commerçant *"
                  className="px-3 py-2 text-sm rounded-lg border border-[#DCE4ED] bg-white text-[#0F2336] focus:outline-none focus:ring-2 focus:ring-[#1D5CA4]"
                />
                <input
                  type="text"
                  value={blankPhone}
                  onChange={(e) => setBlankPhone(e.target.value)}
                  placeholder="Téléphone (+226 ...)"
                  className="px-3 py-2 text-sm font-mono rounded-lg border border-[#DCE4ED] bg-white text-[#0F2336] focus:outline-none focus:ring-2 focus:ring-[#1D5CA4]"
                />
                <input
                  type="text"
                  value={blankCity}
                  onChange={(e) => setBlankCity(e.target.value)}
                  placeholder="Ville"
                  className="px-3 py-2 text-sm rounded-lg border border-[#DCE4ED] bg-white text-[#0F2336] focus:outline-none focus:ring-2 focus:ring-[#1D5CA4]"
                />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="submit"
                  disabled={isPending}
                  className="inline-flex items-center gap-2 px-4 py-2 min-h-[44px] text-xs font-semibold rounded-lg bg-[#1D5CA4] hover:bg-[#1F538C] text-white disabled:opacity-75 transition-colors"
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
                  className="px-4 py-2 min-h-[44px] text-xs font-medium rounded-lg border border-[#DCE4ED] bg-white text-[#0F2336] hover:bg-[#F1F5F9] disabled:opacity-50 transition-colors"
                >
                  Annuler
                </button>
              </div>
            </form>
          )}
        </section>
      )}

      <section className="rounded-xl border border-[#DCE4ED] bg-white p-5 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Smartphone className="w-5 h-5 text-[#1D5CA4] shrink-0" />
            <h2 className="text-sm font-display font-bold text-[#0B1F33]">
              À propos &amp; Mise à jour de l&apos;application
            </h2>
          </div>

          <StatusBadge tone={updateAvailable ? 'warning' : 'success'}>
            {updateAvailable ? `Mise à jour v${latestAppVersion} disponible` : 'Application à jour'}
          </StatusBadge>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="rounded-xl border border-[#DCE4ED] bg-[#F1F5F9] px-3.5 py-2.5 text-[#0F2336]">
            <span className="text-[#5A6B7C]">Version installée : </span>
            <strong className="font-mono text-[#0B1F33]">v{APP_VERSION}</strong>
            {latestAppVersion && (
              <span className="ml-1.5 text-[#5A6B7C]">(dernière : v{latestAppVersion})</span>
            )}
          </div>
          <div className="rounded-xl border border-[#DCE4ED] bg-[#F1F5F9] px-3.5 py-2.5 text-[#0F2336]">
            <span className="text-[#5A6B7C]">Moteur d&apos;affichage Chrome/WebView : </span>
            <strong className="font-mono text-[#0B1F33]">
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
              className="inline-flex items-center gap-2 px-4 py-2 min-h-[44px] text-xs font-semibold rounded-lg bg-[#1D5CA4] hover:bg-[#1F538C] text-white transition-colors"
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
              className="inline-flex items-center gap-2 px-3.5 py-2 min-h-[44px] text-xs font-semibold rounded-lg border border-[#DCE4ED] bg-[#F1F5F9] hover:bg-[#DCE4ED] text-[#0B1F33] transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Vérifier / actualiser l&apos;application</span>
            </button>
          )}
          {updateAvailable && (
            <span className="text-[11px] text-[#16794B] font-medium">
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
