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
              style={{
                backgroundColor: openedStep ? '#D1FAE5' : '#DBEAFE',
                color: openedStep ? '#047857' : '#1D4ED8',
              }}
            >
              {openedStep ? <Check className="w-5 h-5" /> : <Smartphone className="w-5 h-5" />}
            </div>
            <div>
              <p
                className="text-[11px] font-bold uppercase tracking-wide"
                style={{ color: openedStep ? '#047857' : '#B45309' }}
              >
                {openedStep ? 'Lien de mise à jour ouvert' : 'Mise à jour disponible'}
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
            onClick={handleDismiss}
            aria-label="Fermer l'alerte de mise à jour"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border"
            style={{ backgroundColor: '#F8FAFC', borderColor: '#E2E8F0', color: '#475569' }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {!openedStep ? (
          <>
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
                target={isNative ? undefined : '_blank'}
                rel={isNative ? undefined : 'noopener noreferrer'}
                onClick={handleStartUpdate}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-3 min-h-[46px] text-sm font-semibold rounded-xl transition-opacity hover:opacity-95"
                style={{ backgroundColor: '#1D4ED8', color: '#FFFFFF' }}
              >
                <Download className="w-4 h-4 shrink-0" />
                <span>Mettre à jour maintenant</span>
              </a>
              <button
                type="button"
                onClick={handleDismiss}
                className="px-4 py-3 min-h-[46px] text-xs font-semibold rounded-xl border"
                style={{ backgroundColor: '#F8FAFC', borderColor: '#CBD5E1', color: '#334155' }}
              >
                Plus tard
              </button>
            </div>
          </>
        ) : (
          <div className="space-y-3">
            <div
              className="rounded-xl border px-3.5 py-3 text-xs leading-relaxed"
              style={{ backgroundColor: '#ECFDF5', borderColor: '#A7F3D0', color: '#065F46' }}
            >
              La mise à jour <strong>v{release.latestAppVersion}</strong> a été lancée. Si votre navigateur ou l&apos;aperçu bloque l&apos;ouverture automatique, ouvrez ou copiez le lien ci-dessous, puis fermez cette fenêtre (elle ne reviendra plus pour cette version).
            </div>

            <div
              className="rounded-xl border px-3 py-2 text-[11px] font-mono break-all select-all"
              style={{ backgroundColor: '#F8FAFC', borderColor: '#E2E8F0', color: '#334155' }}
            >
              {safeUrl}
            </div>

            <div className="flex flex-wrap gap-2">
              <a
                href={safeUrl}
                target={isNative ? undefined : '_blank'}
                rel={isNative ? undefined : 'noopener noreferrer'}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 min-h-[44px] text-xs font-semibold rounded-xl"
                style={{ backgroundColor: '#1D4ED8', color: '#FFFFFF' }}
              >
                <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                <span>Rouvrir le lien</span>
              </a>
              <button
                type="button"
                onClick={() => void handleCopyUrl()}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 min-h-[44px] text-xs font-semibold rounded-xl border"
                style={{ backgroundColor: '#F8FAFC', borderColor: '#CBD5E1', color: '#080E1E' }}
              >
                {copied ? <Check className="w-3.5 h-3.5" style={{ color: '#059669' }} /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Lien copié' : 'Copier le lien'}</span>
              </button>
              <button
                type="button"
                onClick={handleDismiss}
                className="w-full sm:w-auto px-4 py-2.5 min-h-[44px] text-xs font-semibold rounded-xl border"
                style={{ backgroundColor: '#0F172A', borderColor: '#0F172A', color: '#FFFFFF' }}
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
