import type {
  AdminMerchantRecord,
  BoutikaClient,
  BoutikaExpense,
  BoutikaOrder,
  BoutikaProduct,
  BoutikaSale,
  BoutiqueMemoryEntry,
  PlatformPaymentRecord,
  StockMovement,
  SubscriptionPayment,
  UnsupportedQuestionEntry,
} from '../types/boutika';

export type ComplianceSeverity = 'critical' | 'high' | 'medium' | 'low';

export type ComplianceCategory =
  | 'Abonnement'
  | 'Activité & Ventes'
  | 'Catalogue & Prix'
  | 'Paiements'
  | 'Profil & Contact'
  | 'Assistant IA';

export interface ComplianceBoutiqueSnapshot {
  boutiqueId: string;
  products: BoutikaProduct[];
  sales: BoutikaSale[];
  movements: StockMovement[];
  orders?: BoutikaOrder[];
  clients?: BoutikaClient[];
  expenses: BoutikaExpense[];
  subscriptionPayments: SubscriptionPayment[];
  memories: BoutiqueMemoryEntry[];
}

export interface ComplianceViolation {
  id: string;
  boutiqueId: string;
  boutiqueName: string;
  code: string;
  severity: ComplianceSeverity;
  category: ComplianceCategory;
  title: string;
  detail: string;
  recommendedAction: string;
}

export interface PlatformComplianceSummary {
  violations: ComplianceViolation[];
  scoreByBoutiqueId: Record<string, number>;
  counts: {
    critical: number;
    high: number;
    medium: number;
    low: number;
    total: number;
    compliantBoutiques: number;
    flaggedBoutiques: number;
  };
}

const SEVERITY_ORDER: Record<ComplianceSeverity, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
};

const SEVERITY_PENALTY: Record<ComplianceSeverity, number> = {
  critical: 35,
  high: 22,
  medium: 12,
  low: 5,
};

function parseIsoDayMs(dateStr?: string): number | null {
  if (!dateStr || typeof dateStr !== 'string') return null;
  const isoDay = dateStr.trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDay)) return null;
  const ts = Date.parse(`${isoDay}T00:00:00Z`);
  return Number.isFinite(ts) ? ts : null;
}

function diffDays(laterIso?: string, earlierIso?: string): number | null {
  const t1 = parseIsoDayMs(laterIso);
  const t2 = parseIsoDayMs(earlierIso);
  if (t1 === null || t2 === null) return null;
  return Math.round((t1 - t2) / (24 * 60 * 60 * 1000));
}

