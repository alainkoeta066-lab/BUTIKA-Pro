import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CreditCard,
  Info,
  Shield,
  Sliders,
  Store,
  Users,
} from 'lucide-react';
import { formatFCFA } from '../../data/boutikaSeed';
import {
  AdminMerchantRecord,
  AiPlatformSettings,
  PlanId,
  PlatformPaymentRecord,
  SubscriptionPlan,
} from '../../types/boutika';
import { BoutikaLogo } from './BoutikaLogo';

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

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900">
      <header className="bg-[#080E1E] text-white border-b border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <BoutikaLogo dark />
            <span className="hidden sm:inline text-xs font-semibold text-amber-400 border-l border-slate-700 pl-4 whitespace-nowrap">
              Administration Générale · Propriétaire
            </span>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden md:inline text-[11px] font-medium text-slate-400">
              Console Propriétaire SaaS
            </span>
            <button
              type="button"
              onClick={onBackToPublic}
              className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] text-xs font-semibold text-[#080E1E] bg-white hover:bg-slate-100 rounded-lg whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Site public</span>
            </button>
          </div>
        </div>
      </header>

      <div className="bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex items-center gap-2 overflow-x-auto py-2">
          {[
            { id: 'overview', label: 'Statistiques globales', icon: <Shield className="w-4 h-4" /> },
            { id: 'plans', label: 'Formules & Tarifs', icon: <Sliders className="w-4 h-4" /> },
            { id: 'merchants', label: 'Commerçants & Boutiques', icon: <Users className="w-4 h-4" /> },
            { id: 'payments', label: 'Historique paiements', icon: <CreditCard className="w-4 h-4" /> },
            { id: 'settings', label: 'Paramètres plateforme', icon: <Store className="w-4 h-4" /> },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id as AdminTab)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 ${
                tab === item.id
                  ? 'bg-[#080E1E] text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      </div>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        <div className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 flex items-start gap-2.5 text-xs text-blue-950">
          <Info className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
          <p>
            <strong>Espace réservé à l’administrateur général (Phase 1) :</strong> totalement séparé de l’interface commerçant. L’administrateur gère les tarifs, les suspensions et la supervision sans jamais accéder aux mots de passe privés des commerçants.
          </p>
        </div>

        {tab === 'overview' && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-1">
                <p className="text-xs text-slate-500">Boutiques inscrites</p>
                <p className="text-2xl font-display font-bold font-mono tabular-nums text-[#080E1E]">
                  {stats.totalBoutiques}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-1">
                <p className="text-xs text-slate-500">Abonnements actifs</p>
                <p className="text-2xl font-display font-bold font-mono tabular-nums text-emerald-700">
                  {stats.active}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-1">
                <p className="text-xs text-slate-500">Abonnements expirés</p>
                <p className="text-2xl font-display font-bold font-mono tabular-nums text-amber-600">
                  {stats.expired}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-1">
                <p className="text-xs text-slate-500">Revenus récurrents (démo)</p>
                <p className="text-2xl font-display font-bold font-mono tabular-nums text-blue-600">
                  {formatFCFA(stats.monthlyRev)}
                </p>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-4">
              <h2 className="text-base font-display font-bold text-[#080E1E]">
                Aperçu rapide des boutiques sur la plateforme
              </h2>
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs text-slate-500 bg-slate-50">
                      <th className="py-3 px-4 font-medium">ID Boutique</th>
                      <th className="py-3 px-4 font-medium">Boutique</th>
                      <th className="py-3 px-4 font-medium">Commerçant</th>
                      <th className="py-3 px-4 font-medium">Ville</th>
                      <th className="py-3 px-4 font-medium">Statut</th>
                      <th className="py-3 px-4 text-right font-medium">Mensualité</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {merchants.map((m) => (
                      <tr key={m.id} className="hover:bg-slate-50">
                        <td className="py-3 px-4 font-mono text-xs text-slate-500">{m.boutiqueId}</td>
                        <td className="py-3 px-4 font-semibold text-[#080E1E]">{m.boutiqueName}</td>
                        <td className="py-3 px-4 text-slate-700">{m.ownerName}</td>
                        <td className="py-3 px-4 text-xs text-slate-500">{m.city}</td>
                        <td className="py-3 px-4">
                          <span
                            className={`text-xs font-semibold ${
                              m.status === 'Actif'
                                ? 'text-emerald-700'
                                : m.status === 'Suspendu' || m.status === 'Expiré'
                                  ? 'text-red-600'
                                  : 'text-amber-700'
                            }`}
                          >
                            {m.status}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums">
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
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {plans.map((p) => (
              <div key={p.id} className="rounded-2xl border border-slate-200 bg-white p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-display font-bold text-[#080E1E]">{p.name}</h3>
                  <span className="text-xs font-mono text-slate-500">ID : {p.id}</span>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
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
                      className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Durée (jours)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={p.durationDays}
                      onChange={(e) =>
                        onUpdatePlan(p.id, { durationDays: Math.max(0, Number(e.target.value) || 0) })
                      }
                      className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Max boutiques
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={p.maxBoutiques}
                      onChange={(e) =>
                        onUpdatePlan(p.id, { maxBoutiques: Math.max(0, Number(e.target.value) || 0) })
                      }
                      className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Max produits
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={p.maxProducts}
                      onChange={(e) =>
                        onUpdatePlan(p.id, { maxProducts: Math.max(0, Number(e.target.value) || 0) })
                      }
                      className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="block text-xs font-medium text-slate-600 mb-1">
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
                      className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300"
                    />
                  </div>
                </div>

                <p className="text-xs text-slate-500">
                  Les modifications s’appliquent immédiatement sur la grille tarifaire publique.
                </p>
              </div>
            ))}
          </div>
        )}

        {tab === 'merchants' && (
          <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200">
              <h2 className="text-base font-display font-bold text-[#080E1E]">
                Gestion des commerçants &amp; suspensions
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead>
                  <tr className="border-b border-slate-200 text-xs text-slate-500 bg-slate-50">
                    <th className="py-3 px-4 font-medium">Boutique</th>
                    <th className="py-3 px-4 font-medium">Propriétaire</th>
                    <th className="py-3 px-4 font-medium">Téléphone</th>
                    <th className="py-3 px-4 font-medium">Expiration</th>
                    <th className="py-3 px-4 font-medium">Statut</th>
                    <th className="py-3 px-4 text-right font-medium">Contrôle</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {merchants.map((m) => (
                    <tr key={m.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4 font-semibold text-[#080E1E]">{m.boutiqueName}</td>
                      <td className="py-3 px-4 text-slate-700">{m.ownerName}</td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-500">{m.phone}</td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-500">{m.expirationDate}</td>
                      <td className="py-3 px-4">
                        <span
                          className={`text-xs font-semibold ${
                            m.status === 'Actif'
                              ? 'text-emerald-700'
                              : m.status === 'Suspendu' || m.status === 'Expiré'
                                ? 'text-red-600'
                                : 'text-amber-700'
                          }`}
                        >
                          {m.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => onToggleMerchantStatus(m.id)}
                          className={`px-3 py-1.5 text-xs font-semibold rounded-lg ${
                            m.status === 'Suspendu'
                              ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                              : 'border border-red-200 bg-red-50 text-red-700 hover:bg-red-100'
                          }`}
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
        )}

        {tab === 'payments' && (
          <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200">
              <h2 className="text-base font-display font-bold text-[#080E1E]">
                Historique des paiements plateforme (F CFA)
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead>
                  <tr className="border-b border-slate-200 text-xs text-slate-500 bg-slate-50">
                    <th className="py-3 px-4 font-medium">Date</th>
                    <th className="py-3 px-4 font-medium">Boutique</th>
                    <th className="py-3 px-4 font-medium">Formule</th>
                    <th className="py-3 px-4 font-medium">Opérateur</th>
                    <th className="py-3 px-4 font-medium">Référence</th>
                    <th className="py-3 px-4 font-medium">Statut</th>
                    <th className="py-3 px-4 text-right font-medium">Montant</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {platformPayments.map((tx) => (
                    <tr key={tx.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4 font-mono text-xs text-slate-500">{tx.date}</td>
                      <td className="py-3 px-4 font-semibold text-[#080E1E]">{tx.boutiqueName}</td>
                      <td className="py-3 px-4 text-xs text-slate-600">{tx.planName}</td>
                      <td className="py-3 px-4 text-xs text-slate-600">{tx.provider}</td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-500">{tx.reference}</td>
                      <td className="py-3 px-4 text-xs font-semibold text-emerald-700">{tx.status}</td>
                      <td className="py-3 px-4 text-right font-mono font-bold tabular-nums">
                        {formatFCFA(tx.amountFCFA)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'settings' && (
          <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-5 max-w-2xl">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-display font-bold text-[#080E1E]">
                Paramètres globaux &amp; emplacements API (Phases 4 &amp; 5)
              </h2>
              {savedNotice && (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                  <Check className="w-4 h-4" />
                  Enregistré
                </span>
              )}
            </div>

            <div className="space-y-4 text-sm">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Modèle IA serveur (Phase 5 · aucune clé API côté frontend)
                </label>
                <select
                  value={settingsForm.selectedModel}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, selectedModel: e.target.value })
                  }
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white"
                >
                  <option value="gemini-2.5-flash (Recommandé · Économique — Phase 5)">
                    gemini-2.5-flash (Recommandé · Économique — Phase 5)
                  </option>
                  <option value="gemini-2.5-pro (Analyse commerciale avancée — Phase 5)">
                    gemini-2.5-pro (Analyse commerciale avancée — Phase 5)
                  </option>
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Conservation mémoire active (mois avant archivage)
                  </label>
                  <input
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
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Limite de sessions simultanées par compte
                  </label>
                  <input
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
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Intégration Orange Money Burkina (identifiant marchand serveur)
                </label>
                <input
                  type="text"
                  value={settingsForm.orangeMerchantCode}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, orangeMerchantCode: e.target.value })
                  }
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Intégration Moov Money / Agrégateur UEMOA (côté serveur uniquement)
                </label>
                <input
                  type="text"
                  value={settingsForm.moovPartnerId}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, moovPartnerId: e.target.value })
                  }
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300"
                />
              </div>

              <button
                type="button"
                onClick={() => {
                  onUpdatePlatformSettings(settingsForm);
                  setSavedNotice(true);
                  setTimeout(() => setSavedNotice(false), 2000);
                }}
                className="px-5 py-2.5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg"
              >
                Enregistrer la configuration (Démo)
              </button>
            </div>
          </div>
        )}
      </main>
    </div>
  );
};
