import { describe, expect, it, vi } from 'vitest';
import type { ActionPerformed, ScheduleOptions } from '@capacitor/local-notifications';
import type {
  BoutikaClient,
  BoutikaExpense,
  BoutikaProduct,
  BoutikaSale,
  BoutiqueProfile,
} from '../../types/boutika';
import type { DailyDigestSettings } from '../../utils/digestSchedule';
import {
  cancelNativeDigestSchedule,
  DIGEST_NOTIF_KIND_REMINDER,
  DIGEST_NOTIF_KIND_TEST,
  digestNotificationId,
  listenDigestNotificationTaps,
  type NativeNotificationsAdapter,
  notifyDailyPdfFailed,
  notifyDailyPdfReady,
  prepareLiveDailyDigestBundle,
  sendTestDigestNotification,
  syncNativeDigestSchedule,
} from '../localDigestNotifications';

function createMockNativeAdapter(
  overrides: Partial<NativeNotificationsAdapter> = {},
): NativeNotificationsAdapter & {
  pendingIds: number[];
  scheduledPayloads: unknown[];
  cancelledPayloads: unknown[];
  emitTap: (action: ActionPerformed) => void;
} {
  let tapHandler: ((action: ActionPerformed) => void) | null = null;
  const state = {
    pendingIds: [] as number[],
    scheduledPayloads: [] as unknown[],
    cancelledPayloads: [] as unknown[],
  };

  const adapter: NativeNotificationsAdapter & {
    pendingIds: number[];
    scheduledPayloads: unknown[];
    cancelledPayloads: unknown[];
    emitTap: (action: ActionPerformed) => void;
  } = {
    pendingIds: state.pendingIds,
    scheduledPayloads: state.scheduledPayloads,
    cancelledPayloads: state.cancelledPayloads,
    emitTap: (action) => {
      tapHandler?.(action);
    },
    isNativePlatform: () => true,
    getPlatform: () => 'android',
    createChannel: vi.fn(async () => {}),
    checkPermissions: vi.fn(async () => ({ display: 'granted' as const })),
    requestPermissions: vi.fn(async () => ({ display: 'granted' as const })),
    getPending: vi.fn(async () => ({
      notifications: state.pendingIds.map((id) => ({
        id,
        title: 'Pending',
        body: 'Pending',
        extra: { kind: DIGEST_NOTIF_KIND_REMINDER },
      })),
    })),
    schedule: vi.fn(async (options: ScheduleOptions) => {
      state.scheduledPayloads.push(options);
      for (const n of options.notifications) {
        if (!state.pendingIds.includes(n.id)) state.pendingIds.push(n.id);
      }
      return { notifications: options.notifications.map((n) => ({ id: n.id })) };
    }),
    cancel: vi.fn(async (options: { notifications: { id: number }[] }) => {
      state.cancelledPayloads.push(options);
      const rm = new Set(options.notifications.map((n) => n.id));
      state.pendingIds = state.pendingIds.filter((id) => !rm.has(id));
    }),
    addActionListener: vi.fn(async (cb) => {
      tapHandler = cb;
      return {
        remove: async () => {
          tapHandler = null;
        },
      };
    }),
    ...overrides,
  };

  return adapter;
}

const SAMPLE_SETTINGS: DailyDigestSettings = {
  enabled: true,
  time: '19:30',
  recipientPhone: '+226 70 12 34 56',
  appendMonthEnd: true,
  appendYearEnd: true,
  includePdf: true,
  lastTriggeredDate: null,
  lastTriggeredSlot: null,
  lastTriggeredBoutiqueId: null,
};

const SAMPLE_BOUTIQUE: BoutiqueProfile = {
  id: 'BTK-TEST-1',
  subdomainSlug: 'boutique-test',
  name: 'Boutique Faso Test',
  logoPreset: 'gold-loom',
  ownerName: 'Oumarou Sawadogo',
  phone: '+226 70 12 34 56',
  city: 'Ouagadougou',
  address: 'Secteur 15',
  openingHours: '08:00 - 20:00',
  category: 'Alimentation & Mode',
  acceptedPayments: ['Espèces', 'Orange Money', 'Crédit client'],
  currency: 'F CFA',
};

