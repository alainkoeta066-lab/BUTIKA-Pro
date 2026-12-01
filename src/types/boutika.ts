import type { BilanReport } from '../utils/bilan';
import type { DailyActionsReport } from '../utils/boutiqueKnowledge';

export type PlanId = 'decouverte' | 'standard' | 'premium' | 'business';

export type SubscriptionStatus =
  | 'En attente de paiement'
  | 'Actif'
  | 'Expiré'
  | 'Suspendu'
  | 'Annulé';

export type PaymentMethodBF =
  | 'Espèces'
  | 'Orange Money'
  | 'Moov Money'
  | 'Carte bancaire'
  | 'Agrégateur UEMOA'
  | 'Crédit client';

export type MerchantSection =
  | 'dashboard'
  | 'assistant'
  | 'products'
  | 'stock'
  | 'sales'
  | 'orders'
  | 'clients'
  | 'expenses'
  | 'reports'
  | 'settings'
  | 'subscription';

export type AppSurface = 'public' | 'auth' | 'onboarding' | 'merchant' | 'admin';

export interface SubscriptionPlan {
  id: PlanId;
  name: string;
  priceFCFA: number;
  durationDays: number;
  tagline: string;
  dashboardAccess: boolean;
  maxBoutiques: number;
  maxProducts: number;
  aiDailyQuota?: number;
  aiMonthlyQuota: number;
  maxDailySales?: number;
  aiTier: string;
  highlighted?: boolean;
  features: string[];
}

export interface SubscriptionRecord {
  planId: PlanId;
  status: SubscriptionStatus;
  startDate: string;
  expirationDate: string;
  autoRenew: boolean;
}

export interface SubscriptionPayment {
  id: string;
  date: string;
  planName: string;
  amountFCFA: number;
  provider: 'Orange Money' | 'Moov Money' | 'Agrégateur UEMOA';
  reference: string;
  status: 'Confirmé (Démo)' | 'Confirmé' | 'En attente' | 'Échoué';
}

export interface BoutiqueProfile {
  id: string;
  ownerUid?: string;
  subdomainSlug: string;
  name: string;
  logoPreset: 'emerald-crown' | 'electric-arch' | 'gold-loom' | 'midnight-seal';
  ownerName: string;
  phone: string;
  city: string;
  address: string;
  openingHours: string;
  category: string;
  acceptedPayments: PaymentMethodBF[];
  currency: string;
}

export interface BoutikaProduct {
  id: string;
  boutiqueId: string;
  name: string;
  description: string;
  imageUrl: string;
  category: string;
  costPrice: number;
  sellingPrice: number;
  wholesalePrice?: number;
  wholesaleMinQty?: number;
  quantity: number;
  alertThreshold: number;
  createdAt: string;
}

export interface StockMovement {
  id: string;
  boutiqueId: string;
  productId: string;
  productName: string;
  type: 'Entrée' | 'Sortie' | 'Vente' | 'Annulation';
  quantityDelta: number;
  reason: string;
  createdAt: string;
}

export interface SaleLineItem {
  productId: string;
  productName: string;
  quantity: number;
  unitPrice: number;
  unitCost?: number;
  priceTier?: 'detail' | 'gros';
  lineTotal: number;
}

export interface BoutikaSale {
  id: string;
  boutiqueId: string;
  items: SaleLineItem[];
  subtotal: number;
  discount: number;
  total: number;
  paymentMethod: PaymentMethodBF;
  clientName: string;
  status: 'Validée' | 'Annulée';
  createdAt: string;
  cancelReason?: string;
  paidAmount?: number;
  creditRemaining?: number;
}

export interface BoutikaOrder {
  id: string;
  boutiqueId: string;
  clientName: string;
  clientPhone: string;
  items: SaleLineItem[];
  total: number;
  paymentMethod: PaymentMethodBF;
  status: 'En attente' | 'En préparation' | 'Livrée' | 'Annulée';
  createdAt: string;
}

export interface BoutikaClient {
  id: string;
  boutiqueId: string;
  name: string;
  phone: string;
  city: string;
  totalSpent: number;
  ordersCount: number;
  lastVisit: string;
  creditBalance?: number;
}

export interface BoutikaExpense {
  id: string;
  boutiqueId: string;
  label: string;
  category: string;
  amount: number;
  date: string;
}

export interface BoutiqueSupplier {
  id: string;
  boutiqueId: string;
  name: string;
  city: string;
  specialty: string;
  phone: string;
  lastProductDelivered: string;
  lastDeliveryDate: string;
}

