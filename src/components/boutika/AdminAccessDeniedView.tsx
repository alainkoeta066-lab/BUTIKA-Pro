import React from 'react';
import { ArrowLeft, Lock, ShieldAlert, Store } from 'lucide-react';
import { BoutikaLogo } from './BoutikaLogo';

interface Props {
  reason: 'unauthenticated' | 'merchant' | 'employee' | 'unverified';
  onBackToHome: () => void;
  onGoToMerchant?: () => void;
}

export const AdminAccessDeniedView: React.FC<Props> = ({
  reason,
  onBackToHome,
  onGoToMerchant,
}) => {
  const detailText =
    reason === 'unauthenticated'
      ? 'Cette console d’administration est strictement privée et inaccessible sans session propriétaire vérifiée côté serveur.'
      : reason === 'employee'
        ? 'Votre session est associée à un profil employé. L’accès à l’administration de la plateforme est strictement interdit.'
        : reason === 'unverified'
          ? 'Votre adresse Google n’est pas vérifiée ou n’est pas autorisée à administrer la plateforme.'
          : 'Votre compte commerçant ne dispose pas des droits de propriétaire de la plateforme. Cette tentative d’accès direct a été journalisée.';

  return (
    <div className="min-h-screen bg-[#17324D] text-white flex flex-col">
      <header className="border-b border-[#25476B] bg-[#17324D]">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <BoutikaLogo dark />
          <button
            type="button"
            onClick={onBackToHome}
            className="inline-flex items-center gap-1.5 min-h-[44px] px-3 py-2 text-xs font-semibold text-[#D5E1EC] hover:text-white rounded-xl border border-[#25476B] bg-[#102438]"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Retour à l’accueil</span>
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-4 sm:p-6">
        <div
          role="alert"
          data-testid="admin-access-denied"
          className="max-w-md w-full rounded-xl border border-[#C34242] bg-[#102438] p-6 sm:p-8 space-y-5 shadow-2xl"
        >
          <div className="flex items-start gap-3.5">
            <div className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0 border border-[#C34242] bg-[#4A1818] text-[#FAD4D4]">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <p className="text-xs font-semibold uppercase tracking-wide text-[#F28B8B]">
                Zone strictement privée
              </p>
              <h1 className="text-xl font-display font-bold text-white">Accès refusé</h1>
            </div>
          </div>

          <div className="rounded-xl border border-[#25476B] bg-[#17324D] p-4 space-y-2 text-xs text-[#D5E1EC] leading-relaxed">
            <p className="flex items-center gap-2 font-semibold text-white">
              <Lock className="w-3.5 h-3.5 text-[#F28B8B] shrink-0" />
              <span>Console réservée exclusivement au propriétaire de BOUTIKA-GESTION</span>
            </p>
            <p>{detailText}</p>
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
            {onGoToMerchant && (
              <button
                type="button"
                onClick={onGoToMerchant}
                className="flex-1 inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2.5 text-xs font-semibold rounded-xl border border-[#25476B] bg-[#17324D] hover:bg-[#1E4163] text-white transition-colors"
              >
                <Store className="w-4 h-4" />
                <span>Ouvrir ma boutique</span>
              </button>
            )}
            <button
              type="button"
              onClick={onBackToHome}
              className="flex-1 inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2.5 text-xs font-semibold rounded-xl bg-[#087E83] hover:bg-[#06696D] text-white transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Retour à l’application</span>
            </button>
          </div>
        </div>
      </main>
    </div>
  );
};
