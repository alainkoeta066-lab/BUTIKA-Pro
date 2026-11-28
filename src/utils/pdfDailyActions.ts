import { formatFCFA } from './bilan';
import { DailyActionsReport } from './boutiqueKnowledge';
import { WHATSAPP_MAX_CHARS } from './whatsapp';

const WIN_ANSI_SPECIAL: Record<string, number> = {
  '€': 0x80,
  '‚': 0x82,
  '„': 0x84,
  '…': 0x85,
  '†': 0x86,
  '‡': 0x87,
  '‰': 0x89,
  '‹': 0x8b,
  'Œ': 0x8c,
  '‘': 0x91,
  '’': 0x92,
  '“': 0x93,
  '”': 0x94,
  '•': 0x95,
  '–': 0x96,
  '—': 0x97,
  '™': 0x99,
  '›': 0x9b,
  'œ': 0x9c,
  'Ÿ': 0x9f,
};

function toWinAnsiBytes(text: string): number[] {
  const bytes: number[] = [];
  for (const ch of text) {
    const code = ch.charCodeAt(0);
    if (code >= 0x20 && code <= 0x7e) {
      bytes.push(code);
    } else if (code >= 0xa0 && code <= 0xff) {
      bytes.push(code);
    } else if (WIN_ANSI_SPECIAL[ch] !== undefined) {
      bytes.push(WIN_ANSI_SPECIAL[ch]);
    } else {
      const asciiFallback = ch
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^\x20-\x7e]/g, '?');
      for (const c of asciiFallback) {
        bytes.push(c.charCodeAt(0));
      }
    }
  }
  return bytes;
}

function pdfLiteralString(text: string): string {
  const bytes = toWinAnsiBytes(text);
  let out = '(';
  for (const b of bytes) {
    if (b === 0x28 || b === 0x29 || b === 0x5c) {
      out += `\\${String.fromCharCode(b)}`;
    } else if (b < 0x20 || b > 0x7e) {
      out += `\\${b.toString(8).padStart(3, '0')}`;
    } else {
      out += String.fromCharCode(b);
    }
  }
  out += ')';
  return out;
}

function wrapLine(text: string, maxChars: number): string[] {
  const cleaned = text.replace(/\r?\n/g, ' ').trim();
  if (cleaned.length <= maxChars) return [cleaned];

  const words = cleaned.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    if (!current) {
      if (word.length <= maxChars) {
        current = word;
      } else {
        lines.push(word.slice(0, maxChars));
        current = word.slice(maxChars);
      }
      continue;
    }

    if (current.length + 1 + word.length <= maxChars) {
      current = `${current} ${word}`;
    } else {
      lines.push(current);
      current = word.length <= maxChars ? word : word.slice(0, maxChars);
    }
  }

  if (current) lines.push(current);
  return lines;
}

interface PdfLineSpec {
  text: string;
  font: 'F1' | 'F2';
  size: number;
  colorRgb?: [number, number, number];
  spaceAfter: number;
}

export interface DailyPdfContext {
  boutiqueName: string;
  ownerName: string;
  city: string;
  whatsappPhone: string;
  generatedAtStamp: string;
  isDemo: boolean;
}

