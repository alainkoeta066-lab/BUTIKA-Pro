import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  HardDrive,
  Info,
  RefreshCw,
  WifiOff,
  XCircle,
} from 'lucide-react';

export type TrustTone = 'neutral' | 'info' | 'teal' | 'success' | 'warning' | 'danger';

const TONE_STYLES: Record<
  TrustTone,
  { backgroundColor: string; borderColor: string; color: string }
> = {
  neutral: {
    backgroundColor: '#F1F5F9',
    borderColor: '#DCE4ED',
    color: '#0F2336',
  },
  info: {
    backgroundColor: '#EDF4FC',
    borderColor: '#C1D7EE',
    color: '#0B1F33',
  },
  teal: {
    backgroundColor: '#EAF6F6',
    borderColor: '#B2DBDC',
    color: '#0C6F73',
  },
  success: {
    backgroundColor: '#ECF7F1',
    borderColor: '#B6DFCA',
    color: '#16794B',
  },
  warning: {
    backgroundColor: '#FCF6EA',
    borderColor: '#EAD3A1',
    color: '#A67617',
  },
  danger: {
    backgroundColor: '#FDF1F1',
    borderColor: '#ECC0C0',
    color: '#B83737',
  },
};

const TONE_DEFAULT_ICON: Record<TrustTone, React.ReactNode> = {
  neutral: <Info className="w-3.5 h-3.5 shrink-0" />,
  info: <Info className="w-3.5 h-3.5 shrink-0" />,
  teal: <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />,
  success: <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />,
  warning: <AlertTriangle className="w-3.5 h-3.5 shrink-0" />,
  danger: <XCircle className="w-3.5 h-3.5 shrink-0" />,
};

