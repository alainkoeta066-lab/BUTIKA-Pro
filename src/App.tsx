/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { SplashScreen } from '@capacitor/splash-screen';
import { StatusBar, Style } from '@capacitor/status-bar';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AdminConsoleView } from './components/boutika/AdminConsoleView';
import { AuthAndBillingFlow } from './components/boutika/AuthAndBillingFlow';
import { MerchantShell } from './components/boutika/MerchantShell';
import { PublicLanding } from './components/boutika/PublicLanding';
import { useDailyDigestScheduler } from './hooks/useDailyDigestScheduler';
import { computeBilan, DateKey } from './utils/bilan';
import { DailyDigestSettings, digestPeriods, todayKey } from './utils/digestSchedule';
import { safeLoad, safeRemove, safeSave } from './utils/safeStorage';
import { buildWhatsAppLink, formatBilanMessage } from './utils/whatsapp';
import {
  IMG_PAGNE_WAX,
  INITIAL_ADMIN_MERCHANTS,
  INITIAL_AI_CONVERSATIONS,
  INITIAL_AI_PLATFORM_SETTINGS,
  INITIAL_AI_USAGE_LOGS,
  INITIAL_BOUTIQUE,
  INITIAL_CLIENTS,
  INITIAL_EXPENSES,
  INITIAL_MEMORIES,
  INITIAL_ORDERS,
  INITIAL_PLANS,
  INITIAL_PLATFORM_PAYMENTS,
  INITIAL_PRODUCTS,
  INITIAL_SALES,
  INITIAL_SESSIONS,
  INITIAL_STOCK_MOVEMENTS,
  INITIAL_SUBSCRIPTION,
  INITIAL_SUBSCRIPTION_PAYMENTS,
  INITIAL_SUPPLIERS,
} from './data/boutikaSeed';
import {
  AdminMerchantRecord,
  AiConversationThread,
  AiMessage,
  AiPendingAction,
  AiPlatformSettings,
  AiUsageLogEntry,
  AppSurface,
  BoutikaClient,
  BoutikaExpense,
  BoutikaOrder,
  BoutikaProduct,
  BoutikaSale,
  BoutiqueMemoryCategory,
  BoutiqueMemoryEntry,
  BoutiqueProfile,
  BoutiqueSupplier,
  DigestLogEntry,
  DigestLogStatus,
  MerchantSection,
  OwnerProfileRecord,
  PaymentMethodBF,
  PlanId,
  PlatformPaymentRecord,
  SaleLineItem,
  SessionRecord,
  StockMovement,
  SubscriptionPayment,
  SubscriptionPlan,
  SubscriptionRecord,
  SubscriptionStatus,
} from './types/boutika';

const DEMO_STORAGE_KEY = 'boutika-demo-state-v1';

interface PersistedDemoState {
  sales: BoutikaSale[];
  expenses: BoutikaExpense[];
  products: BoutikaProduct[];
  movements: StockMovement[];
  orders: BoutikaOrder[];
  clients: BoutikaClient[];
  memories: BoutiqueMemoryEntry[];
  digestSettings: DailyDigestSettings;
  digestLogs: DigestLogEntry[];
  ownerProfile?: OwnerProfileRecord;
  boutique?: BoutiqueProfile;
  subscription?: SubscriptionRecord;
  subscriptionPayments?: SubscriptionPayment[];
}

function defaultOwnerProfile(): OwnerProfileRecord {
  return {
    fullName: INITIAL_BOUTIQUE.ownerName,
    whatsappPhone: INITIAL_BOUTIQUE.phone,
    secondaryPhone: '',
    email: '',
    notes: '',
    passwordHash: null,
    passwordSalt: null,
    updatedAt: '2026-11-27',
  };
}

function defaultDigestSettings(): DailyDigestSettings {
  return {
    enabled: false,
    time: '19:00',
    recipientPhone: INITIAL_BOUTIQUE.phone,
    appendMonthEnd: true,
    appendYearEnd: true,
    lastTriggeredDate: null,
  };
}

function isPlainObj(u: unknown): u is Record<string, unknown> {
  return typeof u === 'object' && u !== null && !Array.isArray(u);
}

function isDigestSettingsValue(u: unknown): u is DailyDigestSettings {
  if (!isPlainObj(u)) return false;
  return (
    typeof u.enabled === 'boolean' &&
    typeof u.time === 'string' &&
    typeof u.recipientPhone === 'string' &&
    typeof u.appendMonthEnd === 'boolean' &&
    typeof u.appendYearEnd === 'boolean' &&
    (u.lastTriggeredDate === null || typeof u.lastTriggeredDate === 'string')
  );
}

function isOwnerProfileValue(u: unknown): u is OwnerProfileRecord {
  if (!isPlainObj(u)) return false;
  return (
    typeof u.fullName === 'string' &&
    typeof u.whatsappPhone === 'string' &&
    typeof u.secondaryPhone === 'string' &&
    typeof u.email === 'string' &&
    typeof u.notes === 'string' &&
    (u.passwordHash === null || typeof u.passwordHash === 'string') &&
    (u.passwordSalt === null || typeof u.passwordSalt === 'string') &&
    typeof u.updatedAt === 'string'
  );
}