export type BoutiqueMemoryCategory = 'preferences' | 'conversational' | 'documentary';

export interface BoutiqueMemoryEntry {
  id: string;
  boutiqueId: string;
  category: BoutiqueMemoryCategory;
  title: string;
  content: string;
  sourceLabel: string;
  confidence: 'Confirmé par le commerçant' | 'Document importé';
  createdAt: string;
  updatedAt: string;
  archived?: boolean;
  documentMeta?: {
    fileName: string;
    fileType: 'PDF' | 'Catalogue' | 'Liste de prix' | 'Note fournisseur';
    sizeLabel: string;
    indexedChunks: number;
  };
}

export interface AiPendingAction {
  type: 'add_stock' | 'record_sale' | 'update_price' | 'create_order' | 'save_memory' | 'add_expense';
  summary: string;
  productId?: string;
  productName: string;
  quantity: number;
  unitPrice: number;
  category?: string;
  expenseCategory?: string;
  clientName?: string;
  clientPhone?: string;
  memoryEntry?: {
    category: BoutiqueMemoryCategory;
    title: string;
    content: string;
  };
}

export interface UnsupportedQuestionEntry {
  id: string;
  text: string;
  createdAt: string;
  closestSamples: string[];
}

export interface AiMessage {
  id: string;
  sender: 'merchant' | 'assistant';
  text: string;
  timestamp: string;
  sources?: string[];
  executionMode?: 'structured_function' | 'ai_synthesis';
  pendingAction?: AiPendingAction;
  actionStatus?: 'pending' | 'confirmed' | 'cancelled';
  bilanReport?: BilanReport;
  bilanChoices?: ('day' | 'month' | 'year')[];
  dailyActionsReport?: DailyActionsReport;
  toolName?: string;
  toolFullText?: string;
  toolChoices?: string[];
  isUnsupported?: boolean;
  unsupportedLogEntry?: {
    text: string;
    closestSamples: string[];
  };
}

export interface AiConversationThread {
  id: string;
  boutiqueId: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  messages: AiMessage[];
}

export interface AiUsageLogEntry {
  id: string;
  boutiqueId: string;
  date: string;
  queryLabel: string;
  mode: 'Fonction structurée (0 crédit IA)' | 'Synthèse IA (1 crédit)' | 'IA Gemini en ligne (Illimitée)' | 'IA Gemini en ligne (Quota)';
  creditsUsed: number;
  promptTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  estimatedCostFCFA?: number;
}

export interface AiPlatformSettings {
  selectedModel: string;
  retentionMonths: number;
  maxSimultaneousSessions: number;
  orangeMerchantCode: string;
  moovPartnerId: string;
  latestAppVersion?: string;
  apkDownloadUrl?: string;
  releaseNotes?: string;
}

export interface SessionRecord {
  id: string;
  device: string;
  location: string;
  ipMasked: string;
  lastActive: string;
  current: boolean;
}

export interface AdminMerchantRecord {
  id: string;
  boutiqueId: string;
  boutiqueName: string;
  ownerName: string;
  phone: string;
  city: string;
  planId: PlanId;
  status: SubscriptionStatus;
  expirationDate: string;
  monthlyRevenueFCFA: number;
}

export interface PlatformPaymentRecord {
  id: string;
  boutiqueId?: string;
  paymentId?: string;
  planId?: PlanId;
  boutiqueName: string;
  ownerName: string;
  planName: string;
  amountFCFA: number;
  provider: 'Orange Money' | 'Moov Money' | 'Agrégateur UEMOA';
  reference: string;
  date: string;
  status: 'Confirmé (Démo)' | 'Confirmé' | 'En attente' | 'Suspendu' | 'Refusé';
}

export type DigestLogStatus =
  | 'Aperçu'
  | 'Envoi automatique (simulation en démo)'
  | 'Ouvert dans WhatsApp (envoi manuel)';

export interface DigestLogEntry {
  id: string;
  dateKey: string;
  triggeredAt: string;
  recipientPhone: string;
  periodsLabel: string;
  message: string;
  status: DigestLogStatus;
}

export interface OwnerProfileRecord {
  fullName: string;
  whatsappPhone: string;
  secondaryPhone: string;
  email: string;
  notes: string;
  passwordHash: string | null;
  passwordSalt: string | null;
  updatedAt: string;
}