const SAMPLE_PRODUCTS: BoutikaProduct[] = [
  {
    id: 'PRD-1',
    boutiqueId: 'BTK-TEST-1',
    name: 'Riz parfumé 25kg',
    description: 'Sac 25kg',
    imageUrl: '',
    category: 'Céréales',
    costPrice: 12000,
    sellingPrice: 15000,
    quantity: 0,
    alertThreshold: 3,
    createdAt: '2026-11-01',
  },
  {
    id: 'PRD-2',
    boutiqueId: 'BTK-TEST-1',
    name: 'Huile 5L',
    description: 'Bidon',
    imageUrl: '',
    category: 'Huiles',
    costPrice: 4000,
    sellingPrice: 5500,
    quantity: 2,
    alertThreshold: 4,
    createdAt: '2026-11-01',
  },
];

const SAMPLE_SALES: BoutikaSale[] = [
  {
    id: 'VNT-101',
    boutiqueId: 'BTK-TEST-1',
    items: [
      {
        productId: 'PRD-2',
        productName: 'Huile 5L',
        quantity: 2,
        unitPrice: 5500,
        unitCost: 4000,
        lineTotal: 11000,
      },
    ],
    subtotal: 11000,
    discount: 0,
    total: 11000,
    paymentMethod: 'Crédit client',
    paidAmount: 5000,
    creditRemaining: 6000,
    clientName: 'Mariam Kaboré',
    status: 'Validée',
    createdAt: '2026-12-01 14:20',
  },
];

const SAMPLE_EXPENSES: BoutikaExpense[] = [
  {
    id: 'DEP-1',
    boutiqueId: 'BTK-TEST-1',
    label: 'Facture électricité',
    category: 'Énergie',
    amount: 1500,
    date: '2026-12-01',
  },
];

const SAMPLE_CLIENTS: BoutikaClient[] = [
  {
    id: 'CLI-1',
    boutiqueId: 'BTK-TEST-1',
    name: 'Mariam Kaboré',
    phone: '+226 70 99 88 77',
    city: 'Ouagadougou',
    totalSpent: 11000,
    ordersCount: 1,
    creditBalance: 6000,
    lastVisit: '2026-12-01',
  },
];

