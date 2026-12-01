import React, { useEffect, useState } from 'react';
import { ArrowLeft, Check, Cloud, Info, Lock, ShieldCheck, Smartphone, Store, UserCheck } from 'lucide-react';
import { formatFCFA, slugifyBoutique } from '../../data/boutikaSeed';
import {
  BoutiqueProfile,
  PaymentMethodBF,
  PlanId,
  SubscriptionPlan,
} from '../../types/boutika';
import { BoutikaLogo, BoutiqueEmblem } from './BoutikaLogo';
import { useDelayedValidation } from '../../hooks/useDelayedValidation';
import { ValidationSpinner } from './ValidationSpinner';

interface Props {
  initialStep: 'auth' | 'onboarding';
  initialAuthMode: 'register' | 'login';
  initialPlanId: PlanId;
  plans: SubscriptionPlan[];
  initialBoutique: BoutiqueProfile;
  cloudUserEmail?: string | null;
  cloudUserName?: string | null;
  hasCloudBoutique?: boolean;
  cloudBoutiqueLoading?: boolean;
  isCloudAdmin?: boolean;
  cloudAuthBusy?: boolean;
  cloudAuthError?: string | null;
  onGoogleSignIn?: (emailHint?: string) => Promise<boolean>;
  onGoogleSignOut?: () => Promise<void>;
  onOpenCloudAdmin?: () => void;
  onBackToPublic: () => void;
  onCompleteOnboarding: (params: {
    planId: PlanId;
    provider: 'Orange Money' | 'Moov Money' | 'Agrégateur UEMOA';
    boutique: BoutiqueProfile;
  }) => void | Promise<void>;
  onLoginExisting: () => void;
}

const ALL_PAYMENT_OPTIONS: PaymentMethodBF[] = [
  'Espèces',
  'Orange Money',
  'Moov Money',
  'Carte bancaire',
  'Crédit client',
];