export function generateDailyActionsPdf(
  report: DailyActionsReport,
  ctx: DailyPdfContext,
): Uint8Array {
  const specs: PdfLineSpec[] = [];

  const pushHeading = (title: string) => {
    specs.push({
      text: title,
      font: 'F2',
      size: 11,
      colorRgb: [0.031, 0.055, 0.118],
      spaceAfter: 16,
    });
  };

  const pushBullet = (text: string, colorRgb: [number, number, number] = [0.15, 0.18, 0.24]) => {
    const wrapped = wrapLine(text, 88);
    wrapped.forEach((line, idx) => {
      specs.push({
        text: idx === 0 ? `- ${line}` : `  ${line}`,
        font: 'F1',
        size: 9.5,
        colorRgb,
        spaceAfter: idx === wrapped.length - 1 ? 14 : 12,
      });
    });
  };

  // Résumé du jour
  pushHeading(`RESUME DE LA JOURNEE DU ${report.date}`);
  pushBullet(
    `Ventes validees : ${report.validatedSales.length} (${formatFCFA(report.totalRevenue)}) | Annulees : ${report.cancelledSales.length} (${formatFCFA(report.totalCancelled)})`,
  );
  pushBullet(
    `Depenses enregistrees : ${report.expenses.length} (${formatFCFA(report.totalExpenses)}) | Commandes : ${report.orders.length} | Mouvements stock : ${report.movements.length}`,
  );
  pushBullet(`Total des actions enregistrees aujourd'hui : ${report.totalActionsCount}`);

  specs.push({ text: '', font: 'F1', size: 8, spaceAfter: 8 });

  // 1. Ventes validées
  pushHeading(`1. VENTES VALIDEES (${report.validatedSales.length})`);
  if (report.validatedSales.length === 0) {
    pushBullet('Aucune vente validee enregistree pour cette date.', [0.4, 0.45, 0.52]);
  } else {
    for (const s of report.validatedSales) {
      pushBullet(
        `${s.time} | #${s.id} | ${s.clientName} | ${s.itemsSummary} | ${s.paymentMethod} : ${formatFCFA(s.total)}`,
      );
    }
  }

  specs.push({ text: '', font: 'F1', size: 8, spaceAfter: 6 });

  // 2. Ventes annulées
  pushHeading(`2. VENTES ANNULEES (${report.cancelledSales.length})`);
  if (report.cancelledSales.length === 0) {
    pushBullet('Aucune vente annulee pour cette date.', [0.4, 0.45, 0.52]);
  } else {
    for (const s of report.cancelledSales) {
      pushBullet(
        `${s.time} | #${s.id} | ${s.clientName} | ${formatFCFA(s.total)} (${s.cancelReason || 'Annulee'})`,
        [0.7, 0.15, 0.15],
      );
    }
  }

  specs.push({ text: '', font: 'F1', size: 8, spaceAfter: 6 });

  // 3. Commandes
  pushHeading(`3. COMMANDES DU JOUR (${report.orders.length})`);
  if (report.orders.length === 0) {
    pushBullet('Aucune commande creee pour cette date.', [0.4, 0.45, 0.52]);
  } else {
    for (const o of report.orders) {
      pushBullet(
        `${o.time} | #${o.id} | ${o.clientName} | ${o.itemsSummary} | ${o.status} : ${formatFCFA(o.total)}`,
      );
    }
  }

  specs.push({ text: '', font: 'F1', size: 8, spaceAfter: 6 });

  // 4. Mouvements de stock
  pushHeading(`4. MOUVEMENTS DE STOCK (${report.movements.length})`);
  if (report.movements.length === 0) {
    pushBullet('Aucun mouvement de stock enregistre pour cette date.', [0.4, 0.45, 0.52]);
  } else {
    for (const m of report.movements) {
      const sign = m.quantityDelta > 0 ? `+${m.quantityDelta}` : String(m.quantityDelta);
      pushBullet(`${m.time} | ${m.type} | ${m.productName} (${sign}) | ${m.reason}`);
    }
  }

  specs.push({ text: '', font: 'F1', size: 8, spaceAfter: 6 });

  // 5. Dépenses
  pushHeading(`5. DEPENSES DU JOUR (${report.expenses.length})`);
  if (report.expenses.length === 0) {
    pushBullet('Aucune depense enregistree pour cette date.', [0.4, 0.45, 0.52]);
  } else {
    for (const e of report.expenses) {
      pushBullet(`${e.category} | ${e.label} : ${formatFCFA(e.amount)}`);
    }
  }

  // Paginer les instructions PDF (A4 595 x 842)
  const pagesContent: string[] = [];
  let pageOps: string[] = [];
  let y = 730;

  const startNewPage = (isFirst: boolean) => {
    const ops: string[] = [];
    if (isFirst) {
      // Bandeau sombre d'en-tête (#080E1E)
      ops.push('0.031 0.055 0.118 rg');
      ops.push('0 760 595 82 re f');
      ops.push('1 1 1 rg');
      ops.push(`BT /F2 15 Tf 40 808 Td ${pdfLiteralString(`BOUTIKA AI - Actions du jour (${report.date})`)} Tj ET`);
      ops.push('0.82 0.86 0.92 rg');
      ops.push(
        `BT /F1 9.5 Tf 40 790 Td ${pdfLiteralString(
          `Boutique : ${ctx.boutiqueName} (${ctx.city}) | Proprietaire : ${ctx.ownerName}`,
        )} Tj ET`,
      );
      ops.push(
        `BT /F1 8.5 Tf 40 774 Td ${pdfLiteralString(
          `WhatsApp : ${ctx.whatsappPhone || 'Non configure'} | Genere : ${ctx.generatedAtStamp}${
            ctx.isDemo ? ' | MODE DEMO : donnees fictives' : ''
          }`,
        )} Tj ET`,
      );
      y = 735;
    } else {
      ops.push('0.45 0.5 0.58 rg');
      ops.push(
        `BT /F1 8.5 Tf 40 812 Td ${pdfLiteralString(
          `BOUTIKA AI - Suite du rapport (${ctx.boutiqueName} - ${report.date})`,
        )} Tj ET`,
      );
      y = 786;
    }
    pageOps = ops;
  };

  startNewPage(true);

  for (const spec of specs) {
    if (y - spec.spaceAfter < 54) {
      pagesContent.push(pageOps.join('\n'));
      startNewPage(false);
    }

    if (spec.text) {
      const [r, g, b] = spec.colorRgb ?? [0.1, 0.12, 0.16];
      pageOps.push(`${r} ${g} ${b} rg`);
      pageOps.push(
        `BT /${spec.font} ${spec.size} Tf 40 ${y} Td ${pdfLiteralString(spec.text)} Tj ET`,
      );
    }
    y -= spec.spaceAfter;
  }

  pagesContent.push(pageOps.join('\n'));

  // Ajout pied de page numéroté sur chaque page
  const totalPages = pagesContent.length;
  const finalizedStreams = pagesContent.map((content, index) => {
    const footer = [
      '0.45 0.5 0.58 rg',
      `BT /F1 8 Tf 40 28 Td ${pdfLiteralString(
        `Page ${index + 1}/${totalPages} - ${ctx.boutiqueName} - BOUTIKA AI`,
      )} Tj ET`,
    ].join('\n');
    return `${content}\n${footer}`;
  });

  // Assemblage PDF 1.4 avec table xref exacte en octets
  const objects: string[] = [];
  // 1: Catalog, 2: Pages, 3: Font Helvetica, 4: Font Helvetica-Bold
  const firstPageObjId = 5;
  const pageObjIds: number[] = [];

  for (let i = 0; i < finalizedStreams.length; i += 1) {
    const pageId = firstPageObjId + i * 2;
    pageObjIds.push(pageId);
  }

  objects.push(`1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`);
  objects.push(
    `2 0 obj\n<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${
      pageObjIds.length
    } >>\nendobj\n`,
  );
  objects.push(
    `3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n`,
  );
  objects.push(
    `4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n`,
  );

  for (let i = 0; i < finalizedStreams.length; i += 1) {
    const pageId = firstPageObjId + i * 2;
    const contentId = pageId + 1;
    const stream = finalizedStreams[i];
    objects.push(
      `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`,
    );
    objects.push(
      `${contentId} 0 obj\n<< /Length ${stream.length} >>\nstream\n${stream}\nendstream\nendobj\n`,
    );
  }

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];

  for (const obj of objects) {
    offsets.push(pdf.length);
    pdf += obj;
  }

  const xrefOffset = pdf.length;
  pdf += `xref\n0 ${offsets.length}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i < offsets.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }

  pdf += `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  const out = new Uint8Array(pdf.length);
  for (let i = 0; i < pdf.length; i += 1) {
    out[i] = pdf.charCodeAt(i) & 0xff;
  }
  return out;
}

