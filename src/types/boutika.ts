import type { BilanReport } from '../utils/bilan';
import type { DailyActionsReport } from '../utils/boutiqueKnowledge';

export type PlanId = 'decouverte' | 'lifetime' | 'standard' | 'premium' | 'business' | (string & {});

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
  | 'Crédit client'
  | (string & {});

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
  | 'help'
  | 'about';

export type AppSurface = 'public' | 'auth' | 'onboarding' | 'merchant' | 'admin';

export type LifetimePaymentMethod = 'ORANGE_MONEY' | 'MAX_IT';

export interface LifetimeLicenseRecord {
  version: 1;
  productCode: 'PRO3000';
  offerName: string;
  priceFCFA: number;
  installationId: string;
  boutiqueId: string;
  activationCode: string;
  codeHash: string;
  nonce: string;
  issuedAt: string;
  activatedAt: string;
  integritySeal: string;
  requestId?: string;
  requestCodeHash?: string;
  activationMethod?: 'SIGNED_BTK1' | 'PERSONAL_PDF_CODE';
}

export interface OrangeMoneyPaymentDeclaration {
  declarationId: string;
  requestId?: string;
  requestCodeHash?: string;
  encryptedProofFileName?: string | null;
  encryptedEnvelope?: string | null;
  boutiqueId: string;
  installationId: string;
  amountFCFA: number;
  paymentMethod?: LifetimePaymentMethod;
  orangeMoneyCode: string;
  transactionReference: string;
  proofFileName?: string | null;
  declaredAt: string;
  status: 'EN_ATTENTE_VALIDATION_PROPRIETAIRE';
}

export interface RemoteSignedLicenseResponse {
  ok: boolean;
  status?: 'issued' | 'pending' | 'not_found' | 'revoked';
  installationId?: string;
  activationCode?: string;
  issuedAt?: string;
  message?: string;
}

export type InstallationLicenseStatus =
  | 'trial_active'
  | 'trial_expired'
  | 'lifetime_active'
  | 'clone_locked';

export interface InstallationLicenseSnapshot {
  status: InstallationLicenseStatus;
  isUnlocked: boolean;
  installationId: string;
  trialStartedAt: string | null;
  trialEndsAt: string | null;
  remainingMs: number;
  remainingLabel: string;
  lifetimeActivatedAt: string | null;
  pendingPaymentDeclaration: OrangeMoneyPaymentDeclaration | null;
  lockReason: string | null;
  clockRollbackDetected: boolean;
}

