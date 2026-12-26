import boutikaHeroShowcaseImg from '../assets/images/boutika_hero_showcase_1795729697815.webp';
import imgBoubouBrodeAsset from '../assets/images/product_boubou_brode_1795729698089.webp';
import imgPagneWaxAsset from '../assets/images/product_pagne_wax_1795729697349.webp';
import imgSacEleganceAsset from '../assets/images/product_sac_elegance_1795729698086.webp';
import {
  AdminMerchantRecord,
  AiConversationThread,
  AiPlatformSettings,
  AiUsageLogEntry,
  BoutikaClient,
  BoutikaExpense,
  BoutikaOrder,
  BoutikaProduct,
  BoutikaSale,
  BoutiqueMemoryEntry,
  BoutiqueProfile,
  BoutiqueSupplier,
  PlatformPaymentRecord,
  SessionRecord,
  StockMovement,
  SubscriptionPayment,
  SubscriptionPlan,
  SubscriptionRecord,
} from '../types/boutika';

export const BOUTIKA_HERO_IMAGE = boutikaHeroShowcaseImg;
export const IMG_PAGNE_WAX = imgPagneWaxAsset;
export const IMG_SAC_ELEGANCE = imgSacEleganceAsset;
export const IMG_BOUBOU_BRODE = imgBoubouBrodeAsset;

const LEGACY_ASSET_MAP: Record<string, string> = {
  '/src/assets/images/boutika_hero_showcase_1795729697815.webp': BOUTIKA_HERO_IMAGE,
  '/src/assets/images/product_pagne_wax_1795729697349.webp': IMG_PAGNE_WAX,
  '/src/assets/images/product_sac_elegance_1795729698086.webp': IMG_SAC_ELEGANCE,
  '/src/assets/images/product_boubou_brode_1795729698089.webp': IMG_BOUBOU_BRODE,
};

export function resolveBoutikaImageUrl(rawUrl?: string | null): string {
  const clean = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (!clean) return '';
  return LEGACY_ASSET_MAP[clean] ?? clean;
}

export function formatFCFA(amount: number): string {
  const val = Number.isFinite(amount) ? Math.round(amount) : 0;
  return `${new Intl.NumberFormat('fr-FR').format(val)} F CFA`;
}

export function slugifyBoutique(name: string): string {
  return (
    name
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '') || 'ma-boutique'
  );
}

export const INITIAL_PLANS: SubscriptionPlan[] = [
  {
    id: 'decouverte',
    name: 'Essai Gratuit (2 jours)',
    priceFCFA: 0,
    durationDays: 2,
    tagline: 'Tester l’application gratuitement pendant 2 jours (max 100 ventes/jour)',
    dashboardAccess: true,
    maxBoutiques: 1,
    maxDevices: 1,
    maxProducts: 200,
    aiDailyQuota: 10,
    aiMonthlyQuota: 20,
    maxDailySales: 100,
    aiTier: 'Essai limité (2 jours · 10 req. IA/jour · 100 ventes/jour)',
    features: [
      'Accès complet pendant 2 jours maximum',
      'Jusqu’à 100 ventes validées par jour',
      'Assistant BOUTIKA-GESTION (10 requêtes en ligne/jour)',
      'Passage vers Standard (2 000 F CFA/mois) pour ventes illimitées',
    ],
  },
  {
    id: 'standard',
    name: 'Formule Standard',
    priceFCFA: 2000,
    durationDays: 30,
    tagline: 'Idéale pour démarrer la gestion structurée d’une boutique',
    dashboardAccess: true,
    maxBoutiques: 1,
    maxDevices: 2,
    maxProducts: 150,
    aiDailyQuota: 15,
    aiMonthlyQuota: 150,
    aiTier: 'Assistant IA essentiel (15/jour · 150/mois)',
    features: [
      '1 boutique personnalisée avec espace dédié',
      'Jusqu’à 150 produits et alertes de rupture',
      'Caisse, commandes clients et suivi des dépenses',
      'Assistant BOUTIKA-GESTION en ligne (15 req./jour · 150/mois)',
    ],
  },
  {
    id: 'premium',
    name: 'Formule Premium',
    priceFCFA: 5000,
    durationDays: 30,
    tagline: 'Pour les boutiques actives qui veulent optimiser leurs marges',
    dashboardAccess: true,
    maxBoutiques: 3,
    maxDevices: 3,
    maxProducts: 2000,
    aiDailyQuota: 40,
    aiMonthlyQuota: 600,
    aiTier: 'Assistant IA complet (40/jour · 600/mois)',
    highlighted: true,
    features: [
      'Jusqu’à 3 boutiques isolées sur le même compte',
      'Produits, mouvements de stock et clients illimités',
      'Mémoire permanente & recherche documentaire (40 req./jour · 600/mois)',
      'Support prioritaire & préparation mooré / dioula',
    ],
  },
  {
    id: 'business',
    name: 'Formule Business',
    priceFCFA: 10000,
    durationDays: 30,
    tagline: 'Conçue pour les réseaux commerciaux et multi-gérants',
    dashboardAccess: true,
    maxBoutiques: 15,
    maxDevices: 10,
    maxProducts: 10000,
    aiDailyQuota: 120,
    aiMonthlyQuota: 2500,
    aiTier: 'IA multi-boutiques & audit avancé (120/jour · 2 500/mois)',
    features: [
      'Jusqu’à 15 boutiques indépendantes',
      'Contrôle avancé des sessions et appareils',
      'Rapports consolidés & quota IA étendu (120 req./jour · 2 500/mois)',
      'Accompagnement dédié à l’intégration paiements',
    ],
  },
];