export function formatDailyActionsWhatsAppText(
  report: DailyActionsReport,
  ctx: { isDemo: boolean },
): string {
  const lines: string[] = [
    `📄 *Actions du jour (${report.date}) : ${report.boutiqueName}*`,
    '',
    `💰 Ventes validées : ${report.validatedSales.length} (${formatFCFA(report.totalRevenue)})`,
    `❌ Ventes annulées : ${report.cancelledSales.length} (${formatFCFA(report.totalCancelled)})`,
    `📦 Commandes : ${report.orders.length} · Stock : ${report.movements.length} mvt(s)`,
    `💸 Dépenses : ${report.expenses.length} (${formatFCFA(report.totalExpenses)})`,
  ];

  if (report.validatedSales.length > 0) {
    lines.push('');
    lines.push('*Détail ventes :*');
    for (const s of report.validatedSales.slice(0, 6)) {
      lines.push(`• ${s.time} ${s.clientName} — ${s.itemsSummary} (${formatFCFA(s.total)})`);
    }
    if (report.validatedSales.length > 6) {
      lines.push(`… et ${report.validatedSales.length - 6} autre(s) vente(s) dans le PDF.`);
    }
  }

  if (report.expenses.length > 0) {
    lines.push('');
    lines.push('*Détail dépenses :*');
    for (const e of report.expenses.slice(0, 4)) {
      lines.push(`• ${e.label} (${formatFCFA(e.amount)})`);
    }
  }

  if (report.totalActionsCount === 0) {
    lines.push('');
    lines.push('Aucune action enregistrée à cette date.');
  }

  lines.push('');
  lines.push('📎 Joignez le fichier PDF téléchargé pour l’historique complet.');

  if (ctx.isDemo) {
    lines.push('BOUTIKA AI (démo : données fictives)');
  }

  const joined = lines.join('\n');
  return joined.length <= WHATSAPP_MAX_CHARS ? joined : joined.slice(0, WHATSAPP_MAX_CHARS);
}
