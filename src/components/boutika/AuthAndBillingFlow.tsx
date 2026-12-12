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
import { TrustCallout } from './ui/TrustPrimitives';

import { auth } from '../../firebase';
import { findExistingMerchantBoutiqueId } from '../../services/boutikaCloud';

export const PENDING_GOOGLE_AUTH_DRAFT_KEY = 'boutika-pending-google-auth-v1';
const DRAFT_MAX_AGE_MS = 15 * 60 * 1000;

export interface PendingGoogleAuthDraft {
  authMode: 'register' | 'login';
  step: 'auth' | 'billing' | 'onboarding';
  planId: PlanId;
  provider?: 'Orange Money' | 'Moov Money' | 'Agrégateur UEMOA';
  fullName?: string;
  phone?: string;
  city?: string;
  googleEmailHint?: string;
  boutiqueName?: string;
  logoPreset?: BoutiqueProfile['logoPreset'];
  ownerName?: string;
  boutiquePhone?: string;
  address?: string;
  openingHours?: string;
  category?: string;
  acceptedPayments?: PaymentMethodBF[];
  currency?: string;
  savedAt: number;
}

export function loadPendingGoogleAuthDraft(): PendingGoogleAuthDraft | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(PENDING_GOOGLE_AUTH_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingGoogleAuthDraft> | null;
    if (!parsed || typeof parsed !== 'object') return null;
    if (typeof parsed.savedAt !== 'number' || Date.now() - parsed.savedAt > DRAFT_MAX_AGE_MS) {
      window.sessionStorage.removeItem(PENDING_GOOGLE_AUTH_DRAFT_KEY);
      return null;
    }
    const mode = parsed.authMode === 'login' ? 'login' : 'register';
    const step =
      parsed.step === 'billing' || parsed.step === 'onboarding' ? parsed.step : 'auth';
    const planId: PlanId =
      parsed.planId === 'standard' ||
      parsed.planId === 'premium' ||
      parsed.planId === 'business'
        ? parsed.planId
        : 'decouverte';
    return {
      ...parsed,
      authMode: mode,
      step,
      planId,
      savedAt: parsed.savedAt,
    };
  } catch {
    return null;
  }
}

export function clearPendingGoogleAuthDraft(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(PENDING_GOOGLE_AUTH_DRAFT_KEY);
  } catch {
    // Ignore
  }
}

function savePendingGoogleAuthDraft(draft: PendingGoogleAuthDraft): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(PENDING_GOOGLE_AUTH_DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // Ignore si sessionStorage est restreint
  }
}

