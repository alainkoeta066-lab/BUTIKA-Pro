import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  Eye,
  FileText,
  History,
  KeyRound,
  Lock,
  MessageSquare,
  Plus,
  RefreshCw,
  Search,
  Send,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Smartphone,
  Store,
  TerminalSquare,
  Trash2,
  X,
} from 'lucide-react';
import { INITIAL_PLANS, formatFCFA } from '../../data/boutikaSeed';
import {
  computeAdminOverviewMetrics,
  filterAdminMerchants,
  filterPlatformPayments,
  summarizePlatformPayments,
  type PaymentProviderFilter,
  type PaymentStatusFilter,
} from '../../utils/adminConsoleMetrics';
import {
  checkPublicPlatformConfigExists,
  fetchAdminBoutiqueDetail,
  fetchPlatformComplianceAudit,
  formatAuthErrorFr,
  markSupportThreadRead,
  sendSupportMessage,
  subscribeBoutiqueSupportMessages,
  type AdminBoutiqueDetail,
} from '../../services/boutikaCloud';
import { auth } from '../../firebase';
import {
  ADMIN_SUPPORT_TEMPLATES,
  evaluateSupportSchedule,
  SUPPORT_HOURS_HINT,
  SUPPORT_MESSAGE_MAX_LENGTH,
  SUPPORT_TOPIC_LABELS,
} from '../../utils/supportSchedule';
import {
  changeAdminMasterPasscode,
  decideAdminAlertServer,
  fetchAdminAlertsServer,
  fetchAdminAuditLogs,
  fetchAdminPlatformEvents,
  fetchAdminSecurityEvents,
  isAdminSessionInvalidCode,
  recordAdminAuditLog,
  saveShopAdminNoteServer,
} from '../../services/adminSecurityApi';
import type { AdminSecurityEvent } from '../../utils/adminSecurityServer';
import {
  analyzeBoutiqueCompliance,
  buildPlatformComplianceSummary,
  type ComplianceSeverity,
  type ComplianceViolation,
} from '../../utils/adminCompliance';
import {
  APP_VERSION,
  type AppReleaseInfo,
  evaluateReleasePublishConfig,
  isUpdateAvailable,
  sanitizeUpdateUrl,
  suggestNextPatchVersion,
} from '../../utils/appVersion';
import { DEFAULT_DAILY_AI_QUOTAS } from '../../utils/aiQuotas';
import {
  MAX_PLATFORM_PLANS,
  formatPlanDurationLabel,
  isBuiltInPlanId,
  isLegacyStandardPlansSnapshot,
  isValidPlanIdSlug,
  isValidPlansList,
  slugifyPlanId,
  upgradeLegacyStandardPlans,
} from '../../utils/publicTariffs';
import {
  AdminAlertRecord,
  AdminAlertStatus,
  AdminAuditLogRecord,
  AdminIamCapabilities,
  AdminMerchantRecord,
  AiPlatformSettings,
  BillingSubscriptionRecord,
  MerchantBillingProfile,
  MerchantTrialRecord,
  MobileMoneyOperatorConfig,
  PaymentRequestRecord,
  PaymentSettingsHistoryEntry,
  PaymentSettingsRecord,
  PlanId,
  PlatformEventRecord,
  PlatformEventSeverity,
  PlatformPaymentRecord,
  SubscriptionPlan,
  SubscriptionStatus,
  SupportMessage,
  SupportMessageTopic,
  SupportThreadSummary,
  UnsupportedQuestionEntry,
} from '../../types/boutika';
import { useDelayedValidation } from '../../hooks/useDelayedValidation';
import { ValidationSpinner } from './ValidationSpinner';
import { BoutikaLogo } from './BoutikaLogo';
import { AdminPaymentSettingsPanel } from './AdminPaymentSettingsPanel';
import {
  AdminPaymentRequestsPanel,
  AdminTrialAndMerchantsPanel,
  type AdminBillingPanelsActions,
} from './AdminBillingPanels';
import {
  AdminDevicesPanel,
  AdminGlobalConfigPanel,
  AdminRemoteCommandsPanel,
  AdminRemoteOverviewStrip,
  type AdminRemoteControlActions,
} from './AdminRemoteControlPanels';
import type { AdminRemoteControlState } from '../../services/remoteControlService';
import { ApkShopsAdminSection } from './ApkShopsAdminSection';
import {
  fetchAdminApkShops,
  type ApkShopAdminView,
} from '../../services/apkRegistryClient';
import { isValidProfilePhotoDataUrl } from '../../utils/profilePhoto';

function getConsoleAvatarInitials(name: string): string {
  const parts = (name || 'B').trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return (parts[0] || 'B').slice(0, 2).toUpperCase();
}

const ConsoleShopAvatar: React.FC<{
  name: string;
  photoDataUrl?: string;
  size?: 'sm' | 'md';
}> = ({ name, photoDataUrl, size = 'sm' }) => {
  const dim = size === 'md' ? 'w-11 h-11 text-xs' : 'w-9 h-9 text-[11px]';
  if (isValidProfilePhotoDataUrl(photoDataUrl)) {
    return (
      <img
        src={photoDataUrl}
        alt={name}
        className={`${dim} rounded-full object-cover border-2 border-[#087E83] shrink-0`}
      />
    );
  }
  return (
    <span
      className={`${dim} rounded-full bg-[#102438] border border-[#2D557E] text-[#7FD4D7] font-display font-bold flex items-center justify-center shrink-0`}
    >
      {getConsoleAvatarInitials(name)}
    </span>
  );
};

interface Props {
  plans: SubscriptionPlan[];
  merchants: AdminMerchantRecord[];
  platformPayments: PlatformPaymentRecord[];
  platformSettings: AiPlatformSettings;
  unsupportedQuestions?: UnsupportedQuestionEntry[];
  cloudUserEmail?: string | null;
  isCloudAdmin?: boolean;
  cloudLoading?: boolean;
  cloudError?: string | null;
  adminSessionToken: string;
  adminSessionExpiresAt: number;
  iamCapabilities?: AdminIamCapabilities;
  onLockAdmin: () => Promise<void>;
  onSessionInvalidated?: (reason?: string) => void;
  onRefreshCloud?: () => void;
  onSaveCloudConfig?: (
    nextPlans?: SubscriptionPlan[],
    nextSettings?: AiPlatformSettings,
  ) => Promise<void>;
  liveAppRelease?: AppReleaseInfo | null;
  onUpdatePlan: (planId: PlanId, patch: Partial<SubscriptionPlan>) => void;
  onReplacePlans?: (nextPlans: SubscriptionPlan[]) => void;
  onUpdatePlatformSettings: (next: AiPlatformSettings) => void;
  onToggleMerchantStatus: (merchantId: string, reason?: string) => Promise<void> | void;
  onApprovePayment?: (tx: PlatformPaymentRecord) => Promise<void>;
  onRejectPayment?: (tx: PlatformPaymentRecord) => Promise<void>;
  paymentSettings?: PaymentSettingsRecord | null;
  paymentSettingsHistory?: PaymentSettingsHistoryEntry[];
  paymentSettingsError?: string | null;
  onSavePaymentSettings?: (draft: {
    orangeMoney: MobileMoneyOperatorConfig;
    moovMoney: MobileMoneyOperatorConfig;
    instructions: string;
    paymentSystemEnabled: boolean;
  }) => Promise<void>;
  onBackToPublic: () => void;
  adminUid?: string | null;
  supportThreads?: SupportThreadSummary[];
  billingMerchants?: MerchantBillingProfile[];
  billingTrials?: MerchantTrialRecord[];
  billingPaymentRequests?: PaymentRequestRecord[];
  billingSubscriptions?: BillingSubscriptionRecord[];
  billingLoading?: boolean;
  billingError?: string | null;
  serverNowMs?: number;
  billingActions?: AdminBillingPanelsActions;
  remoteControlState?: AdminRemoteControlState;
  remoteControlActions?: AdminRemoteControlActions;
}

type AdminTab =
  | 'overview'
  | 'merchants'
  | 'apk_shops'
  | 'messages'
  | 'events'
  | 'compliance'
  | 'payments'
  | 'plans'
  | 'remote_config'
  | 'devices'
  | 'commands'
  | 'settings';
type DetailTab = 'sales' | 'movements' | 'products' | 'finance' | 'notes_audit' | 'messages';

const NAV_TABS: {
  id: AdminTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'overview', label: 'Vue d’ensemble', icon: BarChart3 },
  { id: 'merchants', label: 'Boutiques', icon: Store },
  { id: 'apk_shops', label: 'Boutiques APK', icon: Smartphone },
  { id: 'remote_config', label: 'Config globale', icon: Sliders },
  { id: 'devices', label: 'Appareils', icon: Smartphone },
  { id: 'commands', label: 'Commandes', icon: TerminalSquare },
  { id: 'messages', label: 'Messages', icon: MessageSquare },
  { id: 'events', label: 'Activité & Audit', icon: History },
  { id: 'compliance', label: 'Alertes & Règles', icon: ShieldAlert },
  { id: 'payments', label: 'Paiements', icon: CreditCard },
  { id: 'plans', label: 'Tarifs', icon: CheckCircle2 },
  { id: 'settings', label: 'Sécurité & IAM', icon: Settings },
];

const ALERT_STATUS_OPTIONS: { value: AdminAlertStatus; label: string; color: string; bg: string }[] = [
  { value: 'nouvelle', label: 'Nouvelle', color: '#FAD4D4', bg: '#4A1818' },
  { value: 'en_examen', label: 'En examen', color: '#F3C87D', bg: '#452809' },
  { value: 'resolue', label: 'Résolue', color: '#72D6A3', bg: '#134E32' },
  { value: 'classee', label: 'Classée', color: '#C6DAEE', bg: '#17324D' },
];