export function getTodayIsoLocal(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function analyzeBoutiqueCompliance(params: {
  merchant: AdminMerchantRecord;
  detail?: ComplianceBoutiqueSnapshot;
  allPayments: PlatformPaymentRecord[];
  unsupportedQuestionsCount?: number;
  todayStr?: string;
}): ComplianceViolation[] {
  const { merchant, detail, allPayments, unsupportedQuestionsCount = 0 } = params;
  const todayStr = params.todayStr ?? getTodayIsoLocal();
  const violations: ComplianceViolation[] = [];

  const add = (
    code: string,
    severity: ComplianceSeverity,
    category: ComplianceCategory,
    title: string,
    detailText: string,
    recommendedAction: string,
  ) => {
    violations.push({
      id: `${merchant.boutiqueId}:${code}`,
      boutiqueId: merchant.boutiqueId,
      boutiqueName: merchant.boutiqueName,
      code,
      severity,
      category,
      title,
      detail: detailText,
      recommendedAction,
    });
  };

  // 1. Contrôle strict de l'essai gratuit Découverte (48h / 2 jours max)
  const parseExactMs = (val?: string): number | null => {
    if (!val || typeof val !== 'string') return null;
    const trimmed = val.trim();
    if (/^\d{4}-\d{2}-\d{2}[T\s]\d{2}:\d{2}/.test(trimmed)) {
      const normalized = trimmed.includes('T') ? trimmed : trimmed.replace(/\s+/, 'T');
      const withZone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(normalized) ? normalized : `${normalized}Z`;
      const ts = Date.parse(withZone);
      return Number.isFinite(ts) ? ts : null;
    }
    return parseIsoDayMs(trimmed);
  };
  const nowRefMs = params.todayStr ? (parseIsoDayMs(todayStr) ?? Date.now()) : Date.now();

  if (merchant.planId === 'decouverte') {
    const startMs = parseExactMs(merchant.subscriptionStartDate);
    const expMs = parseExactMs(merchant.expirationDate);
    const spanHours =
      startMs !== null && expMs !== null ? (expMs - startMs) / (60 * 60 * 1000) : null;
    if (spanHours !== null && spanHours > 48.02) {
      const spanDaysLabel =
        spanHours >= 72 ? `${Math.round(spanHours / 24)} jours` : `${Math.round(spanHours)}h`;
      add(
        'TRIAL_DURATION_ABUSE',
        'high',
        'Abonnement',
        `Durée d'essai Découverte dépassée (${spanDaysLabel})`,
        `L'essai gratuit doit être strictement plafonné à 48h / 2 jours (du ${merchant.subscriptionStartDate || '?'} au ${merchant.expirationDate || '?'}).`,
        'Expirer ou suspendre la boutique et demander la souscription à une formule payante.',
      );
    }
    if (merchant.status === 'Actif' && expMs !== null && nowRefMs >= expMs) {
      const hoursPast = Math.max(1, Math.floor((nowRefMs - expMs) / (60 * 60 * 1000)));
      const pastLabel = hoursPast >= 24 ? `${Math.floor(hoursPast / 24)} j` : `${hoursPast}h`;
      add(
        'EXPIRED_TRIAL_STILL_ACTIVE',
        'critical',
        'Abonnement',
        `Essai gratuit expiré depuis ${pastLabel} toujours marqué « Actif »`,
        `L'échéance exacte (${merchant.expirationDate}) est dépassée mais le statut reste Actif.`,
        'Basculer immédiatement le statut sur « Expiré » ou « Suspendu ».',
      );
    }
  }

  // 2. Abonnement payant expiré toujours Actif
  if (merchant.planId !== 'decouverte' && merchant.status === 'Actif' && merchant.expirationDate) {
    const expMs = parseExactMs(merchant.expirationDate);
    if (expMs !== null && nowRefMs >= expMs) {
      const hoursPast = Math.max(1, Math.floor((nowRefMs - expMs) / (60 * 60 * 1000)));
      const pastLabel = hoursPast >= 24 ? `${Math.floor(hoursPast / 24)} j` : `${hoursPast}h`;
      add(
        'EXPIRED_SUB_STILL_ACTIVE',
        'critical',
        'Abonnement',
        `Abonnement expiré depuis ${pastLabel} encore « Actif »`,
        `Échéance dépassée (${merchant.expirationDate}) sans renouvellement confirmé.`,
        'Vérifier les paiements en attente ou passer la boutique en statut Expiré.',
      );
    }
  }

  // 3. Activité commerciale détectée hors statut Actif
  if (detail) {
    if (merchant.status === 'Expiré' && merchant.expirationDate) {
      const salesAfterExp = detail.sales.filter(
        (s) => s.createdAt.slice(0, 10) > merchant.expirationDate && s.status === 'Validée',
      );
      if (salesAfterExp.length > 0) {
        add(
          'ACTIVITY_AFTER_EXPIRATION',
          'critical',
          'Activité & Ventes',
          `${salesAfterExp.length} vente(s) enregistrée(s) après expiration`,
          `Dernière vente post-expiration le ${salesAfterExp[0].createdAt.slice(0, 10)} alors que l'abonnement a expiré le ${merchant.expirationDate}.`,
          'Suspendre la boutique si contournement constaté et contacter le gérant.',
        );
      }
    }

    if (merchant.status === 'Suspendu' && (detail.sales.length > 0 || detail.movements.length > 0)) {
      const latestActivity =
        detail.sales[0]?.createdAt?.slice(0, 10) || detail.movements[0]?.createdAt?.slice(0, 10) || '';
      if (latestActivity) {
        add(
          'SUSPENDED_SHOP_HAS_ACTIVITY',
          'medium',
          'Activité & Ventes',
          `Boutique suspendue avec historique récent (${latestActivity})`,
          `${detail.sales.length} vente(s) et ${detail.movements.length} mouvement(s) stock enregistrés sur ce dossier suspendu.`,
          'Contrôler l’activité dans la fiche d’inspection détaillée.',
        );
      }
    }

    // 4. Taux d'annulation anormal des ventes
    const totalSales = detail.sales.length;
    const cancelledSales = detail.sales.filter((s) => s.status === 'Annulée');
    if (
      (totalSales >= 4 && cancelledSales.length / totalSales >= 0.3) ||
      cancelledSales.length >= 3
    ) {
      const pct = totalSales > 0 ? Math.round((cancelledSales.length / totalSales) * 100) : 0;
      add(
        'HIGH_CANCELLATION_RATE',
        'high',
        'Activité & Ventes',
        `Taux d'annulation de ventes élevé (${cancelledSales.length}/${totalSales} · ${pct}%)`,
        `Un volume inhabituel de ventes annulées peut signaler des manipulations de caisse ou erreurs de saisie répétées.`,
        'Auditer les motifs d’annulation dans l’onglet Activités de la boutique.',
      );
    }

    // 5. Anomalies de prix catalogue
    const zeroPriceProducts = detail.products.filter((p) => p.sellingPrice <= 0);
    if (zeroPriceProducts.length > 0) {
      add(
        'ZERO_PRICE_PRODUCTS',
        'high',
        'Catalogue & Prix',
        `${zeroPriceProducts.length} produit(s) avec prix de vente nul (0 F)`,
        `Exemples : ${zeroPriceProducts.slice(0, 3).map((p) => p.name).join(', ')}.`,
        'Exiger la correction des tarifs avant facturation client.',
      );
    }

    const belowCostProducts = detail.products.filter(
      (p) => p.costPrice > 0 && p.sellingPrice > 0 && p.sellingPrice < p.costPrice,
    );
    if (belowCostProducts.length > 0) {
      add(
        'BELOW_COST_PRICING',
        'medium',
        'Catalogue & Prix',
        `${belowCostProducts.length} article(s) vendus sous le coût d'achat`,
        `Exemples : ${belowCostProducts.slice(0, 3).map((p) => p.name).join(', ')}.`,
        'Alerter le commerçant pour préserver sa marge commerciale.',
      );
    }

    // 6. Remises excessives (>= 80 %)
    const extremeDiscounts = detail.sales.filter(
      (s) => s.status === 'Validée' && s.subtotal > 0 && s.discount / s.subtotal >= 0.8,
    );
    if (extremeDiscounts.length > 0) {
      add(
        'EXCESSIVE_DISCOUNTS',
        'medium',
        'Activité & Ventes',
        `${extremeDiscounts.length} vente(s) avec remise ≥ 80 %`,
        `Des remises quasi totales peuvent contourner le suivi réel du chiffre d'affaires.`,
        'Vérifier les ventes remisées dans le journal des transactions.',
      );
    }
  }

  // 7. Contrôle des paiements d'abonnement
  const shopPayments = allPayments.filter(
    (p) =>
      p.boutiqueId === merchant.boutiqueId ||
      p.boutiqueName.trim().toLowerCase() === merchant.boutiqueName.trim().toLowerCase(),
  );

  for (const pay of shopPayments) {
    if (pay.status === 'En attente') {
      const age = diffDays(todayStr, pay.date);
      if (age !== null && age > 3) {
        add(
          `STALE_PAYMENT_${pay.id}`,
          'medium',
          'Paiements',
          `Paiement en attente depuis ${age} jour(s) (${pay.reference})`,
          `Transaction ${pay.provider} de ${pay.amountFCFA.toLocaleString('fr-FR')} F CFA soumise le ${pay.date}.`,
          'Valider la réception Mobile Money ou refuser la demande.',
        );
      }
    }
    const normalizedRef = pay.reference.trim().toUpperCase();
    if (normalizedRef.length >= 4) {
      const dupes = allPayments.filter(
        (other) => other.id !== pay.id && other.reference.trim().toUpperCase() === normalizedRef,
      );
      if (dupes.length > 0) {
        add(
          `DUPLICATE_REF_${normalizedRef}`,
          'critical',
          'Paiements',
          `Référence de paiement dupliquée (${normalizedRef})`,
          `Cette référence apparaît sur ${dupes.length + 1} soumissions distinctes.`,
          'Bloquer l’activation et contrôler les relevés Mobile Money.',
        );
      }
    }
  }

  // 8. Profil marchand & contact incomplet
  const digits = merchant.phone.replace(/\D/g, '');
  const isZeroPlaceholder = /^0+$/.test(digits.slice(-8));
  if (digits.length < 8 || isZeroPlaceholder || merchant.ownerName.trim().length < 2) {
    add(
      'INCOMPLETE_CONTACT_PROFILE',
      'low',
      'Profil & Contact',
      'Coordonnées propriétaire incomplètes ou factices',
      `Téléphone enregistré : « ${merchant.phone || 'vide'} », Gérant : « ${merchant.ownerName || 'vide'} ».`,
      'Demander au commerçant de renseigner un numéro WhatsApp réel.',
    );
  }

  // 9. Requêtes IA hors-cadre / non supportées répétées
  if (unsupportedQuestionsCount >= 5) {
    add(
      'HIGH_UNSUPPORTED_AI_VOLUME',
      'medium',
      'Assistant IA',
      `${unsupportedQuestionsCount} questions IA hors-cadre détectées`,
      `Cette boutique sollicite fréquemment l'assistant sur des sujets hors périmètre ou bloqués.`,
      'Consulter le journal des requêtes IA non supportées.',
    );
  }

  return violations.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
}

export function buildPlatformComplianceSummary(params: {
  merchants: AdminMerchantRecord[];
  detailsByBoutiqueId: Record<string, ComplianceBoutiqueSnapshot>;
  payments: PlatformPaymentRecord[];
  unsupportedQuestions: UnsupportedQuestionEntry[];
  todayStr?: string;
}): PlatformComplianceSummary {
  const { merchants, detailsByBoutiqueId, payments, unsupportedQuestions, todayStr } = params;
  const allViolations: ComplianceViolation[] = [];
  const scoreByBoutiqueId: Record<string, number> = {};
  let compliantBoutiques = 0;
  let flaggedBoutiques = 0;

  for (const merchant of merchants) {
    const prefix = `[${merchant.boutiqueName}]`;
    const unsupportedCount = unsupportedQuestions.filter((q) =>
      q.text.startsWith(prefix),
    ).length;

    const boutiqueViolations = analyzeBoutiqueCompliance({
      merchant,
      detail: detailsByBoutiqueId[merchant.boutiqueId],
      allPayments: payments,
      unsupportedQuestionsCount: unsupportedCount,
      todayStr,
    });

    allViolations.push(...boutiqueViolations);

    const penalty = boutiqueViolations.reduce(
      (sum, v) => sum + SEVERITY_PENALTY[v.severity],
      0,
    );
    scoreByBoutiqueId[merchant.boutiqueId] = Math.max(0, 100 - penalty);

    if (boutiqueViolations.length === 0) {
      compliantBoutiques += 1;
    } else {
      flaggedBoutiques += 1;
    }
  }

  allViolations.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);

  const counts = {
    critical: allViolations.filter((v) => v.severity === 'critical').length,
    high: allViolations.filter((v) => v.severity === 'high').length,
    medium: allViolations.filter((v) => v.severity === 'medium').length,
    low: allViolations.filter((v) => v.severity === 'low').length,
    total: allViolations.length,
    compliantBoutiques,
    flaggedBoutiques,
  };

  return {
    violations: allViolations,
    scoreByBoutiqueId,
    counts,
  };
}