export const StatusBadge: React.FC<{
  tone: TrustTone;
  label?: React.ReactNode;
  children?: React.ReactNode;
  icon?: React.ReactNode;
  className?: string;
}> = ({ tone, label, children, icon, className = '' }) => {
  const palette = TONE_STYLES[tone];
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-semibold leading-tight whitespace-nowrap ${className}`}
      style={{
        backgroundColor: palette.backgroundColor,
        borderColor: palette.borderColor,
        color: palette.color,
      }}
    >
      {icon ?? TONE_DEFAULT_ICON[tone]}
      <span>{label ?? children}</span>
    </span>
  );
};

export const TrustCallout: React.FC<{
  tone: TrustTone;
  title?: string;
  children: React.ReactNode;
  action?: React.ReactNode;
  icon?: React.ReactNode;
  className?: string;
}> = ({ tone, title, children, action, icon, className = '' }) => {
  const palette = TONE_STYLES[tone];
  return (
    <div
      className={`rounded-xl border px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${className}`}
      style={{
        backgroundColor: palette.backgroundColor,
        borderColor: palette.borderColor,
        color: '#172B3A',
      }}
    >
      <div className="flex items-start gap-2.5 min-w-0">
        <span className="mt-0.5 shrink-0" style={{ color: palette.color }}>
          {icon ?? TONE_DEFAULT_ICON[tone]}
        </span>
        <div className="min-w-0 space-y-0.5 text-xs sm:text-sm leading-relaxed">
          {title && (
            <p className="font-semibold" style={{ color: '#172B3A' }}>
              {title}
            </p>
          )}
          <div style={{ color: '#172B3A' }}>{children}</div>
        </div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
};

export const FieldError: React.FC<{ message?: string | null; id?: string }> = ({
  message,
  id,
}) => {
  if (!message) return null;
  return (
    <p
      id={id}
      role="alert"
      className="mt-1.5 inline-flex items-start gap-1.5 text-xs font-medium"
      style={{ color: '#C34242' }}
    >
      <XCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
      <span>{message}</span>
    </p>
  );
};

export interface TrustSyncBannerProps {
  isOnline: boolean;
  isSimulatedOffline?: boolean;
  isCloudMode: boolean;
  cloudSyncing?: boolean;
  lastSyncedLabel?: string | null;
  storageWarning?: boolean;
  onOpenSettings?: () => void;
}

export const TrustSyncBanner: React.FC<TrustSyncBannerProps> = ({
  isOnline,
  isSimulatedOffline = false,
  isCloudMode,
  cloudSyncing = false,
  lastSyncedLabel = null,
  storageWarning = false,
  onOpenSettings,
}) => {
  if (storageWarning) {
    return (
      <div
        className="rounded-xl border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
        style={{
          backgroundColor: '#FDF1F1',
          borderColor: '#EFC2C2',
          color: '#172B3A',
        }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <AlertTriangle className="w-4 h-4 shrink-0" style={{ color: '#C34242' }} />
          <span>
            <strong style={{ color: '#C34242' }}>Stockage durable indisponible :</strong> les données
            récentes peuvent ne pas survivre à la fermeture de l’application. Exportez une sauvegarde maintenant.
          </span>
        </div>
        {onOpenSettings && (
          <button
            type="button"
            onClick={onOpenSettings}
            className="px-3 py-1.5 min-h-[36px] text-xs font-semibold rounded-lg border whitespace-nowrap"
            style={{
              backgroundColor: '#FFFFFF',
              borderColor: '#EFC2C2',
              color: '#C34242',
            }}
          >
            Sauvegarder maintenant
          </button>
        )}
      </div>
    );
  }

  if (!isOnline) {
    return (
      <div
        className="rounded-xl border px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
        style={{
          backgroundColor: '#FDF7EC',
          borderColor: '#EDD4A2',
          color: '#172B3A',
        }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <WifiOff className="w-4 h-4 shrink-0" style={{ color: '#B7791F' }} />
          <span>
            <strong style={{ color: '#B7791F' }}>
              {isSimulatedOffline ? 'Mode hors ligne simulé' : 'Hors ligne'} :
            </strong>{' '}
            vos ventes, produits et dettes restent enregistrés localement sur cet appareil.
          </span>
        </div>
        <span className="text-xs font-medium shrink-0" style={{ color: '#617282' }}>
          Reprise automatique dès le retour du réseau
        </span>
      </div>
    );
  }

  if (isCloudMode && cloudSyncing) {
    return (
      <div
        className="rounded-xl border px-3.5 py-2 flex items-center justify-between gap-2 text-xs"
        style={{
          backgroundColor: '#EEF5FC',
          borderColor: '#C4D9EE',
          color: '#17324D',
        }}
      >
        <div className="flex items-center gap-2">
          <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" style={{ color: '#2864A5' }} />
          <span className="font-medium">Synchronisation sécurisée avec le Cloud en cours…</span>
        </div>
      </div>
    );
  }

  if (isCloudMode) {
    return (
      <div
        className="rounded-xl border px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
        style={{
          backgroundColor: '#FFFFFF',
          borderColor: '#E1E8EF',
          color: '#172B3A',
        }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <Cloud className="w-4 h-4 shrink-0" style={{ color: '#218653' }} />
          <span className="font-medium" style={{ color: '#172B3A' }}>
            Données synchronisées avec votre sauvegarde Cloud
          </span>
        </div>
        {lastSyncedLabel && (
          <span className="text-xs font-mono tabular-nums shrink-0" style={{ color: '#617282' }}>
            Dernière mise à jour : {lastSyncedLabel}
          </span>
        )}
      </div>
    );
  }

  return (
    <div
      className="rounded-xl border px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
      style={{
        backgroundColor: '#FFFFFF',
        borderColor: '#DCE4ED',
        color: '#0F2336',
      }}
    >
      <div className="flex items-center gap-2 min-w-0">
        <HardDrive className="w-4 h-4 shrink-0" style={{ color: '#16794B' }} />
        <span>
          <strong style={{ color: '#0B1F33' }}>Coffre local sécurisé :</strong> vos opérations sont
          enregistrées hors ligne sur cet appareil.
        </span>
      </div>
      {onOpenSettings && (
        <button
          type="button"
          onClick={onOpenSettings}
          className="text-xs font-semibold hover:underline shrink-0"
          style={{ color: '#1D5CA4' }}
        >
          Sauvegarde (.boutika)
        </button>
      )}
    </div>
  );
};
