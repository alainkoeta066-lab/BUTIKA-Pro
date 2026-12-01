import React, { useState } from 'react';
import { Eye, EyeOff, Lock, Unlock } from 'lucide-react';
import { verifyClosingPin, type ShopLockConfig } from '../../utils/shopLock';
import { useDelayedValidation } from '../../hooks/useDelayedValidation';
import { ValidationSpinner } from './ValidationSpinner';

interface Props {
  boutiqueName: string;
  lockConfig: ShopLockConfig;
  onUnlock: () => void;
}

export const ShopLockScreen: React.FC<Props> = ({ boutiqueName, lockConfig, onUnlock }) => {
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { isPendingKey, runWithMinDelay } = useDelayedValidation();
  const checking = isPendingKey('unlock-shop');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (checking) return;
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

  return (
    <div
      className="min-h-screen flex items-center justify-center p-4"
      style={{ backgroundColor: '#080E1E', color: '#FFFFFF' }}
    >
      <div
        className="w-full max-w-sm rounded-2xl border p-6 space-y-5"
        style={{ backgroundColor: '#0F172A', borderColor: '#1E293B' }}
      >
        <div className="text-center space-y-2">
          <div
            className="w-14 h-14 rounded-2xl flex items-center justify-center mx-auto"
            style={{ backgroundColor: '#1E293B', color: '#F59E0B' }}
          >
            <Lock className="w-7 h-7" />
          </div>
          <h1 className="text-lg font-display font-bold text-white">Boutique fermée à clé</h1>
          <p className="text-xs" style={{ color: '#94A3B8' }}>
            {boutiqueName} · Les revenus et la caisse sont masqués. Saisissez votre code pour rouvrir.
          </p>
        </div>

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
              className="w-full pl-3.5 pr-10 py-3 text-center text-base font-mono tracking-widest rounded-xl border"
              style={{
                backgroundColor: '#080E1E',
                borderColor: '#334155',
                color: '#FFFFFF',
              }}
            />
            <button
              type="button"
              onClick={() => setShowPin((v) => !v)}
              aria-label="Afficher ou masquer le code"
              className="absolute right-3 top-1/2 -translate-y-1/2 p-1"
              style={{ color: '#94A3B8' }}
            >
              {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>

          {error && (
            <p
              role="alert"
              className="text-xs rounded-lg border px-3 py-2 text-center font-medium"
              style={{
                backgroundColor: '#450A0A',
                borderColor: '#DC2626',
                color: '#FCA5A5',
              }}
            >
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={checking || !pin.trim()}
            className="w-full py-3 min-h-[46px] text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-2 disabled:opacity-60"
            style={{ backgroundColor: '#1D4ED8', color: '#FFFFFF' }}
          >
            {checking ? (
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
      </div>
    </div>
  );
};
