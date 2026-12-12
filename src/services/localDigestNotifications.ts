import { Capacitor, type PluginListenerHandle } from '@capacitor/core';
import {
  type ActionPerformed,
  type Channel,
  LocalNotifications,
  type LocalNotificationSchema,
  type PendingResult,
  type PermissionStatus,
  type ScheduleOptions,
  type ScheduleResult,
} from '@capacitor/local-notifications';
import type {
  BoutikaClient,
  BoutikaExpense,
  BoutikaOrder,
  BoutikaProduct,
  BoutikaSale,
  BoutiqueProfile,
  StockMovement,
} from '../types/boutika';
import { type BilanReport, computeBilan, type DateKey, formatFCFA } from '../utils/bilan';
import {
  analyzeStockStatus,
  collectDailyActions,
  type DailyActionsReport,
} from '../utils/boutiqueKnowledge';
import { type ClientDebtsSummary, summarizeClientDebts } from '../utils/credits';
import {
  type DailyDigestSettings,
  digestPeriods,
  dispatchDailyDigestNotification,
  isValidTime,
} from '../utils/digestSchedule';
import {
  formatDailyActionsWhatsAppText,
  generateDailyActionsPdf,
  validatePdfBytes,
} from '../utils/pdfDailyActions';
import { buildDailyPdfFileName, saveDailyPdfLocally } from '../utils/pdfDownloadShare';
import { buildWhatsAppLink, formatBilanMessage, normalizeBfPhone } from '../utils/whatsapp';

export const DIGEST_CHANNEL_ID = 'boutika-daily-bilan';
export const DIGEST_NOTIF_KIND_REMINDER = 'boutika-daily-digest-reminder';
export const DIGEST_NOTIF_KIND_PDF_READY = 'boutika-daily-digest-pdf-ready';
export const DIGEST_NOTIF_KIND_PDF_ERROR = 'boutika-daily-digest-pdf-error';
export const DIGEST_NOTIF_KIND_TEST = 'boutika-daily-digest-test';

export type DigestNotificationKind =
  | typeof DIGEST_NOTIF_KIND_REMINDER
  | typeof DIGEST_NOTIF_KIND_PDF_READY
  | typeof DIGEST_NOTIF_KIND_PDF_ERROR
  | typeof DIGEST_NOTIF_KIND_TEST;

export type NormalizedPermissionState = 'granted' | 'denied' | 'default' | 'unsupported';

export interface NativeNotificationsAdapter {
  isNativePlatform: () => boolean;
  getPlatform: () => string;
  createChannel: (channel: Channel) => Promise<void>;
  checkPermissions: () => Promise<PermissionStatus>;
  requestPermissions: () => Promise<PermissionStatus>;
  getPending: () => Promise<PendingResult>;
  schedule: (options: ScheduleOptions) => Promise<ScheduleResult>;
  cancel: (options: { notifications: { id: number }[] }) => Promise<void>;
  addActionListener: (
    cb: (action: ActionPerformed) => void,
  ) => Promise<PluginListenerHandle>;
}

const defaultAdapter: NativeNotificationsAdapter = {
  isNativePlatform: () => Capacitor.isNativePlatform(),
  getPlatform: () => Capacitor.getPlatform(),
  createChannel: (channel) => LocalNotifications.createChannel(channel),
  checkPermissions: () => LocalNotifications.checkPermissions(),
  requestPermissions: () => LocalNotifications.requestPermissions(),
  getPending: () => LocalNotifications.getPending(),
  schedule: (options) => LocalNotifications.schedule(options),
  cancel: (options) => LocalNotifications.cancel(options),
  addActionListener: (cb) => LocalNotifications.addListener('localNotificationActionPerformed', cb),
};

function stablePositiveHash(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % 100_000_000;
}

export function digestNotificationId(
  boutiqueId: string,
  slot: 'scheduled' | 'pdf_ready' | 'pdf_error' | 'test',
): number {
  const base =
    slot === 'scheduled'
      ? 410_000_000
      : slot === 'pdf_ready'
        ? 510_000_000
        : slot === 'pdf_error'
          ? 610_000_000
          : 710_000_000;
  return base + stablePositiveHash(boutiqueId || 'default-boutique');
}