export const INITIAL_BOUTIQUE: BoutiqueProfile = {
  id: 'BTQ-BF-0042',
  subdomainSlug: 'elegance-mode',
  name: 'Élégance Mode',
  logoPreset: 'gold-loom',
  ownerName: 'Aminata Ouédraogo',
  phone: '+226 70 45 18 92',
  city: 'Ouagadougou',
  address: 'Avenue Kwamé N’Krumah, Secteur 4',
  openingHours: 'Lun – Sam · 08h30 – 19h30',
  category: 'Mode, Prêt-à-porter & Maroquinerie',
  acceptedPayments: ['Espèces', 'Orange Money', 'Moov Money'],
  currency: 'F CFA',
};

export const INITIAL_SUBSCRIPTION: SubscriptionRecord = {
  planId: 'premium',
  status: 'Actif',
  startDate: '2026-11-01',
  expirationDate: '2026-12-01',
  autoRenew: false,
};

export const INITIAL_SUBSCRIPTION_PAYMENTS: SubscriptionPayment[] = [
  {
    id: 'PAY-BF-9021',
    date: '2026-11-01',
    planName: 'Formule Premium',
    amountFCFA: 5000,
    provider: 'Orange Money',
    reference: 'OM-261101-88412',
    status: 'Confirmé',
  },
  {
    id: 'PAY-BF-8410',
    date: '2026-10-01',
    planName: 'Formule Standard',
    amountFCFA: 2000,
    provider: 'Moov Money',
    reference: 'MM-261001-33109',
    status: 'Confirmé',
  },
];

