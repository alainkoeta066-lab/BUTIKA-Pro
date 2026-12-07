import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { DateKey } from './bilan';
import { DailyActionsReport } from './boutiqueKnowledge';
import {
  DailyPdfContext,
  generateDailyActionsPdf,
  validatePdfBytes,
} from './pdfDailyActions';

export interface SavedLocalPdfResult {
  ok: boolean;
  fileName: string;
  uri?: string;
  byteLength: number;
  storage: 'capacitor_cache' | 'web_memory' | 'error';
  error?: string;
}

export interface SharePdfOutcome {
  status: 'shared' | 'downloaded_fallback' | 'cancelled' | 'error';
  message: string;
  fileName: string;
  nativeUri?: string;
}

export function buildDailyPdfFileName(date: DateKey, boutiqueId?: string): string {
  const safeDate = String(date || 'bilan').replace(/[^0-9A-Za-z_-]/g, '');
  if (!boutiqueId) {
    return `boutika-actions-${safeDate}.pdf`;
  }
  const safeShop = boutiqueId.replace(/[^0-9A-Za-z_-]/g, '').slice(0, 24);
  return safeShop ? `boutika-bilan-${safeShop}-${safeDate}.pdf` : `boutika-actions-${safeDate}.pdf`;
}

export function uint8ArrayToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  if (typeof btoa === 'function') {
    return btoa(binary);
  }
  return Buffer.from(bytes).toString('base64');
}

export async function saveDailyPdfLocally(params: {
  fileName: string;
  bytes: Uint8Array;
}): Promise<SavedLocalPdfResult> {
  const { fileName, bytes } = params;
  if (!validatePdfBytes(bytes)) {
    return {
      ok: false,
      fileName,
      byteLength: bytes?.length ?? 0,
      storage: 'error',
      error: 'Le fichier PDF généré est vide ou invalide.',
    };
  }

  if (Capacitor.isNativePlatform()) {
    try {
      const base64 = uint8ArrayToBase64(bytes);
      const writeRes = await Filesystem.writeFile({
        path: fileName,
        data: base64,
        directory: Directory.Cache,
        recursive: true,
      });
      const uri =
        writeRes.uri ||
        (
          await Filesystem.getUri({
            path: fileName,
            directory: Directory.Cache,
          })
        ).uri;
      if (!uri) {
        return {
          ok: false,
          fileName,
          byteLength: bytes.length,
          storage: 'error',
          error: 'Impossible d’obtenir le chemin local du PDF sur Android.',
        };
      }
      return {
        ok: true,
        fileName,
        uri,
        byteLength: bytes.length,
        storage: 'capacitor_cache',
      };
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'Erreur stockage local Android';
      return {
        ok: false,
        fileName,
        byteLength: bytes.length,
        storage: 'error',
        error: `Échec de l’enregistrement local du PDF : ${reason}`,
      };
    }
  }

  return {
    ok: true,
    fileName,
    byteLength: bytes.length,
    storage: 'web_memory',
  };
}

export function downloadPdfBytes(
  fileName: string,
  bytes: Uint8Array,
): { ok: boolean; fileName: string; message: string } {
  try {
    if (!validatePdfBytes(bytes)) {
      return {
        ok: false,
        fileName,
        message: 'Le fichier PDF généré est invalide.',
      };
    }
    const buffer = bytes.slice().buffer;
    const blob = new Blob([buffer], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
    return {
      ok: true,
      fileName,
      message: `PDF « ${fileName} » généré et téléchargé sur l’appareil.`,
    };
  } catch {
    return {
      ok: false,
      fileName,
      message: 'Impossible de télécharger le PDF sur cet appareil.',
    };
  }
}

export function downloadDailyActionsPdf(
  report: DailyActionsReport,
  ctx: DailyPdfContext,
): { ok: boolean; fileName: string; message: string } {
  const fileName = `boutika-actions-${report.date}.pdf`;
  try {
    const bytes = generateDailyActionsPdf(report, ctx);
    return downloadPdfBytes(fileName, bytes);
  } catch {
    return {
      ok: false,
      fileName,
      message: 'Impossible de générer le PDF sur cet appareil.',
    };
  }
}

function isShareCancelError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  if (err.name === 'AbortError') return true;
  const msg = err.message.toLowerCase();
  return msg.includes('cancel') || msg.includes('abort');
}