export const AdminConsoleView: React.FC<Props> = ({
  plans,
  merchants,
  platformPayments,
  platformSettings,
  unsupportedQuestions = [],
  cloudUserEmail = null,
  isCloudAdmin = false,
  cloudLoading = false,
  cloudError = null,
  adminSessionToken,
  adminSessionExpiresAt,
  iamCapabilities,
  onLockAdmin,
  onSessionInvalidated,
  onRefreshCloud,
  onSaveCloudConfig,
  liveAppRelease = null,
  onUpdatePlan,
  onReplacePlans,
  onUpdatePlatformSettings,
  onToggleMerchantStatus,
  onApprovePayment,
  onRejectPayment,
  paymentSettings = null,
  paymentSettingsHistory = [],
  paymentSettingsError = null,
  onSavePaymentSettings,
  onBackToPublic,
  adminUid = null,
  supportThreads = [],
  billingMerchants = [],
  billingTrials = [],
  billingPaymentRequests = [],
  billingSubscriptions = [],
  billingLoading = false,
  billingError = null,
  serverNowMs,
  billingActions,
  remoteControlState,
  remoteControlActions,
}) => {
  const [tab, setTab] = useState<AdminTab>('overview');
  const [apkPendingCount, setApkPendingCount] = useState(0);
  const [apkShopsOverview, setApkShopsOverview] = useState<ApkShopAdminView[]>([]);
  const [apkRefreshNonce, setApkRefreshNonce] = useState(0);
  const [remotePreselectedBoutiqueId, setRemotePreselectedBoutiqueId] = useState<string | null>(null);

  useEffect(() => {
    if (!adminSessionToken) {
      setApkShopsOverview([]);
      return;
    }
    let cancelled = false;
    const loadApkOverview = async () => {
      try {
        const res = await fetchAdminApkShops(adminSessionToken);
        if (cancelled || !res.ok) return;
        setApkShopsOverview(res.shops);
        setApkPendingCount(res.stats.pendingPaymentsCount + res.stats.pending);
      } catch {
        // Silencieux : l'onglet « Boutiques APK » remontera l'erreur détaillée si nécessaire.
      }
    };
    void loadApkOverview();
    return () => {
      cancelled = true;
    };
  }, [adminSessionToken, tab, apkRefreshNonce]);

  const apkPhotoByBoutiqueId = useMemo(() => {
    const map: Record<string, string> = {};
    for (const shop of apkShopsOverview) {
      if (isValidProfilePhotoDataUrl(shop.ownerPhotoDataUrl)) {
        map[shop.boutiqueId] = shop.ownerPhotoDataUrl;
      }
    }
    return map;
  }, [apkShopsOverview]);

  const apkShopsOnly = useMemo(() => {
    const knownIds = new Set(merchants.map((m) => m.boutiqueId));
    return apkShopsOverview.filter((s) => !knownIds.has(s.boutiqueId));
  }, [apkShopsOverview, merchants]);
  const [settingsForm, setSettingsForm] = useState<AiPlatformSettings>(platformSettings);
  const [formDirty, setFormDirty] = useState(false);
  const [plansDraft, setPlansDraft] = useState<SubscriptionPlan[]>(plans);
  const [plansDirty, setPlansDirty] = useState(false);
  const [publicConfigExists, setPublicConfigExists] = useState<boolean | null>(null);
  const [plansSavedNotice, setPlansSavedNotice] = useState<string | null>(null);
  const [plansSaveError, setPlansSaveError] = useState<string | null>(null);
  const [newFeatureByPlan, setNewFeatureByPlan] = useState<Record<string, string>>({});
  const [showAddPlanForm, setShowAddPlanForm] = useState(false);
  const [addPlanError, setAddPlanError] = useState<string | null>(null);
  const [newPlanIdTouched, setNewPlanIdTouched] = useState(false);
  const [newPlanDraft, setNewPlanDraft] = useState({
    name: '',
    id: '',
    tagline: '',
    priceFCFA: 5000,
    durationDays: 30,
    maxBoutiques: 1,
    maxProducts: 500,
    aiDailyQuota: 20,
    aiMonthlyQuota: 300,
    maxDailySales: 0,
    aiTier: 'Standard',
    dashboardAccess: true,
    highlighted: false,
    initialFeature: '',
  });
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [publishError, setPublishError] = useState<string | null>(null);
  const [copiedQuestions, setCopiedQuestions] = useState(false);
  const [copiedCompliance, setCopiedCompliance] = useState(false);
  const [paymentActionError, setPaymentActionError] = useState<string | null>(null);
  const [paymentActionNotice, setPaymentActionNotice] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  // Recherche & filtres boutiques
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | SubscriptionStatus>('ALL');
  const [planFilter, setPlanFilter] = useState<string>('ALL');

  // Recherche, filtres & confirmation paiements
  const [paymentSearchTerm, setPaymentSearchTerm] = useState('');
  const [paymentStatusFilter, setPaymentStatusFilter] = useState<PaymentStatusFilter>('ALL');
  const [paymentProviderFilter, setPaymentProviderFilter] = useState<PaymentProviderFilter>('ALL');
  const [paymentConfirmTarget, setPaymentConfirmTarget] = useState<{
    tx: PlatformPaymentRecord;
    decision: 'approve' | 'reject';
  } | null>(null);

  // Confirmation explicite avant sauvegarde tarifs ou paramètres plateforme
  const [configConfirmKind, setConfigConfirmKind] = useState<'plans' | 'settings' | null>(null);

  // Inspection approfondie & Audit global
  const [detailsByBoutiqueId, setDetailsByBoutiqueId] = useState<
    Record<string, AdminBoutiqueDetail>
  >({});
  const [inspectedBoutiqueId, setInspectedBoutiqueId] = useState<string | null>(null);
  const [detailLoadingId, setDetailLoadingId] = useState<string | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<DetailTab>('sales');
  const [auditRunning, setAuditRunning] = useState(false);
  const [lastAuditAt, setLastAuditAt] = useState<string | null>(null);
  const [severityFilter, setSeverityFilter] = useState<'ALL' | ComplianceSeverity>('ALL');

  // Modale confirmation suspension / réactivation avec motif obligatoire
  const [statusConfirmTarget, setStatusConfirmTarget] = useState<AdminMerchantRecord | null>(null);
  const [statusReasonInput, setStatusReasonInput] = useState('');
  const [statusReasonError, setStatusReasonError] = useState<string | null>(null);

  // Notes internes par boutique
  const [shopNotesByBoutiqueId, setShopNotesByBoutiqueId] = useState<Record<string, string>>({});
  const [shopNoteSaving, setShopNoteSaving] = useState(false);
  const [shopNoteNotice, setShopNoteNotice] = useState<string | null>(null);
  const [shopNoteError, setShopNoteError] = useState<string | null>(null);

  // Événements plateforme persistants & journal d'audit Admin
  const [platformEvents, setPlatformEvents] = useState<PlatformEventRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AdminAuditLogRecord[]>([]);
  const [eventsLoading, setEventsLoading] = useState(false);
  const [eventBoutiqueFilter, setEventBoutiqueFilter] = useState('ALL');
  const [eventSeverityFilter, setEventSeverityFilter] = useState<'ALL' | PlatformEventSeverity>(
    'ALL',
  );
  const [eventTypeFilter, setEventTypeFilter] = useState('ALL');

  // Workflow alertes persistantes
  const [alertRecordsById, setAlertRecordsById] = useState<Record<string, AdminAlertRecord>>({});
  const [alertDraftStatusById, setAlertDraftStatusById] = useState<
    Record<string, AdminAlertStatus>
  >({});
  const [alertDraftNoteById, setAlertDraftNoteById] = useState<Record<string, string>>({});
  const [alertSavingId, setAlertSavingId] = useState<string | null>(null);
  const [alertFeedback, setAlertFeedback] = useState<string | null>(null);
  const [alertError, setAlertError] = useState<string | null>(null);
  const [apiLoadError, setApiLoadError] = useState<string | null>(null);
  const [auditError, setAuditError] = useState<string | null>(null);

  // Sécurité & Journal Admin serveur
  const [securityEvents, setSecurityEvents] = useState<AdminSecurityEvent[]>([]);
  const [passcodeSource, setPasscodeSource] = useState<'env' | 'local-vault'>('local-vault');
  const [currentPasscodeInput, setCurrentPasscodeInput] = useState('');
  const [newPasscodeInput, setNewPasscodeInput] = useState('');
  const [passcodeNotice, setPasscodeNotice] = useState<string | null>(null);
  const [passcodeError, setPasscodeError] = useState<string | null>(null);
  const [remainingSeconds, setRemainingSeconds] = useState<number>(() =>
    Math.max(0, Math.floor((adminSessionExpiresAt - Date.now()) / 1000)),
  );

  // Messagerie privée Admin ↔ Boutiques
  const [messageSearchTerm, setMessageSearchTerm] = useState('');
  const [inspectedMessages, setInspectedMessages] = useState<SupportMessage[]>([]);
  const [inspectedMessagesLoading, setInspectedMessagesLoading] = useState(false);
  const [adminMsgTopic, setAdminMsgTopic] = useState<SupportMessageTopic>('general');
  const [adminMsgBody, setAdminMsgBody] = useState('');
  const [adminMsgSending, setAdminMsgSending] = useState(false);
  const [adminMsgError, setAdminMsgError] = useState<string | null>(null);
  const [adminMsgSuccess, setAdminMsgSuccess] = useState<string | null>(null);

  const openedLoggedTokenRef = useRef<string | null>(null);

  const { isPending, isPendingKey, runWithMinDelay } = useDelayedValidation();
  const publishingConfig = isPendingKey('publish-config');

  useEffect(() => {
    const updateTick = () => {
      const secs = Math.max(0, Math.floor((adminSessionExpiresAt - Date.now()) / 1000));
      setRemainingSeconds(secs);
    };
    updateTick();
    const timer = window.setInterval(updateTick, 1000);
    return () => window.clearInterval(timer);
  }, [adminSessionExpiresAt]);

  useEffect(() => {
    if (!formDirty) {
      setSettingsForm(platformSettings);
    }
  }, [platformSettings, formDirty]);

  useEffect(() => {
    if (!plansDirty) {
      setPlansDraft(plans);
    }
  }, [plans, plansDirty]);

  useEffect(() => {
    if (!isCloudAdmin) {
      setPublicConfigExists(null);
      return;
    }
    let cancelled = false;
    void checkPublicPlatformConfigExists().then((exists) => {
      if (!cancelled) {
        setPublicConfigExists(exists);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isCloudAdmin, apkRefreshNonce]);

  const autoHealedPublicRef = useRef(false);
  const autoSavePlansTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!isCloudAdmin || !adminSessionToken || !onSaveCloudConfig) return;
    if (autoHealedPublicRef.current) return;
    const needsCreate = publicConfigExists === false;
    const needsUpgrade = isLegacyStandardPlansSnapshot(plans);
    if (!needsCreate && !needsUpgrade) return;

    autoHealedPublicRef.current = true;
    const normalizedPlans = upgradeLegacyStandardPlans(plans, INITIAL_PLANS).plans;
    void (async () => {
      try {
        onReplacePlans?.(normalizedPlans);
        await onSaveCloudConfig(normalizedPlans, settingsForm);
        setPublicConfigExists(true);
        setPlansDraft(normalizedPlans);
        setPlansDirty(false);
        setPlansSavedNotice(
          'Tarifs officiels synchronisés et diffusés automatiquement sur le site public, toutes les boutiques et les APK.',
        );
      } catch (err) {
        autoHealedPublicRef.current = false;
        setPlansSaveError(formatAuthErrorFr(err));
      }
    })();
  }, [
    isCloudAdmin,
    adminSessionToken,
    onSaveCloudConfig,
    onReplacePlans,
    publicConfigExists,
    plans,
    settingsForm,
  ]);

  const loadSecurityLog = useCallback(async () => {
    if (!adminSessionToken) return;
    try {
      const res = await fetchAdminSecurityEvents(adminSessionToken);
      if (!res.ok && isAdminSessionInvalidCode(res.code)) {
        onSessionInvalidated?.(res.error);
        return;
      }
      if (!res.ok) {
        setApiLoadError(res.error || 'Impossible de charger le journal de sécurité serveur.');
        return;
      }
      if (res.events) {
        setSecurityEvents(res.events);
        if (res.passcodeSource) setPasscodeSource(res.passcodeSource);
      }
    } catch (err) {
      setApiLoadError(formatAuthErrorFr(err));
    }
  }, [adminSessionToken, onSessionInvalidated]);

  const loadPlatformActivityAndAudit = useCallback(async () => {
    if (!adminSessionToken) return;
    setEventsLoading(true);
    try {
      const [evtRes, auditRes, alertRes] = await Promise.all([
        fetchAdminPlatformEvents(adminSessionToken),
        fetchAdminAuditLogs(adminSessionToken),
        fetchAdminAlertsServer(adminSessionToken),
      ]);
      const expiredRes = [evtRes, auditRes, alertRes].find(
        (r) => !r.ok && isAdminSessionInvalidCode(r.code),
      );
      if (expiredRes) {
        onSessionInvalidated?.(expiredRes.error);
        return;
      }
      const errors: string[] = [];
      if (evtRes.ok && evtRes.events) {
        setPlatformEvents(evtRes.events);
      } else if (!evtRes.ok) {
        errors.push(`Événements : ${evtRes.error || 'erreur serveur'}`);
      }
      if (auditRes.ok && auditRes.logs) {
        setAuditLogs(auditRes.logs);
      } else if (!auditRes.ok) {
        errors.push(`Journal d’audit : ${auditRes.error || 'erreur serveur'}`);
      }
      if (alertRes.ok && alertRes.alerts) {
        const nextMap: Record<string, AdminAlertRecord> = {};
        for (const al of alertRes.alerts) {
          nextMap[al.id] = al;
        }
        setAlertRecordsById(nextMap);
      } else if (!alertRes.ok) {
        errors.push(`Alertes : ${alertRes.error || 'erreur serveur'}`);
      }
      setApiLoadError(errors.length > 0 ? errors.join(' · ') : null);
    } catch (err) {
      setApiLoadError(formatAuthErrorFr(err));
    } finally {
      setEventsLoading(false);
    }
  }, [adminSessionToken, onSessionInvalidated]);

  useEffect(() => {
    if (!adminSessionToken) return;
    if (openedLoggedTokenRef.current !== adminSessionToken) {
      openedLoggedTokenRef.current = adminSessionToken;
      void recordAdminAuditLog({
        adminSessionToken,
        action: 'admin_console_opened',
        detail: 'Ouverture de la Console Propriétaire BOUTIKA-GESTION.',
      }).then(() => loadPlatformActivityAndAudit());
    }
  }, [adminSessionToken, loadPlatformActivityAndAudit]);

  useEffect(() => {
    void loadSecurityLog();
    if (tab === 'events' || tab === 'compliance' || tab === 'overview') {
      void loadPlatformActivityAndAudit();
    }
  }, [loadSecurityLog, loadPlatformActivityAndAudit, tab]);

  const supportThreadsByBoutiqueId = useMemo(() => {
    const map = new Map<string, SupportThreadSummary>();
    for (const thread of supportThreads) {
      map.set(thread.boutiqueId, thread);
    }
    return map;
  }, [supportThreads]);

  const totalUnreadSupportMessages = useMemo(
    () => supportThreads.reduce((sum, t) => sum + (t.unreadByAdmin || 0), 0),
    [supportThreads],
  );

  useEffect(() => {
    if (!inspectedBoutiqueId) {
      setInspectedMessages([]);
      setInspectedMessagesLoading(false);
      return;
    }
    setInspectedMessagesLoading(true);
    const unsub = subscribeBoutiqueSupportMessages({
      boutiqueId: inspectedBoutiqueId,
      isAdminMode: true,
      onUpdate: (msgs) => {
        setInspectedMessages(msgs);
        setInspectedMessagesLoading(false);
      },
      onError: () => {
        setInspectedMessagesLoading(false);
      },
    });
    return () => unsub();
  }, [inspectedBoutiqueId]);

  useEffect(() => {
    if (!inspectedBoutiqueId || detailTab !== 'messages') return;
    const thread = supportThreadsByBoutiqueId.get(inspectedBoutiqueId);
    if (thread && thread.unreadByAdmin > 0) {
      void markSupportThreadRead({ boutiqueId: inspectedBoutiqueId, readerRole: 'admin' });
    }
  }, [inspectedBoutiqueId, detailTab, supportThreadsByBoutiqueId]);

  const openInspectDrawer = async (
    boutiqueId: string,
    forceReload = false,
    initialTab: DetailTab = 'sales',
  ) => {
    setInspectedBoutiqueId(boutiqueId);
    setDetailTab(initialTab);
    setDetailError(null);
    setShopNoteNotice(null);
    setShopNoteError(null);
    setAdminMsgError(null);
    setAdminMsgSuccess(null);

    if (adminSessionToken) {
      const targetShop = merchants.find((m) => m.boutiqueId === boutiqueId);
      void recordAdminAuditLog({
        adminSessionToken,
        action: 'admin_shop_inspected',
        targetBoutiqueId: boutiqueId,
        detail: `Inspection opérationnelle de la boutique ${targetShop?.boutiqueName || boutiqueId}.`,
      });
      void loadPlatformActivityAndAudit();
    }

    if (!forceReload && detailsByBoutiqueId[boutiqueId]) return;
    setDetailLoadingId(boutiqueId);
    try {
      const detail = await fetchAdminBoutiqueDetail(boutiqueId);
      setDetailsByBoutiqueId((prev) => ({ ...prev, [boutiqueId]: detail }));
    } catch (err) {
      setDetailError(formatAuthErrorFr(err));
    } finally {
      setDetailLoadingId(null);
    }
  };

  const openStatusConfirmationModal = (merchant: AdminMerchantRecord) => {
    setStatusConfirmTarget(merchant);
    setStatusReasonInput('');
    setStatusReasonError(null);
  };

  const handleConfirmStatusChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!statusConfirmTarget || isPending) return;
    const cleanReason = statusReasonInput.trim();
    if (cleanReason.length < 5) {
      setStatusReasonError(
        'Veuillez saisir un motif administratif explicite (minimum 5 caractères).',
      );
      return;
    }
    setStatusReasonError(null);

    await runWithMinDelay(`merchant-status-${statusConfirmTarget.id}`, async () => {
      try {
        await onToggleMerchantStatus(statusConfirmTarget.id, cleanReason);
        const nextLabel = statusConfirmTarget.status === 'Suspendu' ? 'réactivée' : 'suspendue';
        setStatusNotice(
          `Boutique « ${statusConfirmTarget.boutiqueName} » ${nextLabel}. Toutes ses données marchandes sont conservées.`,
        );
        setStatusConfirmTarget(null);
        setStatusReasonInput('');
        await loadPlatformActivityAndAudit();
        window.setTimeout(() => setStatusNotice(null), 6000);
      } catch (err) {
        setStatusReasonError(formatAuthErrorFr(err));
      }
    });
  };

  const handleSaveShopInternalNote = async (boutiqueId: string) => {
    if (!adminSessionToken || shopNoteSaving) return;
    setShopNoteSaving(true);
    setShopNoteNotice(null);
    setShopNoteError(null);
    try {
      const noteText = shopNotesByBoutiqueId[boutiqueId] ?? '';
      const res = await saveShopAdminNoteServer({
        adminSessionToken,
        boutiqueId,
        internalNote: noteText,
      });
      if (!res.ok) {
        if (isAdminSessionInvalidCode(res.code)) {
          onSessionInvalidated?.(res.error);
          return;
        }
        setShopNoteError(res.error || 'Impossible d’enregistrer la note.');
        return;
      }
      setShopNoteNotice('Note interne enregistrée et journalisée.');
      await loadPlatformActivityAndAudit();
      window.setTimeout(() => setShopNoteNotice(null), 4000);
    } catch (err) {
      setShopNoteError(formatAuthErrorFr(err));
    } finally {
      setShopNoteSaving(false);
    }
  };

  const handleSaveAlertDecision = async (v: ComplianceViolation) => {
    if (!adminSessionToken || alertSavingId) return;
    setAlertSavingId(v.id);
    setAlertFeedback(null);
    setAlertError(null);
    const saved = alertRecordsById[v.id];
    const nextStatus = alertDraftStatusById[v.id] ?? saved?.status ?? 'nouvelle';
    const nextNote = alertDraftNoteById[v.id] ?? saved?.internalNote ?? '';
    try {
      const res = await decideAdminAlertServer({
        adminSessionToken,
        alertId: v.id,
        boutiqueId: v.boutiqueId,
        boutiqueName: v.boutiqueName,
        code: v.code,
        category: v.category,
        severity: v.severity,
        title: v.title,
        detail: v.detail,
        recommendedAction: v.recommendedAction,
        status: nextStatus,
        internalNote: nextNote,
      });
      if (!res.ok) {
        if (isAdminSessionInvalidCode(res.code)) {
          onSessionInvalidated?.(res.error);
          return;
        }
        setAlertError(res.error || 'Impossible d’enregistrer la décision sur cette alerte.');
        return;
      }
      if (res.alert) {
        const updatedAlert = res.alert;
        setAlertRecordsById((prev) => ({ ...prev, [v.id]: updatedAlert }));
      }
      setAlertFeedback(`Alerte ${v.code} (${v.boutiqueName}) mise à jour.`);
      await loadPlatformActivityAndAudit();
      window.setTimeout(() => setAlertFeedback(null), 4000);
    } catch (err) {
      setAlertError(formatAuthErrorFr(err));
    } finally {
      setAlertSavingId(null);
    }
  };

  const handleSendAdminSupportMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inspectedMerchant || adminMsgSending) return;
    const cleanBody = adminMsgBody.trim();
    if (!cleanBody) {
      setAdminMsgError('Veuillez saisir un message avant l’envoi.');
      return;
    }
    const resolvedOwnerUid = (inspectedMerchant.ownerUid || '').trim();
    const resolvedSenderUid = (adminUid || auth?.currentUser?.uid || '').trim();
    if (!resolvedOwnerUid || !resolvedSenderUid) {
      setAdminMsgError(
        'Identifiant UID du propriétaire ou de l’administrateur manquant pour cette boutique.',
      );
      return;
    }
    setAdminMsgSending(true);
    setAdminMsgError(null);
    setAdminMsgSuccess(null);
    try {
      await sendSupportMessage({
        boutiqueId: inspectedMerchant.boutiqueId,
        boutiqueName: inspectedMerchant.boutiqueName,
        ownerUid: resolvedOwnerUid,
        ownerName: inspectedMerchant.ownerName,
        senderUid: resolvedSenderUid,
        senderRole: 'admin',
        senderLabel: 'Administration BOUTIKA-GESTION',
        body: cleanBody,
        topic: adminMsgTopic,
        existingThread: supportThreadsByBoutiqueId.get(inspectedMerchant.boutiqueId) ?? null,
      });
      setAdminMsgBody('');
      setAdminMsgSuccess(
        `Message privé transmis à ${inspectedMerchant.boutiqueName}. Visible dès connexion du commerçant.`,
      );
      window.setTimeout(() => setAdminMsgSuccess(null), 5000);
    } catch (err) {
      setAdminMsgError(formatAuthErrorFr(err));
    } finally {
      setAdminMsgSending(false);
    }
  };

  const handleRunFullComplianceAudit = async () => {
    if (auditRunning || merchants.length === 0) return;
    setAuditRunning(true);
    setAuditError(null);
    try {
      const scanned = await fetchPlatformComplianceAudit(merchants);
      setDetailsByBoutiqueId((prev) => ({ ...prev, ...scanned }));
      setLastAuditAt(
        new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }),
      );
    } catch (err) {
      setAuditError(formatAuthErrorFr(err));
    } finally {
      setAuditRunning(false);
    }
  };

  const complianceSummary = useMemo(
    () =>
      buildPlatformComplianceSummary({
        merchants,
        detailsByBoutiqueId,
        payments: platformPayments,
        unsupportedQuestions,
      }),
    [merchants, detailsByBoutiqueId, platformPayments, unsupportedQuestions],
  );

  const filteredMerchants = useMemo(
    () =>
      filterAdminMerchants({
        merchants,
        searchTerm,
        statusFilter,
        planFilter,
      }),
    [merchants, searchTerm, statusFilter, planFilter],
  );

  const filteredPayments = useMemo(
    () =>
      filterPlatformPayments({
        payments: platformPayments,
        searchTerm: paymentSearchTerm,
        statusFilter: paymentStatusFilter,
        providerFilter: paymentProviderFilter,
      }),
    [platformPayments, paymentSearchTerm, paymentStatusFilter, paymentProviderFilter],
  );

  const paymentTotals = useMemo(
    () => summarizePlatformPayments(platformPayments),
    [platformPayments],
  );

  const filteredPaymentTotals = useMemo(
    () => summarizePlatformPayments(filteredPayments),
    [filteredPayments],
  );

  const filteredViolations = useMemo(() => {
    if (severityFilter === 'ALL') return complianceSummary.violations;
    return complianceSummary.violations.filter((v) => v.severity === severityFilter);
  }, [complianceSummary.violations, severityFilter]);

  const filteredPlatformEvents = useMemo(() => {
    return platformEvents.filter((ev) => {
      if (eventBoutiqueFilter !== 'ALL' && ev.boutiqueId !== eventBoutiqueFilter) return false;
      if (eventSeverityFilter !== 'ALL' && ev.severity !== eventSeverityFilter) return false;
      if (eventTypeFilter !== 'ALL' && ev.type !== eventTypeFilter) return false;
      return true;
    });
  }, [platformEvents, eventBoutiqueFilter, eventSeverityFilter, eventTypeFilter]);

  const duplicateReferences = useMemo(() => {
    const counts = new Map<string, number>();
    for (const tx of platformPayments) {
      const key = tx.reference.trim().toUpperCase();
      if (key.length >= 4) counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return new Set([...counts.entries()].filter(([, c]) => c > 1).map(([k]) => k));
  }, [platformPayments]);

  const inspectedMerchant = useMemo(
    () => merchants.find((m) => m.boutiqueId === inspectedBoutiqueId) || null,
    [merchants, inspectedBoutiqueId],
  );
  const inspectedDetail = inspectedBoutiqueId ? detailsByBoutiqueId[inspectedBoutiqueId] : undefined;
  const inspectedViolations = useMemo(() => {
    if (!inspectedMerchant) return [];
    const prefix = `[${inspectedMerchant.boutiqueName}]`;
    const unsupCount = unsupportedQuestions.filter((q) => q.text.startsWith(prefix)).length;
    return analyzeBoutiqueCompliance({
      merchant: inspectedMerchant,
      detail: inspectedDetail,
      allPayments: platformPayments,
      unsupportedQuestionsCount: unsupCount,
    });
  }, [inspectedMerchant, inspectedDetail, platformPayments, unsupportedQuestions]);

  const inspectedEvents = useMemo(
    () =>
      inspectedBoutiqueId
        ? platformEvents.filter((ev) => ev.boutiqueId === inspectedBoutiqueId)
        : [],
    [platformEvents, inspectedBoutiqueId],
  );

  const inspectedAuditLogs = useMemo(
    () =>
      inspectedBoutiqueId
        ? auditLogs.filter((lg) => lg.targetBoutiqueId === inspectedBoutiqueId)
        : [],
    [auditLogs, inspectedBoutiqueId],
  );

  const updateSettingsField = (patch: Partial<AiPlatformSettings>) => {
    setFormDirty(true);
    setPublishError(null);
    setSettingsForm((prev) => ({ ...prev, ...patch }));
  };

  const handleResetSettingsDraft = () => {
    setSettingsForm(platformSettings);
    setFormDirty(false);
    setPublishError(null);
  };

  const updatePlanDraftField = (planId: PlanId, patch: Partial<SubscriptionPlan>) => {
    setPlansDirty(true);
    setPlansSaveError(null);
    setPlansSavedNotice(null);
    setPlansDraft((prev) => prev.map((p) => (p.id === planId ? { ...p, ...patch } : p)));
  };

  const updatePlanFeatureAt = (planId: PlanId, index: number, value: string) => {
    setPlansDirty(true);
    setPlansSaveError(null);
    setPlansDraft((prev) =>
      prev.map((p) => {
        if (p.id !== planId) return p;
        const nextFeatures = [...p.features];
        nextFeatures[index] = value;
        return { ...p, features: nextFeatures };
      }),
    );
  };

  const addPlanFeature = (planId: PlanId) => {
    const text = (newFeatureByPlan[planId] ?? '').trim();
    if (!text) return;
    setPlansDirty(true);
    setPlansSaveError(null);
    setPlansDraft((prev) =>
      prev.map((p) => (p.id === planId ? { ...p, features: [...p.features, text] } : p)),
    );
    setNewFeatureByPlan((prev) => ({ ...prev, [planId]: '' }));
  };

  const removePlanFeature = (planId: PlanId, index: number) => {
    setPlansDirty(true);
    setPlansSaveError(null);
    setPlansDraft((prev) =>
      prev.map((p) => {
        if (p.id !== planId) return p;
        const nextFeatures = p.features.filter((_, i) => i !== index);
        return { ...p, features: nextFeatures };
      }),
    );
  };

  const handleResetPlansDraft = () => {
    setPlansDraft(plans);
    setPlansDirty(false);
    setPlansSaveError(null);
    setPlansSavedNotice(null);
    setAddPlanError(null);
    setShowAddPlanForm(false);
  };

  const handleRestoreOfficialPlans = () => {
    setPlansSaveError(null);
    setAddPlanError(null);
    setShowAddPlanForm(false);
    setPlansDraft((prev) => {
      const customPlans = prev.filter((p) => !isBuiltInPlanId(p.id));
      return [...INITIAL_PLANS, ...customPlans].slice(0, MAX_PLATFORM_PLANS);
    });
    setPlansDirty(true);
    setPlansSavedNotice(
      'Tarifs officiels rétablis dans le brouillon (2j gratuit, 2 500/1 mois, 5 000/2 mois, 10 000/5 mois). Cliquez sur « Enregistrer les formules » pour publier.',
    );
  };

  const resetNewPlanForm = () => {
    setNewPlanDraft({
      name: '',
      id: '',
      tagline: '',
      priceFCFA: 5000,
      durationDays: 30,
      maxBoutiques: 1,
      maxProducts: 500,
      aiDailyQuota: 20,
      aiMonthlyQuota: 300,
      maxDailySales: 0,
      aiTier: 'Standard',
      dashboardAccess: true,
      highlighted: false,
      initialFeature: '',
    });
    setNewPlanIdTouched(false);
    setAddPlanError(null);
  };

  const handleAddCustomPlan = () => {
    setAddPlanError(null);
    setPlansSaveError(null);
    setPlansSavedNotice(null);

    if (plansDraft.length >= MAX_PLATFORM_PLANS) {
      setAddPlanError(`Nombre maximal de formules atteint (${MAX_PLATFORM_PLANS}).`);
      return;
    }

    const trimmedName = newPlanDraft.name.trim();
    if (!trimmedName) {
      setAddPlanError('Veuillez saisir un nom pour la nouvelle formule.');
      return;
    }

    const normalizedId = (newPlanDraft.id.trim() || slugifyPlanId(trimmedName)).toLowerCase();
    if (!isValidPlanIdSlug(normalizedId)) {
      setAddPlanError(
        'Identifiant invalide : utilisez 2 à 40 caractères (lettres minuscules, chiffres, tirets ou _).',
      );
      return;
    }

    if (plansDraft.some((p) => p.id === normalizedId)) {
      setAddPlanError(`L’identifiant « ${normalizedId} » existe déjà. Choisissez-en un autre.`);
      return;
    }

    const maxDaily = Math.max(0, Math.round(Number(newPlanDraft.maxDailySales) || 0));
    const initialFeat = newPlanDraft.initialFeature.trim();
    const createdPlan: SubscriptionPlan = {
      id: normalizedId,
      name: trimmedName,
      tagline: newPlanDraft.tagline.trim(),
      priceFCFA: Math.max(0, Math.round(Number(newPlanDraft.priceFCFA) || 0)),
      durationDays: Math.max(1, Math.round(Number(newPlanDraft.durationDays) || 1)),
      maxBoutiques: Math.max(1, Math.round(Number(newPlanDraft.maxBoutiques) || 1)),
      maxProducts: Math.max(1, Math.round(Number(newPlanDraft.maxProducts) || 1)),
      aiDailyQuota: Math.max(1, Math.round(Number(newPlanDraft.aiDailyQuota) || 1)),
      aiMonthlyQuota: Math.max(0, Math.round(Number(newPlanDraft.aiMonthlyQuota) || 0)),
      ...(maxDaily > 0 ? { maxDailySales: maxDaily } : {}),
      aiTier: newPlanDraft.aiTier.trim() || 'Standard',
      dashboardAccess: newPlanDraft.dashboardAccess,
      highlighted: newPlanDraft.highlighted,
      features: initialFeat ? [initialFeat] : [],
    };

    setPlansDraft((prev) => [...prev, createdPlan]);
    setPlansDirty(true);
    setShowAddPlanForm(false);
    resetNewPlanForm();
    setPlansSavedNotice(
      `Formule « ${createdPlan.name} » ajoutée au brouillon. Cliquez sur « Enregistrer les formules » pour synchroniser.`,
    );
  };

  const handleDeleteCustomPlan = (planId: PlanId) => {
    setPlansSaveError(null);
    setPlansSavedNotice(null);

    if (isBuiltInPlanId(planId)) {
      setPlansSaveError('Les formules de base ne peuvent pas être supprimées.');
      return;
    }
    if (plansDraft.length <= 1) {
      setPlansSaveError('Au moins une formule doit rester disponible.');
      return;
    }
    const usedByMerchant = merchants.some((m) => m.planId === planId);
    if (usedByMerchant) {
      setPlansSaveError(
        `Impossible de supprimer « ${planId} » : au moins une boutique utilise actuellement cette formule.`,
      );
      return;
    }

    setPlansDraft((prev) => prev.filter((p) => p.id !== planId));
    setPlansDirty(true);
  };

  const sanitizedPlansDraft = useMemo(
    () =>
      plansDraft.map((p) => {
        const { maxDailySales, ...rest } = p;
        const normalizedMaxDaily = Math.max(0, Math.round(Number(maxDailySales) || 0));
        return {
          ...rest,
          name: p.name.trim() || `Formule ${p.id}`,
          tagline: p.tagline.trim(),
          aiTier: p.aiTier.trim(),
          priceFCFA: Math.max(0, Math.round(Number(p.priceFCFA) || 0)),
          durationDays: Math.max(1, Math.round(Number(p.durationDays) || 1)),
          maxBoutiques: Math.max(1, Math.round(Number(p.maxBoutiques) || 1)),
          maxProducts: Math.max(1, Math.round(Number(p.maxProducts) || 1)),
          aiDailyQuota: Math.max(
            1,
            Math.round(Number(p.aiDailyQuota ?? DEFAULT_DAILY_AI_QUOTAS[p.id] ?? 15) || 1),
          ),
          aiMonthlyQuota: Math.max(0, Math.round(Number(p.aiMonthlyQuota) || 0)),
          ...(normalizedMaxDaily > 0 ? { maxDailySales: normalizedMaxDaily } : {}),
          highlighted: Boolean(p.highlighted),
          features: p.features.map((f) => f.trim()).filter((f) => f.length > 0),
        };
      }),
    [plansDraft],
  );

  const liveSafeUrl = sanitizeUpdateUrl(liveAppRelease?.apkDownloadUrl);
  const isLiveAlertActive = Boolean(
    liveAppRelease && isUpdateAvailable(APP_VERSION, liveAppRelease.latestAppVersion),
  );

  useEffect(() => {
    if (autoSavePlansTimerRef.current !== null) {
      window.clearTimeout(autoSavePlansTimerRef.current);
      autoSavePlansTimerRef.current = null;
    }
    if (
      !isCloudAdmin ||
      !adminSessionToken ||
      !onSaveCloudConfig ||
      !plansDirty ||
      configConfirmKind !== null ||
      showAddPlanForm ||
      isPending
    ) {
      return;
    }
    const nextPlans = sanitizedPlansDraft;
    if (!isValidPlansList(nextPlans)) return;

    autoSavePlansTimerRef.current = window.setTimeout(() => {
      autoSavePlansTimerRef.current = null;
      void (async () => {
        try {
          if (onReplacePlans) {
            onReplacePlans(nextPlans);
          } else {
            for (const plan of nextPlans) {
              onUpdatePlan(plan.id, plan);
            }
          }
          await onSaveCloudConfig(nextPlans, settingsForm);
          setPublicConfigExists(true);
          setPlansDraft(nextPlans);
          setPlansDirty(false);
          setPlansSaveError(null);
          setPlansSavedNotice(
            'Modifications enregistrées et distribuées automatiquement sur le site public, toutes les boutiques et les APK.',
          );
          await loadPlatformActivityAndAudit();
          window.setTimeout(() => setPlansSavedNotice(null), 5000);
        } catch (err) {
          setPlansSaveError(formatAuthErrorFr(err));
        }
      })();
    }, 1800);

    return () => {
      if (autoSavePlansTimerRef.current !== null) {
        window.clearTimeout(autoSavePlansTimerRef.current);
        autoSavePlansTimerRef.current = null;
      }
    };
  }, [
    isCloudAdmin,
    adminSessionToken,
    onSaveCloudConfig,
    onReplacePlans,
    onUpdatePlan,
    plansDirty,
    configConfirmKind,
    showAddPlanForm,
    isPending,
    sanitizedPlansDraft,
    settingsForm,
    loadPlatformActivityAndAudit,
  ]);

  const handleSavePlansDraft = async () => {
    if (isPending) return;
    setPlansSaveError(null);
    setPlansSavedNotice(null);

    await runWithMinDelay('save-plans', async () => {
      const nextPlans = sanitizedPlansDraft;
      if (onReplacePlans) {
        onReplacePlans(nextPlans);
      } else {
        for (const plan of nextPlans) {
          onUpdatePlan(plan.id, plan);
        }
      }

      if (!isCloudAdmin || !onSaveCloudConfig) {
        setPlansDraft(nextPlans);
        setPlansDirty(false);
        setPlansSaveError('Session Cloud propriétaire requise pour la synchronisation distante.');
        return;
      }

      try {
        await onSaveCloudConfig(nextPlans, settingsForm);
        setPublicConfigExists(true);
        setPlansDraft(nextPlans);
        setPlansDirty(false);
        setPlansSavedNotice(
          'Tarifs enregistrés et synchronisés avec le tableau de bord et le site public.',
        );
        await loadPlatformActivityAndAudit();
        window.setTimeout(() => setPlansSavedNotice(null), 5000);
      } catch (err) {
        setPlansSaveError(formatAuthErrorFr(err));
      }
    });
  };

  const handlePublishSettingsAndRelease = async () => {
    if (isPending) return;
    setPublishError(null);
    setSavedNotice(null);

    await runWithMinDelay('publish-config', async () => {
      const evaluation = evaluateReleasePublishConfig({
        currentAppVersion: APP_VERSION,
        draftVersion: settingsForm.latestAppVersion,
        draftUrl: settingsForm.apkDownloadUrl,
      });

      if (!evaluation.ok) {
        setPublishError(evaluation.error || 'Lien de mise à jour invalide.');
        return;
      }

      const resolvedForm: AiPlatformSettings = {
        ...settingsForm,
        retentionMonths: Math.min(120, Math.max(1, Math.round(Number(settingsForm.retentionMonths) || 24))),
        maxSimultaneousSessions: Math.min(
          20,
          Math.max(1, Math.round(Number(settingsForm.maxSimultaneousSessions) || 2)),
        ),
        orangeMerchantCode: settingsForm.orangeMerchantCode.trim(),
        moovPartnerId: settingsForm.moovPartnerId.trim(),
        latestAppVersion: evaluation.normalizedVersion,
        apkDownloadUrl: evaluation.normalizedUrl,
      };

      setSettingsForm(resolvedForm);
      onUpdatePlatformSettings(resolvedForm);

      if (!isCloudAdmin || !onSaveCloudConfig) {
        setFormDirty(false);
        setPublishError('Session Cloud propriétaire requise.');
        return;
      }

      try {
        const plansToSave = plansDirty ? sanitizedPlansDraft : plans;
        if (plansDirty && onReplacePlans) {
          onReplacePlans(plansToSave);
        }
        await onSaveCloudConfig(plansToSave, resolvedForm);
        setPublicConfigExists(true);
        if (plansDirty) {
          setPlansDraft(sanitizedPlansDraft);
          setPlansDirty(false);
        }
        setFormDirty(false);
        setSavedNotice(
          resolvedForm.apkDownloadUrl
            ? `Mise à jour APK v${resolvedForm.latestAppVersion} diffusée (téléchargement auto sur le site public).`
            : isUpdateAvailable(APP_VERSION, resolvedForm.latestAppVersion)
              ? `Mise à jour Web/PWA v${resolvedForm.latestAppVersion} diffusée (actualisation auto sur le site public).`
              : 'Configuration générale synchronisée avec succès.',
        );
        await loadPlatformActivityAndAudit();
        window.setTimeout(() => setSavedNotice(null), 5000);
      } catch (err) {
        setPublishError(formatAuthErrorFr(err));
      }
    });
  };

  const handleChangeMasterPasscodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isPending) return;
    setPasscodeError(null);
    setPasscodeNotice(null);

    await runWithMinDelay('change-master-code', async () => {
      const res = await changeAdminMasterPasscode({
        adminSessionToken,
        currentPasscode: currentPasscodeInput.trim(),
        newPasscode: newPasscodeInput.trim(),
      });
      if (!res.ok) {
        if (isAdminSessionInvalidCode(res.code)) {
          onSessionInvalidated?.(res.error);
          return;
        }
        setPasscodeError(res.error || 'Impossible de modifier le Code Maître.');
        return;
      }
      setCurrentPasscodeInput('');
      setNewPasscodeInput('');
      if (res.sessionRevoked) {
        onSessionInvalidated?.(
          res.message ||
            'Code Maître Admin mis à jour. Votre session active a été révoquée par sécurité : veuillez vous réauthentifier.',
        );
        return;
      }
      setPasscodeNotice('Code Maître Admin mis à jour.');
      await loadSecurityLog();
      window.setTimeout(() => setPasscodeNotice(null), 4000);
    });
  };

  const handleCopyUnsupported = async () => {
    if (unsupportedQuestions.length === 0) return;
    const text = unsupportedQuestions.map((q) => `- [${q.createdAt}] ${q.text}`).join('\n');
    try {
      await navigator.clipboard?.writeText(text);
      setCopiedQuestions(true);
      window.setTimeout(() => setCopiedQuestions(false), 2000);
    } catch {
      // Clipboard indisponible
    }
  };

  const handleCopyComplianceAudit = async () => {
    if (complianceSummary.violations.length === 0) return;
    const text = complianceSummary.violations
      .map(
        (v) =>
          `[${v.severity.toUpperCase()}] ${v.boutiqueName} (${v.boutiqueId}) — ${v.title} : ${v.detail}`,
      )
      .join('\n');
    try {
      await navigator.clipboard?.writeText(text);
      setCopiedCompliance(true);
      window.setTimeout(() => setCopiedCompliance(false), 2000);
    } catch {
      // Clipboard indisponible
    }
  };

  const handlePaymentDecision = async (
    tx: PlatformPaymentRecord,
    decision: 'approve' | 'reject',
  ) => {
    if (isPending) return;
    setPaymentActionError(null);
    setPaymentActionNotice(null);
    await runWithMinDelay(`payment-${tx.id}-${decision}`, async () => {
      try {
        if (decision === 'approve' && onApprovePayment) {
          await onApprovePayment(tx);
          setPaymentActionNotice(
            `Paiement ${tx.reference} confirmé et boutique « ${tx.boutiqueName} » activée.`,
          );
        } else if (decision === 'reject' && onRejectPayment) {
          await onRejectPayment(tx);
          setPaymentActionNotice(`Paiement ${tx.reference} refusé.`);
        }
        await loadPlatformActivityAndAudit();
        window.setTimeout(() => setPaymentActionNotice(null), 5000);
      } catch (err) {
        setPaymentActionError(formatAuthErrorFr(err));
      }
    });
  };

  const overviewMetrics = useMemo(
    () =>
      computeAdminOverviewMetrics({
        merchants,
        payments: platformPayments,
        plans: plansDraft,
      }),
    [merchants, platformPayments, plansDraft],
  );

  const stats = useMemo(() => {
    const criticalAlerts = complianceSummary.counts.critical + complianceSummary.counts.high;
    return {
      totalBoutiques: overviewMetrics.totalBoutiques,
      active: overviewMetrics.activeBoutiques,
      suspended: overviewMetrics.suspendedBoutiques,
      expired: overviewMetrics.expiredBoutiques,
      pendingShops: overviewMetrics.pendingBoutiques,
      activeSubscriptions: overviewMetrics.activeSubscriptionsCount,
      confirmedPlatformRevenueFCFA: overviewMetrics.confirmedPlatformRevenueFCFA,
      pendingPay: overviewMetrics.pendingPaymentsCount,
      pendingPayAmountFCFA: overviewMetrics.pendingPaymentsRevenueFCFA,
      monthlyRev: overviewMetrics.declaredMonthlyMerchantSalesFCFA,
      criticalAlerts,
    };
  }, [overviewMetrics, complianceSummary.counts]);

  const statusColor = (status: SubscriptionStatus): string => {
    if (status === 'Actif') return '#72D6A3';
    if (status === 'Suspendu' || status === 'Expiré' || status === 'Annulé') return '#FAD4D4';
    return '#F3C87D';
  };

  const paymentStatusColor = (status: PlatformPaymentRecord['status']): string => {
    if (status === 'Confirmé' || status === 'Confirmé (Démo)') return '#72D6A3';
    if (status === 'Refusé' || status === 'Suspendu') return '#FAD4D4';
    return '#F3C87D';
  };

  const severityStyle = (sev: ComplianceSeverity) => {
    if (sev === 'critical')
      return { bg: '#4A1818', border: '#C34242', text: '#FAD4D4', label: 'CRITIQUE' };
    if (sev === 'high')
      return { bg: '#452809', border: '#B7791F', text: '#F3C87D', label: 'ÉLEVÉE' };
    if (sev === 'medium')
      return { bg: '#173A63', border: '#2864A5', text: '#B8D6F4', label: 'MOYENNE' };
    return { bg: '#17324D', border: '#3E648B', text: '#D5E1EC', label: 'FAIBLE' };
  };

  const eventSeverityColor = (sev: PlatformEventSeverity) => {
    if (sev === 'critical') return '#FAD4D4';
    if (sev === 'warning') return '#F3C87D';
    return '#72D6A3';
  };

  const sessionMins = String(Math.floor(remainingSeconds / 60)).padStart(2, '0');
  const sessionSecs = String(remainingSeconds % 60).padStart(2, '0');

  return (
    <div className="min-h-screen bg-[#102438] text-white flex flex-col overflow-x-hidden">
      {/* Executive Top Bar */}
      <header className="sticky top-0 z-30 border-b border-[#25476B] bg-[#17324D]">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <BoutikaLogo dark />
            <div className="hidden md:flex items-center gap-2 pl-3 border-l border-[#25476B] min-w-0">
              <ShieldCheck className="w-4 h-4 text-[#72D6A3] shrink-0" />
              <span className="text-xs font-semibold text-[#D5E1EC] truncate">
                Console Propriétaire · {cloudUserEmail}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <span
              className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-[#25476B] bg-[#102438] text-xs font-mono tabular-nums text-[#7FD4D7]"
              title="Durée restante de la session Admin avant verrouillage automatique"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>
                {sessionMins}:{sessionSecs}
              </span>
            </span>

            <button
              type="button"
              onClick={() => void onLockAdmin()}
              className="min-h-[44px] px-2.5 sm:px-3 py-1.5 rounded-xl border border-[#C34242] bg-[#4A1818] hover:bg-[#5E2020] text-xs font-semibold text-[#FAD4D4] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">Verrouiller l’Admin</span>
              <span className="sm:hidden">Verrouiller</span>
            </button>

            <button
              type="button"
              onClick={onBackToPublic}
              className="min-h-[44px] px-2.5 sm:px-3 py-1.5 rounded-xl border border-[#25476B] bg-[#102438] hover:bg-[#1E4163] text-xs font-semibold text-[#D5E1EC] transition-colors whitespace-nowrap"
            >
              <span className="hidden sm:inline">Site public</span>
              <span className="sm:hidden">Public</span>
            </button>
          </div>
        </div>

        {/* Navigation Strip */}
        <nav
          aria-label="Navigation administration"
          className="border-t border-[#25476B] bg-[#102438]"
        >
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex items-center gap-1.5 py-2 overflow-x-auto">
            {NAV_TABS.map((item) => {
              const active = tab === item.id;
              const Icon = item.icon;
              const pendingTrialCount = billingTrials.filter(
                (t) => t.status === 'EN_ATTENTE' || t.status === 'INFO_DEMANDEE',
              ).length;
              const pendingBillingPayCount = billingPaymentRequests.filter(
                (r) => r.status === 'EN_ATTENTE' || r.status === 'EN_VERIFICATION',
              ).length;
              const badgeCount =
                item.id === 'messages'
                  ? totalUnreadSupportMessages
                  : item.id === 'merchants'
                    ? pendingTrialCount
                    : item.id === 'apk_shops'
                      ? apkPendingCount
                      : item.id === 'compliance'
                        ? complianceSummary.counts.critical + complianceSummary.counts.high
                        : item.id === 'payments'
                          ? stats.pendingPay + pendingBillingPayCount
                          : item.id === 'events'
                            ? platformEvents.filter((e) => e.severity === 'critical').length
                            : 0;

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  title={item.label}
                  aria-label={item.label}
                  className="group relative min-h-[42px] px-3 py-2 rounded-xl text-xs font-semibold shrink-0 inline-flex items-center justify-center transition-all border"
                  style={
                    active
                      ? {
                          backgroundColor: '#087E83',
                          color: '#FFFFFF',
                          borderColor: '#087E83',
                        }
                      : {
                          backgroundColor: '#17324D',
                          color: '#D5E1EC',
                          borderColor: '#25476B',
                        }
                  }
                >
                  <div className="flex items-center gap-1.5">
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="max-w-0 overflow-hidden whitespace-nowrap group-hover:max-w-xs group-focus:max-w-xs transition-all duration-200 ease-in-out opacity-0 group-hover:opacity-100 group-focus:opacity-100">
                      {item.label}
                    </span>
                  </div>
                  {badgeCount > 0 && (
                    <span
                      className="absolute -top-1 -right-1 px-1.5 py-0.2 text-[10px] font-mono font-bold rounded-full"
                      style={
                        active
                          ? { backgroundColor: '#102438', color: '#7FD4D7', border: '1px solid #7FD4D7' }
                          : { backgroundColor: '#C34242', color: '#FFFFFF' }
                      }
                    >
                      {badgeCount}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </nav>
      </header>

      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
        {statusNotice && (
          <div className="rounded-xl border border-[#218653] bg-[#134E32] px-4 py-3 text-xs font-semibold text-[#D1FAE5] flex items-center justify-between gap-2">
            <span>{statusNotice}</span>
            <button
              type="button"
              onClick={() => setStatusNotice(null)}
              className="text-[#A7F3D0] hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {(cloudError || apiLoadError || auditError) && (
          <div
            role="alert"
            className="rounded-xl border border-[#C34242] bg-[#4A1818] px-4 py-3 text-xs text-[#FAD4D4] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="flex items-start gap-2 min-w-0">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#FAD4D4]" />
              <div className="space-y-0.5 min-w-0">
                {cloudError && (
                  <p className="font-semibold">
                    Synchronisation Firestore : <span className="font-normal">{cloudError}</span>
                  </p>
                )}
                {apiLoadError && (
                  <p className="font-semibold">
                    API Admin serveur : <span className="font-normal">{apiLoadError}</span>
                  </p>
                )}
                {auditError && (
                  <p className="font-semibold">
                    Scan conformité : <span className="font-normal">{auditError}</span>
                  </p>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setApiLoadError(null);
                  setAuditError(null);
                  setApkRefreshNonce((n) => n + 1);
                  onRefreshCloud?.();
                  void loadPlatformActivityAndAudit();
                  void loadSecurityLog();
                }}
                className="min-h-[34px] px-3 py-1 rounded-lg border border-[#FAD4D4]/40 bg-black/20 hover:bg-black/30 text-xs font-semibold text-white"
              >
                Réessayer
              </button>
              <button
                type="button"
                aria-label="Fermer l’alerte"
                onClick={() => {
                  setApiLoadError(null);
                  setAuditError(null);
                }}
                className="text-[#FAD4D4] hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* Sync & Security Posture Strip */}
        <section className="rounded-xl border border-[#25476B] bg-[#17324D] px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5 min-w-0">
            <p className="text-xs font-semibold text-[#72D6A3] flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>
                {cloudLoading
                  ? 'Synchronisation temps réel avec Firestore…'
                  : `Supervision privée · ${merchants.length} boutique(s) · ${platformEvents.length} événement(s) · ${auditLogs.length} action(s) d’audit`}
              </span>
            </p>
            <p className="text-xs text-[#C6DAEE]">
              Mode serveur vérifié (ID Token + 2ᵉ facteur HMAC, sans modification IAM). Aucune donnée
              personnelle client (PII) exposée.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={cloudLoading || eventsLoading}
              onClick={() => {
                setApkRefreshNonce((n) => n + 1);
                onRefreshCloud?.();
                void loadPlatformActivityAndAudit();
                void loadSecurityLog();
              }}
              className="min-h-[42px] px-3.5 py-2 rounded-xl text-xs font-semibold border border-[#3E648B] bg-[#102438] hover:bg-[#1E4163] text-[#D5E1EC] inline-flex items-center gap-2 disabled:opacity-60"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 text-[#7FD4D7] ${cloudLoading || eventsLoading ? 'animate-spin' : ''}`}
              />
              <span>Actualiser Cloud</span>
            </button>

            <button
              type="button"
              disabled={auditRunning || merchants.length === 0}
              onClick={() => void handleRunFullComplianceAudit()}
              className="min-h-[42px] px-3.5 py-2 rounded-xl text-xs font-semibold border border-[#3E648B] bg-[#102438] hover:bg-[#1E4163] text-white inline-flex items-center gap-2 disabled:opacity-60"
            >
              {auditRunning ? (
                <>
                  <ValidationSpinner size="xs" />
                  <span>Audit en cours…</span>
                </>
              ) : (
                <>
                  <Activity className="w-3.5 h-3.5 text-[#7FD4D7]" />
                  <span>
                    {lastAuditAt ? `Relancer l’audit (${lastAuditAt})` : 'Audit complet des activités'}
                  </span>
                </>
              )}
            </button>

            {onSaveCloudConfig && (plansDirty || formDirty) && (
              <button
                type="button"
                disabled={publishingConfig || isPending}
                onClick={() => setConfigConfirmKind(plansDirty ? 'plans' : 'settings')}
                className="min-h-[42px] px-3.5 py-2 rounded-xl text-xs font-semibold bg-[#218653] hover:bg-[#1B6E44] text-white inline-flex items-center gap-2 disabled:opacity-65"
              >
                {publishingConfig || isPendingKey('save-plans') ? (
                  <>
                    <ValidationSpinner size="xs" />
                    <span>Publication…</span>
                  </>
                ) : (
                  <span>Enregistrer modifications</span>
                )}
              </button>
            )}
          </div>
        </section>

        {/* VUE D'ENSEMBLE */}
        {tab === 'overview' && (
          <div className="space-y-6">
            {/* Indicateurs généraux */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="rounded-xl border border-[#25476B] bg-[#17324D] p-5 space-y-1.5">
                <p className="text-xs text-[#C6DAEE]">Boutiques inscrites</p>
                <p className="text-2xl sm:text-3xl font-display font-bold font-mono tabular-nums text-white">
                  {stats.totalBoutiques}
                </p>
                <p className="text-xs text-[#D5E1EC]">
                  <span className="text-[#72D6A3] font-semibold">{stats.active} active(s)</span>
                  {' · '}
                  <span className="text-[#FAD4D4]">{stats.suspended} suspendue(s)</span>
                  {stats.expired > 0 ? ` · ${stats.expired} expirée(s)` : ''}
                </p>
              </div>

              <div className="rounded-xl border border-[#25476B] bg-[#17324D] p-5 space-y-1.5">
                <p className="text-xs text-[#C6DAEE]">Revenus plateforme confirmés</p>
                <p className="text-2xl sm:text-3xl font-display font-bold font-mono tabular-nums text-[#72D6A3]">
                  {formatFCFA(stats.confirmedPlatformRevenueFCFA)}
                </p>
                <p className="text-xs text-[#D5E1EC]">
                  {stats.activeSubscriptions} abo. actif(s) · {overviewMetrics.confirmedPaymentsCount}{' '}
                  paiement(s) confirmé(s)
                </p>
              </div>

              <div className="rounded-xl border border-[#25476B] bg-[#17324D] p-5 space-y-1.5">
                <p className="text-xs text-[#C6DAEE]">Paiements en attente</p>
                <p className="text-2xl sm:text-3xl font-display font-bold font-mono tabular-nums text-[#F3C87D]">
                  {stats.pendingPay}
                </p>
                <p className="text-xs text-[#D5E1EC] font-mono tabular-nums">
                  {formatFCFA(stats.pendingPayAmountFCFA)} à vérifier
                </p>
                <button
                  type="button"
                  onClick={() => setTab('payments')}
                  className="text-xs font-semibold text-[#7FD4D7] hover:underline"
                >
                  Contrôler les paiements →
                </button>
              </div>

              <div className="rounded-xl border border-[#25476B] bg-[#17324D] p-5 space-y-1.5">
                <p className="text-xs text-[#C6DAEE]">Activité &amp; Conformité</p>
                <p className="text-xl sm:text-2xl font-display font-bold font-mono tabular-nums text-white">
                  {formatFCFA(stats.monthlyRev)}
                </p>
                <p className="text-xs text-[#D5E1EC]">
                  {overviewMetrics.totalPlatformSalesCount} ventes · {overviewMetrics.totalCatalogProducts}{' '}
                  produits ·{' '}
                  <span style={{ color: stats.criticalAlerts > 0 ? '#FAD4D4' : '#72D6A3' }}>
                    {complianceSummary.counts.total} alerte(s)
                  </span>
                </p>
              </div>
            </div>

            {remoteControlState && (
              <AdminRemoteOverviewStrip
                state={remoteControlState}
                onOpenTab={(nextTab) => setTab(nextTab)}
              />
            )}

            {/* Répartition des formules + Activité globale récente */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              <section className="lg:col-span-6 rounded-xl border border-[#25476B] bg-[#17324D] p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-display font-bold text-white">
                      Répartition des formules &amp; abonnements
                    </h2>
                    <p className="text-xs text-[#C6DAEE]">
                      Distribution réelle des boutiques et revenus confirmés par formule.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setTab('plans')}
                    className="text-xs font-semibold text-[#7FD4D7] hover:underline shrink-0"
                  >
                    Gérer les formules →
                  </button>
                </div>

                {overviewMetrics.planDistribution.length === 0 ? (
                  <p className="text-xs text-[#C6DAEE]">Aucune formule configurée.</p>
                ) : (
                  <div className="space-y-3.5">
                    {overviewMetrics.planDistribution.map((item) => (
                      <div key={item.planId} className="space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-white">
                            {item.planName}{' '}
                            <span className="font-mono text-[#9DB4CA]">
                              ({formatFCFA(item.priceFCFA)})
                            </span>
                          </span>
                          <span className="font-mono tabular-nums text-[#D5E1EC]">
                            {item.totalShops} boutique(s) · {item.activeShops} active(s) ·{' '}
                            <strong className="text-[#72D6A3]">
                              {formatFCFA(item.confirmedRevenueFCFA)}
                            </strong>
                          </span>
                        </div>
                        <div className="h-2.5 rounded-full bg-[#102438] border border-[#25476B] overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all"
                            style={{
                              width: `${Math.max(item.totalShops > 0 ? 6 : 0, item.sharePct)}%`,
                              backgroundColor: item.activeShops > 0 ? '#087E83' : '#3E648B',
                            }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className="lg:col-span-6 rounded-xl border border-[#25476B] bg-[#17324D] p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-display font-bold text-white">
                      Activité globale &amp; Audit récent
                    </h2>
                    <p className="text-xs text-[#C6DAEE]">
                      Derniers événements système, paiements et actions d’administration.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setTab('events')}
                    className="text-xs font-semibold text-[#7FD4D7] hover:underline shrink-0"
                  >
                    Tout le journal →
                  </button>
                </div>

                {eventsLoading ? (
                  <div className="py-4 flex items-center gap-2 text-xs text-[#D5E1EC]">
                    <ValidationSpinner size="xs" />
                    <span>Chargement des journaux…</span>
                  </div>
                ) : platformEvents.length === 0 && auditLogs.length === 0 ? (
                  <p className="text-xs text-[#C6DAEE]">
                    Aucun événement système enregistré pour le moment.
                  </p>
                ) : (
                  <ul className="divide-y divide-[#25476B] max-h-60 overflow-y-auto">
                    {platformEvents.slice(0, 5).map((ev) => (
                      <li key={ev.id} className="py-2 text-xs space-y-0.5">
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className="font-mono font-bold"
                            style={{ color: eventSeverityColor(ev.severity) }}
                          >
                            {ev.type}
                          </span>
                          <span className="font-mono text-[#9DB4CA]">
                            {ev.createdAt.slice(0, 16).replace('T', ' ')}
                          </span>
                        </div>
                        <p className="text-[#D5E1EC] truncate">
                          {ev.boutiqueName} — {ev.message}
                        </p>
                      </li>
                    ))}
                    {auditLogs.slice(0, 3).map((lg) => (
                      <li key={lg.id} className="py-2 text-xs space-y-0.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-bold text-[#7FD4D7]">
                            AUDIT · {lg.action}
                          </span>
                          <span className="font-mono text-[#9DB4CA]">
                            {lg.createdAt.slice(0, 16).replace('T', ' ')}
                          </span>
                        </div>
                        <p className="text-[#D5E1EC] truncate">{lg.detail}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>

            {/* Tableau rapide des boutiques */}
            <div className="rounded-xl border border-[#25476B] bg-[#17324D] overflow-hidden">
              <div className="px-5 py-4 border-b border-[#25476B] flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-display font-bold text-white">
                    Toutes les boutiques connectées ({merchants.length + apkShopsOnly.length})
                  </h2>
                  <p className="text-xs text-[#C6DAEE]">
                    Cliquez sur « Inspecter » pour consulter les métriques opérationnelles (ventes
                    agrégées, mouvements de stock, finances) et alertes de règles sans données
                    personnelles clients.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setTab('merchants')}
                  className="text-xs font-semibold text-[#7FD4D7] hover:underline"
                >
                  Gestion complète →
                </button>
              </div>

              {merchants.length === 0 && apkShopsOnly.length === 0 ? (
                <p className="p-6 text-xs text-center text-[#C6DAEE]">
                  Aucune boutique enregistrée sur Firestore ni synchronisée via l’APK pour le moment.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead>
                      <tr className="border-b border-[#25476B] bg-[#102438] text-[#7FD4D7] text-xs">
                        <th className="py-3 px-4 font-semibold">Boutique</th>
                        <th className="py-3 px-4 font-semibold">Gérant / UID</th>
                        <th className="py-3 px-4 font-semibold">Formule &amp; Exp.</th>
                        <th className="py-3 px-4 font-semibold">Activité</th>
                        <th className="py-3 px-4 font-semibold">Score</th>
                        <th className="py-3 px-4 font-semibold">Statut</th>
                        <th className="py-3 px-4 text-right font-semibold">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#25476B]">
                      {merchants.map((m) => {
                        const score = complianceSummary.scoreByBoutiqueId[m.boutiqueId] ?? 100;
                        return (
                          <tr key={m.id} className="hover:bg-[#1E4163]">
                            <td className="py-3 px-4">
                              <div className="flex items-center gap-2.5">
                                <ConsoleShopAvatar
                                  name={m.boutiqueName || m.ownerName}
                                  photoDataUrl={apkPhotoByBoutiqueId[m.boutiqueId]}
                                  size="sm"
                                />
                                <div className="min-w-0">
                                  <p className="font-semibold text-white truncate">{m.boutiqueName}</p>
                                  <p className="text-xs font-mono text-[#C6DAEE] truncate">
                                    {m.city} · {m.category || 'Commerce'}
                                  </p>
                                </div>
                              </div>
                            </td>
                            <td className="py-3 px-4">
                              <p className="text-[#D5E1EC]">{m.ownerName}</p>
                              <p className="text-xs font-mono text-[#9DB4CA]">
                                {m.ownerEmail || m.phone}
                              </p>
                            </td>
                            <td className="py-3 px-4 font-mono">
                              <p className="text-white uppercase">{m.planId}</p>
                              <p className="text-xs text-[#9DB4CA]">{m.expirationDate || '—'}</p>
                            </td>
                            <td className="py-3 px-4 font-mono tabular-nums">
                              <p className="text-white">{formatFCFA(m.monthlyRevenueFCFA)}</p>
                              <p className="text-xs text-[#9DB4CA]">
                                {m.productsCount ?? 0} prod · {m.salesCount ?? 0} ventes
                              </p>
                            </td>
                            <td className="py-3 px-4 font-mono font-bold tabular-nums">
                              <span
                                style={{
                                  color:
                                    score >= 85
                                      ? '#72D6A3'
                                      : score >= 60
                                        ? '#F3C87D'
                                        : '#FAD4D4',
                                }}
                              >
                                {score}/100
                              </span>
                            </td>
                            <td className="py-3 px-4">
                              <span
                                className="font-semibold"
                                style={{ color: statusColor(m.status) }}
                              >
                                {m.status}
                              </span>
                            </td>
                            <td className="py-3 px-4 text-right">
                              <button
                                type="button"
                                onClick={() => void openInspectDrawer(m.boutiqueId)}
                                className="min-h-[38px] px-3 py-1.5 rounded-xl border border-[#3E648B] bg-[#102438] hover:bg-[#2864A5] text-white font-semibold inline-flex items-center gap-1.5 transition-colors"
                              >
                                <Eye className="w-3.5 h-3.5 text-[#7FD4D7]" />
                                <span>Inspecter</span>
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                      {apkShopsOnly.map((shop) => (
                        <tr key={`apk-${shop.boutiqueId}`} className="hover:bg-[#1E4163]">
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-2.5">
                              <ConsoleShopAvatar
                                name={shop.shopName || shop.ownerName}
                                photoDataUrl={shop.ownerPhotoDataUrl}
                                size="sm"
                              />
                              <div className="min-w-0">
                                <p className="font-semibold text-white truncate">
                                  {shop.shopName || shop.boutiqueId}
                                </p>
                                <p className="text-xs font-mono text-[#C6DAEE] truncate">
                                  {shop.city || '—'} · APK · {shop.boutiqueId}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            <p className="text-[#D5E1EC]">{shop.ownerName || '—'}</p>
                            <p className="text-xs font-mono text-[#9DB4CA]">
                              {shop.ownerPhoneMasked || shop.ownerEmailMasked || '—'}
                              {shop.ownerPhoneMasked && shop.ownerEmailMasked
                                ? ` · ${shop.ownerEmailMasked}`
                                : ''}
                            </p>
                          </td>
                          <td className="py-3 px-4 font-mono">
                            <p className="text-white uppercase">{shop.subscriptionPlanId}</p>
                            <p className="text-xs text-[#9DB4CA]">
                              {shop.subscriptionExpirationDate?.slice(0, 10) || '—'}
                            </p>
                          </td>
                          <td className="py-3 px-4 font-mono tabular-nums">
                            <p className="text-white">
                              {shop.devices.length} {shop.devices.length > 1 ? 'appareils' : 'appareil'}
                            </p>
                            <p className="text-xs text-[#9DB4CA]">Sync APK</p>
                          </td>
                          <td className="py-3 px-4 font-mono text-[#9DB4CA]">APK</td>
                          <td className="py-3 px-4">
                            <span
                              className="font-semibold"
                              style={{
                                color:
                                  shop.status === 'actif'
                                    ? '#72D6A3'
                                    : shop.status === 'en_attente'
                                      ? '#F3C87D'
                                      : '#FAD4D4',
                              }}
                            >
                              {shop.status}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => setTab('apk_shops')}
                              className="min-h-[38px] px-3 py-1.5 rounded-xl border border-[#3E648B] bg-[#102438] hover:bg-[#2864A5] text-white font-semibold inline-flex items-center gap-1.5 transition-colors"
                            >
                              <Smartphone className="w-3.5 h-3.5 text-[#7FD4D7]" />
                              <span>Gérer APK</span>
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Questions sans réponse */}
            <div className="rounded-xl border border-[#25476B] bg-[#17324D] p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-display font-bold text-white">
                    Requêtes IA sans réponse ({unsupportedQuestions.length})
                  </h2>
                  <p className="text-xs text-[#C6DAEE]">
                    Permet de repérer les demandes non couvertes ou les tentatives hors-périmètre.
                  </p>
                </div>
                {unsupportedQuestions.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleCopyUnsupported()}
                    className="min-h-[38px] px-3 py-1.5 rounded-xl border border-[#3E648B] bg-[#102438] text-xs font-semibold text-[#7FD4D7] inline-flex items-center gap-1.5"
                  >
                    {copiedQuestions ? (
                      <Check className="w-3.5 h-3.5 text-[#72D6A3]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>{copiedQuestions ? 'Copié' : 'Copier'}</span>
                  </button>
                )}
              </div>

              {unsupportedQuestions.length === 0 ? (
                <p className="text-xs text-[#C6DAEE]">Aucune question non comprise enregistrée.</p>
              ) : (
                <ul className="divide-y divide-[#25476B]">
                  {unsupportedQuestions.slice(0, 12).map((q) => (
                    <li key={q.id} className="py-2.5 flex items-start justify-between gap-3 text-xs">
                      <span className="text-[#D5E1EC]">{q.text}</span>
                      <span className="font-mono text-xs text-[#9DB4CA] shrink-0">
                        {q.createdAt}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}

        {/* BOUTIQUES & ACTIVITÉS */}
        {tab === 'merchants' && (
          <div className="space-y-5">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <h1 className="text-xl sm:text-2xl font-display font-bold text-white">
                  Boutiques &amp; Supervision opérationnelle
                </h1>
                <p className="text-xs text-[#C6DAEE]">
                  Consultez chaque boutique, ses métadonnées d’exploitation et suspendez/réactivez
                  avec motif obligatoire (données marchandes toujours préservées).
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[210px] sm:w-64">
                  <Search className="w-4 h-4 text-[#9DB4CA] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Rechercher nom, ville, UID, e-mail..."
                    className="w-full min-h-[42px] pl-9 pr-3 py-2 text-xs rounded-xl border border-[#25476B] bg-[#17324D] text-white placeholder-[#9DB4CA] focus:outline-none focus:border-[#087E83]"
                  />
                </div>
                <select
                  aria-label="Filtrer par statut"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as 'ALL' | SubscriptionStatus)}
                  className="min-h-[42px] px-3 py-2 text-xs rounded-xl border border-[#25476B] bg-[#17324D] text-white"
                >
                  <option value="ALL">Tous statuts</option>
                  <option value="Actif">Actif</option>
                  <option value="En attente de paiement">En attente de paiement</option>
                  <option value="Expiré">Expiré</option>
                  <option value="Suspendu">Suspendu</option>
                </select>
                <select
                  aria-label="Filtrer par formule"
                  value={planFilter}
                  onChange={(e) => setPlanFilter(e.target.value)}
                  className="min-h-[42px] px-3 py-2 text-xs rounded-xl border border-[#25476B] bg-[#17324D] text-white"
                >
                  <option value="ALL">Toutes formules</option>
                  {plansDraft.map((pl) => (
                    <option key={pl.id} value={pl.id}>
                      {pl.name}
                    </option>
                  ))}
                </select>
                <span className="text-xs font-mono text-[#9DB4CA] px-2">
                  {filteredMerchants.length}/{merchants.length}
                </span>
              </div>
            </div>

            {filteredMerchants.length === 0 ? (
              <div className="rounded-xl border border-[#25476B] bg-[#17324D] p-8 text-center text-xs text-[#C6DAEE]">
                Aucune boutique ne correspond à vos critères.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {filteredMerchants.map((m) => {
                  const score = complianceSummary.scoreByBoutiqueId[m.boutiqueId] ?? 100;
                  const shopViolations = complianceSummary.violations.filter(
                    (v) => v.boutiqueId === m.boutiqueId,
                  );
                  const detailLoaded = Boolean(detailsByBoutiqueId[m.boutiqueId]);

                  return (
                    <div
                      key={m.id}
                      className="rounded-xl border border-[#25476B] bg-[#17324D] p-5 space-y-4 flex flex-col justify-between"
                    >
                      <div className="space-y-3">
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-start gap-3 min-w-0">
                            <ConsoleShopAvatar
                              name={m.boutiqueName || m.ownerName}
                              photoDataUrl={apkPhotoByBoutiqueId[m.boutiqueId]}
                              size="md"
                            />
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <h2 className="text-base font-display font-bold text-white truncate">
                                  {m.boutiqueName}
                                </h2>
                                <span
                                  className="text-xs font-semibold shrink-0"
                                  style={{ color: statusColor(m.status) }}
                                >
                                  • {m.status}
                                </span>
                              </div>
                              <p className="text-xs text-[#C6DAEE]">
                                {m.category || 'Commerce général'} · {m.city}
                                {m.address ? ` (${m.address})` : ''}
                              </p>
                            </div>
                          </div>

                          <div className="text-right shrink-0">
                            <p className="text-xs text-[#C6DAEE]">Conformité</p>
                            <p
                              className="text-sm font-mono font-bold tabular-nums"
                              style={{
                                color:
                                  score >= 85 ? '#72D6A3' : score >= 60 ? '#F3C87D' : '#FAD4D4',
                              }}
                            >
                              {score}/100
                            </p>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2.5 text-xs bg-[#102438] border border-[#25476B] rounded-xl p-3">
                          <div>
                            <p className="text-xs font-semibold text-[#7FD4D7]">
                              Gérant &amp; Identité Cloud
                            </p>
                            <p className="font-medium text-white truncate mt-0.5">{m.ownerName}</p>
                            <p className="font-mono text-xs text-[#D5E1EC]">{m.phone}</p>
                            {m.ownerEmail && (
                              <p className="text-xs text-[#9DB4CA] truncate">{m.ownerEmail}</p>
                            )}
                            {m.ownerUid && (
                              <p className="text-[11px] font-mono text-[#7FD4D7] truncate">
                                UID: {m.ownerUid}
                              </p>
                            )}
                          </div>
                          <div>
                            <p className="text-xs font-semibold text-[#7FD4D7]">
                              Abonnement &amp; Métriques
                            </p>
                            <p className="font-mono text-white uppercase mt-0.5">
                              {m.planId} · exp. {m.expirationDate || '—'}
                            </p>
                            <p className="font-mono text-xs text-[#72D6A3] tabular-nums">
                              {formatFCFA(m.monthlyRevenueFCFA)} / mois
                            </p>
                            <p className="text-xs text-[#9DB4CA] tabular-nums">
                              {m.productsCount ?? 0} prod · {m.salesCount ?? 0} ventes
                            </p>
                          </div>
                        </div>

                        {shopViolations.length > 0 && (
                          <div className="rounded-xl border border-[#C34242] bg-[#4A1818] px-3 py-2 text-xs text-[#FAD4D4] flex items-center justify-between gap-2">
                            <span className="font-semibold inline-flex items-center gap-1.5">
                              <AlertTriangle className="w-3.5 h-3.5 text-[#FAD4D4] shrink-0" />
                              {shopViolations.length} anomalie(s) : {shopViolations[0].title}
                            </span>
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#25476B]">
                        <span className="text-xs font-mono text-[#9DB4CA]">
                          {m.boutiqueId} {detailLoaded ? '· Audit chargé' : ''}
                        </span>
                        <div className="flex flex-wrap items-center gap-2">
                          {(() => {
                            const shopThread = supportThreadsByBoutiqueId.get(m.boutiqueId);
                            const unread = shopThread?.unreadByAdmin ?? 0;
                            return (
                              <button
                                type="button"
                                onClick={() => void openInspectDrawer(m.boutiqueId, false, 'messages')}
                                className="min-h-[40px] px-3 py-1.5 rounded-xl border border-[#087E83] bg-[#102438] hover:bg-[#087E83] text-xs font-semibold text-white inline-flex items-center gap-1.5 transition-colors"
                              >
                                <MessageSquare className="w-3.5 h-3.5 text-[#7FD4D7]" />
                                <span>Écrire</span>
                                {unread > 0 && (
                                  <span className="px-1.5 py-0.5 rounded bg-[#C34242] text-white text-[11px] font-mono font-bold">
                                    {unread}
                                  </span>
                                )}
                              </button>
                            );
                          })()}
                          <button
                            type="button"
                            onClick={() => void openInspectDrawer(m.boutiqueId)}
                            className="min-h-[40px] px-3 py-1.5 rounded-xl border border-[#3E648B] bg-[#102438] hover:bg-[#2864A5] text-xs font-semibold text-white inline-flex items-center gap-1.5 transition-colors"
                          >
                            <Eye className="w-3.5 h-3.5 text-[#7FD4D7]" />
                            <span>Inspecter</span>
                          </button>
                          {remoteControlActions && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setRemotePreselectedBoutiqueId(m.id);
                                  setTab('remote_config');
                                }}
                                className="min-h-[40px] px-3 py-1.5 rounded-xl border border-[#25476B] bg-[#102438] hover:bg-[#17324D] text-xs font-semibold text-[#DFBE6D] inline-flex items-center gap-1.5 transition-colors"
                              >
                                <Sliders className="w-3.5 h-3.5" />
                                <span>Config</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setRemotePreselectedBoutiqueId(m.id);
                                  setTab('commands');
                                }}
                                className="min-h-[40px] px-3 py-1.5 rounded-xl border border-[#25476B] bg-[#102438] hover:bg-[#17324D] text-xs font-semibold text-[#7FD4D7] inline-flex items-center gap-1.5 transition-colors"
                              >
                                <TerminalSquare className="w-3.5 h-3.5" />
                                <span>Commande</span>
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            disabled={isPending}
                            onClick={() => openStatusConfirmationModal(m)}
                            className="min-h-[40px] px-3 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-70"
                            style={
                              m.status === 'Suspendu'
                                ? {
                                    backgroundColor: '#218653',
                                    borderColor: '#218653',
                                    color: '#FFFFFF',
                                  }
                                : {
                                    backgroundColor: '#4A1818',
                                    borderColor: '#C34242',
                                    color: '#FAD4D4',
                                  }
                            }
                          >
                            <span>{m.status === 'Suspendu' ? 'Réactiver' : 'Suspendre'}</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {apkShopsOnly.length > 0 && (
              <section className="space-y-3 pt-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-display font-bold text-white">
                      Boutiques APK synchronisées ({apkShopsOnly.length})
                    </h2>
                    <p className="text-xs text-[#C6DAEE]">
                      Boutiques enregistrées directement depuis l’application Android (mode local + synchro serveur).
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setTab('apk_shops')}
                    className="min-h-[38px] px-3 py-1.5 rounded-xl border border-[#3E648B] bg-[#102438] hover:bg-[#2864A5] text-xs font-semibold text-white inline-flex items-center gap-1.5 transition-colors"
                  >
                    <Smartphone className="w-3.5 h-3.5 text-[#7FD4D7]" />
                    <span>Ouvrir la gestion APK →</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {apkShopsOnly.map((shop) => (
                    <div
                      key={`merchants-apk-${shop.boutiqueId}`}
                      className="rounded-xl border border-[#25476B] bg-[#17324D] p-5 flex items-start justify-between gap-3"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <ConsoleShopAvatar
                          name={shop.shopName || shop.ownerName}
                          photoDataUrl={shop.ownerPhotoDataUrl}
                          size="md"
                        />
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-sm font-display font-bold text-white truncate">
                              {shop.shopName || shop.boutiqueId}
                            </h3>
                            <span
                              className="text-xs font-semibold"
                              style={{
                                color:
                                  shop.status === 'actif'
                                    ? '#72D6A3'
                                    : shop.status === 'en_attente'
                                      ? '#F3C87D'
                                      : '#FAD4D4',
                              }}
                            >
                              • {shop.status}
                            </span>
                          </div>
                          <p className="text-xs text-[#C6DAEE] truncate">
                            {shop.ownerName || '—'} · {shop.city || '—'} ·{' '}
                            {shop.ownerPhoneMasked || shop.ownerEmailMasked || '—'}
                            {shop.authProvider === 'google' ? ' · Google' : ''}
                          </p>
                          <p className="text-[11px] font-mono text-[#9DB4CA]">
                            {shop.boutiqueId} · {shop.subscriptionPlanId.toUpperCase()} · {shop.devices.length}{' '}
                            {shop.devices.length > 1 ? 'appareils' : 'appareil'}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setTab('apk_shops')}
                        className="shrink-0 min-h-[36px] px-3 py-1.5 rounded-xl border border-[#3E648B] bg-[#102438] hover:bg-[#2864A5] text-xs font-semibold text-white transition-colors"
                      >
                        Gérer
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            )}

            <AdminTrialAndMerchantsPanel
              merchants={billingMerchants}
              boutiques={merchants}
              trials={billingTrials}
              paymentRequests={billingPaymentRequests}
              subscriptions={billingSubscriptions}
              serverNowMs={serverNowMs ?? Date.now()}
              isCloudAdmin={isCloudAdmin}
              {...billingActions}
            />
          </div>
        )}

        {/* MESSAGERIE PRIVÉE ADMIN ↔ BOUTIQUES CONNECTÉES */}
        {tab === 'messages' && (() => {
          const schedule = evaluateSupportSchedule();
          const q = messageSearchTerm.trim().toLowerCase();
          const sortedMerchants = [...merchants]
            .filter((m) => {
              if (!q) return true;
              return (
                m.boutiqueName.toLowerCase().includes(q) ||
                m.ownerName.toLowerCase().includes(q) ||
                m.phone.toLowerCase().includes(q) ||
                m.city.toLowerCase().includes(q) ||
                m.boutiqueId.toLowerCase().includes(q)
              );
            })
            .sort((a, b) => {
              const ta = supportThreadsByBoutiqueId.get(a.boutiqueId);
              const tb = supportThreadsByBoutiqueId.get(b.boutiqueId);
              const unreadDiff = (tb?.unreadByAdmin ?? 0) - (ta?.unreadByAdmin ?? 0);
              if (unreadDiff !== 0) return unreadDiff;
              const dateA = ta?.lastMessageAtStr || '';
              const dateB = tb?.lastMessageAtStr || '';
              if (dateB !== dateA) return dateB.localeCompare(dateA);
              return a.boutiqueName.localeCompare(b.boutiqueName);
            });

          return (
            <div className="space-y-5">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <h1 className="text-xl sm:text-2xl font-display font-bold text-white">
                    Messagerie privée avec les boutiques
                  </h1>
                  <p className="text-xs text-[#C6DAEE]">
                    Écrivez directement au propriétaire de n’importe quelle boutique connectée (ex.
                    rappel sur les limites de l’essai gratuit de 2 jours, paiement ou assistance).
                  </p>
                </div>

                <div className="relative min-w-[240px] sm:w-72">
                  <Search className="w-4 h-4 text-[#9DB4CA] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={messageSearchTerm}
                    onChange={(e) => setMessageSearchTerm(e.target.value)}
                    placeholder="Rechercher boutique, gérant, tél..."
                    className="w-full min-h-[42px] pl-9 pr-3 py-2 text-xs rounded-xl border border-[#25476B] bg-[#17324D] text-white placeholder-[#9DB4CA] focus:outline-none focus:border-[#087E83]"
                  />
                </div>
              </div>

              <div className="rounded-xl border border-[#25476B] bg-[#17324D] px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-[#D5E1EC]">
                  Plage affichée aux commerçants :{' '}
                  <strong className="text-[#7FD4D7]">{SUPPORT_HOURS_HINT}</strong>
                </span>
                <span
                  className="px-2.5 py-0.5 rounded font-semibold"
                  style={{
                    backgroundColor: schedule.isOpen ? '#134E32' : '#452809',
                    color: schedule.isOpen ? '#72D6A3' : '#F3C87D',
                  }}
                >
                  {schedule.badgeLabel} · {schedule.burkinaTimeLabel}
                </span>
              </div>

              {sortedMerchants.length === 0 ? (
                <div className="rounded-xl border border-[#25476B] bg-[#17324D] p-8 text-center text-xs text-[#C6DAEE]">
                  Aucune boutique connectée ne correspond à votre recherche.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {sortedMerchants.map((m) => {
                    const thread = supportThreadsByBoutiqueId.get(m.boutiqueId);
                    const unread = thread?.unreadByAdmin ?? 0;
                    return (
                      <div
                        key={m.boutiqueId}
                        className="rounded-xl border bg-[#17324D] p-4 space-y-3 flex flex-col justify-between"
                        style={{
                          borderColor: unread > 0 ? '#087E83' : '#25476B',
                        }}
                      >
                        <div className="space-y-2">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <h2 className="text-sm font-display font-bold text-white truncate">
                                  {m.boutiqueName}
                                </h2>
                                {unread > 0 && (
                                  <span className="px-2 py-0.5 rounded bg-[#C34242] text-white text-xs font-mono font-bold">
                                    {unread} non lu(s)
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-[#9DB4CA] truncate">
                                {m.ownerName} · {m.phone} · {m.city}
                              </p>
                            </div>
                            <span
                              className="text-xs font-semibold shrink-0"
                              style={{ color: statusColor(m.status) }}
                            >
                              {m.status}
                            </span>
                          </div>

                          <div className="rounded-xl border border-[#25476B] bg-[#102438] p-3 text-xs space-y-1">
                            {thread ? (
                              <>
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-semibold text-[#7FD4D7]">
                                    {thread.lastSenderRole === 'admin'
                                      ? 'Dernier envoi : Admin'
                                      : `Message de ${m.ownerName}`}
                                  </span>
                                  <span className="font-mono text-[11px] text-[#9DB4CA]">
                                    {thread.lastMessageAtStr.slice(0, 16).replace('T', ' ')}
                                  </span>
                                </div>
                                <p className="text-[#D5E1EC] line-clamp-2">
                                  {thread.lastMessagePreview}
                                </p>
                              </>
                            ) : (
                              <p className="text-[#9DB4CA]">
                                Aucun échange démarré. Cliquez ci-dessous pour envoyer un premier
                                message privé à cette boutique.
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-1">
                          <span className="text-[11px] font-mono text-[#9DB4CA] uppercase">
                            {m.planId} · {m.boutiqueId}
                          </span>
                          <button
                            type="button"
                            onClick={() => void openInspectDrawer(m.boutiqueId, false, 'messages')}
                            className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-[#087E83] hover:bg-[#06696D] text-xs font-semibold text-white inline-flex items-center gap-1.5 transition-colors"
                          >
                            <MessageSquare className="w-3.5 h-3.5" />
                            <span>{thread ? 'Ouvrir la discussion' : 'Écrire un message'}</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })()}

        {/* JOURNAL D'ACTIVITÉ PLATEFORME & JOURNAL D'AUDIT ADMIN */}
        {tab === 'events' && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="text-xl sm:text-2xl font-display font-bold text-white">
                  Événements Plateforme &amp; Journal d’audit immuable
                </h1>
                <p className="text-xs text-[#C6DAEE]">
                  Flux technique des événements boutiques filtrable et historique immuable des
                  actions administrateur (données clients exclues).
                </p>
              </div>
              <button
                type="button"
                disabled={eventsLoading}
                onClick={() => void loadPlatformActivityAndAudit()}
                className="min-h-[40px] px-3.5 py-2 rounded-xl border border-[#3E648B] bg-[#17324D] hover:bg-[#1E4163] text-xs font-semibold text-white inline-flex items-center gap-2"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${eventsLoading ? 'animate-spin' : ''}`} />
                <span>Actualiser les journaux</span>
              </button>
            </div>

            {/* Filtres événements */}
            <div className="rounded-xl border border-[#25476B] bg-[#17324D] p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#7FD4D7] mb-1">Boutique</label>
                <select
                  value={eventBoutiqueFilter}
                  onChange={(e) => setEventBoutiqueFilter(e.target.value)}
                  className="w-full min-h-[40px] px-3 py-1.5 text-xs rounded-xl border border-[#25476B] bg-[#102438] text-white"
                >
                  <option value="ALL">Toutes les boutiques</option>
                  {merchants.map((m) => (
                    <option key={m.boutiqueId} value={m.boutiqueId}>
                      {m.boutiqueName}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#7FD4D7] mb-1">Gravité</label>
                <select
                  value={eventSeverityFilter}
                  onChange={(e) =>
                    setEventSeverityFilter(e.target.value as 'ALL' | PlatformEventSeverity)
                  }
                  className="w-full min-h-[40px] px-3 py-1.5 text-xs rounded-xl border border-[#25476B] bg-[#102438] text-white"
                >
                  <option value="ALL">Toutes gravités</option>
                  <option value="info">Info</option>
                  <option value="warning">Avertissement</option>
                  <option value="critical">Critique</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#7FD4D7] mb-1">Type</label>
                <select
                  value={eventTypeFilter}
                  onChange={(e) => setEventTypeFilter(e.target.value)}
                  className="w-full min-h-[40px] px-3 py-1.5 text-xs rounded-xl border border-[#25476B] bg-[#102438] text-white"
                >
                  <option value="ALL">Tous types</option>
                  <option value="shop_created">shop_created</option>
                  <option value="unauthorized_admin_attempt">unauthorized_admin_attempt</option>
                  <option value="shop_status_changed">shop_status_changed</option>
                  <option value="admin_console_accessed">admin_console_accessed</option>
                  <option value="settings_changed">settings_changed</option>
                  <option value="pin_changed">pin_changed</option>
                  <option value="sync_error">sync_error</option>
                  <option value="quota_alert">quota_alert</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
              {/* Flux Événements Plateforme */}
              <section className="rounded-xl border border-[#25476B] bg-[#17324D] overflow-hidden">
                <div className="px-5 py-3.5 border-b border-[#25476B] flex items-center justify-between">
                  <h2 className="text-sm font-display font-bold text-white">
                    Événements système ({filteredPlatformEvents.length})
                  </h2>
                  <span className="text-xs font-mono text-[#9DB4CA]">platformEvents</span>
                </div>
                {filteredPlatformEvents.length === 0 ? (
                  <p className="p-6 text-xs text-[#C6DAEE]">
                    Aucun événement plateforme enregistré sur ce filtre.
                  </p>
                ) : (
                  <ul className="divide-y divide-[#25476B] max-h-[480px] overflow-y-auto">
                    {filteredPlatformEvents.map((ev) => (
                      <li key={ev.id} className="p-4 text-xs space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className="font-mono font-bold"
                            style={{ color: eventSeverityColor(ev.severity) }}
                          >
                            [{ev.severity.toUpperCase()}] {ev.type}
                          </span>
                          <span className="font-mono text-[#9DB4CA]">
                            {ev.createdAt.replace('T', ' ').slice(0, 19)}
                          </span>
                        </div>
                        <p className="text-white font-medium">{ev.message}</p>
                        {ev.detail && <p className="text-[#D5E1EC]">{ev.detail}</p>}
                        <p className="font-mono text-[#9DB4CA]">
                          {ev.boutiqueName} ({ev.boutiqueId}) · {ev.actorMasked}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              {/* Journal d'audit immuable */}
              <section className="rounded-xl border border-[#25476B] bg-[#17324D] overflow-hidden">
                <div className="px-5 py-3.5 border-b border-[#25476B] flex items-center justify-between">
                  <h2 className="text-sm font-display font-bold text-white">
                    Journal d’audit Administrateur ({auditLogs.length})
                  </h2>
                  <span className="text-xs font-mono text-[#72D6A3]">Immuable</span>
                </div>
                {auditLogs.length === 0 ? (
                  <p className="p-6 text-xs text-[#C6DAEE]">
                    Aucune action d’audit enregistrée pour le moment.
                  </p>
                ) : (
                  <ul className="divide-y divide-[#25476B] max-h-[480px] overflow-y-auto">
                    {auditLogs.map((log) => (
                      <li key={log.id} className="p-4 text-xs space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-bold text-[#7FD4D7]">{log.action}</span>
                          <span className="font-mono text-[#9DB4CA]">
                            {log.createdAt.replace('T', ' ').slice(0, 19)}
                          </span>
                        </div>
                        <p className="text-white">{log.detail}</p>
                        {log.reason && (
                          <p className="text-[#F3C87D]">Motif : {log.reason}</p>
                        )}
                        <p className="font-mono text-[#9DB4CA]">
                          Admin : {log.actorEmailMasked}
                          {log.targetBoutiqueId ? ` · Cible : ${log.targetBoutiqueId}` : ''}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          </div>
        )}

        {/* CONFORMITÉ & ALERTES */}
        {tab === 'compliance' && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h1 className="text-xl sm:text-2xl font-display font-bold text-white">
                  Alertes de conformité &amp; respect des règles
                </h1>
                <p className="text-xs text-[#C6DAEE]">
                  Qualification, notes internes et suivi des anomalies (essais dépassés, abonnements
                  expirés, annulations anormales, doublons Mobile Money).
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={auditRunning || merchants.length === 0}
                  onClick={() => void handleRunFullComplianceAudit()}
                  className="min-h-[42px] px-4 py-2 rounded-xl text-xs font-bold bg-[#087E83] hover:bg-[#06696D] text-white inline-flex items-center gap-2 disabled:opacity-60"
                >
                  {auditRunning ? (
                    <>
                      <ValidationSpinner size="xs" />
                      <span>Inspection complète…</span>
                    </>
                  ) : (
                    <>
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Scanner toutes les boutiques</span>
                    </>
                  )}
                </button>
                {complianceSummary.violations.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleCopyComplianceAudit()}
                    className="min-h-[42px] px-3 py-2 rounded-xl border border-[#25476B] bg-[#17324D] text-xs font-semibold text-[#D5E1EC] inline-flex items-center gap-1.5"
                  >
                    {copiedCompliance ? (
                      <Check className="w-3.5 h-3.5 text-[#72D6A3]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>{copiedCompliance ? 'Copié' : 'Exporter texte'}</span>
                  </button>
                )}
              </div>
            </div>

            {alertFeedback && (
              <div className="rounded-xl border border-[#218653] bg-[#134E32] px-4 py-2.5 text-xs font-semibold text-[#D1FAE5]">
                {alertFeedback}
              </div>
            )}

            {alertError && (
              <div
                role="alert"
                className="rounded-xl border border-[#C34242] bg-[#4A1818] px-4 py-2.5 text-xs font-semibold text-[#FAD4D4]"
              >
                {alertError}
              </div>
            )}

            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <div className="rounded-xl border border-[#C34242] bg-[#4A1818] p-4">
                <p className="text-xs font-semibold text-[#FAD4D4]">Critiques</p>
                <p className="text-2xl font-mono font-bold tabular-nums text-white mt-1">
                  {complianceSummary.counts.critical}
                </p>
              </div>
              <div className="rounded-xl border border-[#B7791F] bg-[#452809] p-4">
                <p className="text-xs font-semibold text-[#F3C87D]">Élevées</p>
                <p className="text-2xl font-mono font-bold tabular-nums text-white mt-1">
                  {complianceSummary.counts.high}
                </p>
              </div>
              <div className="rounded-xl border border-[#2864A5] bg-[#173A63] p-4">
                <p className="text-xs font-semibold text-[#B8D6F4]">Moyennes / Faibles</p>
                <p className="text-2xl font-mono font-bold tabular-nums text-white mt-1">
                  {complianceSummary.counts.medium + complianceSummary.counts.low}
                </p>
              </div>
              <div className="rounded-xl border border-[#218653] bg-[#134E32] p-4">
                <p className="text-xs font-semibold text-[#D1FAE5]">Boutiques conformes</p>
                <p className="text-2xl font-mono font-bold tabular-nums text-white mt-1">
                  {complianceSummary.counts.compliantBoutiques} / {merchants.length}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {(['ALL', 'critical', 'high', 'medium', 'low'] as const).map((sev) => (
                <button
                  key={sev}
                  type="button"
                  onClick={() => setSeverityFilter(sev)}
                  className="min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors"
                  style={
                    severityFilter === sev
                      ? { backgroundColor: '#087E83', borderColor: '#087E83', color: '#FFFFFF' }
                      : { backgroundColor: '#17324D', borderColor: '#25476B', color: '#D5E1EC' }
                  }
                >
                  {sev === 'ALL'
                    ? `Toutes (${complianceSummary.counts.total})`
                    : sev === 'critical'
                      ? `Critiques (${complianceSummary.counts.critical})`
                      : sev === 'high'
                        ? `Élevées (${complianceSummary.counts.high})`
                        : sev === 'medium'
                          ? `Moyennes (${complianceSummary.counts.medium})`
                          : `Faibles (${complianceSummary.counts.low})`}
                </button>
              ))}
            </div>

            {filteredViolations.length === 0 ? (
              <div className="rounded-xl border border-[#218653] bg-[#134E32] p-6 text-center space-y-1">
                <p className="text-sm font-bold text-[#D1FAE5]">
                  Aucune violation détectée sur ce filtre
                </p>
                <p className="text-xs text-[#A7F3D0]">
                  Lancez « Scanner toutes les boutiques » pour inspecter en profondeur les ventes
                  agrégées, produits et mouvements de stock.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {filteredViolations.map((v) => {
                  const st = severityStyle(v.severity);
                  const targetMerchant = merchants.find((m) => m.boutiqueId === v.boutiqueId);
                  const savedAlert = alertRecordsById[v.id];
                  const draftStatus =
                    alertDraftStatusById[v.id] ?? savedAlert?.status ?? 'nouvelle';
                  const draftNote = alertDraftNoteById[v.id] ?? savedAlert?.internalNote ?? '';
                  const statusMeta =
                    ALERT_STATUS_OPTIONS.find((opt) => opt.value === draftStatus) ??
                    ALERT_STATUS_OPTIONS[0];

                  return (
                    <div
                      key={v.id}
                      className="rounded-xl border border-[#25476B] bg-[#17324D] p-4 sm:p-5 space-y-3"
                    >
                      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                        <div className="space-y-1.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className="px-2 py-0.5 rounded text-xs font-bold font-mono border"
                              style={{
                                backgroundColor: st.bg,
                                borderColor: st.border,
                                color: st.text,
                              }}
                            >
                              {st.label}
                            </span>
                            <span
                              className="px-2 py-0.5 rounded text-xs font-semibold border border-[#25476B]"
                              style={{ backgroundColor: statusMeta.bg, color: statusMeta.color }}
                            >
                              {statusMeta.label}
                            </span>
                            <span className="text-xs font-mono text-[#C6DAEE]">
                              {v.category} · {v.code}
                            </span>
                            <span className="text-xs font-bold text-white">· {v.boutiqueName}</span>
                          </div>
                          <h3 className="text-sm font-semibold text-white">{v.title}</h3>
                          <p className="text-xs text-[#D5E1EC]">{v.detail}</p>
                          <p className="text-xs text-[#7FD4D7]">
                            Action recommandée : {v.recommendedAction}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => void openInspectDrawer(v.boutiqueId)}
                            className="min-h-[40px] px-3 py-1.5 rounded-xl border border-[#3E648B] bg-[#102438] hover:bg-[#2864A5] text-xs font-semibold text-white inline-flex items-center gap-1.5"
                          >
                            <Eye className="w-3.5 h-3.5 text-[#7FD4D7]" />
                            <span>Inspecter</span>
                          </button>
                          {targetMerchant && targetMerchant.status !== 'Suspendu' && (
                            <button
                              type="button"
                              disabled={isPending}
                              onClick={() => openStatusConfirmationModal(targetMerchant)}
                              className="min-h-[40px] px-3 py-1.5 rounded-xl border border-[#C34242] bg-[#4A1818] hover:bg-[#5E2020] text-xs font-semibold text-[#FAD4D4] inline-flex items-center gap-1.5"
                            >
                              <span>Suspendre</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Qualification & Note interne alerte */}
                      <div className="pt-3 border-t border-[#25476B] flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                        <select
                          value={draftStatus}
                          onChange={(e) =>
                            setAlertDraftStatusById((prev) => ({
                              ...prev,
                              [v.id]: e.target.value as AdminAlertStatus,
                            }))
                          }
                          className="min-h-[38px] px-2.5 py-1.5 text-xs rounded-xl border border-[#25476B] bg-[#102438] text-white"
                        >
                          {ALERT_STATUS_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              Statut : {opt.label}
                            </option>
                          ))}
                        </select>
                        <input
                          type="text"
                          value={draftNote}
                          onChange={(e) =>
                            setAlertDraftNoteById((prev) => ({ ...prev, [v.id]: e.target.value }))
                          }
                          placeholder="Note interne propriétaire (suivi vérification, décision...)"
                          className="flex-1 min-h-[38px] px-3 py-1.5 text-xs rounded-xl border border-[#25476B] bg-[#102438] text-white placeholder-[#9DB4CA]"
                        />
                        <button
                          type="button"
                          disabled={alertSavingId === v.id}
                          onClick={() => void handleSaveAlertDecision(v)}
                          className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#087E83] hover:bg-[#06696D] text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
                        >
                          {alertSavingId === v.id ? (
                            <>
                              <ValidationSpinner size="xs" />
                              <span>Enregistrement…</span>
                            </>
                          ) : (
                            <span>Enregistrer décision</span>
                          )}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* PAIEMENTS */}
        {tab === 'payments' && (
          <div className="space-y-5">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <h1 className="text-xl sm:text-2xl font-display font-bold text-white">
                  Historique &amp; Contrôle des paiements
                </h1>
                <p className="text-xs text-[#C6DAEE]">
                  Configurez vos deux numéros de réception Mobile Money BF, vérifiez les références,
                  filtrez par opérateur ou statut et confirmez chaque décision.
                </p>
              </div>
            </div>

            {onSavePaymentSettings && (
              <AdminPaymentSettingsPanel
                paymentSettings={paymentSettings}
                history={paymentSettingsHistory}
                loadError={paymentSettingsError}
                isCloudAdmin={isCloudAdmin}
                onSavePaymentSettings={onSavePaymentSettings}
              />
            )}

            <AdminPaymentRequestsPanel
              merchants={billingMerchants}
              boutiques={merchants}
              trials={billingTrials}
              paymentRequests={billingPaymentRequests}
              subscriptions={billingSubscriptions}
              plans={plansDraft}
              loading={billingLoading}
              error={billingError}
              serverNowMs={serverNowMs ?? Date.now()}
              isCloudAdmin={isCloudAdmin}
              {...billingActions}
            />

            {/* KPI Paiements */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="rounded-xl border border-[#218653] bg-[#134E32] p-4 space-y-1">
                <p className="text-xs text-[#D1FAE5]">Revenus confirmés (réels)</p>
                <p className="text-lg sm:text-xl font-mono font-bold tabular-nums text-white">
                  {formatFCFA(paymentTotals.confirmedRevenueFCFA)}
                </p>
                <p className="text-xs text-[#A7F3D0]">
                  {paymentTotals.confirmedCount} transaction(s) validée(s)
                </p>
              </div>
              <div className="rounded-xl border border-[#B7791F] bg-[#452809] p-4 space-y-1">
                <p className="text-xs text-[#F3C87D]">En attente de validation</p>
                <p className="text-lg sm:text-xl font-mono font-bold tabular-nums text-white">
                  {formatFCFA(paymentTotals.pendingAmountFCFA)}
                </p>
                <p className="text-xs text-[#F3C87D]">
                  {paymentTotals.pendingCount} demande(s) en attente
                </p>
              </div>
              <div className="rounded-xl border border-[#C34242] bg-[#4A1818] p-4 space-y-1">
                <p className="text-xs text-[#FAD4D4]">Refusés / Suspendus</p>
                <p className="text-lg sm:text-xl font-mono font-bold tabular-nums text-white">
                  {paymentTotals.refusedCount}
                </p>
                <p className="text-xs text-[#FAD4D4]">Exclus du revenu confirmé</p>
              </div>
              <div className="rounded-xl border border-[#25476B] bg-[#17324D] p-4 space-y-1">
                <p className="text-xs text-[#C6DAEE]">Affichés / Total</p>
                <p className="text-lg sm:text-xl font-mono font-bold tabular-nums text-white">
                  {filteredPayments.length} / {platformPayments.length}
                </p>
                <p className="text-xs text-[#9DB4CA] font-mono tabular-nums">
                  {formatFCFA(filteredPaymentTotals.confirmedRevenueFCFA)} confirmé(s) sur filtre
                </p>
              </div>
            </div>

            {paymentTotals.archivedExcludedCount > 0 && (
              <div className="rounded-xl border border-[#2864A5] bg-[#173A63] px-4 py-2.5 text-xs text-[#B8D6F4]">
                {paymentTotals.archivedExcludedCount} écriture(s) d’archive non confirmées sont
                strictement exclues du chiffre d’affaires réel de la plateforme.
              </div>
            )}

            {/* Filtres & recherche paiements */}
            <div className="rounded-xl border border-[#25476B] bg-[#17324D] p-3.5 grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="relative">
                <Search className="w-4 h-4 text-[#9DB4CA] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={paymentSearchTerm}
                  onChange={(e) => setPaymentSearchTerm(e.target.value)}
                  placeholder="Référence, boutique, gérant, date..."
                  className="w-full min-h-[40px] pl-9 pr-3 py-1.5 text-xs rounded-xl border border-[#25476B] bg-[#102438] text-white placeholder-[#9DB4CA] focus:outline-none focus:border-[#087E83]"
                />
              </div>
              <select
                aria-label="Filtrer par statut de paiement"
                value={paymentStatusFilter}
                onChange={(e) => setPaymentStatusFilter(e.target.value as PaymentStatusFilter)}
                className="w-full min-h-[40px] px-3 py-1.5 text-xs rounded-xl border border-[#25476B] bg-[#102438] text-white"
              >
                <option value="ALL">Tous les statuts</option>
                <option value="En attente">En attente</option>
                <option value="Confirmé">Confirmé</option>
                <option value="Refusé">Refusé</option>
                <option value="Suspendu">Suspendu</option>
              </select>
              <select
                aria-label="Filtrer par opérateur de paiement"
                value={paymentProviderFilter}
                onChange={(e) => setPaymentProviderFilter(e.target.value as PaymentProviderFilter)}
                className="w-full min-h-[40px] px-3 py-1.5 text-xs rounded-xl border border-[#25476B] bg-[#102438] text-white"
              >
                <option value="ALL">Tous les opérateurs</option>
                <option value="Orange Money">Orange Money</option>
                <option value="Moov Money">Moov Money</option>
                <option value="Agrégateur UEMOA">Agrégateur UEMOA</option>
              </select>
            </div>

            {paymentActionNotice && (
              <div className="rounded-xl border border-[#218653] bg-[#134E32] px-4 py-3 text-xs font-medium text-[#D1FAE5]">
                {paymentActionNotice}
              </div>
            )}
            {paymentActionError && (
              <div className="rounded-xl border border-[#C34242] bg-[#4A1818] px-4 py-3 text-xs font-medium text-[#FAD4D4]">
                {paymentActionError}
              </div>
            )}

            <div className="rounded-xl border border-[#25476B] bg-[#17324D] overflow-hidden">
              {filteredPayments.length === 0 ? (
                <p className="p-6 text-xs text-center text-[#C6DAEE]">
                  {platformPayments.length === 0
                    ? 'Aucun paiement enregistré sur Firestore pour le moment.'
                    : 'Aucun paiement ne correspond aux filtres sélectionnés.'}
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead>
                      <tr className="border-b border-[#25476B] bg-[#102438] text-[#7FD4D7] text-xs">
                        <th className="py-3 px-4 font-semibold">Date</th>
                        <th className="py-3 px-4 font-semibold">Boutique / Gérant</th>
                        <th className="py-3 px-4 font-semibold">Formule</th>
                        <th className="py-3 px-4 font-semibold">Opérateur</th>
                        <th className="py-3 px-4 font-semibold">Référence</th>
                        <th className="py-3 px-4 font-semibold">Statut</th>
                        <th className="py-3 px-4 text-right font-semibold">Montant</th>
                        <th className="py-3 px-4 text-right font-semibold">Décision</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#25476B]">
                      {filteredPayments.map((tx) => {
                        const isDup = duplicateReferences.has(tx.reference.trim().toUpperCase());
                        return (
                          <tr key={tx.id} className="hover:bg-[#1E4163]">
                            <td className="py-3 px-4 font-mono text-[#9DB4CA] whitespace-nowrap">
                              {tx.date}
                            </td>
                            <td className="py-3 px-4">
                              <p className="font-semibold text-white">{tx.boutiqueName}</p>
                              <p className="text-[11px] text-[#9DB4CA]">{tx.ownerName}</p>
                            </td>
                            <td className="py-3 px-4 text-[#D5E1EC]">{tx.planName}</td>
                            <td className="py-3 px-4 text-[#D5E1EC]">{tx.provider}</td>
                            <td className="py-3 px-4 font-mono">
                              <span className="text-[#D5E1EC]">{tx.reference}</span>
                              {isDup && (
                                <span className="ml-2 px-1.5 py-0.5 rounded bg-[#4A1818] border border-[#C34242] text-xs text-[#FAD4D4]">
                                  DOUBLON
                                </span>
                              )}
                            </td>
                            <td className="py-3 px-4">
                              <span
                                className="inline-flex items-center px-2 py-0.5 rounded font-semibold border border-[#25476B] bg-[#102438]"
                                style={{ color: paymentStatusColor(tx.status) }}
                              >
                                {tx.status}
                              </span>
                            </td>
                            <td className="py-3 px-4 text-right font-mono font-bold tabular-nums text-white whitespace-nowrap">
                              {formatFCFA(tx.amountFCFA)}
                            </td>
                            <td className="py-3 px-4 text-right">
                              {tx.status === 'En attente' ? (
                                <div className="inline-flex items-center gap-2">
                                  <button
                                    type="button"
                                    disabled={isPending}
                                    onClick={() =>
                                      setPaymentConfirmTarget({ tx, decision: 'approve' })
                                    }
                                    className="min-h-[36px] px-3 py-1.5 rounded-xl bg-[#218653] hover:bg-[#1B6E44] text-white font-semibold inline-flex items-center gap-1.5 disabled:opacity-65"
                                  >
                                    {isPendingKey(`payment-${tx.id}-approve`) ? (
                                      <>
                                        <ValidationSpinner size="xs" />
                                        <span>Validation…</span>
                                      </>
                                    ) : (
                                      <span>Valider</span>
                                    )}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isPending}
                                    onClick={() =>
                                      setPaymentConfirmTarget({ tx, decision: 'reject' })
                                    }
                                    className="min-h-[36px] px-3 py-1.5 rounded-xl border border-[#C34242] bg-[#4A1818] text-[#FAD4D4] font-semibold inline-flex items-center gap-1.5 disabled:opacity-65"
                                  >
                                    {isPendingKey(`payment-${tx.id}-reject`) ? (
                                      <>
                                        <ValidationSpinner size="xs" />
                                        <span>Refus…</span>
                                      </>
                                    ) : (
                                      <span>Refuser</span>
                                    )}
                                  </button>
                                </div>
                              ) : (
                                <span className="text-[#9DB4CA]">—</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* FORMULES & TARIFS */}
        {tab === 'plans' && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h1 className="text-xl sm:text-2xl font-display font-bold text-white">
                  Gestion des formules &amp; abonnements
                </h1>
                <p className="text-xs text-[#C6DAEE]">
                  Chaque modification est enregistrée automatiquement (sous 2 s) et diffusée en temps réel sur le site public, toutes les boutiques et les appareils APK.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={isPending || plansDraft.length >= MAX_PLATFORM_PLANS}
                  onClick={() => {
                    setAddPlanError(null);
                    setShowAddPlanForm((prev) => !prev);
                  }}
                  className="min-h-[42px] px-3.5 py-2 rounded-xl bg-[#087E83] hover:bg-[#06696D] disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <Plus className="w-4 h-4" />
                  <span>
                    Ajouter un tarif ({plansDraft.length}/{MAX_PLATFORM_PLANS})
                  </span>
                </button>
                <button
                  type="button"
                  disabled={isPending}
                  onClick={handleRestoreOfficialPlans}
                  className="min-h-[42px] px-3.5 py-2 rounded-xl border border-[#3E648B] bg-[#102438] hover:bg-[#1E4163] text-xs font-semibold text-[#7FD4D7]"
                >
                  Tarifs officiels
                </button>
                {plansDirty && (
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={handleResetPlansDraft}
                    className="min-h-[42px] px-3.5 py-2 rounded-xl border border-[#3E648B] bg-[#102438] hover:bg-[#1E4163] text-xs font-semibold text-[#D5E1EC]"
                  >
                    Annuler les modifications
                  </button>
                )}
                <button
                  type="button"
                  disabled={isPending || (!plansDirty && publicConfigExists !== false)}
                  onClick={() => setConfigConfirmKind('plans')}
                  className="min-h-[42px] px-4 py-2 rounded-xl bg-[#218653] hover:bg-[#1B6E44] disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-2"
                >
                  {isPendingKey('save-plans') ? (
                    <>
                      <ValidationSpinner size="xs" />
                      <span>Enregistrement…</span>
                    </>
                  ) : (
                    <span>
                      {publicConfigExists === false && !plansDirty
                        ? 'Publier les formules'
                        : 'Enregistrer les formules'}
                    </span>
                  )}
                </button>
              </div>
            </div>

            {isCloudAdmin && publicConfigExists === false && (
              <div className="rounded-xl border border-[#C68A1E] bg-[#3E2B0C] px-4 py-3 text-xs text-[#FDE68A]">
                Les tarifs publics ne sont pas encore enregistrés dans Firestore. Cliquez sur{' '}
                <strong className="font-bold text-white">Publier les formules</strong> pour
                initialiser <code className="font-mono">platformConfig/public</code> avec les
                formules affichées ci-dessous.
              </div>
            )}

            {showAddPlanForm && (
              <div className="rounded-xl border border-[#087E83] bg-[#17324D] p-5 space-y-4">
                <div className="flex items-start justify-between gap-3 border-b border-[#25476B] pb-3">
                  <div>
                    <h2 className="text-base font-display font-bold text-white">
                      Créer un nouveau tarif personnalisé
                    </h2>
                    <p className="text-xs text-[#C6DAEE]">
                      Définissez les prix, quotas et accès. Enregistrez ensuite pour synchroniser le
                      tableau de bord et le site public.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setShowAddPlanForm(false);
                      resetNewPlanForm();
                    }}
                    aria-label="Fermer le formulaire"
                    className="min-w-[36px] min-h-[36px] rounded-xl text-[#C6DAEE] hover:text-white flex items-center justify-center shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {addPlanError && (
                  <div className="rounded-xl border border-[#C34242] bg-[#4A1818] px-3.5 py-2.5 text-xs font-semibold text-[#FAD4D4]">
                    {addPlanError}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#7FD4D7] mb-1">
                      Nom de la formule *
                    </label>
                    <input
                      type="text"
                      value={newPlanDraft.name}
                      onChange={(e) => {
                        const name = e.target.value;
                        setNewPlanDraft((prev) => ({
                          ...prev,
                          name,
                          id: newPlanIdTouched ? prev.id : slugifyPlanId(name),
                        }));
                        setAddPlanError(null);
                      }}
                      placeholder="Ex: Grossiste Pro"
                      className="w-full min-h-[40px] px-3 py-1.5 text-xs rounded-xl border border-[#25476B] bg-[#102438] text-white placeholder-[#9DB4CA]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#7FD4D7] mb-1">
                      Identifiant unique (slug) *
                    </label>
                    <input
                      type="text"
                      value={newPlanDraft.id}
                      onChange={(e) => {
                        setNewPlanIdTouched(true);
                        setNewPlanDraft((prev) => ({
                          ...prev,
                          id: e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, ''),
                        }));
                        setAddPlanError(null);
                      }}
                      placeholder="grossiste-pro"
                      className="w-full min-h-[40px] px-3 py-1.5 text-xs font-mono rounded-xl border border-[#25476B] bg-[#102438] text-white placeholder-[#9DB4CA]"
                    />
                  </div>
                  <div className="sm:col-span-2 lg:col-span-1">
                    <label className="block text-xs font-semibold text-[#7FD4D7] mb-1">
                      Description courte
                    </label>
                    <input
                      type="text"
                      value={newPlanDraft.tagline}
                      onChange={(e) =>
                        setNewPlanDraft((prev) => ({ ...prev, tagline: e.target.value }))
                      }
                      placeholder="Pour les commerces multi-rayons"
                      className="w-full min-h-[40px] px-3 py-1.5 text-xs rounded-xl border border-[#25476B] bg-[#102438] text-white placeholder-[#9DB4CA]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#7FD4D7] mb-1">
                      Tarif (F CFA)
                    </label>
                    <input
                      type="number"
                      min={0}
                      step={500}
                      value={newPlanDraft.priceFCFA}
                      onChange={(e) =>
                        setNewPlanDraft((prev) => ({
                          ...prev,
                          priceFCFA: Math.max(0, Number(e.target.value) || 0),
                        }))
                      }
                      className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono tabular-nums rounded-xl border border-[#25476B] bg-[#102438] text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#7FD4D7] mb-1">
                      Durée (jours)
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={newPlanDraft.durationDays}
                      onChange={(e) =>
                        setNewPlanDraft((prev) => ({
                          ...prev,
                          durationDays: Math.max(1, Number(e.target.value) || 1),
                        }))
                      }
                      className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono tabular-nums rounded-xl border border-[#25476B] bg-[#102438] text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#7FD4D7] mb-1">
                      Max boutiques
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={newPlanDraft.maxBoutiques}
                      onChange={(e) =>
                        setNewPlanDraft((prev) => ({
                          ...prev,
                          maxBoutiques: Math.max(1, Number(e.target.value) || 1),
                        }))
                      }
                      className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono tabular-nums rounded-xl border border-[#25476B] bg-[#102438] text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#7FD4D7] mb-1">
                      Max produits
                    </label>
                    <input
                      type="number"
                      min={1}
                      step={10}
                      value={newPlanDraft.maxProducts}
                      onChange={(e) =>
                        setNewPlanDraft((prev) => ({
                          ...prev,
                          maxProducts: Math.max(1, Number(e.target.value) || 1),
                        }))
                      }
                      className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono tabular-nums rounded-xl border border-[#25476B] bg-[#102438] text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#7FD4D7] mb-1">
                      Quota IA / jour
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={newPlanDraft.aiDailyQuota}
                      onChange={(e) =>
                        setNewPlanDraft((prev) => ({
                          ...prev,
                          aiDailyQuota: Math.max(1, Number(e.target.value) || 1),
                        }))
                      }
                      className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono tabular-nums rounded-xl border border-[#25476B] bg-[#102438] text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#7FD4D7] mb-1">
                      Quota IA / mois
                    </label>
                    <input
                      type="number"
                      min={0}
                      step={10}
                      value={newPlanDraft.aiMonthlyQuota}
                      onChange={(e) =>
                        setNewPlanDraft((prev) => ({
                          ...prev,
                          aiMonthlyQuota: Math.max(0, Number(e.target.value) || 0),
                        }))
                      }
                      className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono tabular-nums rounded-xl border border-[#25476B] bg-[#102438] text-white"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#7FD4D7] mb-1">
                      Ventes max / jour (0 = illimité)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={newPlanDraft.maxDailySales}
                      onChange={(e) =>
                        setNewPlanDraft((prev) => ({
                          ...prev,
                          maxDailySales: Math.max(0, Number(e.target.value) || 0),
                        }))
                      }
                      className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono tabular-nums rounded-xl border border-[#25476B] bg-[#102438] text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#7FD4D7] mb-1">
                      Libellé niveau IA
                    </label>
                    <input
                      type="text"
                      value={newPlanDraft.aiTier}
                      onChange={(e) =>
                        setNewPlanDraft((prev) => ({ ...prev, aiTier: e.target.value }))
                      }
                      className="w-full min-h-[40px] px-3 py-1.5 text-xs rounded-xl border border-[#25476B] bg-[#102438] text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#7FD4D7] mb-1">
                      Première fonctionnalité (optionnel)
                    </label>
                    <input
                      type="text"
                      value={newPlanDraft.initialFeature}
                      onChange={(e) =>
                        setNewPlanDraft((prev) => ({ ...prev, initialFeature: e.target.value }))
                      }
                      placeholder="Ex: Support prioritaire 6j/7"
                      className="w-full min-h-[40px] px-3 py-1.5 text-xs rounded-xl border border-[#25476B] bg-[#102438] text-white placeholder-[#9DB4CA]"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#25476B]">
                  <div className="flex flex-wrap items-center gap-4 text-xs text-[#D5E1EC]">
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={newPlanDraft.dashboardAccess}
                        onChange={(e) =>
                          setNewPlanDraft((prev) => ({
                            ...prev,
                            dashboardAccess: e.target.checked,
                          }))
                        }
                        className="w-4 h-4 accent-[#087E83]"
                      />
                      <span>Accès tableau de bord autorisé</span>
                    </label>
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={newPlanDraft.highlighted}
                        onChange={(e) =>
                          setNewPlanDraft((prev) => ({ ...prev, highlighted: e.target.checked }))
                        }
                        className="w-4 h-4 accent-[#087E83]"
                      />
                      <span>Formule recommandée</span>
                    </label>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setShowAddPlanForm(false);
                        resetNewPlanForm();
                      }}
                      className="min-h-[40px] px-3.5 py-2 rounded-xl border border-[#3E648B] bg-[#102438] text-xs font-semibold text-[#D5E1EC]"
                    >
                      Annuler
                    </button>
                    <button
                      type="button"
                      onClick={handleAddCustomPlan}
                      className="min-h-[40px] px-4 py-2 rounded-xl bg-[#087E83] hover:bg-[#06696D] text-white text-xs font-bold inline-flex items-center gap-1.5"
                    >
                      <Plus className="w-4 h-4" />
                      <span>Ajouter ce tarif</span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {plansSavedNotice && (
              <div className="rounded-xl border border-[#218653] bg-[#134E32] px-4 py-3 text-xs font-semibold text-[#D1FAE5]">
                {plansSavedNotice}
              </div>
            )}
            {plansSaveError && (
              <div className="rounded-xl border border-[#C34242] bg-[#4A1818] px-4 py-3 text-xs font-semibold text-[#FAD4D4]">
                {plansSaveError}
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {plansDraft.map((p) => (
                <div
                  key={p.id}
                  className="rounded-xl border border-[#25476B] bg-[#17324D] p-5 space-y-4"
                >
                  <div className="flex items-end justify-between gap-2 pb-3 border-b border-[#25476B]">
                    <div className="min-w-0 flex-1">
                      <label className="block text-[11px] font-semibold text-[#7FD4D7] mb-1">
                        Nom de la formule ({p.id})
                        {!isBuiltInPlanId(p.id) && ' · personnalisée'}
                      </label>
                      <input
                        type="text"
                        value={p.name}
                        onChange={(e) => updatePlanDraftField(p.id, { name: e.target.value })}
                        className="w-full min-h-[40px] px-3 py-1.5 text-sm font-display font-bold rounded-xl border border-[#25476B] bg-[#102438] text-white"
                      />
                    </div>
                    {!isBuiltInPlanId(p.id) && (
                      <button
                        type="button"
                        onClick={() => handleDeleteCustomPlan(p.id)}
                        aria-label={`Supprimer la formule ${p.name}`}
                        title="Supprimer ce tarif personnalisé"
                        className="min-h-[40px] min-w-[40px] rounded-xl border border-[#C34242] bg-[#4A1818] hover:bg-[#5E1F1F] text-[#FAD4D4] flex items-center justify-center shrink-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#7FD4D7] mb-1">
                      Description courte (tagline)
                    </label>
                    <input
                      type="text"
                      value={p.tagline}
                      onChange={(e) => updatePlanDraftField(p.id, { tagline: e.target.value })}
                      className="w-full min-h-[40px] px-3 py-1.5 text-xs rounded-xl border border-[#25476B] bg-[#102438] text-white"
                    />
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-[#7FD4D7] mb-1">
                        Tarif (F CFA)
                      </label>
                      <input
                        type="number"
                        min={0}
                        step={500}
                        value={p.priceFCFA}
                        onChange={(e) =>
                          updatePlanDraftField(p.id, {
                            priceFCFA: Math.max(0, Number(e.target.value) || 0),
                          })
                        }
                        className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono tabular-nums rounded-xl border border-[#25476B] bg-[#102438] text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#7FD4D7] mb-1">
                        Durée (jours)
                      </label>
                      <input
                        type="number"
                        min={1}
                        value={p.durationDays}
                        onChange={(e) =>
                          updatePlanDraftField(p.id, {
                            durationDays: Math.max(1, Number(e.target.value) || 1),
                          })
                        }
                        className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono tabular-nums rounded-xl border border-[#25476B] bg-[#102438] text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#7FD4D7] mb-1">
                        Max boutiques
                      </label>
                      <input
                        type="number"
                        min={1}
                        value={p.maxBoutiques}
                        onChange={(e) =>
                          updatePlanDraftField(p.id, {
                            maxBoutiques: Math.max(1, Number(e.target.value) || 1),
                          })
                        }
                        className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono tabular-nums rounded-xl border border-[#25476B] bg-[#102438] text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#7FD4D7] mb-1">
                        Max produits
                      </label>
                      <input
                        type="number"
                        min={1}
                        step={10}
                        value={p.maxProducts}
                        onChange={(e) =>
                          updatePlanDraftField(p.id, {
                            maxProducts: Math.max(1, Number(e.target.value) || 1),
                          })
                        }
                        className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono tabular-nums rounded-xl border border-[#25476B] bg-[#102438] text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#7FD4D7] mb-1">
                        Quota IA / jour
                      </label>
                      <input
                        type="number"
                        min={1}
                        step={5}
                        value={p.aiDailyQuota ?? DEFAULT_DAILY_AI_QUOTAS[p.id] ?? 15}
                        onChange={(e) =>
                          updatePlanDraftField(p.id, {
                            aiDailyQuota: Math.max(1, Number(e.target.value) || 1),
                          })
                        }
                        className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono tabular-nums rounded-xl border border-[#25476B] bg-[#102438] text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#7FD4D7] mb-1">
                        Quota IA / mois
                      </label>
                      <input
                        type="number"
                        min={0}
                        step={10}
                        value={p.aiMonthlyQuota}
                        onChange={(e) =>
                          updatePlanDraftField(p.id, {
                            aiMonthlyQuota: Math.max(0, Number(e.target.value) || 0),
                          })
                        }
                        className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono tabular-nums rounded-xl border border-[#25476B] bg-[#102438] text-white"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-[#7FD4D7] mb-1">
                        Ventes max / jour (0 = illimité)
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={p.maxDailySales ?? 0}
                        onChange={(e) => {
                          const val = Math.max(0, Number(e.target.value) || 0);
                          updatePlanDraftField(p.id, {
                            maxDailySales: val > 0 ? val : undefined,
                          });
                        }}
                        className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono tabular-nums rounded-xl border border-[#25476B] bg-[#102438] text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#7FD4D7] mb-1">
                        Libellé niveau IA
                      </label>
                      <input
                        type="text"
                        value={p.aiTier}
                        onChange={(e) => updatePlanDraftField(p.id, { aiTier: e.target.value })}
                        className="w-full min-h-[40px] px-3 py-1.5 text-xs rounded-xl border border-[#25476B] bg-[#102438] text-white"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-4 text-xs text-[#D5E1EC]">
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={p.dashboardAccess}
                        onChange={(e) =>
                          updatePlanDraftField(p.id, { dashboardAccess: e.target.checked })
                        }
                        className="w-4 h-4 accent-[#087E83]"
                      />
                      <span>Accès tableau de bord autorisé</span>
                    </label>
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(p.highlighted)}
                        onChange={(e) =>
                          updatePlanDraftField(p.id, { highlighted: e.target.checked })
                        }
                        className="w-4 h-4 accent-[#087E83]"
                      />
                      <span>Formule recommandée (mise en avant)</span>
                    </label>
                  </div>

                  {/* Fonctionnalités incluses */}
                  <div className="pt-3 border-t border-[#25476B] space-y-2.5">
                    <p className="text-xs font-semibold text-[#7FD4D7]">
                      Fonctionnalités affichées ({p.features.length})
                    </p>
                    <div className="space-y-2">
                      {p.features.map((feat, idx) => (
                        <div key={`${p.id}-feat-${idx}`} className="flex items-center gap-2">
                          <input
                            type="text"
                            value={feat}
                            onChange={(e) => updatePlanFeatureAt(p.id, idx, e.target.value)}
                            className="flex-1 min-h-[38px] px-3 py-1.5 text-xs rounded-xl border border-[#25476B] bg-[#102438] text-white"
                          />
                          <button
                            type="button"
                            onClick={() => removePlanFeature(p.id, idx)}
                            aria-label="Supprimer la fonctionnalité"
                            className="min-h-[38px] min-w-[38px] rounded-xl border border-[#C34242] bg-[#4A1818] text-[#FAD4D4] flex items-center justify-center shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={newFeatureByPlan[p.id] ?? ''}
                        onChange={(e) =>
                          setNewFeatureByPlan((prev) => ({ ...prev, [p.id]: e.target.value }))
                        }
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            addPlanFeature(p.id);
                          }
                        }}
                        placeholder="Ajouter une fonctionnalité à cette formule..."
                        className="flex-1 min-h-[38px] px-3 py-1.5 text-xs rounded-xl border border-[#25476B] bg-[#102438] text-white placeholder-[#9DB4CA]"
                      />
                      <button
                        type="button"
                        onClick={() => addPlanFeature(p.id)}
                        className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#087E83] hover:bg-[#06696D] text-white text-xs font-semibold inline-flex items-center gap-1 shrink-0"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Ajouter</span>
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* PLATEFORME, SÉCURITÉ & CAPACITÉS IAM */}
        {tab === 'settings' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <section className="lg:col-span-6 rounded-xl border border-[#25476B] bg-[#17324D] p-6 space-y-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-display font-bold text-white">
                  Paramètres généraux &amp; Diffusion APK
                </h2>
                {savedNotice && (
                  <span className="text-xs font-semibold text-[#72D6A3] inline-flex items-center gap-1">
                    <Check className="w-4 h-4" />
                    <span>{savedNotice}</span>
                  </span>
                )}
              </div>

              {publishError && (
                <div className="rounded-xl border border-[#C34242] bg-[#4A1818] px-3.5 py-2.5 text-xs text-[#FAD4D4]">
                  {publishError}
                </div>
              )}

              <div
                className="p-3.5 rounded-xl border text-xs space-y-1"
                style={{
                  backgroundColor: isLiveAlertActive ? '#134E32' : '#102438',
                  borderColor: isLiveAlertActive ? '#218653' : '#25476B',
                }}
              >
                <p
                  className="font-semibold"
                  style={{ color: isLiveAlertActive ? '#72D6A3' : '#7FD4D7' }}
                >
                  {isLiveAlertActive
                    ? `Diffusion en ligne ACTIVE : v${liveAppRelease?.latestAppVersion}`
                    : 'Diffusion APK inactive'}
                </p>
                <p className="text-[#D5E1EC]">
                  {liveAppRelease
                    ? `Version Cloud : v${liveAppRelease.latestAppVersion}${liveSafeUrl ? ` · ${liveSafeUrl.slice(0, 46)}…` : ''}`
                    : 'Aucune mise à jour enregistrée.'}
                </p>
              </div>

              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-[#7FD4D7] mb-1.5">
                    Modèle IA par défaut
                  </label>
                  <select
                    value={settingsForm.selectedModel}
                    onChange={(e) => updateSettingsField({ selectedModel: e.target.value })}
                    className="w-full min-h-[42px] px-3 py-2 text-sm rounded-xl border border-[#25476B] bg-[#102438] text-white"
                  >
                    {settingsForm.selectedModel &&
                      settingsForm.selectedModel !==
                        'gemini-2.5-flash (Recommandé · Économique — Phase 5)' &&
                      settingsForm.selectedModel !==
                        'gemini-2.5-pro (Analyse commerciale avancée — Phase 5)' && (
                        <option value={settingsForm.selectedModel}>
                          {settingsForm.selectedModel}
                        </option>
                      )}
                    <option value="gemini-2.5-flash (Recommandé · Économique — Phase 5)">
                      gemini-2.5-flash (Recommandé)
                    </option>
                    <option value="gemini-2.5-pro (Analyse commerciale avancée — Phase 5)">
                      gemini-2.5-pro (Analyse avancée)
                    </option>
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="platform-retention-months"
                      className="block text-xs font-semibold text-[#7FD4D7] mb-1.5"
                    >
                      Rétention données (mois)
                    </label>
                    <input
                      id="platform-retention-months"
                      type="number"
                      min={1}
                      max={120}
                      value={settingsForm.retentionMonths}
                      onChange={(e) =>
                        updateSettingsField({
                          retentionMonths: Math.min(120, Math.max(1, Number(e.target.value) || 1)),
                        })
                      }
                      className="w-full min-h-[42px] px-3 py-2 text-sm font-mono tabular-nums rounded-xl border border-[#25476B] bg-[#102438] text-white"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="platform-max-sessions"
                      className="block text-xs font-semibold text-[#7FD4D7] mb-1.5"
                    >
                      Sessions simultanées max
                    </label>
                    <input
                      id="platform-max-sessions"
                      type="number"
                      min={1}
                      max={20}
                      value={settingsForm.maxSimultaneousSessions}
                      onChange={(e) =>
                        updateSettingsField({
                          maxSimultaneousSessions: Math.min(
                            20,
                            Math.max(1, Number(e.target.value) || 1),
                          ),
                        })
                      }
                      className="w-full min-h-[42px] px-3 py-2 text-sm font-mono tabular-nums rounded-xl border border-[#25476B] bg-[#102438] text-white"
                    />
                  </div>
                </div>

                <div className="rounded-xl border border-[#25476B] bg-[#102438] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-0.5 text-xs">
                    <p className="font-semibold text-[#7FD4D7]">
                      Numéros Orange Money BF &amp; Moov Money BF
                    </p>
                    <p className="text-[#C6DAEE]">
                      Gérés dans la section centralisée « Configuration des paiements » (validation
                      de format, activation et historique).
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setTab('payments')}
                    className="min-h-[38px] px-3 py-1.5 rounded-xl border border-[#087E83] bg-[#0B4D50] hover:bg-[#087E83] text-xs font-semibold text-white shrink-0 transition-colors"
                  >
                    Configurer les numéros →
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#7FD4D7] mb-1.5">
                      Version publiée (Web / APK)
                    </label>
                    <input
                      type="text"
                      value={settingsForm.latestAppVersion ?? APP_VERSION}
                      onChange={(e) => updateSettingsField({ latestAppVersion: e.target.value })}
                      placeholder={suggestNextPatchVersion(APP_VERSION)}
                      className="w-full min-h-[42px] px-3 py-2 text-sm font-mono rounded-xl border border-[#25476B] bg-[#102438] text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#7FD4D7] mb-1.5">
                      Lien APK HTTPS direct (optionnel)
                    </label>
                    <input
                      type="url"
                      value={settingsForm.apkDownloadUrl ?? ''}
                      onChange={(e) => updateSettingsField({ apkDownloadUrl: e.target.value })}
                      placeholder="Laisser vide pour mise à jour auto Web/PWA"
                      className="w-full min-h-[42px] px-3 py-2 text-sm rounded-xl border border-[#25476B] bg-[#102438] text-white"
                    />
                  </div>
                </div>
                <p className="text-[11px] leading-relaxed text-[#9DB3C7]">
                  Laissez le lien vide pour actualiser automatiquement les commerçants sur la page publique (sans perte de données ni réinscription). Les liens d&apos;espace développeur (AI Studio, aperçu dev, console Cloud, code source GitHub) sont automatiquement bloqués.
                </p>

                <div>
                  <label className="block text-xs font-semibold text-[#7FD4D7] mb-1.5">
                    Notes de version
                  </label>
                  <input
                    type="text"
                    value={settingsForm.releaseNotes ?? ''}
                    onChange={(e) => updateSettingsField({ releaseNotes: e.target.value })}
                    placeholder="Ex. Sécurité renforcée, rapports PDF optimisés"
                    className="w-full min-h-[42px] px-3 py-2 text-sm rounded-xl border border-[#25476B] bg-[#102438] text-white"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {formDirty && (
                    <button
                      type="button"
                      disabled={publishingConfig || isPending}
                      onClick={handleResetSettingsDraft}
                      className="min-h-[44px] px-4 py-2.5 rounded-xl border border-[#3E648B] bg-[#102438] hover:bg-[#1E4163] text-xs font-semibold text-[#D5E1EC]"
                    >
                      Réinitialiser
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={publishingConfig || isPending}
                    onClick={() => setConfigConfirmKind('settings')}
                    className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-[#087E83] hover:bg-[#06696D] text-white text-xs font-bold inline-flex items-center justify-center gap-2 disabled:opacity-65"
                  >
                    {publishingConfig ? (
                      <>
                        <ValidationSpinner size="sm" />
                        <span>Vérification &amp; publication…</span>
                      </>
                    ) : (
                      <span>Enregistrer &amp; publier les paramètres</span>
                    )}
                  </button>
                </div>
              </div>
            </section>

            {/* Sécurité Propriétaire, Mode Sans IAM & Journal Sécurité */}
            <section className="lg:col-span-6 space-y-5">
              {/* Carte Mode Sans IAM & Limites documentées */}
              <div className="rounded-xl border border-[#2864A5] bg-[#17324D] p-6 space-y-3">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-[#72D6A3]" />
                  <h2 className="text-base font-display font-bold text-white">
                    Posture de sécurité serveur (Mode sans modification IAM)
                  </h2>
                </div>
                <p className="text-xs text-[#D5E1EC]">
                  Les contrôles d’identité, de rôle propriétaire, de session 2ᵉ facteur HMAC et
                  les règles Firestore fonctionnent sans activer de facturation ni modifier les
                  rôles IAM Cloud.
                </p>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-lg bg-[#102438] border border-[#25476B] p-2.5">
                    <p className="text-[#72D6A3] font-semibold">Vérification ID Token</p>
                    <p className="text-[#D5E1EC]">
                      {iamCapabilities?.idTokenVerificationEnabled !== false
                        ? 'Active (RSA + emailVerified)'
                        : 'Inactive'}
                    </p>
                  </div>
                  <div className="rounded-lg bg-[#102438] border border-[#25476B] p-2.5">
                    <p className="text-[#F3C87D] font-semibold">Révocation Firebase / Claims</p>
                    <p className="text-[#D5E1EC]">
                      {iamCapabilities?.revocationCheckEnabled
                        ? 'Active'
                        : 'En attente d’autorisation IAM'}
                    </p>
                  </div>
                  {iamCapabilities?.diagnostics && (
                    <>
                      <div className="rounded-lg bg-[#102438] border border-[#25476B] p-2.5">
                        <p className="text-[#7FD4D7] font-semibold">SDK &amp; Configuration serveur</p>
                        <p className="text-[#D5E1EC]">
                          {iamCapabilities.diagnostics.firebaseConfigLoaded &&
                          iamCapabilities.diagnostics.firebaseAdminInitialized
                            ? 'Firebase Admin initialisé'
                            : 'Configuration incomplète'}
                        </p>
                      </div>
                      <div className="rounded-lg bg-[#102438] border border-[#25476B] p-2.5">
                        <p className="text-[#72D6A3] font-semibold">Session Admin unique</p>
                        <p className="text-[#D5E1EC]">
                          Active ({iamCapabilities.diagnostics.inactivityTimeoutMinutes} min inactivité /{' '}
                          {iamCapabilities.diagnostics.maxSessionMinutes} min max)
                        </p>
                      </div>
                    </>
                  )}
                </div>
                <div className="space-y-1.5 text-xs text-[#C6DAEE]">
                  <p className="font-semibold text-[#7FD4D7]">
                    Limites connues sans permissions IAM :
                  </p>
                  <ul className="list-disc pl-4 space-y-1">
                    {(
                      iamCapabilities?.limitations ?? [
                        'verifyIdToken(token) sans verifyIdToken(token, true) : pas de vérification de révocation temps réel Firebase Auth.',
                        'Écriture des Custom Claims serveur inactive tant que les rôles IAM ne sont pas accordés.',
                        'Accès Firestore via REST soumis aux règles firestore.rules avec le jeton du propriétaire.',
                      ]
                    ).map((lim, idx) => (
                      <li key={idx}>{lim}</li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="rounded-xl border border-[#25476B] bg-[#17324D] p-6 space-y-4">
                <div className="flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-[#7FD4D7]" />
                  <h2 className="text-base font-display font-bold text-white">
                    Code Maître Admin (2ᵉ Facteur)
                  </h2>
                </div>

                {passcodeSource === 'env' ? (
                  <p className="text-xs text-[#D5E1EC] bg-[#102438] border border-[#25476B] rounded-xl p-3.5">
                    Le Code Maître est actuellement protégé via la variable serveur{' '}
                    <span className="font-mono text-[#7FD4D7]">ADMIN_MASTER_PASSCODE</span>.
                    Modifiez-la dans vos Secrets serveur pour le changer.
                  </p>
                ) : (
                  <form
                    onSubmit={(e) => void handleChangeMasterPasscodeSubmit(e)}
                    className="space-y-3"
                  >
                    {passcodeError && (
                      <p className="text-xs text-[#FAD4D4] bg-[#4A1818] border border-[#C34242] rounded-xl px-3 py-2">
                        {passcodeError}
                      </p>
                    )}
                    {passcodeNotice && (
                      <p className="text-xs text-[#D1FAE5] bg-[#134E32] border border-[#218653] rounded-xl px-3 py-2">
                        {passcodeNotice}
                      </p>
                    )}
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={currentPasscodeInput}
                      onChange={(e) => setCurrentPasscodeInput(e.target.value)}
                      placeholder="Code Maître actuel"
                      className="w-full min-h-[42px] px-3 py-2 text-sm rounded-xl border border-[#25476B] bg-[#102438] text-white"
                    />
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={newPasscodeInput}
                      onChange={(e) => setNewPasscodeInput(e.target.value)}
                      placeholder="Nouveau Code Maître (min. 8 caractères)"
                      className="w-full min-h-[42px] px-3 py-2 text-sm rounded-xl border border-[#25476B] bg-[#102438] text-white"
                    />
                    <button
                      type="submit"
                      disabled={isPending}
                      className="min-h-[42px] px-4 py-2 rounded-xl border border-[#3E648B] bg-[#102438] hover:bg-[#2864A5] text-xs font-semibold text-white inline-flex items-center gap-2"
                    >
                      {isPendingKey('change-master-code') ? (
                        <>
                          <ValidationSpinner size="xs" />
                          <span>Mise à jour…</span>
                        </>
                      ) : (
                        <span>Modifier le Code Maître</span>
                      )}
                    </button>
                  </form>
                )}
              </div>

              <div className="rounded-xl border border-[#25476B] bg-[#17324D] p-6 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-display font-bold text-white">
                    Journal de sécurité serveur ({securityEvents.length})
                  </h2>
                  <button
                    type="button"
                    onClick={() => void loadSecurityLog()}
                    className="text-xs text-[#7FD4D7] hover:underline inline-flex items-center gap-1"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Actualiser</span>
                  </button>
                </div>

                {securityEvents.length === 0 ? (
                  <p className="text-xs text-[#C6DAEE]">
                    Aucun événement enregistré sur cette instance.
                  </p>
                ) : (
                  <ul className="divide-y divide-[#25476B] max-h-64 overflow-y-auto">
                    {securityEvents.map((ev) => (
                      <li key={ev.id} className="py-2.5 text-xs space-y-0.5">
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className="font-mono font-bold"
                            style={{
                              color:
                                ev.severity === 'critical'
                                  ? '#FAD4D4'
                                  : ev.severity === 'warning'
                                    ? '#F3C87D'
                                    : '#72D6A3',
                            }}
                          >
                            {ev.type}
                          </span>
                          <span className="font-mono text-xs text-[#9DB4CA]">
                            {ev.timestamp.replace('T', ' ').slice(0, 19)}
                          </span>
                        </div>
                        <p className="text-[#D5E1EC]">{ev.detail}</p>
                        <p className="text-xs font-mono text-[#9DB4CA]">Compte : {ev.actorEmail}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
          </div>
        )}

        {tab === 'remote_config' && remoteControlState && remoteControlActions && (
          <AdminGlobalConfigPanel
            state={remoteControlState}
            merchants={merchants}
            preselectedBoutiqueId={remotePreselectedBoutiqueId}
            onSaveGlobalConfig={remoteControlActions.onSaveGlobalConfig}
            onSaveBoutiqueOverride={remoteControlActions.onSaveBoutiqueOverride}
          />
        )}

        {tab === 'devices' && remoteControlState && remoteControlActions && (
          <AdminDevicesPanel
            devices={remoteControlState.devices}
            onRevokeOrRestoreDevice={remoteControlActions.onRevokeOrRestoreDevice}
          />
        )}

        {tab === 'commands' && remoteControlState && remoteControlActions && (
          <AdminRemoteCommandsPanel
            commands={remoteControlState.commands}
            merchants={merchants}
            devices={remoteControlState.devices}
            preselectedBoutiqueId={remotePreselectedBoutiqueId}
            onSendCommand={remoteControlActions.onSendCommand}
            onUpdateCommandStatus={remoteControlActions.onUpdateCommandStatus}
          />
        )}

        {tab === 'apk_shops' && adminSessionToken && (
          <ApkShopsAdminSection
            adminSessionToken={adminSessionToken}
            plans={plans}
            refreshNonce={apkRefreshNonce}
            onSessionInvalidated={onSessionInvalidated}
            onPendingCountChange={setApkPendingCount}
            onShopsSynced={(syncedShops, stats) => {
              setApkShopsOverview(syncedShops);
              setApkPendingCount(stats.pendingPaymentsCount + stats.pending);
            }}
          />
        )}
      </main>

      {/* MODALE DE CONFIRMATION SUSPENSION / RÉACTIVATION AVEC MOTIF OBLIGATOIRE */}
      {statusConfirmTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ backgroundColor: 'rgba(16, 36, 56, 0.84)' }}
        >
          <form
            onSubmit={(e) => void handleConfirmStatusChange(e)}
            className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-2xl border border-[#25476B] bg-[#17324D] p-5 sm:p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-display font-bold text-white">
                  {statusConfirmTarget.status === 'Suspendu'
                    ? 'Confirmer la réactivation'
                    : 'Confirmer la suspension'}
                </h2>
                <p className="text-xs text-[#C6DAEE]">
                  Boutique : <strong className="text-white">{statusConfirmTarget.boutiqueName}</strong>{' '}
                  ({statusConfirmTarget.boutiqueId})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setStatusConfirmTarget(null)}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-[#C6DAEE] hover:text-white shrink-0"
                aria-label="Annuler"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="rounded-xl border border-[#218653] bg-[#134E32] p-3 text-xs text-[#D1FAE5]">
              Protection des données : toutes les données marchandes (produits, ventes, clients,
              historique) sont conservées sans aucune suppression.
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-[#7FD4D7]">
                Motif administratif obligatoire (min. 5 caractères)
              </label>
              <textarea
                rows={3}
                required
                minLength={5}
                value={statusReasonInput}
                onChange={(e) => setStatusReasonInput(e.target.value)}
                placeholder={
                  statusConfirmTarget.status === 'Suspendu'
                    ? 'Ex. Régularisation paiement vérifiée le...'
                    : 'Ex. Abonnement expiré ou suspicion doublon référence Mobile Money...'
                }
                className="w-full px-3 py-2 text-xs rounded-xl border border-[#25476B] bg-[#102438] text-white placeholder-[#9DB4CA] focus:outline-none focus:border-[#087E83]"
              />
              {statusReasonError && (
                <p className="text-xs text-[#FAD4D4]">{statusReasonError}</p>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setStatusConfirmTarget(null)}
                className="min-h-[40px] px-4 py-2 rounded-xl border border-[#3E648B] bg-[#102438] text-xs font-semibold text-[#D5E1EC]"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={isPending}
                className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold text-white inline-flex items-center gap-1.5 disabled:opacity-60"
                style={{
                  backgroundColor:
                    statusConfirmTarget.status === 'Suspendu' ? '#218653' : '#C34242',
                }}
              >
                {isPendingKey(`merchant-status-${statusConfirmTarget.id}`) && (
                  <ValidationSpinner size="xs" />
                )}
                <span>
                  {statusConfirmTarget.status === 'Suspendu'
                    ? 'Confirmer la réactivation'
                    : 'Confirmer la suspension'}
                </span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODALE DE CONFIRMATION PAIEMENT (VALIDATION OU REFUS) */}
      {paymentConfirmTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ backgroundColor: 'rgba(16, 36, 56, 0.84)' }}
        >
          <div className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-2xl border border-[#25476B] bg-[#17324D] p-5 sm:p-6 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-display font-bold text-white">
                  {paymentConfirmTarget.decision === 'approve'
                    ? 'Confirmer la validation du paiement'
                    : 'Confirmer le refus du paiement'}
                </h2>
                <p className="text-xs text-[#C6DAEE]">
                  Boutique :{' '}
                  <strong className="text-white">{paymentConfirmTarget.tx.boutiqueName}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPaymentConfirmTarget(null)}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-[#C6DAEE] hover:text-white shrink-0"
                aria-label="Fermer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="rounded-xl border border-[#25476B] bg-[#102438] p-3.5 text-xs space-y-1">
              <p className="text-[#D5E1EC]">
                Référence :{' '}
                <strong className="font-mono text-white">{paymentConfirmTarget.tx.reference}</strong>
              </p>
              <p className="text-[#D5E1EC]">
                Opérateur : <strong className="text-white">{paymentConfirmTarget.tx.provider}</strong>
              </p>
              <p className="text-[#D5E1EC]">
                Formule : <strong className="text-white">{paymentConfirmTarget.tx.planName}</strong>
              </p>
              <p className="text-[#72D6A3] font-mono font-bold tabular-nums">
                Montant : {formatFCFA(paymentConfirmTarget.tx.amountFCFA)}
              </p>
            </div>

            <p className="text-xs text-[#C6DAEE]">
              {paymentConfirmTarget.decision === 'approve'
                ? 'La validation activera automatiquement l’abonnement de cette boutique et enregistrera une trace dans le journal d’audit.'
                : 'Le refus passera cette demande en statut « Refusé » sans activer l’abonnement et sera journalisé.'}
            </p>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPaymentConfirmTarget(null)}
                className="min-h-[40px] px-4 py-2 rounded-xl border border-[#3E648B] bg-[#102438] text-xs font-semibold text-[#D5E1EC]"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={isPending}
                onClick={() => {
                  const target = paymentConfirmTarget;
                  setPaymentConfirmTarget(null);
                  if (target) {
                    void handlePaymentDecision(target.tx, target.decision);
                  }
                }}
                className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold text-white"
                style={{
                  backgroundColor:
                    paymentConfirmTarget.decision === 'approve' ? '#218653' : '#C34242',
                }}
              >
                {paymentConfirmTarget.decision === 'approve'
                  ? 'Valider et activer'
                  : 'Confirmer le refus'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODALE DE CONFIRMATION SAUVEGARDE FORMULES OU PARAMÈTRES GÉNÉRAUX */}
      {configConfirmKind && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ backgroundColor: 'rgba(16, 36, 56, 0.84)' }}
        >
          <div className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-2xl border border-[#25476B] bg-[#17324D] p-5 sm:p-6 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-display font-bold text-white">
                  {configConfirmKind === 'plans'
                    ? 'Confirmer l’enregistrement des formules'
                    : 'Confirmer la publication des paramètres'}
                </h2>
                <p className="text-xs text-[#C6DAEE]">
                  Ces modifications seront immédiatement appliquées et journalisées sur Firestore.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setConfigConfirmKind(null)}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-[#C6DAEE] hover:text-white shrink-0"
                aria-label="Fermer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {configConfirmKind === 'plans' ? (
              <div className="rounded-xl border border-[#25476B] bg-[#102438] p-3.5 text-xs space-y-1.5 max-h-48 overflow-y-auto">
                {sanitizedPlansDraft.map((pl) => (
                  <p key={pl.id} className="text-[#D5E1EC] font-mono">
                    • {pl.name} : {formatFCFA(pl.priceFCFA)} / {formatPlanDurationLabel(pl.durationDays)} ({pl.durationDays}j) ·{' '}
                    {pl.maxBoutiques} btq · {pl.maxProducts} prod · IA {pl.aiDailyQuota}/j
                  </p>
                ))}
              </div>
            ) : (
              <div className="rounded-xl border border-[#25476B] bg-[#102438] p-3.5 text-xs space-y-1">
                <p className="text-[#D5E1EC]">
                  Modèle IA : <strong className="text-white">{settingsForm.selectedModel}</strong>
                </p>
                <p className="text-[#D5E1EC]">
                  Rétention :{' '}
                  <strong className="font-mono text-white">
                    {settingsForm.retentionMonths} mois
                  </strong>{' '}
                  · Sessions max :{' '}
                  <strong className="font-mono text-white">
                    {settingsForm.maxSimultaneousSessions}
                  </strong>
                </p>
                <p className="text-[#D5E1EC] font-mono">
                  Orange Money BF : {paymentSettings?.orangeMoney.number || 'Non configuré'} · Moov
                  Money BF : {paymentSettings?.moovMoney.number || 'Non configuré'}
                </p>
                <p className="text-[#D5E1EC] font-mono">
                  APK : v{settingsForm.latestAppVersion || APP_VERSION}{' '}
                  {settingsForm.apkDownloadUrl ? '(lien HTTPS défini)' : '(sans lien)'}
                </p>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfigConfirmKind(null)}
                className="min-h-[40px] px-4 py-2 rounded-xl border border-[#3E648B] bg-[#102438] text-xs font-semibold text-[#D5E1EC]"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={isPending}
                onClick={() => {
                  const kind = configConfirmKind;
                  setConfigConfirmKind(null);
                  if (kind === 'plans') {
                    void handleSavePlansDraft();
                  } else {
                    void handlePublishSettingsAndRelease();
                  }
                }}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-[#218653] hover:bg-[#1B6E44] text-xs font-bold text-white"
              >
                Confirmer et enregistrer
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TIROIR D'INSPECTION OPÉRATIONNELLE (ZÉRO DONNÉE CLIENT PII) */}
      {inspectedMerchant && (
        <div
          className="fixed inset-0 z-50 flex justify-end"
          style={{ backgroundColor: 'rgba(16, 36, 56, 0.78)' }}
        >
          <div className="w-full max-w-4xl bg-[#102438] border-l border-[#25476B] h-full flex flex-col">
            <div className="px-5 py-4 border-b border-[#25476B] bg-[#17324D] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h2 className="text-lg font-display font-bold text-white truncate">
                    {inspectedMerchant.boutiqueName}
                  </h2>
                  <span
                    className="text-xs font-semibold"
                    style={{ color: statusColor(inspectedMerchant.status) }}
                  >
                    {inspectedMerchant.status}
                  </span>
                </div>
                <p className="text-xs font-mono text-[#C6DAEE] truncate">
                  {inspectedMerchant.boutiqueId} · {inspectedMerchant.ownerName} ·{' '}
                  {inspectedMerchant.phone}
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void openInspectDrawer(inspectedMerchant.boutiqueId, true)}
                  className="min-h-[40px] px-3 py-1.5 rounded-xl border border-[#3E648B] bg-[#102438] text-xs font-semibold text-white inline-flex items-center gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Actualiser</span>
                </button>
                <button
                  type="button"
                  disabled={isPending}
                  onClick={() => openStatusConfirmationModal(inspectedMerchant)}
                  className="min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5"
                  style={
                    inspectedMerchant.status === 'Suspendu'
                      ? { backgroundColor: '#218653', color: '#FFFFFF' }
                      : { backgroundColor: '#C34242', color: '#FFFFFF' }
                  }
                >
                  <span>{inspectedMerchant.status === 'Suspendu' ? 'Réactiver' : 'Suspendre'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setInspectedBoutiqueId(null)}
                  aria-label="Fermer l’inspection"
                  className="min-h-[40px] min-w-[40px] rounded-xl border border-[#3E648B] bg-[#102438] text-white flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {/* Garantie confidentialité PII */}
              <div className="rounded-xl border border-[#2864A5] bg-[#173A63] px-4 py-2.5 text-xs text-[#B8D6F4] flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#72D6A3] shrink-0" />
                <span>
                  Supervision sans données clients : les noms, téléphones, adresses, commandes et
                  fiches clients des acheteurs sont strictement bloqués par les règles Firestore et
                  masqués dans cette vue.
                </span>
              </div>

              {/* Fiche d'identité complète */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs bg-[#17324D] border border-[#25476B] rounded-xl p-4">
                <div className="space-y-1">
                  <p className="text-xs font-semibold text-[#7FD4D7]">Identité Cloud</p>
                  <p className="text-white font-semibold">{inspectedMerchant.ownerName}</p>
                  <p className="text-[#D5E1EC] font-mono break-all">
                    {inspectedMerchant.ownerEmail || 'E-mail non renseigné'}
                  </p>
                  <p className="text-[#9DB4CA] font-mono break-all">
                    UID: {inspectedMerchant.ownerUid || '—'}
                  </p>
                </div>
                <div className="space-y-1">
                  <p className="text-xs font-semibold text-[#7FD4D7]">Localisation &amp; Cadre</p>
                  <p className="text-white">{inspectedMerchant.city}</p>
                  <p className="text-[#D5E1EC]">
                    {inspectedMerchant.address || 'Adresse non définie'}
                  </p>
                  <p className="text-[#9DB4CA]">
                    Horaires : {inspectedMerchant.openingHours || '—'}
                  </p>
                </div>
                <div className="space-y-1">
                  <p className="text-xs font-semibold text-[#7FD4D7]">Abonnement &amp; Règles</p>
                  <p className="text-white font-mono uppercase">
                    {inspectedMerchant.planId} ({inspectedMerchant.subscriptionStartDate || '?'} →{' '}
                    {inspectedMerchant.expirationDate || '?'})
                  </p>
                  <p className="text-[#D5E1EC]">
                    Paiements : {(inspectedMerchant.acceptedPayments || []).join(', ') || '—'}
                  </p>
                  <p className="text-[#72D6A3] font-mono tabular-nums">
                    CA mois : {formatFCFA(inspectedMerchant.monthlyRevenueFCFA)}
                  </p>
                </div>
              </div>

              {/* Violations détectées sur cette boutique */}
              {inspectedViolations.length > 0 && (
                <div className="rounded-xl border border-[#C34242] bg-[#4A1818] p-4 space-y-2">
                  <p className="text-xs font-bold text-[#FAD4D4]">
                    Alertes &amp; Violations détectées ({inspectedViolations.length})
                  </p>
                  <ul className="space-y-1.5 text-xs">
                    {inspectedViolations.map((v) => (
                      <li key={v.id} className="text-[#FAD4D4]">
                        <strong>
                          [{v.severity.toUpperCase()}] {v.title}
                        </strong>{' '}
                        — {v.detail}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {detailError && (
                <div className="rounded-xl border border-[#C34242] bg-[#4A1818] p-3 text-xs text-[#FAD4D4]">
                  {detailError}
                </div>
              )}

              <div className="space-y-4">
                <div className="flex flex-wrap gap-1.5 border-b border-[#25476B] pb-3">
                  {(
                    [
                      {
                        id: 'messages',
                        label: `Messages privés (${inspectedMessages.length})`,
                      },
                      {
                        id: 'sales',
                        label: `Ventes agrégées (${inspectedDetail?.sales.length ?? '…'})`,
                      },
                      {
                        id: 'movements',
                        label: `Mouvements stock (${inspectedDetail?.movements.length ?? '…'})`,
                      },
                      {
                        id: 'products',
                        label: `Catalogue (${inspectedDetail?.products.length ?? '…'})`,
                      },
                      {
                        id: 'finance',
                        label: `Dépenses & Abo (${inspectedDetail ? `${inspectedDetail.expenses.length}/${inspectedDetail.subscriptionPayments.length}` : '…'})`,
                      },
                      {
                        id: 'notes_audit',
                        label: `Notes & Journal (${inspectedEvents.length + inspectedAuditLogs.length})`,
                      },
                    ] as const
                  ).map((dt) => (
                    <button
                      key={dt.id}
                      type="button"
                      onClick={() => setDetailTab(dt.id)}
                      className="min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-semibold border inline-flex items-center gap-1.5"
                      style={
                        detailTab === dt.id
                          ? {
                              backgroundColor: '#087E83',
                              borderColor: '#087E83',
                              color: '#FFFFFF',
                            }
                          : {
                              backgroundColor: '#17324D',
                              borderColor: '#25476B',
                              color: '#D5E1EC',
                            }
                      }
                    >
                      <span>{dt.label}</span>
                      {dt.id === 'messages' &&
                        (supportThreadsByBoutiqueId.get(inspectedMerchant.boutiqueId)?.unreadByAdmin ??
                          0) > 0 && (
                          <span className="px-1.5 py-0.5 rounded bg-[#C34242] text-white text-[11px] font-mono font-bold">
                            {
                              supportThreadsByBoutiqueId.get(inspectedMerchant.boutiqueId)
                                ?.unreadByAdmin
                            }
                          </span>
                        )}
                    </button>
                  ))}
                </div>

                {detailTab === 'messages' && (
                  <div className="space-y-4">
                    {/* Modèles rapides Admin (dont avertissement essai 2 jours) */}
                    <div className="rounded-xl border border-[#25476B] bg-[#17324D] p-4 space-y-2.5">
                      <p className="text-xs font-semibold text-[#7FD4D7]">
                        Modèles rapides d’avertissement ou d’assistance
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {ADMIN_SUPPORT_TEMPLATES.map((tpl) => (
                          <button
                            key={tpl.id}
                            type="button"
                            onClick={() => {
                              setAdminMsgTopic(tpl.topic);
                              setAdminMsgBody(tpl.body);
                            }}
                            className="min-h-[36px] px-3 py-1.5 rounded-xl border border-[#3E648B] bg-[#102438] hover:bg-[#1E4163] text-xs font-medium text-[#D5E1EC] transition-colors"
                          >
                            {tpl.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Historique des messages privés */}
                    <div className="rounded-xl border border-[#25476B] bg-[#17324D] p-4 space-y-3 max-h-80 overflow-y-auto">
                      {inspectedMessagesLoading && inspectedMessages.length === 0 ? (
                        <div className="py-8 flex items-center justify-center gap-2 text-xs text-[#C6DAEE]">
                          <ValidationSpinner size="xs" />
                          <span>Chargement des messages privés…</span>
                        </div>
                      ) : inspectedMessages.length === 0 ? (
                        <p className="text-xs text-[#C6DAEE] text-center py-6">
                          Aucun message échangé avec {inspectedMerchant.boutiqueName}. Envoyez un
                          message ci-dessous pour notifier directement le propriétaire dans son
                          espace boutique.
                        </p>
                      ) : (
                        inspectedMessages.map((msg) => {
                          const isAdminMsg = msg.senderRole === 'admin';
                          return (
                            <div
                              key={msg.id}
                              className={`flex ${isAdminMsg ? 'justify-end' : 'justify-start'}`}
                            >
                              <div
                                className="max-w-[85%] rounded-xl border p-3 text-xs space-y-1"
                                style={
                                  isAdminMsg
                                    ? {
                                        backgroundColor: '#0E4B52',
                                        borderColor: '#087E83',
                                        color: '#FFFFFF',
                                      }
                                    : {
                                        backgroundColor: '#102438',
                                        borderColor: '#3E648B',
                                        color: '#E1E8EF',
                                      }
                                }
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="font-bold text-[#7FD4D7]">
                                    {isAdminMsg
                                      ? 'Vous (Admin)'
                                      : msg.senderLabel || inspectedMerchant.ownerName}
                                  </span>
                                  <span className="px-1.5 py-0.5 rounded bg-[#17324D] text-[11px] font-mono text-[#D5E1EC]">
                                    {SUPPORT_TOPIC_LABELS[msg.topic] ?? msg.topic}
                                  </span>
                                </div>
                                <p className="whitespace-pre-wrap leading-relaxed">{msg.body}</p>
                                <p className="text-[11px] font-mono text-[#9DB4CA]">
                                  {msg.createdAtStr.slice(0, 16).replace('T', ' ')} UTC
                                </p>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>

                    {/* Formulaire d'envoi privé Admin -> Boutique */}
                    <form
                      onSubmit={(e) => void handleSendAdminSupportMessage(e)}
                      className="rounded-xl border border-[#25476B] bg-[#17324D] p-4 space-y-3"
                    >
                      {adminMsgError && (
                        <div className="rounded-xl border border-[#C34242] bg-[#4A1818] px-3 py-2 text-xs text-[#FAD4D4]">
                          {adminMsgError}
                        </div>
                      )}
                      {adminMsgSuccess && (
                        <div className="rounded-xl border border-[#218653] bg-[#134E32] px-3 py-2 text-xs text-[#D1FAE5]">
                          {adminMsgSuccess}
                        </div>
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-semibold text-[#7FD4D7] mb-1">
                            Catégorie du message
                          </label>
                          <select
                            value={adminMsgTopic}
                            onChange={(e) =>
                              setAdminMsgTopic(e.target.value as SupportMessageTopic)
                            }
                            className="w-full min-h-[40px] px-3 py-1.5 text-xs rounded-xl border border-[#25476B] bg-[#102438] text-white"
                          >
                            {(Object.keys(SUPPORT_TOPIC_LABELS) as SupportMessageTopic[]).map(
                              (key) => (
                                <option key={key} value={key}>
                                  {SUPPORT_TOPIC_LABELS[key]}
                                </option>
                              ),
                            )}
                          </select>
                        </div>
                        <div className="flex items-end justify-end text-xs font-mono text-[#9DB4CA]">
                          {adminMsgBody.length}/{SUPPORT_MESSAGE_MAX_LENGTH}
                        </div>
                      </div>

                      <textarea
                        rows={3}
                        maxLength={SUPPORT_MESSAGE_MAX_LENGTH}
                        value={adminMsgBody}
                        onChange={(e) => setAdminMsgBody(e.target.value)}
                        placeholder={`Écrire en privé à ${inspectedMerchant.ownerName} (${inspectedMerchant.boutiqueName})...`}
                        className="w-full px-3 py-2 text-xs rounded-xl border border-[#25476B] bg-[#102438] text-white placeholder-[#9DB4CA] focus:outline-none focus:border-[#087E83]"
                      />

                      <div className="flex justify-end">
                        <button
                          type="submit"
                          disabled={adminMsgSending || !adminMsgBody.trim()}
                          className="min-h-[42px] px-4 py-2 rounded-xl bg-[#087E83] hover:bg-[#06696D] text-xs font-bold text-white inline-flex items-center gap-2 disabled:opacity-55"
                        >
                          <Send className="w-3.5 h-3.5" />
                          <span>
                            {adminMsgSending ? 'Envoi en cours…' : 'Envoyer en privé au commerçant'}
                          </span>
                        </button>
                      </div>
                    </form>
                  </div>
                )}

                {detailTab !== 'messages' && detailLoadingId === inspectedMerchant.boutiqueId ? (
                  <div className="py-12 flex items-center justify-center gap-2.5 text-xs text-[#D5E1EC]">
                    <ValidationSpinner size="sm" />
                    <span>Chargement des indicateurs opérationnels Firestore…</span>
                  </div>
                ) : detailTab !== 'messages' && inspectedDetail ? (
                  <div className="space-y-4">

                  {detailTab === 'sales' && (
                    <div className="overflow-x-auto rounded-xl border border-[#25476B] bg-[#17324D]">
                      {inspectedDetail.sales.length === 0 ? (
                        <p className="p-4 text-xs text-[#C6DAEE]">Aucune vente enregistrée.</p>
                      ) : (
                        <table className="w-full text-xs text-left">
                          <thead>
                            <tr className="border-b border-[#25476B] bg-[#102438] text-[#7FD4D7]">
                              <th className="py-2.5 px-3">Date</th>
                              <th className="py-2.5 px-3">Articles</th>
                              <th className="py-2.5 px-3">Mode</th>
                              <th className="py-2.5 px-3">Remise</th>
                              <th className="py-2.5 px-3 text-right">Total</th>
                              <th className="py-2.5 px-3">Statut / Motif</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#25476B]">
                            {inspectedDetail.sales.slice(0, 60).map((s) => (
                              <tr key={s.id}>
                                <td className="py-2 px-3 font-mono text-[#9DB4CA]">
                                  {s.createdAt}
                                </td>
                                <td className="py-2 px-3 font-mono text-white">
                                  {s.items.reduce((acc, it) => acc + it.quantity, 0)} art.
                                </td>
                                <td className="py-2 px-3 text-[#D5E1EC]">{s.paymentMethod}</td>
                                <td className="py-2 px-3 font-mono text-[#9DB4CA]">
                                  {formatFCFA(s.discount)}
                                </td>
                                <td className="py-2 px-3 text-right font-mono font-bold text-white tabular-nums">
                                  {formatFCFA(s.total)}
                                </td>
                                <td className="py-2 px-3">
                                  <span
                                    style={{
                                      color: s.status === 'Annulée' ? '#FAD4D4' : '#72D6A3',
                                    }}
                                  >
                                    {s.status}
                                  </span>
                                  {s.cancelReason ? ` (${s.cancelReason})` : ''}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </div>
                  )}

                  {detailTab === 'movements' && (
                    <div className="overflow-x-auto rounded-xl border border-[#25476B] bg-[#17324D]">
                      {inspectedDetail.movements.length === 0 ? (
                        <p className="p-4 text-xs text-[#C6DAEE]">Aucun mouvement de stock.</p>
                      ) : (
                        <table className="w-full text-xs text-left">
                          <thead>
                            <tr className="border-b border-[#25476B] bg-[#102438] text-[#7FD4D7]">
                              <th className="py-2.5 px-3">Date</th>
                              <th className="py-2.5 px-3">Produit</th>
                              <th className="py-2.5 px-3">Type</th>
                              <th className="py-2.5 px-3 text-right">Variation</th>
                              <th className="py-2.5 px-3">Motif</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#25476B]">
                            {inspectedDetail.movements.slice(0, 60).map((mv) => (
                              <tr key={mv.id}>
                                <td className="py-2 px-3 font-mono text-[#9DB4CA]">
                                  {mv.createdAt}
                                </td>
                                <td className="py-2 px-3 text-white">{mv.productName}</td>
                                <td className="py-2 px-3 text-[#D5E1EC]">{mv.type}</td>
                                <td
                                  className="py-2 px-3 text-right font-mono font-bold"
                                  style={{
                                    color: mv.quantityDelta >= 0 ? '#72D6A3' : '#FAD4D4',
                                  }}
                                >
                                  {mv.quantityDelta >= 0 ? `+${mv.quantityDelta}` : mv.quantityDelta}
                                </td>
                                <td className="py-2 px-3 text-[#9DB4CA]">{mv.reason}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </div>
                  )}

                  {detailTab === 'products' && (
                    <div className="overflow-x-auto rounded-xl border border-[#25476B] bg-[#17324D]">
                      {inspectedDetail.products.length === 0 ? (
                        <p className="p-4 text-xs text-[#C6DAEE]">Catalogue vide.</p>
                      ) : (
                        <table className="w-full text-xs text-left">
                          <thead>
                            <tr className="border-b border-[#25476B] bg-[#102438] text-[#7FD4D7]">
                              <th className="py-2.5 px-3">Produit</th>
                              <th className="py-2.5 px-3">Catégorie</th>
                              <th className="py-2.5 px-3 text-right">Coût achat</th>
                              <th className="py-2.5 px-3 text-right">Prix vente</th>
                              <th className="py-2.5 px-3 text-right">Stock</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#25476B]">
                            {inspectedDetail.products.map((pr) => (
                              <tr key={pr.id}>
                                <td className="py-2 px-3 font-semibold text-white">{pr.name}</td>
                                <td className="py-2 px-3 text-[#9DB4CA]">{pr.category}</td>
                                <td className="py-2 px-3 text-right font-mono text-[#D5E1EC] tabular-nums">
                                  {formatFCFA(pr.costPrice)}
                                </td>
                                <td
                                  className="py-2 px-3 text-right font-mono font-bold tabular-nums"
                                  style={{
                                    color:
                                      pr.sellingPrice <= 0 ||
                                      (pr.costPrice > 0 && pr.sellingPrice < pr.costPrice)
                                        ? '#FAD4D4'
                                        : '#72D6A3',
                                  }}
                                >
                                  {formatFCFA(pr.sellingPrice)}
                                </td>
                                <td className="py-2 px-3 text-right font-mono text-white">
                                  {pr.quantity} (seuil {pr.alertThreshold})
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </div>
                  )}

                  {detailTab === 'finance' && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="rounded-xl border border-[#25476B] bg-[#17324D] p-3.5 space-y-2">
                        <h3 className="text-xs font-bold text-[#7FD4D7]">
                          Dépenses boutique ({inspectedDetail.expenses.length})
                        </h3>
                        {inspectedDetail.expenses.length === 0 ? (
                          <p className="text-xs text-[#C6DAEE]">Aucune dépense.</p>
                        ) : (
                          <ul className="divide-y divide-[#25476B] text-xs">
                            {inspectedDetail.expenses.slice(0, 25).map((ex) => (
                              <li key={ex.id} className="py-2 flex justify-between gap-2">
                                <span className="text-white">
                                  {ex.label} ({ex.date})
                                </span>
                                <span className="font-mono text-[#FAD4D4] tabular-nums">
                                  {formatFCFA(ex.amount)}
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>

                      <div className="rounded-xl border border-[#25476B] bg-[#17324D] p-3.5 space-y-2">
                        <h3 className="text-xs font-bold text-[#7FD4D7]">
                          Historique paiements abo ({inspectedDetail.subscriptionPayments.length})
                        </h3>
                        {inspectedDetail.subscriptionPayments.length === 0 ? (
                          <p className="text-xs text-[#C6DAEE]">Aucun paiement soumis.</p>
                        ) : (
                          <ul className="divide-y divide-[#25476B] text-xs">
                            {inspectedDetail.subscriptionPayments.map((sp) => (
                              <li key={sp.id} className="py-2 flex justify-between gap-2">
                                <span className="text-white">
                                  {sp.planName} · {sp.reference}
                                </span>
                                <span className="font-mono text-[#72D6A3]">{sp.status}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </div>
                  )}

                  {detailTab === 'notes_audit' && (
                    <div className="space-y-4">
                      {/* Notes internes boutique */}
                      <div className="rounded-xl border border-[#25476B] bg-[#17324D] p-4 space-y-3">
                        <div className="flex items-center gap-2">
                          <FileText className="w-4 h-4 text-[#7FD4D7]" />
                          <h3 className="text-xs font-bold text-white">
                            Note interne d’administration (privée propriétaire)
                          </h3>
                        </div>
                        {shopNoteNotice && (
                          <p className="text-xs text-[#D1FAE5] bg-[#134E32] border border-[#218653] rounded-xl px-3 py-2">
                            {shopNoteNotice}
                          </p>
                        )}
                        {shopNoteError && (
                          <p className="text-xs text-[#FAD4D4] bg-[#4A1818] border border-[#C34242] rounded-xl px-3 py-2">
                            {shopNoteError}
                          </p>
                        )}
                        <textarea
                          rows={3}
                          value={shopNotesByBoutiqueId[inspectedMerchant.boutiqueId] ?? ''}
                          onChange={(e) =>
                            setShopNotesByBoutiqueId((prev) => ({
                              ...prev,
                              [inspectedMerchant.boutiqueId]: e.target.value,
                            }))
                          }
                          placeholder="Observations privées sur la boutique, justificatifs vérifiés, suivi..."
                          className="w-full px-3 py-2 text-xs rounded-xl border border-[#25476B] bg-[#102438] text-white placeholder-[#9DB4CA]"
                        />
                        <button
                          type="button"
                          disabled={shopNoteSaving}
                          onClick={() =>
                            void handleSaveShopInternalNote(inspectedMerchant.boutiqueId)
                          }
                          className="min-h-[38px] px-4 py-1.5 rounded-xl bg-[#087E83] hover:bg-[#06696D] text-xs font-semibold text-white inline-flex items-center gap-1.5 disabled:opacity-60"
                        >
                          {shopNoteSaving ? (
                            <>
                              <ValidationSpinner size="xs" />
                              <span>Sauvegarde…</span>
                            </>
                          ) : (
                            <span>Enregistrer la note interne</span>
                          )}
                        </button>
                      </div>

                      {/* Événements & Audit spécifiques à la boutique */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="rounded-xl border border-[#25476B] bg-[#17324D] p-3.5 space-y-2">
                          <h3 className="text-xs font-bold text-[#7FD4D7]">
                            Événements boutique ({inspectedEvents.length})
                          </h3>
                          {inspectedEvents.length === 0 ? (
                            <p className="text-xs text-[#C6DAEE]">Aucun événement récent.</p>
                          ) : (
                            <ul className="divide-y divide-[#25476B] text-xs max-h-56 overflow-y-auto">
                              {inspectedEvents.map((ev) => (
                                <li key={ev.id} className="py-2 space-y-0.5">
                                  <div className="flex justify-between gap-2">
                                    <span
                                      className="font-mono font-semibold"
                                      style={{ color: eventSeverityColor(ev.severity) }}
                                    >
                                      {ev.type}
                                    </span>
                                    <span className="font-mono text-[#9DB4CA]">
                                      {ev.createdAt.slice(0, 16).replace('T', ' ')}
                                    </span>
                                  </div>
                                  <p className="text-[#D5E1EC]">{ev.message}</p>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>

                        <div className="rounded-xl border border-[#25476B] bg-[#17324D] p-3.5 space-y-2">
                          <h3 className="text-xs font-bold text-[#7FD4D7]">
                            Actions Admin sur cette boutique ({inspectedAuditLogs.length})
                          </h3>
                          {inspectedAuditLogs.length === 0 ? (
                            <p className="text-xs text-[#C6DAEE]">Aucune action enregistrée.</p>
                          ) : (
                            <ul className="divide-y divide-[#25476B] text-xs max-h-56 overflow-y-auto">
                              {inspectedAuditLogs.map((lg) => (
                                <li key={lg.id} className="py-2 space-y-0.5">
                                  <div className="flex justify-between gap-2">
                                    <span className="font-mono font-semibold text-[#7FD4D7]">
                                      {lg.action}
                                    </span>
                                    <span className="font-mono text-[#9DB4CA]">
                                      {lg.createdAt.slice(0, 16).replace('T', ' ')}
                                    </span>
                                  </div>
                                  <p className="text-white">{lg.detail}</p>
                                  {lg.reason && (
                                    <p className="text-[#F3C87D]">Motif : {lg.reason}</p>
                                  )}
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
