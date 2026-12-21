import React, { useEffect, useRef, useState } from 'react';
import {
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
import { isAndroidDevice, isNativeApp, isWebView } from '../../utils/platformRuntime';
import {
  CLOUD_FALLBACK_TO_LOCAL_MSG,
  LOCAL_MODE_BACKUP_REMINDER,
} from '../../services/nativeGoogleAuth';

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
    fallbackCredentials?: {
      phoneRaw: string;
      countryDialCode: string;
      pin: string;
      pinConfirm: string;
    };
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
    address?: string;
    openingHours?: string;
    category?: string;
    acceptedPayments?: PaymentMethodBF[];
    currency?: string;
    logoPreset: BoutiqueProfile['logoPreset'];
    planId: PlanId;
    fallbackFromCloud?: boolean;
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
  const runningInNativeApk = isNativeApp();
  const runningInWebView = isWebView();
  const runningOnAndroid = isAndroidDevice();
  const androidLocalOnlyRegister = runningOnAndroid && !isCloudSignedIn;
  const [initialDraft] = useState<PendingGoogleAuthDraft | null>(() => loadPendingGoogleAuthDraft());
  const [step, setStep] = useState<'auth' | 'billing' | 'onboarding'>(() =>
    androidLocalOnlyRegister && (initialDraft?.authMode ?? initialAuthMode) === 'register'
      ? 'auth'
      : initialDraft?.step ?? initialStep,
  );
  const [authMode, setAuthMode] = useState<'register' | 'login'>(
    initialDraft?.authMode ?? initialAuthMode,
  );
  const [creationMethod, setCreationMethod] = useState<'google' | 'local'>(() =>
    androidLocalOnlyRegister ? 'local' : cloudUserEmail ? 'google' : 'local',
  );
  const [loginMethod, setLoginMethod] = useState<'google' | 'local'>(() =>
    runningOnAndroid && !cloudUserEmail ? 'local' : cloudUserEmail ? 'google' : 'local',
  );
  const [fellBackFromCloud, setFellBackFromCloud] = useState(false);
  const [identityError, setIdentityError] = useState<string | null>(null);
  const [onboardingError, setOnboardingError] = useState<string | null>(null);
  const [cloudOptionalNotice, setCloudOptionalNotice] = useState<string | null>(null);
  const { isPending, isPendingKey, runDelayed, runWithMinDelay } = useDelayedValidation();
  const submittingOnboarding = isPendingKey('onboarding-submit');

  // Étape 1 : Identité locale (Nom, Téléphone, Ville, Code PIN 4+ chiffres) + choix Google Cloud
  const [countryDialCode, setCountryDialCode] = useState(initialDraft?.countryDialCode || '+226');
  const [fullName, setFullName] = useState(initialDraft?.fullName || cloudUserName || '');
  const [phone, setPhone] = useState(initialDraft?.phone || '');
  const [city, setCity] = useState(initialDraft?.city || '');
  const [googleEmailHint, setGoogleEmailHint] = useState(
    initialDraft?.googleEmailHint || cloudUserEmail || '',
  );

  // Code PIN à 4+ chiffres choisi dès l'inscription (pour fonctionner 100% en local sans Google)
  const [localPhone, setLocalPhone] = useState(initialDraft?.phone || '');
  const [localPin, setLocalPin] = useState('');
  const [localPinConfirm, setLocalPinConfirm] = useState('');
  const [showLocalPin, setShowLocalPin] = useState(false);
  const [localAuthError, setLocalAuthError] = useState<string | null>(null);
  const [showAuthDiagDetails, setShowAuthDiagDetails] = useState(false);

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

  // Au retour d'une redirection Google sur navigateur mobile, reprendre l'étape en cours si des champs étaient saisis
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
    if (cloudUserEmail) {
      setCreationMethod('google');
      setLoginMethod('google');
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

  const applyStep1CloudFallback = () => {
    setFellBackFromCloud(true);
    setCreationMethod('local');
    setCloudOptionalNotice(
      "La connexion Google Cloud n'a pas abouti. Bascule automatique vers la création locale Numéro + PIN : choisissez votre code PIN ci-dessous pour créer votre boutique sur cet appareil.",
    );
  };

  const triggerGoogleSignInWithFallback = async (): Promise<boolean> => {
    if (!onGoogleSignIn || cloudAuthBusy) return false;
    setIdentityError(null);
    setOnboardingError(null);
    setCloudOptionalNotice(null);

    // Hors ligne : basculer immédiatement sans bloquer
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      if (authMode === 'register') {
        applyStep1CloudFallback();
      } else {
        setCloudOptionalNotice(
          'Pas de connexion Internet détectée. Utilisez votre Numéro + PIN ci-dessous pour ouvrir votre boutique locale.',
        );
      }
      return false;
    }

    // Dans une WebView Android hors APK natif, ne jamais lancer OAuth Web bloqué par Google
    if (runningInWebView && !runningInNativeApk) {
      if (authMode === 'register') {
        applyStep1CloudFallback();
      } else {
        setCloudOptionalNotice(
          'Connexion Google non disponible dans ce navigateur intégré. Utilisez Numéro + PIN ou Chrome/PWA.',
        );
      }
      return false;
    }

    const validHint = sanitizeOptionalEmailHint(googleEmailHint);
    savePendingGoogleAuthDraft({
      authMode,
      step,
      planId: selectedPlanId,
      provider,
      countryDialCode,
      fullName: fullName.trim(),
      phone: phone.trim(),
      city: city.trim(),
      googleEmailHint: googleEmailHint.trim(),
      ownerName: ownerName.trim() || fullName.trim(),
      boutiquePhone: boutiquePhone.trim() || phone.trim(),
      savedAt: Date.now(),
    });

    let ok = false;
    try {
      ok = await Promise.race<boolean>([
        onGoogleSignIn(validHint),
        new Promise<boolean>((resolve) => {
          window.setTimeout(() => resolve(false), 15_000);
        }),
      ]);
    } catch {
      ok = false;
    }
    clearPendingGoogleAuthDraft();

    if (!ok) {
      if (authMode === 'register') {
        applyStep1CloudFallback();
      } else {
        setCloudOptionalNotice(
          "La connexion Google n'a pas abouti (annulée, bloquée ou hors ligne). Vous pouvez réessayer ou vous connecter avec Numéro + PIN.",
        );
      }
    } else {
      setFellBackFromCloud(false);
    }
    return ok;
  };

  const triggerOptionalGoogleSignIn = () => {
    void triggerGoogleSignInWithFallback();
  };

  const latestAuthDiagnostic = (() => {
    const entries = getRecentAuthDiagnostics();
    return entries.length > 0 ? entries[entries.length - 1] : null;
  })();

  const nonBlockingCloudMessage = (() => {
    if (cloudOptionalNotice) return cloudOptionalNotice;
    if (!cloudAuthError) return null;
    if (authMode === 'register') {
      return "La connexion Google Cloud n'a pas abouti. Vous pouvez poursuivre en mode local avec votre Numéro + PIN sur cet appareil.";
    }
    return cloudAuthError;
  })();

  const handleIdentitySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isPending) return;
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

    const phoneCheck = normalizePhoneWithCountry(cleanPhone, countryDialCode);
    if (phoneCheck.ok === false) {
      runDelayed('identity-submit', () => setIdentityError(phoneCheck.error));
      return;
    }

    if (cleanCity.length < 2) {
      runDelayed('identity-submit', () => setIdentityError('Veuillez saisir votre ville.'));
      return;
    }

    // Parcours unique 100% local sur Android (infos commerçant + boutique + code personnel)
    if (androidLocalOnlyRegister) {
      const cleanBoutiqueName = boutiqueName.trim();
      if (cleanBoutiqueName.length < 2) {
        runDelayed('identity-submit', () =>
          setIdentityError('Veuillez saisir le nom de votre boutique.'),
        );
        return;
      }
      const pinCheck = validateLocalAccountPin(localPin);
      if (!pinCheck.valid) {
        runDelayed('identity-submit', () =>
          setIdentityError(
            pinCheck.reason || 'Veuillez créer un code personnel valide (min. 4 chiffres).',
          ),
        );
        return;
      }
      if (localPin.trim() !== localPinConfirm.trim()) {
        runDelayed('identity-submit', () =>
          setIdentityError('La confirmation du code personnel ne correspond pas.'),
        );
        return;
      }
      if (!onCreateLocalPhoneAccount) {
        setIdentityError('Module de création locale indisponible.');
        return;
      }
      await runWithMinDelay('identity-submit', async () => {
        const res = await onCreateLocalPhoneAccount({
          phoneRaw: phoneCheck.display,
          countryDialCode,
          pin: localPin,
          pinConfirm: localPinConfirm,
          ownerName: cleanName,
          boutiqueName: cleanBoutiqueName,
          city: cleanCity,
          address: address.trim(),
          openingHours: openingHours.trim(),
          category: category.trim() || 'Commerce général',
          acceptedPayments,
          currency,
          logoPreset,
          planId: selectedPlanId,
          fallbackFromCloud: false,
        });
        if (res.ok === false) {
          setIdentityError(res.error);
          return;
        }
        clearPendingGoogleAuthDraft();
      });
      return;
    }

    // Si l'utilisateur a choisi Google Cloud mais n'est pas encore connecté, tenter la connexion Google (bascule auto vers local si échec)
    if (creationMethod === 'google' && !isCloudSignedIn) {
      const signedIn = await triggerGoogleSignInWithFallback();
      if (!signedIn) {
        // Bascule automatique effectuée vers 'local' avec encadré bleu ; l'utilisateur saisit son PIN sans rien perdre
        return;
      }
    }

    // En mode Numéro + PIN (ou dès qu'un PIN est saisi), valider le code PIN choisi par le commerçant
    const shouldValidatePin =
      creationMethod === 'local' ||
      !isCloudSignedIn ||
      localPin.trim().length > 0 ||
      localPinConfirm.trim().length > 0;
    if (shouldValidatePin) {
      const pinCheck = validateLocalAccountPin(localPin);
      if (!pinCheck.valid) {
        runDelayed('identity-submit', () =>
          setIdentityError(pinCheck.reason || 'Veuillez créer un code PIN valide (min. 4 chiffres).'),
        );
        return;
      }
      if (localPin.trim() !== localPinConfirm.trim()) {
        runDelayed('identity-submit', () =>
          setIdentityError('La confirmation du code PIN ne correspond pas.'),
        );
        return;
      }
    }

    setOwnerName(cleanName);
    setBoutiquePhone(phoneCheck.display);
    setLocalPhone(phoneCheck.display);
    if (!payerNumber.trim()) {
      setPayerNumber(phoneCheck.display);
    }

    if (isCloudSignedIn && hasCloudBoutique) {
      onLoginExisting();
      return;
    }

    await runWithMinDelay('identity-submit', async () => {
      if (isCloudSignedIn) {
        const signedUid = auth.currentUser?.uid;
        if (signedUid) {
          try {
            const existingId = await findExistingMerchantBoutiqueId(signedUid);
            if (existingId) {
              setAuthMode('login');
              setLoginMethod('google');
              if (onRetryCloudLookup) onRetryCloudLookup();
              return;
            }
          } catch {
            // En cas de perte réseau pendant la vérification, poursuivre vers les étapes suivantes sans bloquer
          }
        }
      }
      savePendingGoogleAuthDraft({
        authMode: 'register',
        step: 'billing',
        planId: selectedPlanId,
        provider,
        countryDialCode,
        fullName: cleanName,
        phone: cleanPhone,
        city: cleanCity,
        googleEmailHint: googleEmailHint.trim(),
        ownerName: cleanName,
        boutiquePhone: phoneCheck.display,
        savedAt: Date.now(),
      });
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

    // Parcours Cloud Google (avec repli automatique 100% local dans App.tsx si le Cloud échoue)
    if (creationMethod === 'google' || isCloudSignedIn) {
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
          fallbackCredentials: {
            phoneRaw: cleanPhone,
            countryDialCode,
            pin: localPin,
            pinConfirm: localPinConfirm,
          },
        });
      });
      return;
    }

    // Parcours 100% local Numéro + PIN : création immédiate même sans Internet
    if (!onCreateLocalPhoneAccount) {
      setOnboardingError('Module de création locale indisponible.');
      return;
    }

    const pinCheck = validateLocalAccountPin(localPin);
    if (!pinCheck.valid || localPin.trim() !== localPinConfirm.trim()) {
      setOnboardingError(
        'Veuillez définir votre code PIN à 4 chiffres à l’étape 1 avant de finaliser.',
      );
      setStep('auth');
      return;
    }

    await runWithMinDelay('onboarding-submit', async () => {
      const res = await onCreateLocalPhoneAccount({
        phoneRaw: cleanPhone,
        countryDialCode,
        pin: localPin,
        pinConfirm: localPinConfirm,
        ownerName: cleanOwner,
        boutiqueName: cleanBoutiqueName,
        city: cleanCity,
        address: address.trim(),
        openingHours: openingHours.trim(),
        category: category.trim() || 'Commerce général',
        acceptedPayments,
        currency,
        logoPreset,
        planId: selectedPlanId,
        fallbackFromCloud: fellBackFromCloud,
      });
      if (res.ok === false) {
        setOnboardingError(res.error);
        return;
      }
      clearPendingGoogleAuthDraft();
    });
  };

  const selectedCountry =
    PHONE_COUNTRY_OPTIONS.find((c) => c.dialCode === countryDialCode) ?? PHONE_COUNTRY_OPTIONS[0];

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

          {androidLocalOnlyRegister && authMode === 'register' ? (
            <div className="hidden sm:flex items-center gap-1.5 text-xs font-semibold text-[#087E83] shrink-0">
              <HardDrive className="w-3.5 h-3.5" />
              <span>Inscription locale Android</span>
            </div>
          ) : (
            <div className="hidden sm:flex items-center gap-2 text-xs text-[#617282] shrink-0">
              <span className={step === 'auth' ? 'font-bold text-[#2864A5]' : 'text-[#617282]'}>
                1. Identité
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
          )}
        </div>
        {!(androidLocalOnlyRegister && authMode === 'register') &&
          (step !== 'auth' || authMode === 'register') && (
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
                <div className="rounded-xl border border-[#C4D9EE] bg-[#EEF5FC] p-3.5 text-xs text-[#17324D] space-y-2">
                  <p className="font-semibold">Synchronisation Cloud momentanément indisponible</p>
                  <p className="text-[#617282] leading-relaxed">{cloudBoutiqueError}</p>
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
              )}

              <div className="flex items-center gap-1 p-1 bg-[#F4F7FA] border border-[#E1E8EF] rounded-xl">
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('register');
                    setIdentityError(null);
                    setLocalAuthError(null);
                    setCloudOptionalNotice(null);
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
                    setCloudOptionalNotice(null);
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

              {authMode === 'login' ? (
                <div className="space-y-5">
                  {!showBackupRecovery ? (
                    <>
                      <div className="space-y-2">
                        <h1 className="text-xl font-display font-bold text-[#17324D] flex items-center gap-2">
                          <UserCheck className="w-5 h-5 text-[#087E83]" />
                          <span>Ouvrir ma boutique</span>
                        </h1>
                        <p className="text-xs text-[#617282] leading-relaxed">
                          Choisissez votre mode de reconnexion : avec votre compte Google Cloud ou
                          avec votre numéro et code PIN sur cet appareil.
                        </p>
                      </div>

                      {/* 2 choix clairs de reconnexion */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <button
                          type="button"
                          onClick={() => {
                            setLoginMethod('google');
                            setLocalAuthError(null);
                            setCloudOptionalNotice(null);
                          }}
                          className={`p-3.5 min-h-[54px] rounded-xl border text-left transition-colors flex items-center gap-2.5 ${
                            loginMethod === 'google'
                              ? 'border-[#2864A5] bg-[#EEF5FC] text-[#17324D] ring-1 ring-[#2864A5]'
                              : 'border-[#E1E8EF] bg-white text-[#617282] hover:bg-[#F4F7FA]'
                          }`}
                        >
                          <Cloud
                            className={`w-4 h-4 shrink-0 ${
                              loginMethod === 'google' ? 'text-[#2864A5]' : 'text-[#617282]'
                            }`}
                          />
                          <span className="text-xs font-bold">Se connecter avec Google</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setLoginMethod('local');
                            setLocalAuthError(null);
                            setCloudOptionalNotice(null);
                          }}
                          className={`p-3.5 min-h-[54px] rounded-xl border text-left transition-colors flex items-center gap-2.5 ${
                            loginMethod === 'local'
                              ? 'border-[#087E83] bg-[#EDF8F7] text-[#17324D] ring-1 ring-[#087E83]'
                              : 'border-[#E1E8EF] bg-white text-[#617282] hover:bg-[#F4F7FA]'
                          }`}
                        >
                          <Phone
                            className={`w-4 h-4 shrink-0 ${
                              loginMethod === 'local' ? 'text-[#087E83]' : 'text-[#617282]'
                            }`}
                          />
                          <span className="text-xs font-bold">Se connecter avec Numéro + PIN</span>
                        </button>
                      </div>

                      {loginMethod === 'google' ? (
                        <div className="rounded-xl border border-[#C4D9EE] bg-[#EEF5FC] p-4 space-y-3">
                          <div className="flex items-center gap-2">
                            <Cloud className="w-4 h-4 text-[#2864A5] shrink-0" />
                            <p className="text-xs font-bold text-[#17324D]">
                              Connexion Google (Sauvegarde Cloud)
                            </p>
                          </div>
                          <p className="text-xs text-[#3C5165] leading-relaxed">
                            Connectez le compte Gmail utilisé lors de la création de votre boutique
                            pour la restaurer depuis le Cloud.
                          </p>

                          {nonBlockingCloudMessage && (
                            <div className="rounded-lg border border-[#9EC0E5] bg-white px-3 py-2.5 text-xs text-[#17324D] space-y-1.5">
                              <p className="leading-relaxed font-medium">{nonBlockingCloudMessage}</p>
                              <button
                                type="button"
                                onClick={() => {
                                  setLoginMethod('local');
                                  setCloudOptionalNotice(null);
                                }}
                                className="text-xs font-bold text-[#087E83] hover:underline"
                              >
                                Passer à Numéro + PIN →
                              </button>
                              {latestAuthDiagnostic && (
                                <div>
                                  <button
                                    type="button"
                                    onClick={() => setShowAuthDiagDetails((v) => !v)}
                                    className="text-[11px] font-medium text-[#617282] underline"
                                  >
                                    {showAuthDiagDetails
                                      ? 'Masquer le code technique'
                                      : 'Voir le code technique'}
                                  </button>
                                  {showAuthDiagDetails && (
                                    <p className="mt-1 p-2 rounded bg-[#F4F7FA] border border-[#E1E8EF] font-mono text-[11px] text-[#172B3A] break-all">
                                      {latestAuthDiagnostic.code} · {latestAuthDiagnostic.platform}{' '}
                                      · {latestAuthDiagnostic.step}
                                      {latestAuthDiagnostic.message
                                        ? ` — ${latestAuthDiagnostic.message}`
                                        : ''}
                                    </p>
                                  )}
                                </div>
                              )}
                            </div>
                          )}

                          {isCloudSignedIn &&
                            !cloudBoutiqueLoading &&
                            !hasCloudBoutique &&
                            !cloudBoutiqueError && (
                              <TrustCallout tone="info">
                                <div className="space-y-2 text-xs">
                                  <p>
                                    Aucune boutique Cloud n’a été trouvée pour{' '}
                                    <strong>{cloudUserEmail}</strong>.
                                  </p>
                                  <p className="text-[#617282] leading-relaxed">
                                    Vérifiez que vous utilisez bien la même adresse Gmail, ou
                                    utilisez l’onglet « Se connecter avec Numéro + PIN ».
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
                                  </div>
                                </div>
                              </TrustCallout>
                            )}

                          {!runningInNativeApk && !runningInWebView && (
                            <input
                              id="login-google-hint"
                              type="email"
                              value={googleEmailHint}
                              onChange={(e) => setGoogleEmailHint(e.target.value)}
                              placeholder="Adresse Gmail (facultatif)"
                              className="w-full px-3 py-2 text-xs rounded-lg border border-[#C4D9EE] bg-white text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#2864A5]"
                            />
                          )}

                          {onGoogleSignIn && (
                            <button
                              type="button"
                              disabled={cloudAuthBusy}
                              onClick={triggerOptionalGoogleSignIn}
                              className="w-full py-3 px-4 min-h-[46px] text-sm font-semibold text-white bg-[#2864A5] hover:bg-[#1F538C] disabled:opacity-75 rounded-xl transition-colors inline-flex items-center justify-center gap-2"
                            >
                              {cloudAuthBusy ? (
                                <ValidationSpinner size="sm" />
                              ) : (
                                <Cloud className="w-4 h-4 text-white" />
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
                              <span className="text-xs font-medium leading-relaxed">
                                {localAuthError}
                              </span>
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
                        </>
                      )}

                      {(onRestoreLocalAccountFromBackup || onDirectShopReceived) && (
                        <div className="pt-3 border-t border-[#E1E8EF] flex flex-col gap-2 text-xs">
                          <span className="text-[#617282]">
                            Nouveau téléphone ou transfert depuis un autre appareil ?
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
                        Sélectionnez votre fichier de sauvegarde chiffrée (.boutika) conservé sur un
                        autre support, puis saisissez son mot de passe.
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
                              <span>Boutique trouvée : {recoveryPreview.preview.boutiqueName}</span>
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
                <>
                  <div className="space-y-1.5">
                    <h1 className="text-xl font-display font-bold text-[#17324D] inline-flex items-center gap-2">
                      {androidLocalOnlyRegister ? (
                        <HardDrive className="w-5 h-5 text-[#087E83]" />
                      ) : (
                        <UserCheck className="w-5 h-5 text-[#2864A5]" />
                      )}
                      <span>
                        {androidLocalOnlyRegister
                          ? 'Inscription locale de votre boutique'
                          : '1. Identité du commerçant'}
                      </span>
                    </h1>
                    <p className="text-xs text-[#617282] leading-relaxed">
                      {androidLocalOnlyRegister
                        ? 'Sur Android, votre boutique se crée directement en local sur ce téléphone avec votre numéro, les informations de votre boutique et votre code personnel. Aucun compte Cloud n’est demandé.'
                        : 'Choisissez comment sauvegarder votre boutique dès maintenant. Vous ne serez jamais bloqué, même sans Internet.'}
                    </p>
                  </div>

                  {/* Android : inscription locale unique (pas de Cloud demandé) ; Autres appareils : 2 choix clairs */}
                  {androidLocalOnlyRegister ? (
                    <div className="rounded-xl border border-[#B5E0E1] bg-[#EBF7F7] px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-[#17324D]">
                      <HardDrive className="w-4 h-4 text-[#087E83] shrink-0 mt-0.5" />
                      <div className="space-y-0.5">
                        <p className="font-bold">Mode local Android — 100 % hors ligne</p>
                        <p className="text-[11px] text-[#3C5165] leading-relaxed">
                          {LOCAL_MODE_BACKUP_REMINDER}
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <button
                          type="button"
                          onClick={() => {
                            setCreationMethod('google');
                            setIdentityError(null);
                          }}
                          className={`p-3.5 min-h-[58px] rounded-xl border text-left transition-colors flex items-start gap-2.5 ${
                            creationMethod === 'google'
                              ? 'border-[#2864A5] bg-[#EEF5FC] text-[#17324D] ring-1 ring-[#2864A5]'
                              : 'border-[#E1E8EF] bg-white text-[#617282] hover:bg-[#F4F7FA]'
                          }`}
                        >
                          <Cloud
                            className={`w-4 h-4 shrink-0 mt-0.5 ${
                              creationMethod === 'google' ? 'text-[#2864A5]' : 'text-[#617282]'
                            }`}
                          />
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-[#17324D]">
                              Créer avec Google - Sauvegarde Cloud
                            </p>
                            <p className="text-[11px] text-[#617282] mt-0.5">
                              Synchronisation en ligne + copie locale
                            </p>
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setCreationMethod('local');
                            setIdentityError(null);
                          }}
                          className={`p-3.5 min-h-[58px] rounded-xl border text-left transition-colors flex items-start gap-2.5 ${
                            creationMethod === 'local'
                              ? 'border-[#087E83] bg-[#EDF8F7] text-[#17324D] ring-1 ring-[#087E83]'
                              : 'border-[#E1E8EF] bg-white text-[#617282] hover:bg-[#F4F7FA]'
                          }`}
                        >
                          <HardDrive
                            className={`w-4 h-4 shrink-0 mt-0.5 ${
                              creationMethod === 'local' ? 'text-[#087E83]' : 'text-[#617282]'
                            }`}
                          />
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-[#17324D]">
                              Créer avec Numéro + PIN - Sauvegarde sur l&apos;appareil
                            </p>
                            <p className="text-[11px] text-[#617282] mt-0.5">
                              100% hors ligne, sans compte Google
                            </p>
                          </div>
                        </button>
                      </div>
                      <p className="text-[11px] text-[#617282] leading-relaxed">
                        {LOCAL_MODE_BACKUP_REMINDER}
                      </p>
                    </div>
                  )}

                  {/* Encadré informatif BLEU (jamais rouge) lors d'une bascule Cloud -> Local ou info Google */}
                  {nonBlockingCloudMessage && (
                    <div className="rounded-xl border border-[#9EC0E5] bg-[#EEF5FC] p-3.5 text-xs text-[#17324D] space-y-1.5">
                      <div className="flex items-start gap-2">
                        <Info className="w-4 h-4 text-[#2864A5] shrink-0 mt-0.5" />
                        <p className="leading-relaxed font-medium">{nonBlockingCloudMessage}</p>
                      </div>
                      {latestAuthDiagnostic && (
                        <div className="pl-6">
                          <button
                            type="button"
                            onClick={() => setShowAuthDiagDetails((v) => !v)}
                            className="text-[11px] font-medium text-[#617282] underline"
                          >
                            {showAuthDiagDetails
                              ? 'Masquer le code technique'
                              : 'Voir le code technique'}
                          </button>
                          {showAuthDiagDetails && (
                            <p className="mt-1 p-2 rounded bg-white border border-[#C4D9EE] font-mono text-[11px] text-[#172B3A] break-all">
                              {latestAuthDiagnostic.code} · {latestAuthDiagnostic.platform} ·{' '}
                              {latestAuthDiagnostic.step}
                              {latestAuthDiagnostic.message
                                ? ` — ${latestAuthDiagnostic.message}`
                                : ''}
                            </p>
                          )}
                        </div>
                      )}
                    </div>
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
                    {!androidLocalOnlyRegister && creationMethod === 'google' && (
                      <div className="rounded-xl border border-[#C4D9EE] bg-[#EEF5FC] p-3.5 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-bold text-[#17324D] inline-flex items-center gap-1.5">
                            <Cloud className="w-4 h-4 text-[#2864A5] shrink-0" />
                            <span>Compte Google Cloud</span>
                          </p>
                        </div>

                        {!isCloudSignedIn ? (
                          <div className="space-y-2">
                            <p className="text-xs text-[#3C5165] leading-relaxed">
                              Connectez votre compte Google pour sauvegarder automatiquement votre
                              boutique dans le Cloud (une copie locale est aussi gardée sur
                              l&apos;appareil). En cas d&apos;échec, la création bascule
                              automatiquement en mode local.
                            </p>

                            {!runningInNativeApk && !runningInWebView && (
                              <input
                                id="identity-google-email"
                                type="email"
                                value={googleEmailHint}
                                onChange={(e) => setGoogleEmailHint(e.target.value)}
                                placeholder="Adresse Gmail (facultatif)"
                                className="w-full px-3 py-2 text-xs rounded-lg border border-[#C4D9EE] bg-white text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#2864A5]"
                              />
                            )}

                            {onGoogleSignIn && (
                              <button
                                type="button"
                                disabled={cloudAuthBusy}
                                onClick={triggerOptionalGoogleSignIn}
                                className="w-full py-2.5 px-4 min-h-[44px] text-xs font-semibold text-white bg-[#2864A5] hover:bg-[#1F538C] rounded-xl transition-colors inline-flex items-center justify-center gap-2 disabled:opacity-60"
                              >
                                {cloudAuthBusy ? (
                                  <ValidationSpinner size="sm" />
                                ) : (
                                  <Cloud className="w-4 h-4 text-white" />
                                )}
                                <span>
                                  {cloudAuthBusy
                                    ? 'Connexion Google en cours…'
                                    : 'Se connecter avec Google'}
                                </span>
                              </button>
                            )}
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
                    )}

                    <div>
                      <label
                        htmlFor="identity-fullname"
                        className="block text-xs font-medium text-[#172B3A] mb-1.5"
                      >
                        Nom et prénom *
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

                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                      <div className="sm:col-span-5">
                        <label
                          htmlFor="identity-country"
                          className="block text-xs font-medium text-[#172B3A] mb-1.5"
                        >
                          Pays / Indicatif *
                        </label>
                        <select
                          id="identity-country"
                          value={countryDialCode}
                          onChange={(e) => setCountryDialCode(e.target.value)}
                          className="w-full px-3 py-2.5 text-sm rounded-xl border border-[#E1E8EF] bg-white text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#2864A5]"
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
                          placeholder={selectedCountry.placeholder}
                          className="w-full px-3.5 py-2.5 text-sm font-mono rounded-xl border border-[#E1E8EF] bg-white text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#2864A5]"
                        />
                      </div>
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

                    {androidLocalOnlyRegister && (
                      <div className="pt-2 border-t border-[#E1E8EF] space-y-3.5">
                        <p className="text-xs font-display font-bold text-[#17324D] flex items-center gap-1.5">
                          <Store className="w-4 h-4 text-[#087E83]" />
                          <span>Informations de votre boutique</span>
                        </p>

                        <div>
                          <label
                            htmlFor="android-boutique-name"
                            className="block text-xs font-medium text-[#172B3A] mb-1.5"
                          >
                            Nom de la boutique *
                          </label>
                          <input
                            id="android-boutique-name"
                            type="text"
                            required
                            value={boutiqueName}
                            onChange={(e) => setBoutiqueName(e.target.value)}
                            placeholder="Ex. Alimentation Wend-Panga"
                            className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#E1E8EF] bg-white text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#087E83]"
                          />
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label
                              htmlFor="android-boutique-category"
                              className="block text-xs font-medium text-[#172B3A] mb-1.5"
                            >
                              Catégorie (optionnel)
                            </label>
                            <input
                              id="android-boutique-category"
                              type="text"
                              value={category}
                              onChange={(e) => setCategory(e.target.value)}
                              placeholder="Ex. Alimentation, Mode..."
                              className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#E1E8EF] bg-white text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#087E83]"
                            />
                          </div>
                          <div>
                            <label
                              htmlFor="android-boutique-address"
                              className="block text-xs font-medium text-[#172B3A] mb-1.5"
                            >
                              Quartier / adresse (optionnel)
                            </label>
                            <input
                              id="android-boutique-address"
                              type="text"
                              value={address}
                              onChange={(e) => setAddress(e.target.value)}
                              placeholder="Ex. Marché Central"
                              className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#E1E8EF] bg-white text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#087E83]"
                            />
                          </div>
                        </div>
                      </div>
                    )}

                    {(androidLocalOnlyRegister || creationMethod === 'local' || !isCloudSignedIn) && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label
                            htmlFor="identity-pin"
                            className="block text-xs font-medium text-[#172B3A] mb-1.5"
                          >
                            {androidLocalOnlyRegister
                              ? 'Code personnel de la boutique (4+ chiffres) *'
                              : `Créez votre code PIN à 4 chiffres ${
                                  creationMethod === 'local' ? '*' : '(optionnel)'
                                }`}
                          </label>
                          <div className="relative">
                            <input
                              id="identity-pin"
                              type={showLocalPin ? 'text' : 'password'}
                              inputMode="numeric"
                              autoComplete="new-password"
                              required={androidLocalOnlyRegister || creationMethod === 'local'}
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
                            htmlFor="identity-pin-confirm"
                            className="block text-xs font-medium text-[#172B3A] mb-1.5"
                          >
                            {androidLocalOnlyRegister
                              ? 'Confirmer le code personnel *'
                              : `Confirmer votre code PIN ${
                                  creationMethod === 'local' ? '*' : '(optionnel)'
                                }`}
                          </label>
                          <input
                            id="identity-pin-confirm"
                            type={showLocalPin ? 'text' : 'password'}
                            inputMode="numeric"
                            autoComplete="new-password"
                            required={androidLocalOnlyRegister || creationMethod === 'local'}
                            minLength={4}
                            maxLength={12}
                            value={localPinConfirm}
                            onChange={(e) => setLocalPinConfirm(e.target.value)}
                            placeholder="Retapez le code"
                            className="w-full px-3.5 py-2.5 min-h-[44px] text-sm font-mono tracking-widest rounded-xl border border-[#E1E8EF] bg-white text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#087E83]"
                          />
                        </div>
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={isPending || cloudAuthBusy}
                      className={`w-full py-3 px-4 min-h-[48px] text-sm font-semibold text-white disabled:opacity-75 rounded-xl transition-colors inline-flex items-center justify-center gap-2 ${
                        androidLocalOnlyRegister
                          ? 'bg-[#087E83] hover:bg-[#06666A]'
                          : 'bg-[#17324D] hover:bg-[#1E4163]'
                      }`}
                    >
                      {isPendingKey('identity-submit') || cloudAuthBusy ? (
                        <>
                          <ValidationSpinner size="sm" />
                          <span>
                            {androidLocalOnlyRegister
                              ? 'Création de votre boutique locale…'
                              : 'Vérification des informations…'}
                          </span>
                        </>
                      ) : androidLocalOnlyRegister ? (
                        <>
                          <Store className="w-4 h-4 shrink-0" />
                          <span>Créer ma boutique locale</span>
                        </>
                      ) : (
                        'Continuer →'
                      )}
                    </button>

                    {onDirectShopReceived && (
                      <div className="pt-1 text-center">
                        <button
                          type="button"
                          onClick={() => setShowDirectTransferReceive(true)}
                          className="text-xs font-semibold text-[#2864A5] hover:underline py-1 inline-flex items-center justify-center gap-1.5"
                        >
                          <ArrowLeftRight className="w-3.5 h-3.5" />
                          <span>Déjà une boutique sur un ancien téléphone ? Recevoir ici →</span>
                        </button>
                      </div>
                    )}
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
              <div className="flex items-center gap-2.5 text-[#7FD4D7]">
                <ShieldCheck className="w-5 h-5" />
                <h2 className="text-sm font-display font-bold">
                  {androidLocalOnlyRegister
                    ? 'Inscription locale Android · Sans Cloud requis'
                    : 'Mode Réel · Hors ligne & Cloud optionnel'}
                </h2>
              </div>
              <ul className="space-y-3 text-xs text-[#D5E1EC] leading-relaxed">
                <li>
                  • Chaque nouvelle boutique démarre à zéro : 0 produit, 0 vente, 0 fausse donnée.
                </li>
                <li>
                  • Vos données sont enregistrées directement sur cet appareil avec votre numéro,
                  les infos de votre boutique et votre code personnel.
                </li>
                <li>
                  • Juste après votre inscription, vous pouvez enregistrer vos marchandises et la
                  somme approximative investie pour suivre votre rentabilité.
                </li>
                <li>
                  • Le jour où vos ventes atteignent votre somme investie, une célébration fleurie
                  apparaît sur votre écran pendant 5 heures !
                </li>
              </ul>
              <div className="pt-3 border-t border-[#25476B] text-xs text-[#9DB4CA] space-y-1.5">
                <p className="font-semibold text-white flex items-center gap-1.5">
                  <HardDrive className="w-4 h-4 text-[#7FD4D7]" />
                  <span>100 % fonctionnel sans Internet</span>
                </p>
                <p>
                  Enregistrez vos ventes, gérez votre stock et suivez vos crédits clients même en
                  coupure réseau.
                </p>
              </div>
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
                      Aucun paiement n’est requis pour démarrer votre essai gratuit. À la fin des {selectedPlan.durationDays} jours, toutes vos données restent conservées sur votre appareil{isCloudSignedIn ? ' et dans votre compte Google' : ''}.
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
              icon={isCloudSignedIn ? <Cloud className="w-4 h-4 shrink-0" /> : <HardDrive className="w-4 h-4 shrink-0" />}
              action={
                <span className="font-semibold text-xs text-[#087E83]">
                  {cloudUserEmail
                    ? `Sauvegarde Cloud auto : ${cloudUserEmail}`
                    : 'Mode local hors ligne · ID unique + PIN'}
                </span>
              }
            >
              <span className="font-medium text-xs">
                Espace vierge garanti : 0 produit, 0 vente, 0 donnée pré-remplie.
              </span>
            </TrustCallout>

            {onboardingError && (
              <TrustCallout tone="danger" title="Vérification requise">
                <p className="text-xs font-medium leading-relaxed">{onboardingError}</p>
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

            <div className="pt-4 border-t border-[#E1E8EF] space-y-2.5">
              <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3">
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
                      ? isCloudSignedIn
                        ? 'Vérification & création dans le Cloud…'
                        : 'Création de votre boutique locale…'
                      : 'Créer ma boutique'}
                  </span>
                </button>
              </div>
              <p className="text-[11px] text-[#617282] text-center sm:text-right">
                {LOCAL_MODE_BACKUP_REMINDER}
              </p>
            </div>
          </form>
        )}
      </main>
    </div>
  );
};