function isPersistedDemoState(u: unknown): u is PersistedDemoState {
  if (!isPlainObj(u)) return false;
  if (u.ownerProfile !== undefined && !isOwnerProfileValue(u.ownerProfile)) {
    return false;
  }
  return (
    Array.isArray(u.sales) &&
    Array.isArray(u.expenses) &&
    Array.isArray(u.products) &&
    Array.isArray(u.movements) &&
    Array.isArray(u.orders) &&
    Array.isArray(u.clients) &&
    Array.isArray(u.memories) &&
    isDigestSettingsValue(u.digestSettings) &&
    Array.isArray(u.digestLogs)
  );
}

function nowTimestamp(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${d} ${hh}:${mm}`;
}

function todayDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDaysIso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + Math.max(1, days));
  return d.toISOString().slice(0, 10);
}

export default function App() {
  const [surface, setSurface] = useState<AppSurface>('public');
  const [merchantSection, setMerchantSection] = useState<MerchantSection>('dashboard');
  const [authMode, setAuthMode] = useState<'register' | 'login'>('register');
  const [authPlanId, setAuthPlanId] = useState<PlanId>('standard');

  const navStateRef = useRef({ surface, merchantSection });
  navStateRef.current = { surface, merchantSection };

  // Configuration native Capacitor (barre d'état, écran de démarrage, bouton Retour Android)
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    void (async () => {
      try {
        await StatusBar.setOverlaysWebView({ overlay: false });
        await StatusBar.setBackgroundColor({ color: '#080E1E' });
        await StatusBar.setStyle({ style: Style.Dark });
      } catch {
        // Ignoré sur WebView non supporté
      }
      try {
        await SplashScreen.hide();
      } catch {
        // Ignoré si déjà masqué
      }
    })();

    const backPromise = CapacitorApp.addListener('backButton', () => {
      const current = navStateRef.current;
      if (current.surface === 'merchant') {
        if (current.merchantSection !== 'dashboard') {
          setMerchantSection('dashboard');
          return;
        }
        setSurface('public');
        return;
      }
      if (current.surface === 'auth' || current.surface === 'onboarding' || current.surface === 'admin') {
        setSurface('public');
        return;
      }
      void CapacitorApp.exitApp();
    });

    return () => {
      void backPromise.then((handle) => handle.remove());
    };
  }, []);

  // Connectivité réelle du navigateur + simulateur hors ligne Phase 1
  const [browserOnline, setBrowserOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [isSimulatedOffline, setIsSimulatedOffline] = useState(false);

  useEffect(() => {
    const handleOnline = () => setBrowserOnline(true);
    const handleOffline = () => setBrowserOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const isOnline = browserOnline && !isSimulatedOffline;

  const initialDemo = useMemo(() => safeLoad(DEMO_STORAGE_KEY, isPersistedDemoState), []);

  // Shared Platform & Merchant Demo State (Phase 1 — UI/UX Interactive Prototype)
  const [plans, setPlans] = useState<SubscriptionPlan[]>(INITIAL_PLANS);
  const [platformSettings, setPlatformSettings] = useState<AiPlatformSettings>(
    INITIAL_AI_PLATFORM_SETTINGS,
  );
  const [boutique, setBoutique] = useState<BoutiqueProfile>(
    () => initialDemo?.boutique ?? INITIAL_BOUTIQUE,
  );
  const [subscription, setSubscription] = useState<SubscriptionRecord>(
    () => initialDemo?.subscription ?? INITIAL_SUBSCRIPTION,
  );
  const [subscriptionPayments, setSubscriptionPayments] = useState<SubscriptionPayment[]>(
    () => initialDemo?.subscriptionPayments ?? INITIAL_SUBSCRIPTION_PAYMENTS,
  );
  const [ownerProfile, setOwnerProfile] = useState<OwnerProfileRecord>(
    () => initialDemo?.ownerProfile ?? defaultOwnerProfile(),
  );

  const [products, setProducts] = useState<BoutikaProduct[]>(
    () => initialDemo?.products ?? INITIAL_PRODUCTS,
  );
  const [movements, setMovements] = useState<StockMovement[]>(
    () => initialDemo?.movements ?? INITIAL_STOCK_MOVEMENTS,
  );
  const [sales, setSales] = useState<BoutikaSale[]>(() => initialDemo?.sales ?? INITIAL_SALES);
  const [orders, setOrders] = useState<BoutikaOrder[]>(() => initialDemo?.orders ?? INITIAL_ORDERS);
  const [clients, setClients] = useState<BoutikaClient[]>(
    () => initialDemo?.clients ?? INITIAL_CLIENTS,
  );
  const [expenses, setExpenses] = useState<BoutikaExpense[]>(
    () => initialDemo?.expenses ?? INITIAL_EXPENSES,
  );
  const [suppliers] = useState<BoutiqueSupplier[]>(INITIAL_SUPPLIERS);
  const [memories, setMemories] = useState<BoutiqueMemoryEntry[]>(
    () => initialDemo?.memories ?? INITIAL_MEMORIES,
  );
  const [conversations, setConversations] =
    useState<AiConversationThread[]>(INITIAL_AI_CONVERSATIONS);
  const [usageLogs, setUsageLogs] = useState<AiUsageLogEntry[]>(INITIAL_AI_USAGE_LOGS);
  const [sessions, setSessions] = useState<SessionRecord[]>(INITIAL_SESSIONS);

  const [digestSettings, setDigestSettings] = useState<DailyDigestSettings>(
    () => initialDemo?.digestSettings ?? defaultDigestSettings(),
  );
  const [digestLogs, setDigestLogs] = useState<DigestLogEntry[]>(
    () => initialDemo?.digestLogs ?? [],
  );
  const [digestReadyBanner, setDigestReadyBanner] = useState<{
    message: string;
    whatsappUrl: string | null;
  } | null>(null);
  const [storageWarning, setStorageWarning] = useState(false);
  const [assistantPrefill, setAssistantPrefill] = useState<{ id: number; text: string } | null>(
    null,
  );

  const [merchants, setMerchants] = useState<AdminMerchantRecord[]>(INITIAL_ADMIN_MERCHANTS);
  const [platformPayments, setPlatformPayments] =
    useState<PlatformPaymentRecord[]>(INITIAL_PLATFORM_PAYMENTS);

  const currentToday = todayKey(new Date());

  // Sauvegarde locale différée (500 ms) sans bloquer l'application en cas d'échec
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const ok = safeSave(DEMO_STORAGE_KEY, {
        sales,
        expenses,
        products,
        movements,
        orders,
        clients,
        memories,
        digestSettings,
        digestLogs: digestLogs.slice(0, 10),
        ownerProfile,
        boutique,
        subscription,
        subscriptionPayments,
      } satisfies PersistedDemoState);
      setStorageWarning(!ok);
    }, 500);

    return () => window.clearTimeout(timer);
  }, [
    sales,
    expenses,
    products,
    movements,
    orders,
    clients,
    memories,
    digestSettings,
    digestLogs,
    ownerProfile,
    boutique,
    subscription,
    subscriptionPayments,
  ]);

  const handleRecordDigestAction = useCallback(
    (params: {
      dateKey: DateKey;
      recipientPhone: string;
      periodsLabel: string;
      message: string;
      status: DigestLogStatus;
    }) => {
      const entry: DigestLogEntry = {
        id: `DIG-${Date.now().toString().slice(-6)}`,
        dateKey: params.dateKey,
        triggeredAt: nowTimestamp(),
        recipientPhone: params.recipientPhone,
        periodsLabel: params.periodsLabel,
        message: params.message,
        status: params.status,
      };
      setDigestLogs((prev) => [entry, ...prev].slice(0, 10));
    },
    [],
  );

  const handleDigestDue = useCallback(
    (dueDateKey: DateKey) => {
      const scopedSales = sales.filter((s) => s.boutiqueId === boutique.id);
      const scopedExpenses = expenses.filter((e) => e.boutiqueId === boutique.id);
      const scopedProducts = products.filter((p) => p.boutiqueId === boutique.id);
      const periods = digestPeriods(dueDateKey, digestSettings);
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
      const whatsappUrl = buildWhatsAppLink(digestSettings.recipientPhone, message);
      const periodsLabel = periods
        .map((p) => (p.kind === 'day' ? 'Jour' : p.kind === 'month' ? 'Mois' : 'Année'))
        .join(' + ');

      setDigestSettings((prev) => ({ ...prev, lastTriggeredDate: dueDateKey }));
      handleRecordDigestAction({
        dateKey: dueDateKey,
        recipientPhone: digestSettings.recipientPhone,
        periodsLabel,
        message,
        status: 'Envoi automatique (simulation en démo)',
      });
      setDigestReadyBanner({ message, whatsappUrl });
    },
    [sales, expenses, products, boutique.id, boutique.name, digestSettings, handleRecordDigestAction],
  );

  useDailyDigestScheduler({
    settings: digestSettings,
    onDue: handleDigestDue,
  });

  const handleSaveOwnerProfile = useCallback(
    (nextOwner: OwnerProfileRecord, syncWhatsAppPhone: string) => {
      setOwnerProfile(nextOwner);
      setBoutique((prev) => ({
        ...prev,
        ownerName: nextOwner.fullName || prev.ownerName,
        phone: syncWhatsAppPhone || prev.phone,
      }));
      if (syncWhatsAppPhone) {
        setDigestSettings((prev) => ({
          ...prev,
          recipientPhone: syncWhatsAppPhone,
        }));
      }
    },
    [],
  );

  const handleResetDemo = () => {
    safeRemove(DEMO_STORAGE_KEY);
    setBoutique(INITIAL_BOUTIQUE);
    setSubscription(INITIAL_SUBSCRIPTION);
    setSubscriptionPayments(INITIAL_SUBSCRIPTION_PAYMENTS);
    setOwnerProfile(defaultOwnerProfile());
    setProducts(INITIAL_PRODUCTS);
    setMovements(INITIAL_STOCK_MOVEMENTS);
    setSales(INITIAL_SALES);
    setOrders(INITIAL_ORDERS);
    setClients(INITIAL_CLIENTS);
    setExpenses(INITIAL_EXPENSES);
    setMemories(INITIAL_MEMORIES);
    setDigestSettings(defaultDigestSettings());
    setDigestLogs([]);
    setDigestReadyBanner(null);
    setStorageWarning(false);
  };

  const handleQuickSendToAssistant = (phrase: string) => {
    setAssistantPrefill({ id: Date.now(), text: phrase });
    setMerchantSection('assistant');
  };

  const handleStartAuth = (mode: 'register' | 'login', planId: PlanId = 'standard') => {
    setAuthMode(mode);
    setAuthPlanId(planId);
    setSurface('auth');
  };

  const handleCompleteOnboarding = (params: {
    planId: PlanId;
    provider: 'Orange Money' | 'Moov Money' | 'Agrégateur UEMOA';
    boutique: BoutiqueProfile;
  }) => {
    const plan = plans.find((p) => p.id === params.planId) || plans[1];
    const start = todayDate();
    const exp = addDaysIso(plan.durationDays || 30);
    const refPrefix =
      params.provider === 'Orange Money'
        ? 'OM'
        : params.provider === 'Moov Money'
          ? 'MM'
          : 'AG';
    const reference = `${refPrefix}-${Date.now().toString().slice(-6)}`;

    setBoutique(params.boutique);
    setSubscription({
      planId: plan.id,
      status: 'Actif',
      startDate: start,
      expirationDate: exp,
      autoRenew: false,
    });

    const newPayment: SubscriptionPayment = {
      id: `PAY-BF-${Date.now().toString().slice(-4)}`,
      date: start,
      planName: plan.name,
      amountFCFA: plan.priceFCFA,
      provider: params.provider,
      reference,
      status: 'Confirmé (Démo)',
    };
    setSubscriptionPayments((prev) => [newPayment, ...prev]);

    const newPlatformTx: PlatformPaymentRecord = {
      id: `TX-BF-${Date.now().toString().slice(-4)}`,
      boutiqueName: params.boutique.name,
      ownerName: params.boutique.ownerName,
      planName: plan.name,
      amountFCFA: plan.priceFCFA,
      provider: params.provider,
      reference,
      date: nowTimestamp(),
      status: 'Confirmé (Démo)',
    };
    setPlatformPayments((prev) => [newPlatformTx, ...prev]);

    setMerchants((prev) =>
      prev.map((m) =>
        m.boutiqueId === params.boutique.id
          ? {
              ...m,
              boutiqueName: params.boutique.name,
              ownerName: params.boutique.ownerName,
              phone: params.boutique.phone,
              city: params.boutique.city,
              planId: plan.id,
              status: 'Actif',
              expirationDate: exp,
              monthlyRevenueFCFA: plan.priceFCFA,
            }
          : m,
      ),
    );

    setSurface('merchant');
  };

  const handleAddProduct = (p: Omit<BoutikaProduct, 'id' | 'boutiqueId' | 'createdAt'>) => {
    const newProd: BoutikaProduct = {
      ...p,
      id: `PRD-${Date.now().toString().slice(-4)}`,
      boutiqueId: boutique.id,
      createdAt: todayDate(),
    };
    setProducts((prev) => [newProd, ...prev]);
    if (p.quantity > 0) {
      setMovements((prev) => [
        {
          id: `MVT-${Date.now().toString().slice(-4)}`,
          boutiqueId: boutique.id,
          productId: newProd.id,
          productName: newProd.name,
          type: 'Entrée',
          quantityDelta: p.quantity,
          reason: 'Création produit — stock initial',
          createdAt: nowTimestamp(),
        },
        ...prev,
      ]);
    }
  };

  const handleUpdateProduct = (
    id: string,
    p: Omit<BoutikaProduct, 'id' | 'boutiqueId' | 'createdAt'>,
  ) => {
    setProducts((prev) => prev.map((item) => (item.id === id ? { ...item, ...p } : item)));
  };

  const handleDeleteProduct = (id: string) => {
    setProducts((prev) => prev.filter((item) => item.id !== id));
  };

  const handleRecordStockMovement = (params: {
    productId: string;
    type: 'Entrée' | 'Sortie';
    quantity: number;
    reason: string;
  }) => {
    const target = products.find((p) => p.id === params.productId);
    if (!target) return;

    const delta = params.type === 'Entrée' ? params.quantity : -params.quantity;
    setProducts((prev) =>
      prev.map((p) =>
        p.id === params.productId ? { ...p, quantity: Math.max(0, p.quantity + delta) } : p,
      ),
    );
    setMovements((prev) => [
      {
        id: `MVT-${Date.now().toString().slice(-4)}`,
        boutiqueId: boutique.id,
        productId: target.id,
        productName: target.name,
        type: params.type,
        quantityDelta: delta,
        reason: params.reason,
        createdAt: nowTimestamp(),
      },
      ...prev,
    ]);
  };

  const handleValidateSale = (params: {
    items: SaleLineItem[];
    discount: number;
    paymentMethod: PaymentMethodBF;
    clientName: string;
  }) => {
    const subtotal = params.items.reduce((acc, i) => acc + i.lineTotal, 0);
    const total = Math.max(0, subtotal - params.discount);
    const saleId = `VNT-${Date.now().toString().slice(-6)}`;
    const stamp = nowTimestamp();

    const newSale: BoutikaSale = {
      id: saleId,
      boutiqueId: boutique.id,
      items: params.items,
      subtotal,
      discount: params.discount,
      total,
      paymentMethod: params.paymentMethod,
      clientName: params.clientName,
      status: 'Validée',
      createdAt: stamp,
    };

    setSales((prev) => [newSale, ...prev]);

    setProducts((prev) =>
      prev.map((p) => {
        const line = params.items.find((i) => i.productId === p.id);
        return line ? { ...p, quantity: Math.max(0, p.quantity - line.quantity) } : p;
      }),
    );

    const saleMovements: StockMovement[] = params.items.map((line, idx) => ({
      id: `MVT-${Date.now().toString().slice(-4)}-${idx}`,
      boutiqueId: boutique.id,
      productId: line.productId,
      productName: line.productName,
      type: 'Vente',
      quantityDelta: -line.quantity,
      reason: `Vente ${params.paymentMethod} #${saleId}`,
      createdAt: stamp,
    }));
    setMovements((prev) => [...saleMovements, ...prev]);
  };

  const handleCancelSale = (saleId: string, reason: string) => {
    const target = sales.find((s) => s.id === saleId && s.status === 'Validée');
    if (!target) return;
    const stamp = nowTimestamp();

    setSales((prev) =>
      prev.map((s) =>
        s.id === saleId ? { ...s, status: 'Annulée', cancelReason: reason } : s,
      ),
    );

    setProducts((prev) =>
      prev.map((p) => {
        const line = target.items.find((i) => i.productId === p.id);
        return line ? { ...p, quantity: p.quantity + line.quantity } : p;
      }),
    );

    const restoreMovements: StockMovement[] = target.items.map((line, idx) => ({
      id: `MVT-ANN-${Date.now().toString().slice(-4)}-${idx}`,
      boutiqueId: boutique.id,
      productId: line.productId,
      productName: line.productName,
      type: 'Annulation',
      quantityDelta: line.quantity,
      reason: `Annulation #${saleId} : ${reason}`,
      createdAt: stamp,
    }));
    setMovements((prev) => [...restoreMovements, ...prev]);
  };

  const handleCreateOrder = (params: {
    clientName: string;
    clientPhone: string;
    productId: string;
    quantity: number;
    paymentMethod: PaymentMethodBF;
  }) => {
    const prod = products.find((p) => p.id === params.productId);
    if (!prod) return;
    const lineTotal = prod.sellingPrice * params.quantity;
    const newOrder: BoutikaOrder = {
      id: `CMD-${Date.now().toString().slice(-4)}`,
      boutiqueId: boutique.id,
      clientName: params.clientName,
      clientPhone: params.clientPhone,
      items: [
        {
          productId: prod.id,
          productName: prod.name,
          quantity: params.quantity,
          unitPrice: prod.sellingPrice,
          lineTotal,
        },
      ],
      total: lineTotal,
      paymentMethod: params.paymentMethod,
      status: 'En attente',
      createdAt: nowTimestamp(),
    };
    setOrders((prev) => [newOrder, ...prev]);
  };

  const handleUpdateOrderStatus = (orderId: string, status: BoutikaOrder['status']) => {
    const existing = orders.find((o) => o.id === orderId);
    if (!existing) return;

    if (status === 'Livrée' && existing.status !== 'Livrée') {
      const stamp = nowTimestamp();
      setProducts((prev) =>
        prev.map((p) => {
          const item = existing.items.find((i) => i.productId === p.id);
          return item ? { ...p, quantity: Math.max(0, p.quantity - item.quantity) } : p;
        }),
      );
      setMovements((prev) => [
        ...existing.items.map((item, idx) => ({
          id: `MVT-CMD-${Date.now().toString().slice(-4)}-${idx}`,
          boutiqueId: boutique.id,
          productId: item.productId,
          productName: item.productName,
          type: 'Vente' as const,
          quantityDelta: -item.quantity,
          reason: `Livraison commande #${existing.id}`,
          createdAt: stamp,
        })),
        ...prev,
      ]);
    }

    setOrders((prev) => prev.map((o) => (o.id === orderId ? { ...o, status } : o)));
  };

  const handleAddClient = (c: { name: string; phone: string; city: string }) => {
    const newClient: BoutikaClient = {
      id: `CLI-${Date.now().toString().slice(-4)}`,
      boutiqueId: boutique.id,
      name: c.name,
      phone: c.phone,
      city: c.city,
      totalSpent: 0,
      ordersCount: 0,
      lastVisit: todayDate(),
    };
    setClients((prev) => [newClient, ...prev]);
  };

  const handleAddExpense = (e: { label: string; category: string; amount: number }) => {
    const newExpense: BoutikaExpense = {
      id: `DEP-${Date.now().toString().slice(-4)}`,
      boutiqueId: boutique.id,
      label: e.label,
      category: e.category,
      amount: e.amount,
      date: todayDate(),
    };
    setExpenses((prev) => [newExpense, ...prev]);
  };

  // Gestion des conversations & mémoire permanente
  const handleCreateConversation = (): string => {
    const id = `CONV-${Date.now().toString().slice(-4)}`;
    const stamp = nowTimestamp();
    const newThread: AiConversationThread = {
      id,
      boutiqueId: boutique.id,
      title: `Nouvelle discussion · ${stamp.slice(11, 16)}`,
      createdAt: stamp,
      updatedAt: stamp,
      messages: [
        {
          id: `ai-init-${Date.now()}`,
          sender: 'assistant',
          timestamp: stamp.slice(11, 16),
          executionMode: 'structured_function',
          sources: [`Profil ${boutique.name}`],
          text: `Nouvelle conversation ouverte pour ${boutique.name}. Je reste connecté à votre historique commercial et à votre mémoire permanente.`,
        },
      ],
    };
    setConversations((prev) => [newThread, ...prev]);
    return id;
  };

  const handleRenameConversation = (id: string, title: string) => {
    setConversations((prev) =>
      prev.map((c) => (c.id === id ? { ...c, title } : c)),
    );
  };

  const handleAppendMessages = (
    conversationId: string,
    newMessages: AiMessage[],
    usageLog?: Omit<AiUsageLogEntry, 'id' | 'boutiqueId'>,
  ) => {
    const stamp = nowTimestamp();
    setConversations((prev) =>
      prev.map((c) => {
        if (c.id !== conversationId) return c;
        const firstMerchant = newMessages.find((m) => m.sender === 'merchant');
        const autoTitle =
          c.title.startsWith('Nouvelle discussion') && firstMerchant
            ? firstMerchant.text.slice(0, 38) + (firstMerchant.text.length > 38 ? '…' : '')
            : c.title;
        return {
          ...c,
          title: autoTitle,
          updatedAt: stamp,
          messages: [...c.messages, ...newMessages],
        };
      }),
    );

    if (usageLog) {
      setUsageLogs((prev) => [
        {
          id: `USG-${Date.now().toString().slice(-4)}`,
          boutiqueId: boutique.id,
          ...usageLog,
        },
        ...prev,
      ]);
    }
  };

  const handleAddMemory = (entry: {
    category: BoutiqueMemoryCategory;
    title: string;
    content: string;
    fileName?: string;
    fileType?: 'PDF' | 'Catalogue' | 'Liste de prix' | 'Note fournisseur';
  }) => {
    const today = todayDate();
    const newEntry: BoutiqueMemoryEntry = {
      id: `MEM-${Date.now().toString().slice(-4)}`,
      boutiqueId: boutique.id,
      category: entry.category,
      title: entry.title,
      content: entry.content,
      sourceLabel:
        entry.category === 'documentary'
          ? `Document importé (${entry.fileType || 'PDF'})`
          : `Ajouté par ${boutique.ownerName}`,
      confidence:
        entry.category === 'documentary' ? 'Document importé' : 'Confirmé par le commerçant',
      createdAt: today,
      updatedAt: today,
      documentMeta:
        entry.category === 'documentary'
          ? {
              fileName: entry.fileName || 'document.pdf',
              fileType: entry.fileType || 'PDF',
              sizeLabel: '310 Ko',
              indexedChunks: 4,
            }
          : undefined,
    };
    setMemories((prev) => [newEntry, ...prev]);
  };

  const handleUpdateMemory = (id: string, patch: { title: string; content: string }) => {
    setMemories((prev) =>
      prev.map((m) =>
        m.id === id
          ? { ...m, title: patch.title, content: patch.content, updatedAt: todayDate() }
          : m,
      ),
    );
  };

  const handleToggleArchiveMemory = (id: string) => {
    setMemories((prev) =>
      prev.map((m) =>
        m.id === id ? { ...m, archived: !m.archived, updatedAt: todayDate() } : m,
      ),
    );
  };

  const handleDeleteMemory = (id: string) => {
    setMemories((prev) => prev.filter((m) => m.id !== id));
  };

  const handleResolvePendingAction = (
    conversationId: string,
    messageId: string,
    decision: 'confirmed' | 'cancelled',
    action: AiPendingAction,
  ) => {
    setConversations((prev) =>
      prev.map((c) =>
        c.id !== conversationId
          ? c
          : {
              ...c,
              messages: c.messages.map((m) =>
                m.id === messageId ? { ...m, actionStatus: decision } : m,
              ),
            },
      ),
    );

    if (decision !== 'confirmed') return;
    const stamp = nowTimestamp();

    if (action.type === 'save_memory' && action.memoryEntry) {
      handleAddMemory({
        category: action.memoryEntry.category,
        title: action.memoryEntry.title,
        content: action.memoryEntry.content,
      });
      return;
    }

    if (action.type === 'add_expense') {
      handleAddExpense({
        label: action.productName,
        category: action.expenseCategory || 'Charges boutique',
        amount: action.unitPrice,
      });
      return;
    }

    if (action.type === 'update_price' && action.productId) {
      setProducts((prev) =>
        prev.map((p) =>
          p.id === action.productId ? { ...p, sellingPrice: action.unitPrice } : p,
        ),
      );
      return;
    }

    if (action.type === 'create_order' && action.productId) {
      handleCreateOrder({
        clientName: action.clientName || 'Client commande IA',
        clientPhone: action.clientPhone || '+226 70 00 00 00',
        productId: action.productId,
        quantity: action.quantity,
        paymentMethod: boutique.acceptedPayments[0] || 'Orange Money',
      });
      return;
    }

    if (action.type === 'add_stock') {
      if (action.productId) {
        const target = products.find((p) => p.id === action.productId);
        if (!target) return;
        setProducts((prev) =>
          prev.map((p) =>
            p.id === action.productId
              ? {
                  ...p,
                  quantity: p.quantity + action.quantity,
                  sellingPrice: action.unitPrice || p.sellingPrice,
                }
              : p,
          ),
        );
        setMovements((prev) => [
          {
            id: `MVT-IA-${Date.now().toString().slice(-4)}`,
            boutiqueId: boutique.id,
            productId: target.id,
            productName: target.name,
            type: 'Entrée',
            quantityDelta: action.quantity,
            reason: 'Ajout confirmé via Assistant Boutika AI',
            createdAt: stamp,
          },
          ...prev,
        ]);
      } else {
        const newId = `PRD-${Date.now().toString().slice(-4)}`;
        const newProd: BoutikaProduct = {
          id: newId,
          boutiqueId: boutique.id,
          name: action.productName,
          description: 'Ajouté via Assistant Boutika AI',
          imageUrl: IMG_PAGNE_WAX,
          category: action.category || 'Divers',
          costPrice: Math.round(action.unitPrice * 0.7),
          sellingPrice: action.unitPrice,
          quantity: action.quantity,
          alertThreshold: 5,
          createdAt: todayDate(),
        };
        setProducts((prev) => [newProd, ...prev]);
        setMovements((prev) => [
          {
            id: `MVT-IA-${Date.now().toString().slice(-4)}`,
            boutiqueId: boutique.id,
            productId: newId,
            productName: newProd.name,
            type: 'Entrée',
            quantityDelta: action.quantity,
            reason: 'Création produit via Assistant Boutika AI',
            createdAt: stamp,
          },
          ...prev,
        ]);
      }
      return;
    }

    if (action.type === 'record_sale' && action.productId) {
      const target = products.find((p) => p.id === action.productId);
      if (!target) return;
      const qty = Math.min(action.quantity, target.quantity);
      if (qty <= 0) return;

      handleValidateSale({
        items: [
          {
            productId: target.id,
            productName: target.name,
            quantity: qty,
            unitPrice: action.unitPrice,
            unitCost: target.costPrice,
            lineTotal: qty * action.unitPrice,
          },
        ],
        discount: 0,
        paymentMethod: boutique.acceptedPayments[0] || 'Espèces',
        clientName: 'Client enregistré via Assistant IA',
      });
    }
  };

  const handleRevokeOtherSessions = () => {
    setSessions((prev) => prev.filter((s) => s.current));
  };

  const handleChangeSubscriptionStatus = (status: SubscriptionStatus) => {
    setSubscription((prev) => ({ ...prev, status }));
    setMerchants((prev) =>
      prev.map((m) => (m.boutiqueId === boutique.id ? { ...m, status } : m)),
    );
  };

  const handleRenewSubscription = (
    planId: PlanId,
    provider: 'Orange Money' | 'Moov Money' | 'Agrégateur UEMOA',
  ) => {
    const plan = plans.find((p) => p.id === planId) || plans[2];
    const start = todayDate();
    const exp = addDaysIso(plan.durationDays || 30);
    const refPrefix =
      provider === 'Orange Money' ? 'OM' : provider === 'Moov Money' ? 'MM' : 'AG';
    const reference = `${refPrefix}-${Date.now().toString().slice(-6)}`;

    setSubscription({
      planId: plan.id,
      status: 'Actif',
      startDate: start,
      expirationDate: exp,
      autoRenew: false,
    });

    setSubscriptionPayments((prev) => [
      {
        id: `PAY-BF-${Date.now().toString().slice(-4)}`,
        date: start,
        planName: plan.name,
        amountFCFA: plan.priceFCFA,
        provider,
        reference,
        status: 'Confirmé (Démo)',
      },
      ...prev,
    ]);

    setPlatformPayments((prev) => [
      {
        id: `TX-BF-${Date.now().toString().slice(-4)}`,
        boutiqueName: boutique.name,
        ownerName: boutique.ownerName,
        planName: plan.name,
        amountFCFA: plan.priceFCFA,
        provider,
        reference,
        date: nowTimestamp(),
        status: 'Confirmé (Démo)',
      },
      ...prev,
    ]);

    setMerchants((prev) =>
      prev.map((m) =>
        m.boutiqueId === boutique.id
          ? {
              ...m,
              planId: plan.id,
              status: 'Actif',
              expirationDate: exp,
              monthlyRevenueFCFA: plan.priceFCFA,
            }
          : m,
      ),
    );
  };

  const handleUpdatePlan = (planId: PlanId, patch: Partial<SubscriptionPlan>) => {
    setPlans((prev) => prev.map((p) => (p.id === planId ? { ...p, ...patch } : p)));
  };

  const handleToggleMerchantStatus = (merchantId: string) => {
    setMerchants((prev) =>
      prev.map((m) => {
        if (m.id !== merchantId) return m;
        const nextStatus: SubscriptionStatus = m.status === 'Suspendu' ? 'Actif' : 'Suspendu';
        if (m.boutiqueId === boutique.id) {
          setSubscription((sub) => ({ ...sub, status: nextStatus }));
        }
        return { ...m, status: nextStatus };
      }),
    );
  };

  return (
    <ErrorBoundary>
      {surface === 'public' && (
        <PublicLanding
          plans={plans}
          onStartAuth={handleStartAuth}
          onEnterMerchantDemo={() => setSurface('merchant')}
          onEnterAdminDemo={() => setSurface('admin')}
        />
      )}

      {(surface === 'auth' || surface === 'onboarding') && (
        <AuthAndBillingFlow
          initialStep={surface === 'onboarding' ? 'onboarding' : 'auth'}
          initialAuthMode={authMode}
          initialPlanId={authPlanId}
          plans={plans}
          initialBoutique={boutique}
          onBackToPublic={() => setSurface('public')}
          onCompleteOnboarding={handleCompleteOnboarding}
          onLoginExisting={() => setSurface('merchant')}
        />
      )}

      {surface === 'merchant' && (
        <MerchantShell
          boutique={boutique}
          plans={plans}
          subscription={subscription}
          subscriptionPayments={subscriptionPayments}
          isOnline={isOnline}
          isSimulatedOffline={isSimulatedOffline}
          onToggleSimulatedOffline={() => setIsSimulatedOffline((v) => !v)}
          products={products}
          movements={movements}
          sales={sales}
          orders={orders}
          clients={clients}
          expenses={expenses}
          suppliers={suppliers}
          memories={memories}
          conversations={conversations}
          usageLogs={usageLogs}
          sessions={sessions}
          onBackToPublic={() => setSurface('public')}
          onUpdateBoutique={setBoutique}
          onAddProduct={handleAddProduct}
          onUpdateProduct={handleUpdateProduct}
          onDeleteProduct={handleDeleteProduct}
          onRecordStockMovement={handleRecordStockMovement}
          onValidateSale={handleValidateSale}
          onCancelSale={handleCancelSale}
          onCreateOrder={handleCreateOrder}
          onUpdateOrderStatus={handleUpdateOrderStatus}
          onAddClient={handleAddClient}
          onAddExpense={handleAddExpense}
          onCreateConversation={handleCreateConversation}
          onRenameConversation={handleRenameConversation}
          onAppendMessages={handleAppendMessages}
          onResolvePendingAction={handleResolvePendingAction}
          onAddMemory={handleAddMemory}
          onUpdateMemory={handleUpdateMemory}
          onToggleArchiveMemory={handleToggleArchiveMemory}
          onDeleteMemory={handleDeleteMemory}
          onRevokeOtherSessions={handleRevokeOtherSessions}
          onChangeSubscriptionStatus={handleChangeSubscriptionStatus}
          onRenewSubscription={handleRenewSubscription}
          activeSection={merchantSection}
          onSelectSection={setMerchantSection}
          today={currentToday}
          digestSettings={digestSettings}
          digestLogs={digestLogs}
          digestReadyBanner={digestReadyBanner}
          onDismissDigestBanner={() => setDigestReadyBanner(null)}
          onMarkDigestOpened={() => {
            if (!digestReadyBanner) return;
            handleRecordDigestAction({
              dateKey: currentToday,
              recipientPhone: digestSettings.recipientPhone,
              periodsLabel: 'Bilan du jour',
              message: digestReadyBanner.message,
              status: 'Ouvert dans WhatsApp (envoi manuel)',
            });
            setDigestReadyBanner(null);
          }}
          onChangeDigestSettings={setDigestSettings}
          onRecordDigestAction={handleRecordDigestAction}
          onResetDemo={handleResetDemo}
          storageWarning={storageWarning}
          assistantPrefill={assistantPrefill}
          onQuickSendToAssistant={handleQuickSendToAssistant}
          ownerProfile={ownerProfile}
          onSaveOwnerProfile={handleSaveOwnerProfile}
        />
      )}

      {surface === 'admin' && (
        <AdminConsoleView
          plans={plans}
          merchants={merchants}
          platformPayments={platformPayments}
          platformSettings={platformSettings}
          onUpdatePlan={handleUpdatePlan}
          onUpdatePlatformSettings={setPlatformSettings}
          onToggleMerchantStatus={handleToggleMerchantStatus}
          onBackToPublic={() => setSurface('public')}
        />
      )}
    </ErrorBoundary>
  );
}
