import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowLeftRight,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  FileKey2,
  HardDrive,
  Lock,
  Phone,
  RefreshCw,
  ShieldCheck,
  Store,
  Upload,
  UserPlus,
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
import {
  type LegacyShopSummary,
  validateLocalAccountPin,
} from '../../services/localMerchantAuth';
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
import { confirmMerchantPhoneOtpAndSetPin, formatMerchantPhoneAuthError, loginMerchantWithPhonePin, requestMerchantPhoneOtp, resetMerchantPhoneAuthFlow } from '../../services/merchantPhoneAuth';

export {
  clearPendingGoogleAuthDraft,
  loadPendingGoogleAuthDraft,
  PENDING_GOOGLE_AUTH_DRAFT_KEY,
  type LocalPhoneAccountSummary,
  type PendingGoogleAuthDraft,
};

interface Props {
  initialStep: 'auth' | 'onboarding';
  initialAuthMode: 'register' | 'login';
  initialPlanId: PlanId;
  plans: SubscriptionPlan[];
  initialBoutique: BoutiqueProfile;
  cloudUserEmail?: string | null;
  cloudPhonePinVerified?: boolean;
  cloudUserName?: string | null;
  hasCloudBoutique?: boolean;
  cloudBoutiqueLoading?: boolean;
  cloudBoutiqueError?: string | null;
  onRetryCloudLookup?: () => void;
  cloudAuthBusy?: boolean;
  cloudAuthError?: string | null;
  onSignInGoogle?: () => Promise<boolean>;
  onLoginCloudPhone?: () => void;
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
  cloudPhonePinVerified = false,
  cloudAuthBusy = false,
  cloudAuthError,
  onSignInGoogle,
  onLoginCloudPhone,
  onBackToPublic,
  onCompleteOnboarding,
  existingLocalAccounts = [],
  onLoginLocalPhoneAccount,
  onRestoreLocalAccountFromBackup,
  onDirectShopReceived,
  onListLegacyShops,
  onMigrateLegacyBoutique,
}) => {
  const [viewMode, setViewMode] = useState<AuthViewMode>(() =>
    initialStep === 'onboarding' || initialAuthMode === 'register' ? 'register' : 'login',
  );

  // Common auth states
  const [countryDialCode, setCountryDialCode] = useState('+226');
  const [phoneRaw, setPhoneRaw] = useState('');
  const [pin, setPin] = useState('');
  const [pinConfirm, setPinConfirm] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [googleSignInBusy, setGoogleSignInBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authSuccess, setAuthSuccess] = useState<string | null>(null);
  const [phoneOtpRequested, setPhoneOtpRequested] = useState(false);
  const [phoneOtpAutoVerified, setPhoneOtpAutoVerified] = useState(false);
  const [phoneOtpCode, setPhoneOtpCode] = useState('');
  const [phonePin, setPhonePin] = useState('');
  const [phonePinConfirm, setPhonePinConfirm] = useState('');
  const [phoneAuthBusy, setPhoneAuthBusy] = useState(false);
  const [phoneAuthVerified, setPhoneAuthVerified] = useState(false);

  // Register extra fields
  const [ownerName, setOwnerName] = useState('');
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
  }, []);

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

  const handleGoogleSignIn = async () => {
    if (!onSignInGoogle || googleSignInBusy || cloudAuthBusy) return;
    setGoogleSignInBusy(true);
    clearFeedback();
    try {
      const ok = await onSignInGoogle();
      if (ok) {
        setAuthSuccess('Compte Google vérifié. Vous pouvez maintenant compléter les informations de votre boutique.');
      } else {
        setAuthError('La connexion Google n’a pas été confirmée. Consultez le message de diagnostic ci-dessus, vérifiez Internet et réessayez.');
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'La connexion Google a échoué. Réessayez.');
    } finally {
      setGoogleSignInBusy(false);
    }
  };
  const handleRequestPhoneOtp = async () => {
    const checked = normalizePhoneWithCountry(phoneRaw, countryDialCode);
    if (!checked.ok) {
      setAuthError(checked.error);
      return;
    }
    setPhoneAuthBusy(true);
    setAuthError(null);
    try {
      const result = await requestMerchantPhoneOtp(checked.e164, 'boutika-phone-recaptcha');
      setPhoneOtpRequested(true);
      setPhoneOtpAutoVerified(result === 'auto-verified');
      setAuthSuccess(
        result === 'auto-verified'
          ? 'Votre numéro vient d’être vérifié automatiquement par Firebase. Définissez maintenant votre PIN.'
          : 'Code SMS envoyé. Saisissez-le pour vérifier votre numéro.',
      );
    } catch (err) {
      setAuthError(formatMerchantPhoneAuthError(err));
    } finally {
      setPhoneAuthBusy(false);
    }
  };

  const handleConfirmPhoneOtp = async () => {
    if (!phoneOtpAutoVerified && phoneOtpCode.length !== 6) {
      setAuthError('Saisissez le code de vérification reçu par SMS.');
      return;
    }
    if (phonePin !== phonePinConfirm) {
      setAuthError('Les deux codes PIN ne correspondent pas.');
      return;
    }
    setPhoneAuthBusy(true);
    setAuthError(null);
    try {
      await confirmMerchantPhoneOtpAndSetPin({ verificationCode: phoneOtpCode, pin: phonePin });
      setPhoneAuthVerified(true);
      setPhoneOtpRequested(false);
      setPhoneOtpCode('');
      setPhonePin('');
      setPhonePinConfirm('');
      setAuthSuccess('Numéro vérifié et PIN sécurisé. Vous pouvez terminer votre inscription.');
    } catch (err) {
      setAuthError(formatMerchantPhoneAuthError(err));
    } finally {
      setPhoneAuthBusy(false);
    }
  };

  const clearFeedback = () => {
    setAuthError(null);
    setAuthSuccess(null);
    setRestoreError(null);
    setMigError(null);
  };

  const switchMode = (next: AuthViewMode) => {
    clearFeedback();
    setPin('');
    setPinConfirm('');
    setViewMode(next);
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
    if (!pin.trim()) {
      setAuthError('Veuillez saisir votre code PIN personnel.');
      return;
    }
    await runWithMinDelay('local-login', async () => {
      try {
        await loginMerchantWithPhonePin(phoneCheck.e164, pin);
        setPin('');
        setAuthSuccess('Connexion sécurisée réussie. Chargement de votre boutique…');
        onLoginCloudPhone?.();
        return;
      } catch (cloudErr) {
        if (existingLocalAccounts.length === 0 || !onLoginLocalPhoneAccount) {
          setAuthError(cloudErr instanceof Error ? cloudErr.message : 'Connexion téléphone + PIN impossible.');
          return;
        }
      }
      const res = await onLoginLocalPhoneAccount({
        phoneRaw,
        countryDialCode,
        pin,
      });
      if (!res.ok) {
        setAuthError(res.error);
        return;
      }
      setPin('');
      setAuthSuccess('Connexion réussie. Ouverture de votre boutique…');
    });
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isPending) return;
    clearFeedback();

    const phoneCheck = normalizePhoneWithCountry(phoneRaw, countryDialCode);
    if (phoneCheck.ok === false) {
      setAuthError(phoneCheck.error);
      return;
    }
    if (!cloudUserEmail && !phoneAuthVerified && !cloudPhonePinVerified) {
      setAuthError('Connectez-vous avec Google ou vérifiez votre numéro par SMS puis définissez un PIN. La création locale autonome est désactivée.');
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
      const newBoutique: BoutiqueProfile = {
        ...initialBoutique,
        id: `BTK-PENDING-${Date.now().toString(36).toUpperCase()}`,
        name: boutiqueName.trim(),
        ownerName: ownerName.trim(),
        phone: phoneCheck.display,
        city: city.trim(),
        address: address.trim(),
        category: category.trim(),
        currency: 'F CFA',
        logoPreset,
        accountMode: phoneAuthVerified || cloudPhonePinVerified ? 'phone' : 'google',
        createdAt: new Date().toISOString(),
      };
      await onCompleteOnboarding({
        planId: selectedPlanId,
        provider: 'Orange Money',
        boutique: newBoutique,
      });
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
    const pinCheck = validateLocalAccountPin(restorePin);
    if (!pinCheck.valid) {
      setRestoreError(pinCheck.reason || 'Code PIN invalide.');
      return;
    }
    if (restorePin.trim() !== restorePinConfirm.trim()) {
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
        pin: restorePin,
        pinConfirm: restorePinConfirm,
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
        pin: migPin,
        pinConfirm: migPinConfirm,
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

  return (
    <div className="min-h-screen bg-[#F1F5F9] text-[#0F2336] flex flex-col">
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
            <HardDrive className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">Accès sécurisé</span>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-3xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-10">
        <div className="max-w-lg mx-auto space-y-5">
          {/* CONNEXION À MA BOUTIQUE */}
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
                  Pour ouvrir une nouvelle boutique, connectez-vous avec Google. Les anciennes boutiques locales peuvent être récupérées ou migrées.
                </p>
              </div>
              {onSignInGoogle && (
                <div className="space-y-2">
                  {cloudUserEmail ? (
                    <p className="rounded-lg border border-[#A7D9C0] bg-[#ECFDF5] px-3 py-2 text-xs text-[#166534]">
                      Compte Google connecté : <strong>{cloudUserEmail}</strong>
                    </p>
                  ) : (
                    <button type="button" onClick={() => void handleGoogleSignIn()} disabled={googleSignInBusy || cloudAuthBusy}
                      className="w-full min-h-[48px] rounded-xl border border-[#D4DFE9] bg-white text-sm font-semibold text-[#17324D] hover:bg-[#F8FAFC] disabled:opacity-60">
                      {googleSignInBusy || cloudAuthBusy ? 'Connexion Google…' : 'Continuer avec Google'}
                    </button>
                  )}
                  {cloudAuthError && <p role="alert" className="text-xs text-[#B83737]">{cloudAuthError}</p>}
                </div>
              )}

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

              {existingLocalAccounts.length >= 0 ? (
                <div className="space-y-2">
                  <p className="text-[11px] font-semibold text-[#5A6B7C]">
                    Connexion téléphone + PIN (compte centralisé ou ancienne boutique locale) :
                  </p>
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
                        value={pin}
                        onChange={(e) => {
                          setPin(e.target.value);
                          if (authError) setAuthError(null);
                        }}
                        placeholder="Votre code PIN (4 à 12 chiffres)"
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
  
                  <button
                    type="submit"
                    disabled={isPending}
                    className="w-full py-3 min-h-[48px] text-sm font-semibold text-white bg-[#0B1F33] hover:bg-[#1E4163] disabled:opacity-60 rounded-xl transition-colors inline-flex items-center justify-center gap-2"
                  >
                    {isPendingKey('local-login') ? (
                      <>
                        <ValidationSpinner size="sm" />
                        <span>Vérification du code PIN…</span>
                      </>
                    ) : (
                      <>
                        <ShieldCheck className="w-4 h-4" />
                        <span>Se connecter</span>
                      </>
                    )}
                  </button>
                </form>
                </div>
              ) : (
                <p className="rounded-lg border border-[#DCE4ED] bg-[#F8FAFC] px-3 py-2 text-xs text-[#5A6B7C]">
                  Aucune ancienne boutique locale détectée. Utilisez la connexion Google pour créer ou retrouver une boutique centralisée.
                </p>
              )}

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

          {/* CRÉER MON COMPTE COMMERÇANT */}
          {viewMode === 'register' && (
            <div className="rounded-xl border border-[#DCE4ED] bg-white shadow-xs p-5 sm:p-7 space-y-5">
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-[#1D5CA4]">
                  Inscription en ligne sécurisée
                </p>
                <h1 className="text-xl font-display font-bold text-[#0B1F33]">
                  Créer ma boutique
                </h1>
                <p className="text-xs text-[#5A6B7C] leading-relaxed">
                  Connectez-vous avec Google ou vérifiez votre numéro par SMS et définissez un PIN. La boutique sera enregistrée sur le serveur et restera en attente de validation administrative.
                </p>
              </div>

              <div className="space-y-2">
                {cloudUserEmail ? (
                  <p className="rounded-lg border border-[#A7D9C0] bg-[#ECFDF5] px-3 py-2 text-xs text-[#166534]">
                    Compte Google connecté : <strong>{cloudUserEmail}</strong>
                  </p>
                ) : (
                  <button type="button" onClick={() => void handleGoogleSignIn()} disabled={googleSignInBusy || cloudAuthBusy}
                    className="w-full min-h-[48px] rounded-xl border border-[#D4DFE9] bg-white text-sm font-semibold text-[#17324D] hover:bg-[#F8FAFC] disabled:opacity-60">
                    {googleSignInBusy || cloudAuthBusy ? 'Connexion Google…' : 'Se connecter avec Google'}
                  </button>
                )}
                {cloudAuthError && <p role="alert" className="text-xs text-[#B83737]">{cloudAuthError}</p>}
              </div>

              <div className="rounded-xl border border-[#DCE4ED] bg-[#F8FAFC] p-4 space-y-3">
                <div className="text-xs font-semibold text-[#0B1F33]">Autre méthode : numéro de téléphone + PIN</div>
                {phoneAuthVerified ? (
                  <p className="rounded-lg border border-[#A7D9C0] bg-[#ECFDF5] px-3 py-2 text-xs text-[#166534]">
                    Numéro vérifié. Votre compte téléphone est authentifié.
                  </p>
                ) : (
                  <>
                    <p className="text-[11px] text-[#5A6B7C]">Un code SMS Firebase confirme que vous possédez ce numéro. Le PIN est ensuite haché côté serveur ; il n’est jamais stocké en clair. La connexion Google confirme automatiquement l’adresse Google ; aucun code e-mail séparé n’est envoyé dans ce parcours.</p>
                    {!phoneOtpRequested ? (
                      <button type="button" onClick={() => void handleRequestPhoneOtp()} disabled={phoneAuthBusy || phoneRaw.trim().length < 6}
                        className="w-full min-h-[44px] rounded-xl border border-[#1D5CA4] bg-white text-xs font-semibold text-[#1D5CA4] disabled:opacity-50">
                        {phoneAuthBusy ? 'Envoi du SMS…' : 'Recevoir un code de vérification SMS'}
                      </button>
                    ) : (
                      <div className="space-y-3">
                        <label className="block text-xs font-semibold text-[#0F2336]">Code reçu par SMS</label>
                        <input type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={phoneOtpCode}
                          onChange={(e) => setPhoneOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                          placeholder="6 chiffres" className="w-full px-3 py-2.5 min-h-[44px] rounded-xl border border-[#D4DFE9] bg-white font-mono tracking-widest" />
                        <label className="block text-xs font-semibold text-[#0F2336]">Créer un PIN (6 à 12 chiffres)</label>
                        <input type="password" inputMode="numeric" autoComplete="new-password" maxLength={12} value={phonePin}
                          onChange={(e) => setPhonePin(e.target.value.replace(/\D/g, '').slice(0, 12))}
                          placeholder="Votre PIN personnel" className="w-full px-3 py-2.5 min-h-[44px] rounded-xl border border-[#D4DFE9] bg-white font-mono tracking-widest" />
                        <label className="block text-xs font-semibold text-[#0F2336]">Confirmer le PIN</label>
                        <input type="password" inputMode="numeric" autoComplete="new-password" maxLength={12} value={phonePinConfirm}
                          onChange={(e) => setPhonePinConfirm(e.target.value.replace(/\D/g, '').slice(0, 12))}
                          placeholder="Répétez le PIN" className="w-full px-3 py-2.5 min-h-[44px] rounded-xl border border-[#D4DFE9] bg-white font-mono tracking-widest" />
                        <button type="button" onClick={() => void handleConfirmPhoneOtp()} disabled={phoneAuthBusy || (!phoneOtpAutoVerified && phoneOtpCode.length !== 6) || phonePin.length < 6 || phonePin !== phonePinConfirm}
                          className="w-full min-h-[46px] rounded-xl bg-[#0B1F33] text-white text-xs font-semibold disabled:opacity-50">
                          {phoneAuthBusy ? 'Vérification…' : 'Vérifier le SMS et sécuriser mon compte'}
                        </button>
                        <button type="button" onClick={() => { resetMerchantPhoneAuthFlow(); setPhoneOtpRequested(false); setPhoneOtpAutoVerified(false); setPhoneOtpCode(''); }}
                          className="w-full text-[11px] text-[#1D5CA4] underline">Changer de numéro / renvoyer un code</button>
                      </div>
                    )}
                    <div id="boutika-phone-recaptcha" className="min-h-[1px]" />
                  </>
                )}
              </div>

              <form onSubmit={(e) => void handleRegisterSubmit(e)} className="space-y-4">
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
                      className="flex-1 min-w-0 px-3.5 py-2.5 min-h-[46px] text-sm font-mono rounded-xl border border-[#D4DFE9] bg-white text-[#0F2336] focus:outline-none focus:ring-2 focus:ring-[#1D5CA4]"
                    />
                  </div>
                </div>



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
                                  ? `Gratuit · ${plan.durationDays} jours`
                                  : `${formatFCFA(plan.priceFCFA)} / ${plan.durationDays} j`}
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
                    className="rounded-xl border border-[#EFC2C2] bg-[#FDF1F1] px-3.5 py-2.5 text-xs text-[#B83737] font-medium leading-relaxed"
                  >
                    {authError}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={isPending}
                  className="w-full py-3 min-h-[48px] text-sm font-semibold text-white bg-[#16794B] hover:bg-[#12623D] disabled:opacity-60 rounded-xl transition-colors inline-flex items-center justify-center gap-2"
                >
                  {isPendingKey('local-register') ? (
                    <>
                      <ValidationSpinner size="sm" />
                      <span>Création de votre boutique…</span>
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
                  J’ai déjà une boutique sur cet appareil → Se connecter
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
                  votre boutique directement depuis un autre téléphone, sans compte Google.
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
                      Numéro de téléphone local à associer *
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
                        minLength={4}
                        maxLength={12}
                        value={restorePin}
                        onChange={(e) => setRestorePin(e.target.value)}
                        placeholder="4 à 12 chiffres"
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
                        minLength={4}
                        maxLength={12}
                        value={restorePinConfirm}
                        onChange={(e) => setRestorePinConfirm(e.target.value)}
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
                  Rattachez un numéro de téléphone et un code PIN personnel à une ancienne boutique
                  présente sur cet appareil sans supprimer vos produits, ventes ni historique.
                </p>
              </div>

              <TrustCallout tone="warning" icon={<AlertTriangle className="w-4 h-4 shrink-0" />}>
                <p className="text-xs leading-relaxed">
                  Par sécurité, aucun compte existant n’est rattaché automatiquement sur simple
                  saisie d’un numéro. Si votre ancienne boutique se trouvait uniquement dans le
                  Cloud, utilisez l’onglet <strong>Restaurer ma boutique</strong> avec votre
                  sauvegarde chiffrée (<strong>.boutika</strong>).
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
                      Nouveau numéro de téléphone local *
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
                        minLength={4}
                        maxLength={12}
                        value={migPin}
                        onChange={(e) => setMigPin(e.target.value)}
                        placeholder="4 à 12 chiffres"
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
                        minLength={4}
                        maxLength={12}
                        value={migPinConfirm}
                        onChange={(e) => setMigPinConfirm(e.target.value)}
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
                      ce numéro et ce code PIN personnel local.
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