export const INITIAL_PRODUCTS: BoutikaProduct[] = [
  {
    id: 'PRD-001',
    boutiqueId: 'BTQ-BF-0042',
    name: 'Pagne Wax Prestige',
    description: 'Coupon 6 yards motif géométrique indigo et or, qualité supérieure.',
    imageUrl: IMG_PAGNE_WAX,
    category: 'Tissus & Pagnes',
    costPrice: 8500,
    sellingPrice: 12000,
    wholesalePrice: 10500,
    wholesaleMinQty: 5,
    quantity: 28,
    alertThreshold: 8,
    createdAt: '2026-10-12',
  },
  {
    id: 'PRD-002',
    boutiqueId: 'BTQ-BF-0042',
    name: 'Sac à main Élégance',
    description: 'Sac structuré noir avec fermoir doré et bandoulière amovible.',
    imageUrl: IMG_SAC_ELEGANCE,
    category: 'Sacs & Maroquinerie',
    costPrice: 10500,
    sellingPrice: 15000,
    quantity: 6,
    alertThreshold: 5,
    createdAt: '2026-10-18',
  },
  {
    id: 'PRD-003',
    boutiqueId: 'BTQ-BF-0042',
    name: 'Boubou Brodé Royal',
    description: 'Tunique ivoire broderie fil doré, coupe cérémonie.',
    imageUrl: IMG_BOUBOU_BRODE,
    category: 'Prêt-à-porter',
    costPrice: 18000,
    sellingPrice: 28000,
    quantity: 4,
    alertThreshold: 5,
    createdAt: '2026-11-02',
  },
  {
    id: 'PRD-004',
    boutiqueId: 'BTQ-BF-0042',
    name: 'Sac Cabas Cuir Ouaga',
    description: 'Grand cabas artisanal tannage naturel pour usage quotidien.',
    imageUrl: IMG_SAC_ELEGANCE,
    category: 'Sacs & Maroquinerie',
    costPrice: 14000,
    sellingPrice: 22000,
    quantity: 3,
    alertThreshold: 4,
    createdAt: '2026-11-08',
  },
  {
    id: 'PRD-005',
    boutiqueId: 'BTQ-BF-0042',
    name: 'Foulard Faso Dan Fani',
    description: 'Étole tissée à la main, finitions franges coton peigné.',
    imageUrl: IMG_PAGNE_WAX,
    category: 'Tissus & Pagnes',
    costPrice: 4000,
    sellingPrice: 7500,
    wholesalePrice: 6500,
    wholesaleMinQty: 5,
    quantity: 19,
    alertThreshold: 6,
    createdAt: '2026-11-15',
  },
];

export const INITIAL_STOCK_MOVEMENTS: StockMovement[] = [
  {
    id: 'MVT-104',
    boutiqueId: 'BTQ-BF-0042',
    productId: 'PRD-001',
    productName: 'Pagne Wax Prestige',
    type: 'Vente',
    quantityDelta: -2,
    reason: 'Vente comptoir #VNT-2611-03',
    createdAt: '2026-11-26 11:40',
  },
  {
    id: 'MVT-103',
    boutiqueId: 'BTQ-BF-0042',
    productId: 'PRD-002',
    productName: 'Sac à main Élégance',
    type: 'Vente',
    quantityDelta: -1,
    reason: 'Vente Orange Money #VNT-2611-02',
    createdAt: '2026-11-26 09:55',
  },
  {
    id: 'MVT-102',
    boutiqueId: 'BTQ-BF-0042',
    productId: 'PRD-001',
    productName: 'Pagne Wax Prestige',
    type: 'Entrée',
    quantityDelta: 15,
    reason: 'Réassort fournisseur Grand Marché',
    createdAt: '2026-11-24 15:10',
  },
  {
    id: 'MVT-101',
    boutiqueId: 'BTQ-BF-0042',
    productId: 'PRD-003',
    productName: 'Boubou Brodé Royal',
    type: 'Sortie',
    quantityDelta: -1,
    reason: 'Modèle d’exposition vitrine',
    createdAt: '2026-11-22 10:20',
  },
];

export const INITIAL_SALES: BoutikaSale[] = [
  {
    id: 'VNT-2611-03',
    boutiqueId: 'BTQ-BF-0042',
    items: [
      { productId: 'PRD-001', productName: 'Pagne Wax Prestige', quantity: 2, unitPrice: 12000, unitCost: 8500, lineTotal: 24000 },
      { productId: 'PRD-005', productName: 'Foulard Faso Dan Fani', quantity: 1, unitPrice: 7500, unitCost: 4000, lineTotal: 7500 },
    ],
    subtotal: 31500,
    discount: 1500,
    total: 30000,
    paymentMethod: 'Orange Money',
    clientName: 'Mariam Kaboré',
    status: 'Validée',
    createdAt: '2026-11-26 11:40',
  },
  {
    id: 'VNT-2611-02',
    boutiqueId: 'BTQ-BF-0042',
    items: [
      { productId: 'PRD-002', productName: 'Sac à main Élégance', quantity: 1, unitPrice: 15000, unitCost: 10500, lineTotal: 15000 },
    ],
    subtotal: 15000,
    discount: 0,
    total: 15000,
    paymentMethod: 'Moov Money',
    clientName: 'Fatoumata Sawadogo',
    status: 'Validée',
    createdAt: '2026-11-26 09:55',
  },
  {
    id: 'VNT-2611-01',
    boutiqueId: 'BTQ-BF-0042',
    items: [
      { productId: 'PRD-003', productName: 'Boubou Brodé Royal', quantity: 1, unitPrice: 28000, unitCost: 18000, lineTotal: 28000 },
    ],
    subtotal: 28000,
    discount: 0,
    total: 28000,
    paymentMethod: 'Espèces',
    clientName: 'Issaka Traoré',
    status: 'Validée',
    createdAt: '2026-11-25 17:15',
  },
];