export function parseDigestTimeParts(time: string): { hour: number; minute: number } | null {
  if (!isValidTime(time)) return null;
  const [hh, mm] = time.split(':').map(Number);
  return { hour: hh, minute: mm };
}

function mapCapacitorPermission(
  perm: PermissionStatus['display'] | undefined,
): NormalizedPermissionState {
  if (perm === 'granted') return 'granted';
  if (perm === 'denied') return 'denied';
  if (perm === 'prompt' || perm === 'prompt-with-rationale') return 'default';
  return 'unsupported';
}

export async function ensureDigestAndroidChannel(
  adapter: NativeNotificationsAdapter = defaultAdapter,
): Promise<void> {
  if (!adapter.isNativePlatform() || adapter.getPlatform() !== 'android') return;
  try {
    await adapter.createChannel({
      id: DIGEST_CHANNEL_ID,
      name: 'Bilan quotidien BOUTIKA',
      description: 'Rappels locaux gratuits pour générer et partager le bilan PDF sur WhatsApp.',
      importance: 4,
      visibility: 1,
      vibration: true,
      lights: true,
      lightColor: '#087E83',
    });
  } catch {
    // Ignore channel errors on older Android versions (< Oreo)
  }
}

export async function checkDigestNotificationPermission(
  adapter: NativeNotificationsAdapter = defaultAdapter,
): Promise<NormalizedPermissionState> {
  if (adapter.isNativePlatform()) {
    try {
      const res = await adapter.checkPermissions();
      return mapCapacitorPermission(res.display);
    } catch {
      return 'unsupported';
    }
  }
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return 'unsupported';
  }
  return Notification.permission;
}

export async function requestDigestNotificationPermission(
  adapter: NativeNotificationsAdapter = defaultAdapter,
): Promise<NormalizedPermissionState> {
  if (adapter.isNativePlatform()) {
    try {
      const current = await adapter.checkPermissions();
      if (current.display === 'granted') return 'granted';
      const req = await adapter.requestPermissions();
      return mapCapacitorPermission(req.display);
    } catch {
      return 'denied';
    }
  }
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return 'unsupported';
  }
  if (Notification.permission === 'granted' || Notification.permission === 'denied') {
    return Notification.permission;
  }
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

export async function cancelNativeDigestSchedule(
  boutiqueId: string,
  adapter: NativeNotificationsAdapter = defaultAdapter,
): Promise<{ cancelledIds: number[] }> {
  if (!adapter.isNativePlatform()) {
    return { cancelledIds: [] };
  }
  const idsToCancel = new Set<number>([digestNotificationId(boutiqueId, 'scheduled')]);
  try {
    const pending = await adapter.getPending();
    for (const item of pending.notifications) {
      const kind = item.extra?.kind;
      if (kind === DIGEST_NOTIF_KIND_REMINDER) {
        idsToCancel.add(item.id);
      }
    }
  } catch {
    // Ignore getPending read failure and still cancel deterministic ID
  }
  const cancelledIds = Array.from(idsToCancel);
  if (cancelledIds.length > 0) {
    try {
      await adapter.cancel({
        notifications: cancelledIds.map((id) => ({ id })),
      });
    } catch {
      // Ignore cancel error when ID is absent
    }
  }
  return { cancelledIds };
}

export interface SyncScheduleOutcome {
  scheduled: boolean;
  mode: 'android_native' | 'web_fallback' | 'disabled' | 'permission_denied' | 'invalid' | 'error';
  permission: NormalizedPermissionState;
  notificationId?: number;
  detail: string;
}

