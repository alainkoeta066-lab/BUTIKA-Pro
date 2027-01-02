import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowLeftRight,
  Camera,
  CheckCircle2,
  Eye,
  EyeOff,
  FileKey2,
  KeyRound,
  Lock,
  MessageCircle,
  Phone,
  RefreshCw,
  ShieldCheck,
  Store,
  Upload,
  UserPlus,
  Users,
} from 'lucide-react';
import { formatFCFA } from '../../data/boutikaSeed';
import type {
  BoutiqueProfile,
  PaymentMethodBF,
  PlanId,
  SubscriptionPlan,
} from '../../types/boutika';
import { BoutikaLogo, BoutiqueEmblem } from './BoutikaLogo';
import { useDelayedValidation } from '../../hooks/useDelayedValidation';
import { ValidationSpinner } from './ValidationSpinner';
import {
  PHONE_COUNTRY_OPTIONS,
  normalizePhoneWithCountry,
} from '../../utils/phoneCountry';
import type { LegacyShopSummary } from '../../services/localMerchantAuth';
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
import { processProfilePhotoFile } from '../../utils/profilePhoto';
import {
  buildOwnerWhatsAppUrl,
  LIFETIME_PRICE_FCFA,
  OFFICIAL_OWNER_PHONE_E164,
} from '../../utils/lifetimeLicensePublicKey';
import { getNewYearPromoSnapshot } from '../../utils/newYearPromo';

export {
  clearPendingGoogleAuthDraft,
  loadPendingGoogleAuthDraft,
  PENDING_GOOGLE_AUTH_DRAFT_KEY,
  type LocalPhoneAccountSummary,
  type PendingGoogleAuthDraft,
};

export interface AuthAndBillingFlowProps {
  initialStep: 'auth' | 'onboarding';
  initialAuthMode: 'register' | 'login';
  initialPlanId: PlanId;
  plans: SubscriptionPlan[];
  initialBoutique: BoutiqueProfile;
  onBackToPublic: () => void;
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
    notes?: string;
    photoDataUrl?: string | null;
    acceptedPayments?: PaymentMethodBF[];
    currency?: string;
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

type AuthViewMode = 'register' | 'login' | 'restore' | 'migrate';

const SHOP_CATEGORIES = [
  'Commerce général',
  'Alimentation & Épicerie',
  'Mode, Wax & Couture',
  'Cosmétiques & Beauté',
  'Électronique & Téléphonie',
  'Quincaillerie & Matériaux',
  'Pharmacie & Santé',
  'Restauration & Boissons',
  'Autre activité',
];

export const AuthAndBillingFlow: React.FC<AuthAndBillingFlowProps> = ({
  initialAuthMode,
  initialPlanId,
  plans,
  initialBoutique,
  onBackToPublic,
  existingLocalAccounts = [],
  onCreateLocalPhoneAccount,
  onLoginLocalPhoneAccount,
  onRestoreLocalAccountFromBackup,
  onDirectShopReceived,
  onListLegacyShops,
  onMigrateLegacyBoutique,
}) => {
  const [viewMode, setViewMode] = useState<AuthViewMode>(
    initialAuthMode === 'login' && existingLocalAccounts.length > 0 ? 'login' : initialAuthMode,
  );
  const { isPending, isPendingKey, runWithMinDelay } = useDelayedValidation();

  // Feedback global
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Inscription locale
  const [ownerName, setOwnerName] = useState('');
  const [boutiqueName, setBoutiqueName] = useState('');
  const [countryDialCode, setCountryDialCode] = useState('+226');
  const [phoneRaw, setPhoneRaw] = useState('');
  const [city, setCity] = useState('');
  const [address, setAddress] = useState('');
  const [category, setCategory] = useState('Commerce général');
  const [notes, setNotes] = useState('');
  const [pin, setPin] = useState('');
  const [pinConfirm, setPinConfirm] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [photoDataUrl, setPhotoDataUrl] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const [logoPreset] = useState<BoutiqueProfile['logoPreset']>(
    initialBoutique.logoPreset || 'gold-loom',
  );

  // Connexion locale PIN
  const [loginDialCode, setLoginDialCode] = useState('+226');
  const [loginPhone, setLoginPhone] = useState(
    existingLocalAccounts[0]?.phoneDisplay?.replace(/^\+\d+\s*/, '') ?? '',
  );
  const [loginPin, setLoginPin] = useState('');
  const [showLoginPin, setShowLoginPin] = useState(false);

  // Restauration & Transfert direct
  const [restoreTab, setRestoreTab] = useState<'backup' | 'direct'>('backup');
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [backupFileText, setBackupFileText] = useState<string | null>(null);
  const [backupMeta, setBackupMeta] = useState<{ fileName: string; exportedAt?: string } | null>(
    null,
  );
  const [backupPassword, setBackupPassword] = useState('');
  const [restoreDialCode, setRestoreDialCode] = useState('+226');
  const [restorePhone, setRestorePhone] = useState('');
  const [restorePin, setRestorePin] = useState('');
  const [restorePinConfirm, setRestorePinConfirm] = useState('');

  // Migration ancienne boutique locale (si présente sur l'appareil)
  const [legacyShops, setLegacyShops] = useState<LegacyShopSummary[]>([]);
  const [legacyLoaded, setLegacyLoaded] = useState(false);
  const [selectedLegacyId, setSelectedLegacyId] = useState('');
  const [legacyOwnerConfirm, setLegacyOwnerConfirm] = useState('');
  const [legacyCityConfirm, setLegacyCityConfirm] = useState('');
  const [legacyDialCode, setLegacyDialCode] = useState('+226');
  const [legacyPhone, setLegacyPhone] = useState('');
  const [legacyPin, setLegacyPin] = useState('');
  const [legacyPinConfirm, setLegacyPinConfirm] = useState('');
  const [legacyConfirmed, setLegacyConfirmed] = useState(false);

  const selectedPlanId: PlanId =
    plans.find((p) => p.id === 'decouverte')?.id ?? initialPlanId ?? 'decouverte';

  const whatsappIntroUrl = buildOwnerWhatsAppUrl(
    `Bonjour, je viens de découvrir l’APK BOUTIKA-Pro et je souhaite utiliser l’application (${OFFICIAL_OWNER_PHONE_E164}). Pouvez-vous m’accompagner ?`,
  );

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPhotoError(null);
    try {
      const processed = await processProfilePhotoFile(file);
      if (processed.ok === false) {
        setPhotoError(processed.error);
        return;
      }
      setPhotoDataUrl(processed.dataUrl);
    } catch {
      setPhotoError('Impossible de traiter cette photo.');
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isPending || !onCreateLocalPhoneAccount) return;
    setError(null);
    setSuccess(null);

    const phoneCheck = normalizePhoneWithCountry(phoneRaw, countryDialCode);
    if (phoneCheck.ok === false) {
      setError(phoneCheck.error);
      return;
    }
    if (pin.trim().length < 4) {
      setError('Votre code PIN personnel doit contenir au moins 4 chiffres ou caractères.');
      return;
    }
    if (pin.trim() !== pinConfirm.trim()) {
      setError('Les deux codes PIN ne correspondent pas.');
      return;
    }

    await runWithMinDelay('local-register', async () => {
      const res = await onCreateLocalPhoneAccount({
        phoneRaw,
        countryDialCode,
        pin,
        pinConfirm,
        ownerName: ownerName.trim(),
        boutiqueName: boutiqueName.trim(),
        city: city.trim(),
        address: address.trim() || city.trim(),
        openingHours: '08h00 - 20h00',
        category: category.trim() || 'Commerce général',
        notes: notes.trim(),
        photoDataUrl,
        logoPreset,
        planId: selectedPlanId,
      });
      if (res.ok === false) {
        setError(res.error);
        return;
      }
      setSuccess(
        'Boutique créée localement ! Votre essai gratuit de 48 heures est activé. Ouverture du tableau de bord…',
      );
    });
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isPending || !onLoginLocalPhoneAccount) return;
    setError(null);
    setSuccess(null);