export const INITIAL_ORDERS: BoutikaOrder[] = [
  {
    id: 'CMD-408',
    boutiqueId: 'BTQ-BF-0042',
    clientName: 'Salimata Compaoré',
    clientPhone: '+226 76 11 24 09',
    items: [
      { productId: 'PRD-003', productName: 'Boubou Brodé Royal', quantity: 1, unitPrice: 28000, lineTotal: 28000 },
      { productId: 'PRD-002', productName: 'Sac à main Élégance', quantity: 1, unitPrice: 15000, lineTotal: 15000 },
    ],
    total: 43000,
    paymentMethod: 'Orange Money',
    status: 'En préparation',
    createdAt: '2026-11-26 10:15',
  },
  {
    id: 'CMD-407',
    boutiqueId: 'BTQ-BF-0042',
    clientName: 'Boureima Zongo',
    clientPhone: '+226 71 88 03 44',
    items: [
      { productId: 'PRD-001', productName: 'Pagne Wax Prestige', quantity: 3, unitPrice: 12000, lineTotal: 36000 },
    ],
    total: 36000,
    paymentMethod: 'Espèces',
    status: 'En attente',
    createdAt: '2026-11-26 08:40',
  },
  {
    id: 'CMD-406',
    boutiqueId: 'BTQ-BF-0042',
    clientName: 'Aïssatou Diallo',
    clientPhone: '+226 78 52 90 11',
    items: [
      { productId: 'PRD-005', productName: 'Foulard Faso Dan Fani', quantity: 2, unitPrice: 7500, lineTotal: 15000 },
    ],
    total: 15000,
    paymentMethod: 'Moov Money',
    status: 'Livrée',
    createdAt: '2026-11-24 16:05',
  },
];

export const INITIAL_CLIENTS: BoutikaClient[] = [
  {
    id: 'CLI-01',
    boutiqueId: 'BTQ-BF-0042',
    name: 'Mariam Kaboré',
    phone: '+226 70 22 41 10',
    city: 'Ouagadougou · Ouaga 2000',
    totalSpent: 114000,
    ordersCount: 5,
    lastVisit: '2026-11-26',
  },
  {
    id: 'CLI-02',
    boutiqueId: 'BTQ-BF-0042',
    name: 'Salimata Compaoré',
    phone: '+226 76 11 24 09',
    city: 'Ouagadougou · Patte d’Oie',
    totalSpent: 78500,
    ordersCount: 3,
    lastVisit: '2026-11-26',
  },
  {
    id: 'CLI-03',
    boutiqueId: 'BTQ-BF-0042',
    name: 'Issaka Traoré',
    phone: '+226 74 90 12 65',
    city: 'Bobo-Dioulasso',
    totalSpent: 56000,
    ordersCount: 2,
    lastVisit: '2026-11-25',
  },
  {
    id: 'CLI-04',
    boutiqueId: 'BTQ-BF-0042',
    name: 'Fatoumata Sawadogo',
    phone: '+226 72 34 89 01',
    city: 'Ouagadougou · Zogona',
    totalSpent: 43000,
    ordersCount: 2,
    lastVisit: '2026-11-26',
  },
];

export const INITIAL_EXPENSES: BoutikaExpense[] = [
  {
    id: 'DEP-201',
    boutiqueId: 'BTQ-BF-0042',
    label: 'Livraison express client Ouaga 2000',
    category: 'Transport & Livraison',
    amount: 2500,
    date: '2026-11-26',
  },
  {
    id: 'DEP-202',
    boutiqueId: 'BTQ-BF-0042',
    label: 'Emballages & sacs papier personnalisés',
    category: 'Fournitures',
    amount: 6000,
    date: '2026-11-25',
  },
  {
    id: 'DEP-203',
    boutiqueId: 'BTQ-BF-0042',
    label: 'Forfait internet boutique & téléphone',
    category: 'Télécoms',
    amount: 10000,
    date: '2026-11-20',
  },
];

