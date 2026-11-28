import { describe, expect, it } from 'vitest';
import { DailyActionsReport } from '../boutiqueKnowledge';
import { formatDailyActionsWhatsAppText, generateDailyActionsPdf } from '../pdfDailyActions';
import { WHATSAPP_MAX_CHARS } from '../whatsapp';

const SAMPLE_REPORT: DailyActionsReport = {
  date: '2026-11-27',
  boutiqueName: 'Élégance Mode',
  validatedSales: [
    {
      id: 'VNT-01',
      time: '10:30',
      clientName: 'Ami Traoré',
      paymentMethod: 'Orange Money',
      status: 'Validée',
      total: 24000,
      itemsSummary: '2x Pagne Wax Prestige',
    },
  ],
  cancelledSales: [],
  orders: [
    {
      id: 'CMD-01',
      time: '11:00',
      clientName: 'Salimata Compaoré',
      status: 'En attente',
      paymentMethod: 'Espèces',
      total: 15000,
      itemsSummary: '1x Sac Élégance',
    },
  ],
  movements: [
    {
      id: 'MVT-01',
      time: '10:30',
      type: 'Vente',
      productName: 'Pagne Wax Prestige',
      quantityDelta: -2,
      reason: 'Vente #VNT-01',
    },
  ],
  expenses: [
    {
      id: 'DEP-01',
      label: 'Transport colis',
      category: 'Transport & Livraison',
      amount: 2500,
    },
  ],
  totalRevenue: 24000,
  totalCancelled: 0,
  totalExpenses: 2500,
  totalActionsCount: 4,
};

function bytesToAscii(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

describe('pdfDailyActions', () => {
  it('generates a structurally valid PDF 1.4 binary with all daily actions', () => {
    const bytes = generateDailyActionsPdf(SAMPLE_REPORT, {
      boutiqueName: 'Élégance Mode',
      ownerName: 'Aminata Ouédraogo',
      city: 'Ouagadougou',
      whatsappPhone: '+226 70 45 18 92',
      generatedAtStamp: '2026-11-27 18:00',
      isDemo: true,
    });

    const raw = bytesToAscii(bytes);
    expect(raw.startsWith('%PDF-1.4\n')).toBe(true);
    expect(raw.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(raw).toContain('/Type /Catalog');
    expect(raw).toContain('/Encoding /WinAnsiEncoding');
    expect(raw).toContain('VNT-01');
    expect(raw).toContain('Transport colis');
    expect(raw).toContain('24 000 F CFA');
  });

  it('paginates cleanly when there are many daily actions', () => {
    const manySales = Array.from({ length: 40 }, (_, i) => ({
      id: `VNT-${i + 1}`,
      time: '09:00',
      clientName: `Client ${i + 1}`,
      paymentMethod: 'Espèces' as const,
      status: 'Validée' as const,
      total: 5000,
      itemsSummary: '1x Article',
    }));

    const bytes = generateDailyActionsPdf(
      { ...SAMPLE_REPORT, validatedSales: manySales, totalActionsCount: 43 },
      {
        boutiqueName: 'Élégance Mode',
        ownerName: 'Aminata',
        city: 'Ouahigouya',
        whatsappPhone: '+226 70 12 34 56',
        generatedAtStamp: '2026-11-27 19:00',
        isDemo: false,
      },
    );

    const raw = bytesToAscii(bytes);
    expect(raw).toContain('Page 1/2');
    expect(raw).toContain('Page 2/2');
  });

  it('formats WhatsApp summary within 1500 characters', () => {
    const msg = formatDailyActionsWhatsAppText(SAMPLE_REPORT, { isDemo: true });
    expect(msg.length).toBeLessThanOrEqual(WHATSAPP_MAX_CHARS);
    expect(msg).toContain('24 000 F CFA');
    expect(msg).toContain('Ami Traoré');
  });
});
