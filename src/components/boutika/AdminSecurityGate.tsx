import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import {
  fetchAdminSecurityStatus,
  setupAdminMasterPasscode,
  verifyAdminMasterPasscode,
  type AdminSecurityStatusResponse,
} from '../../services/adminSecurityApi';
import { useDelayedValidation } from '../../hooks/useDelayedValidation';
import { ValidationSpinner } from './ValidationSpinner';
import { BoutikaLogo } from './BoutikaLogo';

interface Props {
  firebaseUserEmail?: string | null;
  firebaseEmailVerified?: boolean;
  isOwnerGoogleAuthorized: boolean;
  serverRoleStatus?: 'idle' | 'checking' | 'authorized' | 'denied' | 'error';
  serverRoleErrorCode?: string | null;
  serverRoleError?: string | null;
  sessionNotice?: string | null;
  cloudAuthBusy: boolean;
  cloudAuthError: string | null;
  onGoogleSignIn: () => Promise<boolean>;
  onGoogleSignOut: () => Promise<void>;
  onRetryServerRoleCheck?: () => void;
  onVerified: (session: { token: string; expiresAt: number }) => void;
  onBackToPublic: () => void;
}

export const AdminSecurityGate: React.FC<Props> = ({
  firebaseUserEmail = null,
  firebaseEmailVerified = false,
  isOwnerGoogleAuthorized,
  serverRoleStatus = 'denied',
  serverRoleErrorCode = null,
  serverRoleError = null,
  sessionNotice = null,
  cloudAuthBusy,
  cloudAuthError,
  onGoogleSignIn,
  onGoogleSignOut,
  onRetryServerRoleCheck,
  onVerified,
  onBackToPublic,
}) => {
  const [statusLoading, setStatusLoading] = useState(false);
  const [securityStatus, setSecurityStatus] = useState<AdminSecurityStatusResponse | null>(null);
  const [passcode, setPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [showPasscode, setShowPasscode] = useState(false);
  const [gateError, setGateError] = useState<string | null>(null);
  const [concurrentConflict, setConcurrentConflict] = useState<{
    active: boolean;
    startedAt?: string;
    message?: string;
  } | null>(null);
  const { isPending, isPendingKey, runWithMinDelay } = useDelayedValidation();

  const loadServerSecurityStatus = useCallback(async () => {
    if (!isOwnerGoogleAuthorized) {
      setSecurityStatus(null);
      return;
    }
    setStatusLoading(true);
    setGateError(null);
    setConcurrentConflict(null);
    const res = await fetchAdminSecurityStatus(null);
    setSecurityStatus(res);
    if (!res.ok && res.error) {
      setGateError(res.error);
    }
    setStatusLoading(false);
  }, [isOwnerGoogleAuthorized]);

  useEffect(() => {
    void loadServerSecurityStatus();
  }, [loadServerSecurityStatus]);

  const performVerifyPasscode = async (takeoverActiveSession = false) => {
    const verifyRes = await verifyAdminMasterPasscode(passcode.trim(), {
      takeoverActiveSession,
    });
    if (!verifyRes.ok || !verifyRes.token || !verifyRes.expiresAt) {
      if (verifyRes.code === 'ADMIN_SESSION_ALREADY_ACTIVE') {
        setConcurrentConflict({
          active: true,
          startedAt: verifyRes.activeSessionStartedAt,
          message:
            verifyRes.error ||
            'Une session d’administration est déjà active pour ce compte.',
        });
        setGateError(null);
        return;
      }
      setConcurrentConflict(null);
      setGateError(verifyRes.error || 'Code Maître invalide.');
      if (
        verifyRes.code === 'ADMIN_LOCKED_OUT' ||
        verifyRes.code === 'PASSCODE_NOT_CONFIGURED'
      ) {
        await loadServerSecurityStatus();
      }
      return;
    }

    setConcurrentConflict(null);
    setPasscode('');
    onVerified({ token: verifyRes.token, expiresAt: verifyRes.expiresAt });
  };

  const handleSubmitVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isPending || !isOwnerGoogleAuthorized) return;
    if (!securityStatus || !securityStatus.ok) {
      await loadServerSecurityStatus();
      return;
    }
    setGateError(null);

    await runWithMinDelay('admin-gate-verify', async () => {
      if (securityStatus.passcodeConfigured === false) {
        if (passcode.trim().length < 8) {
          setGateError('Le Code Maître Admin doit contenir au moins 8 caractères.');
          return;
        }
        if (passcode.trim() !== confirmPasscode.trim()) {
          setGateError('Les deux saisies du Code Maître ne correspondent pas.');
          return;
        }
        const setupRes = await setupAdminMasterPasscode(passcode.trim());
        if (!setupRes.ok || !setupRes.token || !setupRes.expiresAt) {
          setGateError(setupRes.error || 'Échec de création du Code Maître.');
          if (setupRes.code === 'PASSCODE_ALREADY_SET') {
            await loadServerSecurityStatus();
          }
          return;
        }
        setPasscode('');
        setConfirmPasscode('');
        onVerified({ token: setupRes.token, expiresAt: setupRes.expiresAt });
        return;
      }

      if (passcode.trim().length < 8) {
        setGateError('Saisissez votre Code Maître Admin (8 caractères minimum).');
        return;
      }

      await performVerifyPasscode(false);
    });
  };

  const handleTakeoverConfirm = async () => {
    if (isPending || !isOwnerGoogleAuthorized) return;
    if (passcode.trim().length < 8) {
      setGateError('Saisissez votre Code Maître Admin pour confirmer la reprise de session.');
      return;
    }
    await runWithMinDelay('admin-gate-verify', async () => {
      await performVerifyPasscode(true);
    });
  };

  const handleSwitchGoogleAccount = async () => {
    setPasscode('');
    setConfirmPasscode('');
    setGateError(null);
    setConcurrentConflict(null);
    setSecurityStatus(null);
    await onGoogleSignOut();
  };

  const verifyingBusy = isPendingKey('admin-gate-verify');
  const isLockedOut = Boolean(
    securityStatus?.lockedUntil && securityStatus.lockedUntil > Date.now(),
  );
  const needsSetup = Boolean(
    securityStatus?.ok && securityStatus.passcodeConfigured === false,
  );
  const statusUnavailable = Boolean(
    isOwnerGoogleAuthorized && !statusLoading && (!securityStatus || !securityStatus.ok),
  );
  const isServerRoleError = Boolean(
    firebaseUserEmail && !isOwnerGoogleAuthorized && serverRoleStatus === 'error',
  );
  const isFirebaseConfigError =
    serverRoleErrorCode === 'FIREBASE_CONFIG_MISSING' ||
    serverRoleErrorCode === 'SERVER_CONFIG_MISSING' ||
    securityStatus?.code === 'FIREBASE_CONFIG_MISSING';

  return (
    <div className="min-h-screen bg-[#17324D] text-white flex flex-col overflow-x-hidden">
      <header className="border-b border-[#25476B] bg-[#17324D]">
        <div className="max-w-4xl mx-auto px-3.5 sm:px-6 h-16 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <BoutikaLogo dark />
            <span className="hidden sm:inline-block text-xs font-semibold text-[#7FD4D7] border border-[#25476B] bg-[#102438] px-2.5 py-1 rounded-lg">
              Accès Propriétaire Restreint
            </span>
          </div>

          <button
            type="button"
            onClick={onBackToPublic}
            className="inline-flex items-center gap-1.5 min-h-[44px] px-2.5 sm:px-3 py-2 text-xs font-semibold text-[#D5E1EC] hover:text-white rounded-xl border border-[#25476B] bg-[#102438] shrink-0 whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">Retour site public</span>
            <span className="sm:hidden">Public</span>
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-4 sm:p-6">
        <div className="max-w-md w-full rounded-xl border border-[#25476B] bg-[#102438] p-6 sm:p-8 space-y-6 shadow-2xl">
          <div className="flex items-start gap-3.5">
            <div
              className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0 border"
              style={{
                backgroundColor: isOwnerGoogleAuthorized ? '#134E32' : '#17324D',
                borderColor: isOwnerGoogleAuthorized ? '#218653' : '#25476B',
                color: isOwnerGoogleAuthorized ? '#72D6A3' : '#7FD4D7',
              }}
            >
              {firebaseUserEmail && !isOwnerGoogleAuthorized ? (
                <ShieldAlert className="w-5 h-5 text-[#F28B8B]" />
              ) : isOwnerGoogleAuthorized ? (
                <ShieldCheck className="w-5 h-5" />
              ) : (
                <Lock className="w-5 h-5" />
              )}
            </div>
            <div className="space-y-1">
              <p className="text-xs font-semibold text-[#7FD4D7]">
                Zone Haute Sécurité
              </p>
              <h1 className="text-xl font-display font-bold text-white">
                Administration BOUTIKA-GESTION
              </h1>
              <p className="text-xs text-[#C6DAEE] leading-relaxed">
                Double vérification obligatoire : compte Google propriétaire vérifié + Code Maître serveur.
              </p>
            </div>
          </div>

          {sessionNotice && (
            <div
              role="status"
              className="rounded-xl border border-[#B7791F] bg-[#452809] px-3.5 py-2.5 text-xs text-[#F7DFB3] leading-relaxed"
            >
              {sessionNotice}
            </div>
          )}

          {/* Étape 1 : Identité Google */}
          {!firebaseUserEmail ? (
            <div className="space-y-4 pt-2 border-t border-[#25476B]">
              <p className="text-xs text-[#D5E1EC] leading-relaxed">
                Authentifiez-vous avec le compte Google administrateur autorisé pour continuer. Aucune donnée de la plateforme n’est exposée avant vérification serveur.
              </p>
              {cloudAuthError && (
                <div className="rounded-xl border border-[#C34242] bg-[#4A1818] px-3.5 py-2.5 text-xs text-[#FAD4D4] leading-relaxed">
                  {cloudAuthError}
                </div>
              )}
              <button
                type="button"
                disabled={cloudAuthBusy}
                onClick={() => void onGoogleSignIn()}
                className="w-full min-h-[46px] px-4 py-3 text-sm font-semibold rounded-xl bg-[#087E83] hover:bg-[#06696D] text-white disabled:opacity-70 transition-colors inline-flex items-center justify-center gap-2"
              >
                {cloudAuthBusy ? (
                  <>
                    <ValidationSpinner size="sm" />
                    <span>Vérification Google en cours…</span>
                  </>
                ) : (
                  <span>Connexion Propriétaire Google</span>
                )}
              </button>
            </div>
          ) : isServerRoleError ? (
            <div className="space-y-4 pt-2 border-t border-[#25476B]">
              <div className="rounded-xl border border-[#B7791F] bg-[#452809] p-4 space-y-2">
                <div className="flex items-center gap-2 text-xs font-bold text-[#F7DFB3]">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>
                    {isFirebaseConfigError
                      ? 'Configuration serveur Firebase absente'
                      : 'Vérification serveur interrompue'}
                  </span>
                </div>
                <p className="text-xs text-[#F7DFB3] leading-relaxed">
                  Compte connecté : <span className="font-mono">{firebaseUserEmail}</span>.{' '}
                  {serverRoleError ||
                    'La vérification des droits auprès du serveur a échoué (session expirée ou serveur indisponible).'}
                </p>
              </div>
              {cloudAuthError && (
                <div className="rounded-xl border border-[#C34242] bg-[#4A1818] px-3.5 py-2.5 text-xs text-[#FAD4D4]">
                  {cloudAuthError}
                </div>
              )}
              <div className="flex flex-col sm:flex-row gap-2.5">
                {onRetryServerRoleCheck && (
                  <button
                    type="button"
                    onClick={onRetryServerRoleCheck}
                    className="flex-1 min-h-[44px] px-4 py-2.5 text-xs font-semibold rounded-xl bg-[#087E83] hover:bg-[#06696D] text-white inline-flex items-center justify-center gap-2"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Réessayer</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleSwitchGoogleAccount()}
                  className="flex-1 min-h-[44px] px-4 py-2.5 text-xs font-semibold rounded-xl border border-[#25476B] bg-[#17324D] text-white hover:bg-[#1E4163]"
                >
                  Changer de compte Google
                </button>
              </div>
            </div>
          ) : !isOwnerGoogleAuthorized ? (
            <div className="space-y-4 pt-2 border-t border-[#25476B]">
              <div className="rounded-xl border border-[#C34242] bg-[#4A1818] p-4 space-y-2">
                <div className="flex items-center gap-2 text-xs font-bold text-[#FAD4D4]">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>ACCÈS STRICTEMENT REFUSÉ</span>
                </div>
                <p className="text-xs text-[#FAD4D4] leading-relaxed">
                  Le compte connecté (<span className="font-mono">{firebaseUserEmail}</span>
                  {!firebaseEmailVerified ? ' · e-mail non vérifié' : ''}) n’est pas autorisé à accéder à la console d’administration. Cette tentative a été journalisée.
                </p>
              </div>
              <div className="flex flex-col sm:flex-row gap-2.5">
                <button
                  type="button"
                  onClick={() => void handleSwitchGoogleAccount()}
                  className="flex-1 min-h-[44px] px-4 py-2.5 text-xs font-semibold rounded-xl border border-[#25476B] bg-[#17324D] text-white hover:bg-[#1E4163]"
                >
                  Changer de compte Google
                </button>
                <button
                  type="button"
                  onClick={onBackToPublic}
                  className="flex-1 min-h-[44px] px-4 py-2.5 text-xs font-semibold rounded-xl bg-[#087E83] hover:bg-[#06696D] text-white"
                >
                  Quitter
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4 pt-2 border-t border-[#25476B]">
              {/* Compte Google propriétaire validé */}
              <div className="rounded-xl border border-[#218653] bg-[#134E32] px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-2 text-[#D1FAE5] font-medium truncate">
                  <CheckCircle2 className="w-4 h-4 text-[#72D6A3] shrink-0" />
                  <span className="truncate">Google vérifié : {firebaseUserEmail}</span>
                </span>
                <button
                  type="button"
                  onClick={() => void handleSwitchGoogleAccount()}
                  className="text-xs font-semibold text-white underline shrink-0"
                >
                  Changer
                </button>
              </div>

              {statusLoading ? (
                <div className="py-6 flex items-center justify-center gap-2.5 text-xs text-[#D5E1EC]">
                  <ValidationSpinner size="sm" />
                  <span>Vérification de l’état de sécurité serveur…</span>
                </div>
              ) : statusUnavailable ? (
                <div className="space-y-3">
                  <div className="rounded-xl border border-[#B7791F] bg-[#452809] px-3.5 py-3 text-xs text-[#F7DFB3] leading-relaxed">
                    {gateError ||
                      securityStatus?.error ||
                      'Impossible de récupérer la configuration de sécurité auprès du serveur.'}
                  </div>
                  <button
                    type="button"
                    onClick={() => void loadServerSecurityStatus()}
                    className="w-full min-h-[44px] px-4 py-2.5 text-xs font-semibold rounded-xl bg-[#087E83] hover:bg-[#06696D] text-white inline-flex items-center justify-center gap-2"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Réessayer la connexion serveur</span>
                  </button>
                </div>
              ) : (
                <form onSubmit={(e) => void handleSubmitVerify(e)} className="space-y-4">
                  <div className="space-y-1">
                    <label
                      htmlFor="admin-master-passcode"
                      className="block text-xs font-semibold text-[#7FD4D7]"
                    >
                      {needsSetup
                        ? '2ᵉ Facteur · Créer votre Code Maître Admin (min. 8 car.)'
                        : '2ᵉ Facteur · Code Maître Administrateur'}
                    </label>
                    <p className="text-xs text-[#C6DAEE]">
                      {needsSetup
                        ? 'Première ouverture détectée : définissez un Code Maître personnel (différent du PIN boutique). Pour une persistance définitive sur Cloud Run, définissez ADMIN_MASTER_PASSCODE dans vos Secrets.'
                        : 'Saisissez votre Code Maître pour ouvrir une session exclusive (30 min max, expiration après 15 min d’inactivité).'}
                    </p>
                  </div>

                  {securityStatus?.anotherSessionActive && !concurrentConflict?.active && (
                    <div className="rounded-xl border border-[#B7791F] bg-[#452809] px-3.5 py-2.5 text-xs text-[#F7DFB3] leading-relaxed">
                      Une session Admin est actuellement ouverte ailleurs pour ce compte. Une seule session simultanée est autorisée.
                    </div>
                  )}

                  {gateError && (
                    <div className="rounded-xl border border-[#C34242] bg-[#4A1818] px-3.5 py-2.5 text-xs text-[#FAD4D4]">
                      {gateError}
                    </div>
                  )}

                  {concurrentConflict?.active && (
                    <div className="rounded-xl border border-[#B7791F] bg-[#452809] p-3.5 space-y-2.5 text-xs text-[#F7DFB3]">
                      <p className="font-bold">Session d’administration déjà active</p>
                      <p className="leading-relaxed">
                        {concurrentConflict.message}
                        {concurrentConflict.startedAt
                          ? ` (ouverte le ${concurrentConflict.startedAt.replace('T', ' ').slice(0, 19)} UTC)`
                          : ''}
                      </p>
                      <div className="flex flex-col sm:flex-row gap-2 pt-1">
                        <button
                          type="button"
                          disabled={verifyingBusy || isPending}
                          onClick={() => void handleTakeoverConfirm()}
                          className="flex-1 min-h-[40px] px-3 py-2 rounded-xl bg-[#B7791F] hover:bg-[#9C6518] text-white font-semibold disabled:opacity-60"
                        >
                          Remplacer la session active ici
                        </button>
                        <button
                          type="button"
                          onClick={() => setConcurrentConflict(null)}
                          className="min-h-[40px] px-3 py-2 rounded-xl border border-[#25476B] bg-[#17324D] text-white"
                        >
                          Annuler
                        </button>
                      </div>
                    </div>
                  )}

                  {isLockedOut && securityStatus?.retryAfterSeconds ? (
                    <div className="rounded-xl border border-[#B7791F] bg-[#452809] px-3.5 py-3 text-xs text-[#F7DFB3] space-y-1">
                      <p className="font-bold">Verrouillage temporaire actif</p>
                      <p>
                        Par sécurité, l’accès est suspendu environ{' '}
                        {Math.ceil(securityStatus.retryAfterSeconds / 60)} minute(s) suite à plusieurs tentatives erronées.
                      </p>
                    </div>
                  ) : null}

                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-[#9DB4CA] absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="admin-master-passcode"
                      type={showPasscode ? 'text' : 'password'}
                      autoComplete={needsSetup ? 'new-password' : 'current-password'}
                      required
                      minLength={8}
                      disabled={isLockedOut || verifyingBusy}
                      value={passcode}
                      onChange={(e) => {
                        setPasscode(e.target.value);
                        if (gateError) setGateError(null);
                      }}
                      placeholder={
                        needsSetup ? 'Nouveau Code Maître (min. 8 car.)' : 'Entrez le Code Maître Admin'
                      }
                      className="w-full min-h-[46px] pl-10 pr-12 py-2.5 text-sm rounded-xl border border-[#25476B] bg-[#17324D] text-white placeholder-[#9DB4CA] focus:outline-none focus:border-[#087E83]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPasscode((v) => !v)}
                      aria-label={showPasscode ? 'Masquer le code' : 'Afficher le code'}
                      className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] flex items-center justify-center text-[#C6DAEE] hover:text-white"
                    >
                      {showPasscode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>

                  {needsSetup && (
                    <div>
                      <label
                        htmlFor="admin-master-passcode-confirm"
                        className="block text-xs font-medium text-[#D5E1EC] mb-1.5"
                      >
                        Confirmer le Code Maître
                      </label>
                      <input
                        id="admin-master-passcode-confirm"
                        type={showPasscode ? 'text' : 'password'}
                        autoComplete="new-password"
                        required
                        minLength={8}
                        disabled={verifyingBusy}
                        value={confirmPasscode}
                        onChange={(e) => {
                          setConfirmPasscode(e.target.value);
                          if (gateError) setGateError(null);
                        }}
                        placeholder="Ressaisissez le Code Maître"
                        className="w-full min-h-[46px] px-3.5 py-2.5 text-sm rounded-xl border border-[#25476B] bg-[#17324D] text-white placeholder-[#9DB4CA] focus:outline-none focus:border-[#087E83]"
                      />
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={isLockedOut || verifyingBusy || isPending}
                    className="w-full min-h-[46px] px-4 py-3 text-sm font-bold rounded-xl bg-[#087E83] hover:bg-[#06696D] text-white disabled:opacity-60 transition-colors inline-flex items-center justify-center gap-2"
                  >
                    {verifyingBusy ? (
                      <>
                        <ValidationSpinner size="sm" />
                        <span>Vérification sécurisée…</span>
                      </>
                    ) : needsSetup ? (
                      <span>Enregistrer &amp; Déverrouiller l’Admin</span>
                    ) : (
                      <span>Déverrouiller la Console Admin</span>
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
