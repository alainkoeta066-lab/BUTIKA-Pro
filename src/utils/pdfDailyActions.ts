import { type BilanReport, formatFCFA } from './bilan';
import { DailyActionsReport } from './boutiqueKnowledge';
import type { ClientDebtsSummary } from './credits';
import { WHATSAPP_MAX_CHARS } from './whatsapp';

type Rgb = readonly [number, number, number];
type FontRef = 'F1' | 'F2';
type TextAlign = 'left' | 'right' | 'center';

const PAGE_W = 595;
const PAGE_H = 842;
const MARGIN_X = 32;
const CONTENT_W = PAGE_W - MARGIN_X * 2; // 531 pt
const BOTTOM_SAFE_Y = 48;

const COLOR_NAVY: Rgb = [0.031, 0.055, 0.118]; // #080E1E
const COLOR_SLATE_DARK: Rgb = [0.059, 0.09, 0.165]; // #0F172A
const COLOR_INK: Rgb = [0.118, 0.161, 0.231]; // #1E293B
const COLOR_MUTED: Rgb = [0.392, 0.455, 0.545]; // #64748B
const COLOR_ROYAL: Rgb = [0.114, 0.306, 0.847]; // #1D4ED8
const COLOR_EMERALD: Rgb = [0.016, 0.471, 0.341]; // #047857
const COLOR_CRIMSON: Rgb = [0.725, 0.11, 0.11]; // #B91C1C
const COLOR_GOLD: Rgb = [0.851, 0.467, 0.024]; // #D97706
const COLOR_GOLD_BRIGHT: Rgb = [0.961, 0.62, 0.043]; // #F59E0B
const COLOR_GOLD_LIGHT: Rgb = [1.0, 0.984, 0.922]; // #FFFBEB
const COLOR_EMERALD_LIGHT: Rgb = [0.941, 0.992, 0.957]; // #F0FDF4
const COLOR_BLUE_LIGHT: Rgb = [0.937, 0.965, 1.0]; // #EFF6FF
const COLOR_CRIMSON_LIGHT: Rgb = [0.996, 0.949, 0.949]; // #FEF2F2
const COLOR_ZEBRA: Rgb = [0.973, 0.98, 0.988]; // #F8FAFC
const COLOR_WHITE: Rgb = [1, 1, 1];
const COLOR_GRID: Rgb = [0.796, 0.835, 0.882]; // #CBD5E1
const COLOR_HEADER_DIVIDER: Rgb = [0.24, 0.3, 0.42];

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
        .replace(/[^\x20-\x7e]/g, '-');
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

function fmtNum(n: number): string {
  return Number(n.toFixed(3)).toString();
}

function rgbFill(c: Rgb): string {
  return `${fmtNum(c[0])} ${fmtNum(c[1])} ${fmtNum(c[2])} rg`;
}

function rgbStroke(c: Rgb): string {
  return `${fmtNum(c[0])} ${fmtNum(c[1])} ${fmtNum(c[2])} RG`;
}

/**
 * Estimation fidèle de la largeur d'un texte Helvetica / Helvetica-Bold en points PDF
 * afin de caler les bordures, alignements à droite et retours à la ligne dans les cellules.
 */
function estimateTextWidth(text: string, font: FontRef, size: number): number {
  const boldFactor = font === 'F2' ? 1.07 : 1.0;
  let units = 0;
  for (const ch of text) {
    if ('iIlj1!|.,:; \''.includes(ch)) {
      units += 0.28;
    } else if ('ftrt()-/[]'.includes(ch)) {
      units += 0.36;
    } else if ('mwMW@%&'.includes(ch)) {
      units += 0.84;
    } else if (ch >= 'A' && ch <= 'Z') {
      units += 0.67;
    } else if (ch >= '0' && ch <= '9') {
      units += 0.56;
    } else {
      units += 0.53;
    }
  }
  return units * size * boldFactor;
}

