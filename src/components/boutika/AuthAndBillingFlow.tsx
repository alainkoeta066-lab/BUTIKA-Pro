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
  Mail,
  MessageSquare,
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
  MIN_EMAIL_PASSWORD_LENGTH,
  requestPasswordResetCloud,
  resendVerificationEmailCloud,
  signInWithEmailPasswordCloud,
  signUpWithEmailPasswordCloud,
  verifyFirebaseTokenWithCentralServer,
} from '../../services/emailPasswordAuth';
import {
  clearMerchantRecaptcha,
  isPhoneSmsAuthEnabled,
  MAX_MERCHANT_PIN_LENGTH,
  MIN_MERCHANT_PIN_LENGTH,
  PHONE_SMS_COMING_SOON_MESSAGE,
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
  method: 'google' | 'email' | 'phone';
  user: User;
  uid: string;
  label: string;
  emailVerified?: boolean;
  phoneE164?: string;
}

interface Props {
  initialStep: 'auth' | 'onboarding';
  initialAuthMode: 'register' | 'login';
  initialPlanId: PlanId;
  plans: SubscriptionPlan[];
  initialBoutique: BoutiqueProfile;
  cloudUserEmail?: string | null;
  cloudUserEmailVerified?: boolean;
  cloudUserAuthMethod?: 'google' | 'email' | 'phone' | null;
  cloudUserName?: string | null;
  cloudUserPhone?: string | null;
  hasCloudBoutique?: boolean;
  cloudBoutiqueLoading?: boolean;
  cloudBoutiqueError?: string | null;
  onRetryCloudLookup?: () => void;
  cloudAuthBusy?: boolean;
  onBackToPublic: () => void;
  onGoogleAuthenticated?: (user: User, context?: string) => void | Promise<void>;
  onEmailAuthenticated?: (user: User, context?: string) => void | Promise<void>;
  onPhonePinAuthenticated?: (user: User, phoneE164: string) => void | Promise<void>;
  onCompleteOnboarding: (params: {
    planId: PlanId;
    provider: 'Orange Money' | 'Moov Money' | 'Agrégateur UEMOA';
    boutique: BoutiqueProfile;
    verifiedUser?: User;
    authMethod?: 'google' | 'email' | 'phone';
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
  cloudUserEmailVerified = false,
  cloudUserAuthMethod = null,
  cloudUserName,
  cloudUserPhone,
  hasCloudBoutique,
  cloudBoutiqueLoading,
  cloudBoutiqueError,
  onRetryCloudLookup,
  cloudAuthBusy = false,
  onBackToPublic,
  onGoogleAuthenticated,
  onEmailAuthenticated,
  onCompleteOnboarding,
  onRestoreLocalAccountFromBackup,
  onDirectShopReceived,
  onListLegacyShops,
  onMigrateLegacyBoutique,
}) => {
  const [viewMode, setViewMode] = useState<AuthViewMode>(() =>
    initialStep === 'onboarding' || initialAuthMode === 'register' ? 'register' : 'login',
  );
  const smsEnabled = isPhoneSmsAuthEnabled();

  // Feedback global
  const [authError, setAuthError] = useState<string | null>(null);
  const [authSuccess, setAuthSuccess] = useState<string | null>(null);

  // Email / Password states
  const [emailInput, setEmailInput] = useState(cloudUserEmail || '');
  const [passwordInput, setPasswordInput] = useState('');
  const [passwordConfirmInput, setPasswordConfirmInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showPasswordConfirm, setShowPasswordConfirm] = useState(false);
  const [forgotPasswordMode, setForgotPasswordMode] = useState(false);
  const [resetEmailSentTo, setResetEmailSentTo] = useState<string | null>(null);
  const [resendBusy, setResendBusy] = useState(false);
  const [resendFeedback, setResendFeedback] = useState<string | null>(null);

  // Google Auth states
  const [googleAuthLoading, setGoogleAuthLoading] = useState(false);
  const [googleError, setGoogleError] = useState<string | null>(null);
  const [googleSuccess, setGoogleSuccess] = useState<string | null>(null);
  const [verifiedIdentity, setVerifiedIdentity] = useState<VerifiedIdentityState | null>(null);

  // Register extra fields (boutique profile)
  const [countryDialCode, setCountryDialCode] = useState('+226');
  const [phoneRaw, setPhoneRaw] = useState('');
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
    setResetEmailSentTo(null);
    setResendFeedback(null);
    setRestoreError(null);
    setMigError(null);
  };

