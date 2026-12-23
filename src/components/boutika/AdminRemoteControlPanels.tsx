import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Laptop,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Smartphone,
  TerminalSquare,
  Wifi,
  WifiOff,
  Wrench,
} from 'lucide-react';
import type {
  AdminMerchantRecord,
  BoutiqueRemoteOverride,
  FeatureFlagsConfig,
  GlobalRemoteConfig,
  RegisteredDeviceRecord,
  RemoteAnnouncementSeverity,
  RemoteCommandPayload,
  RemoteCommandReceipt,
  RemoteCommandRecord,
  RemoteCommandScope,
  RemoteCommandStatus,
  RemoteCommandType,
} from '../../types/boutika';
import {
  ALLOWED_REMOTE_COMMAND_TYPES,
  createDefaultFeatureFlags,
  createDefaultGlobalRemoteConfig,
  FEATURE_FLAG_KEYS,
  FEATURE_FLAG_LABELS,
  isRemoteCommandExpired,
  isVersionStringValid,
  REMOTE_COMMAND_LABELS,
} from '../../utils/remoteControl';
import {
  subscribeCommandReceipts,
  type AdminRemoteControlState,
} from '../../services/remoteControlService';

export interface AdminRemoteControlActions {
  onSaveGlobalConfig: (
    draft: Omit<
      GlobalRemoteConfig,
      'id' | 'updatedByUid' | 'updatedByEmailMasked' | 'updatedAt' | 'configVersion'
    >,
    previousVersion: number,
  ) => Promise<number>;
  onSaveBoutiqueOverride: (params: {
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
  }) => Promise<void>;
  onSendCommand: (params: {
    type: RemoteCommandType;
    targetScope: RemoteCommandScope;
    targetBoutiqueId?: string;
    targetDeviceId?: string;
    payload: RemoteCommandPayload;
    reason: string;
    ttlHours: number;
  }) => Promise<string>;
  onUpdateCommandStatus: (commandId: string, status: RemoteCommandStatus) => Promise<void>;
  onRevokeOrRestoreDevice: (params: {
    deviceId: string;
    revoked: boolean;
    reason: string;
  }) => Promise<void>;
}

