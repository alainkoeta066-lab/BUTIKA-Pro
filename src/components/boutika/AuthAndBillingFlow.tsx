import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowLeftRight,
  Check,
  CheckCircle2,
  Cloud,
  Eye,
  EyeOff,
  FileKey2,
  HardDrive,
  Info,
  Lock,
  Phone,
  ShieldCheck,
  Smartphone,
  Store,
  Upload,
  UserCheck,
} from 'lucide-react';
import { formatFCFA, slugifyBoutique } from '../../data/boutikaSeed';
import {
  BoutiqueProfile,
  EncryptedShopBackupPreview,
  PaymentMethodBF,
  PlanId,
  SubscriptionPlan,
} from '../../types/boutika';
import { BoutikaLogo, BoutiqueEmblem } from './BoutikaLogo';
import { useDelayedValidation } from '../../hooks/useDelayedValidation';
import { ValidationSpinner } from './ValidationSpinner';
import { TrustCallout } from './ui/TrustPrimitives';

import { auth } from '../../firebase';
import { getRecentAuthDiagnostics } from '../../services/authDiagnostics';
import { findExistingMerchantBoutiqueId } from '../../services/boutikaCloud';
import {
  PHONE_COUNTRY_OPTIONS,
  normalizePhoneWithCountry,
} from '../../utils/phoneCountry';
import { validateLocalAccountPin } from '../../services/localMerchantAuth';
import {
  decryptEncryptedShopBackup,
  inspectBackupFileContent,
  type FullEncryptedShopBundle,
} from '../../utils/encryptedBackup';
import {
  DirectShopTransferPanel,
  type DirectTransferPanelProps,
} from './DirectShopTransferPanel';

import {
  clearPendingGoogleAuthDraft,
  loadPendingGoogleAuthDraft,
  PENDING_GOOGLE_AUTH_DRAFT_KEY,
  savePendingGoogleAuthDraft,
  type LocalPhoneAccountSummary,
  type PendingGoogleAuthDraft,
} from '../../utils/googleAuthDraft';