export const INITIAL_SESSIONS: SessionRecord[] = [
  {
    id: 'SES-01',
    device: 'Chrome · Samsung Galaxy A54 (Android)',
    location: 'Ouagadougou, Burkina Faso',
    ipMasked: '197.239.xx.14',
    lastActive: 'Session actuelle',
    current: true,
  },
  {
    id: 'SES-02',
    device: 'Navigateur Bureau · Windows 11',
    location: 'Ouagadougou, Burkina Faso',
    ipMasked: '197.239.xx.14',
    lastActive: 'Hier à 18:12',
    current: false,
  },
];

export const INITIAL_ADMIN_MERCHANTS: AdminMerchantRecord[] = [
  {
    id: 'MRC-01',
    boutiqueId: 'BTQ-BF-0042',
    boutiqueName: 'Élégance Mode',
    ownerName: 'Aminata Ouédraogo',
    phone: '+226 70 45 18 92',
    city: 'Ouagadougou',
    planId: 'premium',
    status: 'Actif',
    expirationDate: '2026-12-01',
    monthlyRevenueFCFA: 5000,
  },
  {
    id: 'MRC-02',
    boutiqueId: 'BTQ-BF-0087',
    boutiqueName: 'Kouka Électronique',
    ownerName: 'Moussa Sanogo',
    phone: '+226 76 30 44 12',
    city: 'Bobo-Dioulasso',
    planId: 'business',
    status: 'Actif',
    expirationDate: '2026-12-14',
    monthlyRevenueFCFA: 10000,
  },
  {
    id: 'MRC-03',
    boutiqueId: 'BTQ-BF-0105',
    boutiqueName: 'Saveurs du Faso',
    ownerName: 'Rasmata Ilboudo',
    phone: '+226 71 09 55 80',
    city: 'Koudougou',
    planId: 'standard',
    status: 'Expiré',
    expirationDate: '2026-11-20',
    monthlyRevenueFCFA: 2000,
  },
  {
    id: 'MRC-04',
    boutiqueId: 'BTQ-BF-0118',
    boutiqueName: 'Sankara Cosmétiques',
    ownerName: 'Nadine Bazié',
    phone: '+226 78 14 29 03',
    city: 'Ouagadougou',
    planId: 'premium',
    status: 'En attente de paiement',
    expirationDate: '2026-11-26',
    monthlyRevenueFCFA: 5000,
  },
  {
    id: 'MRC-05',
    boutiqueId: 'BTQ-CI-0201',
    boutiqueName: 'Cocody Tissus',
    ownerName: 'Koffi Yao',
    phone: '+225 07 48 19 22',
    city: 'Abidjan',
    planId: 'business',
    status: 'Suspendu',
    expirationDate: '2026-11-10',
    monthlyRevenueFCFA: 10000,
  },
];

export const INITIAL_PLATFORM_PAYMENTS: PlatformPaymentRecord[] = [
  {
    id: 'TX-BF-9941',
    boutiqueName: 'Élégance Mode',
    ownerName: 'Aminata Ouédraogo',
    planName: 'Formule Premium',
    amountFCFA: 5000,
    provider: 'Orange Money',
    reference: 'OM-261101-88412',
    date: '2026-11-26 09:14',
    status: 'Confirmé',
  },
  {
    id: 'TX-BF-9938',
    boutiqueName: 'Kouka Électronique',
    ownerName: 'Moussa Sanogo',
    planName: 'Formule Business',
    amountFCFA: 10000,
    provider: 'Agrégateur UEMOA',
    reference: 'AG-261125-10294',
    date: '2026-11-25 16:40',
    status: 'Confirmé',
  },
  {
    id: 'TX-BF-9931',
    boutiqueName: 'Sankara Cosmétiques',
    ownerName: 'Nadine Bazié',
    planName: 'Formule Premium',
    amountFCFA: 5000,
    provider: 'Moov Money',
    reference: 'MM-261126-00419',
    date: '2026-11-26 12:05',
    status: 'En attente',
  },
];

