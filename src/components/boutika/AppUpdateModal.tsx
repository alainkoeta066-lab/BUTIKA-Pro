import React from 'react';
import { Download, Smartphone, X } from 'lucide-react';
import { APP_VERSION, type AppReleaseInfo, sanitizeUpdateUrl } from '../../utils/appVersion';

interface Props {
  release: AppReleaseInfo;
  onDismiss: () => void;
}

export const AppUpdateModal: React.FC<Props> = ({ release, onDismiss }) => {
  const safeUrl = sanitizeUpdateUrl(release.apkDownloadUrl);
  if (!safeUrl) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="app-update-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(8, 14, 30, 0.72)' }}
    >
      <div
        className="w-full max-w-md rounded-2xl border p-6 space-y-4 shadow-xl"
        style={{ backgroundColor: '#FFFFFF', borderColor: '#CBD5E1', color: '#080E1E' }}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
              style={{ backgroundColor: '#DBEAFE', color: '#1D4ED8' }}
            >
              <Smartphone className="w-5 h-5" />
            </div>
            <div>
              <p
                className="text-[11px] font-bold uppercase tracking-wide"
                style={{ color: '#B45309' }}
              >
                Mise à jour disponible
              </p>
              <h2
                id="app-update-modal-title"
                className="text-base font-display font-bold"
                style={{ color: '#080E1E' }}
              >
                BOUTIKA AI v{release.latestAppVersion}
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={onDismiss}
            aria-label="Fermer l'alerte de mise à jour"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border"
            style={{ backgroundColor: '#F8FAFC', borderColor: '#E2E8F0', color: '#475569' }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs leading-relaxed" style={{ color: '#334155' }}>
          Une nouvelle version (<strong className="font-mono">v{release.latestAppVersion}</strong>) est prête pour votre appareil (version installée :{' '}
          <strong className="font-mono">v{APP_VERSION}</strong>). Téléchargez-la pour profiter des dernières corrections sans perdre vos données.
        </p>

        {release.releaseNotes && release.releaseNotes.trim() && (
          <div
            className="rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed"
            style={{ backgroundColor: '#F8FAFC', borderColor: '#E2E8F0', color: '#080E1E' }}
          >
            <p className="font-semibold mb-1" style={{ color: '#1E293B' }}>
              Nouveautés :
            </p>
            <p>{release.releaseNotes.trim()}</p>
          </div>
        )}

        <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
          <a
            href={safeUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-3 min-h-[46px] text-sm font-semibold rounded-xl transition-opacity hover:opacity-95"
            style={{ backgroundColor: '#1D4ED8', color: '#FFFFFF' }}
          >
            <Download className="w-4 h-4 shrink-0" />
            <span>Mettre à jour maintenant</span>
          </a>
          <button
            type="button"
            onClick={onDismiss}
            className="px-4 py-3 min-h-[46px] text-xs font-semibold rounded-xl border"
            style={{ backgroundColor: '#F8FAFC', borderColor: '#CBD5E1', color: '#334155' }}
          >
            Plus tard
          </button>
        </div>
      </div>
    </div>
  );
};
