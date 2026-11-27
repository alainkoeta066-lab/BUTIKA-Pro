import React, { useState } from 'react';
import { ArrowLeft, Check, Info, Lock, ShieldCheck, Smartphone, Store } from 'lucide-react';
import { formatFCFA, slugifyBoutique } from '../../data/boutikaSeed';
import {
  BoutiqueProfile,
  PaymentMethodBF,
  PlanId,
  SubscriptionPlan,
} from '../../types/boutika';
import { BoutikaLogo, BoutiqueEmblem } from './BoutikaLogo';

interface Props {
  initialStep: 'auth' | 'onboarding';
  initialAuthMode: 'register' | 'login';
  initialPlanId: PlanId;
  plans: SubscriptionPlan[];
  initialBoutique: BoutiqueProfile;
  onBackToPublic: () => void;
  onCompleteOnboarding: (params: {
    planId: PlanId;
    provider: 'Orange Money' | 'Moov Money' | 'Agrégateur UEMOA';
    boutique: BoutiqueProfile;
  }) => void;
  onLoginExisting: () => void;
}

const ALL_PAYMENT_OPTIONS: PaymentMethodBF[] = [
  'Espèces',
  'Orange Money',
  'Moov Money',
  'Carte bancaire',
];

export const AuthAndBillingFlow: React.FC<Props> = ({
  initialStep,
  initialAuthMode,
  initialPlanId,
  plans,
  initialBoutique,
  onBackToPublic,
  onCompleteOnboarding,
  onLoginExisting,
}) => {
  const [step, setStep] = useState<'auth' | 'billing' | 'onboarding'>(initialStep);
  const [authMode, setAuthMode] = useState<'register' | 'login'>(initialAuthMode);

  // Auth fields
  const [fullName, setFullName] = useState(initialBoutique.ownerName);
  const [phone, setPhone] = useState(initialBoutique.phone);
  const [email, setEmail] = useState('aminata.elegance@boutika-demo.bf');
  const [password, setPassword] = useState('••••••••••••');

  // Billing fields
  const [selectedPlanId, setSelectedPlanId] = useState<PlanId>(
    initialPlanId === 'decouverte' ? 'standard' : initialPlanId,
  );
  const [provider, setProvider] = useState<'Orange Money' | 'Moov Money' | 'Agrégateur UEMOA'>(
    'Orange Money',
  );
  const [payerNumber, setPayerNumber] = useState('+226 70 45 18 92');
  const [paymentState, setPaymentState] = useState<'En attente de paiement' | 'Actif'>(
    'En attente de paiement',
  );

  // 10-field Boutique customization
  const [boutiqueName, setBoutiqueName] = useState(initialBoutique.name);
  const [logoPreset, setLogoPreset] = useState<BoutiqueProfile['logoPreset']>(
    initialBoutique.logoPreset,
  );
  const [ownerName, setOwnerName] = useState(initialBoutique.ownerName);
  const [boutiquePhone, setBoutiquePhone] = useState(initialBoutique.phone);
  const [city, setCity] = useState(initialBoutique.city);
  const [address, setAddress] = useState(initialBoutique.address);
  const [openingHours, setOpeningHours] = useState(initialBoutique.openingHours);
  const [category, setCategory] = useState(initialBoutique.category);
  const [acceptedPayments, setAcceptedPayments] = useState<PaymentMethodBF[]>(
    initialBoutique.acceptedPayments,
  );
  const [currency, setCurrency] = useState(initialBoutique.currency);

  const selectedPlan = plans.find((p) => p.id === selectedPlanId) || plans[1];

  const toggleAcceptedPayment = (method: PaymentMethodBF) => {
    setAcceptedPayments((prev) =>
      prev.includes(method) ? (prev.length > 1 ? prev.filter((m) => m !== method) : prev) : [...prev, method],
    );
  };

  const handleAuthSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (authMode === 'login') {
      onLoginExisting();
      return;
    }
    setOwnerName(fullName || 'Aminata Ouédraogo');
    setBoutiquePhone(phone || '+226 70 45 18 92');
    setStep('billing');
  };

  const handleSimulateServerPayment = () => {
    if (!selectedPlan.dashboardAccess) return;
    setPaymentState('Actif');
    setStep('onboarding');
  };

  const handleOnboardingSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onCompleteOnboarding({
      planId: selectedPlanId,
      provider,
      boutique: {
        id: initialBoutique.id,
        subdomainSlug: slugifyBoutique(boutiqueName),
        name: boutiqueName.trim() || 'Élégance Mode',
        logoPreset,
        ownerName: ownerName.trim() || 'Aminata Ouédraogo',
        phone: boutiquePhone.trim() || '+226 70 45 18 92',
        city: city.trim() || 'Ouagadougou',
        address: address.trim(),
        openingHours: openingHours.trim(),
        category: category.trim() || 'Commerce général',
        acceptedPayments,
        currency,
      },
    });
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-6">
          <button
            type="button"
            onClick={onBackToPublic}
            className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-[#080E1E]"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Retour à l’accueil</span>
          </button>

          <BoutikaLogo />

          <div className="hidden sm:flex items-center gap-2 text-xs text-slate-500">
            <span className={step === 'auth' ? 'font-semibold text-blue-600' : ''}>1. Compte</span>
            <span>/</span>
            <span className={step === 'billing' ? 'font-semibold text-blue-600' : ''}>2. Abonnement</span>
            <span>/</span>
            <span className={step === 'onboarding' ? 'font-semibold text-blue-600' : ''}>3. Boutique</span>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 py-10">
        {step === 'auth' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 space-y-6">
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => setAuthMode('register')}
                  className={`flex-1 py-2 text-xs font-semibold rounded-md transition-colors ${
                    authMode === 'register' ? 'bg-white text-[#080E1E] shadow-sm' : 'text-slate-600'
                  }`}
                >
                  Créer mon compte commerçant
                </button>
                <button
                  type="button"
                  onClick={() => setAuthMode('login')}
                  className={`flex-1 py-2 text-xs font-semibold rounded-md transition-colors ${
                    authMode === 'login' ? 'bg-white text-[#080E1E] shadow-sm' : 'text-slate-600'
                  }`}
                >
                  Se connecter
                </button>
              </div>

              <div className="space-y-1">
                <h1 className="text-xl font-display font-bold text-[#080E1E]">
                  {authMode === 'register'
                    ? 'Inscription commerçant BOUTIKA AI'
                    : 'Connexion à votre espace privé'}
                </h1>
                <p className="text-xs text-slate-500">
                  {authMode === 'register'
                    ? 'Après inscription, sélectionnez votre abonnement pour activer votre boutique.'
                    : 'Vérification de session sécurisée et contrôle automatique de votre abonnement.'}
                </p>
              </div>

              <form onSubmit={handleAuthSubmit} className="space-y-4">
                {authMode === 'register' && (
                  <>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1.5">
                        Nom et prénom du commerçant
                      </label>
                      <input
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1.5">
                        Téléphone (Burkina Faso)
                      </label>
                      <input
                        type="tel"
                        required
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        className="w-full px-3.5 py-2.5 text-sm font-mono rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>
                  </>
                )}

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Adresse e-mail
                  </label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Mot de passe
                  </label>
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>

                <button
                  type="submit"
                  className="w-full py-3 min-h-[46px] text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors"
                >
                  {authMode === 'register'
                    ? 'Continuer vers le choix d’abonnement'
                    : 'Accéder à mon tableau de bord (Démo)'}
                </button>
              </form>
            </div>

            <aside className="lg:col-span-5 rounded-2xl border border-slate-200 bg-[#080E1E] text-white p-6 space-y-5">
              <div className="flex items-center gap-2.5 text-amber-400">
                <ShieldCheck className="w-5 h-5" />
                <h2 className="text-sm font-display font-bold">Protection de votre compte</h2>
              </div>
              <ul className="space-y-3 text-xs text-slate-300 leading-relaxed">
                <li>• Aucun essai gratuit non autorisé : l’espace boutique s’ouvre après confirmation de l’abonnement.</li>
                <li>• Limitation des sessions simultanées (max 2 appareils actifs par défaut).</li>
                <li>• Historique des connexions consultable et révocation des autres appareils.</li>
                <li>• Isolation complète par identifiant de boutique unique.</li>
              </ul>
            </aside>
          </div>
        )}

        {step === 'billing' && (
          <div className="space-y-6">
            <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 flex items-start gap-3 text-xs text-amber-900">
              <Info className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <p>
                <strong>Démonstration visuelle (Phase 1) :</strong> aucun paiement réel n’est effectué et aucune clé API Orange Money / Moov Money n’est encore connectée. En production (Phase 4), l’activation dépendra exclusivement d’une confirmation serveur vérifiée par webhook.
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white p-6 space-y-5">
                <h1 className="text-lg font-display font-bold text-[#080E1E]">
                  1. Choisissez votre formule d’abonnement
                </h1>

                <div className="space-y-2.5">
                  {plans.map((p) => {
                    const selected = p.id === selectedPlanId;
                    const blocked = !p.dashboardAccess;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setSelectedPlanId(p.id)}
                        className={`w-full text-left p-4 rounded-xl border transition-colors flex items-center justify-between gap-4 ${
                          selected
                            ? 'border-blue-600 bg-blue-50/50'
                            : 'border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-bold text-[#080E1E]">{p.name}</span>
                            {blocked && (
                              <span className="text-[11px] font-medium text-red-600">
                                Sans accès privé
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-500">{p.tagline}</p>
                        </div>
                        <span className="font-mono text-sm font-bold text-[#080E1E] tabular-nums whitespace-nowrap">
                          {formatFCFA(p.priceFCFA)}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {!selectedPlan.dashboardAccess ? (
                  <div className="rounded-xl border border-red-200 bg-red-50 p-4 flex items-start gap-3 text-xs text-red-800">
                    <Lock className="w-4 h-4 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-semibold">Accès au tableau de bord bloqué sur la Formule Découverte</p>
                      <p className="mt-1">
                        Sélectionnez Standard (2 000 F CFA), Premium (5 000 F CFA) ou Business (10 000 F CFA) pour créer et personnaliser votre boutique.
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4 pt-3 border-t border-slate-200">
                    <h2 className="text-sm font-display font-bold text-[#080E1E]">
                      2. Moyen de paiement (Burkina Faso)
                    </h2>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      {(['Orange Money', 'Moov Money', 'Agrégateur UEMOA'] as const).map((prov) => (
                        <button
                          key={prov}
                          type="button"
                          onClick={() => setProvider(prov)}
                          className={`p-3 rounded-xl border text-left text-xs font-semibold transition-colors ${
                            provider === prov
                              ? 'border-blue-600 bg-blue-600 text-white'
                              : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <Smartphone className="w-4 h-4 shrink-0" />
                            <span>{prov}</span>
                          </div>
                          <p
                            className={`text-[11px] font-normal mt-1 ${
                              provider === prov ? 'text-blue-100' : 'text-slate-400'
                            }`}
                          >
                            Emplacement API prêt
                          </p>
                        </button>
                      ))}
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1.5">
                        Numéro Mobile Money / Référence de test
                      </label>
                      <input
                        type="text"
                        value={payerNumber}
                        onChange={(e) => setPayerNumber(e.target.value)}
                        className="w-full px-3.5 py-2.5 text-sm font-mono rounded-lg border border-slate-300"
                      />
                    </div>
                  </div>
                )}
              </div>

              <aside className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-6 space-y-5">
                <h2 className="text-base font-display font-bold text-[#080E1E]">
                  Récapitulatif de l’abonnement
                </h2>

                <div className="space-y-2.5 text-xs border-y border-slate-200 py-4">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Formule</span>
                    <span className="font-semibold text-[#080E1E]">{selectedPlan.name}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Durée</span>
                    <span className="font-mono">{selectedPlan.durationDays} jours</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Statut actuel</span>
                    <span className="font-semibold text-amber-700">{paymentState}</span>
                  </div>
                  <div className="flex justify-between text-sm font-bold pt-2 border-t border-slate-100">
                    <span>Total à régler</span>
                    <span className="font-mono text-blue-600 tabular-nums">
                      {formatFCFA(selectedPlan.priceFCFA)}
                    </span>
                  </div>
                </div>

                <div className="space-y-2 text-[11px] text-slate-500">
                  <p>
                    Règle de sécurité : une capture d’écran n’est jamais acceptée comme preuve. L’API serveur interrogera le statut officiel de transaction ({provider}).
                  </p>
                </div>

                <button
                  type="button"
                  disabled={!selectedPlan.dashboardAccess}
                  onClick={handleSimulateServerPayment}
                  className="w-full py-3 min-h-[46px] text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 disabled:cursor-not-allowed rounded-lg transition-colors inline-flex items-center justify-center gap-2"
                >
                  <Check className="w-4 h-4" />
                  <span>Simuler confirmation paiement &amp; continuer</span>
                </button>
              </aside>
            </div>
          </div>
        )}

        {step === 'onboarding' && (
          <form
            onSubmit={handleOnboardingSubmit}
            className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 space-y-6"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-5">
              <div className="space-y-1">
                <p className="text-xs font-semibold text-emerald-700">
                  Abonnement {selectedPlan.name} activé (Démo)
                </p>
                <h1 className="text-xl font-display font-bold text-[#080E1E]">
                  Créez et personnalisez votre espace boutique
                </h1>
              </div>
              <BoutiqueEmblem preset={logoPreset} size="lg" />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Nom de la boutique *
                </label>
                <input
                  type="text"
                  required
                  value={boutiqueName}
                  onChange={(e) => setBoutiqueName(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300"
                />
                <p className="text-[11px] text-slate-500 mt-1 font-mono">
                  Adresse future : {slugifyBoutique(boutiqueName)}.boutika.ai
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Logo de la boutique (Emblème)
                </label>
                <div className="grid grid-cols-4 gap-2">
                  {(['gold-loom', 'electric-arch', 'emerald-crown', 'midnight-seal'] as const).map(
                    (preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setLogoPreset(preset)}
                        className={`p-2 rounded-lg border flex items-center justify-center ${
                          logoPreset === preset
                            ? 'border-blue-600 ring-2 ring-blue-600/20'
                            : 'border-slate-200'
                        }`}
                      >
                        <BoutiqueEmblem preset={preset} size="sm" />
                      </button>
                    ),
                  )}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Nom du propriétaire *
                </label>
                <input
                  type="text"
                  required
                  value={ownerName}
                  onChange={(e) => setOwnerName(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Téléphone *
                </label>
                <input
                  type="text"
                  required
                  value={boutiquePhone}
                  onChange={(e) => setBoutiquePhone(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm font-mono rounded-lg border border-slate-300"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Ville *
                </label>
                <input
                  type="text"
                  required
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Adresse
                </label>
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Horaires d’ouverture
                </label>
                <input
                  type="text"
                  value={openingHours}
                  onChange={(e) => setOpeningHours(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Catégorie commerciale
                </label>
                <input
                  type="text"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Modes de paiement acceptés
                </label>
                <div className="flex flex-wrap gap-2">
                  {ALL_PAYMENT_OPTIONS.map((m) => {
                    const active = acceptedPayments.includes(m);
                    return (
                      <button
                        key={m}
                        type="button"
                        onClick={() => toggleAcceptedPayment(m)}
                        className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                          active
                            ? 'bg-[#080E1E] text-white border-[#080E1E]'
                            : 'bg-white text-slate-600 border-slate-300'
                        }`}
                      >
                        {m}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Devise
                </label>
                <select
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 bg-white"
                >
                  <option value="F CFA">F CFA (XOF — Burkina Faso / UEMOA)</option>
                  <option value="FCFA (XAF)">FCFA (XAF — CEMAC)</option>
                  <option value="EUR">Euro (€)</option>
                </select>
              </div>
            </div>

            <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-3">
              <button
                type="submit"
                className="inline-flex items-center gap-2 px-6 py-3 min-h-[46px] text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors"
              >
                <Store className="w-4 h-4" />
                <span>Ouvrir mon espace « {boutiqueName || 'Ma boutique'} »</span>
              </button>
            </div>
          </form>
        )}
      </main>
    </div>
  );
};