export {
  clearPendingGoogleAuthDraft,
  loadPendingGoogleAuthDraft,
  PENDING_GOOGLE_AUTH_DRAFT_KEY,
  type LocalPhoneAccountSummary,
  type PendingGoogleAuthDraft,
};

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
  existingLocalAccounts?: LocalPhoneAccountSummary[];
  onCreateLocalPhoneAccount?: (params: {
    phoneRaw: string;
    countryDialCode: string;
    pin: string;
    pinConfirm: string;
    ownerName: string;
    boutiqueName: string;
    city: string;
    logoPreset: BoutiqueProfile['logoPreset'];
    planId: PlanId;
  }) => Promise<{ ok: true } | { ok: false; error: string }>;
  onLoginLocalPhoneAccount?: (params: {
    phoneRaw: string;
    countryDialCode: string;
    pin: string;
  }) => Promise<{ ok: true } | { ok: false; error: string }>;
  onRestoreLocalAccountFromBackup?: (params: {
    bundle: FullEncryptedShopBundle;
    phoneRaw: string;
    countryDialCode: string;
    pin: string;
    pinConfirm: string;
  }) => Promise<{ ok: true } | { ok: false; error: string }>;
  onDirectShopReceived?: DirectTransferPanelProps['onDirectShopReceived'];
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
  existingLocalAccounts = [],
  onCreateLocalPhoneAccount,
  onLoginLocalPhoneAccount,
  onRestoreLocalAccountFromBackup,
  onDirectShopReceived,
}) => {
  const isCloudSignedIn = Boolean(cloudUserEmail);
  const [initialDraft] = useState<PendingGoogleAuthDraft | null>(() => loadPendingGoogleAuthDraft());
  const [accountMethod, setAccountMethod] = useState<'google' | 'phone'>(() =>
    initialDraft ? 'google' : 'google',
  );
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

  // Parcours Compte Téléphone Local (+226 + PIN)
  const [countryDialCode, setCountryDialCode] = useState('+226');
  const [localPhone, setLocalPhone] = useState('');
  const [localPin, setLocalPin] = useState('');
  const [localPinConfirm, setLocalPinConfirm] = useState('');
  const [showLocalPin, setShowLocalPin] = useState(false);
  const [localOwnerName, setLocalOwnerName] = useState('');
  const [localBoutiqueName, setLocalBoutiqueName] = useState('');
  const [localCity, setLocalCity] = useState('');
  const [localLogoPreset, setLocalLogoPreset] =
    useState<BoutiqueProfile['logoPreset']>('emerald-crown');
  const [localPlanId, setLocalPlanId] = useState<PlanId>(
    initialPlanId === 'standard' || initialPlanId === 'premium' || initialPlanId === 'business'
      ? initialPlanId
      : 'decouverte',
  );
  const [localAuthError, setLocalAuthError] = useState<string | null>(null);
  const [showAuthDiagDetails, setShowAuthDiagDetails] = useState(false);

  // Récupération de sauvegarde chiffrée ou transfert direct depuis l'écran de connexion
  const [showBackupRecovery, setShowBackupRecovery] = useState(false);
  const [showDirectTransferReceive, setShowDirectTransferReceive] = useState(false);
  const restoreBackupFileRef = useRef<HTMLInputElement>(null);
  const [recoveryRawFile, setRecoveryRawFile] = useState<{
    fileName: string;
    content: string;
  } | null>(null);
  const [recoveryBackupPassword, setRecoveryBackupPassword] = useState('');
  const [recoveryPreview, setRecoveryPreview] = useState<{
    bundle: FullEncryptedShopBundle;
    preview: EncryptedShopBackupPreview;
  } | null>(null);
  const [recoveryPhone, setRecoveryPhone] = useState('');
  const [recoveryNewPin, setRecoveryNewPin] = useState('');
  const [recoveryNewPinConfirm, setRecoveryNewPinConfirm] = useState('');
  const [recoveryError, setRecoveryError] = useState<string | null>(null);

  useEffect(() => {
    if (!initialDraft) {
      setAuthMode(initialAuthMode);
    }
  }, [initialAuthMode, initialDraft]);

  // Au retour d'une redirection Google sur mobile (signInWithRedirect), reprendre exactement l'étape en cours
  useEffect(() => {
    if (!initialDraft || !isCloudSignedIn || cloudBoutiqueLoading || cloudBoutiqueError) return;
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
  }, [initialDraft, isCloudSignedIn, cloudBoutiqueLoading, cloudBoutiqueError, hasCloudBoutique]);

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

  const switchToPhoneMethod = (targetMode?: 'register' | 'login') => {
    if (!localOwnerName.trim() && fullName.trim()) setLocalOwnerName(fullName.trim());
    if (!localPhone.trim() && phone.trim()) setLocalPhone(phone.trim());
    if (!localCity.trim() && city.trim()) setLocalCity(city.trim());
    if (targetMode) setAuthMode(targetMode);
    setAccountMethod('phone');
    setStep('auth');
    setIdentityError(null);
    setOnboardingError(null);
    setLocalAuthError(null);
  };

  const switchToGoogleMethod = () => {
    if (!fullName.trim() && localOwnerName.trim()) setFullName(localOwnerName.trim());
    if (!phone.trim() && localPhone.trim()) setPhone(localPhone.trim());
    if (!city.trim() && localCity.trim()) setCity(localCity.trim());
    setAccountMethod('google');
    setLocalAuthError(null);
  };

  const triggerGoogleSignInFromStep1 = () => {
    if (!onGoogleSignIn || cloudAuthBusy) return;
    setIdentityError(null);
    setOnboardingError(null);
    const validHint = sanitizeOptionalEmailHint(googleEmailHint);
    savePendingGoogleAuthDraft({
      authMode,
      step,
      planId: selectedPlanId,
      provider,
      fullName: fullName.trim(),
      phone: phone.trim(),
      city: city.trim(),
      googleEmailHint: googleEmailHint.trim(),
      ownerName: ownerName.trim() || fullName.trim(),
      boutiquePhone: boutiquePhone.trim() || phone.trim(),
      savedAt: Date.now(),
    });
    void onGoogleSignIn(validHint).then(() => {
      clearPendingGoogleAuthDraft();
    });
  };

  const latestAuthDiagnostic = (() => {
    const entries = getRecentAuthDiagnostics();
    return entries.length > 0 ? entries[entries.length - 1] : null;
  })();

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
      clearPendingGoogleAuthDraft();
      if (!ok) return;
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
      clearPendingGoogleAuthDraft();
      if (!signed) {
        setOnboardingError(
          'Connexion Google requise pour activer la sauvegarde Cloud automatique de votre boutique.',
        );
        return;
      }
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

  const selectedCountry =
    PHONE_COUNTRY_OPTIONS.find((c) => c.dialCode === countryDialCode) ?? PHONE_COUNTRY_OPTIONS[0];

  const handleLocalCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onCreateLocalPhoneAccount || isPending) return;
    setLocalAuthError(null);

    const phoneCheck = normalizePhoneWithCountry(localPhone, countryDialCode);
    if (phoneCheck.ok === false) {
      setLocalAuthError(phoneCheck.error);
      return;
    }
    const pinCheck = validateLocalAccountPin(localPin);
    if (!pinCheck.valid) {
      setLocalAuthError(pinCheck.reason || 'Code PIN invalide.');
      return;
    }
    if (localPin.trim() !== localPinConfirm.trim()) {
      setLocalAuthError('La confirmation du code PIN ne correspond pas.');
      return;
    }
    if (localOwnerName.trim().length < 2) {
      setLocalAuthError('Veuillez saisir le nom du commerçant.');
      return;
    }
    if (localBoutiqueName.trim().length < 2) {
      setLocalAuthError('Veuillez saisir le nom de votre boutique.');
      return;
    }
    if (localCity.trim().length < 2) {
      setLocalAuthError('Veuillez saisir la ville de votre boutique.');
      return;
    }

    await runWithMinDelay('local-phone-register', async () => {
      const res = await onCreateLocalPhoneAccount({
        phoneRaw: localPhone,
        countryDialCode,
        pin: localPin,
        pinConfirm: localPinConfirm,
        ownerName: localOwnerName,
        boutiqueName: localBoutiqueName,
        city: localCity,
        logoPreset: localLogoPreset,
        planId: localPlanId,
      });
      if (res.ok === false) {
        setLocalAuthError(res.error);
      }
    });
  };

  const handleLocalLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onLoginLocalPhoneAccount || isPending) return;
    setLocalAuthError(null);

    const phoneCheck = normalizePhoneWithCountry(localPhone, countryDialCode);
    if (phoneCheck.ok === false) {
      setLocalAuthError(phoneCheck.error);
      return;
    }
    if (!localPin.trim()) {
      setLocalAuthError('Veuillez saisir votre code PIN.');
      return;
    }

    await runWithMinDelay('local-phone-login', async () => {
      const res = await onLoginLocalPhoneAccount({
        phoneRaw: localPhone,
        countryDialCode,
        pin: localPin,
      });
      if (res.ok === false) {
        setLocalAuthError(res.error);
      }
    });
  };

  const handlePickRecoveryFile = (file: File) => {
    setRecoveryError(null);
    setRecoveryPreview(null);
    setRecoveryRawFile(null);
    const reader = new FileReader();
    reader.onload = () => {
      const raw = typeof reader.result === 'string' ? reader.result : '';
      const inspected = inspectBackupFileContent(raw);
      if (inspected.kind === 'invalid') {
        setRecoveryError(inspected.error);
        return;
      }
      if (inspected.kind !== 'encrypted-v2') {
        setRecoveryError(
          'Ce fichier est une ancienne sauvegarde JSON non chiffrée. Connectez d’abord une boutique locale puis importez-la depuis les Paramètres.',
        );
        return;
      }
      setRecoveryRawFile({ fileName: file.name, content: raw });
    };
    reader.readAsText(file);
  };

  const handleDecryptRecoveryFile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recoveryRawFile || isPending) return;
    setRecoveryError(null);

    await runWithMinDelay('auth-decrypt-backup', async () => {
      const res = await decryptEncryptedShopBackup(recoveryRawFile.content, recoveryBackupPassword);
      if (res.ok === false) {
        setRecoveryError(res.error);
        return;
      }
      setRecoveryPreview({ bundle: res.bundle, preview: res.preview });
      setRecoveryPhone(res.preview.phone || '');
    });
  };

  const handleFinalizeRecoveryRestore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recoveryPreview || !onRestoreLocalAccountFromBackup || isPending) return;
    setRecoveryError(null);

    await runWithMinDelay('auth-apply-backup', async () => {
      const res = await onRestoreLocalAccountFromBackup({
        bundle: recoveryPreview.bundle,
        phoneRaw: recoveryPhone,
        countryDialCode,
        pin: recoveryNewPin,
        pinConfirm: recoveryNewPinConfirm,
      });
      if (res.ok === false) {
        setRecoveryError(res.error);
      }
    });
  };

  return (
    <div className="min-h-screen bg-[#F4F7FA] text-[#172B3A] flex flex-col overflow-x-hidden">
      <header className="bg-white border-b border-[#E1E8EF] shadow-xs">
        <div className="max-w-5xl mx-auto px-3 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-4">
          <button
            type="button"
            onClick={onBackToPublic}
            className="inline-flex items-center gap-1.5 min-h-[44px] text-xs sm:text-sm font-medium text-[#617282] hover:text-[#17324D] transition-colors shrink-0 whitespace-nowrap"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            <span className="sm:hidden">Accueil</span>
            <span className="hidden sm:inline">Retour à l’accueil</span>
          </button>

          <div className="shrink-0">
            <BoutikaLogo />
          </div>

          <div className="hidden sm:flex items-center gap-2 text-xs text-[#617282] shrink-0">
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
        {(step !== 'auth' || (accountMethod === 'google' && authMode === 'register')) && (
          <div className="sm:hidden border-t border-[#E1E8EF] bg-[#F8FAFC] px-3 py-2 grid grid-cols-3 gap-1.5 text-[11px] text-center">
            <span
              className={`py-1 px-1.5 rounded-lg truncate ${
                step === 'auth'
                  ? 'bg-[#EEF5FC] text-[#2864A5] font-bold border border-[#C4D9EE]'
                  : 'text-[#617282]'
              }`}
            >
              1. Identité
            </span>
            <span
              className={`py-1 px-1.5 rounded-lg truncate ${
                step === 'billing'
                  ? 'bg-[#EEF5FC] text-[#2864A5] font-bold border border-[#C4D9EE]'
                  : 'text-[#617282]'
              }`}
            >
              2. Formule
            </span>
            <span
              className={`py-1 px-1.5 rounded-lg truncate ${
                step === 'onboarding'
                  ? 'bg-[#EEF5FC] text-[#2864A5] font-bold border border-[#C4D9EE]'
                  : 'text-[#617282]'
              }`}
            >
              3. Boutique
            </span>
          </div>
        )}
      </header>

      <main className="flex-1 max-w-4xl w-full mx-auto px-3.5 sm:px-6 py-5 sm:py-10">
        {step === 'auth' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 sm:gap-8 items-start">
            <div className="lg:col-span-7 rounded-xl border border-[#E1E8EF] bg-white p-4 sm:p-8 shadow-xs space-y-5 sm:space-y-6">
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

              {/* Choix clair du mode de compte : Google Cloud OU Téléphone local (+ PIN) */}
              <div className="space-y-2">
                <p className="text-xs font-semibold text-[#17324D]">
                  Choisissez comment créer ou ouvrir votre boutique :
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={switchToGoogleMethod}
                    className={`text-left p-3.5 min-h-[64px] rounded-xl border transition-colors flex items-start gap-3 ${
                      accountMethod === 'google'
                        ? 'border-[#2864A5] bg-[#EEF5FC]'
                        : 'border-[#E1E8EF] bg-white hover:bg-[#F4F7FA]'
                    }`}
                  >
                    <Cloud className="w-5 h-5 text-[#2864A5] shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[#17324D]">Continuer avec Google</p>
                      <p className="text-xs text-[#617282] mt-0.5">
                        Sauvegarde Cloud automatique &amp; multi-appareils
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => switchToPhoneMethod()}
                    className={`text-left p-3.5 min-h-[64px] rounded-xl border transition-colors flex items-start gap-3 ${
                      accountMethod === 'phone'
                        ? 'border-[#087E83] bg-[#EDF8F8]'
                        : 'border-[#E1E8EF] bg-white hover:bg-[#F4F7FA]'
                    }`}
                  >
                    <Phone className="w-5 h-5 text-[#087E83] shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[#17324D]">
                        Compte téléphone (+ PIN)
                      </p>
                      <p className="text-xs text-[#617282] mt-0.5">
                        {existingLocalAccounts.length > 0
                          ? `Sans Google · ${existingLocalAccounts.length} boutique${existingLocalAccounts.length > 1 ? 's' : ''} ici`
                          : 'Sans Google · Stockage local hors ligne'}
                      </p>
                    </div>
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-1 p-1 bg-[#F4F7FA] border border-[#E1E8EF] rounded-xl">
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('register');
                    setIdentityError(null);
                    setLocalAuthError(null);
                    setShowBackupRecovery(false);
                  }}
                  className={`flex-1 py-2.5 min-h-[44px] text-xs font-semibold rounded-lg transition-colors ${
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
                    setLocalAuthError(null);
                  }}
                  className={`flex-1 py-2.5 min-h-[44px] text-xs font-semibold rounded-lg transition-colors ${
                    authMode === 'login'
                      ? 'bg-[#17324D] text-white shadow-xs'
                      : 'text-[#617282] hover:text-[#17324D]'
                  }`}
                >
                  Déjà une boutique
                </button>
              </div>

              {accountMethod === 'phone' ? (
                authMode === 'login' ? (
                  <div className="space-y-4">
                    {!showBackupRecovery ? (
                      <>
                        <div className="space-y-1">
                          <h1 className="text-xl font-display font-bold text-[#17324D] flex items-center gap-2">
                            <Phone className="w-5 h-5 text-[#087E83]" />
                            <span>Se connecter avec mon numéro</span>
                          </h1>
                          <p className="text-xs text-[#617282] leading-relaxed">
                            Saisissez le numéro de téléphone et le code PIN créés sur cet appareil.
                            Aucune connexion Internet requise.
                          </p>
                        </div>

                        {existingLocalAccounts.length > 0 && (
                          <div className="rounded-xl border border-[#E1E8EF] bg-[#F4F7FA] p-3 space-y-2">
                            <p className="text-xs font-semibold text-[#17324D]">
                              Boutique(s) enregistrée(s) sur cet appareil :
                            </p>
                            <div className="flex flex-wrap gap-2">
                              {existingLocalAccounts.map((acc) => (
                                <button
                                  key={acc.accountId}
                                  type="button"
                                  onClick={() => {
                                    setLocalPhone(acc.phoneDisplay);
                                    setLocalPin('');
                                    setLocalAuthError(null);
                                  }}
                                  className="px-3 py-2 min-h-[40px] text-xs font-medium rounded-lg border border-[#C6DAEE] bg-white hover:bg-[#EFF5FB] text-[#17324D] text-left transition-colors"
                                >
                                  <span className="font-bold">{acc.boutiqueName}</span> ·{' '}
                                  <span className="font-mono text-[#617282]">
                                    {acc.phoneDisplay}
                                  </span>
                                </button>
                              ))}
                            </div>
                          </div>
                        )}

                        {localAuthError && (
                          <TrustCallout tone="danger">
                            <span className="text-xs font-medium">{localAuthError}</span>
                          </TrustCallout>
                        )}

                        <form
                          noValidate
                          onSubmit={(e) => void handleLocalLoginSubmit(e)}
                          className="space-y-4"
                        >
                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                            <div className="sm:col-span-5">
                              <label
                                htmlFor="local-login-country"
                                className="block text-xs font-medium text-[#172B3A] mb-1.5"
                              >
                                Pays / Indicatif
                              </label>
                              <select
                                id="local-login-country"
                                value={countryDialCode}
                                onChange={(e) => setCountryDialCode(e.target.value)}
                                className="w-full px-3 py-2.5 text-sm rounded-xl border border-[#E1E8EF] bg-white text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#087E83]"
                              >
                                {PHONE_COUNTRY_OPTIONS.map((c) => (
                                  <option key={c.code} value={c.dialCode}>
                                    {c.name} ({c.dialCode})
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div className="sm:col-span-7">
                              <label
                                htmlFor="local-login-phone"
                                className="block text-xs font-medium text-[#172B3A] mb-1.5"
                              >
                                Numéro de téléphone *
                              </label>
                              <input
                                id="local-login-phone"
                                type="tel"
                                required
                                value={localPhone}
                                onChange={(e) => setLocalPhone(e.target.value)}
                                placeholder={selectedCountry.placeholder}
                                className="w-full px-3.5 py-2.5 text-sm font-mono rounded-xl border border-[#E1E8EF] bg-white text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#087E83]"
                              />
                            </div>
                          </div>

                          <div>
                            <label
                              htmlFor="local-login-pin"
                              className="block text-xs font-medium text-[#172B3A] mb-1.5"
                            >
                              Code PIN personnel *
                            </label>
                            <div className="relative">
                              <input
                                id="local-login-pin"
                                type={showLocalPin ? 'text' : 'password'}
                                inputMode="numeric"
                                autoComplete="current-password"
                                required
                                value={localPin}
                                onChange={(e) => setLocalPin(e.target.value)}
                                placeholder="Saisissez votre code PIN"
                                className="w-full pl-3.5 pr-12 py-2.5 min-h-[44px] text-sm font-mono tracking-widest rounded-xl border border-[#E1E8EF] bg-white text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#087E83]"
                              />
                              <button
                                type="button"
                                onClick={() => setShowLocalPin((v) => !v)}
                                aria-label="Afficher ou masquer le code PIN"
                                className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] flex items-center justify-center text-[#617282] hover:text-[#17324D]"
                              >
                                {showLocalPin ? (
                                  <EyeOff className="w-4 h-4" />
                                ) : (
                                  <Eye className="w-4 h-4" />
                                )}
                              </button>
                            </div>
                          </div>

                          <button
                            type="submit"
                            disabled={isPending}
                            className="w-full py-3 px-4 min-h-[46px] text-sm font-semibold text-white bg-[#087E83] hover:bg-[#06666A] disabled:opacity-70 rounded-xl transition-colors inline-flex items-center justify-center gap-2"
                          >
                            {isPendingKey('local-phone-login') ? (
                              <>
                                <ValidationSpinner size="sm" />
                                <span>Vérification du code PIN…</span>
                              </>
                            ) : (
                              <>
                                <Lock className="w-4 h-4" />
                                <span>Ouvrir ma boutique locale</span>
                              </>
                            )}
                          </button>
                        </form>

                        {(onRestoreLocalAccountFromBackup || onDirectShopReceived) && (
                          <div className="pt-3 border-t border-[#E1E8EF] flex flex-col gap-2 text-xs">
                            <span className="text-[#617282]">
                              Nouveau téléphone ou données effacées ?
                            </span>
                            <div className="flex flex-wrap gap-3">
                              {onDirectShopReceived && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setShowDirectTransferReceive(true);
                                    setShowBackupRecovery(false);
                                  }}
                                  className="inline-flex items-center gap-1.5 font-semibold text-[#087E83] hover:underline py-1"
                                >
                                  <ArrowLeftRight className="w-3.5 h-3.5" />
                                  <span>Recevoir depuis mon ancien téléphone (sans Internet)</span>
                                </button>
                              )}
                              {onRestoreLocalAccountFromBackup && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setShowBackupRecovery(true);
                                    setShowDirectTransferReceive(false);
                                    setRecoveryError(null);
                                  }}
                                  className="inline-flex items-center gap-1.5 font-semibold text-[#2864A5] hover:underline py-1"
                                >
                                  <FileKey2 className="w-3.5 h-3.5" />
                                  <span>Récupérer depuis un fichier chiffré (.boutika)</span>
                                </button>
                              )}
                            </div>
                          </div>
                        )}
                      </>
                    ) : (
                      <div className="space-y-4">
                        <div className="flex items-center justify-between gap-2">
                          <h2 className="text-lg font-display font-bold text-[#17324D] flex items-center gap-2">
                            <FileKey2 className="w-5 h-5 text-[#2864A5]" />
                            <span>Récupérer ma boutique (.boutika)</span>
                          </h2>
                          <button
                            type="button"
                            onClick={() => setShowBackupRecovery(false)}
                            className="min-h-[44px] px-2 inline-flex items-center text-xs font-semibold text-[#617282] hover:text-[#17324D]"
                          >
                            ← Retour connexion PIN
                          </button>
                        </div>

                        <p className="text-xs text-[#617282] leading-relaxed">
                          Sélectionnez votre fichier de sauvegarde chiffrée (.boutika) conservé sur
                          un autre support, puis saisissez son mot de passe.
                        </p>

                        <input
                          ref={restoreBackupFileRef}
                          type="file"
                          accept=".boutika,application/json,.json"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) handlePickRecoveryFile(f);
                            e.target.value = '';
                          }}
                        />

                        <button
                          type="button"
                          onClick={() => restoreBackupFileRef.current?.click()}
                          className="w-full py-2.5 px-4 min-h-[44px] text-xs font-semibold rounded-xl border border-[#C6DAEE] bg-[#F4F7FA] hover:bg-[#EFF5FB] text-[#17324D] inline-flex items-center justify-center gap-2"
                        >
                          <Upload className="w-4 h-4 text-[#2864A5]" />
                          <span>
                            {recoveryRawFile
                              ? `Fichier : ${recoveryRawFile.fileName}`
                              : 'Choisir un fichier .boutika'}
                          </span>
                        </button>

                        {recoveryRawFile && !recoveryPreview && (
                          <form
                            onSubmit={(e) => void handleDecryptRecoveryFile(e)}
                            className="space-y-3"
                          >
                            <div>
                              <label
                                htmlFor="auth-recovery-backup-pass"
                                className="block text-xs font-medium text-[#172B3A] mb-1"
                              >
                                Mot de passe de la sauvegarde *
                              </label>
                              <input
                                id="auth-recovery-backup-pass"
                                type="password"
                                value={recoveryBackupPassword}
                                onChange={(e) => setRecoveryBackupPassword(e.target.value)}
                                placeholder="Mot de passe du fichier .boutika"
                                className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#E1E8EF] bg-white text-[#172B3A]"
                              />
                            </div>
                            <button
                              type="submit"
                              disabled={isPending || !recoveryBackupPassword.trim()}
                              className="w-full py-2.5 min-h-[44px] text-xs font-semibold rounded-xl bg-[#2864A5] hover:bg-[#1F538C] text-white disabled:opacity-60"
                            >
                              Déchiffrer et vérifier
                            </button>
                          </form>
                        )}

                        {recoveryPreview && (
                          <form
                            onSubmit={(e) => void handleFinalizeRecoveryRestore(e)}
                            className="rounded-xl border border-[#218653] bg-[#F9FCFA] p-4 space-y-3"
                          >
                            <div className="text-xs space-y-1">
                              <p className="font-bold text-[#218653] flex items-center gap-1.5">
                                <CheckCircle2 className="w-4 h-4" />
                                <span>
                                  Boutique trouvée : {recoveryPreview.preview.boutiqueName}
                                </span>
                              </p>
                              <p className="text-[#617282] font-mono">
                                {recoveryPreview.preview.productsCount} produits ·{' '}
                                {recoveryPreview.preview.salesCount} ventes ·{' '}
                                {recoveryPreview.preview.clientsCount} clients
                              </p>
                            </div>

                            <div>
                              <label className="block text-xs font-medium text-[#172B3A] mb-1">
                                Numéro de téléphone pour cet appareil ({countryDialCode}) *
                              </label>
                              <input
                                type="tel"
                                required
                                value={recoveryPhone}
                                onChange={(e) => setRecoveryPhone(e.target.value)}
                                placeholder={selectedCountry.placeholder}
                                className="w-full px-3 py-2 text-sm font-mono rounded-xl border border-[#E1E8EF] bg-white"
                              />
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              <div>
                                <label className="block text-xs font-medium text-[#172B3A] mb-1">
                                  Nouveau code PIN (4+ chiffres) *
                                </label>
                                <input
                                  type="password"
                                  inputMode="numeric"
                                  required
                                  value={recoveryNewPin}
                                  onChange={(e) => setRecoveryNewPin(e.target.value)}
                                  placeholder="Ex. 4589"
                                  className="w-full px-3 py-2 text-sm font-mono rounded-xl border border-[#E1E8EF] bg-white"
                                />
                              </div>
                              <div>
                                <label className="block text-xs font-medium text-[#172B3A] mb-1">
                                  Confirmer le code PIN *
                                </label>
                                <input
                                  type="password"
                                  inputMode="numeric"
                                  required
                                  value={recoveryNewPinConfirm}
                                  onChange={(e) => setRecoveryNewPinConfirm(e.target.value)}
                                  placeholder="Retapez le PIN"
                                  className="w-full px-3 py-2 text-sm font-mono rounded-xl border border-[#E1E8EF] bg-white"
                                />
                              </div>
                            </div>

                            <button
                              type="submit"
                              disabled={isPending}
                              className="w-full py-2.5 min-h-[44px] text-xs font-semibold rounded-xl bg-[#218653] hover:bg-[#1B6E44] text-white"
                            >
                              Confirmer la restauration et ouvrir ma boutique
                            </button>
                          </form>
                        )}

                        {recoveryError && (
                          <TrustCallout tone="danger">
                            <span className="text-xs font-medium">{recoveryError}</span>
                          </TrustCallout>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="space-y-1">
                      <h1 className="text-xl font-display font-bold text-[#17324D] inline-flex items-center gap-2">
                        <Phone className="w-5 h-5 text-[#087E83]" />
                        <span>Créer un compte avec mon numéro</span>
                      </h1>
                      <p className="text-xs text-[#617282] leading-relaxed">
                        Votre numéro de téléphone sert d’identifiant local sur cet appareil, protégé
                        par votre code PIN personnel. Aucun compte Google et aucune vérification SMS
                        ne sont imposés (une vérification SMS facultative pourra être ajoutée plus
                        tard).
                      </p>
                    </div>

                    {localAuthError && (
                      <TrustCallout tone="danger">
                        <span className="text-xs font-medium">{localAuthError}</span>
                      </TrustCallout>
                    )}

                    <form
                      noValidate
                      onSubmit={(e) => void handleLocalCreateSubmit(e)}
                      className="space-y-4"
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                        <div className="sm:col-span-5">
                          <label
                            htmlFor="local-reg-country"
                            className="block text-xs font-medium text-[#172B3A] mb-1.5"
                          >
                            Indicatif pays *
                          </label>
                          <select
                            id="local-reg-country"
                            value={countryDialCode}
                            onChange={(e) => setCountryDialCode(e.target.value)}
                            className="w-full px-3 py-2.5 text-sm rounded-xl border border-[#E1E8EF] bg-white text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#087E83]"
                          >
                            {PHONE_COUNTRY_OPTIONS.map((c) => (
                              <option key={c.code} value={c.dialCode}>
                                {c.name} ({c.dialCode})
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="sm:col-span-7">
                          <label
                            htmlFor="local-reg-phone"
                            className="block text-xs font-medium text-[#172B3A] mb-1.5"
                          >
                            Numéro de téléphone *
                          </label>
                          <input
                            id="local-reg-phone"
                            type="tel"
                            required
                            value={localPhone}
                            onChange={(e) => setLocalPhone(e.target.value)}
                            placeholder={selectedCountry.placeholder}
                            className="w-full px-3.5 py-2.5 text-sm font-mono rounded-xl border border-[#E1E8EF] bg-white text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#087E83]"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label
                            htmlFor="local-reg-pin"
                            className="block text-xs font-medium text-[#172B3A] mb-1.5"
                          >
                            Code PIN personnel (min. 4) *
                          </label>
                          <div className="relative">
                            <input
                              id="local-reg-pin"
                              type={showLocalPin ? 'text' : 'password'}
                              inputMode="numeric"
                              autoComplete="new-password"
                              required
                              minLength={4}
                              maxLength={12}
                              value={localPin}
                              onChange={(e) => setLocalPin(e.target.value)}
                              placeholder="Ex. 4589"
                              className="w-full pl-3.5 pr-12 py-2.5 min-h-[44px] text-sm font-mono tracking-widest rounded-xl border border-[#E1E8EF] bg-white text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#087E83]"
                            />
                            <button
                              type="button"
                              onClick={() => setShowLocalPin((v) => !v)}
                              aria-label="Afficher ou masquer le code PIN"
                              className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] flex items-center justify-center text-[#617282] hover:text-[#17324D]"
                            >
                              {showLocalPin ? (
                                <EyeOff className="w-4 h-4" />
                              ) : (
                                <Eye className="w-4 h-4" />
                              )}
                            </button>
                          </div>
                        </div>

                        <div>
                          <label
                            htmlFor="local-reg-pin-confirm"
                            className="block text-xs font-medium text-[#172B3A] mb-1.5"
                          >
                            Confirmer le code PIN *
                          </label>
                          <input
                            id="local-reg-pin-confirm"
                            type={showLocalPin ? 'text' : 'password'}
                            inputMode="numeric"
                            autoComplete="new-password"
                            required
                            minLength={4}
                            maxLength={12}
                            value={localPinConfirm}
                            onChange={(e) => setLocalPinConfirm(e.target.value)}
                            placeholder="Retapez le PIN"
                            className="w-full px-3.5 py-2.5 text-sm font-mono tracking-widest rounded-xl border border-[#E1E8EF] bg-white text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#087E83]"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[#E1E8EF]">
                        <div>
                          <label
                            htmlFor="local-reg-owner"
                            className="block text-xs font-medium text-[#172B3A] mb-1.5"
                          >
                            Nom du commerçant *
                          </label>
                          <input
                            id="local-reg-owner"
                            type="text"
                            required
                            value={localOwnerName}
                            onChange={(e) => setLocalOwnerName(e.target.value)}
                            placeholder="Ex. Issa Sawadogo"
                            className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#E1E8EF] bg-white text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#087E83]"
                          />
                        </div>

                        <div>
                          <label
                            htmlFor="local-reg-city"
                            className="block text-xs font-medium text-[#172B3A] mb-1.5"
                          >
                            Ville *
                          </label>
                          <input
                            id="local-reg-city"
                            type="text"
                            required
                            value={localCity}
                            onChange={(e) => setLocalCity(e.target.value)}
                            placeholder="Ex. Bobo-Dioulasso"
                            className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#E1E8EF] bg-white text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#087E83]"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label
                            htmlFor="local-reg-boutique"
                            className="block text-xs font-medium text-[#172B3A] mb-1.5"
                          >
                            Nom de la boutique *
                          </label>
                          <input
                            id="local-reg-boutique"
                            type="text"
                            required
                            value={localBoutiqueName}
                            onChange={(e) => setLocalBoutiqueName(e.target.value)}
                            placeholder="Ex. Alimentation Wend-Panga"
                            className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#E1E8EF] bg-white text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#087E83]"
                          />
                        </div>

                        <div>
                          <label
                            htmlFor="local-reg-plan"
                            className="block text-xs font-medium text-[#172B3A] mb-1.5"
                          >
                            Formule locale
                          </label>
                          <select
                            id="local-reg-plan"
                            value={localPlanId}
                            onChange={(e) => setLocalPlanId(e.target.value as PlanId)}
                            className="w-full px-3 py-2.5 text-sm rounded-xl border border-[#E1E8EF] bg-white text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#087E83]"
                          >
                            {plans
                              .filter((p) => p.dashboardAccess)
                              .map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.name} — {formatFCFA(p.priceFCFA)}
                                </option>
                              ))}
                          </select>
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-[#172B3A] mb-1.5">
                          Emblème de la boutique
                        </label>
                        <div className="grid grid-cols-4 gap-2">
                          {(
                            [
                              'emerald-crown',
                              'gold-loom',
                              'electric-arch',
                              'midnight-seal',
                            ] as const
                          ).map((preset) => (
                            <button
                              key={preset}
                              type="button"
                              onClick={() => setLocalLogoPreset(preset)}
                              className={`p-2 min-h-[44px] rounded-xl border flex items-center justify-center transition-colors ${
                                localLogoPreset === preset
                                  ? 'border-[#087E83] bg-[#EDF8F8]'
                                  : 'border-[#E1E8EF] hover:bg-[#F4F7FA]'
                              }`}
                            >
                              <BoutiqueEmblem preset={preset} size="sm" />
                            </button>
                          ))}
                        </div>
                      </div>

                      <button
                        type="submit"
                        disabled={isPending || !onCreateLocalPhoneAccount}
                        className="w-full py-3 min-h-[46px] text-sm font-semibold text-white bg-[#087E83] hover:bg-[#06666A] disabled:opacity-70 rounded-xl transition-colors inline-flex items-center justify-center gap-2"
                      >
                        {isPendingKey('local-phone-register') ? (
                          <>
                            <ValidationSpinner size="sm" />
                            <span>Création de votre boutique locale…</span>
                          </>
                        ) : (
                          <>
                            <Store className="w-4 h-4" />
                            <span>Créer mon compte et ouvrir ma boutique</span>
                          </>
                        )}
                      </button>
                    </form>
                  </div>
                )
              ) : authMode === 'login' ? (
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
                    <TrustCallout tone="danger" title="Connexion Google impossible">
                      <div className="space-y-2.5 text-xs">
                        <p className="font-medium leading-relaxed">{cloudAuthError}</p>
                        <div className="flex flex-wrap gap-2">
                          {onGoogleSignIn && (
                            <button
                              type="button"
                              disabled={cloudAuthBusy}
                              onClick={triggerGoogleSignInFromStep1}
                              className="px-3 py-2 min-h-[38px] text-xs font-semibold text-white bg-[#17324D] hover:bg-[#1E4163] rounded-lg transition-colors"
                            >
                              Réessayer avec Google
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => switchToPhoneMethod('login')}
                            className="px-3 py-2 min-h-[38px] text-xs font-semibold text-[#087E83] bg-white border border-[#087E83] hover:bg-[#EDF8F8] rounded-lg transition-colors"
                          >
                            Connexion par numéro (+ PIN)
                          </button>
                        </div>
                        {latestAuthDiagnostic && (
                          <div className="pt-1">
                            <button
                              type="button"
                              onClick={() => setShowAuthDiagDetails((v) => !v)}
                              className="text-[11px] font-medium text-[#617282] underline"
                            >
                              {showAuthDiagDetails ? 'Masquer le code technique' : 'Voir le code technique'}
                            </button>
                            {showAuthDiagDetails && (
                              <p className="mt-1.5 p-2 rounded-lg bg-white border border-[#EFC2C2] font-mono text-[11px] text-[#172B3A] break-all">
                                {latestAuthDiagnostic.code} · {latestAuthDiagnostic.platform} ·{' '}
                                {latestAuthDiagnostic.step}
                                {latestAuthDiagnostic.message ? ` — ${latestAuthDiagnostic.message}` : ''}
                              </p>
                            )}
                          </div>
                        )}
                      </div>
                    </TrustCallout>
                  )}

                  {isCloudSignedIn && !cloudBoutiqueLoading && !hasCloudBoutique && !cloudBoutiqueError && (
                    <TrustCallout tone="warning">
                      <div className="space-y-2 text-xs">
                        <p>
                          Aucune boutique Cloud n’a été trouvée pour <strong>{cloudUserEmail}</strong>.
                        </p>
                        <p className="text-[#617282] leading-relaxed">
                          Vérifiez que vous utilisez bien la même adresse Gmail que lors de l’inscription. Si vous êtes un nouveau commerçant, créez votre boutique vierge ci-dessous.
                        </p>
                        <div className="flex flex-wrap items-center gap-2.5 pt-1">
                          {onRetryCloudLookup && (
                            <button
                              type="button"
                              onClick={onRetryCloudLookup}
                              className="px-3 py-1.5 min-h-[36px] text-xs font-semibold text-[#17324D] bg-white border border-[#E1E8EF] hover:bg-[#F4F7FA] rounded-lg transition-colors"
                            >
                              Réessayer la recherche
                            </button>
                          )}
                          {onGoogleSignOut && (
                            <button
                              type="button"
                              onClick={() => {
                                setGoogleEmailHint('');
                                void onGoogleSignOut();
                              }}
                              className="px-3 py-1.5 min-h-[36px] text-xs font-semibold text-[#17324D] bg-white border border-[#E1E8EF] hover:bg-[#F4F7FA] rounded-lg transition-colors"
                            >
                              Changer de compte
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setAuthMode('register')}
                            className="font-semibold text-[#2864A5] hover:underline py-1"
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
                        void onGoogleSignIn(sameAsCurrent ? undefined : validHint).then(() => {
                          clearPendingGoogleAuthDraft();
                        });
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
                    <TrustCallout tone="danger" title="Connexion Google impossible">
                      <div className="space-y-2.5 text-xs">
                        <p className="font-medium leading-relaxed">{cloudAuthError}</p>
                        <div className="flex flex-wrap gap-2">
                          {onGoogleSignIn && (
                            <button
                              type="button"
                              disabled={cloudAuthBusy}
                              onClick={triggerGoogleSignInFromStep1}
                              className="px-3 py-2 min-h-[38px] text-xs font-semibold text-white bg-[#17324D] hover:bg-[#1E4163] rounded-lg transition-colors"
                            >
                              Réessayer avec Google
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => switchToPhoneMethod('register')}
                            className="px-3 py-2 min-h-[38px] text-xs font-semibold text-[#087E83] bg-white border border-[#087E83] hover:bg-[#EDF8F8] rounded-lg transition-colors"
                          >
                            Créer sans Google (Numéro + PIN)
                          </button>
                        </div>
                        {latestAuthDiagnostic && (
                          <div className="pt-1">
                            <button
                              type="button"
                              onClick={() => setShowAuthDiagDetails((v) => !v)}
                              className="text-[11px] font-medium text-[#617282] underline"
                            >
                              {showAuthDiagDetails ? 'Masquer le code technique' : 'Voir le code technique'}
                            </button>
                            {showAuthDiagDetails && (
                              <p className="mt-1.5 p-2 rounded-lg bg-white border border-[#EFC2C2] font-mono text-[11px] text-[#172B3A] break-all">
                                {latestAuthDiagnostic.code} · {latestAuthDiagnostic.platform} ·{' '}
                                {latestAuthDiagnostic.step}
                                {latestAuthDiagnostic.message ? ` — ${latestAuthDiagnostic.message}` : ''}
                              </p>
                            )}
                          </div>
                        )}
                      </div>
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

                    <div className="rounded-xl border border-[#C4D9EE] bg-[#EEF5FC] p-3.5 sm:p-4 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-bold text-[#17324D] inline-flex items-center gap-1.5">
                          <Cloud className="w-4 h-4 text-[#2864A5] shrink-0" />
                          <span>Compte Google (Sauvegarde Cloud automatique)</span>
                        </p>
                        {!isCloudSignedIn && onGoogleSignIn && (
                          <button
                            type="button"
                            disabled={cloudAuthBusy}
                            onClick={triggerGoogleSignInFromStep1}
                            className="text-xs font-semibold text-[#2864A5] hover:underline disabled:opacity-60"
                          >
                            {cloudAuthBusy ? 'Connexion…' : 'Connecter maintenant'}
                          </button>
                        )}
                      </div>

                      {!isCloudSignedIn ? (
                        <div className="space-y-2">
                          <p className="text-xs text-[#617282] leading-relaxed">
                            En cliquant sur le bouton bleu ci-dessous, le sélecteur de compte Google de votre appareil s’ouvrira pour enregistrer votre boutique en sécurité.
                          </p>
                          <input
                            id="identity-google-email"
                            type="email"
                            value={googleEmailHint}
                            onChange={(e) => setGoogleEmailHint(e.target.value)}
                            placeholder="Adresse Gmail (facultatif — sinon choisissez sur l’écran Google)"
                            className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#C4D9EE] bg-white text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#2864A5]"
                          />
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-[#218653] inline-flex items-center gap-1.5 break-all">
                            <Check className="w-4 h-4 shrink-0" />
                            Compte Google vérifié : {cloudUserEmail}
                          </span>
                          {onGoogleSignOut && (
                            <button
                              type="button"
                              onClick={() => {
                                setGoogleEmailHint('');
                                void onGoogleSignOut();
                              }}
                              className="text-[#17324D] underline font-medium shrink-0"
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
                      className="w-full py-3 px-4 min-h-[48px] text-sm font-semibold text-white bg-[#17324D] hover:bg-[#1E4163] disabled:opacity-75 rounded-xl transition-colors inline-flex items-center justify-center gap-2"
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

                    <div className="pt-1 text-center space-y-1.5">
                      <button
                        type="button"
                        onClick={() => switchToPhoneMethod('register')}
                        className="text-xs font-medium text-[#087E83] hover:underline py-1 block w-full"
                      >
                        Pas de compte Gmail ou problème Google ? Créer avec mon numéro (+ PIN) →
                      </button>
                      {onDirectShopReceived && (
                        <button
                          type="button"
                          onClick={() => setShowDirectTransferReceive(true)}
                          className="text-xs font-semibold text-[#2864A5] hover:underline py-1 inline-flex items-center justify-center gap-1.5"
                        >
                          <ArrowLeftRight className="w-3.5 h-3.5" />
                          <span>Déjà une boutique sur un ancien téléphone ? Recevoir ici →</span>
                        </button>
                      )}
                    </div>
                  </form>
                </>
              )}
              {showDirectTransferReceive && onDirectShopReceived && (
                <div className="pt-4 border-t border-[#E1E8EF]">
                  <DirectShopTransferPanel
                    context="onboarding_receive"
                    onDirectShopReceived={onDirectShopReceived}
                    onCancel={() => setShowDirectTransferReceive(false)}
                  />
                </div>
              )}
            </div>

            <aside className="lg:col-span-5 rounded-xl border border-[#25476B] bg-[#17324D] text-white p-6 shadow-xs space-y-5">
              {accountMethod === 'phone' ? (
                <>
                  <div className="flex items-center gap-2.5 text-[#7FD4D7]">
                    <HardDrive className="w-5 h-5" />
                    <h2 className="text-sm font-display font-bold">
                      Compte téléphone · Hors ligne &amp; Autonome
                    </h2>
                  </div>
                  <ul className="space-y-3 text-xs text-[#D5E1EC] leading-relaxed">
                    <li>• Votre boutique est enregistrée sur cet appareil.</li>
                    <li>• Aucune connexion Internet nécessaire pour les ventes classiques.</li>
                    <li>
                      • Pensez à sauvegarder vos données pour les récupérer en cas de perte du
                      téléphone.
                    </li>
                    <li>
                      • Votre fichier de sauvegarde doit être conservé sur un autre support.
                    </li>
                  </ul>
                  <div className="pt-3 border-t border-[#25476B] text-xs text-[#9DB4CA] space-y-1.5">
                    <p className="font-semibold text-white flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4 text-[#F5C77E]" />
                      <span>Vérification SMS facultative</span>
                    </p>
                    <p>
                      Le numéro saisi sert d’identifiant local pour ouvrir votre boutique avec votre
                      code PIN. Aucun SMS n’est envoyé lors de l’inscription locale.
                    </p>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex items-center gap-2.5 text-[#7FD4D7]">
                    <ShieldCheck className="w-5 h-5" />
                    <h2 className="text-sm font-display font-bold">
                      Mode Réel · Espace vierge &amp; Cloud
                    </h2>
                  </div>
                  <ul className="space-y-3 text-xs text-[#D5E1EC] leading-relaxed">
                    <li>
                      • Chaque nouvelle boutique démarre à zéro : 0 produit, 0 vente, 0 fausse
                      donnée.
                    </li>
                    <li>
                      • Sauvegarde automatique dans le Cloud sur votre compte Google (et cache hors
                      ligne sur l’appareil).
                    </li>
                    <li>
                      • Essai gratuit encadré de 2 jours (100 ventes/jour max), puis abonnement dès 2
                      000 F CFA/mois.
                    </li>
                    <li>
                      • Après votre première connexion, l’application s’ouvre directement sur votre
                      tableau de bord.
                    </li>
                  </ul>
                </>
              )}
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
              <TrustCallout tone="danger" title="Finalisation requise">
                <div className="space-y-2 text-xs">
                  <p className="font-medium leading-relaxed">{onboardingError || cloudAuthError}</p>
                  {cloudAuthError && (
                    <button
                      type="button"
                      onClick={() => switchToPhoneMethod('register')}
                      className="px-3 py-1.5 min-h-[36px] text-xs font-semibold text-[#087E83] bg-white border border-[#087E83] hover:bg-[#EDF8F8] rounded-lg transition-colors"
                    >
                      Passer au compte téléphone (+ PIN)
                    </button>
                  )}
                </div>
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

            <div className="pt-4 border-t border-[#E1E8EF] flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setStep('billing')}
                className="inline-flex items-center justify-center sm:justify-start gap-1.5 min-h-[44px] text-xs font-semibold text-[#617282] hover:text-[#17324D]"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Retour</span>
              </button>
              <button
                type="submit"
                disabled={submittingOnboarding || cloudAuthBusy || isPending}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-3 min-h-[46px] text-sm font-semibold text-white bg-[#17324D] hover:bg-[#1E4163] disabled:opacity-75 rounded-xl transition-colors"
              >
                {submittingOnboarding ? (
                  <ValidationSpinner size="sm" />
                ) : (
                  <Store className="w-4 h-4 shrink-0" />
                )}
                <span className="truncate">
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