function wrapTextToWidth(text: string, font: FontRef, size: number, maxWidth: number): string[] {
  const cleaned = text.replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim();
  if (!cleaned) return ['—'];
  if (estimateTextWidth(cleaned, font, size) <= maxWidth) return [cleaned];

  const words = cleaned.split(' ');
  const lines: string[] = [];
  let current = '';

  const pushOversizedWord = (word: string) => {
    let chunk = '';
    for (const ch of word) {
      if (estimateTextWidth(chunk + ch, font, size) > maxWidth && chunk.length > 0) {
        lines.push(chunk);
        chunk = ch;
      } else {
        chunk += ch;
      }
    }
    if (chunk) current = chunk;
  };

  for (const word of words) {
    if (!current) {
      if (estimateTextWidth(word, font, size) <= maxWidth) {
        current = word;
      } else {
        pushOversizedWord(word);
      }
      continue;
    }

    const candidate = `${current} ${word}`;
    if (estimateTextWidth(candidate, font, size) <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = '';
      if (estimateTextWidth(word, font, size) <= maxWidth) {
        current = word;
      } else {
        pushOversizedWord(word);
      }
    }
  }

  if (current) lines.push(current);
  return lines.length > 0 ? lines : ['—'];
}

export interface DailyPdfStockSummary {
  totalProductsCount: number;
  outOfStock: { name: string; quantity: number }[];
  lowStockOnly: { name: string; quantity: number; alertThreshold?: number }[];
}

export interface DailyPdfContext {
  boutiqueName: string;
  ownerName: string;
  city: string;
  whatsappPhone: string;
  generatedAtStamp: string;
  isLocalMode: boolean;
  bilan?: BilanReport;
  stockSummary?: DailyPdfStockSummary;
  creditsSummary?: ClientDebtsSummary;
  dataStatusNotice?: string;
}

export function validatePdfBytes(bytes: Uint8Array | null | undefined): boolean {
  if (!(bytes instanceof Uint8Array) || bytes.length < 256) return false;
  const header = String.fromCharCode(...bytes.slice(0, 8));
  if (!header.startsWith('%PDF-')) return false;
  const tailSlice = bytes.slice(Math.max(0, bytes.length - 32));
  const tail = String.fromCharCode(...tailSlice);
  return tail.includes('%%EOF');
}

interface TableColumn {
  header: string;
  width: number;
  align?: TextAlign;
}

interface TableRow {
  cells: string[];
  tint?: 'normal' | 'danger';
}

class PdfCanvasBuilder {
  private pages: string[] = [];
  private ops: string[] = [];
  public y = 0;

  constructor(private readonly reportDate: string, private readonly ctx: DailyPdfContext) {
    this.startPage(true);
  }

  public startPage(isFirst: boolean): void {
    if (this.ops.length > 0) {
      this.pages.push(this.ops.join('\n'));
    }
    this.ops = [];

    if (isFirst) {
      // Bandeau exécutif bleu nuit (#080E1E) + filet doré (#F59E0B)
      this.fillRect(0, 756, PAGE_W, 86, COLOR_NAVY);
      this.fillRect(0, 753, PAGE_W, 3, COLOR_GOLD_BRIGHT);

      // Titres à gauche
      this.drawText(
        MARGIN_X,
        822,
        'BOUTIKA-GESTION  •  RAPPORT JOURNALIER OFFICIEL',
        'F2',
        8,
        COLOR_GOLD_BRIGHT,
      );
      this.drawText(
        MARGIN_X,
        801,
        `Bilan & Actions du ${this.reportDate}`,
        'F2',
        15,
        COLOR_WHITE,
      );
      this.drawText(
        MARGIN_X,
        782,
        `Boutique : ${this.ctx.boutiqueName} (${this.ctx.city})`,
        'F1',
        9,
        [0.886, 0.91, 0.941],
      );
      this.drawText(
        MARGIN_X,
        767,
        `Propriétaire / Gérant : ${this.ctx.ownerName}`,
        'F1',
        8.5,
        [0.643, 0.706, 0.788],
      );

      // Encadré droit méta & statut
      const boxX = PAGE_W - MARGIN_X - 186;
      const boxY = 764;
      const boxW = 186;
      const boxH = 66;
      this.fillAndStrokeRect(boxX, boxY, boxW, boxH, [0.067, 0.106, 0.212], COLOR_GOLD, 0.8);
      this.drawText(
        boxX + 10,
        boxY + 50,
        `WhatsApp : ${this.ctx.whatsappPhone || 'Non configuré'}`,
        'F1',
        8,
        COLOR_WHITE,
      );
      this.drawText(
        boxX + 10,
        boxY + 35,
        `Édité le : ${this.ctx.generatedAtStamp}`,
        'F1',
        7.8,
        [0.796, 0.835, 0.882],
      );
      const badgeColor: Rgb = this.ctx.isLocalMode ? COLOR_GOLD_BRIGHT : [0.204, 0.827, 0.6];
      this.drawText(
        boxX + 10,
        boxY + 15,
        this.ctx.isLocalMode ? 'MODE LOCAL • BOUTIKA-GESTION' : 'BOUTIQUE CERTIFIÉE • BOUTIKA-GESTION',
        'F2',
        7.4,
        badgeColor,
      );

      this.y = 742;
    } else {
      // En-tête compact des pages suivantes
      this.fillRect(0, 808, PAGE_W, 34, COLOR_NAVY);
      this.fillRect(0, 806, PAGE_W, 2, COLOR_GOLD_BRIGHT);
      this.drawText(
        MARGIN_X,
        821,
        `BOUTIKA-GESTION — Suite du rapport (${this.ctx.boutiqueName} • ${this.reportDate})`,
        'F2',
        9.5,
        COLOR_WHITE,
      );
      this.drawText(
        PAGE_W - MARGIN_X - 110,
        821,
        `Édité : ${this.ctx.generatedAtStamp}`,
        'F1',
        7.8,
        [0.796, 0.835, 0.882],
      );
      this.y = 790;
    }
  }

