import { DailyActionsReport } from './boutiqueKnowledge';
import { DailyPdfContext, generateDailyActionsPdf } from './pdfDailyActions';

export function downloadDailyActionsPdf(
  report: DailyActionsReport,
  ctx: DailyPdfContext,
): { ok: boolean; fileName: string; message: string } {
  const fileName = `boutika-actions-${report.date}.pdf`;
  try {
    const bytes = generateDailyActionsPdf(report, ctx);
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

export async function shareDailyActionsPdf(
  report: DailyActionsReport,
  ctx: DailyPdfContext,
  summaryText: string,
): Promise<{
  status: 'shared' | 'downloaded_fallback' | 'cancelled' | 'error';
  message: string;
}> {
  const fileName = `boutika-actions-${report.date}.pdf`;
  try {
    const bytes = generateDailyActionsPdf(report, ctx);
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
        title: `BOUTIKA AI — Actions du ${report.date}`,
        text: summaryText,
        files: [file],
      });
      return {
        status: 'shared',
        message: 'Fenêtre de partage ouverte : choisissez WhatsApp pour envoyer le PDF.',
      };
    }

    const dl = downloadDailyActionsPdf(report, ctx);
    if (!dl.ok) {
      return {
        status: 'error',
        message: dl.message,
      };
    }
    return {
      status: 'downloaded_fallback',
      message: `Le navigateur/APK ne permet pas l’envoi direct de fichier PDF : le PDF « ${fileName} » a été téléchargé. Ouvrez WhatsApp avec le bouton ci-contre et joignez ce fichier.`,
    };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return {
        status: 'cancelled',
        message: 'Partage annulé par l’utilisateur.',
      };
    }
    const dl = downloadDailyActionsPdf(report, ctx);
    return {
      status: dl.ok ? 'downloaded_fallback' : 'error',
      message: dl.ok
        ? `PDF « ${fileName} » téléchargé. Ouvrez WhatsApp et joignez le fichier téléchargé.`
        : dl.message,
    };
  }
}
