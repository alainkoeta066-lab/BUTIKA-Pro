import React from 'react';
import { Download, ShieldCheck, Smartphone, X } from 'lucide-react';
import { APP_VERSION, type AppReleaseInfo, sanitizeUpdateUrl } from '../../utils/appVersion';

interface Props {
  release: AppReleaseInfo;
  onStartPublicAutoUpdate: (release: AppReleaseInfo) => void;
  onAcknowledge: (action: 'started' | 'dismissed', persistOnly?: boolean) => void;
  onClose: () => void;
}

export const AppUpdateModal: React.FC<Props> = ({
  release,
  onStartPublicAutoUpdate,
  onAcknowledge,
  onClose,
}) => {
  const hasPublicApk = sanitizeUpdateUrl(release.apkDownloadUrl) !== null;

  const handleStartUpdate = () => {
    onAcknowledge('started', false);
    onStartPublicAutoUpdate(release);
  };

  const handleDismiss = () => {
    onAcknowledge('dismissed', false);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="app-update-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0B1F33]/60"
    >
      <div className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-xl border border-[#DCE4ED] bg-white p-5 sm:p-6 space-y-4 shadow-xl text-[#0F2336]">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border bg-[#EDF4FC] border-[#C1D7EE] text-[#1D5CA4]">
              <Smartphone className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs font-semibold text-[#1D5CA4]">Mise à jour disponible</p>
              <h2
                id="app-update-modal-title"
                className="text-base font-display font-bold text-[#0B1F33]"
              >
                BOUTIKA-GESTION v{release.latestAppVersion}
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Fermer l'alerte de mise à jour"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border bg-[#F1F5F9] border-[#DCE4ED] text-[#5A6B7C] hover:bg-[#DCE4ED] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs leading-relaxed text-[#0F2336]">
          Une nouvelle version (<strong className="font-mono">v{release.latestAppVersion}</strong>) est prête pour votre appareil (version installée :{' '}
          <strong className="font-mono">v{APP_VERSION}</strong>). En cliquant ci-dessous, vous serez ramené sur la page publique de{' '}
          <strong>BOUTIKA-GESTION</strong> pour lancer le{' '}
          {hasPublicApk
            ? 'téléchargement automatique de la mise à jour.'
            : 'téléchargement et l’installation automatique.'}
        </p>

        <div className="rounded-xl border border-[#B6DFCA] bg-[#ECF7F1] px-3.5 py-2.5 flex items-start gap-2.5 text-xs leading-relaxed text-[#0F2336]">
          <ShieldCheck className="w-4 h-4 text-[#16794B] shrink-0 mt-0.5" />
          <p>
            <strong className="text-[#0B1F33]">Aucune perte de données :</strong> vos produits, ventes, clients et votre compte local restent intacts. Vous n&apos;avez pas besoin de vous réinscrire.
          </p>
        </div>

        {release.releaseNotes && release.releaseNotes.trim() && (
          <div className="rounded-xl border border-[#DCE4ED] bg-[#F1F5F9] px-3.5 py-2.5 text-xs leading-relaxed text-[#0F2336]">
            <p className="font-semibold mb-1 text-[#0B1F33]">Nouveautés :</p>
            <p>{release.releaseNotes.trim()}</p>
          </div>
        )}

        <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
          <button
            type="button"
            onClick={handleStartUpdate}
            className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-3 min-h-[46px] text-sm font-semibold rounded-xl bg-[#0B1F33] hover:bg-[#1E4163] text-white transition-colors"
          >
            <Download className="w-4 h-4 shrink-0" />
            <span>Mettre à jour maintenant</span>
          </button>
          <button
            type="button"
            onClick={handleDismiss}
            className="px-4 py-3 min-h-[46px] text-xs font-semibold rounded-xl border border-[#DCE4ED] bg-[#F1F5F9] hover:bg-[#DCE4ED] text-[#0F2336] transition-colors"
          >
            Plus tard
          </button>
        </div>
      </div>
    </div>
  );
};
