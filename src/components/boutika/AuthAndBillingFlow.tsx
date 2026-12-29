import React, { useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowLeftRight,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  FileKey2,
  Info,
  Lock,
  MessageSquare,
  Phone,
  RefreshCw,
  ShieldCheck,
  Store,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import { formatFCFA } from '../../data/boutikaSeed';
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
import {
  PHONE_COUNTRY_OPTIONS,
  normalizePhoneWithCountry,
} from '../../utils/phoneCountry';
import { type LegacyShopSummary } from '../../services/localMerchantAuth';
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
  type LocalPhoneAccountSummary,
  type PendingGoogleAuthDraft,
} from '../../utils/googleAuthDraft';
import { LOCAL_MODE_BACKUP_REMINDER } from '../../services/nativeGoogleAuth';
import { signInWithGoogleCloud, formatAuthErrorFr } from '../../services/boutikaCloud';
import {
  clearMerchantRecaptcha,
  confirmMerchantPhoneOtpAndSetPin,
  loginMerchantWithPhonePin,
  MAX_MERCHANT_PIN_LENGTH,
  MIN_MERCHANT_PIN_LENGTH,
  requestMerchantPhoneOtp,
  validateMerchantPin,
} from '../../services/merchantPhoneAuth';
import { formatPlanDurationLabel } from '../../utils/publicTariffs';

export {
  clearPendingGoogleAuthDraft,
  loadPendingGoogleAuthDraft,
  PENDING_GOOGLE_AUTH_DRAFT_KEY,
  type LocalPhoneAccountSummary,
  type PendingGoogleAuthDraft,
};

interface VerifiedIdentityState {
  method: 'google' | 'phone';
  user: User;
  uid: string;
  label: string;
  phoneE164?: string;
}

