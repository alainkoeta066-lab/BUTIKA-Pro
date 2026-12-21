import React, { useState } from 'react';
import { ArrowRight, CheckCircle2, Package, Sparkles, Target, X } from 'lucide-react';
import { formatFCFA } from '../../data/boutikaSeed';

interface Props {
  boutiqueName: string;
  currency?: string;
  onComplete: (params: { goToProducts: boolean; targetAmountFCFA: number | null }) => void;
}

const PRESET_AMOUNTS = [50000, 100000, 250000, 500000];

export const PostSignupGoalModal: React.FC<Props> = ({
  boutiqueName,
  currency = 'F CFA',
  onComplete,
}) => {
  const [wantsProducts, setWantsProducts] = useState<boolean>(true);
  const [wantsInvestmentGoal, setWantsInvestmentGoal] = useState<boolean>(true);
  const [amountInput, setAmountInput] = useState<string>('');
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    let targetAmountFCFA: number | null = null;
    if (wantsInvestmentGoal) {
      const cleaned = amountInput.replace(/[^0-9]/g, '');
      const parsed = Number(cleaned);
      if (!cleaned || !Number.isFinite(parsed) || parsed <= 0) {
        setError(
          'Saisissez un montant approximatif supérieur à 0 ou choisissez « Pas maintenant ».',
        );
        return;
      }
      targetAmountFCFA = Math.round(parsed);
    }

    onComplete({
      goToProducts: wantsProducts,
      targetAmountFCFA,
    });
  };

  return (
    <div
      className="fixed top-0 right-0 bottom-0 left-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(23, 50, 77, 0.72)' }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="post-signup-title"
    >
      <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl border border-[#E1E8EF] bg-white p-5 sm:p-7 shadow-2xl space-y-5">
        <div className="flex items-start justify-between gap-3 border-b border-[#E1E8EF] pb-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#EDF8F2] border border-[#BCE3CE] text-[#218653] flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-5 h-5" />
            </div>
            <div>
              <h2
                id="post-signup-title"
                className="text-lg font-display font-bold text-[#17324D]"
              >
                Bienvenue dans {boutiqueName} !
              </h2>
              <p className="text-xs text-[#617282] mt-0.5 leading-relaxed">
                Votre boutique locale est prête. Deux petites questions pour bien démarrer :
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Passer cette étape"
            onClick={() => onComplete({ goToProducts: false, targetAmountFCFA: null })}
            className="min-w-[40px] min-h-[40px] rounded-xl text-[#617282] hover:bg-[#F4F7FA] hover:text-[#17324D] flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
          {/* Question 1 : Enregistrer les marchandises */}
          <div className="rounded-xl border border-[#E1E8EF] bg-[#F8FAFC] p-4 space-y-3">
            <div className="flex items-center gap-2 text-[#17324D]">
              <Package className="w-4 h-4 text-[#087E83] shrink-0" />
              <p className="text-sm font-display font-bold">
                1. Souhaitez-vous enregistrer vos marchandises ?
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setWantsProducts(true)}
                className={`p-3 min-h-[44px] rounded-xl border text-xs font-semibold text-left transition-colors ${
                  wantsProducts
                    ? 'border-[#087E83] bg-[#EBF7F7] text-[#17324D]'
                    : 'border-[#E1E8EF] bg-white text-[#617282] hover:bg-[#F4F7FA]'
                }`}
              >
                Oui, ajouter mes marchandises
              </button>
              <button
                type="button"
                onClick={() => setWantsProducts(false)}
                className={`p-3 min-h-[44px] rounded-xl border text-xs font-semibold text-left transition-colors ${
                  !wantsProducts
                    ? 'border-[#17324D] bg-[#EEF5FC] text-[#17324D]'
                    : 'border-[#E1E8EF] bg-white text-[#617282] hover:bg-[#F4F7FA]'
                }`}
              >
                Plus tard
              </button>
            </div>
          </div>

          {/* Question 2 : Somme approximative investie en marchandises */}
          <div className="rounded-xl border border-[#E1E8EF] bg-[#F8FAFC] p-4 space-y-3">
            <div className="flex items-center gap-2 text-[#17324D]">
              <Target className="w-4 h-4 text-[#B7791F] shrink-0" />
              <p className="text-sm font-display font-bold">
                2. Souhaitez-vous enregistrer la somme approximative de vos marchandises ?
              </p>
            </div>
            <p className="text-xs text-[#617282] leading-relaxed flex items-start gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-[#B7791F] shrink-0 mt-0.5" />
              <span>
                Le jour où vos ventes atteindront la somme investie, un message de félicitations
                avec des fleurs apparaîtra sur votre écran pendant 5 heures.
              </span>
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setWantsInvestmentGoal(true);
                  setError(null);
                }}
                className={`p-3 min-h-[44px] rounded-xl border text-xs font-semibold text-left transition-colors ${
                  wantsInvestmentGoal
                    ? 'border-[#B7791F] bg-[#FDF7EC] text-[#17324D]'
                    : 'border-[#E1E8EF] bg-white text-[#617282] hover:bg-[#F4F7FA]'
                }`}
              >
                Oui, définir mon montant investi
              </button>
              <button
                type="button"
                onClick={() => {
                  setWantsInvestmentGoal(false);
                  setError(null);
                }}
                className={`p-3 min-h-[44px] rounded-xl border text-xs font-semibold text-left transition-colors ${
                  !wantsInvestmentGoal
                    ? 'border-[#17324D] bg-[#EEF5FC] text-[#17324D]'
                    : 'border-[#E1E8EF] bg-white text-[#617282] hover:bg-[#F4F7FA]'
                }`}
              >
                Pas maintenant
              </button>
            </div>

            {wantsInvestmentGoal && (
              <div className="space-y-2.5 pt-1">
                <label
                  htmlFor="post-signup-investment-amount"
                  className="block text-xs font-medium text-[#172B3A]"
                >
                  Somme approximative investie ({currency})
                </label>
                <input
                  id="post-signup-investment-amount"
                  type="text"
                  inputMode="numeric"
                  value={amountInput}
                  onChange={(e) => {
                    setAmountInput(e.target.value.replace(/[^0-9\s]/g, ''));
                    setError(null);
                  }}
                  placeholder="Ex. 250000"
                  className="w-full px-3.5 py-2.5 min-h-[44px] text-sm font-mono tabular-nums rounded-xl border border-[#E1E8EF] bg-white text-[#172B3A] focus:outline-none focus:ring-2 focus:ring-[#B7791F]"
                />
                <div className="flex flex-wrap gap-2">
                  {PRESET_AMOUNTS.map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => {
                        setAmountInput(String(amt));
                        setError(null);
                      }}
                      className="px-2.5 py-1.5 rounded-lg border border-[#E1E8EF] bg-white hover:bg-[#FDF7EC] text-[11px] font-mono font-semibold text-[#17324D]"
                    >
                      {formatFCFA(amt)}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {error && (
            <div className="rounded-xl border border-[#EFC2C2] bg-[#FDF1F1] px-3.5 py-2.5 text-xs font-medium text-[#9B2C2C]">
              {error}
            </div>
          )}

          <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => onComplete({ goToProducts: false, targetAmountFCFA: null })}
              className="px-4 py-2.5 min-h-[44px] rounded-xl border border-[#E1E8EF] bg-white hover:bg-[#F4F7FA] text-xs font-semibold text-[#617282]"
            >
              Passer pour l&apos;instant
            </button>
            <button
              type="submit"
              className="px-5 py-2.5 min-h-[44px] rounded-xl bg-[#087E83] hover:bg-[#06666A] text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2"
            >
              <span>{wantsProducts ? 'Enregistrer mes marchandises' : 'Accéder au tableau de bord'}</span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