  public ensureSpace(neededHeight: number): boolean {
    if (this.y - neededHeight < BOTTOM_SAFE_Y) {
      this.startPage(false);
      return true;
    }
    return false;
  }

  public fillRect(x: number, yBottom: number, w: number, h: number, fill: Rgb): void {
    this.ops.push(`${rgbFill(fill)}\n${fmtNum(x)} ${fmtNum(yBottom)} ${fmtNum(w)} ${fmtNum(h)} re f`);
  }

  public strokeRect(
    x: number,
    yBottom: number,
    w: number,
    h: number,
    stroke: Rgb,
    lineWidth = 0.6,
  ): void {
    this.ops.push(
      `${fmtNum(lineWidth)} w\n${rgbStroke(stroke)}\n${fmtNum(x)} ${fmtNum(yBottom)} ${fmtNum(w)} ${fmtNum(h)} re S`,
    );
  }

  public fillAndStrokeRect(
    x: number,
    yBottom: number,
    w: number,
    h: number,
    fill: Rgb,
    stroke: Rgb,
    lineWidth = 0.7,
  ): void {
    this.ops.push(
      `${fmtNum(lineWidth)} w\n${rgbFill(fill)}\n${rgbStroke(stroke)}\n${fmtNum(x)} ${fmtNum(yBottom)} ${fmtNum(w)} ${fmtNum(h)} re B`,
    );
  }

  public drawLine(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    stroke: Rgb,
    lineWidth = 0.5,
  ): void {
    this.ops.push(
      `${fmtNum(lineWidth)} w\n${rgbStroke(stroke)}\n${fmtNum(x1)} ${fmtNum(y1)} m ${fmtNum(x2)} ${fmtNum(y2)} l S`,
    );
  }

  public drawText(
    x: number,
    yBaseline: number,
    text: string,
    font: FontRef,
    size: number,
    color: Rgb,
  ): void {
    if (!text) return;
    this.ops.push(
      `${rgbFill(color)}\nBT /${font} ${fmtNum(size)} Tf ${fmtNum(x)} ${fmtNum(yBaseline)} Td ${pdfLiteralString(text)} Tj ET`,
    );
  }