interface Props {
  initialStep: 'auth' | 'onboarding';
  initialAuthMode: 'register' | 'login';
  initialPlanId: PlanId;
  plans: SubscriptionPlan[];
  initialBoutique: BoutiqueProfile;
  cloudUserEmail?: string | null;
  cloudUserName?: string | null;
  cloudUserPhone?: string | null;
  hasCloudBoutique?: boolean;
  cloudBoutiqueLoading?: boolean;
  cloudBoutiqueError?: string | null;
  onRetryCloudLookup?: () => void;
  cloudAuthBusy?: boolean;
  onBackToPublic: () => void;
  onGoogleAuthenticated?: (user: User) => void | Promise<void>;
  onPhonePinAuthenticated?: (user: User, phoneE164: string) => void | Promise<void>;
  onCompleteOnboarding: (params: {
    planId: PlanId;
    provider: 'Orange Money' | 'Moov Money' | 'Agrégateur UEMOA';
    boutique: BoutiqueProfile;
    verifiedUser?: User;
    authMethod?: 'google' | 'phone';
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
  onListLegacyShops?: () => Promise<LegacyShopSummary[]>;
  onMigrateLegacyBoutique?: (params: {
    boutiqueId: string;
    phoneRaw: string;
    countryDialCode: string;
    pin: string;
    pinConfirm: string;
    expectedOwnerName: string;
    expectedCity: string;
    explicitConfirmation: boolean;
  }) => Promise<{ ok: true } | { ok: false; error: string }>;
}

type AuthViewMode = 'login' | 'register' | 'restore' | 'migrate';

export const AuthAndBillingFlow: React.FC<Props> = ({
  initialStep,
  initialAuthMode,
  initialPlanId,
  plans,
  initialBoutique,
  cloudUserEmail,
  cloudUserName,
  cloudUserPhone,
  hasCloudBoutique,
  cloudBoutiqueLoading,
  cloudBoutiqueError,
  onRetryCloudLookup,
  cloudAuthBusy = false,
  onBackToPublic,
  onGoogleAuthenticated,
  onPhonePinAuthenticated,
  onCompleteOnboarding,
  existingLocalAccounts = [],
  onCreateLocalPhoneAccount,
  onLoginLocalPhoneAccount,
  onRestoreLocalAccountFromBackup,
  onDirectShopReceived,
  onListLegacyShops,
  onMigrateLegacyBoutique,
}) => {
  const [viewMode, setViewMode] = useState<AuthViewMode>(() =>
    initialStep === 'onboarding' || initialAuthMode === 'register' ? 'register' : 'login',
  );

  // Common phone + PIN states
  const [countryDialCode, setCountryDialCode] = useState('+226');
  const [phoneRaw, setPhoneRaw] = useState('');
  const [pin, setPin] = useState('');
  const [pinConfirm, setPinConfirm] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authSuccess, setAuthSuccess] = useState<string | null>(null);

  // Google Auth states
  const [googleEmailHint, setGoogleEmailHint] = useState('');
  const [googleAuthLoading, setGoogleAuthLoading] = useState(false);
  const [googleError, setGoogleError] = useState<string | null>(null);
  const [googleSuccess, setGoogleSuccess] = useState<string | null>(null);
  const [verifiedIdentity, setVerifiedIdentity] = useState<VerifiedIdentityState | null>(null);

  // SMS OTP verification states (Screen B - Register)
  const [otpSending, setOtpSending] = useState(false);
  const [otpConfirming, setOtpConfirming] = useState(false);
  const [otpVerificationId, setOtpVerificationId] = useState<string | null>(null);
  const [otpSentToDisplay, setOtpSentToDisplay] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState('');
  const [smsError, setSmsError] = useState<string | null>(null);
  const [smsSuccess, setSmsSuccess] = useState<string | null>(null);
  const [phonePinVerifiedE164, setPhonePinVerifiedE164] = useState<string | null>(null);

  // Register extra fields
  const [ownerName, setOwnerName] = useState(cloudUserName || '');
  const [boutiqueName, setBoutiqueName] = useState('');
  const [city, setCity] = useState('');
  const [address, setAddress] = useState('');
  const [category, setCategory] = useState('');
  const [logoPreset] = useState<BoutiqueProfile['logoPreset']>(
    initialBoutique.logoPreset || 'gold-loom',
  );
  const defaultPlan =
    plans.find((p) => p.id === initialPlanId && p.dashboardAccess) ??
    plans.find((p) => p.priceFCFA === 0 && p.dashboardAccess) ??
    plans.find((p) => p.dashboardAccess) ??
    plans[0];
  const [selectedPlanId, setSelectedPlanId] = useState<PlanId>(defaultPlan?.id ?? 'decouverte');

  // Restore encrypted backup state
  const [restoreTab, setRestoreTab] = useState<'backup' | 'direct'>('backup');
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [backupFileText, setBackupFileText] = useState<string | null>(null);
  const [backupMeta, setBackupMeta] = useState<{ fileName: string; exportedAt?: string } | null>(
    null,
  );
  const [backupPassword, setBackupPassword] = useState('');
  const [restorePhone, setRestorePhone] = useState('');
  const [restoreDialCode, setRestoreDialCode] = useState('+226');
  const [restorePin, setRestorePin] = useState('');
  const [restorePinConfirm, setRestorePinConfirm] = useState('');
  const [restoreError, setRestoreError] = useState<string | null>(null);

  // Controlled legacy migration state
  const [legacyShops, setLegacyShops] = useState<LegacyShopSummary[]>([]);
  const [legacyLoading, setLegacyLoading] = useState(false);
  const [selectedLegacyId, setSelectedLegacyId] = useState<string>('');
  const [migOwnerName, setMigOwnerName] = useState('');
  const [migCity, setMigCity] = useState('');
  const [migPhone, setMigPhone] = useState('');
  const [migDialCode, setMigDialCode] = useState('+226');
  const [migPin, setMigPin] = useState('');
  const [migPinConfirm, setMigPinConfirm] = useState('');
  const [migConfirmed, setMigConfirmed] = useState(false);
  const [migError, setMigError] = useState<string | null>(null);

  const { isPending, isPendingKey, runWithMinDelay } = useDelayedValidation();

  useEffect(() => {
    clearPendingGoogleAuthDraft();
    return () => {
      clearMerchantRecaptcha();
    };
  }, []);

  useEffect(() => {
    if (cloudUserName && !ownerName) {
      setOwnerName(cloudUserName);
    }
  }, [cloudUserName, ownerName]);

  useEffect(() => {
    if (viewMode !== 'migrate' || !onListLegacyShops) return;
    let cancelled = false;
    setLegacyLoading(true);
    setMigError(null);
    void onListLegacyShops()
      .then((items) => {
        if (cancelled) return;
        setLegacyShops(items);
        if (items.length > 0) {
          setSelectedLegacyId((prev) => prev || items[0].boutiqueId);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setMigError('Impossible de lire la liste des anciennes boutiques locales.');
        }
      })
      .finally(() => {
        if (!cancelled) setLegacyLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [viewMode, onListLegacyShops]);

  const clearFeedback = () => {
    setAuthError(null);
    setAuthSuccess(null);
    setGoogleError(null);
    setGoogleSuccess(null);
    setSmsError(null);
    setSmsSuccess(null);
    setRestoreError(null);
    setMigError(null);
  };

  const switchMode = (next: AuthViewMode) => {
    clearFeedback();
    setPin('');
    setPinConfirm('');
    setOtpCode('');
    setViewMode(next);
  };

  const handleGoogleSignIn = async () => {
    if (googleAuthLoading || cloudAuthBusy) return;
    setGoogleAuthLoading(true);
    setGoogleError(null);
    setGoogleSuccess(null);
    setAuthError(null);
    try {
      const user = await signInWithGoogleCloud(googleEmailHint);
      const label = user.email || user.displayName || 'Compte Google vérifié';
      setVerifiedIdentity({
        method: 'google',
        user,
        uid: user.uid,
        label,
      });
      if (user.displayName && !ownerName.trim()) {
        setOwnerName(user.displayName);
      }
      setGoogleSuccess(`Identité Google vérifiée : ${label}.`);
      if (onGoogleAuthenticated) {
        await onGoogleAuthenticated(user);
      }
    } catch (err: unknown) {
      setGoogleError(
        formatAuthErrorFr(err) ||
          (err instanceof Error ? err.message : 'Erreur lors de la connexion Google.'),
      );
    } finally {
      setGoogleAuthLoading(false);
    }
  };

  const handleSendSmsOtp = async () => {
    if (otpSending || otpConfirming) return;
    setSmsError(null);
    setSmsSuccess(null);
    setAuthError(null);

    const phoneCheck = normalizePhoneWithCountry(phoneRaw, countryDialCode);
    if (phoneCheck.ok === false) {
      setSmsError(phoneCheck.error);
      return;
    }

    setOtpSending(true);
    try {
      const res = await requestMerchantPhoneOtp({
        phoneRaw,
        countryDialCode,
        recaptchaContainerId: 'boutika-phone-recaptcha',
        resendCode: Boolean(otpVerificationId),
      });
      if (res.ok === false) {
        setSmsError(res.error);
        return;
      }
      setOtpVerificationId(res.data.verificationId);
      setOtpSentToDisplay(res.data.phoneDisplay);
      setSmsSuccess(
        `Code SMS envoyé au ${res.data.phoneDisplay}. Saisissez le code à 6 chiffres et choisissez votre code PIN.`,
      );
    } finally {
      setOtpSending(false);
    }
  };

  const handleConfirmSmsAndSetPin = async () => {
    if (otpConfirming || !otpVerificationId) return;
    setSmsError(null);
    setSmsSuccess(null);
    setAuthError(null);

    const pinCheck = validateMerchantPin(pin);
    if (pinCheck.valid === false) {
      setSmsError(pinCheck.error);
      return;
    }
    if (pinCheck.pin !== pinConfirm.trim()) {
      setSmsError('Les deux saisies du code PIN ne correspondent pas.');
      return;
    }

    setOtpConfirming(true);
    try {
      const res = await confirmMerchantPhoneOtpAndSetPin({
        verificationId: otpVerificationId,
        code: otpCode,
        pin: pinCheck.pin,
        pinConfirm: pinConfirm.trim(),
        phoneRaw,
        countryDialCode,
      });
      if (res.ok === false) {
        setSmsError(res.error);
        return;
      }
      setVerifiedIdentity({
        method: 'phone',
        user: res.data.user,
        uid: res.data.uid,
        label: res.data.phoneE164,
        phoneE164: res.data.phoneE164,
      });
      setPhonePinVerifiedE164(res.data.phoneE164);
      setPin('');
      setPinConfirm('');
      setOtpCode('');
      setOtpVerificationId(null);
      setSmsSuccess(
        `Numéro ${res.data.phoneE164} vérifié par SMS et code PIN enregistré sur le serveur central. Complétez votre boutique ci-dessous.`,
      );
      if (onPhonePinAuthenticated) {
        await onPhonePinAuthenticated(res.data.user, res.data.phoneE164);
      }
    } finally {
      setOtpConfirming(false);
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isPending) return;
    clearFeedback();

    const phoneCheck = normalizePhoneWithCountry(phoneRaw, countryDialCode);
    if (phoneCheck.ok === false) {
      setAuthError(phoneCheck.error);
      return;
    }
    const cleanPin = pin.trim();
    if (
      !/^\d+$/.test(cleanPin) ||
      cleanPin.length < MIN_MERCHANT_PIN_LENGTH ||
      cleanPin.length > MAX_MERCHANT_PIN_LENGTH
    ) {
      setAuthError(
        `Votre code PIN doit contenir entre ${MIN_MERCHANT_PIN_LENGTH} et ${MAX_MERCHANT_PIN_LENGTH} chiffres.`,
      );
      return;
    }

    await runWithMinDelay('phone-pin-login', async () => {
      const res = await loginMerchantWithPhonePin({
        phoneRaw,
        countryDialCode,
        pin: cleanPin,
      });
      if (res.ok === false) {
        if (onLoginLocalPhoneAccount) {
          const localRes = await onLoginLocalPhoneAccount({
            phoneRaw,
            countryDialCode,
            pin: cleanPin,
          });
          if (localRes.ok) {
            setAuthSuccess('Connexion locale réussie. Ouverture de votre boutique…');
            return;
          }
        }
        setAuthError(res.error);
        return;
      }
      setVerifiedIdentity({
        method: 'phone',
        user: res.data.user,
        uid: res.data.uid,
        label: res.data.phoneE164,
        phoneE164: res.data.phoneE164,
      });
      setPin('');
      setAuthSuccess('Connexion vérifiée par le serveur central. Ouverture de votre boutique…');
      if (onPhonePinAuthenticated) {
        await onPhonePinAuthenticated(res.data.user, res.data.phoneE164);
      }
    });
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isPending) return;
    clearFeedback();

    const hasExternalVerifiedSession =
      Boolean(verifiedIdentity) || Boolean(cloudUserEmail) || Boolean(cloudUserPhone);
    if (!hasExternalVerifiedSession) {
      if (onCreateLocalPhoneAccount && phoneRaw.trim() && pin.trim()) {
        const pinCheck = validateMerchantPin(pin);
        if (!pinCheck.valid) {
          setAuthError(pinCheck.error);
          return;
        }
        if (pinCheck.pin !== pinConfirm.trim()) {
          setAuthError('Les deux saisies du code PIN ne correspondent pas.');
          return;
        }
        if (!ownerName.trim()) {
          setAuthError('Veuillez saisir votre nom et prénom.');
          return;
        }
        if (!boutiqueName.trim()) {
          setAuthError('Veuillez saisir le nom de votre boutique.');
          return;
        }
        if (!city.trim()) {
          setAuthError('Veuillez saisir votre ville.');
          return;
        }
        await runWithMinDelay('cloud-register', async () => {
          const res = await onCreateLocalPhoneAccount({
            phoneRaw,
            countryDialCode,
            pin: pinCheck.pin,
            pinConfirm: pinConfirm.trim(),
            ownerName: ownerName.trim(),
            boutiqueName: boutiqueName.trim(),
            city: city.trim(),
            address: address.trim(),
            category: category.trim(),
            logoPreset,
            planId: selectedPlanId,
            fallbackFromCloud: true,
          });
          if (!res.ok) {
            setAuthError(res.error);
          }
        });
        return;
      }
      setAuthError(
        'Vérifiez d’abord votre identité via Google ou via le code SMS Firebase + PIN avant de créer votre boutique.',
      );
      return;
    }

    if (!ownerName.trim()) {
      setAuthError('Veuillez saisir votre nom et prénom.');
      return;
    }
    if (!boutiqueName.trim()) {
      setAuthError('Veuillez saisir le nom de votre boutique.');
      return;
    }
    if (!city.trim()) {
      setAuthError('Veuillez saisir votre ville.');
      return;
    }

    const phoneCheck = normalizePhoneWithCountry(
      phoneRaw || cloudUserPhone || '',
      countryDialCode,
    );
    const displayPhone =
      phoneCheck.ok
        ? phoneCheck.display
        : phonePinVerifiedE164 || cloudUserPhone || phoneRaw.trim() || '+226 00 00 00 00';

    await runWithMinDelay('cloud-register', async () => {
      try {
        const newBoutique: BoutiqueProfile = {
          ...initialBoutique,
          id: `BTK-${Date.now().toString(36).toUpperCase()}`,
          name: boutiqueName.trim(),
          ownerName: ownerName.trim(),
          phone: displayPhone,
          city: city.trim(),
          address: address.trim(),
          category: category.trim() || 'Commerce général',
          currency: 'F CFA',
          logoPreset,
          accountMode: 'google',
          createdAt: new Date().toISOString().slice(0, 10),
        };
        await onCompleteOnboarding({
          planId: selectedPlanId,
          provider: 'Orange Money',
          boutique: newBoutique,
          verifiedUser: verifiedIdentity?.user,
          authMethod: verifiedIdentity?.method ?? (cloudUserEmail ? 'google' : 'phone'),
        });
      } catch (err: unknown) {
        setAuthError(
          formatAuthErrorFr(err) ||
            (err instanceof Error
              ? err.message
              : 'Impossible d’enregistrer la boutique sur le serveur central.'),
        );
      }
    });
  };

  const handleSelectBackupFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    setRestoreError(null);
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      const inspected = inspectBackupFileContent(content);
      if (inspected.kind === 'invalid') {
        setBackupFileText(null);
        setBackupMeta(null);
        setRestoreError(inspected.error);
        return;
      }
      if (inspected.kind !== 'encrypted-v2') {
        setBackupFileText(null);
        setBackupMeta(null);
        setRestoreError(
          'Ce fichier est une ancienne sauvegarde JSON non chiffrée. Utilisez un fichier .boutika chiffré.',
        );
        return;
      }
      setBackupFileText(content);
      setBackupMeta({
        fileName: file.name,
        exportedAt: inspected.envelope.exportedAt,
      });
      setRestoreError(null);
    };
    reader.onerror = () => {
      setRestoreError('Impossible de lire le fichier sélectionné.');
    };
    reader.readAsText(file, 'utf-8');
  };

  const handleRestoreSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isPending) return;
    setRestoreError(null);