export interface SubscriptionPlan {
  id: PlanId;
  name: string;
  priceFCFA: number;
  durationDays: number;
  isLifetime?: boolean;
  tagline: string;
  dashboardAccess: boolean;
  maxBoutiques: number;
  maxDevices?: number;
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

export type MerchantAccessStatus =
  | 'INSCRIPTION_EN_ATTENTE'
  | 'ESSAI_EN_ATTENTE'
  | 'ESSAI_ACTIF'
  | 'ESSAI_EXPIRE'
  | 'ABONNEMENT_EN_ATTENTE'
  | 'PAIEMENT_EN_VERIFICATION'
  | 'ABONNEMENT_ACTIF'
  | 'ABONNEMENT_EXPIRE'
  | 'COMPTE_SUSPENDU'
  | 'COMPTE_REFUSE';

export type MobileMoneyOperatorKey = 'orange_money_bf' | 'moov_money_bf';
export type MobileMoneyOperatorLabel = 'Orange Money' | 'Moov Money';

export interface MobileMoneyOperatorConfig {
  number: string;
  beneficiaryName: string;
  active: boolean;
}

export interface PaymentSettingsRecord {
  id: 'current';
  orangeMoney: MobileMoneyOperatorConfig;
  moovMoney: MobileMoneyOperatorConfig;
  instructions: string;
  paymentSystemEnabled: boolean;
  updatedByUid: string;
  updatedAt: string;
}

export interface PaymentSettingsHistoryEntry {
  id: string;
  orangeMoney: MobileMoneyOperatorConfig;
  moovMoney: MobileMoneyOperatorConfig;
  paymentSystemEnabled: boolean;
  changeSummary: string;
  changedByUid: string;
  changedByEmailMasked: string;
  createdAt: string;
}

export interface PublicPaymentOperatorView {
  number: string;
  beneficiaryName: string;
  active: boolean;
}

export interface PublicPaymentConfig {
  orangeMoney: PublicPaymentOperatorView;
  moovMoney: PublicPaymentOperatorView;
  paymentSystemActive: boolean;
  instructions?: string;
}

export type MerchantTrialStatus =
  | 'EN_ATTENTE'
  | 'ACTIF'
  | 'EXPIRE'
  | 'REFUSE'
  | 'INFO_DEMANDEE';

export interface MerchantTrialRecord {
  trialId: string;
  merchantId: string;
  boutiqueId: string;
  ownerUid?: string;
  status: MerchantTrialStatus;
  requestedAt: string;
  approvedByUid?: string;
  approvedByEmailMasked?: string;
  trialStartedAt?: string;
  trialExpiresAt?: string;
  decisionNote?: string;
  updatedAt: string;
}

export interface MerchantPhoneHistoryEntry {
  phoneE164: string;
  changedAt: string;
  reason?: string;
  changedByUid?: string;
}

export interface MerchantBillingProfile {
  merchantId: string;
  ownerUid?: string;
  localAccountId?: string;
  phoneE164: string;
  phoneDisplay: string;
  ownerName: string;
  city: string;
  primaryBoutiqueId: string;
  primaryBoutiqueName: string;
  accessStatus: MerchantAccessStatus;
  hasUsedFreeTrial: boolean;
  trialId?: string;
  duplicateFlagged: boolean;
  duplicateMatchedMerchantId?: string;
  firstRegisteredAt: string;
  phoneChangedCount: number;
  lastDecisionNote?: string;
  createdAt: string;
  updatedAt: string;
}

export type PaymentRequestStatus =
  | 'EN_ATTENTE'
  | 'EN_VERIFICATION'
  | 'CONFIRME'
  | 'REFUSE';

export type PaymentRequestSource =
  | 'merchant_declaration'
  | 'admin_sms_import'
  | 'api_webhook';

export interface PaymentRequestRecord {
  requestId: string;
  merchantId: string;
  boutiqueId: string;
  boutiqueName: string;
  ownerUid?: string;
  merchantPhoneE164: string;
  merchantPhoneDisplay: string;
  planId: PlanId;
  planName: string;
  expectedAmountFCFA: number;
  declaredAmountFCFA: number;
  provider: MobileMoneyOperatorLabel;
  transactionReference: string;
  normalizedReference: string;
  declaredPaymentDate: string;
  status: PaymentRequestStatus;
  idempotencyKey: string;
  source: PaymentRequestSource;
  reviewedByUid?: string;
  reviewedByEmailMasked?: string;
  reviewedAt?: string;
  validatedAmountFCFA?: number;
  decisionNote?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentTransactionRecord {
  transactionId: string;
  requestId: string;
  merchantId: string;
  boutiqueId: string;
  boutiqueName: string;
  ownerUid?: string;
  planId: PlanId;
  planName: string;
  provider: MobileMoneyOperatorLabel;
  normalizedReference: string;
  validatedAmountFCFA: number;
  validatedByUid: string;
  validatedByEmailMasked: string;
  validatedAt: string;
  previousExpirationDate?: string;
  newExpirationDate: string;
  createdAt: string;
}

export interface BillingSubscriptionRecord {
  subscriptionId: string;
  merchantId: string;
  boutiqueId: string;
  ownerUid?: string;
  planId: PlanId;
  planName: string;
  sourceRequestId?: string;
  sourceTrialId?: string;
  status: 'ACTIF' | 'EXPIRE' | 'SUSPENDU';
  startDate: string;
  expirationDate: string;
  activatedByUid: string;
  createdAt: string;
}

export type AccountMode = 'local' | 'google';

export type SmsVerificationStatus = 'unverified' | 'pending' | 'verified';

export interface BoutiqueProfile {
  id: string;
  ownerUid?: string;
  ownerAccountId?: string;
  merchantId?: string;
  accessStatus?: MerchantAccessStatus;
  accountMode?: AccountMode;
  createdAt?: string;
  subdomainSlug: string;
  name: string;
  logoPreset: 'emerald-crown' | 'electric-arch' | 'gold-loom' | 'midnight-seal';
  photoDataUrl?: string | null;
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
  merchantId?: string;
  accessStatus?: MerchantAccessStatus;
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
  photoDataUrl?: string;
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
  passcodeSource: 'env' | 'local-vault' | 'firestore' | 'unconfigured';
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
  | 'admin_access_denied'
  | 'admin_payment_settings_updated'
  | 'admin_trial_approved'
  | 'admin_trial_rejected'
  | 'admin_trial_info_requested'
  | 'admin_payment_requested_check'
  | 'admin_payment_confirmed'
  | 'admin_payment_rejected'
  | 'admin_merchant_duplicate_flagged'
  | 'admin_merchant_phone_changed'
  | 'admin_merchant_status_changed'
  | 'admin_remote_config_updated'
  | 'admin_boutique_override_updated'
  | 'admin_remote_command_sent'
  | 'admin_device_revoked'
  | 'admin_device_restored';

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

// =========================================================================
// Remote Admin Control, Global Configuration, Devices & Allowlisted Commands
// =========================================================================

export interface FeatureFlagsConfig {
  salesEnabled: boolean;
  productsEnabled: boolean;
  stockEnabled: boolean;
  ordersEnabled: boolean;
  clientsEnabled: boolean;
  expensesEnabled: boolean;
  reportsEnabled: boolean;
  assistantEnabled: boolean;
  cloudSyncEnabled: boolean;
  paymentsEnabled: boolean;
}

export type RemoteAnnouncementSeverity = 'info' | 'warning' | 'critical';

export interface GlobalRemoteConfig {
  id: 'global';
  welcomeMessage: string;
  announcementActive: boolean;
  announcementTitle: string;
  announcementMessage: string;
  announcementSeverity: RemoteAnnouncementSeverity;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  featureFlags: FeatureFlagsConfig;
  aiGlobalEnabled: boolean;
  aiDailyQuotaHint: number;
  aiNoticeMessage: string;
  minSupportedVersion: string;
  onlineServicesAvailable: boolean;
  configVersion: number;
  updatedByUid: string;
  updatedByEmailMasked: string;
  updatedAt: string;
}

export interface BoutiqueRemoteOverride {
  boutiqueId: string;
  enabled: boolean;
  welcomeMessageOverride?: string;
  announcementActiveOverride?: boolean;
  announcementTitleOverride?: string;
  announcementMessageOverride?: string;
  maintenanceModeOverride?: boolean;
  maintenanceMessageOverride?: string;
  featureFlagsOverride?: Partial<FeatureFlagsConfig>;
  aiEnabledOverride?: boolean;
  notes?: string;
  updatedByUid: string;
  updatedByEmailMasked: string;
  updatedAt: string;
}

export interface EffectiveBoutiqueRemoteConfig {
  welcomeMessage: string;
  announcementActive: boolean;
  announcementTitle: string;
  announcementMessage: string;
  announcementSeverity: RemoteAnnouncementSeverity;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  featureFlags: FeatureFlagsConfig;
  aiGlobalEnabled: boolean;
  aiDailyQuotaHint: number;
  aiNoticeMessage: string;
  minSupportedVersion: string;
  onlineServicesAvailable: boolean;
  configVersion: number;
  hasOverride: boolean;
  updatedAt: string;
}

export type RegisteredDevicePlatform = 'web' | 'pwa' | 'android' | 'ios' | 'desktop';

export interface RegisteredDeviceRecord {
  deviceId: string;
  boutiqueId: string;
  boutiqueName: string;
  ownerUid: string;
  deviceName: string;
  platform: RegisteredDevicePlatform;
  appVersion: string;
  userAgentSummary: string;
  lastSeenAt: string;
  lastSyncedAt?: string;
  syncErrorCount: number;
  lastSyncError?: string;
  revoked: boolean;
  revokedAt?: string;
  revokedReason?: string;
  createdAt: string;
  updatedAt: string;
}

export type RemoteCommandType =
  | 'refresh_config'
  | 'show_announcement'
  | 'set_maintenance'
  | 'toggle_feature'
  | 'revoke_session'
  | 'request_diagnostic'
  | 'request_sync';

export type RemoteCommandStatus =
  | 'en_attente'
  | 'recue'
  | 'executee'
  | 'refusee'
  | 'expiree';

export type RemoteCommandScope = 'all' | 'boutique';

export interface RemoteCommandPayload {
  title?: string;
  message?: string;
  severity?: RemoteAnnouncementSeverity;
  maintenanceMode?: boolean;
  featureKey?: keyof FeatureFlagsConfig;
  featureEnabled?: boolean;
}

export interface RemoteCommandRecord {
  commandId: string;
  type: RemoteCommandType;
  targetScope: RemoteCommandScope;
  targetBoutiqueId?: string;
  targetDeviceId?: string;
  payload: RemoteCommandPayload;
  reason: string;
  status: RemoteCommandStatus;
  createdByUid: string;
  createdByEmailMasked: string;
  createdAt: string;
  expiresAt: string;
  updatedAt: string;
}

export interface RemoteCommandReceipt {
  receiptId: string;
  commandId: string;
  boutiqueId: string;
  deviceId: string;
  ownerUid: string;
  status: Exclude<RemoteCommandStatus, 'en_attente'>;
  resultMessage: string;
  diagnosticSummary?: string;
  executedAt: string;
}

