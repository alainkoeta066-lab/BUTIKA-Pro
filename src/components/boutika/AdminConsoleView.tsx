import React, { useMemo, useState } from 'react';
import { Check } from 'lucide-react';
import { formatFCFA } from '../../data/boutikaSeed';
import {
  AdminMerchantRecord,
  AiPlatformSettings,
  PlanId,
  PlatformPaymentRecord,
  SubscriptionPlan,
} from '../../types/boutika';

interface Props {
  plans: SubscriptionPlan[];
  merchants: AdminMerchantRecord[];
  platformPayments: PlatformPaymentRecord[];
  platformSettings: AiPlatformSettings;
  onUpdatePlan: (planId: PlanId, patch: Partial<SubscriptionPlan>) => void;
  onUpdatePlatformSettings: (next: AiPlatformSettings) => void;
  onToggleMerchantStatus: (merchantId: string) => void;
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
  onUpdatePlan,
  onUpdatePlatformSettings,
  onToggleMerchantStatus,
  onBackToPublic,
}) => {
  const [tab, setTab] = useState<AdminTab>('overview');
  const [settingsForm, setSettingsForm] = useState<AiPlatformSettings>(platformSettings);
  const [savedNotice, setSavedNotice] = useState(false);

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
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold" style={{ color: '#FFFFFF' }}>
                  Paramètres plateforme (Phases 4 &amp; 5)
                </h2>
                {savedNotice && (
                  <span
                    className="inline-flex items-center gap-1 text-xs font-semibold shrink-0"
                    style={{ color: '#22C55E' }}
                  >
                    <Check className="w-4 h-4" />
                    Enregistré
                  </span>
                )}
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

                <button
                  type="button"
                  onClick={() => {
                    onUpdatePlatformSettings(settingsForm);
                    setSavedNotice(true);
                    setTimeout(() => setSavedNotice(false), 2000);
                  }}
                  className="w-full min-h-[46px] px-5 py-3 text-xs font-bold uppercase tracking-[0.1em] mt-2 hover:opacity-90 transition-opacity"
                  style={{
                    backgroundColor: '#FFFFFF',
                    color: '#111113',
                    borderRadius: '2px',
                  }}
                >
                  Enregistrer les paramètres (Démo)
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
                    <div className="col-span-2">
                      <label
                        className="block text-[11px] font-semibold uppercase tracking-[0.08em] mb-1"
                        style={{ color: '#F59E0B' }}
                      >
                        Quota IA mensuel (requêtes / mois)
                      </label>
                      <input
                        type="number"
                        min={0}
                        step={50}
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
                        onClick={() => onToggleMerchantStatus(m.id)}
                        className="px-3.5 py-2 min-h-[38px] text-xs font-semibold rounded border"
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
                        {m.status === 'Suspendu' ? 'Réactiver' : 'Suspendre'}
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
                            onClick={() => onToggleMerchantStatus(m.id)}
                            className="px-3.5 py-1.5 min-h-[36px] text-xs font-semibold rounded border"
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
                            {m.status === 'Suspendu' ? 'Réactiver' : 'Suspendre'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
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
                Suivi des encaissements d’abonnements enregistrés en F CFA (mode démo).
              </p>
            </div>

            <div
              className="border overflow-hidden"
              style={{ backgroundColor: '#1C1C1E', borderColor: '#2E2E32', borderRadius: '2px' }}
            >
              <div className="sm:hidden divide-y" style={{ borderColor: '#2E2E32' }}>
                {platformPayments.map((tx) => (
                  <div key={tx.id} className="p-4 space-y-1.5" style={{ borderColor: '#2E2E32' }}>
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
                      <span className="font-semibold shrink-0" style={{ color: '#22C55E' }}>
                        {tx.status}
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
                      <th className="py-3 px-4 font-medium">Date</th>
                      <th className="py-3 px-4 font-medium">Boutique</th>
                      <th className="py-3 px-4 font-medium">Formule</th>
                      <th className="py-3 px-4 font-medium">Opérateur</th>
                      <th className="py-3 px-4 font-medium">Référence</th>
                      <th className="py-3 px-4 font-medium">Statut</th>
                      <th className="py-3 px-4 text-right font-medium">Montant</th>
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
                        <td className="py-3 px-4 text-xs font-semibold" style={{ color: '#22C55E' }}>
                          {tx.status}
                        </td>
                        <td
                          className="py-3 px-4 text-right font-mono font-bold tabular-nums"
                          style={{ color: '#FFFFFF' }}
                        >
                          {formatFCFA(tx.amountFCFA)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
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
