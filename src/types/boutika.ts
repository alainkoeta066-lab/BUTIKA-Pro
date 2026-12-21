import type { BilanReport } from '../utils/bilan';
import type { DailyActionsReport } from '../utils/boutiqueKnowledge';

export type PlanId = 'decouverte' | 'standard' | 'premium' | 'business' | (string & {});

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
  | 'subscription'
  | 'help';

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

export type AccountMode = 'local' | 'google';

export type SmsVerificationStatus = 'unverified' | 'pending' | 'verified';

export interface BoutiqueProfile {
  id: string;
  ownerUid?: string;
  ownerAccountId?: string;
  accountMode?: AccountMode;
  createdAt?: string;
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

export interface LocalMerchantAccount {
  accountId: string;
  boutiqueId: string;
  phoneE164: string;
  phoneNational: string;
  countryDialCode: string;
  phoneDisplay: string;
  ownerName: string;
  boutiqueName: string;
  city: string;
  accountMode: 'local';
  phoneVerified: boolean;
  smsVerificationStatus: SmsVerificationStatus;
  pinHash: string;
  pinSalt: string;
  pinKdf: 'pbkdf2-sha256-v1' | 'iter-sha256-v1';
  pinIterations: number;
  failedLoginAttempts: number;
  lockedUntilMs: number | null;
  createdAt: string;
  updatedAt: string;
  lastLoginAt?: string;
}

export interface LocalSessionRecord {
  activeAccountId: string;
  activeBoutiqueId: string;
  signedInAt: string;
}

export interface EncryptedShopBackupPreview {
  version: 2;
  boutiqueId: string;
  boutiqueName: string;
  ownerName: string;
  phone: string;
  city: string;
  exportedAt: string;
  productsCount: number;
  salesCount: number;
  clientsCount: number;
  expensesCount: number;
  ordersCount: number;
  accountMode: AccountMode;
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
  ownerUid?: string;
  ownerEmail?: string;
  subdomainSlug?: string;
  boutiqueName: string;
  ownerName: string;
  phone: string;
  city: string;
  address?: string;
  openingHours?: string;
  category?: string;
  acceptedPayments?: PaymentMethodBF[];
  currency?: string;
  planId: PlanId;
  status: SubscriptionStatus;
  subscriptionStartDate?: string;
  expirationDate: string;
  autoRenew?: boolean;
  monthlyRevenueFCFA: number;
  productsCount?: number;
  salesCount?: number;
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
  | 'PDF généré — prêt à partager'
  | 'Échec génération PDF'
  | 'Notification programmée (Android)'
  | 'Notification test envoyée'
  | 'PDF partagé sur WhatsApp (confirmation manuelle)'
  | 'Envoyé automatiquement (WhatsApp Cloud)'
  | 'Envoi auto texte OK (PDF non envoyé)'
  | 'Échec envoi auto (API WhatsApp non configurée)'
  | 'Échec envoi auto (hors ligne ou compte Google requis)'
  | 'Envoi automatique programmé'
  | 'Lancé vers WhatsApp'
  | 'PDF partagé sur WhatsApp'
  | 'Notification envoyée (en attente WhatsApp)'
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

export type PlatformUserRole = 'platform_owner' | 'merchant' | 'employee' | 'unauthenticated';

export interface AdminServerDiagnostics {
  firebaseConfigLoaded: boolean;
  firebaseAdminInitialized: boolean;
  verifyIdTokenOperational: boolean;
  revocationCheckOperational: boolean;
  adminFirestoreRestConfigured: boolean;
  activeSessionEnforced: boolean;
  inactivityTimeoutMinutes: number;
  maxSessionMinutes: number;
  passcodeSource: 'env' | 'local-vault' | 'unconfigured';
  lastCheckedAt: string;
}

export interface AdminIamCapabilities {
  mode: 'no-iam-idtoken-only';
  idTokenVerificationEnabled: boolean;
  revocationCheckEnabled: boolean;
  customClaimsWriteEnabled: boolean;
  adminFirestoreSdkEnabled: boolean;
  ownerVerificationSources: string[];
  limitations: string[];
  requiredIamRolesForFullAdminSdk: string[];
  diagnostics?: AdminServerDiagnostics;
}

export type PlatformEventSeverity = 'info' | 'warning' | 'critical';

export type PlatformEventType =
  | 'shop_created'
  | 'login_success'
  | 'login_failed'
  | 'unauthorized_admin_attempt'
  | 'settings_changed'
  | 'pin_changed'
  | 'sync_error'
  | 'quota_alert'
  | 'shop_status_changed'
  | 'subscription_updated'
  | 'rule_anomaly'
  | 'admin_console_accessed';

export interface PlatformEventRecord {
  id: string;
  boutiqueId: string;
  boutiqueName: string;
  ownerUid?: string;
  type: PlatformEventType;
  severity: PlatformEventSeverity;
  actorRole: PlatformUserRole;
  actorMasked: string;
  message: string;
  detail?: string;
  createdAt: string;
}

export type AdminAlertStatus = 'nouvelle' | 'en_examen' | 'resolue' | 'classee';

export interface AdminAlertRecord {
  id: string;
  boutiqueId: string;
  boutiqueName: string;
  code: string;
  category: string;
  severity: 'critical' | 'high' | 'medium' | 'low';
  title: string;
  detail: string;
  recommendedAction: string;
  status: AdminAlertStatus;
  internalNote: string;
  createdAt: string;
  updatedAt: string;
  updatedByMasked?: string;
}

export type AdminAuditLogAction =
  | 'admin_console_opened'
  | 'admin_shop_inspected'
  | 'admin_shop_status_changed'
  | 'admin_alert_updated'
  | 'admin_shop_note_saved'
  | 'admin_platform_config_updated'
  | 'admin_payment_reviewed'
  | 'admin_passcode_updated'
  | 'admin_access_denied';

export interface AdminAuditLogRecord {
  id: string;
  action: AdminAuditLogAction;
  actorUid: string;
  actorEmailMasked: string;
  targetBoutiqueId?: string;
  targetAlertId?: string;
  reason?: string;
  detail: string;
  createdAt: string;
}

export interface BoutiqueAdminMetaRecord {
  boutiqueId: string;
  internalNote: string;
  authorizedUsersCount?: number;
  lastActivityAt?: string;
  lastSyncStatus?: 'ok' | 'degraded' | 'offline';
  lastStatusReason?: string;
  updatedAt: string;
  updatedByUid: string;
}

export type SupportMessageSender = 'admin' | 'merchant';

export type SupportMessageTopic =
  | 'general'
  | 'trial_limit'
  | 'payment'
  | 'bug'
  | 'subscription';

export interface SupportMessage {
  id: string;
  boutiqueId: string;
  ownerUid: string;
  senderRole: SupportMessageSender;
  senderUid: string;
  senderLabel: string;
  body: string;
  topic: SupportMessageTopic;
  createdAtStr: string;
}

export interface SupportThreadSummary {
  boutiqueId: string;
  boutiqueName: string;
  ownerUid: string;
  ownerName: string;
  lastMessagePreview: string;
  lastSenderRole: SupportMessageSender;
  lastMessageAtStr: string;
  unreadByAdmin: number;
  unreadByMerchant: number;
}