  public drawKpiStrip(report: DailyActionsReport): void {
    const gap = 9;
    const cardW = (CONTENT_W - gap * 3) / 4; // 126pt
    const cardH = 44;
    const cardY = this.y - cardH;
    const netBalance = report.totalRevenue - report.totalExpenses;

    const cards: {
      label: string;
      value: string;
      sub: string;
      accent: Rgb;
      bg: Rgb;
      valueColor: Rgb;
    }[] = [
      {
        label: 'VENTES VALIDÉES',
        value: formatFCFA(report.totalRevenue),
        sub: `${report.validatedSales.length} transaction(s)`,
        accent: COLOR_EMERALD,
        bg: COLOR_EMERALD_LIGHT,
        valueColor: COLOR_EMERALD,
      },
      {
        label: 'DÉPENSES DU JOUR',
        value: formatFCFA(report.totalExpenses),
        sub: `${report.expenses.length} sortie(s) de caisse`,
        accent: COLOR_CRIMSON,
        bg: COLOR_CRIMSON_LIGHT,
        valueColor: COLOR_CRIMSON,
      },
      {
        label: 'SOLDE NET ESTIMÉ',
        value: `${netBalance > 0 ? '+' : ''}${formatFCFA(netBalance)}`,
        sub: 'Recettes - Dépenses',
        accent: COLOR_ROYAL,
        bg: COLOR_BLUE_LIGHT,
        valueColor: netBalance >= 0 ? COLOR_NAVY : COLOR_CRIMSON,
      },
      {
        label: 'ACTIVITÉ GLOBALE',
        value: `${report.totalActionsCount} action(s)`,
        sub: `Cmd: ${report.orders.length} | Stk: ${report.movements.length} | Ann: ${report.cancelledSales.length}`,
        accent: COLOR_GOLD,
        bg: COLOR_GOLD_LIGHT,
        valueColor: COLOR_NAVY,
      },
    ];

    cards.forEach((card, idx) => {
      const cx = MARGIN_X + idx * (cardW + gap);
      this.fillAndStrokeRect(cx, cardY, cardW, cardH, card.bg, COLOR_GRID, 0.7);
      this.fillRect(cx, cardY + cardH - 3, cardW, 3, card.accent);
      this.drawText(cx + 8, cardY + 30, card.label, 'F2', 6.8, COLOR_MUTED);
      this.drawText(cx + 8, cardY + 17, card.value, 'F2', 9.6, card.valueColor);
      this.drawText(cx + 8, cardY + 6, card.sub, 'F1', 6.8, COLOR_MUTED);
    });

    this.y = cardY - 14;
  }