export async function sharePreparedDailyPdf(params: {
  fileName: string;
  bytes: Uint8Array;
  nativeUri?: string;
  title: string;
  summaryText: string;
}): Promise<SharePdfOutcome> {
  const { fileName, bytes, title, summaryText } = params;
  if (!validatePdfBytes(bytes)) {
    return {
      status: 'error',
      fileName,
      message: 'Impossible de partager : le PDF généré est invalide ou corrompu.',
    };
  }

  // 1. Partage natif Android via Capacitor (@capacitor/filesystem + @capacitor/share)
  if (Capacitor.isNativePlatform()) {
    let targetUri = params.nativeUri;
    if (!targetUri) {
      const saved = await saveDailyPdfLocally({ fileName, bytes });
      if (!saved.ok || !saved.uri) {
        return {
          status: 'error',
          fileName,
          message:
            saved.error ||
            'Impossible d’enregistrer le PDF localement avant le partage Android.',
        };
      }
      targetUri = saved.uri;
    }

    try {
      const can = await Share.canShare();
      if (!can.value) {
        return {
          status: 'error',
          fileName,
          nativeUri: targetUri,
          message: 'Le partage natif Android n’est pas disponible sur cet appareil.',
        };
      }

      await Share.share({
        title,
        text: summaryText,
        files: [targetUri],
        dialogTitle: 'Partager le bilan PDF sur WhatsApp',
      });

      return {
        status: 'shared',
        fileName,
        nativeUri: targetUri,
        message:
          'Feuille de partage ouverte avec le PDF joint : choisissez WhatsApp, le destinataire, puis confirmez manuellement l’envoi.',
      };
    } catch (err) {
      if (isShareCancelError(err)) {
        return {
          status: 'cancelled',
          fileName,
          nativeUri: targetUri,
          message: 'Partage annulé avant envoi sur WhatsApp.',
        };
      }

      // Réessayer une réécriture en cache si le fichier temporaire a été purgé par Android
      try {
        const resaved = await saveDailyPdfLocally({ fileName, bytes });
        if (resaved.ok && resaved.uri && resaved.uri !== targetUri) {
          await Share.share({
            title,
            text: summaryText,
            files: [resaved.uri],
            dialogTitle: 'Partager le bilan PDF sur WhatsApp',
          });
          return {
            status: 'shared',
            fileName,
            nativeUri: resaved.uri,
            message:
              'Feuille de partage ouverte avec le PDF joint : choisissez WhatsApp, le destinataire, puis confirmez manuellement l’envoi.',
          };
        }
      } catch (retryErr) {
        if (isShareCancelError(retryErr)) {
          return {
            status: 'cancelled',
            fileName,
            message: 'Partage annulé avant envoi sur WhatsApp.',
          };
        }
      }

      const detail = err instanceof Error ? err.message : 'Erreur de partage Android';
      return {
        status: 'error',
        fileName,
        nativeUri: targetUri,
        message: `Le partage natif du PDF a échoué (${detail}). Vérifiez qu’une application comme WhatsApp est installée.`,
      };
    }
  }

  // 2. Navigateur / PWA : Web Share API avec pièce jointe PDF si supporté
  try {
    const buffer = bytes.slice().buffer;
    const file = new File([buffer], fileName, { type: 'application/pdf' });
    const nav = typeof navigator !== 'undefined' ? navigator : null;

    if (
      nav &&
      typeof nav.share === 'function' &&
      typeof nav.canShare === 'function' &&
      nav.canShare({ files: [file] })
    ) {
      await nav.share({
        title,
        text: summaryText,
        files: [file],
      });
      return {
        status: 'shared',
        fileName,
        message:
          'Fenêtre de partage ouverte avec le PDF joint : choisissez WhatsApp et confirmez manuellement l’envoi.',
      };
    }

    const dl = downloadPdfBytes(fileName, bytes);
    if (!dl.ok) {
      return {
        status: 'error',
        fileName,
        message: dl.message,
      };
    }
    return {
      status: 'downloaded_fallback',
      fileName,
      message: `Ce navigateur ne permet pas de joindre directement un fichier PDF : « ${fileName} » a été téléchargé. Ouvrez WhatsApp avec le bouton ci-contre et joignez ce fichier manuellement.`,
    };
  } catch (err) {
    if (isShareCancelError(err)) {
      return {
        status: 'cancelled',
        fileName,
        message: 'Partage annulé par l’utilisateur.',
      };
    }
    const dl = downloadPdfBytes(fileName, bytes);
    return {
      status: dl.ok ? 'downloaded_fallback' : 'error',
      fileName,
      message: dl.ok
        ? `PDF « ${fileName} » téléchargé. Ouvrez WhatsApp et joignez ce fichier manuellement.`
        : dl.message,
    };
  }
}

export async function shareDailyActionsPdf(
  report: DailyActionsReport,
  ctx: DailyPdfContext,
  summaryText: string,
): Promise<SharePdfOutcome> {
  const fileName = `boutika-actions-${report.date}.pdf`;
  try {
    const bytes = generateDailyActionsPdf(report, ctx);
    return await sharePreparedDailyPdf({
      fileName,
      bytes,
      title: `BOUTIKA-GESTION — Bilan du ${report.date}`,
      summaryText,
    });
  } catch {
    return {
      status: 'error',
      fileName,
      message: 'Impossible de générer le PDF pour le partage.',
    };
  }
}