function formatDateTimeShort(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

// =========================================================================
// 1. GLOBAL CONFIG + ISOLATED BOUTIQUE OVERRIDE EDITOR
// =========================================================================

export const AdminGlobalConfigPanel: React.FC<{
  state: AdminRemoteControlState;
  merchants: AdminMerchantRecord[];
  preselectedBoutiqueId?: string | null;
  onSaveGlobalConfig: AdminRemoteControlActions['onSaveGlobalConfig'];
  onSaveBoutiqueOverride: AdminRemoteControlActions['onSaveBoutiqueOverride'];
}> = ({
  state,
  merchants,
  preselectedBoutiqueId = null,
  onSaveGlobalConfig,
  onSaveBoutiqueOverride,
}) => {
  const baseGlobal = state.globalConfig ?? createDefaultGlobalRemoteConfig();

  const [welcomeMessage, setWelcomeMessage] = useState(baseGlobal.welcomeMessage);
  const [announcementActive, setAnnouncementActive] = useState(baseGlobal.announcementActive);
  const [announcementTitle, setAnnouncementTitle] = useState(baseGlobal.announcementTitle);
  const [announcementMessage, setAnnouncementMessage] = useState(baseGlobal.announcementMessage);
  const [announcementSeverity, setAnnouncementSeverity] = useState<RemoteAnnouncementSeverity>(
    baseGlobal.announcementSeverity,
  );
  const [maintenanceMode, setMaintenanceMode] = useState(baseGlobal.maintenanceMode);
  const [maintenanceMessage, setMaintenanceMessage] = useState(baseGlobal.maintenanceMessage);
  const [featureFlags, setFeatureFlags] = useState<FeatureFlagsConfig>({
    ...createDefaultFeatureFlags(),
    ...baseGlobal.featureFlags,
  });
  const [aiGlobalEnabled, setAiGlobalEnabled] = useState(baseGlobal.aiGlobalEnabled);
  const [aiDailyQuotaHint, setAiDailyQuotaHint] = useState(baseGlobal.aiDailyQuotaHint);
  const [aiNoticeMessage, setAiNoticeMessage] = useState(baseGlobal.aiNoticeMessage);
  const [minSupportedVersion, setMinSupportedVersion] = useState(baseGlobal.minSupportedVersion);
  const [onlineServicesAvailable, setOnlineServicesAvailable] = useState(
    baseGlobal.onlineServicesAvailable,
  );
  const [savingGlobal, setSavingGlobal] = useState(false);
  const [globalNotice, setGlobalNotice] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!state.globalConfig) return;
    setWelcomeMessage(state.globalConfig.welcomeMessage);
    setAnnouncementActive(state.globalConfig.announcementActive);
    setAnnouncementTitle(state.globalConfig.announcementTitle);
    setAnnouncementMessage(state.globalConfig.announcementMessage);
    setAnnouncementSeverity(state.globalConfig.announcementSeverity);
    setMaintenanceMode(state.globalConfig.maintenanceMode);
    setMaintenanceMessage(state.globalConfig.maintenanceMessage);
    setFeatureFlags({ ...createDefaultFeatureFlags(), ...state.globalConfig.featureFlags });
    setAiGlobalEnabled(state.globalConfig.aiGlobalEnabled);
    setAiDailyQuotaHint(state.globalConfig.aiDailyQuotaHint);
    setAiNoticeMessage(state.globalConfig.aiNoticeMessage);
    setMinSupportedVersion(state.globalConfig.minSupportedVersion);
    setOnlineServicesAvailable(state.globalConfig.onlineServicesAvailable);
  }, [state.globalConfig?.configVersion, state.globalConfig?.updatedAt]);

  // Isolated per-boutique override editor
  const [selectedBoutiqueId, setSelectedBoutiqueId] = useState<string>(
    preselectedBoutiqueId || merchants[0]?.id || '',
  );
  useEffect(() => {
    if (preselectedBoutiqueId) setSelectedBoutiqueId(preselectedBoutiqueId);
  }, [preselectedBoutiqueId]);

  const currentOverride: BoutiqueRemoteOverride | undefined = useMemo(
    () => state.overrides.find((o) => o.boutiqueId === selectedBoutiqueId),
    [state.overrides, selectedBoutiqueId],
  );

  const [ovEnabled, setOvEnabled] = useState(false);
  const [ovWelcome, setOvWelcome] = useState('');
  const [ovMaintOverride, setOvMaintOverride] = useState<'inherit' | 'on' | 'off'>('inherit');
  const [ovMaintMsg, setOvMaintMsg] = useState('');
  const [ovAiOverride, setOvAiOverride] = useState<'inherit' | 'on' | 'off'>('inherit');
  const [ovAnnounceTitle, setOvAnnounceTitle] = useState('');
  const [ovAnnounceMsg, setOvAnnounceMsg] = useState('');
  const [ovNotes, setOvNotes] = useState('');
  const [ovFlags, setOvFlags] = useState<Record<keyof FeatureFlagsConfig, 'inherit' | 'on' | 'off'>>(
    () => {
      const init = {} as Record<keyof FeatureFlagsConfig, 'inherit' | 'on' | 'off'>;
      for (const k of FEATURE_FLAG_KEYS) init[k] = 'inherit';
      return init;
    },
  );
  const [savingOv, setSavingOv] = useState(false);
  const [ovNotice, setOvNotice] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    setOvEnabled(Boolean(currentOverride?.enabled));
    setOvWelcome(currentOverride?.welcomeMessageOverride ?? '');
    setOvMaintOverride(
      typeof currentOverride?.maintenanceModeOverride === 'boolean'
        ? currentOverride.maintenanceModeOverride
          ? 'on'
          : 'off'
        : 'inherit',
    );
    setOvMaintMsg(currentOverride?.maintenanceMessageOverride ?? '');
    setOvAiOverride(
      typeof currentOverride?.aiEnabledOverride === 'boolean'
        ? currentOverride.aiEnabledOverride
          ? 'on'
          : 'off'
        : 'inherit',
    );
    setOvAnnounceTitle(currentOverride?.announcementTitleOverride ?? '');
    setOvAnnounceMsg(currentOverride?.announcementMessageOverride ?? '');
    setOvNotes(currentOverride?.notes ?? '');
    const nextFlags = {} as Record<keyof FeatureFlagsConfig, 'inherit' | 'on' | 'off'>;
    for (const k of FEATURE_FLAG_KEYS) {
      const val = currentOverride?.featureFlagsOverride?.[k];
      nextFlags[k] = typeof val === 'boolean' ? (val ? 'on' : 'off') : 'inherit';
    }
    setOvFlags(nextFlags);
    setOvNotice(null);
  }, [selectedBoutiqueId, currentOverride?.updatedAt]);

  const handleSaveGlobal = async (e: React.FormEvent) => {
    e.preventDefault();
    setGlobalNotice(null);
    if (!isVersionStringValid(minSupportedVersion)) {
      setGlobalNotice({ ok: false, text: 'Version minimale invalide (ex. 1.0.0).' });
      return;
    }
    setSavingGlobal(true);
    try {
      const nextVer = await onSaveGlobalConfig(
        {
          welcomeMessage,
          announcementActive,
          announcementTitle,
          announcementMessage,
          announcementSeverity,
          maintenanceMode,
          maintenanceMessage,
          featureFlags,
          aiGlobalEnabled,
          aiDailyQuotaHint,
          aiNoticeMessage,
          minSupportedVersion: minSupportedVersion.trim(),
          onlineServicesAvailable,
        },
        baseGlobal.configVersion,
      );
      setGlobalNotice({
        ok: true,
        text: `Configuration globale enregistrée (version v${nextVer}). Les surcharges par boutique restent intactes.`,
      });
    } catch (err) {
      setGlobalNotice({
        ok: false,
        text: err instanceof Error ? err.message : 'Erreur lors de la sauvegarde globale.',
      });
    } finally {
      setSavingGlobal(false);
    }
  };

  const handleSaveOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedBoutiqueId) return;
    setOvNotice(null);
    setSavingOv(true);
    try {
      const partialFlags: Partial<FeatureFlagsConfig> = {};
      for (const k of FEATURE_FLAG_KEYS) {
        if (ovFlags[k] === 'on') partialFlags[k] = true;
        if (ovFlags[k] === 'off') partialFlags[k] = false;
      }
      await onSaveBoutiqueOverride({
        boutiqueId: selectedBoutiqueId,
        enabled: ovEnabled,
        welcomeMessageOverride: ovWelcome.trim() || undefined,
        announcementActiveOverride: ovAnnounceMsg.trim() ? true : undefined,
        announcementTitleOverride: ovAnnounceTitle.trim() || undefined,
        announcementMessageOverride: ovAnnounceMsg.trim() || undefined,
        maintenanceModeOverride:
          ovMaintOverride === 'inherit' ? undefined : ovMaintOverride === 'on',
        maintenanceMessageOverride: ovMaintMsg.trim() || undefined,
        aiEnabledOverride: ovAiOverride === 'inherit' ? undefined : ovAiOverride === 'on',
        featureFlagsOverride: Object.keys(partialFlags).length > 0 ? partialFlags : undefined,
        notes: ovNotes.trim() || undefined,
      });
      setOvNotice({
        ok: true,
        text: 'Surcharge spécifique enregistrée pour cette boutique (journalisée dans l’audit).',
      });
    } catch (err) {
      setOvNotice({
        ok: false,
        text: err instanceof Error ? err.message : 'Échec de sauvegarde de la surcharge.',
      });
    } finally {
      setSavingOv(false);
    }
  };

  return (
    <div className="space-y-6">
      {state.error && (
        <div className="rounded-xl border border-[#7A2A2A] bg-[#4A1818] px-4 py-3 text-xs text-[#FAD4D4]">
          Erreur Firestore : {state.error}
        </div>
      )}

      {/* GLOBAL CONFIG FORM */}
      <form
        onSubmit={handleSaveGlobal}
        className="rounded-2xl border border-[#25476B] bg-[#102438] p-5 space-y-5 text-[#E8EEF6]"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#25476B] pb-3">
          <div className="flex items-center gap-2.5">
            <Sliders className="w-5 h-5 text-[#087E83]" />
            <div>
              <h2 className="text-base font-display font-bold text-white">
                Configuration globale à distance
              </h2>
              <p className="text-xs text-[#9EB8D4]">
                Appliquée à toutes les boutiques sans surcharge dédiée · Version{' '}
                <strong className="font-mono text-[#DFBE6D]">v{baseGlobal.configVersion}</strong> ·
                Màj : {formatDateTimeShort(baseGlobal.updatedAt)}
              </p>
            </div>
          </div>
          <button
            type="submit"
            disabled={savingGlobal}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#087E83] hover:bg-[#0A989E] disabled:opacity-50 text-white text-xs font-bold"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${savingGlobal ? 'animate-spin' : ''}`} />
            <span>{savingGlobal ? 'Enregistrement…' : 'Enregistrer la config globale'}</span>
          </button>
        </div>

        {globalNotice && (
          <div
            className={`rounded-xl border px-3.5 py-2.5 text-xs ${
              globalNotice.ok
                ? 'border-[#1E6B47] bg-[#134E32] text-[#C8F7DC]'
                : 'border-[#7A2A2A] bg-[#4A1818] text-[#FAD4D4]'
            }`}
          >
            {globalNotice.text}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <label className="block space-y-1.5 text-xs">
            <span className="font-semibold text-[#C6DAEE]">Message d’accueil (bannière commerçant)</span>
            <textarea
              rows={2}
              value={welcomeMessage}
              onChange={(e) => setWelcomeMessage(e.target.value)}
              maxLength={400}
              className="w-full rounded-xl border border-[#25476B] bg-[#17324D] px-3 py-2 text-xs text-white focus:outline-none focus:border-[#087E83]"
            />
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block space-y-1.5 text-xs">
              <span className="font-semibold text-[#C6DAEE]">Version minimale supportée</span>
              <input
                type="text"
                value={minSupportedVersion}
                onChange={(e) => setMinSupportedVersion(e.target.value)}
                placeholder="1.0.0"
                className="w-full rounded-xl border border-[#25476B] bg-[#17324D] px-3 py-2 text-xs font-mono text-white"
              />
            </label>
            <label className="block space-y-1.5 text-xs">
              <span className="font-semibold text-[#C6DAEE]">Quota IA quotidien indicatif</span>
              <input
                type="number"
                min={0}
                max={10000}
                value={aiDailyQuotaHint}
                onChange={(e) => setAiDailyQuotaHint(Number(e.target.value) || 0)}
                className="w-full rounded-xl border border-[#25476B] bg-[#17324D] px-3 py-2 text-xs font-mono text-white"
              />
            </label>
          </div>
        </div>

        {/* Bandeau d'annonce global */}
        <div className="rounded-xl border border-[#25476B] bg-[#17324D]/70 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-white">Annonce globale (texte brut sécurisé)</span>
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#DFBE6D] cursor-pointer">
              <input
                type="checkbox"
                checked={announcementActive}
                onChange={(e) => setAnnouncementActive(e.target.checked)}
                className="rounded"
              />
              <span>Activer le bandeau</span>
            </label>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              value={announcementTitle}
              onChange={(e) => setAnnouncementTitle(e.target.value)}
              placeholder="Titre de l’annonce"
              maxLength={120}
              className="sm:col-span-2 rounded-lg border border-[#25476B] bg-[#102438] px-3 py-2 text-xs text-white"
            />
            <select
              value={announcementSeverity}
              onChange={(e) => setAnnouncementSeverity(e.target.value as RemoteAnnouncementSeverity)}
              className="rounded-lg border border-[#25476B] bg-[#102438] px-3 py-2 text-xs text-white"
            >
              <option value="info">Information</option>
              <option value="warning">Avertissement</option>
              <option value="critical">Critique</option>
            </select>
          </div>
          <textarea
            rows={2}
            value={announcementMessage}
            onChange={(e) => setAnnouncementMessage(e.target.value)}
            placeholder="Message affiché dans l’espace commerçant (HTML/scripts automatiquement retirés)."
            maxLength={600}
            className="w-full rounded-lg border border-[#25476B] bg-[#102438] px-3 py-2 text-xs text-white"
          />
        </div>

        {/* Maintenance + Services en ligne + IA */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-xl border border-[#25476B] bg-[#17324D]/70 p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-white">
                <Wrench className="w-4 h-4 text-[#F3C87D]" />
                <span>Mode maintenance (services en ligne)</span>
              </span>
              <input
                type="checkbox"
                checked={maintenanceMode}
                onChange={(e) => setMaintenanceMode(e.target.checked)}
              />
            </div>
            <textarea
              rows={2}
              value={maintenanceMessage}
              onChange={(e) => setMaintenanceMessage(e.target.value)}
              maxLength={500}
              className="w-full rounded-lg border border-[#25476B] bg-[#102438] px-3 py-2 text-xs text-white"
            />
            <label className="inline-flex items-center gap-2 text-xs text-[#C6DAEE] cursor-pointer">
              <input
                type="checkbox"
                checked={onlineServicesAvailable}
                onChange={(e) => setOnlineServicesAvailable(e.target.checked)}
              />
              <span>Services en ligne opérationnels</span>
            </label>
          </div>

          <div className="rounded-xl border border-[#25476B] bg-[#17324D]/70 p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-white">Assistant IA global</span>
              <input
                type="checkbox"
                checked={aiGlobalEnabled}
                onChange={(e) => setAiGlobalEnabled(e.target.checked)}
              />
            </div>
            <textarea
              rows={2}
              value={aiNoticeMessage}
              onChange={(e) => setAiNoticeMessage(e.target.value)}
              maxLength={300}
              className="w-full rounded-lg border border-[#25476B] bg-[#102438] px-3 py-2 text-xs text-white"
            />
            <p className="text-[11px] text-[#9EB8D4]">
              Désactiver l’IA n’affecte jamais les ventes, stocks ou dépenses locales.
            </p>
          </div>
        </div>

        {/* 10 Feature flags */}
        <div className="space-y-2.5">
          <p className="text-xs font-bold text-white">Modules autorisés (Feature Flags)</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
            {FEATURE_FLAG_KEYS.map((key) => {
              const enabled = Boolean(featureFlags[key]);
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() =>
                    setFeatureFlags((prev) => ({ ...prev, [key]: !prev[key] }))
                  }
                  className={`rounded-xl border px-3 py-2.5 text-left text-xs transition-colors flex items-center justify-between gap-2 ${
                    enabled
                      ? 'border-[#1E6B47] bg-[#134E32]/70 text-[#D4F8E3]'
                      : 'border-[#7A2A2A] bg-[#4A1818]/70 text-[#FAD4D4]'
                  }`}
                >
                  <span className="font-semibold truncate">{FEATURE_FLAG_LABELS[key]}</span>
                  <span className="font-mono text-[10px] font-bold shrink-0">
                    {enabled ? 'ON' : 'OFF'}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </form>

      {/* ISOLATED BOUTIQUE OVERRIDE EDITOR */}
      <form
        onSubmit={handleSaveOverride}
        className="rounded-2xl border border-[#25476B] bg-[#102438] p-5 space-y-4 text-[#E8EEF6]"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#25476B] pb-3">
          <div>
            <h3 className="text-base font-display font-bold text-white">
              Surcharges isolées par boutique
            </h3>
            <p className="text-xs text-[#9EB8D4]">
              La sauvegarde globale n’écrase jamais les réglages propres à une boutique.
            </p>
          </div>
          <span className="px-2.5 py-1 rounded-lg bg-[#17324D] border border-[#25476B] text-[11px] font-mono text-[#DFBE6D]">
            {state.overrides.filter((o) => o.enabled).length} active(s)
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
          <label className="md:col-span-2 block space-y-1 text-xs">
            <span className="font-semibold text-[#C6DAEE]">Boutique ciblée</span>
            <select
              value={selectedBoutiqueId}
              onChange={(e) => setSelectedBoutiqueId(e.target.value)}
              className="w-full rounded-xl border border-[#25476B] bg-[#17324D] px-3 py-2 text-xs text-white"
            >
              <option value="">— Sélectionner une boutique —</option>
              {merchants.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.boutiqueName} ({m.city || 'BF'}) — {m.id}
                </option>
              ))}
            </select>
          </label>
          <label className="inline-flex items-center gap-2 text-xs font-bold text-[#DFBE6D] pb-2 cursor-pointer">
            <input
              type="checkbox"
              checked={ovEnabled}
              onChange={(e) => setOvEnabled(e.target.checked)}
            />
            <span>Activer la surcharge</span>
          </label>
        </div>

        {selectedBoutiqueId && (
          <>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              <label className="block space-y-1 text-xs">
                <span className="text-[#C6DAEE]">Message d’accueil personnalisé</span>
                <input
                  type="text"
                  value={ovWelcome}
                  onChange={(e) => setOvWelcome(e.target.value)}
                  placeholder="Laisser vide pour hériter du message global"
                  className="w-full rounded-lg border border-[#25476B] bg-[#17324D] px-3 py-2 text-xs text-white"
                />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1 text-xs">
                  <span className="text-[#C6DAEE]">Maintenance</span>
                  <select
                    value={ovMaintOverride}
                    onChange={(e) => setOvMaintOverride(e.target.value as 'inherit' | 'on' | 'off')}
                    className="w-full rounded-lg border border-[#25476B] bg-[#17324D] px-3 py-2 text-xs text-white"
                  >
                    <option value="inherit">Hériter du global</option>
                    <option value="on">Forcer ON</option>
                    <option value="off">Forcer OFF</option>
                  </select>
                </label>
                <label className="block space-y-1 text-xs">
                  <span className="text-[#C6DAEE]">Assistant IA</span>
                  <select
                    value={ovAiOverride}
                    onChange={(e) => setOvAiOverride(e.target.value as 'inherit' | 'on' | 'off')}
                    className="w-full rounded-lg border border-[#25476B] bg-[#17324D] px-3 py-2 text-xs text-white"
                  >
                    <option value="inherit">Hériter du global</option>
                    <option value="on">Forcer ON</option>
                    <option value="off">Forcer OFF</option>
                  </select>
                </label>
              </div>
              <input
                type="text"
                value={ovAnnounceTitle}
                onChange={(e) => setOvAnnounceTitle(e.target.value)}
                placeholder="Titre annonce dédiée (optionnel)"
                className="rounded-lg border border-[#25476B] bg-[#17324D] px-3 py-2 text-xs text-white"
              />
              <input
                type="text"
                value={ovAnnounceMsg}
                onChange={(e) => setOvAnnounceMsg(e.target.value)}
                placeholder="Message annonce dédiée (optionnel)"
                className="rounded-lg border border-[#25476B] bg-[#17324D] px-3 py-2 text-xs text-white"
              />
              <input
                type="text"
                value={ovMaintMsg}
                onChange={(e) => setOvMaintMsg(e.target.value)}
                placeholder="Message maintenance dédié (optionnel)"
                className="rounded-lg border border-[#25476B] bg-[#17324D] px-3 py-2 text-xs text-white"
              />
              <input
                type="text"
                value={ovNotes}
                onChange={(e) => setOvNotes(e.target.value)}
                placeholder="Note interne Admin"
                className="rounded-lg border border-[#25476B] bg-[#17324D] px-3 py-2 text-xs text-white"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
              {FEATURE_FLAG_KEYS.map((k) => (
                <label key={k} className="block space-y-1 text-[11px]">
                  <span className="text-[#9EB8D4] truncate block">{FEATURE_FLAG_LABELS[k]}</span>
                  <select
                    value={ovFlags[k]}
                    onChange={(e) =>
                      setOvFlags((prev) => ({
                        ...prev,
                        [k]: e.target.value as 'inherit' | 'on' | 'off',
                      }))
                    }
                    className="w-full rounded-lg border border-[#25476B] bg-[#17324D] px-2 py-1.5 text-[11px] text-white"
                  >
                    <option value="inherit">Global</option>
                    <option value="on">ON</option>
                    <option value="off">OFF</option>
                  </select>
                </label>
              ))}
            </div>

            {ovNotice && (
              <div
                className={`rounded-xl border px-3.5 py-2.5 text-xs ${
                  ovNotice.ok
                    ? 'border-[#1E6B47] bg-[#134E32] text-[#C8F7DC]'
                    : 'border-[#7A2A2A] bg-[#4A1818] text-[#FAD4D4]'
                }`}
              >
                {ovNotice.text}
              </div>
            )}

            <button
              type="submit"
              disabled={savingOv}
              className="px-4 py-2 rounded-xl bg-[#087E83] hover:bg-[#0A989E] disabled:opacity-50 text-white text-xs font-bold"
            >
              {savingOv ? 'Enregistrement…' : 'Enregistrer la surcharge boutique'}
            </button>
          </>
        )}
      </form>
    </div>
  );
};

// =========================================================================
// 2. REGISTERED DEVICES PANEL (REVOKE / RESTORE WITH MANDATORY REASON)
// =========================================================================

export const AdminDevicesPanel: React.FC<{
  devices: RegisteredDeviceRecord[];
  onRevokeOrRestoreDevice: AdminRemoteControlActions['onRevokeOrRestoreDevice'];
}> = ({ devices, onRevokeOrRestoreDevice }) => {
  const [search, setSearch] = useState('');
  const [filterStatus, setFilterStatus] = useState<'all' | 'active' | 'revoked'>('all');
  const [targetDevice, setTargetDevice] = useState<RegisteredDeviceRecord | null>(null);
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return devices.filter((d) => {
      if (filterStatus === 'active' && d.revoked) return false;
      if (filterStatus === 'revoked' && !d.revoked) return false;
      if (!q) return true;
      return (
        d.boutiqueName.toLowerCase().includes(q) ||
        d.deviceName.toLowerCase().includes(q) ||
        d.deviceId.toLowerCase().includes(q) ||
        d.platform.toLowerCase().includes(q)
      );
    });
  }, [devices, search, filterStatus]);

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetDevice) return;
    if (reason.trim().length < 5) {
      setFeedback({ ok: false, text: 'Motif obligatoire (minimum 5 caractères).' });
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      const nextRevoked = !targetDevice.revoked;
      await onRevokeOrRestoreDevice({
        deviceId: targetDevice.deviceId,
        revoked: nextRevoked,
        reason: reason.trim(),
      });
      setFeedback({
        ok: true,
        text: nextRevoked
          ? `Appareil ${targetDevice.deviceName} révoqué à distance (données locales préservées).`
          : `Appareil ${targetDevice.deviceName} restauré.`,
      });
      setTargetDevice(null);
      setReason('');
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Erreur lors de la mise à jour.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4 text-[#E8EEF6]">
      <div className="rounded-2xl border border-[#25476B] bg-[#102438] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-display font-bold text-white">Appareils enregistrés</h2>
          <p className="text-xs text-[#9EB8D4]">
            La révocation déconnecte uniquement la session Cloud. Aucune donnée locale n’est jamais effacée.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher boutique ou appareil…"
            className="rounded-xl border border-[#25476B] bg-[#17324D] px-3 py-2 text-xs text-white"
          />
          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value as 'all' | 'active' | 'revoked')}
            className="rounded-xl border border-[#25476B] bg-[#17324D] px-3 py-2 text-xs text-white"
          >
            <option value="all">Tous ({devices.length})</option>
            <option value="active">Actifs ({devices.filter((d) => !d.revoked).length})</option>
            <option value="revoked">Révoqués ({devices.filter((d) => d.revoked).length})</option>
          </select>
        </div>
      </div>

      {feedback && (
        <div
          className={`rounded-xl border px-3.5 py-2.5 text-xs ${
            feedback.ok
              ? 'border-[#1E6B47] bg-[#134E32] text-[#C8F7DC]'
              : 'border-[#7A2A2A] bg-[#4A1818] text-[#FAD4D4]'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {targetDevice && (
        <form
          onSubmit={handleConfirm}
          className="rounded-2xl border border-[#F3C87D]/60 bg-[#452809]/60 p-4 space-y-3"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5 text-xs">
              <ShieldAlert className="w-5 h-5 text-[#F3C87D] shrink-0 mt-0.5" />
              <div>
                <p className="font-bold text-white">
                  {targetDevice.revoked ? 'Restaurer l’appareil' : 'Révoquer l’appareil'} :{' '}
                  {targetDevice.deviceName} ({targetDevice.boutiqueName})
                </p>
                <p className="text-[#F3C87D]">
                  Motif obligatoire enregistré dans le journal d’audit. Données locales intactes.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setTargetDevice(null)}
              className="text-xs font-semibold text-[#E8EEF6] underline"
            >
              Annuler
            </button>
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Ex. Téléphone perdu signalé par le propriétaire"
              className="flex-1 rounded-xl border border-[#25476B] bg-[#102438] px-3 py-2 text-xs text-white"
            />
            <button
              type="submit"
              disabled={submitting}
              className={`px-4 py-2 rounded-xl text-xs font-bold text-white ${
                targetDevice.revoked ? 'bg-[#134E32] hover:bg-[#196642]' : 'bg-[#B83737] hover:bg-[#992D2D]'
              }`}
            >
              {submitting
                ? 'Traitement…'
                : targetDevice.revoked
                  ? 'Confirmer la restauration'
                  : 'Confirmer la révocation'}
            </button>
          </div>
        </form>
      )}

      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-[#25476B] bg-[#102438] p-8 text-center text-xs text-[#9EB8D4]">
          Aucun appareil enregistré correspondant à ce filtre.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {filtered.map((d) => (
            <div
              key={d.deviceId}
              className={`rounded-2xl border p-4 space-y-2.5 ${
                d.revoked
                  ? 'border-[#7A2A2A] bg-[#2D1418]'
                  : 'border-[#25476B] bg-[#102438]'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-[#17324D] border border-[#25476B] flex items-center justify-center shrink-0">
                    {d.platform === 'desktop' ? (
                      <Laptop className="w-4 h-4 text-[#087E83]" />
                    ) : (
                      <Smartphone className="w-4 h-4 text-[#DFBE6D]" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-white truncate">{d.deviceName}</p>
                    <p className="text-xs text-[#C6DAEE] truncate">
                      {d.boutiqueName} · <span className="font-mono">{d.platform}</span> · v{d.appVersion}
                    </p>
                  </div>
                </div>
                <span
                  className={`px-2 py-0.5 rounded-lg text-[10px] font-bold shrink-0 ${
                    d.revoked
                      ? 'bg-[#4A1818] text-[#FAD4D4] border border-[#7A2A2A]'
                      : 'bg-[#134E32] text-[#C8F7DC] border border-[#1E6B47]'
                  }`}
                >
                  {d.revoked ? 'Révoqué' : 'Actif'}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-[11px] text-[#9EB8D4] bg-[#17324D]/60 rounded-xl p-2.5">
                <div>
                  <span className="block text-[#7E9CB9]">Dernière activité</span>
                  <span className="font-mono text-[#E8EEF6]">{formatDateTimeShort(d.lastSeenAt)}</span>
                </div>
                <div>
                  <span className="block text-[#7E9CB9]">Dernière synchro</span>
                  <span className="font-mono text-[#E8EEF6]">{formatDateTimeShort(d.lastSyncedAt)}</span>
                </div>
                <div>
                  <span className="block text-[#7E9CB9]">ID appareil</span>
                  <span className="font-mono text-[#E8EEF6] truncate block">{d.deviceId}</span>
                </div>
                <div>
                  <span className="block text-[#7E9CB9]">Erreurs synchro</span>
                  <span className={`font-mono font-bold ${d.syncErrorCount > 0 ? 'text-[#F3C87D]' : 'text-[#72D6A3]'}`}>
                    {d.syncErrorCount}
                  </span>
                </div>
              </div>

              {d.lastSyncError && (
                <p className="text-[11px] text-[#F3C87D] bg-[#452809]/60 border border-[#7A5218] rounded-lg px-2.5 py-1.5">
                  Dernière erreur : {d.lastSyncError}
                </p>
              )}
              {d.revoked && d.revokedReason && (
                <p className="text-[11px] text-[#FAD4D4] bg-[#4A1818]/70 border border-[#7A2A2A] rounded-lg px-2.5 py-1.5">
                  Motif de révocation : {d.revokedReason}
                </p>
              )}

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setTargetDevice(d);
                    setReason('');
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold ${
                    d.revoked
                      ? 'bg-[#134E32] hover:bg-[#196642] text-[#C8F7DC]'
                      : 'bg-[#4A1818] hover:bg-[#612020] text-[#FAD4D4] border border-[#7A2A2A]'
                  }`}
                >
                  {d.revoked ? (
                    <>
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Restaurer</span>
                    </>
                  ) : (
                    <>
                      <ShieldAlert className="w-3.5 h-3.5" />
                      <span>Révoquer</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

// =========================================================================
// 3. ALLOWLISTED REMOTE COMMANDS PANEL + EXPANDABLE RECEIPTS
// =========================================================================

const CommandReceiptsDrawer: React.FC<{ commandId: string }> = ({ commandId }) => {
  const [receipts, setReceipts] = useState<RemoteCommandReceipt[]>([]);
  useEffect(() => {
    const unsub = subscribeCommandReceipts(commandId, setReceipts);
    return () => unsub();
  }, [commandId]);

  if (receipts.length === 0) {
    return (
      <p className="text-[11px] text-[#9EB8D4] italic">
        Aucun accusé de réception reçu pour l’instant.
      </p>
    );
  }
  return (
    <div className="space-y-1.5">
      {receipts.map((r) => (
        <div
          key={r.receiptId}
          className="rounded-lg border border-[#25476B] bg-[#102438] px-3 py-2 text-[11px] space-y-1"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-[#DFBE6D]">
              {r.boutiqueId} · {r.deviceId}
            </span>
            <span className="text-[#72D6A3] font-bold">
              {r.status} · {formatDateTimeShort(r.executedAt)}
            </span>
          </div>
          <p className="text-[#E8EEF6]">{r.resultMessage}</p>
          {r.diagnosticSummary && (
            <p className="font-mono text-[#9EB8D4] bg-[#0A1826] rounded px-2 py-1">
              {r.diagnosticSummary}
            </p>
          )}
        </div>
      ))}
    </div>
  );
};

export const AdminRemoteCommandsPanel: React.FC<{
  commands: RemoteCommandRecord[];
  merchants: AdminMerchantRecord[];
  devices: RegisteredDeviceRecord[];
  preselectedBoutiqueId?: string | null;
  onSendCommand: AdminRemoteControlActions['onSendCommand'];
  onUpdateCommandStatus: AdminRemoteControlActions['onUpdateCommandStatus'];
}> = ({
  commands,
  merchants,
  devices,
  preselectedBoutiqueId = null,
  onSendCommand,
  onUpdateCommandStatus,
}) => {
  const [type, setType] = useState<RemoteCommandType>('refresh_config');
  const [targetScope, setTargetScope] = useState<RemoteCommandScope>(
    preselectedBoutiqueId ? 'boutique' : 'all',
  );
  const [targetBoutiqueId, setTargetBoutiqueId] = useState(preselectedBoutiqueId || '');
  const [targetDeviceId, setTargetDeviceId] = useState('');
  const [ttlHours, setTtlHours] = useState(24);
  const [reason, setReason] = useState('');
  const [payloadTitle, setPayloadTitle] = useState('');
  const [payloadMessage, setPayloadMessage] = useState('');
  const [payloadSeverity, setPayloadSeverity] = useState<RemoteAnnouncementSeverity>('info');
  const [payloadMaintenance, setPayloadMaintenance] = useState(true);
  const [payloadFeatureKey, setPayloadFeatureKey] = useState<keyof FeatureFlagsConfig>('assistantEnabled');
  const [payloadFeatureEnabled, setPayloadFeatureEnabled] = useState(false);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  useEffect(() => {
    if (preselectedBoutiqueId) {
      setTargetScope('boutique');
      setTargetBoutiqueId(preselectedBoutiqueId);
    }
  }, [preselectedBoutiqueId]);

  const cmdMeta = REMOTE_COMMAND_LABELS[type];
  const devicesForTarget = useMemo(
    () =>
      targetScope === 'boutique' && targetBoutiqueId
        ? devices.filter((d) => d.boutiqueId === targetBoutiqueId)
        : devices,
    [devices, targetScope, targetBoutiqueId],
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    const payload: RemoteCommandPayload = {};
    if (type === 'show_announcement') {
      payload.title = payloadTitle;
      payload.message = payloadMessage;
      payload.severity = payloadSeverity;
    } else if (type === 'set_maintenance') {
      payload.maintenanceMode = payloadMaintenance;
      if (payloadMessage.trim()) payload.message = payloadMessage;
    } else if (type === 'toggle_feature') {
      payload.featureKey = payloadFeatureKey;
      payload.featureEnabled = payloadFeatureEnabled;
    }

    setSending(true);
    try {
      const cmdId = await onSendCommand({
        type,
        targetScope,
        targetBoutiqueId: targetScope === 'boutique' ? targetBoutiqueId : undefined,
        targetDeviceId: targetDeviceId || undefined,
        payload,
        reason,
        ttlHours,
      });
      setNotice({
        ok: true,
        text: `Commande sécurisée ${cmdId} envoyée et journalisée dans l’audit.`,
      });
      setReason('');
      setPayloadTitle('');
      setPayloadMessage('');
    } catch (err) {
      setNotice({
        ok: false,
        text: err instanceof Error ? err.message : 'Échec de l’envoi de la commande.',
      });
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-5 text-[#E8EEF6]">
      <form
        onSubmit={handleSubmit}
        className="rounded-2xl border border-[#25476B] bg-[#102438] p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#25476B] pb-3">
          <div className="flex items-center gap-2.5">
            <TerminalSquare className="w-5 h-5 text-[#087E83]" />
            <div>
              <h2 className="text-base font-display font-bold text-white">
                Envoyer une commande distante autorisée
              </h2>
              <p className="text-xs text-[#9EB8D4]">
                Liste blanche stricte (7 commandes). Aucune exécution de code, aucun terminal, aucune suppression.
              </p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#134E32] border border-[#1E6B47] text-[11px] font-bold text-[#C8F7DC]">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Allowlist active</span>
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <label className="block space-y-1 text-xs md:col-span-2">
            <span className="font-semibold text-[#C6DAEE]">Type de commande</span>
            <select
              value={type}
              onChange={(e) => setType(e.target.value as RemoteCommandType)}
              className="w-full rounded-xl border border-[#25476B] bg-[#17324D] px-3 py-2 text-xs text-white"
            >
              {ALLOWED_REMOTE_COMMAND_TYPES.map((t) => (
                <option key={t} value={t}>
                  {REMOTE_COMMAND_LABELS[t].label} ({t})
                </option>
              ))}
            </select>
            <p className="text-[11px] text-[#9EB8D4]">{cmdMeta.description}</p>
          </label>
          <label className="block space-y-1 text-xs">
            <span className="font-semibold text-[#C6DAEE]">Expiration (heures)</span>
            <input
              type="number"
              min={1}
              max={720}
              value={ttlHours}
              onChange={(e) => setTtlHours(Math.max(1, Number(e.target.value) || 24))}
              className="w-full rounded-xl border border-[#25476B] bg-[#17324D] px-3 py-2 text-xs font-mono text-white"
            />
          </label>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <label className="block space-y-1 text-xs">
            <span className="font-semibold text-[#C6DAEE]">Portée</span>
            <select
              value={targetScope}
              onChange={(e) => setTargetScope(e.target.value as RemoteCommandScope)}
              className="w-full rounded-xl border border-[#25476B] bg-[#17324D] px-3 py-2 text-xs text-white"
            >
              <option value="all">Toutes les boutiques</option>
              <option value="boutique">Une boutique ciblée</option>
            </select>
          </label>
          {targetScope === 'boutique' && (
            <label className="block space-y-1 text-xs">
              <span className="font-semibold text-[#C6DAEE]">Boutique cible</span>
              <select
                value={targetBoutiqueId}
                onChange={(e) => setTargetBoutiqueId(e.target.value)}
                className="w-full rounded-xl border border-[#25476B] bg-[#17324D] px-3 py-2 text-xs text-white"
              >
                <option value="">— Choisir —</option>
                {merchants.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.boutiqueName} ({m.city || 'BF'})
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="block space-y-1 text-xs">
            <span className="font-semibold text-[#C6DAEE]">Appareil spécifique (optionnel)</span>
            <select
              value={targetDeviceId}
              onChange={(e) => setTargetDeviceId(e.target.value)}
              className="w-full rounded-xl border border-[#25476B] bg-[#17324D] px-3 py-2 text-xs text-white"
            >
              <option value="">Tous les appareils de la cible</option>
              {devicesForTarget.map((d) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.deviceName} · {d.boutiqueName}
                </option>
              ))}
            </select>
          </label>
        </div>

        {/* Dynamic Payload Fields */}
        {type === 'show_announcement' && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 rounded-xl border border-[#25476B] bg-[#17324D]/60 p-3">
            <input
              type="text"
              value={payloadTitle}
              onChange={(e) => setPayloadTitle(e.target.value)}
              placeholder="Titre de l’annonce"
              className="md:col-span-2 rounded-lg border border-[#25476B] bg-[#102438] px-3 py-2 text-xs text-white"
            />
            <select
              value={payloadSeverity}
              onChange={(e) => setPayloadSeverity(e.target.value as RemoteAnnouncementSeverity)}
              className="rounded-lg border border-[#25476B] bg-[#102438] px-3 py-2 text-xs text-white"
            >
              <option value="info">Info</option>
              <option value="warning">Avertissement</option>
              <option value="critical">Critique</option>
            </select>
            <textarea
              rows={2}
              value={payloadMessage}
              onChange={(e) => setPayloadMessage(e.target.value)}
              placeholder="Contenu texte brut de l’annonce…"
              className="md:col-span-3 rounded-lg border border-[#25476B] bg-[#102438] px-3 py-2 text-xs text-white"
            />
          </div>
        )}

        {type === 'set_maintenance' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 rounded-xl border border-[#25476B] bg-[#17324D]/60 p-3">
            <label className="inline-flex items-center gap-2 text-xs font-bold text-[#F3C87D]">
              <input
                type="checkbox"
                checked={payloadMaintenance}
                onChange={(e) => setPayloadMaintenance(e.target.checked)}
              />
              <span>Activer le bandeau maintenance</span>
            </label>
            <input
              type="text"
              value={payloadMessage}
              onChange={(e) => setPayloadMessage(e.target.value)}
              placeholder="Message de maintenance optionnel"
              className="rounded-lg border border-[#25476B] bg-[#102438] px-3 py-2 text-xs text-white"
            />
          </div>
        )}

        {type === 'toggle_feature' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 rounded-xl border border-[#25476B] bg-[#17324D]/60 p-3">
            <select
              value={payloadFeatureKey}
              onChange={(e) => setPayloadFeatureKey(e.target.value as keyof FeatureFlagsConfig)}
              className="rounded-lg border border-[#25476B] bg-[#102438] px-3 py-2 text-xs text-white"
            >
              {FEATURE_FLAG_KEYS.map((k) => (
                <option key={k} value={k}>
                  {FEATURE_FLAG_LABELS[k]}
                </option>
              ))}
            </select>
            <label className="inline-flex items-center gap-2 text-xs font-bold text-white">
              <input
                type="checkbox"
                checked={payloadFeatureEnabled}
                onChange={(e) => setPayloadFeatureEnabled(e.target.checked)}
              />
              <span>{payloadFeatureEnabled ? 'Activer le module' : 'Désactiver le module'}</span>
            </label>
          </div>
        )}

        <label className="block space-y-1 text-xs">
          <span className="font-semibold text-[#C6DAEE]">Motif obligatoire (journal d’audit)</span>
          <input
            type="text"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Ex. Rafraîchissement des tarifs après mise à jour globale"
            className="w-full rounded-xl border border-[#25476B] bg-[#17324D] px-3 py-2 text-xs text-white"
          />
        </label>

        {notice && (
          <div
            className={`rounded-xl border px-3.5 py-2.5 text-xs ${
              notice.ok
                ? 'border-[#1E6B47] bg-[#134E32] text-[#C8F7DC]'
                : 'border-[#7A2A2A] bg-[#4A1818] text-[#FAD4D4]'
            }`}
          >
            {notice.text}
          </div>
        )}

        <button
          type="submit"
          disabled={sending}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#087E83] hover:bg-[#0A989E] disabled:opacity-50 text-white text-xs font-bold"
        >
          <Send className="w-3.5 h-3.5" />
          <span>{sending ? 'Envoi…' : 'Envoyer la commande'}</span>
        </button>
      </form>

      {/* HISTORY & RECEIPTS */}
      <div className="space-y-2.5">
        <h3 className="text-sm font-display font-bold text-white">
          Historique des commandes ({commands.length})
        </h3>
        {commands.length === 0 ? (
          <div className="rounded-2xl border border-[#25476B] bg-[#102438] p-6 text-center text-xs text-[#9EB8D4]">
            Aucune commande distante envoyée.
          </div>
        ) : (
          commands.map((cmd) => {
            const expired = isRemoteCommandExpired(cmd.expiresAt);
            const isExpanded = expandedId === cmd.commandId;
            return (
              <div
                key={cmd.commandId}
                className="rounded-2xl border border-[#25476B] bg-[#102438] p-4 space-y-2.5"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-0.5 min-w-0">
                    <p className="text-xs font-bold text-white flex flex-wrap items-center gap-2">
                      <span>{REMOTE_COMMAND_LABELS[cmd.type]?.label || cmd.type}</span>
                      <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-[#17324D] text-[#DFBE6D]">
                        {cmd.commandId}
                      </span>
                    </p>
                    <p className="text-[11px] text-[#9EB8D4]">
                      Cible : {cmd.targetScope === 'all' ? 'Toutes les boutiques' : cmd.targetBoutiqueId}
                      {cmd.targetDeviceId ? ` · Appareil ${cmd.targetDeviceId}` : ''} · Expire :{' '}
                      {formatDateTimeShort(cmd.expiresAt)}
                    </p>
                    <p className="text-xs text-[#C6DAEE]">Motif : {cmd.reason}</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`px-2 py-0.5 rounded-lg text-[10px] font-bold ${
                        cmd.status === 'expiree' || expired
                          ? 'bg-[#452809] text-[#F3C87D]'
                          : cmd.status === 'executee'
                            ? 'bg-[#134E32] text-[#C8F7DC]'
                            : cmd.status === 'refusee'
                              ? 'bg-[#4A1818] text-[#FAD4D4]'
                              : 'bg-[#17324D] text-[#DFBE6D]'
                      }`}
                    >
                      {expired && cmd.status === 'en_attente' ? 'expirée' : cmd.status}
                    </span>
                    {cmd.status === 'en_attente' && !expired && (
                      <button
                        type="button"
                        onClick={() => void onUpdateCommandStatus(cmd.commandId, 'expiree')}
                        className="px-2 py-1 rounded-lg border border-[#7A2A2A] bg-[#4A1818] text-[#FAD4D4] text-[10px] font-bold"
                      >
                        Annuler
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setExpandedId(isExpanded ? null : cmd.commandId)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#17324D] text-xs font-semibold text-white"
                    >
                      <span>Reçus</span>
                      {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>
                {isExpanded && (
                  <div className="pt-2 border-t border-[#25476B]">
                    <CommandReceiptsDrawer commandId={cmd.commandId} />
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};

// Re-export mini KPI strip used in Admin Overview
export const AdminRemoteOverviewStrip: React.FC<{
  state: AdminRemoteControlState;
  onOpenTab: (tab: 'remote_config' | 'devices' | 'commands') => void;
}> = ({ state, onOpenTab }) => {
  const activeDevices = state.devices.filter((d) => !d.revoked).length;
  const revokedDevices = state.devices.filter((d) => d.revoked).length;
  const activeCommands = state.commands.filter(
    (c) => c.status === 'en_attente' && !isRemoteCommandExpired(c.expiresAt),
  ).length;
  const errorDevices = state.devices.filter((d) => d.syncErrorCount > 0).length;
  const maintOn = Boolean(state.globalConfig?.maintenanceMode);
  const servicesUp = state.globalConfig?.onlineServicesAvailable !== false;

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
      <button
        type="button"
        onClick={() => onOpenTab('devices')}
        className="text-left rounded-xl border border-[#25476B] bg-[#102438] hover:border-[#087E83] p-4 transition-colors"
      >
        <p className="text-[11px] font-semibold text-[#9EB8D4] flex items-center gap-1.5">
          <Smartphone className="w-3.5 h-3.5 text-[#087E83]" />
          <span>Appareils actifs</span>
        </p>
        <p className="text-2xl font-mono font-bold text-white mt-1 tabular-nums">{activeDevices}</p>
        <p className="text-[11px] text-[#F3C87D] mt-0.5">{revokedDevices} révoqué(s)</p>
      </button>

      <button
        type="button"
        onClick={() => onOpenTab('commands')}
        className="text-left rounded-xl border border-[#25476B] bg-[#102438] hover:border-[#087E83] p-4 transition-colors"
      >
        <p className="text-[11px] font-semibold text-[#9EB8D4] flex items-center gap-1.5">
          <TerminalSquare className="w-3.5 h-3.5 text-[#DFBE6D]" />
          <span>Commandes actives</span>
        </p>
        <p className="text-2xl font-mono font-bold text-white mt-1 tabular-nums">{activeCommands}</p>
        <p className="text-[11px] text-[#9EB8D4] mt-0.5">{state.commands.length} au total</p>
      </button>

      <button
        type="button"
        onClick={() => onOpenTab('remote_config')}
        className="text-left rounded-xl border border-[#25476B] bg-[#102438] hover:border-[#087E83] p-4 transition-colors"
      >
        <p className="text-[11px] font-semibold text-[#9EB8D4] flex items-center gap-1.5">
          {servicesUp && !maintOn ? (
            <Wifi className="w-3.5 h-3.5 text-[#72D6A3]" />
          ) : (
            <WifiOff className="w-3.5 h-3.5 text-[#F3C87D]" />
          )}
          <span>Services en ligne</span>
        </p>
        <p className="text-lg font-display font-bold text-white mt-1">
          {maintOn ? 'Maintenance' : servicesUp ? 'Opérationnels' : 'Dégradés'}
        </p>
        <p className="text-[11px] text-[#9EB8D4] mt-0.5">
          Config v{state.globalConfig?.configVersion ?? 1} ·{' '}
          {state.overrides.filter((o) => o.enabled).length} surcharge(s)
        </p>
      </button>

      <button
        type="button"
        onClick={() => onOpenTab('devices')}
        className="text-left rounded-xl border border-[#25476B] bg-[#102438] hover:border-[#087E83] p-4 transition-colors"
      >
        <p className="text-[11px] font-semibold text-[#9EB8D4] flex items-center gap-1.5">
          {errorDevices > 0 ? (
            <AlertTriangle className="w-3.5 h-3.5 text-[#F3C87D]" />
          ) : (
            <CheckCircle2 className="w-3.5 h-3.5 text-[#72D6A3]" />
          )}
          <span>Erreurs de synchro</span>
        </p>
        <p className={`text-2xl font-mono font-bold mt-1 tabular-nums ${errorDevices > 0 ? 'text-[#F3C87D]' : 'text-[#72D6A3]'}`}>
          {errorDevices}
        </p>
        <p className="text-[11px] text-[#9EB8D4] mt-0.5">appareil(s) concerné(s)</p>
      </button>
    </div>
  );
};
