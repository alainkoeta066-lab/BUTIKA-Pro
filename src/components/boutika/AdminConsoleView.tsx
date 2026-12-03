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
  RefreshCw,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Store,
  X,
} from 'lucide-react';
import { formatFCFA } from '../../data/boutikaSeed';
import {
  fetchAdminBoutiqueDetail,
  fetchPlatformComplianceAudit,
  formatAuthErrorFr,
  type AdminBoutiqueDetail,
} from '../../services/boutikaCloud';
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
  AdminAlertRecord,
  AdminAlertStatus,
  AdminAuditLogRecord,
  AdminIamCapabilities,
  AdminMerchantRecord,
  AiPlatformSettings,
  PlanId,
  PlatformEventRecord,
  PlatformEventSeverity,
  PlatformPaymentRecord,
  SubscriptionPlan,
  SubscriptionStatus,
  UnsupportedQuestionEntry,
} from '../../types/boutika';
import { useDelayedValidation } from '../../hooks/useDelayedValidation';
import { ValidationSpinner } from './ValidationSpinner';
import { BoutikaLogo } from './BoutikaLogo';

interface Props {
  plans: SubscriptionPlan[];
  merchants: AdminMerchantRecord[];
  platformPayments: PlatformPaymentRecord[];
  platformSettings: AiPlatformSettings;
  unsupportedQuestions?: UnsupportedQuestionEntry[];
  cloudUserEmail?: string | null;
  isCloudAdmin?: boolean;
  cloudLoading?: boolean;
  adminSessionToken: string;
  adminSessionExpiresAt: number;
  iamCapabilities?: AdminIamCapabilities;
  onLockAdmin: () => Promise<void>;
  onSessionInvalidated?: (reason?: string) => void;
  onSaveCloudConfig?: (
    nextPlans?: SubscriptionPlan[],
    nextSettings?: AiPlatformSettings,
  ) => Promise<void>;
  liveAppRelease?: AppReleaseInfo | null;
  onUpdatePlan: (planId: PlanId, patch: Partial<SubscriptionPlan>) => void;
  onUpdatePlatformSettings: (next: AiPlatformSettings) => void;
  onToggleMerchantStatus: (merchantId: string, reason?: string) => Promise<void> | void;
  onApprovePayment?: (tx: PlatformPaymentRecord) => Promise<void>;
  onRejectPayment?: (tx: PlatformPaymentRecord) => Promise<void>;
  onBackToPublic: () => void;
}

type AdminTab =
  | 'overview'
  | 'merchants'
  | 'events'
  | 'compliance'
  | 'payments'
  | 'plans'
  | 'settings';
type DetailTab = 'sales' | 'movements' | 'products' | 'finance' | 'notes_audit';