  public drawSectionTable(params: {
    title: string;
    badgeText: string;
    accent: Rgb;
    columns: TableColumn[];
    rows: TableRow[];
    emptyMessage: string;
    totalRow?: { label: string; value: string };
  }): void {
    const headerBarH = 17;
    const theadH = 17;
    const rowFontSize = 8;
    const lineH = 9.8;
    const cellPadX = 5;

    // Espace minimal pour ne pas laisser un titre seul en bas de page
    this.ensureSpace(headerBarH + theadH + 22);

    // 1. Titre de section avec pilule colorée et badge à droite
    const titleBaseline = this.y - 11;
    this.fillRect(MARGIN_X, this.y - 13, 3.5, 11, params.accent);
    this.drawText(MARGIN_X + 9, titleBaseline, params.title, 'F2', 9.8, COLOR_NAVY);

    const badgeW = estimateTextWidth(params.badgeText, 'F2', 7.6);
    this.drawText(
      MARGIN_X + CONTENT_W - badgeW,
      titleBaseline,
      params.badgeText,
      'F2',
      7.6,
      COLOR_MUTED,
    );
    this.y -= headerBarH;

    // Cas vide : une belle cage épurée
    if (params.rows.length === 0) {
      const emptyH = 18;
      this.fillAndStrokeRect(
        MARGIN_X,
        this.y - emptyH,
        CONTENT_W,
        emptyH,
        COLOR_ZEBRA,
        COLOR_GRID,
        0.7,
      );
      this.drawText(MARGIN_X + 10, this.y - 12, params.emptyMessage, 'F1', 8.2, COLOR_MUTED);
      this.y -= emptyH + 10;
      return;
    }

    const drawTableHeader = () => {
      const topY = this.y;
      const bottomY = topY - theadH;
      this.fillAndStrokeRect(
        MARGIN_X,
        bottomY,
        CONTENT_W,
        theadH,
        COLOR_SLATE_DARK,
        COLOR_SLATE_DARK,
        0.8,
      );

      let colX = MARGIN_X;
      params.columns.forEach((col, colIdx) => {
        if (colIdx > 0) {
          this.drawLine(colX, bottomY, colX, topY, COLOR_HEADER_DIVIDER, 0.5);
        }
        const label = col.header;
        const textW = estimateTextWidth(label, 'F2', 7.8);
        let tx = colX + cellPadX;
        if (col.align === 'right') {
          tx = colX + col.width - cellPadX - textW;
        } else if (col.align === 'center') {
          tx = colX + (col.width - textW) / 2;
        }
        this.drawText(tx, bottomY + 5.5, label, 'F2', 7.8, COLOR_WHITE);
        colX += col.width;
      });

      this.y = bottomY;
    };

    drawTableHeader();

    // 2. Lignes du tableau avec grille complète ("belles cages")
    params.rows.forEach((row, rowIndex) => {
      const wrappedCells = params.columns.map((col, colIdx) =>
        wrapTextToWidth(
          row.cells[colIdx] ?? '—',
          'F1',
          rowFontSize,
          Math.max(18, col.width - cellPadX * 2),
        ),
      );

      const maxLines = Math.max(1, ...wrappedCells.map((lines) => lines.length));
      const rowH = Math.max(15.5, maxLines * lineH + 5.7);

      if (this.y - rowH < BOTTOM_SAFE_Y) {
        // Fermer le bas de la page en cours avant de sauter
        this.drawLine(MARGIN_X, this.y, MARGIN_X + CONTENT_W, this.y, COLOR_INK, 0.85);
        this.startPage(false);
        this.drawText(
          MARGIN_X,
          this.y - 10,
          `${params.title} (suite)`,
          'F2',
          9.2,
          COLOR_NAVY,
        );
        this.y -= 15;
        drawTableHeader();
      }

      const rowTop = this.y;
      const rowBottom = rowTop - rowH;
      const rowFill: Rgb =
        row.tint === 'danger'
          ? COLOR_CRIMSON_LIGHT
          : rowIndex % 2 === 1
            ? COLOR_ZEBRA
            : COLOR_WHITE;

      this.fillRect(MARGIN_X, rowBottom, CONTENT_W, rowH, rowFill);

      // Séparateurs horizontaux et verticaux de chaque cellule
      this.drawLine(MARGIN_X, rowBottom, MARGIN_X + CONTENT_W, rowBottom, COLOR_GRID, 0.5);

      let colX = MARGIN_X;
      params.columns.forEach((col, colIdx) => {
        if (colIdx > 0) {
          this.drawLine(colX, rowBottom, colX, rowTop, COLOR_GRID, 0.5);
        }

        const lines = wrappedCells[colIdx];
        const isLastCol = colIdx === params.columns.length - 1;
        const cellFont: FontRef = isLastCol && col.align === 'right' ? 'F2' : 'F1';
        const cellColor: Rgb =
          row.tint === 'danger' && isLastCol ? COLOR_CRIMSON : COLOR_INK;

        lines.forEach((line, lineIdx) => {
          const baseline = rowTop - 10.5 - lineIdx * lineH;
          const tw = estimateTextWidth(line, cellFont, rowFontSize);
          let tx = colX + cellPadX;
          if (col.align === 'right') {
            tx = colX + col.width - cellPadX - tw;
          } else if (col.align === 'center') {
            tx = colX + (col.width - tw) / 2;
          }
          this.drawText(tx, baseline, line, cellFont, rowFontSize, cellColor);
        });

        colX += col.width;
      });

      // Bordures externes gauche et droite du tableau
      this.drawLine(MARGIN_X, rowBottom, MARGIN_X, rowTop, COLOR_INK, 0.85);
      this.drawLine(
        MARGIN_X + CONTENT_W,
        rowBottom,
        MARGIN_X + CONTENT_W,
        rowTop,
        COLOR_INK,
        0.85,
      );

      this.y = rowBottom;
    });

    // 3. Ligne de total en pied de tableau
    if (params.totalRow) {
      const totalH = 17.5;
      if (this.y - totalH < BOTTOM_SAFE_Y) {
        this.drawLine(MARGIN_X, this.y, MARGIN_X + CONTENT_W, this.y, COLOR_INK, 0.85);
        this.startPage(false);
        drawTableHeader();
      }
      const totalTop = this.y;
      const totalBottom = totalTop - totalH;
      this.fillRect(MARGIN_X, totalBottom, CONTENT_W, totalH, COLOR_GOLD_LIGHT);
      this.drawLine(MARGIN_X, totalTop, MARGIN_X + CONTENT_W, totalTop, COLOR_GOLD, 0.8);
      this.drawLine(MARGIN_X, totalBottom, MARGIN_X + CONTENT_W, totalBottom, COLOR_INK, 0.9);
      this.drawLine(MARGIN_X, totalBottom, MARGIN_X, totalTop, COLOR_INK, 0.85);
      this.drawLine(
        MARGIN_X + CONTENT_W,
        totalBottom,
        MARGIN_X + CONTENT_W,
        totalTop,
        COLOR_INK,
        0.85,
      );

      this.drawText(MARGIN_X + 8, totalBottom + 5.5, params.totalRow.label, 'F2', 8.2, COLOR_NAVY);
      const valW = estimateTextWidth(params.totalRow.value, 'F2', 8.5);
      this.drawText(
        MARGIN_X + CONTENT_W - 6 - valW,
        totalBottom + 5.5,
        params.totalRow.value,
        'F2',
        8.5,
        COLOR_NAVY,
      );
      this.y = totalBottom;
    } else {
      this.drawLine(MARGIN_X, this.y, MARGIN_X + CONTENT_W, this.y, COLOR_INK, 0.85);
    }

    this.y -= 11;
  }

