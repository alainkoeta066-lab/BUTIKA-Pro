import React, { useEffect, useMemo, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { formatFCFA } from '../../data/boutikaSeed';
import { formatAuthErrorFr } from '../../services/boutikaCloud';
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
  AdminMerchantRecord,
  AiPlatformSettings,
  PlanId,
  PlatformPaymentRecord,
  SubscriptionPlan,
  UnsupportedQuestionEntry,
} from '../../types/boutika';
import { useDelayedValidation } from '../../hooks/useDelayedValidation';
import { ValidationSpinner } from './ValidationSpinner';

interface Props {
  plans: SubscriptionPlan[];
  merchants: AdminMerchantRecord[];
  platformPayments: PlatformPaymentRecord[];
  platformSettings: AiPlatformSettings;
  unsupportedQuestions?: UnsupportedQuestionEntry[];
  cloudUserEmail?: string | null;
  isCloudAdmin?: boolean;
  cloudLoading?: boolean;
  cloudAuthBusy?: boolean;
  cloudAuthError?: string | null;
  onGoogleSignIn?: () => Promise<boolean>;
  onGoogleSignOut?: () => Promise<void>;
  onSaveCloudConfig?: (
    nextPlans?: SubscriptionPlan[],
    nextSettings?: AiPlatformSettings,
  ) => Promise<void>;
  liveAppRelease?: AppReleaseInfo | null;
  onUpdatePlan: (planId: PlanId, patch: Partial<SubscriptionPlan>) => void;
  onUpdatePlatformSettings: (next: AiPlatformSettings) => void;
  onToggleMerchantStatus: (merchantId: string) => void;
  onApprovePayment?: (tx: PlatformPaymentRecord) => Promise<void>;
  onRejectPayment?: (tx: PlatformPaymentRecord) => Promise<void>;
  onBackToPublic: () => void;
}

type AdminTab = 'overview' | 'plans' | 'merchants' | 'payments' | 'settings';

