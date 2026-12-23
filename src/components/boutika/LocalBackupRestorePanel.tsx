import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  Download,
  Eye,
  EyeOff,
  FileKey2,
  HardDrive,
  Lock,
  Share2,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { evaluateBackupReminder } from '../../services/localShopDatabase';
import type { EncryptedShopBackupPreview } from '../../types/boutika';
import type { ParseBackupResult as LegacyParseBackupResult } from '../../utils/backup';
import {
  decryptEncryptedShopBackup,
  encryptShopBackupBundle,
  inspectBackupFileContent,
  saveEncryptedBackupToDevice,
  shareEncryptedBackupFile,
  validateBackupPassword,
  type FullEncryptedShopBundle,
} from '../../utils/encryptedBackup';
import { useDelayedValidation } from '../../hooks/useDelayedValidation';
import { ValidationSpinner } from './ValidationSpinner';
import { StatusBadge, TrustCallout } from './ui/TrustPrimitives';

export type RestoreBackupMode = 'replace_current' | 'import_isolated';

interface Props {
  bundleForExport: FullEncryptedShopBundle;
  lastBackupAt: string | null;
  isCloudMode: boolean;
  cloudUserEmail?: string | null;
  isOnline: boolean;
  onMarkBackupExported: (exportedAtIso: string) => void;
  onRestoreEncryptedBundle: (
    bundle: FullEncryptedShopBundle,
    mode: RestoreBackupMode,
  ) => Promise<{ ok: boolean; text: string }>;
  onRestoreLegacyJson?: (rawJson: string) => LegacyParseBackupResult;
  onBackupLocalShopToCloud?: () => Promise<{ ok: boolean; text: string }>;
}

function formatFrenchDate(iso: string | null): string {
  if (!iso) return 'Aucune sauvegarde enregistrée';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  try {
    return new Intl.DateTimeFormat('fr-FR', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(ms));
  } catch {
    return iso.slice(0, 16).replace('T', ' ');
  }
}

