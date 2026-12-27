import React, { useState } from 'react';
import {
  BellRing,
  Check,
  CreditCard,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  ShieldCheck,
  Unlock,
  UserCheck,
} from 'lucide-react';
import { formatFCFA } from '../../data/boutikaSeed';
import { formatPlanDurationLabel } from '../../utils/publicTariffs';
import {
  BoutiqueProfile,
  OwnerProfileRecord,
  SubscriptionPayment,
  SubscriptionPlan,
  SubscriptionRecord,
} from '../../types/boutika';
import { DateKey } from '../../utils/bilan';
import {
  DailyDigestSettings,
  isValidTime,
  shouldResetTriggerForTimeChange,
} from '../../utils/digestSchedule';
import {
  generateSalt,
  hashOwnerPassword,
  subscriptionDaysRemaining,
  validateOwnerPassword,
  verifyOwnerPassword,
} from '../../utils/ownerSecurity';
import { formatSubscriptionDateTime } from '../../utils/trialLimits';
import { normalizeBfPhone } from '../../utils/whatsapp';
import { useDelayedValidation } from '../../hooks/useDelayedValidation';
import { ValidationSpinner } from './ValidationSpinner';
import { StatusBadge, TrustCallout } from './ui/TrustPrimitives';

interface Props {
  boutique: BoutiqueProfile;
  ownerProfile: OwnerProfileRecord;
  subscription: SubscriptionRecord;
  currentPlan: SubscriptionPlan;
  subscriptionPayments: SubscriptionPayment[];
  creditsUsedThisMonth: number;
  today: DateKey;
  digestSettings: DailyDigestSettings;
  onSaveOwnerProfile: (nextOwner: OwnerProfileRecord, syncWhatsAppPhone: string) => void;
  onChangeDigestSettings: (next: DailyDigestSettings) => void;
  onGoToSubscription: () => void;
}

