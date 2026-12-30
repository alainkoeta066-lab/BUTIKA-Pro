import React, { useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  HelpCircle,
  KeyRound,
  Lock,
  ShieldCheck,
  Unlock,
} from 'lucide-react';
import {
  validateClosingPin,
  verifyClosingPin,
  verifyShopRecoveryFields,
  type ShopLockConfig,
  type ShopRecoveryReference,
} from '../../utils/shopLock';
import { useDelayedValidation } from '../../hooks/useDelayedValidation';
import { ValidationSpinner } from './ValidationSpinner';

interface Props {
  boutiqueName: string;
  lockConfig: ShopLockConfig;
  recoveryReference: ShopRecoveryReference;
  isOnline: boolean;
  accountMode?: 'local' | 'google';
  onUnlock: () => void;
  onVerifyGoogleAccount?: () => Promise<{ ok: true; email: string } | { ok: false; error: string }>;
  onVerifyLocalAccountPin?: (
    pin: string,
  ) => Promise<{ ok: true; label: string } | { ok: false; error: string }>;
  onResetClosingPin: (newPin: string) => Promise<void>;
}

type RecoveryStep = 'idle' | 'fields' | 'verify_identity' | 'new_pin';

export const ShopLockScreen: React.FC<Props> = ({
  boutiqueName,
  lockConfig,
  recoveryReference,
  isOnline,
  accountMode = 'local',
  onUnlock,
  onVerifyGoogleAccount,
  onVerifyLocalAccountPin,
  onResetClosingPin,
}) => {
  const isLocalAccount = accountMode === 'local' || !onVerifyGoogleAccount;
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [recoveryStep, setRecoveryStep] = useState<RecoveryStep>('idle');
  const [recBoutiqueName, setRecBoutiqueName] = useState('');
  const [recOwnerName, setRecOwnerName] = useState('');
  const [recPhone, setRecPhone] = useState('');
  const [recCity, setRecCity] = useState('');
  const [recAccountPin, setRecAccountPin] = useState('');
  const [recError, setRecError] = useState<string | null>(null);
  const [verifiedLabel, setVerifiedLabel] = useState<string | null>(null);

  const [newPin, setNewPin] = useState('');
  const [confirmNewPin, setConfirmNewPin] = useState('');
  const [showNewPin, setShowNewPin] = useState(false);

  const { isPending, isPendingKey, runDelayed, runWithMinDelay } = useDelayedValidation();
  const checkingUnlock = isPendingKey('unlock-shop');
  const checkingFields = isPendingKey('recovery-fields');
  const checkingIdentity = isPendingKey('recovery-identity');
  const savingNewPin = isPendingKey('recovery-new-pin');

  const resetRecoveryFlow = () => {
    setRecoveryStep('idle');
    setRecBoutiqueName('');
    setRecOwnerName('');
    setRecPhone('');
    setRecCity('');
    setRecAccountPin('');
    setRecError(null);
    setVerifiedLabel(null);
    setNewPin('');
    setConfirmNewPin('');
    setShowNewPin(false);
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isPending) return;
    setError(null);
    const candidate = pin;
    await runWithMinDelay('unlock-shop', async () => {
      const ok = await verifyClosingPin(candidate, lockConfig);
      if (!ok) {
        setError('Code de fermeture incorrect.');
        return;
      }
      setPin('');
      onUnlock();
    });
  };

  const handleVerifyFieldsSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isPending) return;
    setRecError(null);
    const input = {
      boutiqueName: recBoutiqueName,
      ownerName: recOwnerName,
      phone: recPhone,
      city: recCity,
    };
    runDelayed('recovery-fields', () => {
      const check = verifyShopRecoveryFields(input, recoveryReference);
      if (check.ok === false) {
        setRecError(check.error);
        return;
      }
      setRecError(null);
      setRecoveryStep(onVerifyLocalAccountPin ? 'verify_identity' : 'new_pin');
    });
  };

  const handleGoogleVerification = async () => {
    if (isPending || !onVerifyGoogleAccount) return;
    setRecError(null);
    if (!isOnline) {
      setRecError('Connexion Internet requise.');
      return;
    }
    await runWithMinDelay('recovery-identity', async () => {
      const result = await onVerifyGoogleAccount();
      if (result.ok === false) {
        setRecError(result.error);
        return;
      }
      setVerifiedLabel(result.email);
      setRecError(null);
      setRecoveryStep('new_pin');
    });
  };

  const handleLocalPinVerification = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isPending || !onVerifyLocalAccountPin) return;
    setRecError(null);
    if (!recAccountPin.trim()) {
      setRecError('Veuillez saisir le code PIN principal de votre compte téléphone.');
      return;
    }
    await runWithMinDelay('recovery-identity', async () => {
      const result = await onVerifyLocalAccountPin(recAccountPin);
      if (result.ok === false) {
        setRecError(result.error);
        return;
      }
      setVerifiedLabel(result.label);
      setRecError(null);
      setRecoveryStep('new_pin');
    });
  };

  const handleSaveNewPinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isPending) return;
    setRecError(null);
    const pinCheck = validateClosingPin(newPin);
    if (!pinCheck.valid) {
      setRecError(pinCheck.reason || 'Nouveau code invalide.');
      return;
    }
    if (newPin.trim() !== confirmNewPin.trim()) {
      setRecError('Les deux saisies du nouveau code ne correspondent pas.');
      return;
    }
    await runWithMinDelay('recovery-new-pin', async () => {
      await onResetClosingPin(newPin.trim());
      resetRecoveryFlow();
    });
  };

  return (
    <div
      className="min-h-screen flex items-center justify-center p-4 overflow-x-hidden"
      style={{ backgroundColor: '#0B1F33', color: '#FFFFFF' }}
    >
      <div
        className="w-full max-w-md max-h-[92vh] overflow-y-auto rounded-xl border p-5 sm:p-7 space-y-5 shadow-2xl"
        style={{ backgroundColor: '#102438', borderColor: '#25476B' }}
      >
        <div className="text-center space-y-2.5">
          <div
            className="w-14 h-14 rounded-xl border flex items-center justify-center mx-auto"
            style={{ backgroundColor: '#0B1F33', borderColor: '#25476B', color: '#7FD4D7' }}
          >
            {recoveryStep === 'idle' ? (
              <Lock className="w-6 h-6" />
            ) : (
              <KeyRound className="w-6 h-6" />
            )}
          </div>
          <p className="text-xs font-semibold" style={{ color: '#7FD4D7' }}>
            Sécurité caisse BOUTIKA-GESTION
          </p>
          <h1 className="text-lg sm:text-xl font-display font-bold text-white">
            {recoveryStep === 'idle'
              ? 'Boutique fermée à clé'
              : 'Récupération du code de fermeture'}
          </h1>
          <p className="text-xs leading-relaxed" style={{ color: '#C6DAEE' }}>
            {recoveryStep === 'idle' &&
              `${boutiqueName} · Les revenus et la caisse sont masqués. Saisissez votre code pour rouvrir.`}
            {recoveryStep === 'fields' &&
              (isLocalAccount
                ? 'Étape 1/3 · Remplissez tous les champs obligatoires (*) de la boutique avant de vérifier votre PIN compte.'
                : 'Étape 1/3 · Remplissez tous les champs obligatoires (*) de la boutique avant la vérification Google.')}
            {recoveryStep === 'verify_identity' &&
              (isLocalAccount
                ? 'Étape 2/3 · Saisissez le code PIN de votre compte téléphone local (aucun accès Internet requis).'
                : 'Étape 2/3 · Vérification finale obligatoire avec votre compte Google pour confirmer votre identité.')}
            {recoveryStep === 'new_pin' &&
              'Étape 3/3 · Identité confirmée. Définissez maintenant votre nouveau code de fermeture.'}
          </p>
        </div>

        {recoveryStep === 'idle' && (
          <>
            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
              <div className="relative">
                <input
                  type={showPin ? 'text' : 'password'}
                  inputMode="numeric"
                  autoComplete="off"
                  required
                  value={pin}
                  onChange={(e) => {
                    setPin(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="Entrez votre code (ex. 1234)"
                  className="w-full pl-3.5 pr-12 py-3 min-h-[46px] text-center text-base font-mono tracking-widest rounded-xl border"
                  style={{
                    backgroundColor: '#0B1F33',
                    borderColor: '#25476B',
                    color: '#FFFFFF',
                  }}
                />
                <button
                  type="button"
                  onClick={() => setShowPin((v) => !v)}
                  aria-label="Afficher ou masquer le code"
                  className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] flex items-center justify-center"
                  style={{ color: '#C6DAEE' }}
                >
                  {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>

              {error && (
                <p
                  role="alert"
                  className="text-xs rounded-xl border px-3 py-2 text-center font-medium"
                  style={{
                    backgroundColor: '#4A1818',
                    borderColor: '#B83737',
                    color: '#FAD4D4',
                  }}
                >
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={isPending || !pin.trim()}
                className="w-full py-3 min-h-[46px] text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-2 disabled:opacity-60"
                style={{ backgroundColor: '#1D5CA4', color: '#FFFFFF' }}
              >
                {checkingUnlock ? (
                  <>
                    <ValidationSpinner size="sm" />
                    <span>Vérification du code…</span>
                  </>
                ) : (
                  <>
                    <Unlock className="w-4 h-4" />
                    <span>Déverrouiller la boutique</span>
                  </>
                )}
              </button>
            </form>

            <div className="pt-2 border-t text-center" style={{ borderColor: '#25476B' }}>
              <button
                type="button"
                disabled={isPending}
                onClick={() => {
                  setError(null);
                  setRecError(null);
                  setRecoveryStep('fields');
                }}
                className="inline-flex items-center justify-center gap-1.5 text-xs font-semibold hover:underline disabled:opacity-50 py-2 min-h-[44px]"
                style={{ color: '#7FD4D7' }}
              >
                <HelpCircle className="w-3.5 h-3.5 shrink-0" />
                <span>Code de fermeture oublié ?</span>
              </button>
            </div>
          </>
        )}

        {recoveryStep !== 'idle' && (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-2 text-xs font-semibold text-center">
              <div
                className="rounded-lg py-1.5 px-2 border"
                style={
                  recoveryStep === 'fields'
                    ? { backgroundColor: '#1D5CA4', borderColor: '#5B94D1', color: '#FFFFFF' }
                    : { backgroundColor: '#134E32', borderColor: '#16794B', color: '#D1FAE5' }
                }
              >
                1. Infos boutique
              </div>
              <div
                className="rounded-lg py-1.5 px-2 border"
                style={
                  recoveryStep === 'verify_identity'
                    ? { backgroundColor: '#1D5CA4', borderColor: '#5B94D1', color: '#FFFFFF' }
                    : recoveryStep === 'new_pin'
                      ? { backgroundColor: '#134E32', borderColor: '#16794B', color: '#D1FAE5' }
                      : { backgroundColor: '#0B1F33', borderColor: '#25476B', color: '#9DB4CA' }
                }
              >
                {isLocalAccount ? '2. PIN compte' : '2. Google'}
              </div>
              <div
                className="rounded-lg py-1.5 px-2 border"
                style={
                  recoveryStep === 'new_pin'
                    ? { backgroundColor: '#1D5CA4', borderColor: '#5B94D1', color: '#FFFFFF' }
                    : { backgroundColor: '#0B1F33', borderColor: '#25476B', color: '#9DB4CA' }
                }
              >
                3. Nouveau code
              </div>
            </div>

            {recoveryStep === 'fields' && (
              <form onSubmit={handleVerifyFieldsSubmit} className="space-y-3">
                <div>
                  <label className="block text-xs font-medium mb-1" style={{ color: '#D5E1EC' }}>
                    Nom exact de la boutique *
                  </label>
                  <input
                    type="text"
                    required
                    value={recBoutiqueName}
                    onChange={(e) => {
                      setRecBoutiqueName(e.target.value);
                      if (recError) setRecError(null);
                    }}
                    placeholder="Ex. Alimentation Wend-Panga"
                    className="w-full px-3 py-2.5 text-sm rounded-xl border"
                    style={{ backgroundColor: '#0B1F33', borderColor: '#25476B', color: '#FFFFFF' }}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1" style={{ color: '#D5E1EC' }}>
                    Nom complet du propriétaire *
                  </label>
                  <input
                    type="text"
                    required
                    value={recOwnerName}
                    onChange={(e) => {
                      setRecOwnerName(e.target.value);
                      if (recError) setRecError(null);
                    }}
                    placeholder="Ex. Oumarou Ouédraogo"
                    className="w-full px-3 py-2.5 text-sm rounded-xl border"
                    style={{ backgroundColor: '#0B1F33', borderColor: '#25476B', color: '#FFFFFF' }}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1" style={{ color: '#D5E1EC' }}>
                    Numéro téléphone / WhatsApp *
                  </label>
                  <input
                    type="text"
                    required
                    value={recPhone}
                    onChange={(e) => {
                      setRecPhone(e.target.value);
                      if (recError) setRecError(null);
                    }}
                    placeholder="Ex. +226 70 12 34 56"
                    className="w-full px-3 py-2.5 text-sm font-mono rounded-xl border"
                    style={{ backgroundColor: '#0B1F33', borderColor: '#25476B', color: '#FFFFFF' }}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1" style={{ color: '#D5E1EC' }}>
                    Ville de la boutique *
                  </label>
                  <input
                    type="text"
                    required
                    value={recCity}
                    onChange={(e) => {
                      setRecCity(e.target.value);
                      if (recError) setRecError(null);
                    }}
                    placeholder="Ex. Ouagadougou"
                    className="w-full px-3 py-2.5 text-sm rounded-xl border"
                    style={{ backgroundColor: '#0B1F33', borderColor: '#25476B', color: '#FFFFFF' }}
                  />
                </div>

                {recError && (
                  <p
                    role="alert"
                    className="text-xs rounded-xl border px-3 py-2 text-center font-medium"
                    style={{ backgroundColor: '#4A1818', borderColor: '#B83737', color: '#FAD4D4' }}
                  >
                    {recError}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={
                    isPending ||
                    !recBoutiqueName.trim() ||
                    !recOwnerName.trim() ||
                    !recPhone.trim() ||
                    !recCity.trim()
                  }
                  className="w-full py-3 min-h-[46px] text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-2 disabled:opacity-60"
                  style={{ backgroundColor: '#1D5CA4', color: '#FFFFFF' }}
                >
                  {checkingFields ? (
                    <>
                      <ValidationSpinner size="sm" />
                      <span>Vérification des informations…</span>
                    </>
                  ) : (
                    <span>
                      {isLocalAccount
                        ? 'Continuer vers le PIN du compte'
                        : 'Continuer vers la vérification Google'}
                    </span>
                  )}
                </button>
              </form>
            )}

            {recoveryStep === 'verify_identity' &&
              (isLocalAccount && onVerifyLocalAccountPin ? (
                <form onSubmit={(e) => void handleLocalPinVerification(e)} className="space-y-4">
                  <div
                    className="rounded-xl border p-3.5 text-xs space-y-1.5"
                    style={{ backgroundColor: '#0B1F33', borderColor: '#1D5CA4', color: '#D5E1EC' }}
                  >
                    <p className="font-semibold text-white flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4 shrink-0" style={{ color: '#72D6A3' }} />
                      <span>Informations boutique validées</span>
                    </p>
                    <p>
                      Confirmez maintenant votre identité hors ligne avec le code PIN de votre
                      compte téléphone.
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-medium mb-1" style={{ color: '#D5E1EC' }}>
                      Code PIN du compte téléphone *
                    </label>
                    <input
                      type="password"
                      inputMode="numeric"
                      required
                      value={recAccountPin}
                      onChange={(e) => {
                        setRecAccountPin(e.target.value);
                        if (recError) setRecError(null);
                      }}
                      placeholder="Saisissez le code PIN de connexion"
                      className="w-full px-3.5 py-2.5 text-sm font-mono tracking-widest rounded-xl border"
                      style={{
                        backgroundColor: '#0B1F33',
                        borderColor: '#25476B',
                        color: '#FFFFFF',
                      }}
                    />
                  </div>

                  {recError && (
                    <p
                      role="alert"
                      className="text-xs rounded-xl border px-3 py-2 text-center font-medium"
                      style={{ backgroundColor: '#4A1818', borderColor: '#B83737', color: '#FAD4D4' }}
                    >
                      {recError}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={isPending || !recAccountPin.trim()}
                    className="w-full py-3 min-h-[46px] text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-2 disabled:opacity-60"
                    style={{ backgroundColor: '#16794B', color: '#FFFFFF' }}
                  >
                    {checkingIdentity ? (
                      <>
                        <ValidationSpinner size="sm" />
                        <span>Vérification du PIN…</span>
                      </>
                    ) : (
                      <>
                        <ShieldCheck className="w-4 h-4" />
                        <span>Vérifier mon code PIN</span>
                      </>
                    )}
                  </button>
                </form>
              ) : (
                <div className="space-y-4">
                  <div
                    className="rounded-xl border p-3.5 text-xs space-y-1.5"
                    style={{ backgroundColor: '#0B1F33', borderColor: '#1D5CA4', color: '#D5E1EC' }}
                  >
                    <p className="font-semibold text-white flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4 shrink-0" style={{ color: '#72D6A3' }} />
                      <span>Informations boutique validées</span>
                    </p>
                    <p>
                      Pour sécuriser votre caisse avant de changer le code, confirmez maintenant
                      votre identité avec votre compte Google.
                    </p>
                  </div>

                  {recError && (
                    <p
                      role="alert"
                      className="text-xs rounded-xl border px-3 py-2 text-center font-medium"
                      style={{ backgroundColor: '#4A1818', borderColor: '#B83737', color: '#FAD4D4' }}
                    >
                      {recError}
                    </p>
                  )}

                  <button
                    type="button"
                    disabled={isPending}
                    onClick={() => void handleGoogleVerification()}
                    className="w-full py-3 min-h-[46px] text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-2 disabled:opacity-60"
                    style={{ backgroundColor: '#16794B', color: '#FFFFFF' }}
                  >
                    {checkingIdentity ? (
                      <>
                        <ValidationSpinner size="sm" />
                        <span>Vérification Google en cours…</span>
                      </>
                    ) : (
                      <>
                        <ShieldCheck className="w-4 h-4" />
                        <span>Vérifier avec mon compte Google</span>
                      </>
                    )}
                  </button>
                </div>
              ))}

            {recoveryStep === 'new_pin' && (
              <form onSubmit={(e) => void handleSaveNewPinSubmit(e)} className="space-y-3">
                <div
                  className="rounded-xl border px-3 py-2 text-xs flex items-center gap-2"
                  style={{ backgroundColor: '#134E32', borderColor: '#16794B', color: '#D1FAE5' }}
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>
                    {isLocalAccount
                      ? `Compte local vérifié : ${verifiedLabel || 'Confirmé'}`
                      : `Compte Google vérifié : ${verifiedLabel || 'Confirmé'}`}
                  </span>
                </div>

                <div>
                  <label className="block text-xs font-medium mb-1" style={{ color: '#D5E1EC' }}>
                    Nouveau code de fermeture (4 à 12 caractères) *
                  </label>
                  <div className="relative">
                    <input
                      type={showNewPin ? 'text' : 'password'}
                      inputMode="numeric"
                      autoComplete="off"
                      required
                      minLength={4}
                      maxLength={12}
                      value={newPin}
                      onChange={(e) => {
                        setNewPin(e.target.value);
                        if (recError) setRecError(null);
                      }}
                      placeholder="Ex. 4589"
                      className="w-full pl-3.5 pr-12 py-2.5 min-h-[44px] text-sm font-mono tracking-widest rounded-xl border"
                      style={{
                        backgroundColor: '#0B1F33',
                        borderColor: '#25476B',
                        color: '#FFFFFF',
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPin((v) => !v)}
                      aria-label="Afficher ou masquer le nouveau code"
                      className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] flex items-center justify-center"
                      style={{ color: '#C6DAEE' }}
                    >
                      {showNewPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium mb-1" style={{ color: '#D5E1EC' }}>
                    Confirmer le nouveau code *
                  </label>
                  <input
                    type={showNewPin ? 'text' : 'password'}
                    inputMode="numeric"
                    autoComplete="off"
                    required
                    minLength={4}
                    maxLength={12}
                    value={confirmNewPin}
                    onChange={(e) => {
                      setConfirmNewPin(e.target.value);
                      if (recError) setRecError(null);
                    }}
                    placeholder="Retapez le code"
                    className="w-full px-3.5 py-2.5 text-sm font-mono tracking-widest rounded-xl border"
                    style={{
                      backgroundColor: '#0B1F33',
                      borderColor: '#25476B',
                      color: '#FFFFFF',
                    }}
                  />
                </div>

                {recError && (
                  <p
                    role="alert"
                    className="text-xs rounded-xl border px-3 py-2 text-center font-medium"
                    style={{ backgroundColor: '#4A1818', borderColor: '#B83737', color: '#FAD4D4' }}
                  >
                    {recError}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={isPending || !newPin.trim() || !confirmNewPin.trim()}
                  className="w-full py-3 min-h-[46px] text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-2 disabled:opacity-60"
                  style={{ backgroundColor: '#1D5CA4', color: '#FFFFFF' }}
                >
                  {savingNewPin ? (
                    <>
                      <ValidationSpinner size="sm" />
                      <span>Enregistrement du nouveau code…</span>
                    </>
                  ) : (
                    <>
                      <Unlock className="w-4 h-4" />
                      <span>Enregistrer le nouveau code et ouvrir</span>
                    </>
                  )}
                </button>
              </form>
            )}

            <button
              type="button"
              disabled={isPending}
              onClick={resetRecoveryFlow}
              className="w-full py-2.5 min-h-[44px] text-xs font-medium inline-flex items-center justify-center gap-1.5 hover:underline disabled:opacity-50"
              style={{ color: '#C6DAEE' }}
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Retour à la saisie du code</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
