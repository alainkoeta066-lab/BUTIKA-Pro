import type {
  AdminMerchantRecord,
  PlatformPaymentRecord,
  SubscriptionPlan,
  SubscriptionStatus,
} from '../types/boutika';

export interface PlanDistributionItem {
  planId: string;
  planName: string;
  priceFCFA: number;
  totalShops: number;
  activeShops: number;
  sharePct: number;
  confirmedRevenueFCFA: number;
}

export interface AdminOverviewMetrics {
  totalBoutiques: number;
  activeBoutiques: number;
  suspendedBoutiques: number;
  expiredBoutiques: number;
  pendingBoutiques: number;
  activeSubscriptionsCount: number;
  confirmedPlatformRevenueFCFA: number;
  pendingPaymentsRevenueFCFA: number;
  confirmedPaymentsCount: number;
  pendingPaymentsCount: number;
  refusedOrSuspendedPaymentsCount: number;
  archivedExcludedPaymentsCount: number;
  declaredMonthlyMerchantSalesFCFA: number;
  totalCatalogProducts: number;
  totalPlatformSalesCount: number;
  planDistribution: PlanDistributionItem[];
}

export type PaymentStatusFilter =
  | 'ALL'
  | 'Confirmé'
  | 'En attente'
  | 'Refusé'
  | 'Suspendu'
  | 'Confirmé (Démo)';

export type PaymentProviderFilter =
  | 'ALL'
  | 'Orange Money'
  | 'Moov Money'
  | 'Agrégateur UEMOA';

export interface PaymentSummaryTotals {
  totalDisplayed: number;
  confirmedRevenueFCFA: number;
  confirmedCount: number;
  pendingAmountFCFA: number;
  pendingCount: number;
  refusedCount: number;
  archivedExcludedCount: number;
}

export function isRealConfirmedPayment(tx: Pick<PlatformPaymentRecord, 'status' | 'amountFCFA'>): boolean {
  return tx.status === 'Confirmé' && Number.isFinite(tx.amountFCFA) && tx.amountFCFA >= 0;
}

export function computeAdminOverviewMetrics(params: {
  merchants: AdminMerchantRecord[];
  payments: PlatformPaymentRecord[];
  plans: SubscriptionPlan[];
}): AdminOverviewMetrics {
  const { merchants, payments, plans } = params;

  let activeBoutiques = 0;
  let suspendedBoutiques = 0;
  let expiredBoutiques = 0;
  let pendingBoutiques = 0;
  let activeSubscriptionsCount = 0;
  let declaredMonthlyMerchantSalesFCFA = 0;
  let totalCatalogProducts = 0;
  let totalPlatformSalesCount = 0;

  for (const m of merchants) {
    if (m.status === 'Actif') {
      activeBoutiques += 1;
      activeSubscriptionsCount += 1;
      declaredMonthlyMerchantSalesFCFA += Number.isFinite(m.monthlyRevenueFCFA)
        ? Math.max(0, m.monthlyRevenueFCFA)
        : 0;
    } else if (m.status === 'Suspendu') {
      suspendedBoutiques += 1;
    } else if (m.status === 'Expiré') {
      expiredBoutiques += 1;
    } else if (m.status === 'En attente de paiement') {
      pendingBoutiques += 1;
    }

    totalCatalogProducts += Number.isFinite(m.productsCount) ? Math.max(0, m.productsCount ?? 0) : 0;
    totalPlatformSalesCount += Number.isFinite(m.salesCount) ? Math.max(0, m.salesCount ?? 0) : 0;
  }

  let confirmedPlatformRevenueFCFA = 0;
  let pendingPaymentsRevenueFCFA = 0;
  let confirmedPaymentsCount = 0;
  let pendingPaymentsCount = 0;
  let refusedOrSuspendedPaymentsCount = 0;
  let archivedExcludedPaymentsCount = 0;

  for (const tx of payments) {
    const amount = Number.isFinite(tx.amountFCFA) ? Math.max(0, tx.amountFCFA) : 0;
    if (tx.status === 'Confirmé') {
      confirmedPaymentsCount += 1;
      confirmedPlatformRevenueFCFA += amount;
    } else if (tx.status === 'En attente') {
      pendingPaymentsCount += 1;
      pendingPaymentsRevenueFCFA += amount;
    } else if (tx.status === 'Refusé' || tx.status === 'Suspendu') {
      refusedOrSuspendedPaymentsCount += 1;
    } else if (tx.status === 'Confirmé (Démo)') {
      archivedExcludedPaymentsCount += 1;
    }
  }

  const totalBoutiques = merchants.length;
  const knownPlanIds = new Set(plans.map((p) => p.id));

  const planDistribution: PlanDistributionItem[] = plans.map((plan) => {
    const matchingShops = merchants.filter((m) => m.planId === plan.id);
    const activeShops = matchingShops.filter((m) => m.status === 'Actif').length;
    const confirmedRevenueFCFA = payments
      .filter((tx) => {
        if (!isRealConfirmedPayment(tx)) return false;
        if (tx.planId) return tx.planId === plan.id;
        return tx.planName.trim().toLowerCase() === plan.name.trim().toLowerCase();
      })
      .reduce((acc, tx) => acc + Math.max(0, tx.amountFCFA), 0);

    return {
      planId: plan.id,
      planName: plan.name,
      priceFCFA: plan.priceFCFA,
      totalShops: matchingShops.length,
      activeShops,
      sharePct:
        totalBoutiques > 0 ? Math.round((matchingShops.length / totalBoutiques) * 100) : 0,
      confirmedRevenueFCFA,
    };
  });

  // Include any legacy/custom planIds attached to shops not in the current configured list
  const extraPlanIds = Array.from(
    new Set(merchants.map((m) => m.planId).filter((pid) => pid && !knownPlanIds.has(pid))),
  );
  for (const pid of extraPlanIds) {
    const matchingShops = merchants.filter((m) => m.planId === pid);
    planDistribution.push({
      planId: pid,
      planName: `Formule ${pid}`,
      priceFCFA: 0,
      totalShops: matchingShops.length,
      activeShops: matchingShops.filter((m) => m.status === 'Actif').length,
      sharePct:
        totalBoutiques > 0 ? Math.round((matchingShops.length / totalBoutiques) * 100) : 0,
      confirmedRevenueFCFA: 0,
    });
  }

  return {
    totalBoutiques,
    activeBoutiques,
    suspendedBoutiques,
    expiredBoutiques,
    pendingBoutiques,
    activeSubscriptionsCount,
    confirmedPlatformRevenueFCFA,
    pendingPaymentsRevenueFCFA,
    confirmedPaymentsCount,
    pendingPaymentsCount,
    refusedOrSuspendedPaymentsCount,
    archivedExcludedPaymentsCount,
    declaredMonthlyMerchantSalesFCFA,
    totalCatalogProducts,
    totalPlatformSalesCount,
    planDistribution,
  };
}