describe('localDigestNotifications', () => {
  it('programme une notification locale Android répétée à l’heure choisie sans alarme exacte forcée', async () => {
    const adapter = createMockNativeAdapter();
    const outcome = await syncNativeDigestSchedule(
      {
        boutiqueId: SAMPLE_BOUTIQUE.id,
        boutiqueName: SAMPLE_BOUTIQUE.name,
        settings: SAMPLE_SETTINGS,
      },
      adapter,
    );

    expect(outcome.scheduled).toBe(true);
    expect(outcome.mode).toBe('android_native');
    expect(outcome.notificationId).toBe(digestNotificationId(SAMPLE_BOUTIQUE.id, 'scheduled'));
    expect(adapter.createChannel).toHaveBeenCalledTimes(1);
    expect(adapter.cancel).toHaveBeenCalledTimes(1);
    expect(adapter.schedule).toHaveBeenCalledTimes(1);

    const callArg = adapter.scheduledPayloads[0] as {
      notifications: {
        isExactNotification: boolean;
        schedule: { on: { hour: number; minute: number }; repeats: boolean; allowWhileIdle: boolean };
      }[];
    };
    const n = callArg.notifications[0];
    expect(n.isExactNotification).toBe(false);
    expect(n.schedule.on).toEqual({ hour: 19, minute: 30 });
    expect(n.schedule.repeats).toBe(true);
    expect(n.schedule.allowWhileIdle).toBe(true);
  });

  it('annule l’ancienne programmation lors d’un changement d’heure et lors de la désactivation', async () => {
    const adapter = createMockNativeAdapter();
    await syncNativeDigestSchedule(
      {
        boutiqueId: SAMPLE_BOUTIQUE.id,
        boutiqueName: SAMPLE_BOUTIQUE.name,
        settings: SAMPLE_SETTINGS,
      },
      adapter,
    );
    const updated = await syncNativeDigestSchedule(
      {
        boutiqueId: SAMPLE_BOUTIQUE.id,
        boutiqueName: SAMPLE_BOUTIQUE.name,
        settings: { ...SAMPLE_SETTINGS, time: '21:15' },
      },
      adapter,
    );
    expect(updated.scheduled).toBe(true);
    expect(adapter.cancel).toHaveBeenCalledTimes(2);
    expect(adapter.schedule).toHaveBeenCalledTimes(2);

    const disabled = await syncNativeDigestSchedule(
      {
        boutiqueId: SAMPLE_BOUTIQUE.id,
        boutiqueName: SAMPLE_BOUTIQUE.name,
        settings: { ...SAMPLE_SETTINGS, enabled: false },
      },
      adapter,
    );
    expect(disabled.scheduled).toBe(false);
    expect(disabled.mode).toBe('disabled');
    expect(adapter.cancel).toHaveBeenCalledTimes(3);
    expect(adapter.schedule).toHaveBeenCalledTimes(2);
  });

  it('gère les permissions refusées et les erreurs Android proprement sans crash', async () => {
    const deniedAdapter = createMockNativeAdapter({
      checkPermissions: vi.fn(async () => ({ display: 'denied' as const })),
    });
    const deniedOutcome = await syncNativeDigestSchedule(
      {
        boutiqueId: SAMPLE_BOUTIQUE.id,
        boutiqueName: SAMPLE_BOUTIQUE.name,
        settings: SAMPLE_SETTINGS,
      },
      deniedAdapter,
    );
    expect(deniedOutcome.scheduled).toBe(false);
    expect(deniedOutcome.mode).toBe('permission_denied');

    const errorAdapter = createMockNativeAdapter({
      schedule: vi.fn(async () => {
        throw new Error('Android AlarmManager unavailable');
      }),
    });
    const errorOutcome = await syncNativeDigestSchedule(
      {
        boutiqueId: SAMPLE_BOUTIQUE.id,
        boutiqueName: SAMPLE_BOUTIQUE.name,
        settings: SAMPLE_SETTINGS,
      },
      errorAdapter,
    );
    expect(errorOutcome.scheduled).toBe(false);
    expect(errorOutcome.mode).toBe('error');
    expect(errorOutcome.detail).toContain('Android AlarmManager unavailable');
  });

  it('émet une notification de test et capture le clic utilisateur sur Android', async () => {
    const adapter = createMockNativeAdapter();
    const taps: string[] = [];
    const unsubscribe = listenDigestNotificationTaps((payload) => {
      taps.push(`${payload.kind}:${payload.boutiqueId ?? ''}`);
    }, adapter);

    const testRes = await sendTestDigestNotification(
      {
        boutiqueId: SAMPLE_BOUTIQUE.id,
        boutiqueName: SAMPLE_BOUTIQUE.name,
        time: '19:30',
        recipientPhone: '+226 70 12 34 56',
      },
      adapter,
    );
    expect(testRes.ok).toBe(true);

    // Simuler le clic utilisateur sur la notification
    await Promise.resolve();
    adapter.emitTap({
      actionId: 'tap',
      notification: {
        id: digestNotificationId(SAMPLE_BOUTIQUE.id, 'test'),
        title: 'Test',
        body: 'Votre bilan quotidien est prêt. Touchez pour le partager.',
        extra: {
          kind: DIGEST_NOTIF_KIND_TEST,
          boutiqueId: SAMPLE_BOUTIQUE.id,
        },
      },
    });
    expect(taps).toEqual([`${DIGEST_NOTIF_KIND_TEST}:${SAMPLE_BOUTIQUE.id}`]);

    const readyRes = await notifyDailyPdfReady(
      {
        boutiqueId: SAMPLE_BOUTIQUE.id,
        boutiqueName: SAMPLE_BOUTIQUE.name,
        dateKey: '2026-12-01',
        time: '19:30',
        fileName: 'bilan.pdf',
        whatsappUrl: 'https://wa.me/22670123456',
        summaryPreview: 'Résumé',
        recipientPhone: '+226 70 12 34 56',
      },
      adapter,
    );
    expect(readyRes.notified).toBe(true);
    expect(readyRes.detail).toBe('Votre bilan quotidien est prêt. Touchez pour le partager.');

    const failNotified = await notifyDailyPdfFailed(
      {
        boutiqueId: SAMPLE_BOUTIQUE.id,
        boutiqueName: SAMPLE_BOUTIQUE.name,
        dateKey: '2026-12-01',
        time: '19:30',
        errorReason: 'Stockage saturé',
      },
      adapter,
    );
    expect(failNotified).toBe(true);

    const cancelRes = await cancelNativeDigestSchedule(SAMPLE_BOUTIQUE.id, adapter);
    expect(cancelRes.cancelledIds.length).toBeGreaterThan(0);

    unsubscribe();
  });

  it('prépare le bilan live et le PDF complet (finances, stock, crédits) y compris hors ligne avec avertissement explicite', async () => {
    const bundle = await prepareLiveDailyDigestBundle({
      boutique: SAMPLE_BOUTIQUE,
      ownerName: SAMPLE_BOUTIQUE.ownerName,
      sales: SAMPLE_SALES,
      expenses: SAMPLE_EXPENSES,
      products: SAMPLE_PRODUCTS,
      orders: [],
      movements: [],
      clients: SAMPLE_CLIENTS,
      today: '2026-12-01',
      generatedAtStamp: '2026-12-01 19:30',
      settings: SAMPLE_SETTINGS,
      isCloudMode: false,
      isOnline: false,
      dataLoading: false,
      includePdf: true,
    });

    expect(bundle.pdfOk).toBe(true);
    expect(bundle.pdfByteLength).toBeGreaterThan(500);
    expect(bundle.dayBilan.revenue).toBe(11000);
    expect(bundle.dayBilan.expenses).toBe(1500);
    expect(bundle.dayBilan.netProfit).toBe(1500); // Marge brute 3000 - dépenses 1500
    expect(bundle.stockSummary.outOfStock).toHaveLength(1);
    expect(bundle.stockSummary.lowStockOnly).toHaveLength(1);
    expect(bundle.creditsSummary.totalDebt).toBe(6000);
    expect(bundle.recipientPhoneValid).toBe(true);
    expect(bundle.isOfflineData).toBe(true);
    expect(bundle.dataStatusNotice).toContain('MODE HORS LIGNE');
    expect(bundle.fullMessage).toContain('MODE HORS LIGNE');
    expect(bundle.shortWhatsAppText).toContain('6 000 F CFA');
    expect(bundle.whatsappUrl).toContain('https://wa.me/22670123456?text=');
  });

  it('signale un numéro WhatsApp invalide tout en préparant le PDF partageable', async () => {
    const bundle = await prepareLiveDailyDigestBundle({
      boutique: SAMPLE_BOUTIQUE,
      sales: SAMPLE_SALES,
      expenses: SAMPLE_EXPENSES,
      products: SAMPLE_PRODUCTS,
      orders: [],
      movements: [],
      clients: SAMPLE_CLIENTS,
      today: '2026-12-01',
      generatedAtStamp: '2026-12-01 19:30',
      settings: { ...SAMPLE_SETTINGS, recipientPhone: '1234' },
      isCloudMode: true,
      isOnline: true,
      dataLoading: true,
      includePdf: true,
    });

    expect(bundle.recipientPhoneValid).toBe(false);
    expect(bundle.whatsappUrl).toBeNull();
    expect(bundle.isIncompleteData).toBe(true);
    expect(bundle.dataStatusNotice).toContain('SYNCHRONISATION');
    expect(bundle.pdfOk).toBe(true);
  });
});