export const LocalBackupRestorePanel: React.FC<Props> = ({
  bundleForExport,
  lastBackupAt,
  isCloudMode,
  cloudUserEmail = null,
  isOnline,
  onMarkBackupExported,
  onRestoreEncryptedBundle,
  onRestoreLegacyJson,
  onBackupLocalShopToCloud,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { isPending, isPendingKey, runWithMinDelay } = useDelayedValidation();

  // Export chiffré
  const [exportPass, setExportPass] = useState('');
  const [exportPassConfirm, setExportPassConfirm] = useState('');
  const [showExportPass, setShowExportPass] = useState(false);
  const [lastGeneratedExport, setLastGeneratedExport] = useState<{
    filename: string;
    serialized: string;
    nativeUri?: string;
  } | null>(null);
  const [exportFeedback, setExportFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // Import / Restauration
  const [pendingRawFile, setPendingRawFile] = useState<{
    fileName: string;
    content: string;
    kind: 'encrypted-v2' | 'legacy-json-v1';
  } | null>(null);
  const [decryptPassword, setDecryptPassword] = useState('');
  const [showDecryptPassword, setShowDecryptPassword] = useState(false);
  const [decryptedPreview, setDecryptedPreview] = useState<{
    bundle: FullEncryptedShopBundle;
    preview: EncryptedShopBackupPreview;
  } | null>(null);
  const [restoreFeedback, setRestoreFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [cloudFeedback, setCloudFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const reminder = useMemo(
    () =>
      evaluateBackupReminder({
        lastBackupAt,
        productsCount: bundleForExport.products.length,
        salesCount: bundleForExport.sales.length,
      }),
    [lastBackupAt, bundleForExport.products.length, bundleForExport.sales.length],
  );

  const handleExportEncrypted = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isPending) return;
    setExportFeedback(null);

    const passCheck = validateBackupPassword(exportPass);
    if (!passCheck.valid) {
      setExportFeedback({ ok: false, text: passCheck.reason || 'Mot de passe invalide.' });
      return;
    }
    if (exportPass.trim() !== exportPassConfirm.trim()) {
      setExportFeedback({
        ok: false,
        text: 'Les deux saisies du mot de passe de sauvegarde ne correspondent pas.',
      });
      return;
    }

    await runWithMinDelay('export-encrypted-backup', async () => {
      try {
        const exportedAtIso = new Date().toISOString();
        const { serialized, filename } = await encryptShopBackupBundle(
          { ...bundleForExport, exportedAt: exportedAtIso },
          exportPass,
        );
        const saved = await saveEncryptedBackupToDevice({
          filename,
          serializedContent: serialized,
        });
        if (saved.cancelled) {
          setExportFeedback({ ok: false, text: saved.message });
          return;
        }
        if (!saved.ok) {
          setLastGeneratedExport({ filename, serialized });
          setExportFeedback({ ok: false, text: saved.message });
          return;
        }

        setLastGeneratedExport({
          filename,
          serialized,
          nativeUri: saved.nativeUri,
        });
        onMarkBackupExported(exportedAtIso);
        setExportPass('');
        setExportPassConfirm('');
        setExportFeedback({ ok: true, text: saved.message });
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Erreur lors du chiffrement de la sauvegarde.';
        setExportFeedback({ ok: false, text: msg });
      }
    });
  };

  const handlePickRestoreFile = (file: File) => {
    setRestoreFeedback(null);
    setDecryptedPreview(null);
    setPendingRawFile(null);
    setDecryptPassword('');

    const reader = new FileReader();
    reader.onload = () => {
      const raw = typeof reader.result === 'string' ? reader.result : '';
      const inspected = inspectBackupFileContent(raw);
      if (inspected.kind === 'invalid') {
        setRestoreFeedback({ ok: false, text: inspected.error });
        return;
      }
      if (inspected.kind === 'legacy-json-v1') {
        if (onRestoreLegacyJson) {
          const res = onRestoreLegacyJson(raw);
          setRestoreFeedback(
            res.ok
              ? {
                  ok: true,
                  text: `Ancienne sauvegarde JSON restaurée : ${res.backup.data.boutique.name} (${res.backup.data.products.length} produits, ${res.backup.data.sales.length} ventes). Pensez à créer une nouvelle sauvegarde chiffrée (.boutika).`,
                }
              : { ok: false, text: res.error },
          );
          return;
        }
      }
      setPendingRawFile({
        fileName: file.name,
        content: raw,
        kind: inspected.kind,
      });
    };
    reader.readAsText(file);
  };

  const handleDecryptPreview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingRawFile || isPending) return;
    setRestoreFeedback(null);

    await runWithMinDelay('decrypt-backup-preview', async () => {
      const res = await decryptEncryptedShopBackup(pendingRawFile.content, decryptPassword);
      if (res.ok === false) {
        setRestoreFeedback({ ok: false, text: res.error });
        return;
      }
      setDecryptedPreview({ bundle: res.bundle, preview: res.preview });
    });
  };

  const handleConfirmRestore = async (mode: RestoreBackupMode) => {
    if (!decryptedPreview || isPending) return;
    setRestoreFeedback(null);

    await runWithMinDelay('apply-backup-restore', async () => {
      const res = await onRestoreEncryptedBundle(decryptedPreview.bundle, mode);
      setRestoreFeedback(res);
      if (res.ok) {
        setPendingRawFile(null);
        setDecryptedPreview(null);
        setDecryptPassword('');
      }
    });
  };

  return (
    <section className="rounded-xl border border-[#DCE4ED] bg-white p-5 sm:p-6 shadow-xs space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-[#DCE4ED] pb-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#EFF5FB] border border-[#C6DAEE] text-[#0B1F33] flex items-center justify-center shrink-0">
            <FileKey2 className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <h2 className="text-base font-display font-bold text-[#0B1F33]">
              Sauvegarder et récupérer ma boutique
            </h2>
            <p className="text-xs text-[#5A6B7C]">
              Dernière sauvegarde chiffrée :{' '}
              <strong className="text-[#0F2336] font-mono">
                {formatFrenchDate(lastBackupAt)}
              </strong>
            </p>
          </div>
        </div>

        <StatusBadge
          tone={
            reminder.level === 'ok'
              ? 'success'
              : reminder.level === 'overdue'
                ? 'danger'
                : 'warning'
          }
          icon={
            reminder.level === 'ok' ? (
              <CheckCircle2 className="w-3.5 h-3.5" />
            ) : (
              <AlertTriangle className="w-3.5 h-3.5" />
            )
          }
        >
          {reminder.level === 'ok'
            ? 'Sauvegarde à jour'
            : reminder.level === 'overdue'
              ? `À sauvegarder (${reminder.daysSinceLastBackup} j)`
              : 'Aucune sauvegarde externe'}
        </StatusBadge>
      </div>

      {/* Messages clairs obligatoires pour rassurer et responsabiliser sans dépendance Cloud */}
      <div className="rounded-xl border border-[#C6DAEE] bg-[#F1F5F9] p-4 grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs text-[#0F2336]">
        <div className="flex items-start gap-2">
          <HardDrive className="w-4 h-4 text-[#0B1F33] shrink-0 mt-0.5" />
          <span>Votre boutique est enregistrée sur cet appareil.</span>
        </div>
        <div className="flex items-start gap-2">
          <CheckCircle2 className="w-4 h-4 text-[#16794B] shrink-0 mt-0.5" />
          <span>Aucune connexion Internet nécessaire pour les ventes classiques.</span>
        </div>
        <div className="flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-[#A67617] shrink-0 mt-0.5" />
          <span>
            Pensez à sauvegarder vos données pour les récupérer en cas de perte du téléphone.
          </span>
        </div>
        <div className="flex items-start gap-2">
          <ShieldCheck className="w-4 h-4 text-[#1D5CA4] shrink-0 mt-0.5" />
          <span>Votre fichier de sauvegarde doit être conservé sur un autre support.</span>
        </div>
      </div>

      {reminder.level !== 'ok' && (
        <TrustCallout tone="warning" icon={<AlertTriangle className="w-4 h-4" />}>
          <p className="text-xs font-medium">{reminder.message}</p>
        </TrustCallout>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* Colonne 1 : Exportation chiffrée */}
        <form
          id="local-backup-export-section"
          onSubmit={(e) => void handleExportEncrypted(e)}
          className="rounded-xl border border-[#DCE4ED] bg-[#FAFBFD] p-4 sm:p-5 space-y-4"
        >
          <div className="space-y-1">
            <h3 className="text-sm font-display font-bold text-[#0B1F33] flex items-center gap-2">
              <Lock className="w-4 h-4 text-[#1D5CA4]" />
              <span>1. Créer une sauvegarde chiffrée (.boutika)</span>
            </h3>
            <p className="text-xs text-[#5A6B7C] leading-relaxed">
              Vos produits, ventes, clients, dettes, dépenses et paramètres sont chiffrés en{' '}
              <strong>AES-256</strong> avec votre mot de passe. Ce mot de passe n’est jamais
              enregistré dans l’application.
            </p>
          </div>

          <div className="space-y-3">
            <div>
              <label
                htmlFor="backup-export-pass"
                className="block text-xs font-medium text-[#0F2336] mb-1"
              >
                Mot de passe de sauvegarde (min. 6 caractères) *
              </label>
              <div className="relative">
                <input
                  id="backup-export-pass"
                  type={showExportPass ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={exportPass}
                  onChange={(e) => setExportPass(e.target.value)}
                  placeholder="Choisissez un mot de passe secret"
                  className="w-full pl-3.5 pr-10 py-2.5 text-sm rounded-xl border border-[#DCE4ED] bg-white text-[#0F2336] focus:outline-none focus:ring-2 focus:ring-[#1D5CA4]"
                />
                <button
                  type="button"
                  onClick={() => setShowExportPass((v) => !v)}
                  aria-label="Afficher ou masquer le mot de passe"
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#5A6B7C] hover:text-[#0B1F33]"
                >
                  {showExportPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="backup-export-pass-confirm"
                className="block text-xs font-medium text-[#0F2336] mb-1"
              >
                Confirmer le mot de passe *
              </label>
              <input
                id="backup-export-pass-confirm"
                type={showExportPass ? 'text' : 'password'}
                autoComplete="new-password"
                value={exportPassConfirm}
                onChange={(e) => setExportPassConfirm(e.target.value)}
                placeholder="Retapez le mot de passe"
                className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#DCE4ED] bg-white text-[#0F2336] focus:outline-none focus:ring-2 focus:ring-[#1D5CA4]"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              disabled={isPending}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] text-xs font-semibold rounded-xl bg-[#0B1F33] hover:bg-[#1E4163] text-white disabled:opacity-70 transition-colors"
            >
              {isPendingKey('export-encrypted-backup') ? (
                <>
                  <ValidationSpinner size="sm" />
                  <span>Chiffrement en cours…</span>
                </>
              ) : (
                <>
                  <Download className="w-4 h-4" />
                  <span>Exporter sauvegarde chiffrée</span>
                </>
              )}
            </button>

            {lastGeneratedExport && (
              <button
                type="button"
                onClick={() =>
                  void shareEncryptedBackupFile({
                    filename: lastGeneratedExport.filename,
                    serializedContent: lastGeneratedExport.serialized,
                    nativeUri: lastGeneratedExport.nativeUri,
                  }).then((r) => setExportFeedback({ ok: r.ok, text: r.message }))
                }
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 min-h-[44px] text-xs font-semibold rounded-xl border border-[#C6DAEE] bg-white hover:bg-[#EFF5FB] text-[#1D5CA4] transition-colors"
              >
                <Share2 className="w-4 h-4" />
                <span>Partager / Copier</span>
              </button>
            )}
          </div>

          {exportFeedback && (
            <TrustCallout tone={exportFeedback.ok ? 'success' : 'danger'}>
              <p className="text-xs font-medium">{exportFeedback.text}</p>
            </TrustCallout>
          )}
        </form>

        {/* Colonne 2 : Restauration depuis fichier chiffré */}
        <div className="rounded-xl border border-[#DCE4ED] bg-[#FAFBFD] p-4 sm:p-5 space-y-4">
          <div className="space-y-1">
            <h3 className="text-sm font-display font-bold text-[#0B1F33] flex items-center gap-2">
              <Upload className="w-4 h-4 text-[#1D5CA4]" />
              <span>2. Restaurer depuis un fichier (.boutika)</span>
            </h3>
            <p className="text-xs text-[#5A6B7C] leading-relaxed">
              Récupérez votre boutique après un changement ou une réinitialisation de téléphone.
              Un aperçu est affiché avant toute modification.
            </p>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept=".boutika,application/json,.json"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) handlePickRestoreFile(file);
              e.target.value = '';
            }}
          />

          <button
            type="button"
            disabled={isPending}
            onClick={() => fileInputRef.current?.click()}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] text-xs font-semibold rounded-xl border border-[#C6DAEE] bg-white hover:bg-[#EFF5FB] text-[#0B1F33] transition-colors"
          >
            <Upload className="w-4 h-4 text-[#1D5CA4]" />
            <span>
              {pendingRawFile
                ? `Fichier choisi : ${pendingRawFile.fileName}`
                : 'Choisir un fichier .boutika (ou .json)'}
            </span>
          </button>

          {pendingRawFile && !decryptedPreview && (
            <form onSubmit={(e) => void handleDecryptPreview(e)} className="space-y-3">
              <div>
                <label
                  htmlFor="backup-decrypt-pass"
                  className="block text-xs font-medium text-[#0F2336] mb-1"
                >
                  Mot de passe du fichier de sauvegarde *
                </label>
                <div className="relative">
                  <input
                    id="backup-decrypt-pass"
                    type={showDecryptPassword ? 'text' : 'password'}
                    value={decryptPassword}
                    onChange={(e) => setDecryptPassword(e.target.value)}
                    placeholder="Mot de passe utilisé lors de l’export"
                    className="w-full pl-3.5 pr-10 py-2.5 text-sm rounded-xl border border-[#DCE4ED] bg-white text-[#0F2336] focus:outline-none focus:ring-2 focus:ring-[#1D5CA4]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowDecryptPassword((v) => !v)}
                    aria-label="Afficher ou masquer le mot de passe"
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#5A6B7C] hover:text-[#0B1F33]"
                  >
                    {showDecryptPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={isPending || !decryptPassword.trim()}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] text-xs font-semibold rounded-xl bg-[#1D5CA4] hover:bg-[#1F538C] text-white disabled:opacity-60 transition-colors"
              >
                {isPendingKey('decrypt-backup-preview') ? (
                  <>
                    <ValidationSpinner size="sm" />
                    <span>Vérification &amp; déchiffrement…</span>
                  </>
                ) : (
                  <span>Vérifier le fichier et voir l’aperçu</span>
                )}
              </button>
            </form>
          )}

          {decryptedPreview && (
            <div className="rounded-xl border border-[#16794B] bg-white p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold text-[#16794B] flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Sauvegarde authentifiée — Aperçu</span>
                </p>
                <span className="text-xs font-mono text-[#5A6B7C]">
                  {formatFrenchDate(decryptedPreview.preview.exportedAt)}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs border-y border-[#DCE4ED] py-2.5">
                <div>
                  <p className="text-[#5A6B7C]">Boutique</p>
                  <p className="font-semibold text-[#0B1F33]">
                    {decryptedPreview.preview.boutiqueName}
                  </p>
                </div>
                <div>
                  <p className="text-[#5A6B7C]">Propriétaire</p>
                  <p className="font-semibold text-[#0B1F33]">
                    {decryptedPreview.preview.ownerName}
                  </p>
                </div>
                <div>
                  <p className="text-[#5A6B7C]">Téléphone / Ville</p>
                  <p className="font-mono text-[#0F2336]">
                    {decryptedPreview.preview.phone || '—'} · {decryptedPreview.preview.city}
                  </p>
                </div>
                <div>
                  <p className="text-[#5A6B7C]">Contenu vérifié</p>
                  <p className="font-mono font-semibold text-[#0B1F33] tabular-nums">
                    {decryptedPreview.preview.productsCount} prod. ·{' '}
                    {decryptedPreview.preview.salesCount} ventes ·{' '}
                    {decryptedPreview.preview.clientsCount} clients
                  </p>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <button
                  type="button"
                  disabled={isPending}
                  onClick={() => void handleConfirmRestore('replace_current')}
                  className="flex-1 px-3.5 py-2.5 min-h-[44px] text-xs font-semibold rounded-xl bg-[#16794B] hover:bg-[#12623D] text-white transition-colors"
                >
                  Remplacer la boutique actuelle
                </button>
                <button
                  type="button"
                  disabled={isPending}
                  onClick={() => void handleConfirmRestore('import_isolated')}
                  className="flex-1 px-3.5 py-2.5 min-h-[44px] text-xs font-semibold rounded-xl border border-[#1D5CA4] bg-[#EFF5FB] hover:bg-[#E2ECF7] text-[#0B1F33] transition-colors"
                >
                  Importer en boutique séparée
                </button>
              </div>
            </div>
          )}

          {restoreFeedback && (
            <TrustCallout tone={restoreFeedback.ok ? 'success' : 'danger'}>
              <p className="text-xs font-medium">{restoreFeedback.text}</p>
            </TrustCallout>
          )}
        </div>
      </div>

      {isCloudMode && cloudUserEmail && (
        <p className="text-xs text-[#16794B] font-medium">
          Sauvegarde distante active sur <strong>{cloudUserEmail}</strong>. Vous pouvez également
          exporter une sauvegarde chiffrée hors ligne (.boutika) à tout moment.
        </p>
      )}

      {cloudFeedback && (
        <TrustCallout tone={cloudFeedback.ok ? 'success' : 'danger'}>
          <p className="text-xs font-medium">{cloudFeedback.text}</p>
        </TrustCallout>
      )}
    </section>
  );
};