  public finalizePages(): string[] {
    if (this.ops.length > 0) {
      this.pages.push(this.ops.join('\n'));
      this.ops = [];
    }
    const totalPages = this.pages.length;
    return this.pages.map((content, idx) => {
      const footerLine = `${fmtNum(0.5)} w\n${rgbStroke(COLOR_GRID)}\n${MARGIN_X} 40 m ${
        MARGIN_X + CONTENT_W
      } 40 l S`;
      const leftFooter = `${rgbFill(COLOR_MUTED)}\nBT /F1 7.8 Tf ${MARGIN_X} 26 Td ${pdfLiteralString(
        `BOUTIKA-GESTION • ${this.ctx.boutiqueName} • Rapport officiel du ${this.reportDate}`,
      )} Tj ET`;
      const pageStr = `Page ${idx + 1}/${totalPages}`;
      const pageW = estimateTextWidth(pageStr, 'F2', 8);
      const rightFooter = `${rgbFill(COLOR_NAVY)}\nBT /F2 8 Tf ${fmtNum(
        MARGIN_X + CONTENT_W - pageW,
      )} 26 Td ${pdfLiteralString(pageStr)} Tj ET`;
      return `${content}\n${footerLine}\n${leftFooter}\n${rightFooter}`;
    });
  }
}

