import React, { useState } from 'react';
import { Lock, LogOut, X } from 'lucide-react';
import { validateClosingPin, type ShopLockConfig } from '../../utils/shopLock';
import { useDelayedValidation } from '../../hooks/useDelayedValidation';
import { ValidationSpinner } from './ValidationSpinner';

interface Props {
  open: boolean;
  boutiqueName: string;
  lockConfig: ShopLockConfig;
  exitLabel: string;
  onCancel: () => void;
  onLockWithNewPinAndExit: (pin: string) => Promise<void>;
  onLockAndExit: () => void;
  onExitWithoutLock: () => void;
}

export const ExitLockModal: React.FC<Props> = ({
  open,
  boutiqueName,
  lockConfig,
  exitLabel,
  onCancel,
  onLockWithNewPinAndExit,
  onLockAndExit,
  onExitWithoutLock,
}) => {
  const [newPin, setNewPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const { isPending, isPendingKey, runDelayed, runWithMinDelay } = useDelayedValidation();
  const busy = isPending;

  if (!open) return null;

  const hasPin = Boolean(lockConfig.enabled && lockConfig.pinHash && lockConfig.pinSalt);

  const handleSetPinAndLock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    const candidate = newPin;
    await runWithMinDelay('set-pin-lock', async () => {
      const check = validateClosingPin(candidate);
      if (!check.valid) {
        setError(check.reason || 'Code invalide.');
        return;
      }
      await onLockWithNewPinAndExit(candidate.trim());
      setNewPin('');
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(23, 50, 77, 0.58)' }}
      role="dialog"
      aria-modal="true"
      aria-label="Fermer la boutique à clé"
    >
      <div
        className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-xl border p-5 sm:p-6 space-y-4 shadow-xl"
        style={{ backgroundColor: '#FFFFFF', borderColor: '#DCE4ED', color: '#0F2336' }}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div
              className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
              style={{ backgroundColor: '#0B1F33', color: '#7FD4D7' }}
            >
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-display font-bold" style={{ color: '#0B1F33' }}>
                Fermer votre boutique à clé ?
              </h2>
              <p className="text-xs" style={{ color: '#5A6B7C' }}>
                {boutiqueName} · Protégez vos revenus et votre caisse avant de quitter.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Annuler"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg border shrink-0"
            style={{ backgroundColor: '#F1F5F9', borderColor: '#DCE4ED', color: '#5A6B7C' }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {hasPin ? (
          <div className="space-y-2.5">
            <p className="text-xs leading-relaxed" style={{ color: '#0F2336' }}>
              Si vous fermez à clé maintenant, la prochaine personne qui ouvrira l’application devra saisir votre code de fermeture pour voir les ventes et les bénéfices.
            </p>
            <button
              type="button"
              disabled={busy}
              onClick={() => runDelayed('lock-exit', onLockAndExit)}
              className="w-full py-3 min-h-[44px] text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-2 disabled:opacity-75"
              style={{ backgroundColor: '#0B1F33', color: '#FFFFFF' }}
            >
              {isPendingKey('lock-exit') ? (
                <>
                  <ValidationSpinner size="sm" />
                  <span>Vérification &amp; verrouillage…</span>
                </>
              ) : (
                <>
                  <Lock className="w-4 h-4" style={{ color: '#7FD4D7' }} />
                  <span>Oui, fermer à clé et {exitLabel}</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={onExitWithoutLock}
              className="w-full py-2.5 min-h-[44px] text-xs font-semibold rounded-xl border inline-flex items-center justify-center gap-2"
              style={{
                backgroundColor: '#F1F5F9',
                color: '#0F2336',
                borderColor: '#DCE4ED',
              }}
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Non, {exitLabel} sans verrouiller</span>
            </button>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSetPinAndLock(e)} className="space-y-3">
            <p className="text-xs leading-relaxed" style={{ color: '#0F2336' }}>
              Définissez un code secret (4 chiffres minimum) pour fermer votre boutique à clé et cacher vos chiffres quand vous quittez l’application.
            </p>
            <div>
              <label
                htmlFor="exit-lock-pin"
                className="block text-xs font-medium mb-1"
                style={{ color: '#0F2336' }}
              >
                Nouveau code de fermeture
              </label>
              <input
                id="exit-lock-pin"
                type="password"
                inputMode="numeric"
                autoComplete="off"
                value={newPin}
                onChange={(e) => {
                  setNewPin(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="Ex. 2468"
                className="w-full px-3.5 py-2.5 text-sm font-mono rounded-lg border"
                style={{ backgroundColor: '#FFFFFF', borderColor: '#DCE4ED', color: '#0F2336' }}
              />
              {error && (
                <p className="text-xs font-medium mt-1" style={{ color: '#B83737' }}>
                  {error}
                </p>
              )}
            </div>
            <button
              type="submit"
              disabled={busy}
              className="w-full py-3 min-h-[44px] text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-2 disabled:opacity-75"
              style={{ backgroundColor: '#0B1F33', color: '#FFFFFF' }}
            >
              {isPendingKey('set-pin-lock') ? (
                <>
                  <ValidationSpinner size="sm" />
                  <span>Vérification &amp; fermeture…</span>
                </>
              ) : (
                <>
                  <Lock className="w-4 h-4" style={{ color: '#7FD4D7' }} />
                  <span>Fermer à clé et {exitLabel}</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={onExitWithoutLock}
              className="w-full py-2.5 min-h-[44px] text-xs font-semibold rounded-xl border inline-flex items-center justify-center gap-2"
              style={{
                backgroundColor: '#F1F5F9',
                color: '#0F2336',
                borderColor: '#DCE4ED',
              }}
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>{exitLabel} sans code</span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