    await runWithMinDelay('local-login', async () => {
      const res = await onLoginLocalPhoneAccount({
        phoneRaw: loginPhone,
        countryDialCode: loginDialCode,
        pin: loginPin,
      });
      if (res.ok === false) {
        setError(res.error);
      }
    });
  };

  const handleQuickProfileSelect = (acc: LocalPhoneAccountSummary) => {
    const cleaned = acc.phoneDisplay.trim();
    const matchedDial =
      PHONE_COUNTRY_OPTIONS.find((opt) => cleaned.startsWith(opt.dialCode))?.dialCode ?? '+226';
    setLoginDialCode(matchedDial);
    setLoginPhone(cleaned.slice(matchedDial.length).replace(/\s+/g, ''));
    setLoginPin('');
    setError(null);
  };

  const handleBackupFilePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    const reader = new FileReader();
    reader.onload = () => {
      const raw = typeof reader.result === 'string' ? reader.result : '';
      const info = inspectBackupFileContent(raw);
      if (info.kind !== 'encrypted-v2') {
        setError('Veuillez choisir un fichier de sauvegarde chiffrée BOUTIKA (.boutika).');
        setBackupFileText(null);
        setBackupMeta(null);
        return;
      }
      setBackupFileText(raw);
      setBackupMeta({ fileName: file.name, exportedAt: undefined });
    };
    reader.readAsText(file);
  };

  const handleRestoreSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isPending || !onRestoreLocalAccountFromBackup || !backupFileText) return;
    setError(null);
    await runWithMinDelay('local-restore', async () => {
      const dec = await decryptEncryptedShopBackup(backupFileText, backupPassword);
      if (dec.ok === false) {
        setError(dec.error);
        return;
      }
      const res = await onRestoreLocalAccountFromBackup({
        bundle: dec.bundle,
        phoneRaw: restorePhone,
        countryDialCode: restoreDialCode,
        pin: restorePin,
        pinConfirm: restorePinConfirm,
      });
      if (res.ok === false) {
        setError(res.error);
      }
    });
  };

  const openLegacyTab = async () => {
    setViewMode('migrate');
    setError(null);
    if (!legacyLoaded && onListLegacyShops) {
      try {
        const list = await onListLegacyShops();
        setLegacyShops(list);
        if (list.length > 0) setSelectedLegacyId(list[0].boutiqueId);
      } catch {
        setLegacyShops([]);
      } finally {
        setLegacyLoaded(true);
      }
    }
  };

  const handleMigrateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isPending || !onMigrateLegacyBoutique || !selectedLegacyId) return;
    setError(null);
    await runWithMinDelay('local-migrate', async () => {
      const res = await onMigrateLegacyBoutique({
        boutiqueId: selectedLegacyId,
        phoneRaw: legacyPhone,
        countryDialCode: legacyDialCode,
        pin: legacyPin,
        pinConfirm: legacyPinConfirm,
        expectedOwnerName: legacyOwnerConfirm,
        expectedCity: legacyCityConfirm,
        explicitConfirmation: legacyConfirmed,
      });
      if (res.ok === false) {
        setError(res.error);
      }
    });
  };

  return (
    <div className="min-h-screen bg-[#090B10] text-white flex flex-col">
      {/* Barre supérieure sobre */}
      <header className="sticky top-0 z-30 bg-[#090B10]/95 backdrop-blur border-b border-white/10">
        <div className="max-w-5xl mx-auto px-4 h-16 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onBackToPublic}
            className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold text-[#C6DAEE] hover:text-white min-h-[44px]"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Présentation</span>
          </button>

          <div className="shrink-0">
            <BoutikaLogo dark />
          </div>

          <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#F3D97A] bg-[#D4AF37]/15 border border-[#D4AF37]/30 px-2.5 py-1 rounded-lg">
            <ShieldCheck className="w-3.5 h-3.5 text-[#D4AF37]" />
            <span className="hidden sm:inline">100 % Hors Ligne</span>
            <span className="sm:hidden">Local</span>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-4xl w-full mx-auto px-4 py-6 sm:py-10 space-y-6">
        {/* Bandeau d'accueil & note WhatsApp 1 clic pour nouveaux commerçants */}
        <section className="rounded-2xl bg-gradient-to-br from-[#0F172A] via-[#090B10] to-[#1D5CA4]/60 border border-[#25476B] p-5 sm:p-6 shadow-xl space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1.5">
              <p className="text-xs font-bold uppercase tracking-wider text-[#D4AF37]">
                BOUTIKA-Pro · Version autonome sans Cloud
              </p>
              <h1 className="text-xl sm:text-2xl font-display font-extrabold text-white">
                {viewMode === 'register' && 'Créer votre boutique en 1 minute'}
                {viewMode === 'login' && 'Connexion locale par code PIN'}
                {viewMode === 'restore' && 'Restaurer ou transférer une boutique'}
                {viewMode === 'migrate' && 'Rattacher une ancienne boutique locale'}
              </h1>
              <p className="text-xs sm:text-sm text-[#C6DAEE]">
                {(() => {
                  const promo = getNewYearPromoSnapshot();
                  return (
                    <>
                      Essai gratuit <strong>48 heures</strong> automatique dès l’inscription · Puis{' '}
                      {promo.active ? (
                        <>
                          <span className="line-through text-[#9DB4CA] mr-1">
                            {formatFCFA(LIFETIME_PRICE_FCFA)}
                          </span>
                          <strong className="text-[#F3D97A]">
                            {formatFCFA(promo.effectivePriceFCFA)}
                          </strong>{' '}
                          (−{promo.discountPercent} % Nouvel An 2027 · {promo.maxSlots} premiers
                          inscrits et payeurs, jusqu’au {promo.endDateLabel}).
                        </>
                      ) : (
                        <>
                          <strong className="text-[#F3D97A]">
                            {formatFCFA(LIFETIME_PRICE_FCFA)}
                          </strong>{' '}
                          paiement unique à vie.
                        </>
                      )}{' '}
                      Sans compte Google, sans SMS.
                    </>
                  );
                })()}
              </p>
            </div>
          </div>

          {/* Note obligatoire nouveaux commerçants avec WhatsApp 1 clic */}
          <div className="rounded-xl bg-[#090B10]/80 border border-[#D4AF37]/40 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-xs text-[#DCE8F5] leading-relaxed">
              <strong className="text-[#F3D97A]">Nouveau commerçant ?</strong> Si vous venez de découvrir l’APK et souhaitez utiliser BOUTIKA-Pro, contactez le{' '}
              <strong className="text-white font-mono">{OFFICIAL_OWNER_PHONE_E164}</strong> sur WhatsApp en 1 clic.
            </p>
            <a
              href={whatsappIntroUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[42px] rounded-xl bg-[#25D366] hover:bg-[#1FB858] text-[#052E16] text-xs font-bold shrink-0 transition-colors"
            >
              <MessageCircle className="w-4 h-4" />
              <span>WhatsApp 1 clic</span>
            </a>
          </div>
        </section>

        {/* Carte principale */}
        <section className="rounded-2xl bg-white text-[#090B10] border border-[#DCE4ED] shadow-2xl overflow-hidden">
          {/* Onglets */}
          <div className="grid grid-cols-3 border-b border-[#DCE4ED] bg-[#F8FAFC]">
            <button
              type="button"
              onClick={() => {
                setViewMode('register');
                setError(null);
              }}
              className={`py-3.5 px-2 text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 border-b-2 transition-colors min-h-[50px] ${
                viewMode === 'register'
                  ? 'border-[#1D5CA4] text-[#1D5CA4] bg-white'
                  : 'border-transparent text-[#5A6B7C] hover:text-[#090B10]'
              }`}
            >
              <UserPlus className="w-4 h-4 shrink-0" />
              <span>Inscription</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setViewMode('login');
                setError(null);
              }}
              className={`py-3.5 px-2 text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 border-b-2 transition-colors min-h-[50px] ${
                viewMode === 'login'
                  ? 'border-[#1D5CA4] text-[#1D5CA4] bg-white'
                  : 'border-transparent text-[#5A6B7C] hover:text-[#090B10]'
              }`}
            >
              <KeyRound className="w-4 h-4 shrink-0" />
              <span>Connexion PIN</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setViewMode('restore');
                setError(null);
              }}
              className={`py-3.5 px-2 text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 border-b-2 transition-colors min-h-[50px] ${
                viewMode === 'restore'
                  ? 'border-[#D4AF37] text-[#8A6D14] bg-white'
                  : 'border-transparent text-[#5A6B7C] hover:text-[#090B10]'
              }`}
            >
              <ArrowLeftRight className="w-4 h-4 shrink-0" />
              <span>Restaurer</span>
            </button>
          </div>

          <div className="p-5 sm:p-8 space-y-5">
            {error && (
              <div
                role="alert"
                className="rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs sm:text-sm text-red-900 flex items-start gap-2.5"
              >
                <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {success && (
              <div
                role="status"
                className="rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs sm:text-sm text-emerald-900 flex items-start gap-2.5"
              >
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <span>{success}</span>
              </div>
            )}

            {/* 1. FORMULAIRE D'INSCRIPTION LOCALE */}
            {viewMode === 'register' && (
              <form onSubmit={(e) => void handleRegisterSubmit(e)} className="space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center gap-4 rounded-xl bg-[#F8FAFC] border border-[#DCE4ED] p-4">
                  <div className="relative shrink-0">
                    {photoDataUrl ? (
                      <img
                        src={photoDataUrl}
                        alt="Photo de la boutique"
                        className="w-16 h-16 rounded-xl object-cover border border-[#DCE4ED]"
                      />
                    ) : (
                      <BoutiqueEmblem preset={logoPreset} size="lg" />
                    )}
                  </div>
                  <div className="space-y-1.5 flex-1">
                    <p className="text-xs font-bold text-[#090B10]">
                      Photo de profil ou de boutique (facultatif)
                    </p>
                    <input
                      ref={photoInputRef}
                      type="file"
                      accept="image/*"
                      onChange={(e) => void handlePhotoUpload(e)}
                      className="hidden"
                    />
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => photoInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-lg border border-[#DCE4ED] bg-white hover:bg-[#EFF5FB] text-xs font-semibold text-[#090B10]"
                      >
                        <Camera className="w-3.5 h-3.5 text-[#1D5CA4]" />
                        <span>{photoDataUrl ? 'Changer la photo' : 'Ajouter une photo'}</span>
                      </button>
                      {photoDataUrl && (
                        <button
                          type="button"
                          onClick={() => setPhotoDataUrl(null)}
                          className="px-3 py-2 min-h-[40px] rounded-lg text-xs font-semibold text-red-700 hover:bg-red-50"
                        >
                          Retirer
                        </button>
                      )}
                    </div>
                    {photoError && <p className="text-[11px] text-red-600">{photoError}</p>}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="reg-owner" className="block text-xs font-semibold text-[#090B10] mb-1">
                      Nom et prénom du commerçant *
                    </label>
                    <input
                      id="reg-owner"
                      type="text"
                      required
                      value={ownerName}
                      onChange={(e) => setOwnerName(e.target.value)}
                      placeholder="Ex. Salif Ouédraogo"
                      className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl border border-[#DCE4ED] text-sm text-[#090B10] focus:outline-none focus:ring-2 focus:ring-[#1D5CA4]"
                    />
                  </div>

                  <div>
                    <label htmlFor="reg-shop" className="block text-xs font-semibold text-[#090B10] mb-1">
                      Nom de la boutique *
                    </label>
                    <input
                      id="reg-shop"
                      type="text"
                      required
                      value={boutiqueName}
                      onChange={(e) => setBoutiqueName(e.target.value)}
                      placeholder="Ex. Alimentation Wend-Panga"
                      className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl border border-[#DCE4ED] text-sm text-[#090B10] focus:outline-none focus:ring-2 focus:ring-[#1D5CA4]"
                    />
                  </div>

                  <div>
                    <label htmlFor="reg-phone" className="block text-xs font-semibold text-[#090B10] mb-1">
                      Numéro de téléphone *
                    </label>
                    <div className="flex gap-2">
                      <select
                        value={countryDialCode}
                        onChange={(e) => setCountryDialCode(e.target.value)}
                        aria-label="Indicatif pays"
                        className="px-2.5 py-2.5 min-h-[44px] rounded-xl border border-[#DCE4ED] text-xs font-semibold bg-[#F8FAFC] text-[#090B10]"
                      >
                        {PHONE_COUNTRY_OPTIONS.map((opt) => (
                          <option key={opt.dialCode} value={opt.dialCode}>
                            {opt.dialCode} ({opt.name})
                          </option>
                        ))}
                      </select>
                      <input
                        id="reg-phone"
                        type="tel"
                        inputMode="tel"
                        required
                        value={phoneRaw}
                        onChange={(e) => setPhoneRaw(e.target.value)}
                        placeholder="70 12 34 56"
                        className="flex-1 min-w-0 px-3.5 py-2.5 min-h-[44px] rounded-xl border border-[#DCE4ED] text-sm font-mono text-[#090B10] focus:outline-none focus:ring-2 focus:ring-[#1D5CA4]"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="reg-city" className="block text-xs font-semibold text-[#090B10] mb-1">
                      Ville *
                    </label>
                    <input
                      id="reg-city"
                      type="text"
                      required
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      placeholder="Ex. Ouagadougou"
                      className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl border border-[#DCE4ED] text-sm text-[#090B10] focus:outline-none focus:ring-2 focus:ring-[#1D5CA4]"
                    />
                  </div>

                  <div>
                    <label htmlFor="reg-address" className="block text-xs font-semibold text-[#090B10] mb-1">
                      Localisation / Quartier
                    </label>
                    <input
                      id="reg-address"
                      type="text"
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder="Ex. Quartier Gounghin, près du marché"
                      className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl border border-[#DCE4ED] text-sm text-[#090B10] focus:outline-none focus:ring-2 focus:ring-[#1D5CA4]"
                    />
                  </div>

                  <div>
                    <label htmlFor="reg-category" className="block text-xs font-semibold text-[#090B10] mb-1">
                      Type d’activité commerciale
                    </label>
                    <select
                      id="reg-category"
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                      className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl border border-[#DCE4ED] text-sm bg-white text-[#090B10] focus:outline-none focus:ring-2 focus:ring-[#1D5CA4]"
                    >
                      {SHOP_CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label htmlFor="reg-notes" className="block text-xs font-semibold text-[#090B10] mb-1">
                    Informations complémentaires (facultatif)
                  </label>
                  <input
                    id="reg-notes"
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Horaires, spécialités, repères utiles…"
                    className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl border border-[#DCE4ED] text-sm text-[#090B10] focus:outline-none focus:ring-2 focus:ring-[#1D5CA4]"
                  />
                </div>

                {/* Code PIN sécurisé */}
                <div className="rounded-xl bg-[#EFF5FB] border border-[#C6DAEE] p-4 space-y-3">
                  <div className="flex items-center gap-2 text-xs font-bold text-[#0B1F33]">
                    <Lock className="w-4 h-4 text-[#1D5CA4]" />
                    <span>Sécurité locale · Créez votre code PIN personnel</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="relative">
                      <label htmlFor="reg-pin" className="block text-xs font-semibold text-[#090B10] mb-1">
                        Code PIN (4 à 12 caractères) *
                      </label>
                      <input
                        id="reg-pin"
                        type={showPin ? 'text' : 'password'}
                        inputMode="numeric"
                        required
                        minLength={4}
                        maxLength={12}
                        value={pin}
                        onChange={(e) => setPin(e.target.value)}
                        placeholder="Ex. 2580"
                        className="w-full pl-3.5 pr-11 py-2.5 min-h-[44px] rounded-xl border border-[#C6DAEE] bg-white text-sm font-mono tracking-widest text-[#090B10]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPin((v) => !v)}
                        aria-label="Afficher ou masquer le code PIN"
                        className="absolute right-1 bottom-0 min-w-[42px] min-h-[44px] flex items-center justify-center text-[#5A6B7C]"
                      >
                        {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>

                    <div>
                      <label htmlFor="reg-pin-confirm" className="block text-xs font-semibold text-[#090B10] mb-1">
                        Confirmer le code PIN *
                      </label>
                      <input
                        id="reg-pin-confirm"
                        type={showPin ? 'text' : 'password'}
                        inputMode="numeric"
                        required
                        minLength={4}
                        maxLength={12}
                        value={pinConfirm}
                        onChange={(e) => setPinConfirm(e.target.value)}
                        placeholder="Retapez le PIN"
                        className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl border border-[#C6DAEE] bg-white text-sm font-mono tracking-widest text-[#090B10]"
                      />
                    </div>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isPending}
                  className="w-full py-3.5 min-h-[50px] rounded-xl bg-gradient-to-r from-[#090B10] to-[#1D5CA4] hover:from-[#17324D] hover:to-[#1D5CA4] text-white font-display font-bold text-sm shadow-lg transition-colors flex items-center justify-center gap-2 disabled:opacity-60"
                >
                  {isPendingKey('local-register') ? (
                    <>
                      <ValidationSpinner size="sm" />
                      <span>Création de votre boutique locale…</span>
                    </>
                  ) : (
                    <>
                      <Store className="w-4 h-4 text-[#D4AF37]" />
                      <span>Créer ma boutique &amp; activer mes 48h gratuites</span>
                    </>
                  )}
                </button>

                {onListLegacyShops && (
                  <div className="text-center pt-1">
                    <button
                      type="button"
                      onClick={() => void openLegacyTab()}
                      className="text-xs font-semibold text-[#1D5CA4] hover:underline"
                    >
                      Vous avez déjà une ancienne boutique sur ce téléphone ? La rattacher
                    </button>
                  </div>
                )}
              </form>
            )}

            {/* 2. CONNEXION LOCALE PAR PIN */}
            {viewMode === 'login' && (
              <div className="space-y-5">
                {existingLocalAccounts.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-xs font-bold text-[#090B10] flex items-center gap-1.5">
                      <Users className="w-4 h-4 text-[#1D5CA4]" />
                      <span>Profils enregistrés sur cet appareil</span>
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {existingLocalAccounts.map((acc) => (
                        <button
                          key={acc.accountId}
                          type="button"
                          onClick={() => handleQuickProfileSelect(acc)}
                          className="text-left rounded-xl border border-[#DCE4ED] hover:border-[#1D5CA4] bg-[#F8FAFC] hover:bg-[#EFF5FB] p-3 transition-colors"
                        >
                          <p className="text-sm font-bold text-[#090B10] truncate">
                            {acc.boutiqueName}
                          </p>
                          <p className="text-xs text-[#5A6B7C] truncate">
                            {acc.ownerName} · <span className="font-mono">{acc.phoneDisplay}</span>
                          </p>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <form onSubmit={(e) => void handleLoginSubmit(e)} className="space-y-4">
                  <div>
                    <label htmlFor="login-phone" className="block text-xs font-semibold text-[#090B10] mb-1">
                      Numéro de téléphone
                    </label>
                    <div className="flex gap-2">
                      <select
                        value={loginDialCode}
                        onChange={(e) => setLoginDialCode(e.target.value)}
                        aria-label="Indicatif pays"
                        className="px-2.5 py-2.5 min-h-[46px] rounded-xl border border-[#DCE4ED] text-xs font-semibold bg-[#F8FAFC] text-[#090B10]"
                      >
                        {PHONE_COUNTRY_OPTIONS.map((opt) => (
                          <option key={opt.dialCode} value={opt.dialCode}>
                            {opt.dialCode} ({opt.name})
                          </option>
                        ))}
                      </select>
                      <input
                        id="login-phone"
                        type="tel"
                        inputMode="tel"
                        required
                        value={loginPhone}
                        onChange={(e) => setLoginPhone(e.target.value)}
                        placeholder="70 12 34 56"
                        className="flex-1 min-w-0 px-3.5 py-2.5 min-h-[46px] rounded-xl border border-[#DCE4ED] text-sm font-mono text-[#090B10]"
                      />
                    </div>
                  </div>

                  <div className="relative">
                    <label htmlFor="login-pin" className="block text-xs font-semibold text-[#090B10] mb-1">
                      Code PIN personnel
                    </label>
                    <input
                      id="login-pin"
                      type={showLoginPin ? 'text' : 'password'}
                      inputMode="numeric"
                      required
                      value={loginPin}
                      onChange={(e) => setLoginPin(e.target.value)}
                      placeholder="Saisissez votre code PIN"
                      className="w-full pl-3.5 pr-11 py-2.5 min-h-[46px] rounded-xl border border-[#DCE4ED] text-sm font-mono tracking-widest text-[#090B10]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowLoginPin((v) => !v)}
                      aria-label="Afficher ou masquer le code PIN"
                      className="absolute right-1 bottom-0 min-w-[42px] min-h-[46px] flex items-center justify-center text-[#5A6B7C]"
                    >
                      {showLoginPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>

                  <button
                    type="submit"
                    disabled={isPending}
                    className="w-full py-3.5 min-h-[48px] rounded-xl bg-[#090B10] hover:bg-[#1D5CA4] text-white font-display font-bold text-sm transition-colors flex items-center justify-center gap-2 disabled:opacity-60"
                  >
                    {isPendingKey('local-login') ? (
                      <>
                        <ValidationSpinner size="sm" />
                        <span>Vérification hors ligne…</span>
                      </>
                    ) : (
                      <>
                        <Phone className="w-4 h-4 text-[#D4AF37]" />
                        <span>Ouvrir ma boutique</span>
                      </>
                    )}
                  </button>
                </form>
              </div>
            )}

            {/* 3. RESTAURATION CHIFFRÉE & TRANSFERT DIRECT */}
            {viewMode === 'restore' && (
              <div className="space-y-5">
                <div className="grid grid-cols-2 gap-2 bg-[#F8FAFC] p-1 rounded-xl border border-[#DCE4ED]">
                  <button
                    type="button"
                    onClick={() => setRestoreTab('backup')}
                    className={`py-2.5 px-3 rounded-lg text-xs font-bold transition-colors ${
                      restoreTab === 'backup'
                        ? 'bg-white text-[#090B10] shadow-xs border border-[#DCE4ED]'
                        : 'text-[#5A6B7C]'
                    }`}
                  >
                    Fichier .boutika
                  </button>
                  <button
                    type="button"
                    onClick={() => setRestoreTab('direct')}
                    className={`py-2.5 px-3 rounded-lg text-xs font-bold transition-colors ${
                      restoreTab === 'direct'
                        ? 'bg-white text-[#090B10] shadow-xs border border-[#DCE4ED]'
                        : 'text-[#5A6B7C]'
                    }`}
                  >
                    Transfert direct P2P
                  </button>
                </div>

                {restoreTab === 'backup' ? (
                  <form onSubmit={(e) => void handleRestoreSubmit(e)} className="space-y-4">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".boutika,.json,application/json"
                      onChange={handleBackupFilePick}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="w-full border-2 border-dashed border-[#C6DAEE] bg-[#F8FAFC] hover:bg-[#EFF5FB] rounded-xl p-5 text-center space-y-1.5"
                    >
                      <Upload className="w-6 h-6 text-[#1D5CA4] mx-auto" />
                      <p className="text-xs font-bold text-[#090B10]">
                        {backupMeta ? backupMeta.fileName : 'Choisir votre sauvegarde chiffrée (.boutika)'}
                      </p>
                      <p className="text-[11px] text-[#5A6B7C]">
                        Les licences liées à un autre appareil sont automatiquement ignorées pour protéger vos données.
                      </p>
                    </button>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-[#090B10] mb-1">
                          Mot de passe de la sauvegarde *
                        </label>
                        <input
                          type="password"
                          required
                          value={backupPassword}
                          onChange={(e) => setBackupPassword(e.target.value)}
                          className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl border border-[#DCE4ED] text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-[#090B10] mb-1">
                          Téléphone local *
                        </label>
                        <div className="flex gap-1.5">
                          <select
                            value={restoreDialCode}
                            onChange={(e) => setRestoreDialCode(e.target.value)}
                            className="px-2 py-2.5 min-h-[44px] rounded-xl border border-[#DCE4ED] text-xs bg-[#F8FAFC]"
                          >
                            {PHONE_COUNTRY_OPTIONS.map((opt) => (
                              <option key={opt.dialCode} value={opt.dialCode}>
                                {opt.dialCode} ({opt.name})
                              </option>
                            ))}
                          </select>
                          <input
                            type="tel"
                            required
                            value={restorePhone}
                            onChange={(e) => setRestorePhone(e.target.value)}
                            className="flex-1 min-w-0 px-3 py-2.5 min-h-[44px] rounded-xl border border-[#DCE4ED] text-sm font-mono"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-[#090B10] mb-1">
                          Nouveau PIN local *
                        </label>
                        <input
                          type="password"
                          inputMode="numeric"
                          required
                          value={restorePin}
                          onChange={(e) => setRestorePin(e.target.value)}
                          className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl border border-[#DCE4ED] text-sm font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-[#090B10] mb-1">
                          Confirmer le PIN *
                        </label>
                        <input
                          type="password"
                          inputMode="numeric"
                          required
                          value={restorePinConfirm}
                          onChange={(e) => setRestorePinConfirm(e.target.value)}
                          className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl border border-[#DCE4ED] text-sm font-mono"
                        />
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={isPending || !backupFileText}
                      className="w-full py-3.5 min-h-[46px] rounded-xl bg-[#090B10] hover:bg-[#1D5CA4] text-white text-xs font-bold uppercase tracking-wider disabled:opacity-50 inline-flex items-center justify-center gap-2"
                    >
                      <FileKey2 className="w-4 h-4 text-[#D4AF37]" />
                      <span>Restaurer ma boutique localement</span>
                    </button>
                  </form>
                ) : onDirectShopReceived ? (
                  <DirectShopTransferPanel
                    context="onboarding_receive"
                    onDirectShopReceived={onDirectShopReceived}
                  />
                ) : (
                  <p className="text-xs text-[#5A6B7C] text-center py-4">
                    Le transfert direct entre appareils est disponible depuis l’application mobile.
                  </p>
                )}
              </div>
            )}

            {/* 4. MIGRATION ANCIENNE BOUTIQUE LOCALE */}
            {viewMode === 'migrate' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold text-[#090B10] flex items-center gap-2">
                    <RefreshCw className="w-4 h-4 text-[#1D5CA4]" />
                    <span>Anciennes boutiques détectées sur cet appareil</span>
                  </h2>
                  <button
                    type="button"
                    onClick={() => setViewMode('register')}
                    className="text-xs font-semibold text-[#1D5CA4] hover:underline"
                  >
                    Retour
                  </button>
                </div>

                {legacyShops.length === 0 ? (
                  <p className="text-xs text-[#5A6B7C] bg-[#F8FAFC] border border-[#DCE4ED] rounded-xl p-4">
                    Aucune ancienne boutique non rattachée trouvée sur cet appareil. Créez une nouvelle boutique ou restaurez un fichier `.boutika`.
                  </p>
                ) : (
                  <form onSubmit={(e) => void handleMigrateSubmit(e)} className="space-y-3">
                    <select
                      value={selectedLegacyId}
                      onChange={(e) => setSelectedLegacyId(e.target.value)}
                      className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl border border-[#DCE4ED] text-sm"
                    >
                      {legacyShops.map((s) => (
                        <option key={s.boutiqueId} value={s.boutiqueId}>
                          {s.boutiqueName} — {s.city} ({s.hasProductsCount} produits, {s.hasSalesCount} ventes)
                        </option>
                      ))}
                    </select>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <input
                        type="text"
                        required
                        value={legacyOwnerConfirm}
                        onChange={(e) => setLegacyOwnerConfirm(e.target.value)}
                        placeholder="Nom exact du propriétaire *"
                        className="px-3.5 py-2.5 min-h-[44px] rounded-xl border border-[#DCE4ED] text-sm"
                      />
                      <input
                        type="text"
                        required
                        value={legacyCityConfirm}
                        onChange={(e) => setLegacyCityConfirm(e.target.value)}
                        placeholder="Ville exacte *"
                        className="px-3.5 py-2.5 min-h-[44px] rounded-xl border border-[#DCE4ED] text-sm"
                      />
                      <div className="flex gap-1.5 sm:col-span-2">
                        <select
                          value={legacyDialCode}
                          onChange={(e) => setLegacyDialCode(e.target.value)}
                          className="px-2 py-2.5 min-h-[44px] rounded-xl border border-[#DCE4ED] text-xs bg-[#F8FAFC]"
                        >
                          {PHONE_COUNTRY_OPTIONS.map((opt) => (
                            <option key={opt.dialCode} value={opt.dialCode}>
                              {opt.dialCode} ({opt.name})
                            </option>
                          ))}
                        </select>
                        <input
                          type="tel"
                          required
                          value={legacyPhone}
                          onChange={(e) => setLegacyPhone(e.target.value)}
                          placeholder="Téléphone *"
                          className="flex-1 px-3 py-2.5 min-h-[44px] rounded-xl border border-[#DCE4ED] text-sm font-mono"
                        />
                      </div>
                      <input
                        type="password"
                        inputMode="numeric"
                        required
                        value={legacyPin}
                        onChange={(e) => setLegacyPin(e.target.value)}
                        placeholder="Nouveau code PIN *"
                        className="px-3.5 py-2.5 min-h-[44px] rounded-xl border border-[#DCE4ED] text-sm font-mono"
                      />
                      <input
                        type="password"
                        inputMode="numeric"
                        required
                        value={legacyPinConfirm}
                        onChange={(e) => setLegacyPinConfirm(e.target.value)}
                        placeholder="Confirmer le PIN *"
                        className="px-3.5 py-2.5 min-h-[44px] rounded-xl border border-[#DCE4ED] text-sm font-mono"
                      />
                    </div>
                    <label className="flex items-start gap-2 text-xs text-[#334155]">
                      <input
                        type="checkbox"
                        checked={legacyConfirmed}
                        onChange={(e) => setLegacyConfirmed(e.target.checked)}
                        className="mt-0.5"
                      />
                      <span>Je confirme être le propriétaire légitime de cette ancienne boutique.</span>
                    </label>
                    <button
                      type="submit"
                      disabled={isPending || !legacyConfirmed}
                      className="w-full py-3 min-h-[46px] rounded-xl bg-[#1D5CA4] text-white text-xs font-bold disabled:opacity-50"
                    >
                      Rattacher et ouvrir avec mon code PIN
                    </button>
                  </form>
                )}
              </div>
            )}
          </div>
        </section>
      </main>
    </div>
  );
};