  const switchMode = (next: AuthViewMode) => {
    clearFeedback();
    setPasswordInput('');
    setPasswordConfirmInput('');
    setForgotPasswordMode(false);
    setViewMode(next);
  };

  const verifyAndFinalizeIdentity = async (params: {
    user: User;
    method: 'google' | 'email';
    label: string;
    context: 'login' | 'register';
    verificationEmailSent?: boolean;
  }): Promise<boolean> => {
    const idToken =
      typeof params.user.getIdToken === 'function' ? await params.user.getIdToken(true) : '';
    const serverCheck = await verifyFirebaseTokenWithCentralServer({
      idToken,
      expectedUid: params.user.uid,
      expectedProvider: params.method === 'google' ? 'google.com' : 'password',
      expectedEmail: params.user.email || undefined,
      ...(params.method === 'google' ? { requireEmailVerified: true } : {}),
    });
    if (serverCheck.ok === false) {
      if (params.method === 'google') {
        setGoogleError(serverCheck.error);
      } else {
        setAuthError(serverCheck.error);
      }
      return false;
    }

    setVerifiedIdentity({
      method: params.method,
      user: params.user,
      uid: params.user.uid,
      label: params.label,
      emailVerified: serverCheck.emailVerified,
    });
    if (params.user.displayName && !ownerName.trim()) {
      setOwnerName(params.user.displayName);
    }

    if (params.method === 'google') {
      setGoogleSuccess(
        `Double vérification réussie (${params.label}) : 1. Compte Google vérifié par Firebase · 2. Jeton validé par le serveur central.`,
      );
      if (onGoogleAuthenticated) {
        await onGoogleAuthenticated(params.user, params.context);
      }
    } else {
      const verifyHint = serverCheck.emailVerified
        ? 'Adresse e-mail confirmée.'
        : params.verificationEmailSent
          ? 'Un lien de confirmation vient d’être envoyé à votre adresse e-mail.'
          : 'Pensez à confirmer votre adresse e-mail pour activer la synchronisation Cloud complète.';
      setAuthSuccess(`Identité validée par le serveur central (${params.label}). ${verifyHint}`);
      if (onEmailAuthenticated) {
        await onEmailAuthenticated(params.user, params.context);
      }
    }
    return true;
  };

  const handleGoogleSignIn = async (context: 'login' | 'register') => {
    if (googleAuthLoading || cloudAuthBusy || isPending) return;
    setGoogleAuthLoading(true);
    clearFeedback();
    try {
      const user = await signInWithGoogleCloud();
      const label = user.email || user.displayName || 'Compte Google vérifié';
      await verifyAndFinalizeIdentity({
        user,
        method: 'google',
        label,
        context,
      });
    } catch (err: unknown) {
      setGoogleError(
        formatAuthErrorFr(err) ||
          (err instanceof Error ? err.message : 'Erreur lors de la connexion Google.'),
      );
    } finally {
      setGoogleAuthLoading(false);
    }
  };