export async function syncNativeDigestSchedule(
  params: {
    boutiqueId: string;
    boutiqueName: string;
    settings: DailyDigestSettings;
    requestPermissionIfNeeded?: boolean;
  },
  adapter: NativeNotificationsAdapter = defaultAdapter,
): Promise<SyncScheduleOutcome> {
  const { boutiqueId, boutiqueName, settings, requestPermissionIfNeeded = false } = params;
  const shopName = boutiqueName.trim() || 'Ma boutique';

  // Annuler d'abord toute ancienne programmation pour éviter les doublons après changement d'heure
  await cancelNativeDigestSchedule(boutiqueId, adapter);

  if (!settings.enabled) {
    const perm = await checkDigestNotificationPermission(adapter);
    return {
      scheduled: false,
      mode: 'disabled',
      permission: perm,
      detail: 'Rappel quotidien désactivé.',
    };
  }

  const timeParts = parseDigestTimeParts(settings.time);
  if (!timeParts) {
    const perm = await checkDigestNotificationPermission(adapter);
    return {
      scheduled: false,
      mode: 'invalid',
      permission: perm,
      detail: 'Heure invalide (utilisez le format HH:MM).',
    };
  }

  let permission = await checkDigestNotificationPermission(adapter);
  if (permission === 'default' && requestPermissionIfNeeded) {
    permission = await requestDigestNotificationPermission(adapter);
  }

  if (permission === 'denied') {
    return {
      scheduled: false,
      mode: 'permission_denied',
      permission,
      detail:
        'Permission de notification refusée. Activez les notifications pour BOUTIKA-GESTION dans les réglages de votre appareil.',
    };
  }

  if (!adapter.isNativePlatform()) {
    return {
      scheduled: permission === 'granted',
      mode: 'web_fallback',
      permission,
      detail:
        permission === 'granted'
          ? `Mode navigateur/PWA : alerte locale active à ${settings.time} tant que l’application ou son Service Worker est actif.`
          : `Mode navigateur/PWA : autorisez les notifications pour recevoir l’alerte de ${settings.time}.`,
    };
  }

  if (permission !== 'granted') {
    return {
      scheduled: false,
      mode: 'permission_denied',
      permission,
      detail: 'Autorisez les notifications Android pour programmer le rappel automatique.',
    };
  }

  try {
    await ensureDigestAndroidChannel(adapter);
    const id = digestNotificationId(boutiqueId, 'scheduled');
    const notification: LocalNotificationSchema = {
      id,
      title: `BOUTIKA-GESTION — Bilan quotidien (${settings.time})`,
      body: `${shopName} : il est ${settings.time}. Touchez pour générer le PDF et partager sur WhatsApp.`,
      channelId: DIGEST_CHANNEL_ID,
      schedule: {
        on: {
          hour: timeParts.hour,
          minute: timeParts.minute,
        },
        repeats: true,
        allowWhileIdle: true,
      },
      // Programmation standard sans forcer l'écran spécial SCHEDULE_EXACT_ALARM (Android 12+)
      isExactNotification: false,
      autoCancel: true,
      foreground: true,
      extra: {
        kind: DIGEST_NOTIF_KIND_REMINDER,
        boutiqueId,
        scheduledTime: settings.time,
        recipientPhone: settings.recipientPhone,
      },
    };

    const res = await adapter.schedule({ notifications: [notification] });
    const scheduledId = res.notifications[0]?.id ?? id;
    return {
      scheduled: true,
      mode: 'android_native',
      permission,
      notificationId: scheduledId,
      detail: `Notification Android programmée chaque jour à ${settings.time} (heure locale de l’appareil, hors ligne).`,
    };
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'Erreur Android LocalNotifications';
    return {
      scheduled: false,
      mode: 'error',
      permission,
      detail: `Impossible de programmer la notification Android : ${reason}`,
    };
  }
}