function sanitizeOptionalEmailHint(raw: string): string | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed) ? trimmed : undefined;
}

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
  cloudBoutiqueError?: string | null;
  onRetryCloudLookup?: () => void;
  cloudAuthBusy?: boolean;
  cloudAuthError?: string | null;
  onGoogleSignIn?: (emailHint?: string) => Promise<boolean>;
  onGoogleSignOut?: () => Promise<void>;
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
  cloudBoutiqueError = null,
  onRetryCloudLookup,
  cloudAuthBusy = false,
  cloudAuthError = null,
  onGoogleSignIn,
  onGoogleSignOut,
  onBackToPublic,
  onCompleteOnboarding,
  onLoginExisting,
}) => {
  const isCloudSignedIn = Boolean(cloudUserEmail);
  const [initialDraft] = useState<PendingGoogleAuthDraft | null>(() => loadPendingGoogleAuthDraft());
  const [step, setStep] = useState<'auth' | 'billing' | 'onboarding'>(
    initialDraft?.step ?? initialStep,
  );
  const [authMode, setAuthMode] = useState<'register' | 'login'>(
    initialDraft?.authMode ?? initialAuthMode,
  );
  const [identityError, setIdentityError] = useState<string | null>(null);
  const [onboardingError, setOnboardingError] = useState<string | null>(null);
  const { isPending, isPendingKey, runDelayed, runWithMinDelay } = useDelayedValidation();
  const submittingOnboarding = isPendingKey('onboarding-submit');

  // Étape 1 : Identité vierge obligatoire + compte Google pour sauvegarde automatique
  const [fullName, setFullName] = useState(initialDraft?.fullName || cloudUserName || '');
  const [phone, setPhone] = useState(initialDraft?.phone || '');
  const [city, setCity] = useState(initialDraft?.city || '');
  const [googleEmailHint, setGoogleEmailHint] = useState(
    initialDraft?.googleEmailHint || cloudUserEmail || '',
  );

  // Étape 2 : Formule
  const [selectedPlanId, setSelectedPlanId] = useState<PlanId>(
    initialDraft?.planId ?? initialPlanId,
  );
  const [provider, setProvider] = useState<'Orange Money' | 'Moov Money' | 'Agrégateur UEMOA'>(
    initialDraft?.provider ?? 'Orange Money',
  );
  const [payerNumber, setPayerNumber] = useState(initialDraft?.phone || '');
  const [paymentState, setPaymentState] = useState<
    'En attente' | 'Essai activé (2 j)' | 'En attente validation Admin'
  >('En attente');

  // Étape 3 : Boutique vierge (aucune donnée pré-remplie fictive)
  const [boutiqueName, setBoutiqueName] = useState(initialDraft?.boutiqueName || '');
  const [logoPreset, setLogoPreset] = useState<BoutiqueProfile['logoPreset']>(
    initialDraft?.logoPreset ?? 'gold-loom',
  );
  const [ownerName, setOwnerName] = useState(
    initialDraft?.ownerName || initialDraft?.fullName || cloudUserName || '',
  );
  const [boutiquePhone, setBoutiquePhone] = useState(
    initialDraft?.boutiquePhone || initialDraft?.phone || '',
  );
  const [address, setAddress] = useState(initialDraft?.address || '');
  const [openingHours, setOpeningHours] = useState(initialDraft?.openingHours || '');
  const [category, setCategory] = useState(initialDraft?.category || '');
  const [acceptedPayments, setAcceptedPayments] = useState<PaymentMethodBF[]>(
    initialDraft?.acceptedPayments && initialDraft.acceptedPayments.length > 0
      ? initialDraft.acceptedPayments
      : ['Espèces', 'Orange Money', 'Moov Money', 'Crédit client'],
  );
  const [currency, setCurrency] = useState(
    initialDraft?.currency || initialBoutique.currency || 'F CFA',
  );

  useEffect(() => {
    if (!initialDraft) {
      setAuthMode(initialAuthMode);
    }
  }, [initialAuthMode, initialDraft]);

  // Au retour d'une redirection Google sur mobile (signInWithRedirect), reprendre exactement l'étape en cours
  useEffect(() => {
    if (!initialDraft || !isCloudSignedIn || cloudBoutiqueLoading) return;
    clearPendingGoogleAuthDraft();
    if (hasCloudBoutique) return;
    if (
      initialDraft.authMode === 'register' &&
      initialDraft.step === 'auth' &&
      (initialDraft.fullName?.trim().length ?? 0) >= 2 &&
      (initialDraft.phone?.trim().length ?? 0) >= 6 &&
      (initialDraft.city?.trim().length ?? 0) >= 2
    ) {
      setStep('billing');
    }
  }, [initialDraft, isCloudSignedIn, cloudBoutiqueLoading, hasCloudBoutique]);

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

    if (hasCloudBoutique) {
      onLoginExisting();
      return;
    }

    // Déclencher signInWithGoogle directement dans le geste utilisateur (crucial sur mobile iOS/Android)
    if (!isCloudSignedIn && onGoogleSignIn) {
      savePendingGoogleAuthDraft({
        authMode: 'register',
        step: 'auth',
        planId: selectedPlanId,
        provider,
        fullName: cleanName,
        phone: cleanPhone,
        city: cleanCity,
        googleEmailHint: googleEmailHint.trim(),
        ownerName: cleanName,
        boutiquePhone: cleanPhone,
        savedAt: Date.now(),
      });
      const ok = await onGoogleSignIn(sanitizeOptionalEmailHint(googleEmailHint));
      if (!ok) return;
      clearPendingGoogleAuthDraft();
    }

    await runWithMinDelay('identity-submit', async () => {
      const signedUid = auth.currentUser?.uid;
      if (signedUid) {
        const existingId = await findExistingMerchantBoutiqueId(signedUid);
        if (existingId) {
          // Boutique déjà existante sur ce compte Google : éviter la création d'un doublon
          setAuthMode('login');
          if (onRetryCloudLookup) onRetryCloudLookup();
          return;
        }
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

    if (!isCloudSignedIn && onGoogleSignIn) {
      savePendingGoogleAuthDraft({
        authMode: 'register',
        step: 'onboarding',
        planId: selectedPlanId,
        provider,
        fullName: cleanOwner,
        phone: cleanPhone,
        city: cleanCity,
        googleEmailHint: googleEmailHint.trim(),
        boutiqueName: cleanBoutiqueName,
        logoPreset,
        ownerName: cleanOwner,
        boutiquePhone: cleanPhone,
        address: address.trim(),
        openingHours: openingHours.trim(),
        category: category.trim(),
        acceptedPayments,
        currency,
        savedAt: Date.now(),
      });
      const signed = await onGoogleSignIn(sanitizeOptionalEmailHint(googleEmailHint));
      if (!signed) {
        setOnboardingError(
          'Connexion Google requise pour activer la sauvegarde Cloud automatique de votre boutique.',
        );
        return;
      }
      clearPendingGoogleAuthDraft();
    }

    await runWithMinDelay('onboarding-submit', async () => {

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
    <div className="min-h-screen bg-[#F4F7FA] text-[#172B3A] flex flex-col">
      <header className="bg-white border-b border-[#E1E8EF] shadow-xs">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-6">
          <button
            type="button"
            onClick={onBackToPublic}
            className="inline-flex items-center gap-2 min-h-[44px] text-xs sm:text-sm font-medium text-[#617282] hover:text-[#17324D] transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Retour à l’accueil</span>
          </button>

          <BoutikaLogo />

          <div className="hidden sm:flex items-center gap-2 text-xs text-[#617282]">
            <span className={step === 'auth' ? 'font-bold text-[#2864A5]' : 'text-[#617282]'}>
              1. Identité &amp; Google
            </span>
            <span>/</span>
            <span className={step === 'billing' ? 'font-bold text-[#2864A5]' : 'text-[#617282]'}>
              2. Formule
            </span>
            <span>/</span>
            <span className={step === 'onboarding' ? 'font-bold text-[#2864A5]' : 'text-[#617282]'}>
              3. Boutique vierge
            </span>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-10">
        {step === 'auth' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-7 rounded-xl border border-[#E1E8EF] bg-white p-6 sm:p-8 shadow-xs space-y-6">
              {isCloudSignedIn && hasCloudBoutique && !cloudBoutiqueLoading && (
                <TrustCallout
                  tone="success"
                  icon={<Cloud className="w-4 h-4 shrink-0" />}
                  title={`Boutique Cloud trouvée sur ${cloudUserEmail}`}
                >
                  <div className="space-y-3">
                    <p className="text-xs leading-relaxed">
                      Votre compte Google possède déjà une boutique sauvegardée dans le Cloud.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={onLoginExisting}
                        className="flex-1 py-2.5 px-4 min-h-[44px] text-xs font-semibold text-white bg-[#218653] hover:bg-[#1B6E44] rounded-xl transition-colors"
                      >
                        Ouvrir ma boutique
                      </button>
                      {onGoogleSignOut && (
                        <button
                          type="button"
                          onClick={() => {
                            setGoogleEmailHint('');
                            void onGoogleSignOut();
                          }}
                          className="py-2.5 px-3 min-h-[44px] text-xs font-semibold text-[#172B3A] bg-white border border-[#E1E8EF] hover:bg-[#F4F7FA] rounded-xl transition-colors"
                        >
                          Changer de compte
                        </button>
                      )}
                    </div>
                  </div>
                </TrustCallout>
              )}

              {isCloudSignedIn && cloudBoutiqueLoading && (
                <div className="rounded-xl border border-[#C4D9EE] bg-[#EEF5FC] px-4 py-3 flex items-center gap-3 text-xs text-[#17324D]">
                  <ValidationSpinner size="sm" />
                  <div>
                    <p className="font-semibold">Recherche de votre boutique Cloud…</p>
                    <p className="text-[#617282]">
                      Synchronisation sécurisée du compte <strong>{cloudUserEmail}</strong>.
                    </p>
                  </div>
                </div>
              )}

              {isCloudSignedIn && !cloudBoutiqueLoading && cloudBoutiqueError && (
                <TrustCallout tone="danger" title="Erreur de synchronisation Cloud">
                  <div className="space-y-2.5 text-xs">
                    <p className="leading-relaxed">{cloudBoutiqueError}</p>
                    {onRetryCloudLookup && (
                      <button
                        type="button"
                        onClick={onRetryCloudLookup}
                        className="px-3.5 py-2 min-h-[38px] text-xs font-semibold text-white bg-[#17324D] hover:bg-[#1E4163] rounded-lg transition-colors"
                      >
                        Réessayer la recherche Cloud
                      </button>
                    )}
                  </div>
                </TrustCallout>
              )}

              <div className="flex items-center gap-1 p-1 bg-[#F4F7FA] border border-[#E1E8EF] rounded-xl">
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('register');
                    setIdentityError(null);
                  }}
                  className={`flex-1 py-2 min-h-[40px] text-xs font-semibold rounded-lg transition-colors ${
                    authMode === 'register'
                      ? 'bg-[#17324D] text-white shadow-xs'
                      : 'text-[#617282] hover:text-[#17324D]'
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
                  className={`flex-1 py-2 min-h-[40px] text-xs font-semibold rounded-lg transition-colors ${
                    authMode === 'login'
                      ? 'bg-[#17324D] text-white shadow-xs'
                      : 'text-[#617282] hover:text-[#17324D]'
                  }`}
                >
                  Déjà une boutique
                </button>
              </div>

              {authMode === 'login' ? (
                <div className="space-y-4">
                  <div className="space-y-1">
                    <h1 className="text-xl font-display font-bold text-[#17324D]">
                      Retrouver ma boutique Cloud
                    </h1>
                    <p className="text-xs text-[#617282] leading-relaxed">
                      Connectez le compte Google utilisé lors de votre inscription pour charger automatiquement votre boutique, vos produits et vos ventes. Vous pouvez utiliser plusieurs téléphones en même temps sur le même compte avec synchronisation en temps réel.
                    </p>
                  </div>

                  {cloudAuthError && (
                    <TrustCallout tone="danger">
                      <span className="text-xs font-medium">{cloudAuthError}</span>
                    </TrustCallout>
                  )}

                  {isCloudSignedIn && !cloudBoutiqueLoading && !hasCloudBoutique && !cloudBoutiqueError && (
                    <TrustCallout tone="warning">
                      <div className="space-y-2 text-xs">
                        <p>
                          Aucune boutique Cloud n’a été trouvée pour <strong>{cloudUserEmail}</strong>.
                        </p>
                        <p className="text-[#617282] leading-relaxed">
                          Vérifiez que vous utilisez bien la même adresse Gmail que lors de l’inscription. Si la boutique avait été créée hors ligne sans synchronisation Cloud sur un ancien téléphone, connectez Google sur l’ancien téléphone pour la sauvegarder d’abord.
                        </p>
                        <div className="flex flex-wrap items-center gap-3 pt-1">
                          {onRetryCloudLookup && (
                            <button
                              type="button"
                              onClick={onRetryCloudLookup}
                              className="px-3 py-1.5 text-xs font-semibold text-[#17324D] bg-white border border-[#E1E8EF] hover:bg-[#F4F7FA] rounded-lg transition-colors"
                            >
                              Réessayer la recherche
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setAuthMode('register')}
                            className="font-semibold text-[#2864A5] hover:underline"
                          >
                            Créer ma boutique vierge →
                          </button>
                        </div>
                      </div>
                    </TrustCallout>
                  )}

                  <div>
                    <label
                      htmlFor="login-google-hint"
                      className="block text-xs font-medium text-[#172B3A] mb-1.5"
                    >
                      Compte Gmail (facultatif)
                    </label>
                    <input
                      id="login-google-hint"
                      type="email"
                      value={googleEmailHint}
                      onChange={(e) => setGoogleEmailHint(e.target.value)}
                      placeholder="Ex. monnom@gmail.com"
                      className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#E1E8EF] bg-white text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#2864A5]"
                    />
                  </div>

                  {onGoogleSignIn && (
                    <button
                      type="button"
                      disabled={cloudAuthBusy}
                      onClick={() => {
                        const validHint = sanitizeOptionalEmailHint(googleEmailHint);
                        const sameAsCurrent =
                          isCloudSignedIn &&
                          cloudUserEmail &&
                          validHint &&
                          validHint.toLowerCase() === cloudUserEmail.trim().toLowerCase();
                        savePendingGoogleAuthDraft({
                          authMode: 'login',
                          step: 'auth',
                          planId: selectedPlanId,
                          googleEmailHint: validHint || '',
                          savedAt: Date.now(),
                        });
                        void onGoogleSignIn(sameAsCurrent ? undefined : validHint);
                      }}
                      className="w-full py-3 px-4 min-h-[46px] text-sm font-semibold text-white bg-[#17324D] hover:bg-[#1E4163] disabled:opacity-75 rounded-xl transition-colors inline-flex items-center justify-center gap-2"
                    >
                      {cloudAuthBusy ? (
                        <ValidationSpinner size="sm" />
                      ) : (
                        <Cloud className="w-4 h-4 text-[#7FD4D7]" />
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
                </div>
              ) : (
                <>
                  <div className="space-y-1">
                    <h1 className="text-xl font-display font-bold text-[#17324D] inline-flex items-center gap-2">
                      <UserCheck className="w-5 h-5 text-[#2864A5]" />
                      <span>1. Identité du commerçant</span>
                    </h1>
                    <p className="text-xs text-[#617282] leading-relaxed">
                      Remplissez votre identité avant de créer votre boutique vierge. Le compte Google connecté servira pour la sauvegarde Cloud automatique.
                    </p>
                  </div>

                  {cloudAuthError && (
                    <TrustCallout tone="danger">
                      <span className="text-xs font-medium">{cloudAuthError}</span>
                    </TrustCallout>
                  )}
                  {identityError && (
                    <TrustCallout tone="danger">
                      <span className="text-xs font-medium">{identityError}</span>
                    </TrustCallout>
                  )}

                  <form
                    noValidate
                    onSubmit={(e) => void handleIdentitySubmit(e)}
                    className="space-y-4"
                  >
                    <div>
                      <label
                        htmlFor="identity-fullname"
                        className="block text-xs font-medium text-[#172B3A] mb-1.5"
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
                        className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#E1E8EF] bg-white text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#2864A5]"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label
                          htmlFor="identity-phone"
                          className="block text-xs font-medium text-[#172B3A] mb-1.5"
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
                          className="w-full px-3.5 py-2.5 text-sm font-mono rounded-xl border border-[#E1E8EF] bg-white text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#2864A5]"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="identity-city"
                          className="block text-xs font-medium text-[#172B3A] mb-1.5"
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
                          className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#E1E8EF] bg-white text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#2864A5]"
                        />
                      </div>
                    </div>

                    <div className="rounded-xl border border-[#C4D9EE] bg-[#EEF5FC] p-4 space-y-3">
                      <div className="space-y-1">
                        <p className="text-xs font-bold text-[#17324D] inline-flex items-center gap-1.5">
                          <Cloud className="w-4 h-4 text-[#2864A5]" />
                          <span>Compte Google (Sauvegarde Cloud automatique) *</span>
                        </p>
                        <p className="text-xs text-[#617282] leading-relaxed">
                          {isCloudSignedIn
                            ? `Connecté avec ${cloudUserEmail}. Toutes vos ventes, produits et clients seront sauvegardés automatiquement sur ce compte.`
                            : 'Indiquez votre adresse Gmail puis validez pour associer votre sauvegarde automatique Cloud.'}
                        </p>
                      </div>

                      {!isCloudSignedIn ? (
                        <div className="space-y-2.5">
                          <input
                            id="identity-google-email"
                            type="email"
                            value={googleEmailHint}
                            onChange={(e) => setGoogleEmailHint(e.target.value)}
                            placeholder="Ex. moncompte@gmail.com (ou choisir dans Google)"
                            className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#C4D9EE] bg-white text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#2864A5]"
                          />
                          {onGoogleSignIn && (
                            <button
                              type="button"
                              disabled={cloudAuthBusy}
                              onClick={() => {
                                setIdentityError(null);
                                savePendingGoogleAuthDraft({
                                  authMode: 'register',
                                  step: 'auth',
                                  planId: selectedPlanId,
                                  provider,
                                  fullName: fullName.trim(),
                                  phone: phone.trim(),
                                  city: city.trim(),
                                  googleEmailHint: googleEmailHint.trim(),
                                  ownerName: fullName.trim(),
                                  boutiquePhone: phone.trim(),
                                  savedAt: Date.now(),
                                });
                                void onGoogleSignIn(sanitizeOptionalEmailHint(googleEmailHint));
                              }}
                              className="w-full py-2.5 px-3.5 min-h-[42px] text-xs font-semibold text-[#17324D] bg-white border border-[#C4D9EE] hover:bg-[#F4F7FA] disabled:opacity-70 rounded-xl transition-colors inline-flex items-center justify-center gap-2"
                            >
                              {cloudAuthBusy ? (
                                <ValidationSpinner size="sm" />
                              ) : (
                                <Cloud className="w-4 h-4 text-[#2864A5]" />
                              )}
                              <span>
                                {cloudAuthBusy
                                  ? 'Connexion Google en cours…'
                                  : cloudAuthError
                                    ? 'Réessayer la connexion Google'
                                    : 'Connecter mon compte Google maintenant'}
                              </span>
                            </button>
                          )}
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-[#218653] inline-flex items-center gap-1">
                            <Check className="w-4 h-4" />
                            Compte Google vérifié : {cloudUserEmail}
                          </span>
                          {onGoogleSignOut && (
                            <button
                              type="button"
                              onClick={() => {
                                setGoogleEmailHint('');
                                void onGoogleSignOut();
                              }}
                              className="text-[#17324D] underline font-medium"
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
                      className="w-full py-3 min-h-[46px] text-sm font-semibold text-white bg-[#17324D] hover:bg-[#1E4163] disabled:opacity-75 rounded-xl transition-colors inline-flex items-center justify-center gap-2"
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

            <aside className="lg:col-span-5 rounded-xl border border-[#25476B] bg-[#17324D] text-white p-6 shadow-xs space-y-5">
              <div className="flex items-center gap-2.5 text-[#7FD4D7]">
                <ShieldCheck className="w-5 h-5" />
                <h2 className="text-sm font-display font-bold">Mode Réel · Espace vierge &amp; Cloud</h2>
              </div>
              <ul className="space-y-3 text-xs text-[#D5E1EC] leading-relaxed">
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
                className="inline-flex items-center gap-1.5 min-h-[40px] text-xs font-semibold text-[#617282] hover:text-[#17324D]"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Modifier mon identité</span>
              </button>
              {cloudUserEmail && (
                <span className="text-xs font-medium text-[#218653] inline-flex items-center gap-1.5">
                  <Cloud className="w-3.5 h-3.5" />
                  <span>Sauvegarde auto : {cloudUserEmail}</span>
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-7 rounded-xl border border-[#E1E8EF] bg-white shadow-xs p-6 space-y-5">
                <h1 className="text-lg font-display font-bold text-[#17324D]">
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
                            ? 'border-[#2864A5] bg-[#EEF5FC]'
                            : 'border-[#E1E8EF] hover:bg-[#F4F7FA]'
                        }`}
                      >
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-bold text-[#17324D]">{p.name}</span>
                            {blocked && (
                              <span className="text-xs font-medium text-[#C34242]">
                                Sans accès privé
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-[#617282]">{p.tagline}</p>
                        </div>
                        <span className="font-mono text-sm font-bold text-[#17324D] tabular-nums whitespace-nowrap">
                          {formatFCFA(p.priceFCFA)}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {!selectedPlan.dashboardAccess ? (
                  <TrustCallout
                    tone="danger"
                    icon={<Lock className="w-4 h-4 shrink-0" />}
                    title="Accès bloqué sur cette formule"
                  >
                    <p className="text-xs">
                      Sélectionnez Essai Gratuit (2 jours), Standard, Premium ou Business pour créer votre boutique.
                    </p>
                  </TrustCallout>
                ) : selectedPlan.priceFCFA === 0 ? (
                  <TrustCallout
                    tone="success"
                    icon={<Check className="w-4 h-4 shrink-0" />}
                    title={`Essai gratuit de ${selectedPlan.durationDays} jours (${selectedPlan.maxDailySales ?? 100} ventes/jour max)`}
                  >
                    <p className="text-xs">
                      Aucun paiement n’est requis pour démarrer votre essai gratuit. À la fin des {selectedPlan.durationDays} jours, toutes vos données restent conservées dans votre compte Google.
                    </p>
                  </TrustCallout>
                ) : (
                  <div className="space-y-4 pt-3 border-t border-[#E1E8EF]">
                    <h2 className="text-sm font-display font-bold text-[#17324D]">
                      Moyen de paiement (Burkina Faso)
                    </h2>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      {(['Orange Money', 'Moov Money', 'Agrégateur UEMOA'] as const).map((prov) => (
                        <button
                          key={prov}
                          type="button"
                          onClick={() => setProvider(prov)}
                          className={`p-3 min-h-[56px] rounded-xl border text-left text-xs font-semibold transition-colors ${
                            provider === prov
                              ? 'border-[#2864A5] bg-[#2864A5] text-white'
                              : 'border-[#E1E8EF] text-[#172B3A] hover:bg-[#F4F7FA]'
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <Smartphone className="w-4 h-4 shrink-0" />
                            <span>{prov}</span>
                          </div>
                          <p
                            className={`text-xs font-normal mt-1 ${
                              provider === prov ? 'text-[#C6DAEE]' : 'text-[#617282]'
                            }`}
                          >
                            Mobile Money
                          </p>
                        </button>
                      ))}
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-[#172B3A] mb-1.5">
                        Numéro Mobile Money
                      </label>
                      <input
                        type="text"
                        value={payerNumber}
                        onChange={(e) => setPayerNumber(e.target.value)}
                        placeholder="Ex. +226 70 12 34 56"
                        className="w-full px-3.5 py-2.5 text-sm font-mono rounded-xl border border-[#E1E8EF] bg-white text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#2864A5]"
                      />
                    </div>
                  </div>
                )}
              </div>

              <aside className="lg:col-span-5 rounded-xl border border-[#E1E8EF] bg-white shadow-xs p-6 space-y-5">
                <h2 className="text-base font-display font-bold text-[#17324D]">
                  Récapitulatif de la formule
                </h2>

                <div className="space-y-2.5 text-xs border-y border-[#E1E8EF] py-4">
                  <div className="flex justify-between">
                    <span className="text-[#617282]">Formule</span>
                    <span className="font-semibold text-[#17324D]">{selectedPlan.name}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#617282]">Durée</span>
                    <span className="font-mono tabular-nums">{selectedPlan.durationDays} jours</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#617282]">Statut</span>
                    <span className="font-semibold text-[#B7791F]">{paymentState}</span>
                  </div>
                  <div className="flex justify-between text-sm font-bold pt-2 border-t border-[#E1E8EF]">
                    <span className="text-[#17324D]">Total à régler</span>
                    <span className="font-mono text-[#2864A5] tabular-nums">
                      {formatFCFA(selectedPlan.priceFCFA)}
                    </span>
                  </div>
                </div>

                <TrustCallout tone="info" icon={<Info className="w-4 h-4 shrink-0" />}>
                  <p className="text-xs">
                    {selectedPlan.priceFCFA === 0
                      ? `Essai gratuit activé immédiatement pour ${selectedPlan.durationDays} jours (${selectedPlan.maxDailySales ?? 100} ventes validées/jour max).`
                      : `Demande ${provider} enregistrée en attente : l’accès complet s’active dès confirmation du paiement par l’administrateur.`}
                  </p>
                </TrustCallout>

                <button
                  type="button"
                  disabled={!selectedPlan.dashboardAccess || isPending}
                  onClick={handleConfirmPlan}
                  className="w-full py-3 min-h-[46px] text-sm font-semibold text-white bg-[#218653] hover:bg-[#1B6E44] disabled:bg-[#E1E8EF] disabled:text-[#617282] disabled:cursor-not-allowed rounded-xl transition-colors inline-flex items-center justify-center gap-2"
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
            noValidate
            onSubmit={(e) => void handleOnboardingSubmit(e)}
            className="rounded-xl border border-[#E1E8EF] bg-white shadow-xs p-6 sm:p-8 space-y-6"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#E1E8EF] pb-5">
              <div className="space-y-1">
                <p className="text-xs font-semibold text-[#087E83]">
                  {selectedPlan.priceFCFA === 0
                    ? `${selectedPlan.name} (${selectedPlan.durationDays} jours · ${selectedPlan.maxDailySales ?? 100} ventes/jour max)`
                    : `Formule ${selectedPlan.name}`}
                </p>
                <h1 className="text-xl font-display font-bold text-[#17324D]">
                  3. Créez votre boutique vierge
                </h1>
              </div>
              <BoutiqueEmblem preset={logoPreset} size="lg" />
            </div>

            <TrustCallout
              tone="teal"
              icon={<Cloud className="w-4 h-4 shrink-0" />}
              action={
                <span className="font-semibold text-xs text-[#087E83]">
                  {cloudUserEmail
                    ? `Sauvegarde Cloud auto : ${cloudUserEmail}`
                    : 'Connexion Google requise à la validation'}
                </span>
              }
            >
              <span className="font-medium text-xs">
                Espace vierge garanti : 0 produit, 0 vente, 0 donnée pré-remplie.
              </span>
            </TrustCallout>

            {(onboardingError || cloudAuthError) && (
              <TrustCallout tone="danger">
                <span className="text-xs font-medium">{onboardingError || cloudAuthError}</span>
              </TrustCallout>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#172B3A] mb-1.5">
                  Nom de la boutique *
                </label>
                <input
                  type="text"
                  required
                  value={boutiqueName}
                  onChange={(e) => setBoutiqueName(e.target.value)}
                  placeholder="Ex. Alimentation Wend-Panga"
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#E1E8EF] bg-white text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#2864A5]"
                />
                {boutiqueName.trim() && (
                  <p className="text-xs text-[#617282] mt-1 font-mono">
                    Identifiant URL : {slugifyBoutique(boutiqueName)}.boutika.ai
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-[#172B3A] mb-1.5">
                  Emblème de la boutique
                </label>
                <div className="grid grid-cols-4 gap-2">
                  {(['gold-loom', 'electric-arch', 'emerald-crown', 'midnight-seal'] as const).map(
                    (preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setLogoPreset(preset)}
                        className={`p-2 min-h-[44px] rounded-xl border flex items-center justify-center transition-colors ${
                          logoPreset === preset
                            ? 'border-[#2864A5] bg-[#EEF5FC]'
                            : 'border-[#E1E8EF] hover:bg-[#F4F7FA]'
                        }`}
                      >
                        <BoutiqueEmblem preset={preset} size="sm" />
                      </button>
                    ),
                  )}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#172B3A] mb-1.5">
                  Nom du propriétaire *
                </label>
                <input
                  type="text"
                  required
                  value={ownerName}
                  onChange={(e) => setOwnerName(e.target.value)}
                  placeholder="Ex. Aminata Traoré"
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#E1E8EF] bg-white text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#2864A5]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#172B3A] mb-1.5">
                  Téléphone *
                </label>
                <input
                  type="text"
                  required
                  value={boutiquePhone}
                  onChange={(e) => setBoutiquePhone(e.target.value)}
                  placeholder="Ex. +226 70 12 34 56"
                  className="w-full px-3.5 py-2.5 text-sm font-mono rounded-xl border border-[#E1E8EF] bg-white text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#2864A5]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#172B3A] mb-1.5">
                  Ville *
                </label>
                <input
                  type="text"
                  required
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="Ex. Ouagadougou"
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#E1E8EF] bg-white text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#2864A5]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#172B3A] mb-1.5">
                  Adresse (quartier / marché)
                </label>
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Ex. Marché Central, secteur 4"
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#E1E8EF] bg-white text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#2864A5]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#172B3A] mb-1.5">
                  Horaires d’ouverture
                </label>
                <input
                  type="text"
                  value={openingHours}
                  onChange={(e) => setOpeningHours(e.target.value)}
                  placeholder="Ex. 08h00 - 20h00"
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#E1E8EF] bg-white text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#2864A5]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#172B3A] mb-1.5">
                  Catégorie commerciale
                </label>
                <input
                  type="text"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  placeholder="Ex. Alimentation, Mode, Électronique..."
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#E1E8EF] bg-white text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#2864A5]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#172B3A] mb-1.5">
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
                        className={`px-3 py-1.5 min-h-[38px] text-xs font-medium rounded-xl border transition-colors ${
                          active
                            ? 'bg-[#17324D] text-white border-[#17324D]'
                            : 'bg-white text-[#617282] border-[#E1E8EF] hover:border-[#2864A5]'
                        }`}
                      >
                        {m}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#172B3A] mb-1.5">
                  Devise
                </label>
                <select
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#E1E8EF] bg-white text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#2864A5]"
                >
                  <option value="F CFA">F CFA (XOF — Burkina Faso / UEMOA)</option>
                  <option value="FCFA (XAF)">FCFA (XAF — CEMAC)</option>
                  <option value="EUR">Euro (€)</option>
                </select>
              </div>
            </div>

            <div className="pt-4 border-t border-[#E1E8EF] flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setStep('billing')}
                className="inline-flex items-center gap-1.5 min-h-[44px] text-xs font-semibold text-[#617282] hover:text-[#17324D]"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Retour</span>
              </button>
              <button
                type="submit"
                disabled={submittingOnboarding || cloudAuthBusy || isPending}
                className="inline-flex items-center gap-2 px-6 py-3 min-h-[46px] text-sm font-semibold text-white bg-[#17324D] hover:bg-[#1E4163] disabled:opacity-75 rounded-xl transition-colors"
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