export const AuthAndBillingFlow: React.FC<Props> = ({
  initialStep,
  initialAuthMode,
  initialPlanId,
  plans,
  initialBoutique,
  cloudUserEmail = null,
  cloudUserName = null,
  hasCloudBoutique = false,
  cloudBoutiqueLoading = false,
  isCloudAdmin = false,
  cloudAuthBusy = false,
  cloudAuthError = null,
  onGoogleSignIn,
  onGoogleSignOut,
  onOpenCloudAdmin,
  onBackToPublic,
  onCompleteOnboarding,
  onLoginExisting,
}) => {
  const isCloudSignedIn = Boolean(cloudUserEmail);
  const [step, setStep] = useState<'auth' | 'billing' | 'onboarding'>(initialStep);
  const [authMode, setAuthMode] = useState<'register' | 'login'>(initialAuthMode);
  const [identityError, setIdentityError] = useState<string | null>(null);
  const [onboardingError, setOnboardingError] = useState<string | null>(null);
  const { isPending, isPendingKey, runDelayed, runWithMinDelay } = useDelayedValidation();
  const submittingOnboarding = isPendingKey('onboarding-submit');

  // Étape 1 : Identité vierge obligatoire + compte Google pour sauvegarde automatique
  const [fullName, setFullName] = useState(cloudUserName || '');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState('');
  const [googleEmailHint, setGoogleEmailHint] = useState(cloudUserEmail || '');

  // Étape 2 : Formule
  const [selectedPlanId, setSelectedPlanId] = useState<PlanId>(initialPlanId);
  const [provider, setProvider] = useState<'Orange Money' | 'Moov Money' | 'Agrégateur UEMOA'>(
    'Orange Money',
  );
  const [payerNumber, setPayerNumber] = useState('');
  const [paymentState, setPaymentState] = useState<
    'En attente' | 'Essai activé (2 j)' | 'En attente validation Admin'
  >('En attente');

  // Étape 3 : Boutique vierge (aucune donnée pré-remplie fictive)
  const [boutiqueName, setBoutiqueName] = useState('');
  const [logoPreset, setLogoPreset] = useState<BoutiqueProfile['logoPreset']>('gold-loom');
  const [ownerName, setOwnerName] = useState(cloudUserName || '');
  const [boutiquePhone, setBoutiquePhone] = useState('');
  const [address, setAddress] = useState('');
  const [openingHours, setOpeningHours] = useState('');
  const [category, setCategory] = useState('');
  const [acceptedPayments, setAcceptedPayments] = useState<PaymentMethodBF[]>([
    'Espèces',
    'Orange Money',
    'Moov Money',
    'Crédit client',
  ]);
  const [currency, setCurrency] = useState(initialBoutique.currency || 'F CFA');

  useEffect(() => {
    if (cloudUserEmail && !googleEmailHint) {
      setGoogleEmailHint(cloudUserEmail);
    }
    if (cloudUserName && !fullName) {
      setFullName(cloudUserName);
    }
    if (cloudUserName && !ownerName) {
      setOwnerName(cloudUserName);
    }
  }, [cloudUserEmail, cloudUserName, googleEmailHint, fullName, ownerName]);

  const selectedPlan = plans.find((p) => p.id === selectedPlanId) || plans[0];

  const toggleAcceptedPayment = (method: PaymentMethodBF) => {
    setAcceptedPayments((prev) =>
      prev.includes(method) ? (prev.length > 1 ? prev.filter((m) => m !== method) : prev) : [...prev, method],
    );
  };

  const handleIdentitySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cloudAuthBusy || isPending) return;
    setIdentityError(null);

    const cleanName = fullName.trim();
    const cleanPhone = phone.trim();
    const cleanCity = city.trim();

    if (cleanName.length < 2) {
      runDelayed('identity-submit', () =>
        setIdentityError('Veuillez saisir votre nom et prénom.'),
      );
      return;
    }
    if (cleanPhone.length < 6) {
      runDelayed('identity-submit', () =>
        setIdentityError('Veuillez saisir un numéro de téléphone / WhatsApp valide.'),
      );
      return;
    }
    if (cleanCity.length < 2) {
      runDelayed('identity-submit', () => setIdentityError('Veuillez saisir votre ville.'));
      return;
    }

    setOwnerName(cleanName);
    setBoutiquePhone(cleanPhone);
    if (!payerNumber.trim()) {
      setPayerNumber(cleanPhone);
    }

    await runWithMinDelay('identity-submit', async () => {
      if (!isCloudSignedIn && onGoogleSignIn) {
        const ok = await onGoogleSignIn(googleEmailHint);
        if (!ok) return;
      }
      setStep('billing');
    });
  };

  const handleConfirmPlan = () => {
    if (!selectedPlan.dashboardAccess || isPending) return;
    const nextState =
      selectedPlan.id === 'decouverte' ? 'Essai activé (2 j)' : 'En attente validation Admin';
    runDelayed('confirm-plan', () => {
      setPaymentState(nextState);
      setStep('onboarding');
    });
  };

  const handleOnboardingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isPending || cloudAuthBusy) return;
    setOnboardingError(null);

    const cleanBoutiqueName = boutiqueName.trim();
    const cleanOwner = ownerName.trim() || fullName.trim() || cloudUserName || '';
    const cleanPhone = boutiquePhone.trim() || phone.trim();
    const cleanCity = city.trim();

    if (cleanBoutiqueName.length < 2) {
      runDelayed('onboarding-submit', () =>
        setOnboardingError('Veuillez saisir le nom de votre boutique.'),
      );
      return;
    }
    if (cleanOwner.length < 2 || cleanPhone.length < 6 || cleanCity.length < 2) {
      runDelayed('onboarding-submit', () =>
        setOnboardingError('Les informations d’identité (nom, téléphone, ville) sont obligatoires.'),
      );
      return;
    }

    await runWithMinDelay('onboarding-submit', async () => {
      if (!isCloudSignedIn && onGoogleSignIn) {
        const signed = await onGoogleSignIn(googleEmailHint);
        if (!signed) {
          setOnboardingError(
            'Connexion Google requise pour activer la sauvegarde Cloud automatique de votre boutique.',
          );
          return;
        }
      }

      const localId = `BTK-${Date.now().toString(36).toUpperCase().slice(-6)}`;
      await onCompleteOnboarding({
        planId: selectedPlanId,
        provider,
        boutique: {
          id: localId,
          subdomainSlug: slugifyBoutique(cleanBoutiqueName),
          name: cleanBoutiqueName,
          logoPreset,
          ownerName: cleanOwner,
          phone: cleanPhone,
          city: cleanCity,
          address: address.trim(),
          openingHours: openingHours.trim(),
          category: category.trim() || 'Commerce général',
          acceptedPayments,
          currency,
        },
      });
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
            <span className={step === 'auth' ? 'font-semibold text-blue-600' : ''}>1. Identité &amp; Google</span>
            <span>/</span>
            <span className={step === 'billing' ? 'font-semibold text-blue-600' : ''}>2. Formule</span>
            <span>/</span>
            <span className={step === 'onboarding' ? 'font-semibold text-blue-600' : ''}>3. Boutique vierge</span>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 py-10">
        {step === 'auth' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 space-y-6">
              {isCloudSignedIn && hasCloudBoutique && !cloudBoutiqueLoading && (
                <div className="rounded-xl border border-emerald-300 bg-emerald-50 p-4 space-y-3">
                  <div className="space-y-1">
                    <p className="text-xs font-bold text-emerald-900 inline-flex items-center gap-1.5">
                      <Cloud className="w-4 h-4 text-emerald-700" />
                      <span>Boutique Cloud trouvée sur {cloudUserEmail}</span>
                    </p>
                    <p className="text-xs text-emerald-800 leading-relaxed">
                      Votre compte Google possède déjà une boutique sauvegardée dans le Cloud.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={onLoginExisting}
                      className="flex-1 py-2.5 px-4 min-h-[44px] text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg"
                    >
                      Ouvrir ma boutique
                    </button>
                    {isCloudAdmin && onOpenCloudAdmin && (
                      <button
                        type="button"
                        onClick={onOpenCloudAdmin}
                        className="py-2.5 px-3 min-h-[44px] text-xs font-semibold text-[#080E1E] bg-amber-400 hover:bg-amber-300 rounded-lg"
                      >
                        Console Admin
                      </button>
                    )}
                    {onGoogleSignOut && (
                      <button
                        type="button"
                        onClick={() => void onGoogleSignOut()}
                        className="py-2.5 px-3 min-h-[44px] text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
                      >
                        Changer de compte
                      </button>
                    )}
                  </div>
                </div>
              )}

              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('register');
                    setIdentityError(null);
                  }}
                  className={`flex-1 py-2 text-xs font-semibold rounded-md transition-colors ${
                    authMode === 'register' ? 'bg-white text-[#080E1E] shadow-sm' : 'text-slate-600'
                  }`}
                >
                  Nouveau commerçant
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('login');
                    setIdentityError(null);
                  }}
                  className={`flex-1 py-2 text-xs font-semibold rounded-md transition-colors ${
                    authMode === 'login' ? 'bg-white text-[#080E1E] shadow-sm' : 'text-slate-600'
                  }`}
                >
                  Déjà une boutique
                </button>
              </div>

              {authMode === 'login' ? (
                <div className="space-y-4">
                  <div className="space-y-1">
                    <h1 className="text-xl font-display font-bold text-[#080E1E]">
                      Retrouver ma boutique Cloud
                    </h1>
                    <p className="text-xs text-slate-500 leading-relaxed">
                      Connectez le compte Google utilisé lors de votre inscription pour charger automatiquement votre boutique, vos produits et vos ventes.
                    </p>
                  </div>

                  {cloudAuthError && (
                    <p className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                      {cloudAuthError}
                    </p>
                  )}

                  {isCloudSignedIn && !cloudBoutiqueLoading && !hasCloudBoutique && (
                    <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900 space-y-2">
                      <p>
                        Aucune boutique n’est encore créée pour <strong>{cloudUserEmail}</strong>.
                      </p>
                      <button
                        type="button"
                        onClick={() => setAuthMode('register')}
                        className="font-semibold text-blue-700 hover:underline"
                      >
                        Remplir mon identité pour créer ma boutique vierge →
                      </button>
                    </div>
                  )}

                  <div>
                    <label
                      htmlFor="login-google-hint"
                      className="block text-xs font-medium text-slate-700 mb-1.5"
                    >
                      Compte Gmail (facultatif)
                    </label>
                    <input
                      id="login-google-hint"
                      type="email"
                      value={googleEmailHint}
                      onChange={(e) => setGoogleEmailHint(e.target.value)}
                      placeholder="Ex. monnom@gmail.com"
                      className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>

                  {onGoogleSignIn && (
                    <button
                      type="button"
                      disabled={cloudAuthBusy}
                      onClick={() => void onGoogleSignIn(googleEmailHint)}
                      className="w-full py-3 px-4 min-h-[46px] text-sm font-semibold text-white bg-[#080E1E] hover:bg-slate-800 disabled:opacity-75 rounded-lg transition-colors inline-flex items-center justify-center gap-2"
                    >
                      {cloudAuthBusy ? (
                        <ValidationSpinner size="sm" />
                      ) : (
                        <Cloud className="w-4 h-4 text-emerald-400" />
                      )}
                      <span>
                        {cloudAuthBusy
                          ? 'Connexion Google en cours…'
                          : isCloudSignedIn
                            ? 'Choisir un autre compte Google'
                            : 'Se connecter avec Google'}
                      </span>
                    </button>
                  )}

                  {isCloudAdmin && onOpenCloudAdmin && (
                    <button
                      type="button"
                      onClick={onOpenCloudAdmin}
                      className="w-full py-2.5 px-4 min-h-[42px] text-xs font-semibold text-[#080E1E] bg-amber-400 hover:bg-amber-300 rounded-lg"
                    >
                      Ouvrir la Console Admin Générale
                    </button>
                  )}
                </div>
              ) : (
                <>
                  <div className="space-y-1">
                    <h1 className="text-xl font-display font-bold text-[#080E1E] inline-flex items-center gap-2">
                      <UserCheck className="w-5 h-5 text-blue-600" />
                      <span>1. Identité du commerçant</span>
                    </h1>
                    <p className="text-xs text-slate-500 leading-relaxed">
                      Remplissez votre identité avant de créer votre boutique vierge. Le compte Google connecté servira pour la sauvegarde Cloud automatique.
                    </p>
                  </div>

                  {cloudAuthError && (
                    <p className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                      {cloudAuthError}
                    </p>
                  )}
                  {identityError && (
                    <p className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                      {identityError}
                    </p>
                  )}

                  <form onSubmit={(e) => void handleIdentitySubmit(e)} className="space-y-4">
                    <div>
                      <label
                        htmlFor="identity-fullname"
                        className="block text-xs font-medium text-slate-700 mb-1.5"
                      >
                        Nom et prénom du commerçant *
                      </label>
                      <input
                        id="identity-fullname"
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Ex. Aminata Traoré"
                        className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label
                          htmlFor="identity-phone"
                          className="block text-xs font-medium text-slate-700 mb-1.5"
                        >
                          Téléphone / WhatsApp *
                        </label>
                        <input
                          id="identity-phone"
                          type="tel"
                          required
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                          placeholder="Ex. +226 70 12 34 56"
                          className="w-full px-3.5 py-2.5 text-sm font-mono rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="identity-city"
                          className="block text-xs font-medium text-slate-700 mb-1.5"
                        >
                          Ville *
                        </label>
                        <input
                          id="identity-city"
                          type="text"
                          required
                          value={city}
                          onChange={(e) => setCity(e.target.value)}
                          placeholder="Ex. Ouagadougou"
                          className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />
                      </div>
                    </div>

                    <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-4 space-y-3">
                      <div className="space-y-1">
                        <p className="text-xs font-bold text-[#080E1E] inline-flex items-center gap-1.5">
                          <Cloud className="w-4 h-4 text-blue-600" />
                          <span>Compte Google (Sauvegarde Cloud automatique) *</span>
                        </p>
                        <p className="text-xs text-slate-600 leading-relaxed">
                          {isCloudSignedIn
                            ? `Connecté avec ${cloudUserEmail}. Toutes vos ventes, produits et clients seront sauvegardés automatiquement sur ce compte.`
                            : 'Indiquez votre adresse Gmail puis validez pour associer votre sauvegarde automatique Cloud.'}
                        </p>
                      </div>

                      {!isCloudSignedIn ? (
                        <div>
                          <input
                            id="identity-google-email"
                            type="email"
                            value={googleEmailHint}
                            onChange={(e) => setGoogleEmailHint(e.target.value)}
                            placeholder="Ex. moncompte@gmail.com (ou choisir dans Google)"
                            className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                          />
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-emerald-700 inline-flex items-center gap-1">
                            <Check className="w-4 h-4" />
                            Compte Google vérifié : {cloudUserEmail}
                          </span>
                          {onGoogleSignOut && (
                            <button
                              type="button"
                              onClick={() => void onGoogleSignOut()}
                              className="text-slate-700 underline font-medium"
                            >
                              Changer de compte
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    <button
                      type="submit"
                      disabled={cloudAuthBusy || isPending}
                      className="w-full py-3 min-h-[46px] text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-75 rounded-lg transition-colors inline-flex items-center justify-center gap-2"
                    >
                      {cloudAuthBusy || isPendingKey('identity-submit') ? (
                        <>
                          <ValidationSpinner size="sm" />
                          <span>
                            {cloudAuthBusy
                              ? 'Connexion Google en cours…'
                              : 'Vérification des informations…'}
                          </span>
                        </>
                      ) : isCloudSignedIn ? (
                        'Continuer vers le choix de formule →'
                      ) : (
                        'Connecter Google & continuer →'
                      )}
                    </button>
                  </form>
                </>
              )}
            </div>

            <aside className="lg:col-span-5 rounded-2xl border border-slate-200 bg-[#080E1E] text-white p-6 space-y-5">
              <div className="flex items-center gap-2.5 text-amber-400">
                <ShieldCheck className="w-5 h-5" />
                <h2 className="text-sm font-display font-bold">Mode Réel · Espace vierge &amp; Cloud</h2>
              </div>
              <ul className="space-y-3 text-xs text-slate-300 leading-relaxed">
                <li>• Chaque nouvelle boutique démarre à zéro : 0 produit, 0 vente, 0 fausse donnée.</li>
                <li>• Sauvegarde automatique dans le Cloud sur votre compte Google (et cache hors ligne sur l’appareil).</li>
                <li>• Essai gratuit encadré de 2 jours (100 ventes/jour max), puis abonnement dès 2 000 F CFA/mois.</li>
                <li>• Après votre première connexion, l’application s’ouvre directement sur votre tableau de bord.</li>
              </ul>
            </aside>
          </div>
        )}

        {step === 'billing' && (
          <div className="space-y-6">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => setStep('auth')}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-[#080E1E]"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Modifier mon identité</span>
              </button>
              {cloudUserEmail && (
                <span className="text-xs font-medium text-emerald-700 inline-flex items-center gap-1.5">
                  <Cloud className="w-3.5 h-3.5" />
                  <span>Sauvegarde auto : {cloudUserEmail}</span>
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white p-6 space-y-5">
                <h1 className="text-lg font-display font-bold text-[#080E1E]">
                  2. Choisissez votre formule d’abonnement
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
                      <p className="font-semibold">Accès bloqué sur cette formule</p>
                      <p className="mt-1">
                        Sélectionnez Essai Gratuit (2 jours), Standard, Premium ou Business pour créer votre boutique.
                      </p>
                    </div>
                  </div>
                ) : selectedPlan.priceFCFA === 0 ? (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 flex items-start gap-3 text-xs text-emerald-900">
                    <Check className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700" />
                    <div className="space-y-1">
                      <p className="font-semibold">
                        Essai gratuit de {selectedPlan.durationDays} jours ({selectedPlan.maxDailySales ?? 100} ventes/jour max)
                      </p>
                      <p>
                        Aucun paiement n’est requis pour démarrer votre test réel. À la fin des {selectedPlan.durationDays} jours, toutes vos données restent conservées dans votre compte Google.
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4 pt-3 border-t border-slate-200">
                    <h2 className="text-sm font-display font-bold text-[#080E1E]">
                      Moyen de paiement (Burkina Faso)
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
                            Mobile Money
                          </p>
                        </button>
                      ))}
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1.5">
                        Numéro Mobile Money
                      </label>
                      <input
                        type="text"
                        value={payerNumber}
                        onChange={(e) => setPayerNumber(e.target.value)}
                        placeholder="Ex. +226 70 12 34 56"
                        className="w-full px-3.5 py-2.5 text-sm font-mono rounded-lg border border-slate-300"
                      />
                    </div>
                  </div>
                )}
              </div>

              <aside className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-6 space-y-5">
                <h2 className="text-base font-display font-bold text-[#080E1E]">
                  Récapitulatif de la formule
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
                    <span className="text-slate-500">Statut</span>
                    <span className="font-semibold text-amber-700">{paymentState}</span>
                  </div>
                  <div className="flex justify-between text-sm font-bold pt-2 border-t border-slate-100">
                    <span>Total à régler</span>
                    <span className="font-mono text-blue-600 tabular-nums">
                      {formatFCFA(selectedPlan.priceFCFA)}
                    </span>
                  </div>
                </div>

                <div className="rounded-lg bg-blue-50 border border-blue-200 px-3 py-2 flex items-start gap-2 text-[11px] text-blue-900">
                  <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-blue-600" />
                  <p>
                    {selectedPlan.priceFCFA === 0
                      ? `Essai gratuit activé immédiatement pour ${selectedPlan.durationDays} jours (${selectedPlan.maxDailySales ?? 100} ventes validées/jour max).`
                      : `Demande ${provider} enregistrée en attente : l’accès complet s’active dès confirmation du paiement par l’administrateur.`}
                  </p>
                </div>

                <button
                  type="button"
                  disabled={!selectedPlan.dashboardAccess || isPending}
                  onClick={handleConfirmPlan}
                  className="w-full py-3 min-h-[46px] text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 disabled:cursor-not-allowed rounded-lg transition-colors inline-flex items-center justify-center gap-2"
                >
                  {isPendingKey('confirm-plan') ? (
                    <>
                      <ValidationSpinner size="sm" />
                      <span>Vérification de la formule…</span>
                    </>
                  ) : (
                    <>
                      <Check className="w-4 h-4" />
                      <span>
                        {selectedPlan.priceFCFA === 0
                          ? `Démarrer l’essai gratuit (${selectedPlan.durationDays} jours)`
                          : 'Continuer vers ma boutique →'}
                      </span>
                    </>
                  )}
                </button>
              </aside>
            </div>
          </div>
        )}

        {step === 'onboarding' && (
          <form
            onSubmit={(e) => void handleOnboardingSubmit(e)}
            className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 space-y-6"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-5">
              <div className="space-y-1">
                <p className="text-xs font-semibold text-emerald-700">
                  {selectedPlan.priceFCFA === 0
                    ? `${selectedPlan.name} (${selectedPlan.durationDays} jours · ${selectedPlan.maxDailySales ?? 100} ventes/jour max)`
                    : `Formule ${selectedPlan.name}`}
                </p>
                <h1 className="text-xl font-display font-bold text-[#080E1E]">
                  3. Créez votre boutique vierge
                </h1>
              </div>
              <BoutiqueEmblem preset={logoPreset} size="lg" />
            </div>

            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-emerald-950">
              <span className="font-medium">
                Espace vierge garanti : 0 produit, 0 vente, 0 donnée pré-remplie.
              </span>
              <span className="font-semibold text-emerald-800 inline-flex items-center gap-1.5">
                <Cloud className="w-3.5 h-3.5" />
                {cloudUserEmail
                  ? `Sauvegarde Cloud auto : ${cloudUserEmail}`
                  : 'Connexion Google requise à la validation'}
              </span>
            </div>

            {(onboardingError || cloudAuthError) && (
              <p className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                {onboardingError || cloudAuthError}
              </p>
            )}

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
                  placeholder="Ex. Alimentation Wend-Panga"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300"
                />
                {boutiqueName.trim() && (
                  <p className="text-[11px] text-slate-500 mt-1 font-mono">
                    Identifiant URL : {slugifyBoutique(boutiqueName)}.boutika.ai
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Emblème de la boutique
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
                  placeholder="Ex. Aminata Traoré"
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
                  placeholder="Ex. +226 70 12 34 56"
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
                  placeholder="Ex. Ouagadougou"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Adresse (quartier / marché)
                </label>
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Ex. Marché Central, secteur 4"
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
                  placeholder="Ex. 08h00 - 20h00"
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
                  placeholder="Ex. Alimentation, Mode, Électronique..."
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

            <div className="pt-4 border-t border-slate-200 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setStep('billing')}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-[#080E1E]"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Retour</span>
              </button>
              <button
                type="submit"
                disabled={submittingOnboarding || cloudAuthBusy || isPending}
                className="inline-flex items-center gap-2 px-6 py-3 min-h-[46px] text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-75 rounded-lg transition-colors"
              >
                {submittingOnboarding ? (
                  <ValidationSpinner size="sm" />
                ) : (
                  <Store className="w-4 h-4" />
                )}
                <span>
                  {submittingOnboarding
                    ? 'Vérification & création dans le Cloud…'
                    : `Créer ma boutique vierge « ${boutiqueName || 'Ma boutique'} »`}
                </span>
              </button>
            </div>
          </form>
        )}
      </main>
    </div>
  );
};