export const INITIAL_SUPPLIERS: BoutiqueSupplier[] = [
  {
    id: 'FRN-01',
    boutiqueId: 'BTQ-BF-0042',
    name: 'Maison Ouédraogo Textiles (Grand Marché)',
    city: 'Ouagadougou',
    specialty: 'Pagnes Wax & Tissus imprimés',
    phone: '+226 70 18 64 20',
    lastProductDelivered: 'Pagne Wax Prestige (15 coupons)',
    lastDeliveryDate: '2026-11-24',
  },
  {
    id: 'FRN-02',
    boutiqueId: 'BTQ-BF-0042',
    name: 'Atelier Cuir du Faso',
    city: 'Ouagadougou · Gounghin',
    specialty: 'Sacs & Maroquinerie artisanale',
    phone: '+226 76 44 19 08',
    lastProductDelivered: 'Sac Cabas Cuir Ouaga',
    lastDeliveryDate: '2026-11-08',
  },
  {
    id: 'FRN-03',
    boutiqueId: 'BTQ-BF-0042',
    name: 'Coopérative Tissage Dan Fani',
    city: 'Koudougou',
    specialty: 'Foulards & Boubous Faso Dan Fani',
    phone: '+226 71 55 32 90',
    lastProductDelivered: 'Foulard Faso Dan Fani',
    lastDeliveryDate: '2026-11-15',
  },
];

export const INITIAL_MEMORIES: BoutiqueMemoryEntry[] = [
  {
    id: 'MEM-PREF-01',
    boutiqueId: 'BTQ-BF-0042',
    category: 'preferences',
    title: 'Politique de livraison Ouagadougou',
    content:
      'Livraison standard dans les arrondissements de Ouagadougou à 1 500 F CFA ; gratuite dès 50 000 F CFA d’achat.',
    sourceLabel: 'Préférence validée par Aminata Ouédraogo',
    confidence: 'Confirmé par le commerçant',
    createdAt: '2026-11-05',
    updatedAt: '2026-11-18',
  },
  {
    id: 'MEM-PREF-02',
    boutiqueId: 'BTQ-BF-0042',
    category: 'preferences',
    title: 'Plafond des remises comptoir',
    content:
      'Remise maximale autorisée sans accord spécial : 5 % pour les clientes fidèles (à partir de 3 achats).',
    sourceLabel: 'Règle commerciale permanente',
    confidence: 'Confirmé par le commerçant',
    createdAt: '2026-11-10',
    updatedAt: '2026-11-10',
  },
  {
    id: 'MEM-CONV-01',
    boutiqueId: 'BTQ-BF-0042',
    category: 'conversational',
    title: 'Préparation stock Fêtes de fin d’année',
    content:
      'La gérante souhaite prioriser le réassort des Boubous Brodés Royaux et des Sacs Cabas avant le 15 décembre.',
    sourceLabel: 'Conversation « Bilan et réassort novembre »',
    confidence: 'Confirmé par le commerçant',
    createdAt: '2026-11-22',
    updatedAt: '2026-11-22',
  },
  {
    id: 'MEM-DOC-01',
    boutiqueId: 'BTQ-BF-0042',
    category: 'documentary',
    title: 'Tarif fournisseur Maison Ouédraogo Textiles — T4 2026',
    content:
      'Grille tarifaire gros : Pagne Wax Prestige à 8 500 F CFA/coupon dès 10 pièces ; délai réassort 24h sur Ouagadougou.',
    sourceLabel: 'Document importé (PDF)',
    confidence: 'Document importé',
    createdAt: '2026-11-12',
    updatedAt: '2026-11-12',
    documentMeta: {
      fileName: 'tarif-gros-textiles-t4-2026.pdf',
      fileType: 'Liste de prix',
      sizeLabel: '420 Ko',
      indexedChunks: 6,
    },
  },
  {
    id: 'MEM-DOC-02',
    boutiqueId: 'BTQ-BF-0042',
    category: 'documentary',
    title: 'Catalogue Collection Cérémonie 2026',
    content:
      'Références broderie or et maroquinerie assortie destinées aux mariages et cérémonies à Ouagadougou.',
    sourceLabel: 'Catalogue boutique (PDF)',
    confidence: 'Document importé',
    createdAt: '2026-11-03',
    updatedAt: '2026-11-03',
    documentMeta: {
      fileName: 'catalogue-ceremonie-elegance-2026.pdf',
      fileType: 'Catalogue',
      sizeLabel: '1,8 Mo',
      indexedChunks: 14,
    },
  },
];