    if (!backupFileText) {
      setRestoreError('Sélectionnez d’abord votre fichier de sauvegarde chiffrée (.boutika).');
      return;
    }
    if (!backupPassword.trim()) {
      setRestoreError('Saisissez le mot de passe utilisé lors de la création de la sauvegarde.');
      return;
    }
    const phoneCheck = normalizePhoneWithCountry(restorePhone, restoreDialCode);
    if (phoneCheck.ok === false) {
      setRestoreError(phoneCheck.error);
      return;
    }
    const pinCheck = validateMerchantPin(restorePin);
    if (pinCheck.valid === false) {
      setRestoreError(pinCheck.error);
      return;
    }
    if (pinCheck.pin !== restorePinConfirm.trim()) {
      setRestoreError('Les deux saisies du code PIN ne correspondent pas.');
      return;
    }
    if (!onRestoreLocalAccountFromBackup) {
      setRestoreError('Restauration locale indisponible.');
      return;
    }

    await runWithMinDelay('restore-backup', async () => {
      const decrypted = await decryptEncryptedShopBackup(backupFileText, backupPassword);
      if (decrypted.ok === false) {
        setRestoreError(decrypted.error);
        return;
      }
      const res = await onRestoreLocalAccountFromBackup({
        bundle: decrypted.bundle,
        phoneRaw: restorePhone,
        countryDialCode: restoreDialCode,
        pin: pinCheck.pin,
        pinConfirm: restorePinConfirm.trim(),
      });
      if (!res.ok) {
        setRestoreError(res.error);
        return;
      }
      setBackupPassword('');
      setRestorePin('');
      setRestorePinConfirm('');
    });
  };

  const handleMigrateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isPending) return;
    setMigError(null);

    if (!selectedLegacyId) {
      setMigError('Sélectionnez une ancienne boutique à migrer.');
      return;
    }
    if (!migOwnerName.trim() || !migCity.trim()) {
      setMigError('Saisissez le nom exact du propriétaire et la ville enregistrés.');
      return;
    }
    const pinCheck = validateMerchantPin(migPin);
    if (pinCheck.valid === false) {
      setMigError(pinCheck.error);
      return;
    }
    if (pinCheck.pin !== migPinConfirm.trim()) {
      setMigError('Les deux saisies du code PIN ne correspondent pas.');
      return;
    }
    if (!migConfirmed) {
      setMigError(
        'Cochez la case confirmant que vous êtes le propriétaire légitime de cette boutique.',
      );
      return;
    }
    if (!onMigrateLegacyBoutique) {
      setMigError('Service de migration locale indisponible.');
      return;
    }

    await runWithMinDelay('migrate-legacy', async () => {
      const res = await onMigrateLegacyBoutique({
        boutiqueId: selectedLegacyId,
        phoneRaw: migPhone,
        countryDialCode: migDialCode,
        pin: pinCheck.pin,
        pinConfirm: migPinConfirm.trim(),
        expectedOwnerName: migOwnerName,
        expectedCity: migCity,
        explicitConfirmation: migConfirmed,
      });
      if (!res.ok) {
        setMigError(res.error);
        return;
      }
      setMigPin('');
      setMigPinConfirm('');
    });
  };

  const handlePrefillAccount = (acc: LocalPhoneAccountSummary) => {
    const matched = PHONE_COUNTRY_OPTIONS.find((opt) =>
      acc.phoneDisplay.replace(/\s+/g, '').startsWith(opt.dialCode),
    );
    if (matched) {
      setCountryDialCode(matched.dialCode);
      setPhoneRaw(
        acc.phoneDisplay.replace(/\s+/g, '').slice(matched.dialCode.length),
      );
    } else {
      setPhoneRaw(acc.phoneDisplay);
    }
    setPin('');
    setAuthError(null);
  };

  const activeVerifiedLabel =
    verifiedIdentity?.label || cloudUserEmail || cloudUserPhone || null;

  const renderGoogleAuthCard = (title: string) => (
    <div className="rounded-xl border border-[#D4DFE9] bg-[#F8FAFC] p-4 space-y-3">
      <div className="space-y-1">
        <label className="block text-xs font-semibold text-[#0B1F33]">
          {title}
        </label>
        <input
          type="email"
          value={googleEmailHint}
          onChange={(e) => setGoogleEmailHint(e.target.value)}
          placeholder="Ex. commercant@gmail.com (indication facultative)"
          autoComplete="email"
          className="w-full px-3 py-2 min-h-[42px] text-xs rounded-xl border border-[#D4DFE9] bg-white text-[#0F2336] focus:outline-none focus:ring-2 focus:ring-[#1D5CA4]"
        />
        <p className="text-[11px] text-[#5A6B7C]">
          Pré-remplit uniquement la sélection de compte Google (ne remplace pas la vérification OAuth officielle).
        </p>
      </div>
      {verifiedIdentity?.method === 'google' || cloudUserEmail ? (
        <div className="rounded-xl border border-[#A7D9C0] bg-[#ECFDF5] p-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-full bg-[#15803D] text-white flex items-center justify-center font-bold text-xs shrink-0">
              {(verifiedIdentity?.label || cloudUserEmail || 'G')[0].toUpperCase()}
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[#15803D]">Compte Google vérifié</p>
              <p className="text-[11px] font-mono text-[#5A6B7C] truncate">
                {verifiedIdentity?.label || cloudUserEmail}
              </p>
            </div>
          </div>
          <CheckCircle2 className="w-5 h-5 text-[#15803D] shrink-0" />
        </div>
      ) : (
        <button
          type="button"
          onClick={() => void handleGoogleSignIn()}
          disabled={googleAuthLoading || cloudAuthBusy}
          className="w-full py-2.5 px-4 min-h-[46px] rounded-xl border border-[#D4DFE9] bg-white hover:bg-[#EDF4FC] text-xs font-semibold text-[#0B1F33] flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
        >
          {googleAuthLoading || cloudAuthBusy ? (
            <>
              <ValidationSpinner size="sm" />
              <span>Ouverture du sélecteur Google…</span>
            </>
          ) : (
            <>
              <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.66-5.17 3.66-9.17z" />
                <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.95H1.2v3.14C3.21 21.36 7.31 24 12 24z" />
                <path fill="#FBBC05" d="M5.28 14.25c-.25-.72-.38-1.49-.38-2.25s.13-1.53.38-2.25V6.61H1.2C.44 8.15 0 9.89 0 12s.44 3.85 1.2 5.39l4.08-3.14z" />
                <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.21 2.64 1.2 6.61l4.08 3.14c.95-2.84 3.6-4.95 6.72-4.95z" />
              </svg>
              <span>Continuer avec Google</span>
            </>
          )}
        </button>
      )}
      {googleError && (
        <div
          role="alert"
          className="rounded-xl border border-[#EFC2C2] bg-[#FDF1F1] px-3 py-2.5 text-xs text-[#B83737] font-medium leading-relaxed flex items-start gap-2"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{googleError}</span>
        </div>
      )}
      {googleSuccess && !googleError && (
        <div className="rounded-xl border border-[#A7D9C0] bg-[#ECFDF5] px-3 py-2 text-xs text-[#15803D] font-medium flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{googleSuccess}</span>
        </div>
      )}
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F1F5F9] text-[#0F2336] flex flex-col">
      <div id="boutika-phone-recaptcha" />
      <header className="bg-white border-b border-[#DCE4ED] sticky top-0 z-20">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onBackToPublic}
            className="inline-flex items-center gap-2 text-xs font-semibold text-[#5A6B7C] hover:text-[#0B1F33] min-h-[44px]"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            <span>Accueil</span>
          </button>
          <BoutikaLogo />
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#1D5CA4]">
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">Serveur Central &amp; Cloud Firebase</span>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-3xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-10">
        <div className="max-w-lg mx-auto space-y-5">
          {cloudBoutiqueError && (
            <div className="rounded-xl border border-[#EFC2C2] bg-[#FDF1F1] p-4 flex items-start justify-between gap-3">
              <p className="text-xs text-[#B83737] font-medium leading-relaxed">
                {cloudBoutiqueError}
              </p>
              {onRetryCloudLookup && (
                <button
                  type="button"
                  onClick={onRetryCloudLookup}
                  className="shrink-0 px-3 py-1.5 rounded-lg bg-[#B83737] text-white text-xs font-semibold"
                >
                  Réessayer
                </button>
              )}
            </div>
          )}

          {/* ÉCRAN A : CONNEXION */}
          {viewMode === 'login' && (
            <div className="rounded-xl border border-[#DCE4ED] bg-white shadow-xs p-5 sm:p-7 space-y-5">
              <div className="text-center space-y-2">
                <div className="flex justify-center">
                  <BoutiqueEmblem preset="midnight-seal" size="md" />
                </div>
                <h1 className="text-xl font-display font-bold text-[#0B1F33]">
                  Connexion à ma boutique
                </h1>
                <p className="text-xs text-[#5A6B7C] leading-relaxed">
                  Connectez-vous avec votre compte Google vérifié ou votre numéro de téléphone + code PIN personnel (6 à 12 chiffres).
                </p>
              </div>

              {existingLocalAccounts.length > 0 && (
                <div className="rounded-xl border border-[#DCE4ED] bg-[#F8FAFC] p-3 space-y-2">
                  <p className="text-[11px] font-semibold text-[#0B1F33]">
                    Boutiques enregistrées sur cet appareil :
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {existingLocalAccounts.map((acc) => (
                      <button
                        key={acc.accountId}
                        type="button"
                        onClick={() => handlePrefillAccount(acc)}
                        className="text-left px-3 py-1.5 rounded-lg border border-[#D4DFE9] bg-white hover:border-[#1D5CA4] text-xs transition-colors"
                      >
                        <span className="block font-semibold text-[#0B1F33]">{acc.boutiqueName}</span>
                        <span className="block font-mono text-[11px] text-[#5A6B7C]">
                          {acc.phoneDisplay}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {renderGoogleAuthCard('Adresse e-mail Google (facultatif)')}

              <div className="relative flex items-center justify-center">
                <div className="border-t border-[#DCE4ED] w-full" />
                <span className="bg-white px-3 text-[11px] font-medium text-[#5A6B7C] whitespace-nowrap">
                  ou Téléphone + PIN
                </span>
                <div className="border-t border-[#DCE4ED] w-full" />
              </div>

              <form onSubmit={(e) => void handleLoginSubmit(e)} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-[#0F2336] mb-1.5">
                    Numéro de téléphone *
                  </label>
                  <div className="flex gap-2">
                    <select
                      aria-label="Indicatif du pays"
                      value={countryDialCode}
                      onChange={(e) => setCountryDialCode(e.target.value)}
                      className="w-28 shrink-0 px-2.5 py-2.5 min-h-[46px] text-sm font-mono rounded-xl border border-[#D4DFE9] bg-white text-[#0F2336] focus:outline-none focus:ring-2 focus:ring-[#1D5CA4]"
                    >
                      {PHONE_COUNTRY_OPTIONS.map((opt) => (
                        <option key={opt.code} value={opt.dialCode}>
                          {opt.dialCode} {opt.code}
                        </option>
                      ))}
                    </select>
                    <div className="relative flex-1 min-w-0">
                      <Phone className="w-4 h-4 text-[#5A6B7C] absolute left-3 top-3.5" />
                      <input
                        type="tel"
                        inputMode="tel"
                        autoComplete="tel-national"
                        required
                        value={phoneRaw}
                        onChange={(e) => {
                          setPhoneRaw(e.target.value);
                          if (authError) setAuthError(null);
                        }}
                        placeholder="Ex. 70 12 34 56"
                        className="w-full pl-9 pr-3 py-2.5 min-h-[46px] text-sm font-mono rounded-xl border border-[#D4DFE9] bg-white text-[#0F2336] focus:outline-none focus:ring-2 focus:ring-[#1D5CA4]"
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#0F2336] mb-1.5">
                    Code PIN personnel *
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-[#5A6B7C] absolute left-3 top-3.5" />
                    <input
                      type={showPin ? 'text' : 'password'}
                      inputMode="numeric"
                      autoComplete="current-password"
                      required
                      minLength={MIN_MERCHANT_PIN_LENGTH}
                      maxLength={MAX_MERCHANT_PIN_LENGTH}
                      value={pin}
                      onChange={(e) => {
                        setPin(e.target.value.replace(/\D/g, ''));
                        if (authError) setAuthError(null);
                      }}
                      placeholder="Votre code PIN (6 à 12 chiffres)"
                      className="w-full pl-9 pr-12 py-2.5 min-h-[46px] text-sm font-mono tracking-widest rounded-xl border border-[#D4DFE9] bg-white text-[#0F2336] focus:outline-none focus:ring-2 focus:ring-[#1D5CA4]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPin((v) => !v)}
                      aria-label={showPin ? 'Masquer le code PIN' : 'Afficher le code PIN'}
                      className="absolute right-1 top-0.5 min-w-[42px] min-h-[42px] flex items-center justify-center text-[#5A6B7C] hover:text-[#0B1F33]"
                    >
                      {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {authError && (
                  <div
                    role="alert"
                    className="rounded-xl border border-[#EFC2C2] bg-[#FDF1F1] px-3.5 py-2.5 text-xs text-[#B83737] font-medium leading-relaxed"
                  >
                    {authError}
                  </div>
                )}

                {authSuccess && (
                  <div className="rounded-xl border border-[#A7D9C0] bg-[#ECFDF5] px-3.5 py-2.5 text-xs text-[#15803D] font-medium flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{authSuccess}</span>
                  </div>
                )}

                {cloudBoutiqueLoading && (
                  <div className="rounded-xl border border-[#D4DFE9] bg-[#F8FAFC] px-3.5 py-2.5 text-xs text-[#1D5CA4] flex items-center gap-2">
                    <ValidationSpinner size="sm" />
                    <span>Recherche de votre boutique sur Firebase…</span>
                  </div>
                )}

                {activeVerifiedLabel && !hasCloudBoutique && !cloudBoutiqueLoading && (
                  <div className="rounded-xl border border-[#B5E2E3] bg-[#EBF7F7] px-3.5 py-2.5 text-xs text-[#0B1F33] flex items-center justify-between gap-2">
                    <span>
                      Aucune boutique liée à <strong>{activeVerifiedLabel}</strong>.
                    </span>
                    <button
                      type="button"
                      onClick={() => switchMode('register')}
                      className="shrink-0 font-semibold text-[#1D5CA4] hover:underline"
                    >
                      Créer
                    </button>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={isPending || cloudBoutiqueLoading}
                  className="w-full py-3 min-h-[48px] text-sm font-semibold text-white bg-[#0B1F33] hover:bg-[#1E4163] disabled:opacity-60 rounded-xl transition-colors inline-flex items-center justify-center gap-2"
                >
                  {isPendingKey('phone-pin-login') ? (
                    <>
                      <ValidationSpinner size="sm" />
                      <span>Vérification auprès du serveur…</span>
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="w-4 h-4" />
                      <span>Se connecter</span>
                    </>
                  )}
                </button>
              </form>

              <div className="pt-4 border-t border-[#DCE4ED] space-y-2.5 text-center">
                <button
                  type="button"
                  onClick={() => switchMode('register')}
                  className="w-full py-2.5 min-h-[44px] text-xs font-semibold text-[#1D5CA4] bg-[#EBF7F7] hover:bg-[#DCF0F0] rounded-xl border border-[#B5E2E3] transition-colors inline-flex items-center justify-center gap-2"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>Créer un compte commerçant</span>
                </button>

                <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 pt-1">
                  <button
                    type="button"
                    onClick={() => switchMode('restore')}
                    className="text-xs font-semibold text-[#1D5CA4] hover:underline inline-flex items-center gap-1.5 min-h-[36px]"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Restaurer ma boutique</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => switchMode('migrate')}
                    className="text-xs font-medium text-[#5A6B7C] hover:text-[#0B1F33] hover:underline inline-flex items-center gap-1.5 min-h-[36px]"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Migrer une ancienne boutique</span>
                  </button>
                </div>
              </div>

              <p className="text-[11px] text-[#5A6B7C] text-center leading-relaxed">
                {LOCAL_MODE_BACKUP_REMINDER}
              </p>
            </div>
          )}

          {/* ÉCRAN B : INSCRIPTION D'UN NOUVEAU COMMERÇANT */}
          {viewMode === 'register' && (
            <div className="rounded-xl border border-[#DCE4ED] bg-white shadow-xs p-5 sm:p-7 space-y-5">
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-[#1D5CA4]">
                  Inscription Commerçant · Google ou SMS Firebase + PIN
                </p>
                <h1 className="text-xl font-display font-bold text-[#0B1F33]">
                  Créer mon compte commerçant
                </h1>
                <p className="text-xs text-[#5A6B7C] leading-relaxed">
                  Vérifiez votre identité avec Google ou avec votre numéro de téléphone (SMS Firebase + code PIN de 6 à 12 chiffres), puis enregistrez votre boutique sur le serveur central.
                </p>
              </div>

              <TrustCallout tone="info" icon={<Info className="w-4 h-4 shrink-0" />}>
                <p className="text-xs leading-relaxed">
                  Aucune boutique n’est créée sans authentification vérifiée par Firebase et enregistrement sécurisé dans la base centrale.
                </p>
              </TrustCallout>

              {renderGoogleAuthCard('Option 1 — Adresse e-mail Google (facultatif)')}

              <div className="relative flex items-center justify-center">
                <div className="border-t border-[#DCE4ED] w-full" />
                <span className="bg-white px-3 text-[11px] font-medium text-[#5A6B7C] whitespace-nowrap">
                  ou Option 2 : Téléphone (SMS Firebase) + PIN
                </span>
                <div className="border-t border-[#DCE4ED] w-full" />
              </div>

              <div className="rounded-xl border border-[#D4DFE9] bg-[#F8FAFC] p-4 space-y-3.5">
                <div>
                  <label className="block text-xs font-semibold text-[#0F2336] mb-1.5">
                    Numéro de téléphone (SMS Firebase) *
                  </label>
                  <div className="flex gap-2">
                    <select
                      aria-label="Indicatif du pays"
                      value={countryDialCode}
                      onChange={(e) => setCountryDialCode(e.target.value)}
                      className="w-28 shrink-0 px-2.5 py-2.5 min-h-[46px] text-sm font-mono rounded-xl border border-[#D4DFE9] bg-white text-[#0F2336] focus:outline-none focus:ring-2 focus:ring-[#1D5CA4]"
                    >
                      {PHONE_COUNTRY_OPTIONS.map((opt) => (
                        <option key={opt.code} value={opt.dialCode}>
                          {opt.dialCode} {opt.code}
                        </option>
                      ))}
                    </select>
                    <input
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel-national"
                      value={phoneRaw}
                      onChange={(e) => {
                        setPhoneRaw(e.target.value);
                        if (smsError) setSmsError(null);
                      }}
                      placeholder="Ex. 70 12 34 56"
                      className="flex-1 min-w-0 px-3.5 py-2.5 min-h-[46px] text-sm font-mono rounded-xl border border-[#D4DFE9] bg-white text-[#0F2336] focus:outline-none focus:ring-2 focus:ring-[#1D5CA4]"
                    />
                  </div>
                </div>

                {phonePinVerifiedE164 ? (
                  <div className="rounded-xl border border-[#A7D9C0] bg-[#ECFDF5] p-3 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#15803D]">
                        Téléphone vérifié &amp; PIN enregistré
                      </p>
                      <p className="text-[11px] font-mono text-[#5A6B7C] truncate">
                        {phonePinVerifiedE164}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setPhonePinVerifiedE164(null);
                          setVerifiedIdentity(null);
                          setSmsSuccess(null);
                          setSmsError(null);
                        }}
                        className="text-[11px] font-semibold text-[#1D5CA4] hover:underline px-1 py-0.5"
                      >
                        Modifier
                      </button>
                      <CheckCircle2 className="w-5 h-5 text-[#15803D] shrink-0" />
                    </div>
                  </div>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => void handleSendSmsOtp()}
                      disabled={otpSending || otpConfirming}
                      className="w-full py-2.5 px-4 min-h-[44px] rounded-xl border border-[#1D5CA4] bg-white hover:bg-[#EDF4FC] text-xs font-semibold text-[#1D5CA4] flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
                    >
                      {otpSending ? (
                        <>
                          <ValidationSpinner size="sm" />
                          <span>Envoi du code SMS Firebase…</span>
                        </>
                      ) : (
                        <>
                          <MessageSquare className="w-4 h-4" />
                          <span>
                            {otpVerificationId
                              ? 'Renvoyer le code SMS'
                              : 'Envoyer le code de vérification SMS'}
                          </span>
                        </>
                      )}
                    </button>

                    {otpVerificationId && (
                      <div className="space-y-3 pt-2 border-t border-[#DCE4ED]">
                        <div className="flex items-center justify-between gap-2 text-[11px] text-[#0B1F33]">
                          <p>
                            Code envoyé à <strong className="font-mono">{otpSentToDisplay}</strong>.
                          </p>
                          <button
                            type="button"
                            onClick={() => {
                              setOtpVerificationId(null);
                              setOtpCode('');
                              setPin('');
                              setPinConfirm('');
                              setSmsError(null);
                            }}
                            className="font-semibold text-[#1D5CA4] hover:underline"
                          >
                            Changer de numéro
                          </button>
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-[#0F2336] mb-1">
                            Code SMS reçu (6 chiffres) *
                          </label>
                          <input
                            type="text"
                            inputMode="numeric"
                            maxLength={6}
                            value={otpCode}
                            onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                void handleConfirmSmsAndSetPin();
                              }
                            }}
                            placeholder="Ex. 123456"
                            className="w-full px-3.5 py-2.5 min-h-[46px] text-sm font-mono tracking-widest rounded-xl border border-[#D4DFE9] bg-white text-[#0F2336] focus:outline-none focus:ring-2 focus:ring-[#1D5CA4]"
                          />
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="block text-xs font-semibold text-[#0F2336] mb-1">
                              Code PIN (6 à 12 chiffres) *
                            </label>
                            <div className="relative">
                              <input
                                type={showPin ? 'text' : 'password'}
                                inputMode="numeric"
                                autoComplete="new-password"
                                minLength={MIN_MERCHANT_PIN_LENGTH}
                                maxLength={MAX_MERCHANT_PIN_LENGTH}
                                value={pin}
                                onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    void handleConfirmSmsAndSetPin();
                                  }
                                }}
                                placeholder="6 à 12 chiffres"
                                className="w-full pl-3.5 pr-10 py-2.5 min-h-[46px] text-sm font-mono tracking-widest rounded-xl border border-[#D4DFE9] bg-white text-[#0F2336] focus:outline-none focus:ring-2 focus:ring-[#1D5CA4]"
                              />
                              <button
                                type="button"
                                onClick={() => setShowPin((v) => !v)}
                                aria-label={showPin ? 'Masquer le code PIN' : 'Afficher le code PIN'}
                                className="absolute right-1 top-0.5 min-w-[40px] min-h-[40px] flex items-center justify-center text-[#5A6B7C]"
                              >
                                {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                              </button>
                            </div>
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-[#0F2336] mb-1">
                              Confirmer le code PIN *
                            </label>
                            <div className="relative">
                              <input
                                type={showPin ? 'text' : 'password'}
                                inputMode="numeric"
                                autoComplete="new-password"
                                minLength={MIN_MERCHANT_PIN_LENGTH}
                                maxLength={MAX_MERCHANT_PIN_LENGTH}
                                value={pinConfirm}
                                onChange={(e) => setPinConfirm(e.target.value.replace(/\D/g, ''))}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    void handleConfirmSmsAndSetPin();
                                  }
                                }}
                                placeholder="Retapez le PIN"
                                className="w-full pl-3.5 pr-10 py-2.5 min-h-[46px] text-sm font-mono tracking-widest rounded-xl border border-[#D4DFE9] bg-white text-[#0F2336] focus:outline-none focus:ring-2 focus:ring-[#1D5CA4]"
                              />
                              <button
                                type="button"
                                onClick={() => setShowPin((v) => !v)}
                                aria-label={showPin ? 'Masquer le code PIN' : 'Afficher le code PIN'}
                                className="absolute right-1 top-0.5 min-w-[40px] min-h-[40px] flex items-center justify-center text-[#5A6B7C]"
                              >
                                {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                              </button>
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleConfirmSmsAndSetPin()}
                          disabled={otpConfirming}
                          className="w-full py-2.5 px-4 min-h-[44px] rounded-xl bg-[#0B1F33] hover:bg-[#1E4163] text-xs font-semibold text-white flex items-center justify-center gap-2 disabled:opacity-60 transition-colors"
                        >
                          {otpConfirming ? (
                            <>
                              <ValidationSpinner size="sm" />
                              <span>Vérification SMS &amp; enregistrement du PIN…</span>
                            </>
                          ) : (
                            <>
                              <ShieldCheck className="w-4 h-4" />
                              <span>Valider le SMS &amp; définir mon PIN</span>
                            </>
                          )}
                        </button>
                      </div>
                    )}
                  </>
                )}

                {smsError && (
                  <div
                    role="alert"
                    className="rounded-xl border border-[#EFC2C2] bg-[#FDF1F1] px-3 py-2.5 text-xs text-[#B83737] font-medium leading-relaxed flex items-start justify-between gap-2"
                  >
                    <div className="flex items-start gap-2 min-w-0">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{smsError}</span>
                    </div>
                    <button
                      type="button"
                      aria-label="Fermer l’alerte"
                      onClick={() => setSmsError(null)}
                      className="text-[#B83737] hover:text-[#7A1D1D] shrink-0 p-0.5"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                )}

                {smsSuccess && !smsError && (
                  <div className="rounded-xl border border-[#A7D9C0] bg-[#ECFDF5] px-3 py-2 text-xs text-[#15803D] font-medium flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{smsSuccess}</span>
                  </div>
                )}
              </div>

              <form onSubmit={(e) => void handleRegisterSubmit(e)} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-[#0F2336] mb-1.5">
                    Nom et prénom du commerçant *
                  </label>
                  <input
                    type="text"
                    required
                    value={ownerName}
                    onChange={(e) => {
                      setOwnerName(e.target.value);
                      if (authError) setAuthError(null);
                    }}
                    placeholder="Ex. Aminata Traoré"
                    className="w-full px-3.5 py-2.5 min-h-[46px] text-sm rounded-xl border border-[#D4DFE9] bg-white text-[#0F2336] focus:outline-none focus:ring-2 focus:ring-[#1D5CA4]"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-[#0F2336] mb-1.5">
                      Nom de la boutique *
                    </label>
                    <input
                      type="text"
                      required
                      value={boutiqueName}
                      onChange={(e) => {
                        setBoutiqueName(e.target.value);
                        if (authError) setAuthError(null);
                      }}
                      placeholder="Ex. Boutique Wend-Panga"
                      className="w-full px-3.5 py-2.5 min-h-[46px] text-sm rounded-xl border border-[#D4DFE9] bg-white text-[#0F2336] focus:outline-none focus:ring-2 focus:ring-[#1D5CA4]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#0F2336] mb-1.5">
                      Ville *
                    </label>
                    <input
                      type="text"
                      required
                      value={city}
                      onChange={(e) => {
                        setCity(e.target.value);
                        if (authError) setAuthError(null);
                      }}
                      placeholder="Ex. Ouahigouya"
                      className="w-full px-3.5 py-2.5 min-h-[46px] text-sm rounded-xl border border-[#D4DFE9] bg-white text-[#0F2336] focus:outline-none focus:ring-2 focus:ring-[#1D5CA4]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-medium text-[#5A6B7C] mb-1.5">
                      Quartier / adresse (facultatif)
                    </label>
                    <input
                      type="text"
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder="Ex. Marché central"
                      className="w-full px-3.5 py-2.5 min-h-[44px] text-sm rounded-xl border border-[#DCE4ED] bg-white text-[#0F2336] focus:outline-none focus:ring-2 focus:ring-[#1D5CA4]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#5A6B7C] mb-1.5">
                      Activité (facultatif)
                    </label>
                    <input
                      type="text"
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                      placeholder="Ex. Alimentation, Mode..."
                      className="w-full px-3.5 py-2.5 min-h-[44px] text-sm rounded-xl border border-[#DCE4ED] bg-white text-[#0F2336] focus:outline-none focus:ring-2 focus:ring-[#1D5CA4]"
                    />
                  </div>
                </div>

                {plans.filter((p) => p.dashboardAccess).length > 0 && (
                  <div>
                    <label className="block text-xs font-semibold text-[#0F2336] mb-1.5">
                      Formule de départ
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {plans
                        .filter((p) => p.dashboardAccess)
                        .map((plan) => {
                          const active = selectedPlanId === plan.id;
                          return (
                            <button
                              key={plan.id}
                              type="button"
                              onClick={() => setSelectedPlanId(plan.id)}
                              className={`text-left px-3 py-2.5 rounded-xl border text-xs transition-colors ${
                                active
                                  ? 'border-[#1D5CA4] bg-[#EBF7F7] text-[#0B1F33]'
                                  : 'border-[#DCE4ED] bg-white text-[#5A6B7C] hover:border-[#1D5CA4]'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-semibold text-[#0B1F33]">{plan.name}</span>
                                {active && <Check className="w-3.5 h-3.5 text-[#1D5CA4] shrink-0" />}
                              </div>
                              <p className="font-mono text-[11px] mt-0.5 text-[#1D5CA4]">
                                {plan.priceFCFA === 0
                                  ? `Gratuit · ${formatPlanDurationLabel(plan.durationDays)} (1re inscription · 1 seule fois)`
                                  : `${formatFCFA(plan.priceFCFA)} / ${formatPlanDurationLabel(plan.durationDays)}`}
                              </p>
                            </button>
                          );
                        })}
                    </div>
                  </div>
                )}

                {authError && (
                  <div
                    role="alert"
                    className="rounded-xl border border-[#EFC2C2] bg-[#FDF1F1] px-3.5 py-2.5 text-xs text-[#B83737] font-medium leading-relaxed flex items-start gap-2"
                  >
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{authError}</span>
                  </div>
                )}

                {authSuccess && (
                  <div className="rounded-xl border border-[#A7D9C0] bg-[#ECFDF5] px-3.5 py-2.5 text-xs text-[#15803D] font-medium flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{authSuccess}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={
                    isPending ||
                    (!activeVerifiedLabel &&
                      !verifiedIdentity &&
                      !(onCreateLocalPhoneAccount && phoneRaw.trim() && pin.trim()))
                  }
                  className="w-full py-3 min-h-[48px] text-sm font-semibold text-white bg-[#16794B] hover:bg-[#12623D] disabled:opacity-60 rounded-xl transition-colors inline-flex items-center justify-center gap-2"
                >
                  {isPendingKey('cloud-register') ? (
                    <>
                      <ValidationSpinner size="sm" />
                      <span>Enregistrement sur le serveur central…</span>
                    </>
                  ) : (
                    <>
                      <Store className="w-4 h-4" />
                      <span>Créer ma boutique</span>
                    </>
                  )}
                </button>
              </form>

              <div className="pt-4 border-t border-[#DCE4ED] text-center">
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className="text-xs font-semibold text-[#1D5CA4] hover:underline min-h-[38px]"
                >
                  J’ai déjà un compte commerçant → Se connecter
                </button>
              </div>

              <p className="text-[11px] text-[#5A6B7C] text-center leading-relaxed">
                {LOCAL_MODE_BACKUP_REMINDER}
              </p>
            </div>
          )}

          {/* RESTAURER MA BOUTIQUE */}
          {viewMode === 'restore' && (
            <div className="rounded-xl border border-[#DCE4ED] bg-white shadow-xs p-5 sm:p-7 space-y-5">
              <div className="space-y-1.5">
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#5A6B7C] hover:text-[#0B1F33] min-h-[36px]"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Retour à la connexion</span>
                </button>
                <h1 className="text-xl font-display font-bold text-[#0B1F33]">
                  Restaurer ma boutique
                </h1>
                <p className="text-xs text-[#5A6B7C] leading-relaxed">
                  Importez un fichier de sauvegarde chiffrée <strong>.boutika</strong> ou recevez
                  votre boutique directement depuis un autre téléphone.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2 p-1 bg-[#F1F5F9] rounded-xl border border-[#DCE4ED]">
                <button
                  type="button"
                  onClick={() => setRestoreTab('backup')}
                  className={`py-2 min-h-[40px] rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                    restoreTab === 'backup'
                      ? 'bg-[#0B1F33] text-white'
                      : 'text-[#5A6B7C] hover:text-[#0B1F33]'
                  }`}
                >
                  <FileKey2 className="w-3.5 h-3.5" />
                  <span>Fichier .boutika</span>
                </button>
                <button
                  type="button"
                  onClick={() => setRestoreTab('direct')}
                  className={`py-2 min-h-[40px] rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                    restoreTab === 'direct'
                      ? 'bg-[#0B1F33] text-white'
                      : 'text-[#5A6B7C] hover:text-[#0B1F33]'
                  }`}
                >
                  <ArrowLeftRight className="w-3.5 h-3.5" />
                  <span>Transfert direct</span>
                </button>
              </div>

              {restoreTab === 'backup' ? (
                <form onSubmit={(e) => void handleRestoreSubmit(e)} className="space-y-4">
                  <div>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".boutika,.json,application/json,text/plain"
                      onChange={handleSelectBackupFile}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="w-full py-4 px-4 rounded-xl border-2 border-dashed border-[#C6DAEE] bg-[#F1F5F9] hover:bg-[#EDF4FC] text-xs font-semibold text-[#0B1F33] flex flex-col items-center justify-center gap-1.5"
                    >
                      <Upload className="w-5 h-5 text-[#1D5CA4]" />
                      <span>
                        {backupMeta
                          ? `Fichier chargé : ${backupMeta.fileName}`
                          : 'Choisir un fichier de sauvegarde (.boutika)'}
                      </span>
                      {backupMeta?.exportedAt && (
                        <span className="text-[11px] font-normal text-[#5A6B7C]">
                          Sauvegarde chiffrée exportée le {backupMeta.exportedAt.slice(0, 10)}
                        </span>
                      )}
                    </button>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#0F2336] mb-1.5">
                      Mot de passe de la sauvegarde *
                    </label>
                    <input
                      type="password"
                      required
                      value={backupPassword}
                      onChange={(e) => setBackupPassword(e.target.value)}
                      placeholder="Mot de passe défini lors de l’export"
                      className="w-full px-3.5 py-2.5 min-h-[44px] text-sm rounded-xl border border-[#D4DFE9] bg-white"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#0F2336] mb-1.5">
                      Numéro de téléphone associé *
                    </label>
                    <div className="flex gap-2">
                      <select
                        value={restoreDialCode}
                        onChange={(e) => setRestoreDialCode(e.target.value)}
                        className="w-28 shrink-0 px-2.5 py-2.5 min-h-[44px] text-sm font-mono rounded-xl border border-[#D4DFE9] bg-white"
                      >
                        {PHONE_COUNTRY_OPTIONS.map((opt) => (
                          <option key={opt.code} value={opt.dialCode}>
                            {opt.dialCode} {opt.code}
                          </option>
                        ))}
                      </select>
                      <input
                        type="tel"
                        required
                        value={restorePhone}
                        onChange={(e) => setRestorePhone(e.target.value)}
                        placeholder="Ex. 70 12 34 56"
                        className="flex-1 min-w-0 px-3.5 py-2.5 min-h-[44px] text-sm font-mono rounded-xl border border-[#D4DFE9] bg-white"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-[#0F2336] mb-1.5">
                        Nouveau code PIN *
                      </label>
                      <input
                        type="password"
                        inputMode="numeric"
                        required
                        minLength={MIN_MERCHANT_PIN_LENGTH}
                        maxLength={MAX_MERCHANT_PIN_LENGTH}
                        value={restorePin}
                        onChange={(e) => setRestorePin(e.target.value.replace(/\D/g, ''))}
                        placeholder="6 à 12 chiffres"
                        className="w-full px-3.5 py-2.5 min-h-[44px] text-sm font-mono rounded-xl border border-[#D4DFE9] bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#0F2336] mb-1.5">
                        Confirmer le code PIN *
                      </label>
                      <input
                        type="password"
                        inputMode="numeric"
                        required
                        minLength={MIN_MERCHANT_PIN_LENGTH}
                        maxLength={MAX_MERCHANT_PIN_LENGTH}
                        value={restorePinConfirm}
                        onChange={(e) => setRestorePinConfirm(e.target.value.replace(/\D/g, ''))}
                        placeholder="Retapez le code PIN"
                        className="w-full px-3.5 py-2.5 min-h-[44px] text-sm font-mono rounded-xl border border-[#D4DFE9] bg-white"
                      />
                    </div>
                  </div>

                  {restoreError && (
                    <div
                      role="alert"
                      className="rounded-xl border border-[#EFC2C2] bg-[#FDF1F1] px-3.5 py-2.5 text-xs text-[#B83737] font-medium"
                    >
                      {restoreError}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={isPending}
                    className="w-full py-3 min-h-[46px] text-sm font-semibold text-white bg-[#0B1F33] hover:bg-[#1E4163] disabled:opacity-60 rounded-xl inline-flex items-center justify-center gap-2"
                  >
                    {isPendingKey('restore-backup') ? (
                      <>
                        <ValidationSpinner size="sm" />
                        <span>Déchiffrement &amp; restauration…</span>
                      </>
                    ) : (
                      <>
                        <FileKey2 className="w-4 h-4" />
                        <span>Restaurer et activer mon accès PIN</span>
                      </>
                    )}
                  </button>
                </form>
              ) : onDirectShopReceived ? (
                <DirectShopTransferPanel
                  context="onboarding_receive"
                  isCloudMode={false}
                  isOnline={typeof navigator !== 'undefined' ? navigator.onLine : true}
                  onDirectShopReceived={onDirectShopReceived}
                />
              ) : (
                <p className="text-xs text-[#5A6B7C]">
                  Transfert direct indisponible dans cette vue.
                </p>
              )}
            </div>
          )}

          {/* MIGRER UNE ANCIENNE BOUTIQUE */}
          {viewMode === 'migrate' && (
            <div className="rounded-xl border border-[#DCE4ED] bg-white shadow-xs p-5 sm:p-7 space-y-5">
              <div className="space-y-1.5">
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#5A6B7C] hover:text-[#0B1F33] min-h-[36px]"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Retour à la connexion</span>
                </button>
                <h1 className="text-xl font-display font-bold text-[#0B1F33]">
                  Migrer une ancienne boutique
                </h1>
                <p className="text-xs text-[#5A6B7C] leading-relaxed">
                  Rattachez un numéro de téléphone et un code PIN personnel (6 à 12 chiffres) à une ancienne boutique présente sur cet appareil sans supprimer vos produits, ventes ni historique.
                </p>
              </div>

              <TrustCallout tone="warning" icon={<AlertTriangle className="w-4 h-4 shrink-0" />}>
                <p className="text-xs leading-relaxed">
                  Par sécurité, aucun compte existant n’est rattaché automatiquement sur simple saisie d’un numéro. Si votre ancienne boutique se trouvait uniquement dans le Cloud, utilisez l’onglet <strong>Restaurer ma boutique</strong> avec votre sauvegarde chiffrée (<strong>.boutika</strong>).
                </p>
              </TrustCallout>

              {legacyLoading ? (
                <div className="py-8 flex items-center justify-center gap-2 text-xs text-[#5A6B7C]">
                  <ValidationSpinner size="sm" />
                  <span>Recherche des anciennes boutiques locales…</span>
                </div>
              ) : legacyShops.length === 0 ? (
                <div className="rounded-xl border border-[#DCE4ED] bg-[#F8FAFC] p-5 text-center space-y-3">
                  <p className="text-xs text-[#0F2336] font-medium">
                    Aucune ancienne boutique non rattachée n’a été trouvée sur cet appareil.
                  </p>
                  <button
                    type="button"
                    onClick={() => switchMode('restore')}
                    className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[42px] rounded-xl bg-[#1D5CA4] text-white text-xs font-semibold"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Restaurer depuis une sauvegarde .boutika</span>
                  </button>
                </div>
              ) : (
                <form onSubmit={(e) => void handleMigrateSubmit(e)} className="space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-[#0F2336] mb-1.5">
                      Boutique détectée sur cet appareil *
                    </label>
                    <select
                      value={selectedLegacyId}
                      onChange={(e) => setSelectedLegacyId(e.target.value)}
                      className="w-full px-3.5 py-2.5 min-h-[44px] text-sm rounded-xl border border-[#D4DFE9] bg-white"
                    >
                      {legacyShops.map((shop) => (
                        <option key={shop.boutiqueId} value={shop.boutiqueId}>
                          {shop.boutiqueName} ({shop.hasProductsCount} produits · {shop.hasSalesCount}{' '}
                          ventes)
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-[#0F2336] mb-1.5">
                        Nom du propriétaire enregistré *
                      </label>
                      <input
                        type="text"
                        required
                        value={migOwnerName}
                        onChange={(e) => setMigOwnerName(e.target.value)}
                        placeholder="Vérification d’identité"
                        className="w-full px-3.5 py-2.5 min-h-[44px] text-sm rounded-xl border border-[#D4DFE9] bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#0F2336] mb-1.5">
                        Ville enregistrée *
                      </label>
                      <input
                        type="text"
                        required
                        value={migCity}
                        onChange={(e) => setMigCity(e.target.value)}
                        placeholder="Vérification d’identité"
                        className="w-full px-3.5 py-2.5 min-h-[44px] text-sm rounded-xl border border-[#D4DFE9] bg-white"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#0F2336] mb-1.5">
                      Nouveau numéro de téléphone *
                    </label>
                    <div className="flex gap-2">
                      <select
                        value={migDialCode}
                        onChange={(e) => setMigDialCode(e.target.value)}
                        className="w-28 shrink-0 px-2.5 py-2.5 min-h-[44px] text-sm font-mono rounded-xl border border-[#D4DFE9] bg-white"
                      >
                        {PHONE_COUNTRY_OPTIONS.map((opt) => (
                          <option key={opt.code} value={opt.dialCode}>
                            {opt.dialCode} {opt.code}
                          </option>
                        ))}
                      </select>
                      <input
                        type="tel"
                        required
                        value={migPhone}
                        onChange={(e) => setMigPhone(e.target.value)}
                        placeholder="Ex. 70 12 34 56"
                        className="flex-1 min-w-0 px-3.5 py-2.5 min-h-[44px] text-sm font-mono rounded-xl border border-[#D4DFE9] bg-white"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-[#0F2336] mb-1.5">
                        Nouveau code PIN *
                      </label>
                      <input
                        type="password"
                        inputMode="numeric"
                        required
                        minLength={MIN_MERCHANT_PIN_LENGTH}
                        maxLength={MAX_MERCHANT_PIN_LENGTH}
                        value={migPin}
                        onChange={(e) => setMigPin(e.target.value.replace(/\D/g, ''))}
                        placeholder="6 à 12 chiffres"
                        className="w-full px-3.5 py-2.5 min-h-[44px] text-sm font-mono rounded-xl border border-[#D4DFE9] bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#0F2336] mb-1.5">
                        Confirmer le code PIN *
                      </label>
                      <input
                        type="password"
                        inputMode="numeric"
                        required
                        minLength={MIN_MERCHANT_PIN_LENGTH}
                        maxLength={MAX_MERCHANT_PIN_LENGTH}
                        value={migPinConfirm}
                        onChange={(e) => setMigPinConfirm(e.target.value.replace(/\D/g, ''))}
                        placeholder="Retapez le code PIN"
                        className="w-full px-3.5 py-2.5 min-h-[44px] text-sm font-mono rounded-xl border border-[#D4DFE9] bg-white"
                      />
                    </div>
                  </div>

                  <label className="flex items-start gap-2.5 text-xs text-[#0F2336] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={migConfirmed}
                      onChange={(e) => setMigConfirmed(e.target.checked)}
                      className="mt-0.5 rounded border-[#D4DFE9]"
                    />
                    <span>
                      Je confirme être le propriétaire de cette boutique et je souhaite lui attacher
                      ce numéro et ce code PIN personnel.
                    </span>
                  </label>

                  {migError && (
                    <div
                      role="alert"
                      className="rounded-xl border border-[#EFC2C2] bg-[#FDF1F1] px-3.5 py-2.5 text-xs text-[#B83737] font-medium"
                    >
                      {migError}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={isPending}
                    className="w-full py-3 min-h-[46px] text-sm font-semibold text-white bg-[#1D5CA4] hover:bg-[#174B87] disabled:opacity-60 rounded-xl inline-flex items-center justify-center gap-2"
                  >
                    {isPendingKey('migrate-legacy') ? (
                      <>
                        <ValidationSpinner size="sm" />
                        <span>Migration sécurisée en cours…</span>
                      </>
                    ) : (
                      <>
                        <ShieldCheck className="w-4 h-4" />
                        <span>Migrer vers mon numéro + code PIN</span>
                      </>
                    )}
                  </button>
                </form>
              )}
            </div>
          )}
        </div>
      </main>
    </div>
  );
};
