import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Ban,
  CheckCircle2,
  Clock,
  CreditCard,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  Smartphone,
  Store,
  X,
} from 'lucide-react';
import type { SubscriptionPlan } from '../../types/boutika';
import {
  fetchAdminApkShops,
  sendAdminApkCommand,
  toggleAdminApkDeviceRevocation,
  updateAdminApkShopStatus,
  validateAdminApkSubscription,
  type ApkAuditLogView,
  type ApkRegistryStats,
  type ApkShopAccountStatus,
  type ApkShopAdminView,
} from '../../services/apkRegistryClient';
import { isAdminSessionInvalidCode } from '../../services/adminSecurityApi';
import { isValidProfilePhotoDataUrl } from '../../utils/profilePhoto';

function getAvatarInitials(name: string): string {
  const parts = (name || 'B').trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return (parts[0] || 'B').slice(0, 2).toUpperCase();
}

const ShopAvatar: React.FC<{ name: string; photoDataUrl?: string; size?: 'sm' | 'md' }> = ({
  name,
  photoDataUrl,
  size = 'sm',
}) => {
  const dim = size === 'md' ? 'w-12 h-12 text-sm' : 'w-10 h-10 text-xs';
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
      {getAvatarInitials(name)}
    </span>
  );
};

interface ApkShopsAdminSectionProps {
  adminSessionToken: string;
  plans: SubscriptionPlan[];
  refreshNonce?: number;
  onSessionInvalidated?: (message: string) => void;
  onPendingCountChange?: (count: number) => void;
  onShopsSynced?: (shops: ApkShopAdminView[], stats: ApkRegistryStats) => void;
}

const STATUS_META: Record<
  ApkShopAccountStatus,
  { label: string; color: string; bg: string; border: string }
> = {
  actif: { label: 'Active', color: '#72D6A3', bg: '#134E32', border: '#1F6F49' },
  en_attente: { label: 'En attente', color: '#F3C87D', bg: '#452809', border: '#6B4011' },
  suspendu: { label: 'Suspendue', color: '#FAD4D4', bg: '#4A1818', border: '#7B2B2B' },
  bloque: { label: 'Bloquée', color: '#FF9E9E', bg: '#3B0F14', border: '#8C2332' },
};

function formatDateFr(iso?: string): string {
  if (!iso) return '—';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '—';
  try {
    return new Intl.DateTimeFormat('fr-FR', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ms));
  } catch {
    return iso.slice(0, 16).replace('T', ' ');
  }
}