export function filterAdminMerchants(params: {
  merchants: AdminMerchantRecord[];
  searchTerm: string;
  statusFilter: 'ALL' | SubscriptionStatus;
  planFilter: string;
}): AdminMerchantRecord[] {
  const q = params.searchTerm.trim().toLowerCase();
  return params.merchants.filter((m) => {
    if (params.statusFilter !== 'ALL' && m.status !== params.statusFilter) return false;
    if (params.planFilter !== 'ALL' && m.planId !== params.planFilter) return false;
    if (!q) return true;
    return (
      m.boutiqueName.toLowerCase().includes(q) ||
      m.ownerName.toLowerCase().includes(q) ||
      m.phone.toLowerCase().includes(q) ||
      m.city.toLowerCase().includes(q) ||
      m.boutiqueId.toLowerCase().includes(q) ||
      (m.ownerEmail || '').toLowerCase().includes(q) ||
      (m.ownerUid || '').toLowerCase().includes(q) ||
      (m.category || '').toLowerCase().includes(q)
    );
  });
}

export function filterPlatformPayments(params: {
  payments: PlatformPaymentRecord[];
  searchTerm: string;
  statusFilter: PaymentStatusFilter;
  providerFilter: PaymentProviderFilter;
}): PlatformPaymentRecord[] {
  const q = params.searchTerm.trim().toLowerCase();
  return params.payments.filter((tx) => {
    if (params.statusFilter !== 'ALL' && tx.status !== params.statusFilter) return false;
    if (params.providerFilter !== 'ALL' && tx.provider !== params.providerFilter) return false;
    if (!q) return true;
    return (
      tx.reference.toLowerCase().includes(q) ||
      tx.boutiqueName.toLowerCase().includes(q) ||
      (tx.boutiqueId || '').toLowerCase().includes(q) ||
      tx.ownerName.toLowerCase().includes(q) ||
      tx.planName.toLowerCase().includes(q) ||
      tx.provider.toLowerCase().includes(q) ||
      tx.date.toLowerCase().includes(q)
    );
  });
}

export function summarizePlatformPayments(
  payments: PlatformPaymentRecord[],
): PaymentSummaryTotals {
  let confirmedRevenueFCFA = 0;
  let confirmedCount = 0;
  let pendingAmountFCFA = 0;
  let pendingCount = 0;
  let refusedCount = 0;
  let archivedExcludedCount = 0;

  for (const tx of payments) {
    const amount = Number.isFinite(tx.amountFCFA) ? Math.max(0, tx.amountFCFA) : 0;
    if (tx.status === 'Confirmé') {
      confirmedCount += 1;
      confirmedRevenueFCFA += amount;
    } else if (tx.status === 'En attente') {
      pendingCount += 1;
      pendingAmountFCFA += amount;
    } else if (tx.status === 'Refusé' || tx.status === 'Suspendu') {
      refusedCount += 1;
    } else if (tx.status === 'Confirmé (Démo)') {
      archivedExcludedCount += 1;
    }
  }

  return {
    totalDisplayed: payments.length,
    confirmedRevenueFCFA,
    confirmedCount,
    pendingAmountFCFA,
    pendingCount,
    refusedCount,
    archivedExcludedCount,
  };
}