export const INITIAL_AI_CONVERSATIONS: AiConversationThread[] = [
  {
    id: 'CONV-01',
    boutiqueId: 'BTQ-BF-0042',
    title: 'Suivi ventes & alertes de stock',
    createdAt: '2026-11-26 09:30',
    updatedAt: '2026-11-26 11:45',
    messages: [
      {
        id: 'ai-welcome-01',
        sender: 'assistant',
        timestamp: '09:30',
        executionMode: 'structured_function',
        sources: ['Profil boutique Élégance Mode', 'Mémoire active (5 éléments)'],
        text: 'Bonjour Aminata Ouédraogo. Je suis connecté en ligne à la mémoire commerciale de Élégance Mode. Posez-moi vos questions ou dictez une opération.',
      },
      {
        id: 'ai-hist-u1',
        sender: 'merchant',
        timestamp: '11:42',
        text: 'Rappelle-moi les conditions de livraison que j’ai définies.',
      },
      {
        id: 'ai-hist-a1',
        sender: 'assistant',
        timestamp: '11:42',
        executionMode: 'ai_synthesis',
        sources: ['Mémoire des préférences · Politique de livraison Ouagadougou'],
        text: 'Faits enregistrés dans vos préférences permanentes :\n• Livraison standard à Ouagadougou : 1 500 F CFA.\n• Livraison offerte dès 50 000 F CFA d’achat.\nSouhaitez-vous modifier ou ajouter une règle pour un autre quartier ?',
      },
    ],
  },
  {
    id: 'CONV-02',
    boutiqueId: 'BTQ-BF-0042',
    title: 'Réassort fournisseurs novembre',
    createdAt: '2026-11-24 15:20',
    updatedAt: '2026-11-24 15:25',
    messages: [
      {
        id: 'ai-hist-u2',
        sender: 'merchant',
        timestamp: '15:20',
        text: 'Quel fournisseur m’a livré mes derniers pagnes ?',
      },
      {
        id: 'ai-hist-a2',
        sender: 'assistant',
        timestamp: '15:20',
        executionMode: 'structured_function',
        sources: [
          'Base fournisseurs (Maison Ouédraogo Textiles)',
          'Mouvements de stock (#MVT-102)',
          'Mémoire documentaire (tarif-gros-textiles-t4-2026.pdf)',
        ],
        text: 'D’après votre historique de stock et vos fiches fournisseurs :\n• Fournisseur : Maison Ouédraogo Textiles (Grand Marché, Ouagadougou)\n• Dernière livraison : Pagne Wax Prestige (15 coupons) le 24/11/2026\n• Tarif documenté : 8 500 F CFA/coupon dès 10 pièces.',
      },
    ],
  },
];

export const INITIAL_AI_USAGE_LOGS: AiUsageLogEntry[] = [
  {
    id: 'USG-03',
    boutiqueId: 'BTQ-BF-0042',
    date: '2026-11-26 11:42',
    queryLabel: 'Rappel conditions de livraison (Mémoire préférences)',
    mode: 'Synthèse IA (1 crédit)',
    creditsUsed: 1,
  },
  {
    id: 'USG-02',
    boutiqueId: 'BTQ-BF-0042',
    date: '2026-11-24 15:20',
    queryLabel: 'Recherche dernier fournisseur pagnes',
    mode: 'Fonction structurée (0 crédit IA)',
    creditsUsed: 0,
  },
  {
    id: 'USG-01',
    boutiqueId: 'BTQ-BF-0042',
    date: '2026-11-22 10:15',
    queryLabel: 'Analyse marges & réassort décembre',
    mode: 'Synthèse IA (1 crédit)',
    creditsUsed: 1,
  },
];

export const INITIAL_AI_PLATFORM_SETTINGS: AiPlatformSettings = {
  selectedModel: 'gemini-2.5-flash (Recommandé · Économique — Phase 5)',
  retentionMonths: 24,
  maxSimultaneousSessions: 2,
  orangeMerchantCode: '',
  moovPartnerId: '',
  latestAppVersion: '1.1.3',
  apkDownloadUrl: '',
};