  const handleEmailLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isPending || googleAuthLoading) return;
    clearFeedback();

    await runWithMinDelay('email-login', async () => {
      try {
        const res = await signInWithEmailPasswordCloud({
          email: emailInput,
          password: passwordInput,
        });
        const ok = await verifyAndFinalizeIdentity({
          user: res.user,
          method: 'email',
          label: res.email,
          context: 'login',
        });
        if (ok) {
          setPasswordInput('');
        }
      } catch (err: unknown) {
        setAuthError(formatAuthErrorFr(err));
      }
    });
  };

  const handleEmailSignupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isPending || googleAuthLoading) return;
    clearFeedback();

    await runWithMinDelay('email-signup', async () => {
      try {
        const res = await signUpWithEmailPasswordCloud({
          email: emailInput,
          password: passwordInput,
          passwordConfirm: passwordConfirmInput,
        });
        const ok = await verifyAndFinalizeIdentity({
          user: res.user,
          method: 'email',
          label: res.email,
          context: 'register',
          verificationEmailSent: res.verificationEmailSent,
        });
        if (ok) {
          setPasswordInput('');
          setPasswordConfirmInput('');
        }
      } catch (err: unknown) {
        setAuthError(formatAuthErrorFr(err));
      }
    });
  };

  const handleForgotPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isPending) return;
    clearFeedback();

    await runWithMinDelay('password-reset', async () => {
      try {
        const res = await requestPasswordResetCloud(emailInput);
        setResetEmailSentTo(res.email);
        setAuthSuccess(
          `Si un compte existe pour ${res.email}, un lien de réinitialisation vient d’être envoyé par Firebase.`,
        );
      } catch (err: unknown) {
        setAuthError(formatAuthErrorFr(err));
      }
    });
  };

  const handleResendVerificationEmail = async () => {
    if (resendBusy) return;
    setResendBusy(true);
    setResendFeedback(null);
    setAuthError(null);
    try {
      const sent = await resendVerificationEmailCloud(verifiedIdentity?.user ?? null);
      if (sent) {
        setResendFeedback('Lien de confirmation renvoyé. Vérifiez votre boîte de réception et vos courriers indésirables.');
      } else {
        setResendFeedback('Votre adresse e-mail est déjà vérifiée.');
      }
    } catch (err: unknown) {
      setAuthError(formatAuthErrorFr(err));
    } finally {
      setResendBusy(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isPending) return;
    clearFeedback();

    const hasExternalVerifiedSession =
      Boolean(verifiedIdentity) || Boolean(cloudUserEmail) || Boolean(cloudUserPhone);
    if (!hasExternalVerifiedSession) {
      setAuthError(
        'Connectez-vous d’abord avec Google ou créez votre compte avec une adresse e-mail et un mot de passe.',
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
        : cloudUserPhone || phoneRaw.trim() || '+226 00 00 00 00';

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
          authMethod:
            verifiedIdentity?.method ??
            cloudUserAuthMethod ??
            (cloudUserPhone ? 'phone' : 'email'),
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

  const activeVerifiedLabel =
    verifiedIdentity?.label || cloudUserEmail || cloudUserPhone || null;
  const activeEmailVerified =
    verifiedIdentity?.emailVerified ?? cloudUserEmailVerified;

  const renderGoogleButton = (context: 'login' | 'register') => (
    <div className="space-y-2.5">
      <button
        type="button"
        onClick={() => void handleGoogleSignIn(context)}
        disabled={googleAuthLoading || cloudAuthBusy || isPending}
        className="w-full py-3 px-4 min-h-[48px] rounded-xl border border-[#C9A44B]/70 bg-white hover:bg-[#FFFDF5] text-sm font-semibold text-[#0B1F33] shadow-xs flex items-center justify-center gap-2.5 transition-colors disabled:opacity-60"
      >
        {googleAuthLoading || cloudAuthBusy ? (
          <>
            <ValidationSpinner size="sm" />
            <span>Connexion Google en cours…</span>
          </>
        ) : (
          <>
            <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.66-5.17 3.66-9.17z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.95H1.2v3.14C3.21 21.36 7.31 24 12 24z"
              />
              <path
                fill="#FBBC05"
                d="M5.28 14.25c-.25-.72-.38-1.49-.38-2.25s.13-1.53.38-2.25V6.61H1.2C.44 8.15 0 9.89 0 12s.44 3.85 1.2 5.39l4.08-3.14z"
              />
              <path
                fill="#EA4335"
                d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.21 2.64 1.2 6.61l4.08 3.14c.95-2.84 3.6-4.95 6.72-4.95z"
              />
            </svg>
            <span>Continuer avec Google</span>
          </>
        )}
      </button>

      {googleError && (
        <div
          role="alert"
          className="rounded-xl border border-[#EFC2C2] bg-[#FDF1F1] px-3.5 py-2.5 text-xs text-[#B83737] font-medium leading-relaxed flex items-start gap-2"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{googleError}</span>
        </div>
      )}

      {googleSuccess && !googleError && (
        <div className="rounded-xl border border-[#A7D9C0] bg-[#ECFDF5] px-3.5 py-2.5 text-xs text-[#15803D] font-medium flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{googleSuccess}</span>
        </div>
      )}
    </div>
  );

  const renderOrSeparator = () => (
    <div className="relative flex items-center justify-center py-0.5">
      <div className="border-t border-[#DCE4ED] w-full" />
      <span className="bg-white px-3 text-[11px] font-bold tracking-wider text-[#5A6B7C] uppercase whitespace-nowrap">
        OU
      </span>
      <div className="border-t border-[#DCE4ED] w-full" />
    </div>
  );

  const renderDisabledSmsOption = (label: string) => (
    <div className="space-y-1.5">
      <button
        type="button"
        disabled
        aria-disabled="true"
        data-testid="sms-auth-disabled-button"
        title={PHONE_SMS_COMING_SOON_MESSAGE}
        className="w-full py-2.5 px-3.5 min-h-[46px] rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] text-[#64748B] text-xs font-semibold flex items-center justify-between gap-2 cursor-not-allowed opacity-85"
      >
        <span className="inline-flex items-center gap-2 min-w-0 text-left">
          <MessageSquare className="w-4 h-4 shrink-0 text-[#94A3B8]" />
          <span className="truncate">{label}</span>
        </span>
        <span className="shrink-0 px-2 py-0.5 rounded-md bg-[#0B1F33] text-[#DFBE6D] text-[10px] font-bold whitespace-nowrap">
          Bientôt disponible
        </span>
      </button>
      {!smsEnabled && (
        <p className="text-[11px] text-[#64748B] text-center leading-snug">
          L’authentification par SMS sera activée prochainement. Aucun SMS n’est envoyé pour le moment.
        </p>
      )}
    </div>
  );

  const renderVerifiedBanner = () =>
    activeVerifiedLabel ? (
      <div className="rounded-xl border border-[#A7D9C0] bg-[#ECFDF5] p-3.5 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-full bg-[#0B1F33] text-[#DFBE6D] flex items-center justify-center font-bold text-xs shrink-0">
              {activeVerifiedLabel[0].toUpperCase()}
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[#15803D]">
                Identité Firebase validée par le serveur
              </p>
              <p className="text-[11px] font-mono text-[#0B1F33] truncate">
                {activeVerifiedLabel}
              </p>
            </div>
          </div>
          <CheckCircle2 className="w-5 h-5 text-[#15803D] shrink-0" />
        </div>
        {cloudUserEmail && !activeEmailVerified && (
          <div className="pt-2 border-t border-[#A7D9C0]/70 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#0F2336]">
            <span>
              Vérifiez votre boîte e-mail pour activer la synchronisation Cloud complète.
            </span>
            <button
              type="button"
              onClick={() => void handleResendVerificationEmail()}
              disabled={resendBusy}
              className="font-semibold text-[#0B1F33] underline hover:text-[#1D5CA4] disabled:opacity-60"
            >
              {resendBusy ? 'Envoi…' : 'Renvoyer le lien'}
            </button>
          </div>
        )}
        {resendFeedback && (
          <p className="text-[11px] font-medium text-[#15803D]">{resendFeedback}</p>
        )}
      </div>
    ) : null;

  return (
    <div className="min-h-screen bg-[#0B1F33] text-[#0F2336] flex flex-col">
      <div id="boutika-phone-recaptcha" />
      <header className="bg-[#0B1F33] border-b border-white/10 sticky top-0 z-20">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onBackToPublic}
            className="inline-flex items-center gap-2 text-xs font-semibold text-white/85 hover:text-[#DFBE6D] min-h-[44px]"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            <span>Accueil</span>
          </button>
          <BoutikaLogo dark />
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#DFBE6D]">
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">Authentification sécurisée</span>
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
            <div className="rounded-2xl border border-[#DFBE6D]/30 bg-white shadow-lg p-5 sm:p-7 space-y-5">
              <div className="text-center space-y-2">
                <div className="flex justify-center">
                  <BoutiqueEmblem preset="midnight-seal" size="md" />
                </div>
                <h1 className="text-xl font-display font-bold text-[#0B1F33]">
                  Connexion à BOUTIKA-Pro
                </h1>
                <p className="text-xs text-[#5A6B7C] leading-relaxed">
                  Connectez-vous avec Google ou votre adresse e-mail et mot de passe. Connexion Internet requise.
                </p>
              </div>

              {renderGoogleButton('login')}

              {renderOrSeparator()}

              {forgotPasswordMode ? (
                <form
                  onSubmit={(e) => void handleForgotPasswordSubmit(e)}
                  className="space-y-4"
                >
                  <div className="rounded-xl border border-[#D4DFE9] bg-[#F8FAFC] p-3.5 text-xs text-[#0F2336] leading-relaxed">
                    Saisissez l’adresse e-mail associée à votre compte. Firebase vous enverra un lien officiel pour choisir un nouveau mot de passe.
                  </div>

                  <div>
                    <label
                      htmlFor="boutika-reset-email"
                      className="block text-xs font-semibold text-[#0F2336] mb-1.5"
                    >
                      Adresse e-mail *
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-[#5A6B7C] absolute left-3 top-3.5" />
                      <input
                        id="boutika-reset-email"
                        type="email"
                        inputMode="email"
                        autoComplete="email"
                        required
                        value={emailInput}
                        onChange={(e) => {
                          setEmailInput(e.target.value);
                          if (authError) setAuthError(null);
                        }}
                        placeholder="ex. commercant@exemple.com"
                        className="w-full pl-9 pr-3.5 py-2.5 min-h-[46px] text-sm rounded-xl border border-[#D4DFE9] bg-white text-[#0F2336] focus:outline-none focus:ring-2 focus:ring-[#C9A44B]"
                      />
                    </div>
                  </div>

                  {authError && (
                    <div
                      role="alert"
                      className="rounded-xl border border-[#EFC2C2] bg-[#FDF1F1] px-3.5 py-2.5 text-xs text-[#B83737] font-medium leading-relaxed flex items-start gap-2"
                    >
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{authError}</span>
                    </div>
                  )}

                  {resetEmailSentTo && authSuccess && (
                    <div className="rounded-xl border border-[#A7D9C0] bg-[#ECFDF5] px-3.5 py-2.5 text-xs text-[#15803D] font-medium flex items-start gap-2">
                      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{authSuccess}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={isPending}
                    className="w-full py-3 min-h-[48px] text-sm font-semibold text-[#0B1F33] bg-[#DFBE6D] hover:bg-[#C9A44B] disabled:opacity-60 rounded-xl transition-colors inline-flex items-center justify-center gap-2"
                  >
                    {isPendingKey('password-reset') ? (
                      <>
                        <ValidationSpinner size="sm" />
                        <span>Envoi du lien de réinitialisation…</span>
                      </>
                    ) : (
                      <span>Envoyer le lien de réinitialisation</span>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setForgotPasswordMode(false);
                      setAuthError(null);
                      setAuthSuccess(null);
                      setResetEmailSentTo(null);
                    }}
                    className="w-full text-xs font-semibold text-[#0B1F33] hover:underline min-h-[38px]"
                  >
                    ← Retour à la connexion
                  </button>
                </form>
              ) : (
                <form
                  onSubmit={(e) => void handleEmailLoginSubmit(e)}
                  className="space-y-4"
                >
                  <div>
                    <label
                      htmlFor="boutika-login-email"
                      className="block text-xs font-semibold text-[#0F2336] mb-1.5"
                    >
                      Adresse e-mail *
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-[#5A6B7C] absolute left-3 top-3.5" />
                      <input
                        id="boutika-login-email"
                        type="email"
                        inputMode="email"
                        autoComplete="email"
                        required
                        value={emailInput}
                        onChange={(e) => {
                          setEmailInput(e.target.value);
                          if (authError) setAuthError(null);
                        }}
                        placeholder="ex. commercant@exemple.com"
                        className="w-full pl-9 pr-3.5 py-2.5 min-h-[46px] text-sm rounded-xl border border-[#D4DFE9] bg-white text-[#0F2336] focus:outline-none focus:ring-2 focus:ring-[#C9A44B]"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <label
                        htmlFor="boutika-login-password"
                        className="block text-xs font-semibold text-[#0F2336]"
                      >
                        Mot de passe *
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          clearFeedback();
                          setForgotPasswordMode(true);
                        }}
                        className="text-xs font-semibold text-[#0B1F33] hover:text-[#C9A44B] hover:underline"
                      >
                        Mot de passe oublié ?
                      </button>
                    </div>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-[#5A6B7C] absolute left-3 top-3.5" />
                      <input
                        id="boutika-login-password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="current-password"
                        required
                        value={passwordInput}
                        onChange={(e) => {
                          setPasswordInput(e.target.value);
                          if (authError) setAuthError(null);
                        }}
                        placeholder="Votre mot de passe"
                        className="w-full pl-9 pr-12 py-2.5 min-h-[46px] text-sm rounded-xl border border-[#D4DFE9] bg-white text-[#0F2336] focus:outline-none focus:ring-2 focus:ring-[#C9A44B]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                        className="absolute right-1 top-0.5 min-w-[42px] min-h-[42px] flex items-center justify-center text-[#5A6B7C] hover:text-[#0B1F33]"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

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

                  {cloudBoutiqueLoading && (
                    <div className="rounded-xl border border-[#D4DFE9] bg-[#F8FAFC] px-3.5 py-2.5 text-xs text-[#0B1F33] flex items-center gap-2">
                      <ValidationSpinner size="sm" />
                      <span>Recherche de votre boutique sur le serveur…</span>
                    </div>
                  )}

                  {activeVerifiedLabel && !hasCloudBoutique && !cloudBoutiqueLoading && (
                    <div className="rounded-xl border border-[#DFBE6D] bg-[#FFFBEB] px-3.5 py-2.5 text-xs text-[#0B1F33] flex items-center justify-between gap-2">
                      <span>
                        Aucune boutique liée à <strong>{activeVerifiedLabel}</strong>.
                      </span>
                      <button
                        type="button"
                        onClick={() => switchMode('register')}
                        className="shrink-0 font-semibold text-[#0B1F33] underline"
                      >
                        Configurer
                      </button>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={isPending || googleAuthLoading || cloudBoutiqueLoading}
                    className="w-full py-3 min-h-[48px] text-sm font-semibold text-white bg-[#0B1F33] hover:bg-[#17324D] disabled:opacity-60 rounded-xl transition-colors inline-flex items-center justify-center gap-2"
                  >
                    {isPendingKey('email-login') ? (
                      <>
                        <ValidationSpinner size="sm" />
                        <span>Connexion et vérification…</span>
                      </>
                    ) : (
                      <>
                        <ShieldCheck className="w-4 h-4 text-[#DFBE6D]" />
                        <span>Se connecter</span>
                      </>
                    )}
                  </button>
                </form>
              )}

              {renderDisabledSmsOption('Se connecter avec un numéro (SMS)')}

              <div className="pt-4 border-t border-[#DCE4ED] space-y-2.5 text-center">
                <button
                  type="button"
                  onClick={() => switchMode('register')}
                  className="w-full py-2.5 min-h-[44px] text-xs font-semibold text-[#0B1F33] bg-[#FFFBEB] hover:bg-[#FEF3C7] rounded-xl border border-[#DFBE6D]/80 transition-colors inline-flex items-center justify-center gap-2"
                >
                  <UserPlus className="w-4 h-4 text-[#0B1F33]" />
                  <span>Pas encore de compte ? Créer mon compte</span>
                </button>

                <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 pt-1">
                  <button
                    type="button"
                    onClick={() => switchMode('restore')}
                    className="text-xs font-semibold text-[#0B1F33] hover:underline inline-flex items-center gap-1.5 min-h-[36px]"
                  >
                    <Upload className="w-3.5 h-3.5 text-[#C9A44B]" />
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
            <div className="rounded-2xl border border-[#DFBE6D]/30 bg-white shadow-lg p-5 sm:p-7 space-y-5">
              <div className="space-y-1.5">
                <p className="text-xs font-bold tracking-wide text-[#C9A44B] uppercase">
                  Inscription commerçant
                </p>
                <h1 className="text-xl font-display font-bold text-[#0B1F33]">
                  Créer mon compte BOUTIKA-Pro
                </h1>
                <p className="text-xs text-[#5A6B7C] leading-relaxed">
                  {activeVerifiedLabel
                    ? 'Votre identité est validée par le serveur central. Complétez maintenant les informations de votre boutique.'
                    : 'Choisissez votre méthode de création de compte. Une connexion Internet est requise pour valider votre identité.'}
                </p>
              </div>

              {!activeVerifiedLabel ? (
                <>
                  {renderGoogleButton('register')}

                  {renderOrSeparator()}

                  <form
                    onSubmit={(e) => void handleEmailSignupSubmit(e)}
                    className="space-y-3.5"
                  >
                    <div>
                      <label
                        htmlFor="boutika-register-email"
                        className="block text-xs font-semibold text-[#0F2336] mb-1.5"
                      >
                        Adresse e-mail *
                      </label>
                      <div className="relative">
                        <Mail className="w-4 h-4 text-[#5A6B7C] absolute left-3 top-3.5" />
                        <input
                          id="boutika-register-email"
                          type="email"
                          inputMode="email"
                          autoComplete="email"
                          required
                          value={emailInput}
                          onChange={(e) => {
                            setEmailInput(e.target.value);
                            if (authError) setAuthError(null);
                          }}
                          placeholder="ex. commercant@exemple.com"
                          className="w-full pl-9 pr-3.5 py-2.5 min-h-[46px] text-sm rounded-xl border border-[#D4DFE9] bg-white text-[#0F2336] focus:outline-none focus:ring-2 focus:ring-[#C9A44B]"
                        />
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="boutika-register-password"
                        className="block text-xs font-semibold text-[#0F2336] mb-1.5"
                      >
                        Mot de passe *
                      </label>
                      <div className="relative">
                        <Lock className="w-4 h-4 text-[#5A6B7C] absolute left-3 top-3.5" />
                        <input
                          id="boutika-register-password"
                          type={showPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          required
                          minLength={MIN_EMAIL_PASSWORD_LENGTH}
                          value={passwordInput}
                          onChange={(e) => {
                            setPasswordInput(e.target.value);
                            if (authError) setAuthError(null);
                          }}
                          placeholder={`Minimum ${MIN_EMAIL_PASSWORD_LENGTH} caractères`}
                          className="w-full pl-9 pr-12 py-2.5 min-h-[46px] text-sm rounded-xl border border-[#D4DFE9] bg-white text-[#0F2336] focus:outline-none focus:ring-2 focus:ring-[#C9A44B]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((v) => !v)}
                          aria-label={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                          className="absolute right-1 top-0.5 min-w-[42px] min-h-[42px] flex items-center justify-center text-[#5A6B7C] hover:text-[#0B1F33]"
                        >
                          {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="boutika-register-password-confirm"
                        className="block text-xs font-semibold text-[#0F2336] mb-1.5"
                      >
                        Confirmation du mot de passe *
                      </label>
                      <div className="relative">
                        <Lock className="w-4 h-4 text-[#5A6B7C] absolute left-3 top-3.5" />
                        <input
                          id="boutika-register-password-confirm"
                          type={showPasswordConfirm ? 'text' : 'password'}
                          autoComplete="new-password"
                          required
                          minLength={MIN_EMAIL_PASSWORD_LENGTH}
                          value={passwordConfirmInput}
                          onChange={(e) => {
                            setPasswordConfirmInput(e.target.value);
                            if (authError) setAuthError(null);
                          }}
                          placeholder="Retapez votre mot de passe"
                          className="w-full pl-9 pr-12 py-2.5 min-h-[46px] text-sm rounded-xl border border-[#D4DFE9] bg-white text-[#0F2336] focus:outline-none focus:ring-2 focus:ring-[#C9A44B]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPasswordConfirm((v) => !v)}
                          aria-label={
                            showPasswordConfirm
                              ? 'Masquer la confirmation du mot de passe'
                              : 'Afficher la confirmation du mot de passe'
                          }
                          className="absolute right-1 top-0.5 min-w-[42px] min-h-[42px] flex items-center justify-center text-[#5A6B7C] hover:text-[#0B1F33]"
                        >
                          {showPasswordConfirm ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>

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
                      disabled={isPending || googleAuthLoading}
                      className="w-full py-3 min-h-[48px] text-sm font-bold text-[#0B1F33] bg-[#DFBE6D] hover:bg-[#C9A44B] disabled:opacity-60 rounded-xl transition-colors inline-flex items-center justify-center gap-2"
                    >
                      {isPendingKey('email-signup') ? (
                        <>
                          <ValidationSpinner size="sm" />
                          <span>Création du compte et vérification…</span>
                        </>
                      ) : (
                        <>
                          <UserPlus className="w-4 h-4" />
                          <span>Créer mon compte</span>
                        </>
                      )}
                    </button>
                  </form>

                  {renderDisabledSmsOption("S'inscrire avec un numéro de téléphone (SMS)")}
                </>
              ) : (
                <>
                  {renderVerifiedBanner()}

                  <TrustCallout tone="info" icon={<Info className="w-4 h-4 shrink-0" />}>
                    <p className="text-xs leading-relaxed">
                      Aucune boutique n’est confirmée sans validation finale de votre session et enregistrement par le serveur central.
                    </p>
                  </TrustCallout>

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
                        className="w-full px-3.5 py-2.5 min-h-[46px] text-sm rounded-xl border border-[#D4DFE9] bg-white text-[#0F2336] focus:outline-none focus:ring-2 focus:ring-[#C9A44B]"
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
                          className="w-full px-3.5 py-2.5 min-h-[46px] text-sm rounded-xl border border-[#D4DFE9] bg-white text-[#0F2336] focus:outline-none focus:ring-2 focus:ring-[#C9A44B]"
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
                          className="w-full px-3.5 py-2.5 min-h-[46px] text-sm rounded-xl border border-[#D4DFE9] bg-white text-[#0F2336] focus:outline-none focus:ring-2 focus:ring-[#C9A44B]"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-[#0F2336] mb-1.5">
                        Numéro de téléphone de contact (facultatif)
                      </label>
                      <div className="flex gap-2">
                        <select
                          aria-label="Indicatif du pays"
                          value={countryDialCode}
                          onChange={(e) => setCountryDialCode(e.target.value)}
                          className="w-28 shrink-0 px-2.5 py-2.5 min-h-[46px] text-sm font-mono rounded-xl border border-[#D4DFE9] bg-white text-[#0F2336] focus:outline-none focus:ring-2 focus:ring-[#C9A44B]"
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
                            value={phoneRaw}
                            onChange={(e) => setPhoneRaw(e.target.value)}
                            placeholder="Ex. 70 12 34 56"
                            className="w-full pl-9 pr-3 py-2.5 min-h-[46px] text-sm font-mono rounded-xl border border-[#D4DFE9] bg-white text-[#0F2336] focus:outline-none focus:ring-2 focus:ring-[#C9A44B]"
                          />
                        </div>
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
                          className="w-full px-3.5 py-2.5 min-h-[44px] text-sm rounded-xl border border-[#DCE4ED] bg-white text-[#0F2336] focus:outline-none focus:ring-2 focus:ring-[#C9A44B]"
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
                          className="w-full px-3.5 py-2.5 min-h-[44px] text-sm rounded-xl border border-[#DCE4ED] bg-white text-[#0F2336] focus:outline-none focus:ring-2 focus:ring-[#C9A44B]"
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
                                      ? 'border-[#C9A44B] bg-[#FFFBEB] text-[#0B1F33]'
                                      : 'border-[#DCE4ED] bg-white text-[#5A6B7C] hover:border-[#C9A44B]'
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="font-semibold text-[#0B1F33]">{plan.name}</span>
                                    {active && <Check className="w-3.5 h-3.5 text-[#C9A44B] shrink-0" />}
                                  </div>
                                  <p className="font-mono text-[11px] mt-0.5 text-[#0B1F33]">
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
                      disabled={isPending}
                      className="w-full py-3 min-h-[48px] text-sm font-semibold text-white bg-[#0B1F33] hover:bg-[#17324D] disabled:opacity-60 rounded-xl transition-colors inline-flex items-center justify-center gap-2"
                    >
                      {isPendingKey('cloud-register') ? (
                        <>
                          <ValidationSpinner size="sm" />
                          <span>Enregistrement sur le serveur central…</span>
                        </>
                      ) : (
                        <>
                          <Store className="w-4 h-4 text-[#DFBE6D]" />
                          <span>Créer ma boutique</span>
                        </>
                      )}
                    </button>
                  </form>
                </>
              )}

              <div className="pt-4 border-t border-[#DCE4ED] text-center">
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className="text-xs font-semibold text-[#0B1F33] hover:text-[#C9A44B] hover:underline min-h-[38px]"
                >
                  Vous avez déjà un compte ? Se connecter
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