export async function notifyDailyPdfReady(
  params: {
    boutiqueId: string;
    boutiqueName: string;
    dateKey: DateKey;
    time: string;
    fileName: string;
    nativeUri?: string;
    whatsappUrl: string | null;
    summaryPreview: string;
    recipientPhone: string;
  },
  adapter: NativeNotificationsAdapter = defaultAdapter,
): Promise<{ notified: boolean; detail: string }> {
  const shop = params.boutiqueName.trim() || 'Ma boutique';
  const title = `BOUTIKA-GESTION — Bilan quotidien (${shop})`;
  const body = 'Votre bilan quotidien est prêt. Touchez pour le partager.';

  if (adapter.isNativePlatform()) {
    const perm = await checkDigestNotificationPermission(adapter);
    if (perm !== 'granted') {
      return {
        notified: false,
        detail: 'Permission notification refusée sur Android (PDF prêt dans l’application).',
      };
    }
    try {
      await ensureDigestAndroidChannel(adapter);
      const id = digestNotificationId(params.boutiqueId, 'pdf_ready');
      try {
        await adapter.cancel({ notifications: [{ id }] });
      } catch {
        // Ignore if absent
      }
      await adapter.schedule({
        notifications: [
          {
            id,
            title,
            body,
            channelId: DIGEST_CHANNEL_ID,
            schedule: { at: new Date(Date.now() + 800), allowWhileIdle: true },
            isExactNotification: false,
            autoCancel: true,
            foreground: true,
            extra: {
              kind: DIGEST_NOTIF_KIND_PDF_READY,
              boutiqueId: params.boutiqueId,
              dateKey: params.dateKey,
              fileName: params.fileName,
              nativeUri: params.nativeUri || '',
              recipientPhone: params.recipientPhone,
            },
          },
        ],
      });
      return { notified: true, detail: body };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur notification Android';
      return { notified: false, detail: msg };
    }
  }

  const ok = await dispatchDailyDigestNotification({
    boutiqueName: shop,
    time: params.time,
    whatsappUrl: params.whatsappUrl,
    summaryPreview: params.summaryPreview,
    pdfReady: true,
  });
  return {
    notified: ok,
    detail: ok
      ? body
      : 'PDF généré dans l’application (notifications navigateur non autorisées ou indisponibles).',
  };
}

export async function notifyDailyPdfFailed(
  params: {
    boutiqueId: string;
    boutiqueName: string;
    dateKey: DateKey;
    time: string;
    errorReason: string;
  },
  adapter: NativeNotificationsAdapter = defaultAdapter,
): Promise<boolean> {
  const shop = params.boutiqueName.trim() || 'Ma boutique';
  const title = `BOUTIKA-GESTION — Échec préparation PDF`;
  const body = `Impossible de préparer le bilan PDF (${params.errorReason}). Ouvrez BOUTIKA pour réessayer.`;

  if (adapter.isNativePlatform()) {
    const perm = await checkDigestNotificationPermission(adapter);
    if (perm !== 'granted') return false;
    try {
      await ensureDigestAndroidChannel(adapter);
      const id = digestNotificationId(params.boutiqueId, 'pdf_error');
      await adapter.schedule({
        notifications: [
          {
            id,
            title,
            body,
            channelId: DIGEST_CHANNEL_ID,
            schedule: { at: new Date(Date.now() + 800), allowWhileIdle: true },
            isExactNotification: false,
            autoCancel: true,
            foreground: true,
            extra: {
              kind: DIGEST_NOTIF_KIND_PDF_ERROR,
              boutiqueId: params.boutiqueId,
              dateKey: params.dateKey,
            },
          },
        ],
      });
      return true;
    } catch {
      return false;
    }
  }

  return dispatchDailyDigestNotification({
    boutiqueName: shop,
    time: params.time,
    whatsappUrl: null,
    summaryPreview: '',
    pdfFailed: true,
    errorReason: body,
  });
}