export const OwnerSecurityPanel: React.FC<Props> = ({
  boutique,
  ownerProfile,
  subscription,
  currentPlan,
  subscriptionPayments,
  creditsUsedThisMonth,
  today,
  digestSettings,
  onSaveOwnerProfile,
  onChangeDigestSettings,
  onGoToSubscription,
}) => {
  const hasPasswordConfigured =
    typeof ownerProfile.passwordHash === 'string' &&
    ownerProfile.passwordHash.length > 0 &&
    typeof ownerProfile.passwordSalt === 'string' &&
    ownerProfile.passwordSalt.length > 0;

  const [isUnlocked, setIsUnlocked] = useState(false);

  // États formulaire de déverrouillage
  const [unlockPassword, setUnlockPassword] = useState('');
  const [showUnlockPwd, setShowUnlockPwd] = useState(false);
  const [unlockError, setUnlockError] = useState<string | null>(null);

  // États édition infos propriétaire (initialisation + modification une fois déverrouillé)
  const [fullName, setFullName] = useState(ownerProfile.fullName || boutique.ownerName);
  const [whatsappPhone, setWhatsappPhone] = useState(
    ownerProfile.whatsappPhone || digestSettings.recipientPhone || boutique.phone,
  );
  const [secondaryPhone, setSecondaryPhone] = useState(ownerProfile.secondaryPhone);
  const [email, setEmail] = useState(ownerProfile.email);
  const [notes, setNotes] = useState(ownerProfile.notes);

  // Création initiale mot de passe ou changement mot de passe
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [currentPasswordForChange, setCurrentPasswordForChange] = useState('');
  const [showSetupPwd, setShowSetupPwd] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const { isPending, isPendingKey, runDelayed, runWithMinDelay } = useDelayedValidation();

  const normalizedWa = normalizeBfPhone(whatsappPhone);
  const waValid = normalizedWa !== null;
  const daysLeft = subscriptionDaysRemaining(subscription.expirationDate, today, Date.now());
  const quotaLimit = Math.max(1, currentPlan.aiMonthlyQuota || 150);

  const handleSetupInitialOwner = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isPending) return;
    setFeedback(null);

    await runWithMinDelay('setup-owner', async () => {
      if (!fullName.trim()) {
        setFeedback({ type: 'err', text: 'Indiquez le nom complet du propriétaire.' });
        return;
      }
      if (!waValid) {
        setFeedback({
          type: 'err',
          text: 'Numéro WhatsApp burkinabè invalide (8 chiffres requis, ex. +226 70 12 34 56).',
        });
        return;
      }

      const pwdCheck = validateOwnerPassword(newPassword);
      if (!pwdCheck.valid) {
        setFeedback({ type: 'err', text: pwdCheck.reason || 'Mot de passe invalide.' });
        return;
      }
      if (newPassword !== confirmPassword) {
        setFeedback({ type: 'err', text: 'Les deux mots de passe ne correspondent pas.' });
        return;
      }

      const salt = generateSalt();
      const hash = await hashOwnerPassword(newPassword, salt);
      const cleanWa = whatsappPhone.trim();

      onSaveOwnerProfile(
        {
          fullName: fullName.trim(),
          whatsappPhone: cleanWa,
          secondaryPhone: secondaryPhone.trim(),
          email: email.trim(),
          notes: notes.trim(),
          passwordHash: hash,
          passwordSalt: salt,
          photoDataUrl: ownerProfile.photoDataUrl,
          updatedAt: today,
        },
        cleanWa,
      );

      setNewPassword('');
      setConfirmPassword('');
      setIsUnlocked(true);
      setFeedback({
        type: 'ok',
        text: 'Espace propriétaire enregistré et protégé par votre mot de passe.',
      });
    });
  };

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isPending) return;
    setUnlockError(null);
    await runWithMinDelay('unlock-owner', async () => {
      const valid = await verifyOwnerPassword(
        unlockPassword,
        ownerProfile.passwordSalt,
        ownerProfile.passwordHash,
      );
      if (!valid) {
        setUnlockError('Mot de passe incorrect. Réessayez.');
        return;
      }
      setUnlockPassword('');
      setFullName(ownerProfile.fullName || boutique.ownerName);
      setWhatsappPhone(
        ownerProfile.whatsappPhone || digestSettings.recipientPhone || boutique.phone,
      );
      setSecondaryPhone(ownerProfile.secondaryPhone);
      setEmail(ownerProfile.email);
      setNotes(ownerProfile.notes);
      setIsUnlocked(true);
      setFeedback(null);
    });
  };

  const handleSaveDetails = (e: React.FormEvent) => {
    e.preventDefault();
    if (isPending) return;
    setFeedback(null);

    runDelayed('save-owner-details', () => {
      if (!fullName.trim()) {
        setFeedback({ type: 'err', text: 'Indiquez le nom du propriétaire.' });
        return;
      }
      if (!waValid) {
        setFeedback({
          type: 'err',
          text: 'Numéro WhatsApp invalide : saisissez un numéro à 8 chiffres (ex. +226 70 12 34 56).',
        });
        return;
      }

      const cleanWa = whatsappPhone.trim();
      onSaveOwnerProfile(
        {
          ...ownerProfile,
          fullName: fullName.trim(),
          whatsappPhone: cleanWa,
          secondaryPhone: secondaryPhone.trim(),
          email: email.trim(),
          notes: notes.trim(),
          updatedAt: today,
        },
        cleanWa,
      );
      setFeedback({
        type: 'ok',
        text: 'Informations propriétaire et numéro WhatsApp enregistrés.',
      });
    });
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isPending) return;
    setFeedback(null);

    await runWithMinDelay('change-owner-pwd', async () => {
      const currentValid = await verifyOwnerPassword(
        currentPasswordForChange,
        ownerProfile.passwordSalt,
        ownerProfile.passwordHash,
      );
      if (!currentValid) {
        setFeedback({ type: 'err', text: 'Le mot de passe actuel est incorrect.' });
        return;
      }

      const check = validateOwnerPassword(newPassword);
      if (!check.valid) {
        setFeedback({ type: 'err', text: check.reason || 'Nouveau mot de passe invalide.' });
        return;
      }
      if (newPassword !== confirmPassword) {
        setFeedback({
          type: 'err',
          text: 'La confirmation du nouveau mot de passe ne correspond pas.',
        });
        return;
      }

      const newSalt = generateSalt();
      const newHash = await hashOwnerPassword(newPassword, newSalt);
      onSaveOwnerProfile(
        {
          ...ownerProfile,
          passwordHash: newHash,
          passwordSalt: newSalt,
          updatedAt: today,
        },
        ownerProfile.whatsappPhone,
      );

      setCurrentPasswordForChange('');
      setNewPassword('');
      setConfirmPassword('');
      setFeedback({ type: 'ok', text: 'Mot de passe propriétaire mis à jour.' });
    });
  };

  return (
    <section
      aria-label="Espace Propriétaire sécurisé"
      className="rounded-xl border border-[#DCE4ED] bg-white shadow-xs p-5 sm:p-6 space-y-5"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#DCE4ED] pb-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#0B1F33] text-[#FFFFFF] flex items-center justify-center shrink-0">
            {hasPasswordConfigured && !isUnlocked ? (
              <Lock className="w-4 h-4 text-[#9EB7D0]" />
            ) : (
              <ShieldCheck className="w-4 h-4 text-[#1D5CA4]" />
            )}
          </div>
          <div>
            <h2 className="text-base font-display font-bold text-[#0B1F33]">
              Espace Propriétaire (sécurisé par mot de passe)
            </h2>
            <p className="text-xs text-[#5A6B7C]">
              Informations personnelles, suivi d’abonnement et numéro WhatsApp pour l’assistant en fin de journée.
            </p>
          </div>
        </div>

        {hasPasswordConfigured && isUnlocked && (
          <button
            type="button"
            onClick={() => {
              setIsUnlocked(false);
              setFeedback(null);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-semibold text-white bg-[#0B1F33] hover:bg-[#1E4163] rounded-lg self-start sm:self-auto"
          >
            <Lock className="w-3.5 h-3.5 text-[#9EB7D0]" />
            <span>Verrouiller l’espace</span>
          </button>
        )}
      </div>

      {!hasPasswordConfigured && (
        <form onSubmit={handleSetupInitialOwner} className="space-y-4">
          <TrustCallout tone="warning">
            <p className="text-xs">
              Première configuration : remplissez les informations du propriétaire, son numéro WhatsApp pour recevoir les bilans de fin de journée, et définissez un mot de passe d’accès.
            </p>
          </TrustCallout>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="owner-init-name"
                className="block text-xs font-semibold text-[#0F2336] mb-1.5"
              >
                Nom complet du propriétaire
              </label>
              <input
                id="owner-init-name"
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full px-3.5 py-2.5 min-h-[44px] text-sm rounded-lg border border-[#DCE4ED] bg-white text-[#0F2336] focus:outline-none focus:border-[#1D5CA4] focus:ring-2 focus:ring-[#1D5CA4]"
              />
            </div>

            <div>
              <label
                htmlFor="owner-init-wa"
                className="block text-xs font-semibold text-[#0F2336] mb-1.5"
              >
                Numéro WhatsApp (envois fin de journée)
              </label>
              <input
                id="owner-init-wa"
                type="text"
                required
                value={whatsappPhone}
                onChange={(e) => setWhatsappPhone(e.target.value)}
                placeholder="+226 70 12 34 56"
                className={`w-full px-3.5 py-2.5 min-h-[44px] text-sm font-mono rounded-lg border bg-white text-[#0F2336] focus:outline-none focus:ring-2 ${
                  waValid
                    ? 'border-[#DCE4ED] focus:border-[#1D5CA4] focus:ring-[#1D5CA4]'
                    : 'border-[#B83737] bg-[#FDF1F1] focus:ring-[#B83737]'
                }`}
              />
            </div>

            <div>
              <label
                htmlFor="owner-init-sec"
                className="block text-xs font-semibold text-[#0F2336] mb-1.5"
              >
                Téléphone secondaire (optionnel)
              </label>
              <input
                id="owner-init-sec"
                type="text"
                value={secondaryPhone}
                onChange={(e) => setSecondaryPhone(e.target.value)}
                placeholder="+226 76 00 00 00"
                className="w-full px-3.5 py-2.5 min-h-[44px] text-sm font-mono rounded-lg border border-[#DCE4ED] bg-white text-[#0F2336] focus:outline-none focus:border-[#1D5CA4] focus:ring-2 focus:ring-[#1D5CA4]"
              />
            </div>

            <div>
              <label
                htmlFor="owner-init-email"
                className="block text-xs font-semibold text-[#0F2336] mb-1.5"
              >
                Email propriétaire (optionnel)
              </label>
              <input
                id="owner-init-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="nom@exemple.com"
                className="w-full px-3.5 py-2.5 min-h-[44px] text-sm rounded-lg border border-[#DCE4ED] bg-white text-[#0F2336] focus:outline-none focus:border-[#1D5CA4] focus:ring-2 focus:ring-[#1D5CA4]"
              />
            </div>

            <div>
              <label
                htmlFor="owner-init-pwd"
                className="block text-xs font-semibold text-[#0F2336] mb-1.5"
              >
                Créer un mot de passe (min. 4 caractères)
              </label>
              <div className="relative">
                <input
                  id="owner-init-pwd"
                  type={showSetupPwd ? 'text' : 'password'}
                  required
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full pl-3.5 pr-12 py-2.5 min-h-[44px] text-sm rounded-lg border border-[#DCE4ED] bg-white text-[#0F2336] focus:outline-none focus:border-[#1D5CA4] focus:ring-2 focus:ring-[#1D5CA4]"
                />
                <button
                  type="button"
                  onClick={() => setShowSetupPwd((v) => !v)}
                  aria-label="Afficher le mot de passe"
                  className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] flex items-center justify-center text-[#5A6B7C] hover:text-[#0F2336]"
                >
                  {showSetupPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="owner-init-pwd2"
                className="block text-xs font-semibold text-[#0F2336] mb-1.5"
              >
                Confirmer le mot de passe
              </label>
              <input
                id="owner-init-pwd2"
                type={showSetupPwd ? 'text' : 'password'}
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full px-3.5 py-2.5 min-h-[44px] text-sm rounded-lg border border-[#DCE4ED] bg-white text-[#0F2336] focus:outline-none focus:border-[#1D5CA4] focus:ring-2 focus:ring-[#1D5CA4]"
              />
            </div>
          </div>

          {feedback && (
            <TrustCallout tone={feedback.type === 'ok' ? 'success' : 'danger'}>
              <p role="alert" className="text-xs font-medium">
                {feedback.text}
              </p>
            </TrustCallout>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={isPendingKey('setup-owner')}
              className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[44px] text-sm font-semibold text-white bg-[#0B1F33] hover:bg-[#1E4163] disabled:opacity-75 rounded-xl transition-colors"
            >
              {isPendingKey('setup-owner') ? (
                <>
                  <ValidationSpinner size="sm" />
                  <span>Vérification &amp; sécurisation…</span>
                </>
              ) : (
                <>
                  <Lock className="w-4 h-4" />
                  <span>Enregistrer et sécuriser par mot de passe</span>
                </>
              )}
            </button>
          </div>
        </form>
      )}

      {hasPasswordConfigured && !isUnlocked && (
        <form onSubmit={handleUnlock} className="max-w-md space-y-4">
          <div className="rounded-xl border border-[#DCE4ED] bg-[#F1F5F9] p-4 space-y-1.5 text-xs text-[#5A6B7C]">
            <p className="font-semibold text-[#0B1F33]">
              Accès protégé · Propriétaire : {ownerProfile.fullName || boutique.ownerName}
            </p>
            <p>
              Entrez votre mot de passe propriétaire pour modifier vos informations, consulter votre abonnement et configurer le numéro WhatsApp de fin de journée.
            </p>
          </div>

          <div>
            <label
              htmlFor="owner-unlock-pwd"
              className="block text-xs font-semibold text-[#0F2336] mb-1.5"
            >
              Mot de passe propriétaire
            </label>
            <div className="relative">
              <input
                id="owner-unlock-pwd"
                type={showUnlockPwd ? 'text' : 'password'}
                required
                value={unlockPassword}
                onChange={(e) => setUnlockPassword(e.target.value)}
                placeholder="Saisissez votre mot de passe"
                className="w-full pl-3.5 pr-12 py-2.5 min-h-[44px] text-sm rounded-lg border border-[#DCE4ED] bg-white text-[#0F2336] focus:outline-none focus:border-[#1D5CA4] focus:ring-2 focus:ring-[#1D5CA4]"
              />
              <button
                type="button"
                onClick={() => setShowUnlockPwd((v) => !v)}
                aria-label="Afficher le mot de passe"
                className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] flex items-center justify-center text-[#5A6B7C] hover:text-[#0F2336]"
              >
                {showUnlockPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {unlockError && (
            <TrustCallout tone="danger">
              <p role="alert" className="text-xs font-medium">
                {unlockError}
              </p>
            </TrustCallout>
          )}

          <button
            type="submit"
            disabled={isPendingKey('unlock-owner')}
            className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[44px] text-sm font-semibold text-white bg-[#0B1F33] hover:bg-[#1E4163] disabled:opacity-75 rounded-xl transition-colors"
          >
            {isPendingKey('unlock-owner') ? (
              <>
                <ValidationSpinner size="sm" />
                <span>Vérification du mot de passe…</span>
              </>
            ) : (
              <>
                <Unlock className="w-4 h-4 text-[#1D5CA4]" />
                <span>Déverrouiller l’espace propriétaire</span>
              </>
            )}
          </button>
        </form>
      )}

      {hasPasswordConfigured && isUnlocked && (
        <div className="space-y-6">
          {feedback && (
            <TrustCallout tone={feedback.type === 'ok' ? 'success' : 'danger'}>
              <p role="status" className="text-xs font-medium flex items-center gap-2">
                {feedback.type === 'ok' && <Check className="w-4 h-4 shrink-0" />}
                <span>{feedback.text}</span>
              </p>
            </TrustCallout>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Colonne 1 : Infos propriétaire & WhatsApp fin de journée */}
            <form
              onSubmit={handleSaveDetails}
              className="lg:col-span-7 space-y-4 rounded-xl border border-[#DCE4ED] bg-[#F1F5F9] p-4 sm:p-5"
            >
              <div className="flex items-center gap-2 text-sm font-display font-bold text-[#0B1F33]">
                <UserCheck className="w-4 h-4 text-[#1D5CA4]" />
                <span>Informations du propriétaire &amp; WhatsApp</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label
                    htmlFor="owner-edit-name"
                    className="block text-xs font-semibold text-[#0F2336] mb-1.5"
                  >
                    Nom complet
                  </label>
                  <input
                    id="owner-edit-name"
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full px-3.5 py-2.5 min-h-[44px] text-sm rounded-lg border border-[#DCE4ED] bg-white text-[#0F2336] focus:outline-none focus:border-[#1D5CA4] focus:ring-2 focus:ring-[#1D5CA4]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="owner-edit-wa"
                    className="block text-xs font-semibold text-[#0F2336] mb-1.5"
                  >
                    Numéro WhatsApp fin de journée
                  </label>
                  <input
                    id="owner-edit-wa"
                    type="text"
                    required
                    value={whatsappPhone}
                    onChange={(e) => setWhatsappPhone(e.target.value)}
                    placeholder="+226 70 12 34 56"
                    className={`w-full px-3.5 py-2.5 min-h-[44px] text-sm font-mono rounded-lg border bg-white text-[#0F2336] focus:outline-none focus:ring-2 ${
                      waValid
                        ? 'border-[#DCE4ED] focus:border-[#1D5CA4] focus:ring-[#1D5CA4]'
                        : 'border-[#B83737] bg-[#FDF1F1] focus:ring-[#B83737]'
                    }`}
                  />
                  {!waValid && (
                    <p className="text-xs text-[#B83737] mt-1">
                      Utilisez 8 chiffres burkinabè (ex. +226 70 12 34 56).
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="owner-edit-sec"
                    className="block text-xs font-semibold text-[#0F2336] mb-1.5"
                  >
                    Téléphone secondaire
                  </label>
                  <input
                    id="owner-edit-sec"
                    type="text"
                    value={secondaryPhone}
                    onChange={(e) => setSecondaryPhone(e.target.value)}
                    className="w-full px-3.5 py-2.5 min-h-[44px] text-sm font-mono rounded-lg border border-[#DCE4ED] bg-white text-[#0F2336] focus:outline-none focus:border-[#1D5CA4] focus:ring-2 focus:ring-[#1D5CA4]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="owner-edit-email"
                    className="block text-xs font-semibold text-[#0F2336] mb-1.5"
                  >
                    Email
                  </label>
                  <input
                    id="owner-edit-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full px-3.5 py-2.5 min-h-[44px] text-sm rounded-lg border border-[#DCE4ED] bg-white text-[#0F2336] focus:outline-none focus:border-[#1D5CA4] focus:ring-2 focus:ring-[#1D5CA4]"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="owner-edit-notes"
                  className="block text-xs font-semibold text-[#0F2336] mb-1.5"
                >
                  Note personnelle du propriétaire (optionnel)
                </label>
                <input
                  id="owner-edit-notes"
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Ex. : Gérant principal — réception bilans à 19h00"
                  className="w-full px-3.5 py-2.5 min-h-[44px] text-sm rounded-lg border border-[#DCE4ED] bg-white text-[#0F2336] focus:outline-none focus:border-[#1D5CA4] focus:ring-2 focus:ring-[#1D5CA4]"
                />
              </div>

              {/* Rappel & interrupteur rapide fin de journée */}
              <div className="rounded-lg border border-[#DCE4ED] bg-white p-3.5 space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-[#0B1F33]">
                    <BellRing className="w-4 h-4 text-[#1D5CA4]" />
                    Envoi fin de journée vers ce WhatsApp
                  </span>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={digestSettings.enabled}
                      onChange={(e) =>
                        onChangeDigestSettings({
                          ...digestSettings,
                          enabled: e.target.checked,
                          recipientPhone: whatsappPhone.trim() || digestSettings.recipientPhone,
                        })
                      }
                      className="w-4 h-4 accent-[#1D5CA4]"
                    />
                    <span className="font-semibold text-[#0F2336]">
                      {digestSettings.enabled ? 'Activé' : 'Désactivé'}
                    </span>
                  </label>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[#5A6B7C]">Heure prévue :</span>
                  <input
                    type="time"
                    value={digestSettings.time}
                    onChange={(e) => {
                      const nextTime = e.target.value;
                      const resetTrigger = shouldResetTriggerForTimeChange(new Date(), nextTime);
                      onChangeDigestSettings({
                        ...digestSettings,
                        time: nextTime,
                        ...(resetTrigger
                          ? { lastTriggeredDate: null, lastTriggeredSlot: null }
                          : {}),
                      });
                    }}
                    className="px-2.5 py-1.5 text-xs font-mono rounded-lg border border-[#DCE4ED] bg-white text-[#0F2336]"
                  />
                  {!isValidTime(digestSettings.time) && (
                    <span className="text-[#B83737] font-semibold">Heure invalide</span>
                  )}
                </div>
                <p className="text-xs text-[#5A6B7C]">
                  Ce numéro est utilisé directement par l’assistant IA pour vos bilans et rapports de fin de journée (envoi direct via WhatsApp).
                </p>
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={isPending}
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 min-h-[44px] text-xs sm:text-sm font-semibold text-white bg-[#0B1F33] hover:bg-[#1E4163] disabled:opacity-75 rounded-xl transition-colors"
                >
                  {isPendingKey('save-owner-details') ? (
                    <>
                      <ValidationSpinner size="sm" />
                      <span>Vérification &amp; enregistrement…</span>
                    </>
                  ) : (
                    <span>Enregistrer infos &amp; WhatsApp</span>
                  )}
                </button>
              </div>
            </form>

            {/* Colonne 2 : Suivi de l'abonnement & changement mot de passe */}
            <div className="lg:col-span-5 space-y-5">
              <div className="rounded-xl border border-[#DCE4ED] bg-[#F1F5F9] p-4 sm:p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-display font-bold text-[#0B1F33]">
                    <CreditCard className="w-4 h-4 text-[#1D5CA4]" />
                    <span>Suivi de mon abonnement</span>
                  </div>
                  <StatusBadge
                    tone={subscription.status === 'Actif' ? 'success' : 'danger'}
                    label={subscription.status}
                  />
                </div>

                <div className="rounded-xl bg-[#0B1F33] text-white p-4 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-sm">{currentPlan.name}</span>
                    <span className="font-mono font-bold text-[#9EB7D0] tabular-nums">
                      {formatFCFA(currentPlan.priceFCFA)} / {formatPlanDurationLabel(currentPlan.durationDays)}
                    </span>
                  </div>
                  <p className="text-[#C1D7EE] font-mono">
                    Début : {formatSubscriptionDateTime(subscription.startDate)} · Fin :{' '}
                    {formatSubscriptionDateTime(subscription.expirationDate)}
                  </p>
                  <p className="text-[#DCE4ED]">
                    {daysLeft === null
                      ? 'Échéance non calculable'
                      : daysLeft >= 0
                        ? `Jours restants : ${daysLeft} jour(s)`
                        : `Expiré depuis ${Math.abs(daysLeft)} jour(s)`}
                  </p>
                  <p className="text-[#C1D7EE] font-mono">
                    Quota IA ce mois : {creditsUsedThisMonth} / {quotaLimit}
                  </p>
                </div>

                {subscriptionPayments[0] && (
                  <p className="text-xs text-[#5A6B7C]">
                    Dernier paiement : {subscriptionPayments[0].date} ·{' '}
                    {subscriptionPayments[0].provider} (
                    {formatFCFA(subscriptionPayments[0].amountFCFA)})
                  </p>
                )}

                <button
                  type="button"
                  onClick={onGoToSubscription}
                  className="w-full py-2.5 min-h-[44px] text-xs font-semibold text-[#0B1F33] bg-white hover:bg-[#DCE4ED] border border-[#DCE4ED] rounded-lg transition-colors"
                >
                  Gérer ou renouveler mon abonnement
                </button>
              </div>

              <form
                onSubmit={handleChangePassword}
                className="rounded-xl border border-[#DCE4ED] bg-[#F1F5F9] p-4 sm:p-5 space-y-3"
              >
                <div className="flex items-center gap-2 text-sm font-display font-bold text-[#0B1F33]">
                  <KeyRound className="w-4 h-4 text-[#1D5CA4]" />
                  <span>Changer le mot de passe</span>
                </div>
                <input
                  type="password"
                  value={currentPasswordForChange}
                  onChange={(e) => setCurrentPasswordForChange(e.target.value)}
                  placeholder="Mot de passe actuel"
                  className="w-full px-3.5 py-2.5 min-h-[44px] text-xs rounded-lg border border-[#DCE4ED] bg-white text-[#0F2336]"
                />
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Nouveau mot de passe (min. 4 car.)"
                  className="w-full px-3.5 py-2.5 min-h-[44px] text-xs rounded-lg border border-[#DCE4ED] bg-white text-[#0F2336]"
                />
                <input
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Confirmer le nouveau mot de passe"
                  className="w-full px-3.5 py-2.5 min-h-[44px] text-xs rounded-lg border border-[#DCE4ED] bg-white text-[#0F2336]"
                />
                <button
                  type="submit"
                  disabled={isPending}
                  className="w-full py-2.5 min-h-[44px] text-xs font-semibold text-white bg-[#0B1F33] hover:bg-[#1E4163] disabled:opacity-75 rounded-lg inline-flex items-center justify-center gap-2 transition-colors"
                >
                  {isPendingKey('change-owner-pwd') ? (
                    <>
                      <ValidationSpinner size="xs" />
                      <span>Vérification &amp; mise à jour…</span>
                    </>
                  ) : (
                    <span>Mettre à jour le mot de passe</span>
                  )}
                </button>
              </form>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
