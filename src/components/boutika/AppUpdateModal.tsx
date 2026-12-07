import React, { useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Check, Copy, Download, ExternalLink, Smartphone, X } from 'lucide-react';
import { APP_VERSION, type AppReleaseInfo, sanitizeUpdateUrl } from '../../utils/appVersion';

interface Props {
  release: AppReleaseInfo;
  onAcknowledge: (action: 'started' | 'dismissed', persistOnly?: boolean) => void;
  onClose: () => void;
}

export const AppUpdateModal: React.FC<Props> = ({ release, onAcknowledge, onClose }) => {
  const [openedStep, setOpenedStep] = useState(false);
  const [copied, setCopied] = useState(false);
  const safeUrl = sanitizeUpdateUrl(release.apkDownloadUrl);
  if (!safeUrl) return null;

  const isNative = Capacitor.isNativePlatform();

  const handleStartUpdate = () => {
    // Persiste immédiatement dans le stockage local avant de montrer la confirmation,
    // sans démonter le lien <a> pendant le clic pour garantir son ouverture.
    onAcknowledge('started', true);
    setOpenedStep(true);
  };

  const handleDismiss = () => {
    onAcknowledge(openedStep ? 'started' : 'dismissed', false);
    onClose();
  };

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(safeUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Presse-papiers indisponible dans certains navigateurs restreints
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="app-update-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(23, 50, 77, 0.58)' }}
    >
      <div
        className="w-full max-w-md rounded-xl border p-6 space-y-4 shadow-xl"
        style={{ backgroundColor: '#FFFFFF', borderColor: '#E1E8EF', color: '#172B3A' }}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border"
              style={{
                backgroundColor: openedStep ? '#EDF8F2' : '#EEF5FC',
                borderColor: openedStep ? '#BCE3CE' : '#C4D9EE',
                color: openedStep ? '#218653' : '#2864A5',
              }}
            >
              {openedStep ? <Check className="w-5 h-5" /> : <Smartphone className="w-5 h-5" />}
            </div>
            <div>
              <p
                className="text-xs font-semibold"
                style={{ color: openedStep ? '#218653' : '#087E83' }}
              >
                {openedStep ? 'Lien de mise à jour ouvert' : 'Mise à jour disponible'}
              </p>
              <h2
                id="app-update-modal-title"
                className="text-base font-display font-bold"
                style={{ color: '#17324D' }}
              >
                BOUTIKA-GESTION v{release.latestAppVersion}
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Fermer l'alerte de mise à jour"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border"
            style={{ backgroundColor: '#F4F7FA', borderColor: '#E1E8EF', color: '#617282' }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {!openedStep ? (
          <>
            <p className="text-xs leading-relaxed" style={{ color: '#172B3A' }}>
              Une nouvelle version (<strong className="font-mono">v{release.latestAppVersion}</strong>) est prête pour votre appareil (version installée :{' '}
              <strong className="font-mono">v{APP_VERSION}</strong>). Téléchargez-la pour profiter des dernières corrections sans perdre vos données.
            </p>

            {release.releaseNotes && release.releaseNotes.trim() && (
              <div
                className="rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed"
                style={{ backgroundColor: '#F4F7FA', borderColor: '#E1E8EF', color: '#172B3A' }}
              >
                <p className="font-semibold mb-1" style={{ color: '#17324D' }}>
                  Nouveautés :
                </p>
                <p>{release.releaseNotes.trim()}</p>
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
              <a
                href={safeUrl}
                target={isNative ? undefined : '_blank'}
                rel={isNative ? undefined : 'noopener noreferrer'}
                onClick={handleStartUpdate}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-3 min-h-[46px] text-sm font-semibold rounded-xl transition-opacity hover:opacity-95"
                style={{ backgroundColor: '#17324D', color: '#FFFFFF' }}
              >
                <Download className="w-4 h-4 shrink-0" />
                <span>Mettre à jour maintenant</span>
              </a>
              <button
                type="button"
                onClick={handleDismiss}
                className="px-4 py-3 min-h-[46px] text-xs font-semibold rounded-xl border"
                style={{ backgroundColor: '#F4F7FA', borderColor: '#E1E8EF', color: '#172B3A' }}
              >
                Plus tard
              </button>
            </div>
          </>
        ) : (
          <div className="space-y-3">
            <div
              className="rounded-xl border px-3.5 py-3 text-xs leading-relaxed"
              style={{ backgroundColor: '#EDF8F2', borderColor: '#BCE3CE', color: '#172B3A' }}
            >
              La mise à jour <strong>v{release.latestAppVersion}</strong> a été lancée. Si votre navigateur ou l&apos;aperçu bloque l&apos;ouverture automatique, ouvrez ou copiez le lien ci-dessous, puis fermez cette fenêtre (elle ne reviendra plus pour cette version).
            </div>

            <div
              className="rounded-xl border px-3 py-2 text-xs font-mono break-all select-all"
              style={{ backgroundColor: '#F4F7FA', borderColor: '#E1E8EF', color: '#172B3A' }}
            >
              {safeUrl}
            </div>

            <div className="flex flex-wrap gap-2">
              <a
                href={safeUrl}
                target={isNative ? undefined : '_blank'}
                rel={isNative ? undefined : 'noopener noreferrer'}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 min-h-[44px] text-xs font-semibold rounded-xl"
                style={{ backgroundColor: '#2864A5', color: '#FFFFFF' }}
              >
                <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                <span>Rouvrir le lien</span>
              </a>
              <button
                type="button"
                onClick={() => void handleCopyUrl()}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 min-h-[44px] text-xs font-semibold rounded-xl border"
                style={{ backgroundColor: '#F4F7FA', borderColor: '#E1E8EF', color: '#17324D' }}
              >
                {copied ? <Check className="w-3.5 h-3.5" style={{ color: '#218653' }} /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Lien copié' : 'Copier le lien'}</span>
              </button>
              <button
                type="button"
                onClick={handleDismiss}
                className="w-full sm:w-auto px-4 py-2.5 min-h-[44px] text-xs font-semibold rounded-xl border"
                style={{ backgroundColor: '#17324D', borderColor: '#17324D', color: '#FFFFFF' }}
              >
                Fermer
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