const NAV_TABS: { id: AdminTab; label: string }[] = [
  { id: 'overview', label: 'Statistiques' },
  { id: 'plans', label: 'Tarifs' },
  { id: 'merchants', label: 'Boutiques' },
  { id: 'payments', label: 'Paiements' },
  { id: 'settings', label: 'Plateforme' },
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
  cloudAuthBusy = false,
  cloudAuthError = null,
  onGoogleSignIn,
  onGoogleSignOut,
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
  const [paymentActionError, setPaymentActionError] = useState<string | null>(null);
  const [paymentActionNotice, setPaymentActionNotice] = useState<string | null>(null);
  const { isPending, isPendingKey, runDelayed, runWithMinDelay } = useDelayedValidation();
  const publishingConfig = isPendingKey('publish-config');

  useEffect(() => {
    if (!formDirty) {
      setSettingsForm(platformSettings);
    }
  }, [platformSettings, formDirty]);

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
        setPublishError(
          'Connectez-vous d’abord avec le compte Google Admin (alainkoeta066@gmail.com) ci-dessus pour envoyer la mise à jour vers tous les téléphones.',
        );
        return;
      }

      try {
        await onSaveCloudConfig(plans, resolvedForm);
        setFormDirty(false);
        if (resolvedForm.apkDownloadUrl) {
          setSavedNotice(
            evaluation.autoBumped
              ? `Mise à jour v${resolvedForm.latestAppVersion} publiée vers tous les appareils (version passée automatiquement au-dessus de v${APP_VERSION} pour déclencher l'alerte).`
              : `Mise à jour v${resolvedForm.latestAppVersion} publiée vers tous les appareils.`,
          );
        } else {
          setSavedNotice('Configuration Cloud synchronisée.');
        }
        window.setTimeout(() => setSavedNotice(null), 5000);
      } catch (err) {
        setPublishError(formatAuthErrorFr(err));
      }
    });
  };

  const handleCopyUnsupported = async () => {
    if (unsupportedQuestions.length === 0) return;
    const text = unsupportedQuestions
      .map((q) => `- [${q.createdAt}] ${q.text}`)
      .join('\n');
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        setCopiedQuestions(true);
        window.setTimeout(() => setCopiedQuestions(false), 2000);
      }
    } catch {
      // Clipboard indisponible dans cette WebView
    }
  };

  const stats = useMemo(() => {
    const active = merchants.filter((m) => m.status === 'Actif').length;
    const expired = merchants.filter((m) => m.status === 'Expiré').length;
    const monthlyRev = merchants
      .filter((m) => m.status === 'Actif')
      .reduce((a, m) => a + m.monthlyRevenueFCFA, 0);
    return {
      totalBoutiques: merchants.length,
      active,
      expired,
      monthlyRev,
    };
  }, [merchants]);

  const statusColor = (status: AdminMerchantRecord['status']): string => {
    if (status === 'Actif') return '#22C55E';
    if (status === 'Suspendu' || status === 'Expiré') return '#EF4444';
    return '#F59E0B';
  };

  const paymentStatusColor = (status: PlatformPaymentRecord['status']): string => {
    if (status === 'Confirmé' || status === 'Confirmé (Démo)') return '#22C55E';
    if (status === 'Refusé' || status === 'Suspendu') return '#EF4444';
    return '#F59E0B';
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
        window.setTimeout(() => setPaymentActionNotice(null), 5000);
      } catch (err) {
        setPaymentActionError(formatAuthErrorFr(err));
      }
    });
  };

  return (
    <div
      className="min-h-screen flex flex-col"
      style={{ backgroundColor: '#111113', color: '#FFFFFF' }}
    >
      {/* Top Bar — Editorial dark bar */}
      <header
        className="px-4 sm:px-8 lg:px-14 py-4 sm:py-5 flex items-center justify-between gap-4 border-b"
        style={{ borderColor: '#2E2E32', backgroundColor: '#111113' }}
      >
        <span
          className="font-editorial italic font-semibold text-2xl sm:text-[28px] tracking-tight whitespace-nowrap shrink-0"
          style={{ color: '#FFFFFF' }}
        >
          Boutika AI
        </span>

        <button
          type="button"
          onClick={onBackToPublic}
          className="min-h-[44px] px-3 py-2 text-xs font-semibold uppercase tracking-[0.12em] whitespace-nowrap shrink-0 rounded-sm hover:opacity-80 transition-opacity"
          style={{ color: '#F59E0B', backgroundColor: 'transparent' }}
        >
          ← Site public
        </button>
      </header>

      {/* Navigation Pills Strip */}
      <nav
        aria-label="Navigation administration"
        className="px-4 sm:px-8 lg:px-14 py-3 border-b flex items-center gap-2 sm:gap-3 overflow-x-auto"
        style={{ backgroundColor: '#17171A', borderColor: '#2E2E32' }}
      >
        {NAV_TABS.map((item) => {
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className="min-h-[38px] px-4 py-2 rounded-full text-xs font-medium whitespace-nowrap shrink-0 border transition-colors"
              style={
                active
                  ? {
                      backgroundColor: '#F59E0B',
                      color: '#111113',
                      borderColor: '#F59E0B',
                      fontWeight: 600,
                    }
                  : {
                      backgroundColor: 'transparent',
                      color: '#A1A1AA',
                      borderColor: 'transparent',
                    }
              }
            >
              {item.label}
            </button>
          );
        })}
      </nav>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-8 lg:px-14 py-8 sm:py-12 flex flex-col justify-between gap-10">
        {/* Bandeau de connexion Cloud Admin */}
        <section
          className="p-4 sm:p-5 border flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          style={{
            backgroundColor: isCloudAdmin ? '#14261C' : '#1C1C1E',
            borderColor: isCloudAdmin ? '#166534' : '#2E2E32',
            borderRadius: '2px',
          }}
        >
          <div className="space-y-1 min-w-0">
            <p
              className="text-xs font-semibold uppercase tracking-[0.08em]"
              style={{ color: isCloudAdmin ? '#4ADE80' : '#F59E0B' }}
            >
              {isCloudAdmin
                ? `Cloud Firestore connecté · ${cloudUserEmail}`
                : cloudUserEmail
                  ? `Compte connecté (${cloudUserEmail}) sans privilège Admin`
                  : 'Connexion Admin Cloud requise'}
            </p>
            <p className="text-xs" style={{ color: '#A1A1AA' }}>
              {isCloudAdmin
                ? cloudLoading
                  ? 'Chargement des boutiques connectées en cours…'
                  : `${merchants.length} boutique(s) synchronisée(s) en temps réel depuis Firebase Firestore.`
                : 'Connectez-vous avec votre compte Google Admin (alainkoeta066@gmail.com) pour voir et piloter toutes les vraies boutiques connectées.'}
            </p>
            {cloudAuthError && (
              <p className="text-xs font-medium" style={{ color: '#FCA5A5' }}>
                {cloudAuthError}
              </p>
            )}
            {publishError && (
              <p className="text-xs font-medium" style={{ color: '#FCA5A5' }}>
                {publishError}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {isCloudAdmin && onSaveCloudConfig && (
              <button
                type="button"
                disabled={publishingConfig || isPending}
                onClick={() => void handlePublishSettingsAndRelease()}
                className="min-h-[40px] px-3.5 py-2 text-xs font-semibold rounded border inline-flex items-center gap-2 disabled:opacity-75"
                style={{
                  backgroundColor: '#22C55E',
                  borderColor: '#22C55E',
                  color: '#111113',
                }}
              >
                {publishingConfig ? (
                  <>
                    <ValidationSpinner size="xs" />
                    <span>Vérification &amp; publication…</span>
                  </>
                ) : (
                  <span>Synchroniser tarifs/config</span>
                )}
              </button>
            )}
            {!cloudUserEmail && onGoogleSignIn && (
              <button
                type="button"
                disabled={cloudAuthBusy}
                onClick={() => void onGoogleSignIn()}
                className="min-h-[40px] px-4 py-2 text-xs font-semibold rounded disabled:opacity-60"
                style={{
                  backgroundColor: '#F59E0B',
                  color: '#111113',
                }}
              >
                {cloudAuthBusy ? 'Connexion Google…' : 'Connexion Admin Google'}
              </button>
            )}
            {cloudUserEmail && onGoogleSignOut && (
              <button
                type="button"
                onClick={() => void onGoogleSignOut()}
                className="min-h-[40px] px-3.5 py-2 text-xs font-semibold rounded border"
                style={{
                  backgroundColor: '#262629',
                  borderColor: '#3A3A3F',
                  color: '#FFFFFF',
                }}
              >
                Déconnexion
              </button>
            )}
          </div>
        </section>

        {tab === 'settings' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
            <section className="lg:col-span-6 space-y-5">
              <h1
                className="font-editorial font-semibold leading-none [text-wrap:balance]"
                style={{ fontSize: 'clamp(2.5rem, 4.5vw, 4rem)', color: '#FFFFFF' }}
              >
                Administration.
              </h1>
              <p
                className="text-sm sm:text-base leading-relaxed max-w-lg"
                style={{ color: '#A1A1AA' }}
              >
                Espace réservé à l’administrateur général (Phase 1) : totalement séparé de
                l’interface commerçant. L’administrateur gère les tarifs, les suspensions et la
                supervision sans jamais accéder aux mots de passe privés des commerçants.
              </p>
            </section>

            <section
              className="lg:col-span-6 lg:max-w-[440px] lg:ml-auto w-full p-6 sm:p-8 border space-y-5"
              style={{
                backgroundColor: '#1C1C1E',
                borderColor: '#2E2E32',
                borderRadius: '2px',
              }}
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold" style={{ color: '#FFFFFF' }}>
                    Paramètres plateforme (Phases 4 &amp; 5)
                  </h2>
                  {savedNotice && (
                    <span
                      className="inline-flex items-center gap-1 text-xs font-semibold"
                      style={{ color: '#22C55E' }}
                    >
                      <Check className="w-4 h-4 shrink-0" />
                      <span>{savedNotice}</span>
                    </span>
                  )}
                </div>
                {publishError && (
                  <p
                    className="text-xs font-medium p-2.5 border rounded"
                    style={{
                      backgroundColor: '#450A0A',
                      borderColor: '#DC2626',
                      color: '#FECACA',
                    }}
                  >
                    {publishError}
                  </p>
                )}
              </div>

              <div
                className="p-3 border rounded space-y-1 text-xs"
                style={{
                  backgroundColor: isLiveAlertActive ? '#14261C' : '#262629',
                  borderColor: isLiveAlertActive ? '#166534' : '#3A3A3F',
                }}
              >
                <p
                  className="font-semibold"
                  style={{ color: isLiveAlertActive ? '#4ADE80' : '#F59E0B' }}
                >
                  {isLiveAlertActive
                    ? `Diffusion en ligne ACTIVE : v${liveAppRelease?.latestAppVersion}`
                    : 'Diffusion en ligne INACTIVE pour les téléphones'}
                </p>
                <p style={{ color: '#D4D4D8' }}>
                  {liveAppRelease
                    ? `Enregistré dans Firestore : v${liveAppRelease.latestAppVersion} · ${
                        liveSafeUrl
                          ? `Lien actif (${liveSafeUrl.slice(0, 48)}${liveSafeUrl.length > 48 ? '…' : ''})`
                          : 'Aucun lien valide enregistré'
                      }`
                    : 'Aucune mise à jour enregistrée sur Firestore (/appReleases/latest).'}
                </p>
                {!isLiveAlertActive && (
                  <p style={{ color: '#A1A1AA' }}>
                    {!liveAppRelease
                      ? `Collez le lien puis cliquez « Publier » (la version doit dépasser v${APP_VERSION}, ex. ${suggestNextPatchVersion(APP_VERSION)}).`
                      : !liveSafeUrl
                        ? 'Ajoutez une adresse commençant par https:// puis cliquez « Publier ».'
                        : `La version publiée (v${liveAppRelease.latestAppVersion}) n'est pas supérieure à v${APP_VERSION}.`}
                  </p>
                )}
                <p className="text-[11px]" style={{ color: '#A1A1AA' }}>
                  Note : les APK compilés avant l’ajout du canal Cloud doivent être mis à jour une fois vers le nouvel APK pour recevoir ensuite les alertes automatiques.
                </p>
              </div>

              <div className="space-y-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="admin-ai-model"
                    className="block text-[11px] font-semibold uppercase tracking-[0.1em]"
                    style={{ color: '#F59E0B' }}
                  >
                    Modèle IA
                  </label>
                  <select
                    id="admin-ai-model"
                    value={settingsForm.selectedModel}
                    onChange={(e) =>
                      setSettingsForm({ ...settingsForm, selectedModel: e.target.value })
                    }
                    className="w-full min-h-[44px] px-3 py-2.5 text-sm border rounded"
                    style={{
                      backgroundColor: '#262629',
                      borderColor: '#3A3A3F',
                      color: '#FFFFFF',
                    }}
                  >
                    <option
                      value="gemini-2.5-flash (Recommandé · Économique — Phase 5)"
                      style={{ backgroundColor: '#1C1C1E', color: '#FFFFFF' }}
                    >
                      gemini-2.5-flash (Recommandé · Économique — Phase 5)
                    </option>
                    <option
                      value="gemini-2.5-pro (Analyse commerciale avancée — Phase 5)"
                      style={{ backgroundColor: '#1C1C1E', color: '#FFFFFF' }}
                    >
                      gemini-2.5-pro (Analyse commerciale avancée — Phase 5)
                    </option>
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="admin-retention"
                      className="block text-[11px] font-semibold uppercase tracking-[0.1em]"
                      style={{ color: '#F59E0B' }}
                    >
                      Mémoire (Mois)
                    </label>
                    <input
                      id="admin-retention"
                      type="number"
                      min={3}
                      max={60}
                      value={settingsForm.retentionMonths}
                      onChange={(e) =>
                        setSettingsForm({
                          ...settingsForm,
                          retentionMonths: Math.max(3, Number(e.target.value) || 12),
                        })
                      }
                      className="w-full min-h-[44px] px-3 py-2.5 text-sm font-mono tabular-nums border rounded"
                      style={{
                        backgroundColor: '#262629',
                        borderColor: '#3A3A3F',
                        color: '#FFFFFF',
                      }}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label
                      htmlFor="admin-sessions"
                      className="block text-[11px] font-semibold uppercase tracking-[0.1em]"
                      style={{ color: '#F59E0B' }}
                    >
                      Sessions Max
                    </label>
                    <input
                      id="admin-sessions"
                      type="number"
                      min={1}
                      max={10}
                      value={settingsForm.maxSimultaneousSessions}
                      onChange={(e) =>
                        setSettingsForm({
                          ...settingsForm,
                          maxSimultaneousSessions: Math.max(1, Number(e.target.value) || 2),
                        })
                      }
                      className="w-full min-h-[44px] px-3 py-2.5 text-sm font-mono tabular-nums border rounded"
                      style={{
                        backgroundColor: '#262629',
                        borderColor: '#3A3A3F',
                        color: '#FFFFFF',
                      }}
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="admin-orange"
                    className="block text-[11px] font-semibold uppercase tracking-[0.1em]"
                    style={{ color: '#F59E0B' }}
                  >
                    Orange Money Burkina
                  </label>
                  <input
                    id="admin-orange"
                    type="text"
                    value={settingsForm.orangeMerchantCode}
                    onChange={(e) =>
                      setSettingsForm({ ...settingsForm, orangeMerchantCode: e.target.value })
                    }
                    className="w-full min-h-[44px] px-3 py-2.5 text-sm font-mono border rounded"
                    style={{
                      backgroundColor: '#262629',
                      borderColor: '#3A3A3F',
                      color: '#FFFFFF',
                    }}
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="admin-moov"
                    className="block text-[11px] font-semibold uppercase tracking-[0.1em]"
                    style={{ color: '#F59E0B' }}
                  >
                    Moov Money / Agrégateur
                  </label>
                  <input
                    id="admin-moov"
                    type="text"
                    value={settingsForm.moovPartnerId}
                    onChange={(e) =>
                      setSettingsForm({ ...settingsForm, moovPartnerId: e.target.value })
                    }
                    className="w-full min-h-[44px] px-3 py-2.5 text-sm font-mono border rounded"
                    style={{
                      backgroundColor: '#262629',
                      borderColor: '#3A3A3F',
                      color: '#FFFFFF',
                    }}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="admin-app-version"
                      className="block text-[11px] font-semibold uppercase tracking-[0.1em]"
                      style={{ color: '#F59E0B' }}
                    >
                      Version app publiée
                    </label>
                    <input
                      id="admin-app-version"
                      type="text"
                      value={settingsForm.latestAppVersion ?? APP_VERSION}
                      onChange={(e) =>
                        updateSettingsField({ latestAppVersion: e.target.value })
                      }
                      placeholder={suggestNextPatchVersion(APP_VERSION)}
                      className="w-full min-h-[44px] px-3 py-2.5 text-sm font-mono border rounded"
                      style={{
                        backgroundColor: '#262629',
                        borderColor: '#3A3A3F',
                        color: '#FFFFFF',
                      }}
                    />
                    <p className="text-[11px]" style={{ color: '#A1A1AA' }}>
                      Actuelle : v{APP_VERSION} · ex. {suggestNextPatchVersion(APP_VERSION)}
                    </p>
                  </div>
                  <div className="space-y-1.5">
                    <label
                      htmlFor="admin-apk-url"
                      className="block text-[11px] font-semibold uppercase tracking-[0.1em]"
                      style={{ color: '#F59E0B' }}
                    >
                      Lien APK / Mise à jour
                    </label>
                    <input
                      id="admin-apk-url"
                      type="url"
                      value={settingsForm.apkDownloadUrl ?? ''}
                      onChange={(e) =>
                        updateSettingsField({ apkDownloadUrl: e.target.value })
                      }
                      placeholder="https://..."
                      className="w-full min-h-[44px] px-3 py-2.5 text-sm border rounded"
                      style={{
                        backgroundColor: '#262629',
                        borderColor: '#3A3A3F',
                        color: '#FFFFFF',
                      }}
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="admin-release-notes"
                    className="block text-[11px] font-semibold uppercase tracking-[0.1em]"
                    style={{ color: '#F59E0B' }}
                  >
                    Message de mise à jour (affiché aux commerçants)
                  </label>
                  <input
                    id="admin-release-notes"
                    type="text"
                    value={settingsForm.releaseNotes ?? ''}
                    onChange={(e) =>
                      updateSettingsField({ releaseNotes: e.target.value })
                    }
                    placeholder="Ex. Correction caisse, sauvegarde Cloud améliorée"
                    className="w-full min-h-[44px] px-3 py-2.5 text-sm border rounded"
                    style={{
                      backgroundColor: '#262629',
                      borderColor: '#3A3A3F',
                      color: '#FFFFFF',
                    }}
                  />
                </div>

                <button
                  type="button"
                  disabled={publishingConfig || isPending}
                  onClick={() => void handlePublishSettingsAndRelease()}
                  className="w-full min-h-[46px] px-5 py-3 text-xs font-bold uppercase tracking-[0.1em] mt-2 hover:opacity-90 transition-opacity inline-flex items-center justify-center gap-2 disabled:opacity-75"
                  style={{
                    backgroundColor: '#FFFFFF',
                    color: '#111113',
                    borderRadius: '2px',
                  }}
                >
                  {publishingConfig ? (
                    <>
                      <ValidationSpinner size="sm" />
                      <span>Vérification &amp; publication…</span>
                    </>
                  ) : isCloudAdmin ? (
                    'Publier la mise à jour vers tous les téléphones'
                  ) : (
                    'Enregistrer (connexion Google Admin requise)'
                  )}
                </button>
              </div>
            </section>
          </div>
        )}

        {tab === 'overview' && (
          <div className="space-y-8">
            <div className="space-y-2">
              <h1
                className="font-editorial font-semibold leading-none [text-wrap:balance]"
                style={{ fontSize: 'clamp(2.25rem, 4vw, 3.5rem)', color: '#FFFFFF' }}
              >
                Statistiques globales.
              </h1>
              <p className="text-sm max-w-2xl" style={{ color: '#A1A1AA' }}>
                Vue d’ensemble des boutiques inscrites, abonnements et revenus récurrents de la
                démonstration.
              </p>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div
                className="p-5 border space-y-1.5"
                style={{ backgroundColor: '#1C1C1E', borderColor: '#2E2E32', borderRadius: '2px' }}
              >
                <p className="text-xs" style={{ color: '#A1A1AA' }}>
                  Boutiques inscrites
                </p>
                <p
                  className="text-2xl font-display font-bold font-mono tabular-nums"
                  style={{ color: '#FFFFFF' }}
                >
                  {stats.totalBoutiques}
                </p>
              </div>
              <div
                className="p-5 border space-y-1.5"
                style={{ backgroundColor: '#1C1C1E', borderColor: '#2E2E32', borderRadius: '2px' }}
              >
                <p className="text-xs" style={{ color: '#A1A1AA' }}>
                  Abonnements actifs
                </p>
                <p
                  className="text-2xl font-display font-bold font-mono tabular-nums"
                  style={{ color: '#22C55E' }}
                >
                  {stats.active}
                </p>
              </div>
              <div
                className="p-5 border space-y-1.5"
                style={{ backgroundColor: '#1C1C1E', borderColor: '#2E2E32', borderRadius: '2px' }}
              >
                <p className="text-xs" style={{ color: '#A1A1AA' }}>
                  Abonnements expirés
                </p>
                <p
                  className="text-2xl font-display font-bold font-mono tabular-nums"
                  style={{ color: '#F59E0B' }}
                >
                  {stats.expired}
                </p>
              </div>
              <div
                className="p-5 border space-y-1.5"
                style={{ backgroundColor: '#1C1C1E', borderColor: '#2E2E32', borderRadius: '2px' }}
              >
                <p className="text-xs" style={{ color: '#A1A1AA' }}>
                  Revenus récurrents (démo)
                </p>
                <p
                  className="text-2xl font-display font-bold font-mono tabular-nums"
                  style={{ color: '#FFFFFF' }}
                >
                  {formatFCFA(stats.monthlyRev)}
                </p>
              </div>
            </div>

            <div
              className="border p-5 sm:p-6 space-y-4"
              style={{ backgroundColor: '#1C1C1E', borderColor: '#2E2E32', borderRadius: '2px' }}
            >
              <h2 className="text-base font-display font-bold" style={{ color: '#FFFFFF' }}>
                Aperçu rapide des boutiques sur la plateforme
              </h2>

              <div className="sm:hidden divide-y" style={{ borderColor: '#2E2E32' }}>
                {merchants.map((m) => (
                  <div
                    key={m.id}
                    className="py-3 first:pt-0 last:pb-0 space-y-1.5"
                    style={{ borderColor: '#2E2E32' }}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p
                          className="text-sm font-semibold break-words"
                          style={{ color: '#FFFFFF' }}
                        >
                          {m.boutiqueName}
                        </p>
                        <p className="text-xs" style={{ color: '#A1A1AA' }}>
                          {m.ownerName} · {m.city}
                        </p>
                      </div>
                      <span
                        className="font-mono text-sm font-bold tabular-nums shrink-0"
                        style={{ color: '#FFFFFF' }}
                      >
                        {formatFCFA(m.monthlyRevenueFCFA)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-mono" style={{ color: '#A1A1AA' }}>
                        {m.boutiqueId}
                      </span>
                      <span className="font-semibold" style={{ color: statusColor(m.status) }}>
                        {m.status}
                      </span>
                    </div>
                  </div>
                ))}
              </div>

              <div className="hidden sm:block overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead>
                    <tr
                      className="border-b text-xs uppercase tracking-wider"
                      style={{ borderColor: '#2E2E32', color: '#F59E0B' }}
                    >
                      <th className="py-3 px-4 font-medium">ID Boutique</th>
                      <th className="py-3 px-4 font-medium">Boutique</th>
                      <th className="py-3 px-4 font-medium">Commerçant</th>
                      <th className="py-3 px-4 font-medium">Ville</th>
                      <th className="py-3 px-4 font-medium">Statut</th>
                      <th className="py-3 px-4 text-right font-medium">Mensualité</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y" style={{ borderColor: '#2E2E32' }}>
                    {merchants.map((m) => (
                      <tr key={m.id} style={{ borderColor: '#2E2E32' }}>
                        <td className="py-3 px-4 font-mono text-xs" style={{ color: '#A1A1AA' }}>
                          {m.boutiqueId}
                        </td>
                        <td className="py-3 px-4 font-semibold" style={{ color: '#FFFFFF' }}>
                          {m.boutiqueName}
                        </td>
                        <td className="py-3 px-4" style={{ color: '#E4E4E7' }}>
                          {m.ownerName}
                        </td>
                        <td className="py-3 px-4 text-xs" style={{ color: '#A1A1AA' }}>
                          {m.city}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className="text-xs font-semibold"
                            style={{ color: statusColor(m.status) }}
                          >
                            {m.status}
                          </span>
                        </td>
                        <td
                          className="py-3 px-4 text-right font-mono font-semibold tabular-nums"
                          style={{ color: '#FFFFFF' }}
                        >
                          {formatFCFA(m.monthlyRevenueFCFA)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Journal des questions sans réponse — Assistant IA */}
            <div
              className="border p-5 sm:p-6 space-y-4"
              style={{ backgroundColor: '#1C1C1E', borderColor: '#2E2E32', borderRadius: '2px' }}
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1">
                  <h2 className="text-base font-display font-bold" style={{ color: '#FFFFFF' }}>
                    Questions sans réponse (Assistant IA)
                  </h2>
                  <p className="text-xs" style={{ color: '#A1A1AA' }}>
                    Questions posées en démo auxquelles aucun outil n’a encore répondu ({unsupportedQuestions.length}).
                  </p>
                </div>
                {unsupportedQuestions.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleCopyUnsupported()}
                    className="min-h-[40px] px-3.5 py-2 text-xs font-semibold rounded border inline-flex items-center gap-1.5 shrink-0"
                    style={{
                      backgroundColor: '#262629',
                      borderColor: '#3A3A3F',
                      color: copiedQuestions ? '#22C55E' : '#F59E0B',
                    }}
                  >
                    {copiedQuestions ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        Copié
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        Copier
                      </>
                    )}
                  </button>
                )}
              </div>

              {unsupportedQuestions.length === 0 ? (
                <p
                  className="text-xs p-4 border"
                  style={{
                    backgroundColor: '#17171A',
                    borderColor: '#2E2E32',
                    color: '#A1A1AA',
                    borderRadius: '2px',
                  }}
                >
                  Aucune question non comprise enregistrée pour le moment.
                </p>
              ) : (
                <ul className="divide-y" style={{ borderColor: '#2E2E32' }}>
                  {unsupportedQuestions.map((entry) => (
                    <li
                      key={entry.id}
                      className="py-3 first:pt-0 last:pb-0 space-y-1"
                      style={{ borderColor: '#2E2E32' }}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-sm font-medium break-words" style={{ color: '#FFFFFF' }}>
                          {entry.text}
                        </p>
                        <span
                          className="text-[11px] font-mono shrink-0"
                          style={{ color: '#A1A1AA' }}
                        >
                          {entry.createdAt}
                        </span>
                      </div>
                      {entry.closestSamples.length > 0 && (
                        <p className="text-xs" style={{ color: '#A1A1AA' }}>
                          Pistes proposées : {entry.closestSamples.join(' · ')}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}

        {tab === 'plans' && (
          <div className="space-y-8">
            <div className="space-y-2">
              <h1
                className="font-editorial font-semibold leading-none [text-wrap:balance]"
                style={{ fontSize: 'clamp(2.25rem, 4vw, 3.5rem)', color: '#FFFFFF' }}
              >
                Formules &amp; Tarifs.
              </h1>
              <p className="text-sm max-w-2xl" style={{ color: '#A1A1AA' }}>
                Les modifications s’appliquent immédiatement sur la grille tarifaire publique.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {plans.map((p) => (
                <div
                  key={p.id}
                  className="border p-6 space-y-4"
                  style={{ backgroundColor: '#1C1C1E', borderColor: '#2E2E32', borderRadius: '2px' }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-base font-display font-bold" style={{ color: '#FFFFFF' }}>
                      {p.name}
                    </h2>
                    <span className="text-xs font-mono" style={{ color: '#A1A1AA' }}>
                      ID : {p.id}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label
                        className="block text-[11px] font-semibold uppercase tracking-[0.08em] mb-1"
                        style={{ color: '#F59E0B' }}
                      >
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
                        className="w-full min-h-[42px] px-3 py-2 text-sm font-mono tabular-nums rounded border"
                        style={{
                          backgroundColor: '#262629',
                          borderColor: '#3A3A3F',
                          color: '#FFFFFF',
                        }}
                      />
                    </div>
                    <div>
                      <label
                        className="block text-[11px] font-semibold uppercase tracking-[0.08em] mb-1"
                        style={{ color: '#F59E0B' }}
                      >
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
                        className="w-full min-h-[42px] px-3 py-2 text-sm font-mono tabular-nums rounded border"
                        style={{
                          backgroundColor: '#262629',
                          borderColor: '#3A3A3F',
                          color: '#FFFFFF',
                        }}
                      />
                    </div>
                    <div>
                      <label
                        className="block text-[11px] font-semibold uppercase tracking-[0.08em] mb-1"
                        style={{ color: '#F59E0B' }}
                      >
                        Max boutiques
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={p.maxBoutiques}
                        onChange={(e) =>
                          onUpdatePlan(p.id, {
                            maxBoutiques: Math.max(0, Number(e.target.value) || 0),
                          })
                        }
                        className="w-full min-h-[42px] px-3 py-2 text-sm font-mono tabular-nums rounded border"
                        style={{
                          backgroundColor: '#262629',
                          borderColor: '#3A3A3F',
                          color: '#FFFFFF',
                        }}
                      />
                    </div>
                    <div>
                      <label
                        className="block text-[11px] font-semibold uppercase tracking-[0.08em] mb-1"
                        style={{ color: '#F59E0B' }}
                      >
                        Max produits
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={p.maxProducts}
                        onChange={(e) =>
                          onUpdatePlan(p.id, {
                            maxProducts: Math.max(0, Number(e.target.value) || 0),
                          })
                        }
                        className="w-full min-h-[42px] px-3 py-2 text-sm font-mono tabular-nums rounded border"
                        style={{
                          backgroundColor: '#262629',
                          borderColor: '#3A3A3F',
                          color: '#FFFFFF',
                        }}
                      />
                    </div>
                    <div>
                      <label
                        className="block text-[11px] font-semibold uppercase tracking-[0.08em] mb-1"
                        style={{ color: '#F59E0B' }}
                      >
                        Quota IA jour (req./j)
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
                        className="w-full min-h-[42px] px-3 py-2 text-sm font-mono tabular-nums rounded border"
                        style={{
                          backgroundColor: '#262629',
                          borderColor: '#3A3A3F',
                          color: '#FFFFFF',
                        }}
                      />
                    </div>
                    <div>
                      <label
                        className="block text-[11px] font-semibold uppercase tracking-[0.08em] mb-1"
                        style={{ color: '#F59E0B' }}
                      >
                        Quota IA mois (req./mois)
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
                        className="w-full min-h-[42px] px-3 py-2 text-sm font-mono tabular-nums rounded border"
                        style={{
                          backgroundColor: '#262629',
                          borderColor: '#3A3A3F',
                          color: '#FFFFFF',
                        }}
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'merchants' && (
          <div className="space-y-8">
            <div className="space-y-2">
              <h1
                className="font-editorial font-semibold leading-none [text-wrap:balance]"
                style={{ fontSize: 'clamp(2.25rem, 4vw, 3.5rem)', color: '#FFFFFF' }}
              >
                Commerçants &amp; Boutiques.
              </h1>
              <p className="text-sm max-w-2xl" style={{ color: '#A1A1AA' }}>
                Supervision des abonnements et suspension ou réactivation en un clic.
              </p>
            </div>

            <div
              className="border overflow-hidden"
              style={{ backgroundColor: '#1C1C1E', borderColor: '#2E2E32', borderRadius: '2px' }}
            >
              {merchants.length === 0 ? (
                <p className="p-6 text-sm text-center" style={{ color: '#A1A1AA' }}>
                  Aucune boutique enregistrée pour le moment.
                </p>
              ) : (
                <>
              <div className="sm:hidden divide-y" style={{ borderColor: '#2E2E32' }}>
                {merchants.map((m) => (
                  <div key={m.id} className="p-4 space-y-2.5" style={{ borderColor: '#2E2E32' }}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p
                          className="text-sm font-semibold break-words"
                          style={{ color: '#FFFFFF' }}
                        >
                          {m.boutiqueName}
                        </p>
                        <p className="text-xs" style={{ color: '#A1A1AA' }}>
                          {m.ownerName} · {m.phone}
                        </p>
                      </div>
                      <span
                        className="text-xs font-semibold shrink-0"
                        style={{ color: statusColor(m.status) }}
                      >
                        {m.status}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-mono" style={{ color: '#A1A1AA' }}>
                        Exp. {m.expirationDate}
                      </span>
                      <button
                        type="button"
                        disabled={isPending}
                        onClick={() =>
                          runDelayed(`merchant-status-${m.id}`, () => onToggleMerchantStatus(m.id))
                        }
                        className="px-3.5 py-2 min-h-[38px] text-xs font-semibold rounded border inline-flex items-center gap-1.5 disabled:opacity-75"
                        style={
                          m.status === 'Suspendu'
                            ? {
                                backgroundColor: '#16A34A',
                                color: '#FFFFFF',
                                borderColor: '#16A34A',
                              }
                            : {
                                backgroundColor: '#262629',
                                color: '#FCA5A5',
                                borderColor: '#7F1D1D',
                              }
                        }
                      >
                        {isPendingKey(`merchant-status-${m.id}`) ? (
                          <>
                            <ValidationSpinner size="xs" />
                            <span>Vérification…</span>
                          </>
                        ) : (
                          <span>{m.status === 'Suspendu' ? 'Réactiver' : 'Suspendre'}</span>
                        )}
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="hidden sm:block overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead>
                    <tr
                      className="border-b text-xs uppercase tracking-wider"
                      style={{ borderColor: '#2E2E32', color: '#F59E0B' }}
                    >
                      <th className="py-3 px-4 font-medium">Boutique</th>
                      <th className="py-3 px-4 font-medium">Propriétaire</th>
                      <th className="py-3 px-4 font-medium">Téléphone</th>
                      <th className="py-3 px-4 font-medium">Expiration</th>
                      <th className="py-3 px-4 font-medium">Statut</th>
                      <th className="py-3 px-4 text-right font-medium">Contrôle</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y" style={{ borderColor: '#2E2E32' }}>
                    {merchants.map((m) => (
                      <tr key={m.id} style={{ borderColor: '#2E2E32' }}>
                        <td className="py-3 px-4 font-semibold" style={{ color: '#FFFFFF' }}>
                          {m.boutiqueName}
                        </td>
                        <td className="py-3 px-4" style={{ color: '#E4E4E7' }}>
                          {m.ownerName}
                        </td>
                        <td className="py-3 px-4 font-mono text-xs" style={{ color: '#A1A1AA' }}>
                          {m.phone}
                        </td>
                        <td className="py-3 px-4 font-mono text-xs" style={{ color: '#A1A1AA' }}>
                          {m.expirationDate}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className="text-xs font-semibold"
                            style={{ color: statusColor(m.status) }}
                          >
                            {m.status}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            disabled={isPending}
                            onClick={() =>
                              runDelayed(`merchant-status-${m.id}`, () =>
                                onToggleMerchantStatus(m.id),
                              )
                            }
                            className="px-3.5 py-1.5 min-h-[36px] text-xs font-semibold rounded border inline-flex items-center gap-1.5 disabled:opacity-75"
                            style={
                              m.status === 'Suspendu'
                                ? {
                                    backgroundColor: '#16A34A',
                                    color: '#FFFFFF',
                                    borderColor: '#16A34A',
                                  }
                                : {
                                    backgroundColor: '#262629',
                                    color: '#FCA5A5',
                                    borderColor: '#7F1D1D',
                                  }
                            }
                          >
                            {isPendingKey(`merchant-status-${m.id}`) ? (
                              <>
                                <ValidationSpinner size="xs" />
                                <span>Vérification…</span>
                              </>
                            ) : (
                              <span>{m.status === 'Suspendu' ? 'Réactiver' : 'Suspendre'}</span>
                            )}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
                </>
              )}
            </div>
          </div>
        )}

        {tab === 'payments' && (
          <div className="space-y-8">
            <div className="space-y-2">
              <h1
                className="font-editorial font-semibold leading-none [text-wrap:balance]"
                style={{ fontSize: 'clamp(2.25rem, 4vw, 3.5rem)', color: '#FFFFFF' }}
              >
                Historique des paiements.
              </h1>
              <p className="text-sm max-w-2xl" style={{ color: '#A1A1AA' }}>
                Suivi des encaissements Mobile Money et activation manuelle des abonnements payants réservée à l’administrateur.
              </p>
            </div>

            {paymentActionNotice && (
              <p
                className="text-xs font-medium p-3 border rounded"
                style={{
                  backgroundColor: '#14261C',
                  borderColor: '#166534',
                  color: '#4ADE80',
                }}
              >
                {paymentActionNotice}
              </p>
            )}
            {paymentActionError && (
              <p
                className="text-xs font-medium p-3 border rounded"
                style={{
                  backgroundColor: '#450A0A',
                  borderColor: '#DC2626',
                  color: '#FECACA',
                }}
              >
                {paymentActionError}
              </p>
            )}

            <div
              className="border overflow-hidden"
              style={{ backgroundColor: '#1C1C1E', borderColor: '#2E2E32', borderRadius: '2px' }}
            >
              {platformPayments.length === 0 ? (
                <p className="p-6 text-sm text-center" style={{ color: '#A1A1AA' }}>
                  Aucun paiement enregistré pour le moment.
                </p>
              ) : (
                <>
              <div className="sm:hidden divide-y" style={{ borderColor: '#2E2E32' }}>
                {platformPayments.map((tx) => (
                  <div key={tx.id} className="p-4 space-y-2.5" style={{ borderColor: '#2E2E32' }}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p
                          className="text-sm font-semibold break-words"
                          style={{ color: '#FFFFFF' }}
                        >
                          {tx.boutiqueName}
                        </p>
                        <p className="text-xs" style={{ color: '#A1A1AA' }}>
                          {tx.planName} · {tx.provider}
                        </p>
                      </div>
                      <span
                        className="font-mono text-sm font-bold tabular-nums shrink-0"
                        style={{ color: '#FFFFFF' }}
                      >
                        {formatFCFA(tx.amountFCFA)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-mono" style={{ color: '#A1A1AA' }}>
                        {tx.date} · {tx.reference}
                      </span>
                      <span
                        className="font-semibold shrink-0"
                        style={{ color: paymentStatusColor(tx.status) }}
                      >
                        {tx.status}
                      </span>
                    </div>
                    {isCloudAdmin && tx.status === 'En attente' && (
                      <div className="flex items-center gap-2 pt-1">
                        <button
                          type="button"
                          disabled={isPending}
                          onClick={() => void handlePaymentDecision(tx, 'approve')}
                          className="flex-1 min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded inline-flex items-center justify-center gap-1.5 disabled:opacity-65"
                          style={{ backgroundColor: '#16A34A', color: '#FFFFFF' }}
                        >
                          {isPendingKey(`payment-${tx.id}-approve`) ? (
                            <>
                              <ValidationSpinner size="xs" />
                              <span>Validation…</span>
                            </>
                          ) : (
                            <span>Valider et activer</span>
                          )}
                        </button>
                        <button
                          type="button"
                          disabled={isPending}
                          onClick={() => void handlePaymentDecision(tx, 'reject')}
                          className="min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded border inline-flex items-center justify-center gap-1.5 disabled:opacity-65"
                          style={{
                            backgroundColor: '#262629',
                            borderColor: '#7F1D1D',
                            color: '#FCA5A5',
                          }}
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
                    )}
                  </div>
                ))}
              </div>

              <div className="hidden sm:block overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead>
                    <tr
                      className="border-b text-xs uppercase tracking-wider"
                      style={{ borderColor: '#2E2E32', color: '#F59E0B' }}
                    >
                      <th className="py-3 px-4 font-medium">Date</th>
                      <th className="py-3 px-4 font-medium">Boutique</th>
                      <th className="py-3 px-4 font-medium">Formule</th>
                      <th className="py-3 px-4 font-medium">Opérateur</th>
                      <th className="py-3 px-4 font-medium">Référence</th>
                      <th className="py-3 px-4 font-medium">Statut</th>
                      <th className="py-3 px-4 text-right font-medium">Montant</th>
                      <th className="py-3 px-4 text-right font-medium">Action Admin</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y" style={{ borderColor: '#2E2E32' }}>
                    {platformPayments.map((tx) => (
                      <tr key={tx.id} style={{ borderColor: '#2E2E32' }}>
                        <td className="py-3 px-4 font-mono text-xs" style={{ color: '#A1A1AA' }}>
                          {tx.date}
                        </td>
                        <td className="py-3 px-4 font-semibold" style={{ color: '#FFFFFF' }}>
                          {tx.boutiqueName}
                        </td>
                        <td className="py-3 px-4 text-xs" style={{ color: '#E4E4E7' }}>
                          {tx.planName}
                        </td>
                        <td className="py-3 px-4 text-xs" style={{ color: '#E4E4E7' }}>
                          {tx.provider}
                        </td>
                        <td className="py-3 px-4 font-mono text-xs" style={{ color: '#A1A1AA' }}>
                          {tx.reference}
                        </td>
                        <td
                          className="py-3 px-4 text-xs font-semibold"
                          style={{ color: paymentStatusColor(tx.status) }}
                        >
                          {tx.status}
                        </td>
                        <td
                          className="py-3 px-4 text-right font-mono font-bold tabular-nums"
                          style={{ color: '#FFFFFF' }}
                        >
                          {formatFCFA(tx.amountFCFA)}
                        </td>
                        <td className="py-3 px-4 text-right">
                          {isCloudAdmin && tx.status === 'En attente' ? (
                            <div className="inline-flex items-center justify-end gap-2">
                              <button
                                type="button"
                                disabled={isPending}
                                onClick={() => void handlePaymentDecision(tx, 'approve')}
                                className="px-3 py-1.5 min-h-[34px] text-xs font-semibold rounded inline-flex items-center gap-1.5 disabled:opacity-65"
                                style={{ backgroundColor: '#16A34A', color: '#FFFFFF' }}
                              >
                                {isPendingKey(`payment-${tx.id}-approve`) ? (
                                  <>
                                    <ValidationSpinner size="xs" />
                                    <span>Validation…</span>
                                  </>
                                ) : (
                                  <span>Valider et activer</span>
                                )}
                              </button>
                              <button
                                type="button"
                                disabled={isPending}
                                onClick={() => void handlePaymentDecision(tx, 'reject')}
                                className="px-3 py-1.5 min-h-[34px] text-xs font-semibold rounded border inline-flex items-center gap-1.5 disabled:opacity-65"
                                style={{
                                  backgroundColor: '#262629',
                                  borderColor: '#7F1D1D',
                                  color: '#FCA5A5',
                                }}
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
                            <span className="text-xs" style={{ color: '#71717A' }}>
                              —
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
                </>
              )}
            </div>
          </div>
        )}

        <footer
          className="pt-6 border-t text-[11px] uppercase tracking-[0.2em]"
          style={{ borderColor: '#2E2E32', color: '#71717A' }}
        >
          Propriétaire SaaS · Administration Générale · BF
        </footer>
      </main>
    </div>
  );
};