export const ApkShopsAdminSection: React.FC<ApkShopsAdminSectionProps> = ({
  adminSessionToken,
  plans,
  refreshNonce = 0,
  onSessionInvalidated,
  onPendingCountChange,
  onShopsSynced,
}) => {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [shops, setShops] = useState<ApkShopAdminView[]>([]);
  const [auditLogs, setAuditLogs] = useState<ApkAuditLogView[]>([]);
  const [stats, setStats] = useState<ApkRegistryStats>({
    total: 0,
    active: 0,
    suspended: 0,
    blocked: 0,
    pending: 0,
    syncedRecently: 0,
    stale: 0,
    devicesCount: 0,
    pendingPaymentsCount: 0,
  });
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | ApkShopAccountStatus>('all');
  const [selectedShopId, setSelectedShopId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [pendingAction, setPendingAction] = useState<
    | { kind: 'status'; shop: ApkShopAdminView; targetStatus: ApkShopAccountStatus }
    | { kind: 'subscription'; shop: ApkShopAdminView; decision: 'approve_trial' | 'approve' | 'reject' }
    | { kind: 'device'; shop: ApkShopAdminView; deviceId: string; revoked: boolean }
    | { kind: 'command'; shop: ApkShopAdminView; cmdType: 'announcement' | 'refresh_config' }
    | null
  >(null);
  const [actionReason, setActionReason] = useState('');
  const [subPlanId, setSubPlanId] = useState('standard');
  const [subDays, setSubDays] = useState(30);

  const loadShops = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await fetchAdminApkShops(adminSessionToken, {
      search: search.trim() || undefined,
      status: statusFilter,
    });
    if (!res.ok) {
      if (isAdminSessionInvalidCode(res.code)) {
        onSessionInvalidated?.(res.error);
      }
      setError(res.error);
      setLoading(false);
      return;
    }
    setShops(res.shops);
    setStats(res.stats);
    setAuditLogs(res.auditLogs);
    onPendingCountChange?.(res.stats.pendingPaymentsCount + res.stats.pending);
    onShopsSynced?.(res.shops, res.stats);
    setLoading(false);
  }, [adminSessionToken, onPendingCountChange, onSessionInvalidated, onShopsSynced, search, statusFilter]);

  useEffect(() => {
    void loadShops();
  }, [loadShops, refreshNonce]);

  const selectedShop = useMemo(
    () => shops.find((s) => s.boutiqueId === selectedShopId) ?? null,
    [selectedShopId, shops],
  );

  const selectedShopLogs = useMemo(
    () =>
      selectedShop ? auditLogs.filter((l) => l.boutiqueId === selectedShop.boutiqueId).slice(0, 20) : [],
    [auditLogs, selectedShop],
  );

  const openSubscriptionDialog = (
    shop: ApkShopAdminView,
    decision: 'approve_trial' | 'approve' | 'reject',
  ) => {
    setActionReason('');
    if (decision === 'approve_trial') {
      setSubPlanId('decouverte');
      setSubDays(2);
      setPendingAction({ kind: 'subscription', shop, decision });
      return;
    }
    const preferredPlanId =
      shop.pendingPaymentRequest?.planId || shop.subscriptionPlanId || plans[0]?.id || 'standard';
    setSubPlanId(preferredPlanId);
    const matchedPlan = plans.find((p) => p.id === preferredPlanId);
    setSubDays(matchedPlan?.durationDays || 30);
    setPendingAction({ kind: 'subscription', shop, decision });
  };

  const handleConfirmPendingAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingAction || busy) return;
    setError(null);
    setNotice(null);
    setBusy(true);

    try {
      if (pendingAction.kind === 'status') {
        const res = await updateAdminApkShopStatus({
          adminSessionToken,
          boutiqueId: pendingAction.shop.boutiqueId,
          status: pendingAction.targetStatus,
          reason: actionReason.trim(),
        });
        if (!res.ok) {
          if (isAdminSessionInvalidCode(res.code)) onSessionInvalidated?.(res.error);
          setError(res.error);
          return;
        }
        setNotice(
          `Statut de « ${res.shop.shopName} » mis à jour : ${STATUS_META[res.shop.status].label}.`,
        );
      } else if (pendingAction.kind === 'subscription') {
        const res = await validateAdminApkSubscription({
          adminSessionToken,
          boutiqueId: pendingAction.shop.boutiqueId,
          decision: pendingAction.decision,
          planId: subPlanId,
          durationDays: Number(subDays) || 30,
          note: actionReason.trim(),
        });
        if (!res.ok) {
          if (isAdminSessionInvalidCode(res.code)) onSessionInvalidated?.(res.error);
          setError(res.error);
          return;
        }
        setNotice(
          pendingAction.decision === 'approve_trial'
            ? `Essai gratuit de 48 h activé pour « ${res.shop.shopName} ».`
            : pendingAction.decision === 'approve'
              ? `Abonnement de « ${res.shop.shopName} » validé jusqu’au ${res.shop.subscriptionExpirationDate.slice(0, 10)}.`
              : `Demande d’abonnement de « ${res.shop.shopName} » refusée.`,
        );
      } else if (pendingAction.kind === 'device') {
        const res = await toggleAdminApkDeviceRevocation({
          adminSessionToken,
          boutiqueId: pendingAction.shop.boutiqueId,
          deviceId: pendingAction.deviceId,
          revoked: pendingAction.revoked,
          reason: actionReason.trim(),
        });
        if (!res.ok) {
          if (isAdminSessionInvalidCode(res.code)) onSessionInvalidated?.(res.error);
          setError(res.error);
          return;
        }
        setNotice(
          pendingAction.revoked ? 'Appareil révoqué côté serveur.' : 'Appareil restauré.',
        );
      } else if (pendingAction.kind === 'command') {
        const res = await sendAdminApkCommand({
          adminSessionToken,
          scope: 'boutique',
          boutiqueId: pendingAction.shop.boutiqueId,
          type: pendingAction.cmdType,
          message: actionReason.trim(),
        });
        if (!res.ok) {
          if (isAdminSessionInvalidCode(res.code)) onSessionInvalidated?.(res.error);
          setError(res.error);
          return;
        }
        setNotice(
          pendingAction.cmdType === 'announcement'
            ? `Annonce envoyée à « ${pendingAction.shop.shopName} ».`
            : `Demande d’actualisation envoyée à « ${pendingAction.shop.shopName} ».`,
        );
      }
      setPendingAction(null);
      setActionReason('');
      await loadShops();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-display font-bold text-white flex items-center gap-2">
            <Store className="w-5 h-5 text-[#22B8B0]" />
            Boutiques APK & validation d’abonnements
          </h2>
          <p className="text-xs text-[#B7C9DA] mt-1">
            Registre central temps réel des boutiques téléphone + PIN synchronisées depuis l’APK Android.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadShops()}
          disabled={loading}
          className="min-h-[40px] px-3.5 py-2 rounded-xl border border-[#2D557C] bg-[#17324D] hover:bg-[#1E4062] text-xs font-semibold text-white inline-flex items-center gap-2 disabled:opacity-60"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          Actualiser
        </button>
      </div>

      {/* Statistiques réelles issues du serveur */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {[
          { label: 'Total APK', value: stats.total, color: '#FFFFFF' },
          { label: 'Actives', value: stats.active, color: '#72D6A3' },
          { label: 'En attente', value: stats.pending, color: '#F3C87D' },
          { label: 'Suspendues / Bloquées', value: stats.suspended + stats.blocked, color: '#FAD4D4' },
          { label: 'Paiements à valider', value: stats.pendingPaymentsCount, color: '#F3C87D' },
          { label: 'Appareils reliés', value: stats.devicesCount, color: '#9CC7EC' },
        ].map((kpi) => (
          <div
            key={kpi.label}
            className="rounded-xl border border-[#25476B] bg-[#17324D] p-3.5"
          >
            <div className="text-[11px] font-medium text-[#A6BDD2]">{kpi.label}</div>
            <div className="text-2xl font-display font-bold mt-1" style={{ color: kpi.color }}>
              {kpi.value}
            </div>
          </div>
        ))}
      </div>

      {error && (
        <div className="rounded-xl border border-[#7B2B2B] bg-[#4A1818] px-4 py-3 text-xs text-[#FAD4D4] flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-[#1F6F49] bg-[#134E32] px-4 py-3 text-xs text-[#C6F6DC] flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Recherche & filtres */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#8CA6BF] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher par nom, ID boutique, propriétaire, ville..."
            className="w-full min-h-[42px] pl-9 pr-3 rounded-xl border border-[#25476B] bg-[#102438] text-sm text-white placeholder-[#7D99B4] focus:outline-none focus:border-[#087E83]"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'all' | ApkShopAccountStatus)}
          className="min-h-[42px] px-3 rounded-xl border border-[#25476B] bg-[#102438] text-xs font-semibold text-white"
        >
          <option value="all">Tous les statuts</option>
          <option value="en_attente">En attente</option>
          <option value="actif">Actives</option>
          <option value="suspendu">Suspendues</option>
          <option value="bloque">Bloquées</option>
        </select>
      </div>

      {/* Liste dynamique des boutiques APK */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className={selectedShop ? 'lg:col-span-7 space-y-2.5' : 'lg:col-span-12 space-y-2.5'}>
          {!loading && shops.length === 0 && (
            <div className="rounded-2xl border border-[#25476B] bg-[#17324D] p-8 text-center">
              <Store className="w-8 h-8 text-[#6D8BA7] mx-auto mb-2" />
              <div className="text-sm font-semibold text-white">
                Aucune boutique APK synchronisée pour le moment
              </div>
              <p className="text-xs text-[#9CB4CA] mt-1 max-w-md mx-auto">
                Dès qu’un commerçant ouvre l’APK avec connexion Internet (et `VITE_API_BASE_URL`
                configuré dans le build Android), sa boutique apparaît ici automatiquement.
              </p>
            </div>
          )}

          {shops.map((shop) => {
            const st = STATUS_META[shop.status];
            const isSelected = shop.boutiqueId === selectedShopId;
            return (
              <button
                key={shop.boutiqueId}
                type="button"
                onClick={() => setSelectedShopId(shop.boutiqueId)}
                className="w-full text-left rounded-2xl border p-4 transition-colors"
                style={{
                  backgroundColor: isSelected ? '#1E3F60' : '#17324D',
                  borderColor: isSelected ? '#087E83' : '#25476B',
                }}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <ShopAvatar name={shop.shopName || shop.ownerName} photoDataUrl={shop.ownerPhotoDataUrl} size="sm" />
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-white flex flex-wrap items-center gap-2">
                        <span className="truncate">{shop.shopName}</span>
                        {shop.pendingPaymentRequest && (
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-[#452809] text-[#F3C87D] border border-[#6B4011]">
                            Paiement en attente
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] font-mono text-[#9CB4CA] mt-0.5 truncate">
                        {shop.boutiqueId} · {shop.ownerName}
                        {shop.ownerPhoneMasked ? ` · ${shop.ownerPhoneMasked}` : ''}
                        {shop.ownerEmailMasked ? ` · ${shop.ownerEmailMasked}` : ''}
                        {shop.authProvider === 'google'
                          ? ' · Google'
                          : shop.authProvider === 'email'
                            ? ' · E-mail'
                            : shop.authProvider === 'phone_pin'
                              ? ' · Tél+PIN'
                              : ''}
                      </div>
                    </div>
                  </div>
                  <span
                    className="text-[11px] font-semibold px-2.5 py-1 rounded-lg border"
                    style={{
                      color: st.color,
                      backgroundColor: st.bg,
                      borderColor: st.border,
                    }}
                  >
                    {st.label}
                  </span>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#B7C9DA]">
                  <span className="inline-flex items-center gap-1">
                    <CreditCard className="w-3.5 h-3.5" />
                    {shop.subscriptionPlanId} · {shop.subscriptionStatus}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Smartphone className="w-3.5 h-3.5" />
                    {shop.devices.length} appareil(s)
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" />
                    {shop.syncStatus === 'synced' ? 'Synchronisée' : 'Injoignable >15 min'} ·{' '}
                    {formatDateFr(shop.lastSeenAt)}
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        {/* Fiche détaillée de la boutique sélectionnée */}
        {selectedShop && (
          <div className="lg:col-span-5 rounded-2xl border border-[#25476B] bg-[#17324D] p-4 sm:p-5 space-y-4 h-fit">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <ShopAvatar
                  name={selectedShop.shopName || selectedShop.ownerName}
                  photoDataUrl={selectedShop.ownerPhotoDataUrl}
                  size="md"
                />
                <div className="min-w-0">
                  <h3 className="text-base font-display font-bold text-white truncate">
                    {selectedShop.shopName}
                  </h3>
                  <div className="text-[11px] font-mono text-[#9CB4CA] mt-0.5 truncate">
                    {selectedShop.boutiqueId}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedShopId(null)}
                className="p-1.5 rounded-lg text-[#9CB4CA] hover:bg-[#234567]"
                aria-label="Fermer la fiche"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-xl bg-[#102438] p-2.5">
                <div className="text-[#8CA6BF] text-[10px]">Propriétaire</div>
                <div className="text-white font-semibold mt-0.5">{selectedShop.ownerName}</div>
              </div>
              <div className="rounded-xl bg-[#102438] p-2.5">
                <div className="text-[#8CA6BF] text-[10px]">Téléphone</div>
                <div className="text-white font-semibold mt-0.5">
                  {selectedShop.ownerPhoneMasked || '—'}
                </div>
              </div>
              <div className="rounded-xl bg-[#102438] p-2.5">
                <div className="text-[#8CA6BF] text-[10px]">E-mail vérifié</div>
                <div className="text-white font-semibold mt-0.5 truncate">
                  {selectedShop.ownerEmailMasked || '—'}
                </div>
              </div>
              <div className="rounded-xl bg-[#102438] p-2.5">
                <div className="text-[#8CA6BF] text-[10px]">Connexion</div>
                <div className="text-white font-semibold mt-0.5">
                  {selectedShop.authProvider === 'google'
                    ? 'Google vérifié'
                    : selectedShop.authProvider === 'email'
                      ? 'E-mail / mot de passe'
                      : selectedShop.authProvider === 'phone_pin'
                        ? 'Téléphone + PIN'
                        : selectedShop.accountMode === 'firebase'
                          ? 'Firebase'
                          : 'Locale'}
                </div>
              </div>
              <div className="rounded-xl bg-[#102438] p-2.5">
                <div className="text-[#8CA6BF] text-[10px]">Première synchro</div>
                <div className="text-white mt-0.5">{formatDateFr(selectedShop.firstSeenAt)}</div>
              </div>
              <div className="rounded-xl bg-[#102438] p-2.5">
                <div className="text-[#8CA6BF] text-[10px]">Dernière activité</div>
                <div className="text-white mt-0.5">{formatDateFr(selectedShop.lastSeenAt)}</div>
              </div>
            </div>

            {/* Abonnement & demande de paiement */}
            <div className="rounded-xl border border-[#25476B] bg-[#102438] p-3.5 space-y-2.5">
              <div className="text-xs font-bold text-white flex items-center gap-1.5">
                <CreditCard className="w-4 h-4 text-[#22B8B0]" />
                Abonnement : {selectedShop.subscriptionPlanId} ({selectedShop.subscriptionStatus})
              </div>
              <div className="text-[11px] text-[#A6BDD2]">
                Expire le : {formatDateFr(selectedShop.subscriptionExpirationDate)}
              </div>
              {selectedShop.pendingPaymentRequest && (
                <div className="rounded-lg border border-[#6B4011] bg-[#452809] p-2.5 text-[11px] text-[#FBE0A8]">
                  <div className="font-bold">
                    Demande en attente : {selectedShop.pendingPaymentRequest.planId} (
                    {selectedShop.pendingPaymentRequest.amountXof.toLocaleString('fr-FR')} FCFA)
                  </div>
                  <div>
                    {selectedShop.pendingPaymentRequest.provider} · Réf :{' '}
                    <span className="font-mono">{selectedShop.pendingPaymentRequest.reference}</span>
                  </div>
                </div>
              )}
              <div className="flex flex-wrap gap-2 pt-1">
                {selectedShop.status === 'en_attente' &&
                  selectedShop.subscriptionStatus === 'En attente de paiement' && (
                    <button
                      type="button"
                      onClick={() => openSubscriptionDialog(selectedShop, 'approve_trial')}
                      className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#134E32] border border-[#1F6F49] hover:bg-[#196340] text-xs font-semibold text-[#72D6A3]"
                    >
                      Accorder essai 48h
                    </button>
                  )}
                <button
                  type="button"
                  onClick={() => openSubscriptionDialog(selectedShop, 'approve')}
                  className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#087E83] hover:bg-[#0A9399] text-xs font-semibold text-white"
                >
                  Valider / Activer abonnement
                </button>
                {selectedShop.pendingPaymentRequest && (
                  <button
                    type="button"
                    onClick={() => openSubscriptionDialog(selectedShop, 'reject')}
                    className="min-h-[36px] px-3 py-1.5 rounded-lg border border-[#7B2B2B] bg-[#4A1818] text-xs font-semibold text-[#FAD4D4]"
                  >
                    Refuser paiement
                  </button>
                )}
              </div>
            </div>

            {/* Contrôle du compte */}
            <div className="space-y-2">
              <div className="text-xs font-bold text-white">Contrôle du compte</div>
              {selectedShop.statusReason && (
                <div className="text-[11px] text-[#F3C87D] bg-[#452809] border border-[#6B4011] rounded-lg px-2.5 py-1.5">
                  Motif actif : {selectedShop.statusReason}
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                {selectedShop.status !== 'actif' && (
                  <button
                    type="button"
                    onClick={() => {
                      setActionReason('');
                      setPendingAction({ kind: 'status', shop: selectedShop, targetStatus: 'actif' });
                    }}
                    className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#134E32] border border-[#1F6F49] text-xs font-semibold text-[#72D6A3]"
                  >
                    Réactiver
                  </button>
                )}
                {selectedShop.status !== 'suspendu' && (
                  <button
                    type="button"
                    onClick={() => {
                      setActionReason('');
                      setPendingAction({
                        kind: 'status',
                        shop: selectedShop,
                        targetStatus: 'suspendu',
                      });
                    }}
                    className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#4A1818] border border-[#7B2B2B] text-xs font-semibold text-[#FAD4D4]"
                  >
                    Suspendre
                  </button>
                )}
                {selectedShop.status !== 'bloque' && (
                  <button
                    type="button"
                    onClick={() => {
                      setActionReason('');
                      setPendingAction({
                        kind: 'status',
                        shop: selectedShop,
                        targetStatus: 'bloque',
                      });
                    }}
                    className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#3B0F14] border border-[#8C2332] text-xs font-semibold text-[#FF9E9E] inline-flex items-center gap-1"
                  >
                    <Ban className="w-3.5 h-3.5" />
                    Bloquer
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setActionReason('');
                    setPendingAction({
                      kind: 'command',
                      shop: selectedShop,
                      cmdType: 'announcement',
                    });
                  }}
                  className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#102438] border border-[#2D557C] hover:bg-[#1E4062] text-xs font-semibold text-[#7FD4D7] inline-flex items-center gap-1"
                >
                  <Send className="w-3.5 h-3.5" />
                  Envoyer annonce
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActionReason('');
                    setPendingAction({
                      kind: 'command',
                      shop: selectedShop,
                      cmdType: 'refresh_config',
                    });
                  }}
                  className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#102438] border border-[#2D557C] hover:bg-[#1E4062] text-xs font-semibold text-[#D5E1EC] inline-flex items-center gap-1"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Forcer synchro config
                </button>
              </div>
            </div>

            {/* Appareils */}
            <div className="space-y-2">
              <div className="text-xs font-bold text-white">
                Appareils associés ({selectedShop.devices.length})
              </div>
              {selectedShop.devices.map((d) => (
                <div
                  key={d.deviceId}
                  className="rounded-xl bg-[#102438] border border-[#25476B] p-2.5 flex items-center justify-between gap-2 text-[11px]"
                >
                  <div className="min-w-0">
                    <div className="text-white font-semibold truncate">
                      {d.platform.toUpperCase()} · v{d.appVersion}
                      {d.revoked && <span className="text-[#FF9E9E] ml-2">Révoqué</span>}
                    </div>
                    <div className="text-[#8CA6BF] font-mono truncate">{d.deviceId}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setActionReason('');
                      setPendingAction({
                        kind: 'device',
                        shop: selectedShop,
                        deviceId: d.deviceId,
                        revoked: !d.revoked,
                      });
                    }}
                    className="shrink-0 px-2.5 py-1 rounded-lg border border-[#2D557C] text-xs font-semibold text-[#D5E1EC] hover:bg-[#1E4062]"
                  >
                    {d.revoked ? 'Restaurer' : 'Révoquer'}
                  </button>
                </div>
              ))}
            </div>

            {/* Journal d'audit boutique */}
            <div className="space-y-1.5">
              <div className="text-xs font-bold text-white">Journal d’audit récent</div>
              {selectedShopLogs.length === 0 ? (
                <div className="text-[11px] text-[#8CA6BF]">Aucun événement enregistré.</div>
              ) : (
                <div className="max-h-40 overflow-y-auto space-y-1.5 pr-1">
                  {selectedShopLogs.map((log) => (
                    <div
                      key={log.id}
                      className="rounded-lg bg-[#102438] px-2.5 py-1.5 text-[11px] text-[#C6DAEE]"
                    >
                      <div className="font-semibold text-white">
                        {log.action} · <span className="text-[#8CA6BF]">{log.actorLabel}</span>
                      </div>
                      <div>{log.details || log.reason}</div>
                      <div className="text-[10px] text-[#7D99B4]">{formatDateFr(log.createdAt)}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Modale de confirmation obligatoire */}
      {pendingAction && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ backgroundColor: 'rgba(10, 24, 38, 0.85)' }}
        >
          <form
            onSubmit={(e) => void handleConfirmPendingAction(e)}
            className="w-full max-w-md rounded-2xl border border-[#25476B] bg-[#17324D] p-5 space-y-4 shadow-2xl"
          >
            <h3 className="text-base font-display font-bold text-white">
              {pendingAction.kind === 'status' &&
                `Confirmer le statut : ${STATUS_META[pendingAction.targetStatus].label}`}
              {pendingAction.kind === 'subscription' &&
                (pendingAction.decision === 'approve_trial'
                  ? 'Confirmer l’essai gratuit de 48 heures'
                  : pendingAction.decision === 'approve'
                    ? 'Confirmer la validation d’abonnement'
                    : 'Confirmer le refus de paiement')}
              {pendingAction.kind === 'device' &&
                (pendingAction.revoked
                  ? 'Confirmer la révocation de l’appareil'
                  : 'Confirmer la restauration de l’appareil')}
              {pendingAction.kind === 'command' &&
                (pendingAction.cmdType === 'announcement'
                  ? 'Envoyer une annonce distante'
                  : 'Forcer l’actualisation de configuration')}
            </h3>
            <p className="text-xs text-[#B7C9DA]">
              Boutique : <strong className="text-white">{pendingAction.shop.shopName}</strong> (
              {pendingAction.shop.boutiqueId})
            </p>

            {pendingAction.kind === 'subscription' && pendingAction.decision === 'approve' && (
              <div className="grid grid-cols-2 gap-3">
                <label className="text-xs text-[#C6DAEE] space-y-1">
                  <span>Formule</span>
                  <select
                    value={subPlanId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setSubPlanId(nextId);
                      const matched = plans.find((p) => p.id === nextId);
                      if (matched) {
                        setSubDays(matched.durationDays || 30);
                      }
                    }}
                    className="w-full min-h-[38px] px-2.5 rounded-lg border border-[#25476B] bg-[#102438] text-white"
                  >
                    {plans.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.durationDays}j)
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-xs text-[#C6DAEE] space-y-1">
                  <span>Durée (jours)</span>
                  <input
                    type="number"
                    min={1}
                    max={730}
                    value={subDays}
                    onChange={(e) => setSubDays(Number(e.target.value) || 30)}
                    className="w-full min-h-[38px] px-2.5 rounded-lg border border-[#25476B] bg-[#102438] text-white"
                  />
                </label>
              </div>
            )}

            <label className="block text-xs text-[#C6DAEE] space-y-1">
              <span>
                {pendingAction.kind === 'command' && pendingAction.cmdType === 'announcement'
                  ? 'Message à afficher dans la boutique (obligatoire, min. 3 caractères)'
                  : 'Motif / note '}
                {pendingAction.kind === 'status' &&
                (pendingAction.targetStatus === 'suspendu' ||
                  pendingAction.targetStatus === 'bloque')
                  ? '(obligatoire)'
                  : pendingAction.kind === 'command' && pendingAction.cmdType === 'announcement'
                    ? ''
                    : '(optionnel)'}
              </span>
              <textarea
                rows={3}
                value={actionReason}
                onChange={(e) => setActionReason(e.target.value)}
                required={
                  (pendingAction.kind === 'status' &&
                    (pendingAction.targetStatus === 'suspendu' ||
                      pendingAction.targetStatus === 'bloque')) ||
                  (pendingAction.kind === 'command' && pendingAction.cmdType === 'announcement')
                }
                placeholder={
                  pendingAction.kind === 'command' && pendingAction.cmdType === 'announcement'
                    ? 'Ex. Maintenance prévue ce soir à 22h ou confirmation de votre offre...'
                    : 'Ex. Paiement Orange Money vérifié / Retard de paiement / Compte compromis...'
                }
                className="w-full p-2.5 rounded-lg border border-[#25476B] bg-[#102438] text-white placeholder-[#7D99B4]"
              />
            </label>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingAction(null)}
                className="min-h-[38px] px-3.5 py-1.5 rounded-lg border border-[#2D557C] text-xs font-semibold text-[#D5E1EC]"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={busy}
                className="min-h-[38px] px-4 py-1.5 rounded-lg bg-[#087E83] hover:bg-[#0A9399] text-xs font-semibold text-white disabled:opacity-60"
              >
                {busy ? 'Traitement...' : 'Confirmer'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