export async function sendTestDigestNotification(
  params: {
    boutiqueId: string;
    boutiqueName: string;
    time: string;
    recipientPhone: string;
  },
  adapter: NativeNotificationsAdapter = defaultAdapter,
): Promise<{ ok: boolean; permission: NormalizedPermissionState; message: string }> {
  const shop = params.boutiqueName.trim() || 'Ma boutique';
  let perm = await checkDigestNotificationPermission(adapter);
  if (perm === 'default') {
    perm = await requestDigestNotificationPermission(adapter);
  }
  if (perm === 'denied') {
    return {
      ok: false,
      permission: perm,
      message:
        'Test impossible : la permission de notification a été refusée. Activez-la dans les paramètres.',
    };
  }
  if (perm === 'unsupported') {
    return {
      ok: false,
      permission: perm,
      message:
        'Cet environnement navigateur ne supporte pas les notifications système. Utilisez l’aperçu et le bouton « Partager PDF sur WhatsApp » directement.',
    };
  }

  if (adapter.isNativePlatform()) {
    try {
      await ensureDigestAndroidChannel(adapter);
      const id = digestNotificationId(params.boutiqueId, 'test');
      try {
        await adapter.cancel({ notifications: [{ id }] });
      } catch {
        // Ignore
      }
      await adapter.schedule({
        notifications: [
          {
            id,
            title: `BOUTIKA-GESTION — Test rappel (${shop})`,
            body: 'Votre bilan quotidien est prêt. Touchez pour le partager.',
            channelId: DIGEST_CHANNEL_ID,
            schedule: { at: new Date(Date.now() + 1200), allowWhileIdle: true },
            isExactNotification: false,
            autoCancel: true,
            foreground: true,
            extra: {
              kind: DIGEST_NOTIF_KIND_TEST,
              boutiqueId: params.boutiqueId,
              recipientPhone: params.recipientPhone,
            },
          },
        ],
      });
      return {
        ok: true,
        permission: perm,
        message:
          'Notification de test Android déclenchée : touchez-la pour vérifier l’ouverture du bilan et le partage WhatsApp.',
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur Android';
      return {
        ok: false,
        permission: perm,
        message: `Erreur lors du test de notification Android : ${msg}`,
      };
    }
  }

  const ok = await dispatchDailyDigestNotification({
    boutiqueName: shop,
    time: params.time,
    whatsappUrl: buildWhatsAppLink(params.recipientPhone, `Test bilan BOUTIKA (${shop})`),
    summaryPreview: `Test de rappel pour ${shop}`,
    pdfReady: true,
  });
  return {
    ok,
    permission: perm,
    message: ok
      ? 'Notification de test envoyée dans votre navigateur/PWA.'
      : 'Impossible d’afficher la notification de test dans ce navigateur.',
  };
}

export interface DigestNotificationTapPayload {
  kind: DigestNotificationKind | 'unknown';
  boutiqueId?: string;
  dateKey?: string;
  fileName?: string;
  nativeUri?: string;
  recipientPhone?: string;
}

export function listenDigestNotificationTaps(
  onTap: (payload: DigestNotificationTapPayload) => void,
  adapter: NativeNotificationsAdapter = defaultAdapter,
): () => void {
  if (!adapter.isNativePlatform()) {
    return () => {};
  }

  let handle: PluginListenerHandle | null = null;
  let disposed = false;

  void adapter
    .addActionListener((action) => {
      const extra = (action.notification?.extra ?? {}) as Record<string, unknown>;
      const rawKind = typeof extra.kind === 'string' ? extra.kind : '';
      if (!rawKind.startsWith('boutika-daily-digest')) return;
      onTap({
        kind: rawKind as DigestNotificationKind,
        boutiqueId: typeof extra.boutiqueId === 'string' ? extra.boutiqueId : undefined,
        dateKey: typeof extra.dateKey === 'string' ? extra.dateKey : undefined,
        fileName: typeof extra.fileName === 'string' ? extra.fileName : undefined,
        nativeUri: typeof extra.nativeUri === 'string' ? extra.nativeUri : undefined,
        recipientPhone:
          typeof extra.recipientPhone === 'string' ? extra.recipientPhone : undefined,
      });
    })
    .then((h) => {
      if (disposed) {
        void h.remove();
      } else {
        handle = h;
      }
    })
    .catch(() => {
      // Ignore if plugin unavailable
    });

  return () => {
    disposed = true;
    if (handle) {
      void handle.remove();
      handle = null;
    }
  };
}

export interface PreparedDigestBundle {
  dateKey: DateKey;
  boutiqueId: string;
  boutiqueName: string;
  periodsLabel: string;
  reports: BilanReport[];
  dayBilan: BilanReport;
  dailyReport: DailyActionsReport;
  stockSummary: ReturnType<typeof analyzeStockStatus>;
  creditsSummary: ClientDebtsSummary;
  fullMessage: string;
  shortWhatsAppText: string;
  whatsappUrl: string | null;
  recipientPhoneNormalized: string | null;
  recipientPhoneValid: boolean;
  isOfflineData: boolean;
  isIncompleteData: boolean;
  dataStatusNotice?: string;
  pdfOk: boolean;
  pdfFileName: string;
  pdfBytes?: Uint8Array;
  pdfNativeUri?: string;
  pdfByteLength: number;
  pdfError?: string;
}

export async function prepareLiveDailyDigestBundle(params: {
  boutique: BoutiqueProfile;
  ownerName?: string;
  sales: BoutikaSale[];
  expenses: BoutikaExpense[];
  products: BoutikaProduct[];
  orders: BoutikaOrder[];
  movements: StockMovement[];
  clients: BoutikaClient[];
  today: DateKey;
  generatedAtStamp: string;
  settings: DailyDigestSettings;
  isCloudMode: boolean;
  isOnline: boolean;
  dataLoading?: boolean;
  includePdf?: boolean;
}): Promise<PreparedDigestBundle> {
  const {
    boutique,
    ownerName,
    sales,
    expenses,
    products,
    orders,
    movements,
    clients,
    today,
    generatedAtStamp,
    settings,
    isCloudMode,
    isOnline,
    dataLoading = false,
    includePdf = settings.includePdf !== false,
  } = params;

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

  const stockSummary = analyzeStockStatus(scopedProducts);
  const creditsSummary = summarizeClientDebts(scopedClients, scopedSales);

  const isOfflineData = !isOnline;
  const isIncompleteData = Boolean(dataLoading);
  let dataStatusNotice: string | undefined;
  if (isIncompleteData) {
    dataStatusNotice =
      'DONNÉES EN COURS DE SYNCHRONISATION : ce bilan peut être incomplet et ne doit pas être considéré comme définitif.';
  } else if (isOfflineData) {
    dataStatusNotice = isCloudMode
      ? 'MODE HORS LIGNE : bilan calculé sur les données locales en cache (peut différer si d’autres appareils ont saisi des ventes).'
      : 'MODE HORS LIGNE : bilan calculé uniquement à partir des données enregistrées localement sur cet appareil.';
  }

  const baseMessage = formatBilanMessage(reports, {
    boutiqueName: boutique.name,
    isLocalMode: !isCloudMode,
  });
  const fullMessage = dataStatusNotice
    ? `⚠️ ${dataStatusNotice}\n\n${baseMessage}`
    : baseMessage;

  const dailyReport = collectDailyActions(today, {
    boutiqueName: boutique.name,
    sales: scopedSales,
    orders: scopedOrders,
    movements: scopedMovements,
    expenses: scopedExpenses,
  });

  const baseShort = formatDailyActionsWhatsAppText(dailyReport, {
    isLocalMode: !isCloudMode,
  });
  const shortLines = [
    `📊 *Bilan du ${today} — ${boutique.name || 'Ma boutique'}*`,
    `💰 Ventes : ${formatFCFA(dayBilan.revenue)} (${dayBilan.salesCount}) · Dépenses : ${formatFCFA(dayBilan.expenses)}`,
    `✅ Bénéfice estimé : ${formatFCFA(dayBilan.netProfit)}${dayBilan.unknownCostLines > 0 ? ' (partiel)' : ''}`,
    stockSummary.outOfStock.length > 0 || stockSummary.lowStockOnly.length > 0
      ? `⚠️ Stock : ${stockSummary.outOfStock.length} rupture(s), ${stockSummary.lowStockOnly.length} seuil(s) bas`
      : `📦 Stock : ${stockSummary.totalProductsCount} article(s) suivis`,
    creditsSummary.totalDebt > 0
      ? `💳 Crédits clients dus : ${formatFCFA(creditsSummary.totalDebt)} (${creditsSummary.debtors.length} client(s))`
      : null,
    dataStatusNotice ? `⚠️ ${dataStatusNotice}` : null,
    '',
    '📎 Veuillez trouver le bilan PDF complet ci-joint.',
    !isCloudMode ? 'BOUTIKA-GESTION (Mode local)' : null,
  ].filter((x): x is string => Boolean(x !== null));

  const shortWhatsAppText = shortLines.join('\n') || baseShort;

  const recipientPhoneNormalized = normalizeBfPhone(settings.recipientPhone);
  const recipientPhoneValid = recipientPhoneNormalized !== null;
  const whatsappUrl = buildWhatsAppLink(settings.recipientPhone, fullMessage);
  const periodsLabel = periods
    .map((p) => (p.kind === 'day' ? 'Jour' : p.kind === 'month' ? 'Mois' : 'Année'))
    .join(' + ');

  const pdfFileName = buildDailyPdfFileName(today, boutique.id);

  if (!includePdf) {
    return {
      dateKey: today,
      boutiqueId: boutique.id,
      boutiqueName: boutique.name,
      periodsLabel,
      reports,
      dayBilan,
      dailyReport,
      stockSummary,
      creditsSummary,
      fullMessage,
      shortWhatsAppText,
      whatsappUrl,
      recipientPhoneNormalized,
      recipientPhoneValid,
      isOfflineData,
      isIncompleteData,
      dataStatusNotice,
      pdfOk: false,
      pdfFileName,
      pdfByteLength: 0,
    };
  }

  try {
    const pdfBytes = generateDailyActionsPdf(dailyReport, {
      boutiqueName: boutique.name || 'Ma boutique',
      ownerName: ownerName?.trim() || boutique.ownerName || 'Commerçant',
      city: boutique.city || 'Burkina Faso',
      whatsappPhone: settings.recipientPhone,
      generatedAtStamp,
      isLocalMode: !isCloudMode,
      bilan: dayBilan,
      stockSummary: {
        totalProductsCount: stockSummary.totalProductsCount,
        outOfStock: stockSummary.outOfStock.map((p) => ({ name: p.name, quantity: p.quantity })),
        lowStockOnly: stockSummary.lowStockOnly.map((p) => ({
          name: p.name,
          quantity: p.quantity,
          alertThreshold: p.alertThreshold,
        })),
      },
      creditsSummary,
      dataStatusNotice,
    });

    if (!validatePdfBytes(pdfBytes)) {
      return {
        dateKey: today,
        boutiqueId: boutique.id,
        boutiqueName: boutique.name,
        periodsLabel,
        reports,
        dayBilan,
        dailyReport,
        stockSummary,
        creditsSummary,
        fullMessage,
        shortWhatsAppText,
        whatsappUrl,
        recipientPhoneNormalized,
        recipientPhoneValid,
        isOfflineData,
        isIncompleteData,
        dataStatusNotice,
        pdfOk: false,
        pdfFileName,
        pdfByteLength: 0,
        pdfError: 'La vérification du PDF généré a échoué (document vide ou invalide).',
      };
    }

    const saved = await saveDailyPdfLocally({ fileName: pdfFileName, bytes: pdfBytes });
    if (!saved.ok) {
      return {
        dateKey: today,
        boutiqueId: boutique.id,
        boutiqueName: boutique.name,
        periodsLabel,
        reports,
        dayBilan,
        dailyReport,
        stockSummary,
        creditsSummary,
        fullMessage,
        shortWhatsAppText,
        whatsappUrl,
        recipientPhoneNormalized,
        recipientPhoneValid,
        isOfflineData,
        isIncompleteData,
        dataStatusNotice,
        pdfOk: false,
        pdfFileName,
        pdfBytes,
        pdfByteLength: pdfBytes.length,
        pdfError: saved.error || 'Impossible d’enregistrer le PDF localement.',
      };
    }

    return {
      dateKey: today,
      boutiqueId: boutique.id,
      boutiqueName: boutique.name,
      periodsLabel,
      reports,
      dayBilan,
      dailyReport,
      stockSummary,
      creditsSummary,
      fullMessage,
      shortWhatsAppText,
      whatsappUrl,
      recipientPhoneNormalized,
      recipientPhoneValid,
      isOfflineData,
      isIncompleteData,
      dataStatusNotice,
      pdfOk: true,
      pdfFileName,
      pdfBytes,
      pdfNativeUri: saved.uri,
      pdfByteLength: saved.byteLength,
    };
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'Erreur inattendue lors de la création du PDF';
    return {
      dateKey: today,
      boutiqueId: boutique.id,
      boutiqueName: boutique.name,
      periodsLabel,
      reports,
      dayBilan,
      dailyReport,
      stockSummary,
      creditsSummary,
      fullMessage,
      shortWhatsAppText,
      whatsappUrl,
      recipientPhoneNormalized,
      recipientPhoneValid,
      isOfflineData,
      isIncompleteData,
      dataStatusNotice,
      pdfOk: false,
      pdfFileName,
      pdfByteLength: 0,
      pdfError: reason,
    };
  }
}