export function generateDailyActionsPdf(
  report: DailyActionsReport,
  ctx: DailyPdfContext,
): Uint8Array {
  const builder = new PdfCanvasBuilder(report.date, ctx);

  // Avis explicite si données hors ligne ou en cours de chargement
  if (ctx.dataStatusNotice && ctx.dataStatusNotice.trim().length > 0) {
    const noticeLines = wrapTextToWidth(ctx.dataStatusNotice, 'F2', 8, CONTENT_W - 20);
    const boxH = Math.max(20, noticeLines.length * 10 + 10);
    builder.ensureSpace(boxH + 8);
    const boxY = builder.y - boxH;
    builder.fillAndStrokeRect(MARGIN_X, boxY, CONTENT_W, boxH, COLOR_GOLD_LIGHT, COLOR_GOLD, 0.8);
    noticeLines.forEach((line, idx) => {
      builder.drawText(MARGIN_X + 10, builder.y - 12 - idx * 10, line, 'F2', 8, COLOR_GOLD);
    });
    builder.y = boxY - 10;
  }

  // Cartes KPI de synthèse
  builder.drawKpiStrip(report);

  // Synthèse financière issue de computeBilan (sans recalcul parallèle)
  if (ctx.bilan) {
    const b = ctx.bilan;
    const profitLabel =
      b.unknownCostLines > 0
        ? `${formatFCFA(b.netProfit)} (bénéfice partiel)`
        : formatFCFA(b.netProfit);
    builder.drawSectionTable({
      title: `SYNTHÈSE FINANCIÈRE (${b.label})`,
      badgeText: `${b.salesCount} vente(s) · Panier moyen : ${formatFCFA(b.averageBasket)}`,
      accent: COLOR_ROYAL,
      columns: [
        { header: 'Indicateur financier', width: 220, align: 'left' },
        { header: 'Précision', width: 191, align: 'left' },
        { header: 'Valeur', width: 120, align: 'right' },
      ],
      rows: [
        {
          cells: [
            'Total des ventes validées',
            `${b.salesCount} transaction(s)`,
            formatFCFA(b.revenue),
          ],
        },
        {
          cells: [
            'Coût d’achat des articles',
            b.unknownCostLines > 0 ? `${b.unknownCostLines} ligne(s) sans coût d’achat` : 'Calcul complet',
            formatFCFA(b.costOfGoods),
          ],
        },
        {
          cells: ['Marge brute estimée', 'Ventes - Coût d’achat', formatFCFA(b.grossMargin)],
        },
        {
          cells: ['Dépenses enregistrées', `${report.expenses.length} opération(s)`, formatFCFA(b.expenses)],
        },
      ],
      emptyMessage: 'Aucune donnée financière disponible.',
      totalRow: {
        label: 'BÉNÉFICE NET ESTIMÉ',
        value: profitLabel,
      },
    });
  }

  // 1. Ventes validées
  builder.drawSectionTable({
    title: `1. VENTES VALIDÉES (${report.validatedSales.length})`,
    badgeText: `Total : ${formatFCFA(report.totalRevenue)}`,
    accent: COLOR_EMERALD,
    columns: [
      { header: 'Heure', width: 42, align: 'center' },
      { header: 'Réf.', width: 54, align: 'left' },
      { header: 'Client', width: 105, align: 'left' },
      { header: 'Articles vendus', width: 175, align: 'left' },
      { header: 'Paiement', width: 75, align: 'left' },
      { header: 'Montant', width: 80, align: 'right' },
    ],
    rows: report.validatedSales.map((s) => ({
      cells: [
        s.time,
        `#${s.id}`,
        s.clientName,
        s.itemsSummary,
        s.paymentMethod,
        formatFCFA(s.total),
      ],
    })),
    emptyMessage: 'Aucune vente validée enregistrée pour cette date.',
    totalRow: {
      label: `TOTAL DES VENTES VALIDÉES (${report.validatedSales.length})`,
      value: formatFCFA(report.totalRevenue),
    },
  });

  // 2. Ventes annulées
  builder.drawSectionTable({
    title: `2. VENTES ANNULÉES (${report.cancelledSales.length})`,
    badgeText: `Total annulé : ${formatFCFA(report.totalCancelled)}`,
    accent: COLOR_CRIMSON,
    columns: [
      { header: 'Heure', width: 45, align: 'center' },
      { header: 'Réf.', width: 58, align: 'left' },
      { header: 'Client', width: 115, align: 'left' },
      { header: 'Motif / Détail', width: 228, align: 'left' },
      { header: 'Montant', width: 85, align: 'right' },
    ],
    rows: report.cancelledSales.map((s) => ({
      tint: 'danger',
      cells: [
        s.time,
        `#${s.id}`,
        s.clientName,
        s.cancelReason || s.itemsSummary || 'Annulée',
        formatFCFA(s.total),
      ],
    })),
    emptyMessage: 'Aucune vente annulée pour cette date.',
    totalRow:
      report.cancelledSales.length > 0
        ? {
            label: `TOTAL ANNULATIONS (${report.cancelledSales.length})`,
            value: formatFCFA(report.totalCancelled),
          }
        : undefined,
  });

  // 3. Commandes du jour
  builder.drawSectionTable({
    title: `3. COMMANDES DU JOUR (${report.orders.length})`,
    badgeText: `${report.orders.length} commande(s)`,
    accent: COLOR_ROYAL,
    columns: [
      { header: 'Heure', width: 42, align: 'center' },
      { header: 'Réf.', width: 54, align: 'left' },
      { header: 'Client', width: 105, align: 'left' },
      { header: 'Articles commandés', width: 175, align: 'left' },
      { header: 'Statut', width: 75, align: 'center' },
      { header: 'Montant', width: 80, align: 'right' },
    ],
    rows: report.orders.map((o) => ({
      cells: [
        o.time,
        `#${o.id}`,
        o.clientName,
        o.itemsSummary,
        o.status,
        formatFCFA(o.total),
      ],
    })),
    emptyMessage: 'Aucune commande enregistrée pour cette date.',
  });

  // 4. Mouvements de stock
  builder.drawSectionTable({
    title: `4. MOUVEMENTS DE STOCK (${report.movements.length})`,
    badgeText: `${report.movements.length} mouvement(s)`,
    accent: COLOR_GOLD,
    columns: [
      { header: 'Heure', width: 45, align: 'center' },
      { header: 'Type', width: 68, align: 'center' },
      { header: 'Produit', width: 175, align: 'left' },
      { header: 'Variation', width: 65, align: 'right' },
      { header: 'Motif', width: 178, align: 'left' },
    ],
    rows: report.movements.map((m) => ({
      cells: [
        m.time,
        m.type,
        m.productName,
        m.quantityDelta > 0 ? `+${m.quantityDelta}` : String(m.quantityDelta),
        m.reason,
      ],
    })),
    emptyMessage: 'Aucun mouvement de stock enregistré pour cette date.',
  });

  // 5. Dépenses du jour
  builder.drawSectionTable({
    title: `5. DÉPENSES DU JOUR (${report.expenses.length})`,
    badgeText: `Total : ${formatFCFA(report.totalExpenses)}`,
    accent: COLOR_CRIMSON,
    columns: [
      { header: 'Catégorie', width: 145, align: 'left' },
      { header: 'Libellé / Description', width: 296, align: 'left' },
      { header: 'Montant', width: 90, align: 'right' },
    ],
    rows: report.expenses.map((e) => ({
      cells: [e.category, e.label, formatFCFA(e.amount)],
    })),
    emptyMessage: 'Aucune dépense enregistrée pour cette date.',
    totalRow: {
      label: `TOTAL DES DÉPENSES (${report.expenses.length})`,
      value: formatFCFA(report.totalExpenses),
    },
  });

  // 6. Situation du stock & alertes (si données disponibles)
  if (ctx.stockSummary) {
    const stockRows: TableRow[] = [
      ...ctx.stockSummary.outOfStock.map((item) => ({
        tint: 'danger' as const,
        cells: [item.name, 'Rupture de stock', String(item.quantity)],
      })),
      ...ctx.stockSummary.lowStockOnly.map((item) => ({
        cells: [
          item.name,
          item.alertThreshold !== undefined
            ? `Stock bas (seuil ${item.alertThreshold})`
            : 'Stock bas',
          String(item.quantity),
        ],
      })),
    ];

    builder.drawSectionTable({
      title: `6. SITUATION DU STOCK & ALERTES (${stockRows.length})`,
      badgeText: `${ctx.stockSummary.totalProductsCount} produit(s) · ${ctx.stockSummary.outOfStock.length} rupture(s)`,
      accent: COLOR_GOLD,
      columns: [
        { header: 'Produit', width: 255, align: 'left' },
        { header: 'État du stock', width: 196, align: 'left' },
        { header: 'Quantité', width: 80, align: 'right' },
      ],
      rows: stockRows,
      emptyMessage: `Stock sain sur ${ctx.stockSummary.totalProductsCount} produit(s) : aucune rupture ni alerte.`,
    });
  }

  // 7. Informations sur les crédits clients (si données disponibles)
  if (ctx.creditsSummary) {
    const cs = ctx.creditsSummary;
    builder.drawSectionTable({
      title: `7. CRÉDITS CLIENTS EN COURS (${cs.debtors.length})`,
      badgeText: `${cs.creditSalesCount} vente(s) à crédit · Total dû : ${formatFCFA(cs.totalDebt)}`,
      accent: COLOR_ROYAL,
      columns: [
        { header: 'Client débiteur', width: 225, align: 'left' },
        { header: 'Téléphone / Ville', width: 206, align: 'left' },
        { header: 'Reste à payer', width: 100, align: 'right' },
      ],
      rows: cs.debtors.map((client) => ({
        tint: 'danger' as const,
        cells: [
          client.name,
          [client.phone, client.city].filter(Boolean).join(' · ') || '—',
          formatFCFA(client.creditBalance ?? 0),
        ],
      })),
      emptyMessage: 'Aucune créance client en cours.',
      totalRow:
        cs.debtors.length > 0
          ? {
              label: `TOTAL CRÉANCES CLIENTS (${cs.debtors.length} client(s))`,
              value: formatFCFA(cs.totalDebt),
            }
          : undefined,
    });
  }

  const finalizedStreams = builder.finalizePages();

  // Assemblage PDF 1.4 avec table xref exacte en octets
  const objects: string[] = [];
  const firstPageObjId = 5;
  const pageObjIds: number[] = [];

  for (let i = 0; i < finalizedStreams.length; i += 1) {
    pageObjIds.push(firstPageObjId + i * 2);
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
  ctx: { isLocalMode: boolean },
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

  if (ctx.isLocalMode) {
    lines.push('BOUTIKA-GESTION (Mode local)');
  }

  const joined = lines.join('\n');
  return joined.length <= WHATSAPP_MAX_CHARS ? joined : joined.slice(0, WHATSAPP_MAX_CHARS);
}