const NAV_TABS: {
  id: AdminTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'overview', label: 'Vue d’ensemble', icon: BarChart3 },
  { id: 'merchants', label: 'Boutiques', icon: Store },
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
  adminSessionToken,
  adminSessionExpiresAt,
  iamCapabilities,
  onLockAdmin,
  onSessionInvalidated,
  onSaveCloudConfig,
  liveAppRelease = null,
  onUpdatePlan,
  onUpdatePlatformSettings,
  onToggleMerchantStatus,
  onApprovePayment,
  onRejectPayment,
  onBackToPublic,
}) => {
  const [tab, setTab] = useState<AdminTab>('overview');
  const [settingsForm, setSettingsForm] = useState<AiPlatformSettings>(platformSettings);
  const [formDirty, setFormDirty] = useState(false);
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

  const loadSecurityLog = useCallback(async () => {
    if (!adminSessionToken) return;
    const res = await fetchAdminSecurityEvents(adminSessionToken);
    if (!res.ok && isAdminSessionInvalidCode(res.code)) {
      onSessionInvalidated?.(res.error);
      return;
    }
    if (res.ok && res.events) {
      setSecurityEvents(res.events);
      if (res.passcodeSource) setPasscodeSource(res.passcodeSource);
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
      if (evtRes.ok && evtRes.events) {
        setPlatformEvents(evtRes.events);
      }
      if (auditRes.ok && auditRes.logs) {
        setAuditLogs(auditRes.logs);
      }
      if (alertRes.ok && alertRes.alerts) {
        const nextMap: Record<string, AdminAlertRecord> = {};
        for (const al of alertRes.alerts) {
          nextMap[al.id] = al;
        }
        setAlertRecordsById(nextMap);
      }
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
        detail: 'Ouverture de la Console Propriétaire BOUTIKA AI.',
      }).then(() => loadPlatformActivityAndAudit());
    }
  }, [adminSessionToken, loadPlatformActivityAndAudit]);

  useEffect(() => {
    void loadSecurityLog();
    if (tab === 'events' || tab === 'compliance' || tab === 'overview') {
      void loadPlatformActivityAndAudit();
    }
  }, [loadSecurityLog, loadPlatformActivityAndAudit, tab]);

  const openInspectDrawer = async (boutiqueId: string, forceReload = false) => {
    setInspectedBoutiqueId(boutiqueId);
    setDetailTab('sales');
    setDetailError(null);
    setShopNoteNotice(null);
    setShopNoteError(null);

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
        setShopNoteError(res.error || 'Impossible d’enregistrer la note.');
        return;
      }
      setShopNoteNotice('Note interne enregistrée et journalisée.');
      await loadPlatformActivityAndAudit();
      window.setTimeout(() => setShopNoteNotice(null), 4000);
    } finally {
      setShopNoteSaving(false);
    }
  };

  const handleSaveAlertDecision = async (v: ComplianceViolation) => {
    if (!adminSessionToken || alertSavingId) return;
    setAlertSavingId(v.id);
    setAlertFeedback(null);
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
      if (res.ok && res.alert) {
        const updatedAlert = res.alert;
        setAlertRecordsById((prev) => ({ ...prev, [v.id]: updatedAlert }));
        setAlertFeedback(`Alerte ${v.code} (${v.boutiqueName}) mise à jour.`);
        await loadPlatformActivityAndAudit();
        window.setTimeout(() => setAlertFeedback(null), 4000);
      }
    } finally {
      setAlertSavingId(null);
    }
  };

  const handleRunFullComplianceAudit = async () => {
    if (auditRunning || merchants.length === 0) return;
    setAuditRunning(true);
    try {
      const scanned = await fetchPlatformComplianceAudit(merchants);
      setDetailsByBoutiqueId((prev) => ({ ...prev, ...scanned }));
      setLastAuditAt(
        new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }),
      );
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

  const filteredMerchants = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return merchants.filter((m) => {
      if (statusFilter !== 'ALL' && m.status !== statusFilter) return false;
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
  }, [merchants, searchTerm, statusFilter]);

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

  const liveSafeUrl = sanitizeUpdateUrl(liveAppRelease?.apkDownloadUrl);
  const isLiveAlertActive = Boolean(
    liveAppRelease &&
      isUpdateAvailable(APP_VERSION, liveAppRelease.latestAppVersion) &&
      liveSafeUrl !== null,
  );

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
        await onSaveCloudConfig(plans, resolvedForm);
        setFormDirty(false);
        setSavedNotice(
          resolvedForm.apkDownloadUrl
            ? `Mise à jour v${resolvedForm.latestAppVersion} diffusée et configuration sauvegardée.`
            : 'Configuration Cloud synchronisée avec succès.',
        );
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

  const stats = useMemo(() => {
    const active = merchants.filter((m) => m.status === 'Actif').length;
    const suspended = merchants.filter((m) => m.status === 'Suspendu').length;
    const expired = merchants.filter((m) => m.status === 'Expiré').length;
    const pendingPay = platformPayments.filter((p) => p.status === 'En attente').length;
    const monthlyRev = merchants
      .filter((m) => m.status === 'Actif')
      .reduce((a, m) => a + m.monthlyRevenueFCFA, 0);
    const criticalAlerts = complianceSummary.counts.critical + complianceSummary.counts.high;
    return {
      totalBoutiques: merchants.length,
      active,
      suspended,
      expired,
      pendingPay,
      monthlyRev,
      criticalAlerts,
    };
  }, [merchants, platformPayments, complianceSummary.counts]);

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
    <div className="min-h-screen bg-[#102438] text-white flex flex-col">
      {/* Executive Top Bar */}
      <header className="sticky top-0 z-30 border-b border-[#25476B] bg-[#17324D]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <BoutikaLogo dark />
            <div className="hidden md:flex items-center gap-2 pl-3 border-l border-[#25476B]">
              <ShieldCheck className="w-4 h-4 text-[#72D6A3]" />
              <span className="text-xs font-semibold text-[#D5E1EC] truncate">
                Console Propriétaire · {cloudUserEmail}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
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
              className="min-h-[42px] px-3 py-1.5 rounded-xl border border-[#C34242] bg-[#4A1818] hover:bg-[#5E2020] text-xs font-semibold text-[#FAD4D4] inline-flex items-center gap-1.5 transition-colors"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>Verrouiller l’Admin</span>
            </button>

            <button
              type="button"
              onClick={onBackToPublic}
              className="min-h-[42px] px-3 py-1.5 rounded-xl border border-[#25476B] bg-[#102438] hover:bg-[#1E4163] text-xs font-semibold text-[#D5E1EC] transition-colors"
            >
              Site public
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
              const badgeCount =
                item.id === 'compliance'
                  ? complianceSummary.counts.critical + complianceSummary.counts.high
                  : item.id === 'payments'
                    ? stats.pendingPay
                    : item.id === 'events'
                      ? platformEvents.filter((e) => e.severity === 'critical').length
                      : 0;

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className="min-h-[42px] px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 inline-flex items-center gap-2 transition-colors border"
                  style={
                    active
                      ? {
                          backgroundColor: '#087E83',
                          color: '#FFFFFF',
                          borderColor: '#087E83',
                        }
                      : {
                          backgroundColor: 'transparent',
                          color: '#D5E1EC',
                          borderColor: 'transparent',
                        }
                  }
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                  {badgeCount > 0 && (
                    <span
                      className="px-1.5 py-0.5 text-xs font-mono font-bold rounded"
                      style={
                        active
                          ? { backgroundColor: '#102438', color: '#7FD4D7' }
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

            {onSaveCloudConfig && (
              <button
                type="button"
                disabled={publishingConfig || isPending}
                onClick={() => void handlePublishSettingsAndRelease()}
                className="min-h-[42px] px-3.5 py-2 rounded-xl text-xs font-semibold bg-[#218653] hover:bg-[#1B6E44] text-white inline-flex items-center gap-2 disabled:opacity-65"
              >
                {publishingConfig ? (
                  <>
                    <ValidationSpinner size="xs" />
                    <span>Publication…</span>
                  </>
                ) : (
                  <span>Synchroniser tarifs/config</span>
                )}
              </button>
            )}
          </div>
        </section>

        {/* VUE D'ENSEMBLE */}
        {tab === 'overview' && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="rounded-xl border border-[#25476B] bg-[#17324D] p-5 space-y-1.5">
                <p className="text-xs text-[#C6DAEE]">Boutiques inscrites</p>
                <p className="text-2xl sm:text-3xl font-display font-bold font-mono tabular-nums text-white">
                  {stats.totalBoutiques}
                </p>
                <p className="text-xs text-[#D5E1EC]">
                  {stats.active} active(s) · {stats.suspended} suspendue(s)
                </p>
              </div>

              <div className="rounded-xl border border-[#25476B] bg-[#17324D] p-5 space-y-1.5">
                <p className="text-xs text-[#C6DAEE]">CA mensuel déclaré (actives)</p>
                <p className="text-2xl sm:text-3xl font-display font-bold font-mono tabular-nums text-[#72D6A3]">
                  {formatFCFA(stats.monthlyRev)}
                </p>
                <p className="text-xs text-[#D5E1EC]">{stats.expired} expirée(s)</p>
              </div>

              <div className="rounded-xl border border-[#25476B] bg-[#17324D] p-5 space-y-1.5">
                <p className="text-xs text-[#C6DAEE]">Paiements en attente</p>
                <p className="text-2xl sm:text-3xl font-display font-bold font-mono tabular-nums text-[#F3C87D]">
                  {stats.pendingPay}
                </p>
                <button
                  type="button"
                  onClick={() => setTab('payments')}
                  className="text-xs font-semibold text-[#7FD4D7] hover:underline"
                >
                  Ouvrir les paiements →
                </button>
              </div>

              <div className="rounded-xl border border-[#25476B] bg-[#17324D] p-5 space-y-1.5">
                <p className="text-xs text-[#C6DAEE]">Violations détectées</p>
                <p
                  className="text-2xl sm:text-3xl font-display font-bold font-mono tabular-nums"
                  style={{ color: stats.criticalAlerts > 0 ? '#FAD4D4' : '#72D6A3' }}
                >
                  {complianceSummary.counts.total}
                </p>
                <button
                  type="button"
                  onClick={() => setTab('compliance')}
                  className="text-xs font-semibold text-[#7FD4D7] hover:underline"
                >
                  Voir le détail conformité →
                </button>
              </div>
            </div>

            {/* Tableau rapide des boutiques */}
            <div className="rounded-xl border border-[#25476B] bg-[#17324D] overflow-hidden">
              <div className="px-5 py-4 border-b border-[#25476B] flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-display font-bold text-white">
                    Toutes les boutiques connectées ({merchants.length})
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

              {merchants.length === 0 ? (
                <p className="p-6 text-xs text-center text-[#C6DAEE]">
                  Aucune boutique enregistrée sur Firestore pour le moment.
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
                              <p className="font-semibold text-white">{m.boutiqueName}</p>
                              <p className="text-xs font-mono text-[#C6DAEE]">
                                {m.city} · {m.category || 'Commerce'}
                              </p>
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
                <div className="relative flex-1 sm:w-64">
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
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void openInspectDrawer(m.boutiqueId)}
                            className="min-h-[40px] px-3 py-1.5 rounded-xl border border-[#3E648B] bg-[#102438] hover:bg-[#2864A5] text-xs font-semibold text-white inline-flex items-center gap-1.5 transition-colors"
                          >
                            <Eye className="w-3.5 h-3.5 text-[#7FD4D7]" />
                            <span>Inspecter</span>
                          </button>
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
          </div>
        )}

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
            <div>
              <h1 className="text-xl sm:text-2xl font-display font-bold text-white">
                Contrôle des paiements d’abonnement
              </h1>
              <p className="text-xs text-[#C6DAEE]">
                Vérifiez les références Mobile Money et activez ou refusez manuellement les demandes.
              </p>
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
              {platformPayments.length === 0 ? (
                <p className="p-6 text-xs text-center text-[#C6DAEE]">
                  Aucun paiement soumis sur Firestore.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead>
                      <tr className="border-b border-[#25476B] bg-[#102438] text-[#7FD4D7] text-xs">
                        <th className="py-3 px-4 font-semibold">Date</th>
                        <th className="py-3 px-4 font-semibold">Boutique</th>
                        <th className="py-3 px-4 font-semibold">Formule</th>
                        <th className="py-3 px-4 font-semibold">Opérateur</th>
                        <th className="py-3 px-4 font-semibold">Référence</th>
                        <th className="py-3 px-4 font-semibold">Statut</th>
                        <th className="py-3 px-4 text-right font-semibold">Montant</th>
                        <th className="py-3 px-4 text-right font-semibold">Décision</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#25476B]">
                      {platformPayments.map((tx) => {
                        const isDup = duplicateReferences.has(tx.reference.trim().toUpperCase());
                        return (
                          <tr key={tx.id}>
                            <td className="py-3 px-4 font-mono text-[#9DB4CA]">{tx.date}</td>
                            <td className="py-3 px-4 font-semibold text-white">
                              {tx.boutiqueName}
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
                            <td
                              className="py-3 px-4 font-semibold"
                              style={{ color: paymentStatusColor(tx.status) }}
                            >
                              {tx.status}
                            </td>
                            <td className="py-3 px-4 text-right font-mono font-bold tabular-nums text-white">
                              {formatFCFA(tx.amountFCFA)}
                            </td>
                            <td className="py-3 px-4 text-right">
                              {tx.status === 'En attente' ? (
                                <div className="inline-flex items-center gap-2">
                                  <button
                                    type="button"
                                    disabled={isPending}
                                    onClick={() => void handlePaymentDecision(tx, 'approve')}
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
                                    onClick={() => void handlePaymentDecision(tx, 'reject')}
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

        {/* TARIFS */}
        {tab === 'plans' && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="text-xl sm:text-2xl font-display font-bold text-white">
                  Formules &amp; Tarifs SaaS
                </h1>
                <p className="text-xs text-[#C6DAEE]">
                  Modifiez les montants ou quotas puis cliquez sur « Synchroniser tarifs/config ».
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {plans.map((p) => (
                <div
                  key={p.id}
                  className="rounded-xl border border-[#25476B] bg-[#17324D] p-5 space-y-4"
                >
                  <div className="flex items-center justify-between">
                    <h2 className="text-base font-display font-bold text-white">{p.name}</h2>
                    <span className="text-xs font-mono text-[#9DB4CA]">ID: {p.id}</span>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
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
                          onUpdatePlan(p.id, { priceFCFA: Math.max(0, Number(e.target.value) || 0) })
                        }
                        className="w-full min-h-[42px] px-3 py-2 text-sm font-mono tabular-nums rounded-xl border border-[#25476B] bg-[#102438] text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#7FD4D7] mb-1">
                        Durée (jours)
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={p.durationDays}
                        onChange={(e) =>
                          onUpdatePlan(p.id, {
                            durationDays: Math.max(0, Number(e.target.value) || 0),
                          })
                        }
                        className="w-full min-h-[42px] px-3 py-2 text-sm font-mono tabular-nums rounded-xl border border-[#25476B] bg-[#102438] text-white"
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
                        value={p.aiDailyQuota ?? DEFAULT_DAILY_AI_QUOTAS[p.id]}
                        onChange={(e) =>
                          onUpdatePlan(p.id, {
                            aiDailyQuota: Math.max(1, Number(e.target.value) || 1),
                          })
                        }
                        className="w-full min-h-[42px] px-3 py-2 text-sm font-mono tabular-nums rounded-xl border border-[#25476B] bg-[#102438] text-white"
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
                          onUpdatePlan(p.id, {
                            aiMonthlyQuota: Math.max(0, Number(e.target.value) || 0),
                          })
                        }
                        className="w-full min-h-[42px] px-3 py-2 text-sm font-mono tabular-nums rounded-xl border border-[#25476B] bg-[#102438] text-white"
                      />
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
                  Configuration Plateforme &amp; Diffusion APK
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
                    Modèle IA
                  </label>
                  <select
                    value={settingsForm.selectedModel}
                    onChange={(e) =>
                      setSettingsForm({ ...settingsForm, selectedModel: e.target.value })
                    }
                    className="w-full min-h-[42px] px-3 py-2 text-sm rounded-xl border border-[#25476B] bg-[#102438] text-white"
                  >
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
                    <label className="block text-xs font-semibold text-[#7FD4D7] mb-1.5">
                      Code Orange Money
                    </label>
                    <input
                      type="text"
                      value={settingsForm.orangeMerchantCode}
                      onChange={(e) =>
                        setSettingsForm({ ...settingsForm, orangeMerchantCode: e.target.value })
                      }
                      className="w-full min-h-[42px] px-3 py-2 text-sm font-mono rounded-xl border border-[#25476B] bg-[#102438] text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#7FD4D7] mb-1.5">
                      ID Moov / UEMOA
                    </label>
                    <input
                      type="text"
                      value={settingsForm.moovPartnerId}
                      onChange={(e) =>
                        setSettingsForm({ ...settingsForm, moovPartnerId: e.target.value })
                      }
                      className="w-full min-h-[42px] px-3 py-2 text-sm font-mono rounded-xl border border-[#25476B] bg-[#102438] text-white"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#7FD4D7] mb-1.5">
                      Version APK publiée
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
                      Lien APK HTTPS
                    </label>
                    <input
                      type="url"
                      value={settingsForm.apkDownloadUrl ?? ''}
                      onChange={(e) => updateSettingsField({ apkDownloadUrl: e.target.value })}
                      placeholder="https://..."
                      className="w-full min-h-[42px] px-3 py-2 text-sm rounded-xl border border-[#25476B] bg-[#102438] text-white"
                    />
                  </div>
                </div>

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

                <button
                  type="button"
                  disabled={publishingConfig || isPending}
                  onClick={() => void handlePublishSettingsAndRelease()}
                  className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#087E83] hover:bg-[#06696D] text-white text-xs font-bold inline-flex items-center justify-center gap-2 disabled:opacity-65"
                >
                  {publishingConfig ? (
                    <>
                      <ValidationSpinner size="sm" />
                      <span>Vérification &amp; publication…</span>
                    </>
                  ) : (
                    <span>Publier configuration &amp; mise à jour</span>
                  )}
                </button>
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
      </main>

      {/* MODALE DE CONFIRMATION SUSPENSION / RÉACTIVATION AVEC MOTIF OBLIGATOIRE */}
      {statusConfirmTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ backgroundColor: 'rgba(16, 36, 56, 0.84)' }}
        >
          <form
            onSubmit={(e) => void handleConfirmStatusChange(e)}
            className="w-full max-w-md rounded-2xl border border-[#25476B] bg-[#17324D] p-6 space-y-4 shadow-2xl"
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
                className="text-[#C6DAEE] hover:text-white"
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

              {detailLoadingId === inspectedMerchant.boutiqueId ? (
                <div className="py-12 flex items-center justify-center gap-2.5 text-xs text-[#D5E1EC]">
                  <ValidationSpinner size="sm" />
                  <span>Chargement des indicateurs opérationnels Firestore…</span>
                </div>
              ) : inspectedDetail ? (
                <div className="space-y-4">
                  <div className="flex flex-wrap gap-1.5 border-b border-[#25476B] pb-3">
                    {(
                      [
                        {
                          id: 'sales',
                          label: `Ventes agrégées (${inspectedDetail.sales.length})`,
                        },
                        {
                          id: 'movements',
                          label: `Mouvements stock (${inspectedDetail.movements.length})`,
                        },
                        {
                          id: 'products',
                          label: `Catalogue (${inspectedDetail.products.length})`,
                        },
                        {
                          id: 'finance',
                          label: `Dépenses & Abo (${inspectedDetail.expenses.length}/${inspectedDetail.subscriptionPayments.length})`,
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
                        className="min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-semibold border"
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
                        {dt.label}
                      </button>
                    ))}
                  </div>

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
      )}
    </div>
  );
};
