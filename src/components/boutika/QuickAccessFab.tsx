import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BarChart3, Bot, Boxes, MessageCircle, Send, ShoppingCart, X, Zap } from 'lucide-react';
import {
  BoutikaExpense,
  BoutikaProduct,
  BoutikaSale,
  BoutiqueProfile,
  MerchantSection,
} from '../../types/boutika';
import { computeBilan, DateKey, formatFCFA } from '../../utils/bilan';
import { buildWhatsAppLink, formatBilanMessage } from '../../utils/whatsapp';

interface Props {
  boutique: BoutiqueProfile;
  products: BoutikaProduct[];
  sales: BoutikaSale[];
  expenses: BoutikaExpense[];
  today: DateKey;
  isOnline: boolean;
  quotaExhausted?: boolean;
  onNavigate: (section: MerchantSection) => void;
  onSendToAssistant: (phrase: string) => void;
}

export const QuickAccessFab: React.FC<Props> = ({
  boutique,
  products,
  sales,
  expenses,
  today,
  isOnline,
  quotaExhausted = false,
  onNavigate,
  onSendToAssistant,
}) => {
  const [open, setOpen] = useState(false);
  const [showDayBilan, setShowDayBilan] = useState(false);
  const [quickPhrase, setQuickPhrase] = useState('');

  const fabRef = useRef<HTMLButtonElement | null>(null);
  const firstActionRef = useRef<HTMLButtonElement | null>(null);
  const wasOpenRef = useRef(false);

  const dayReport = useMemo(() => {
    const scopedSales = sales.filter((s) => s.boutiqueId === boutique.id);
    const scopedExpenses = expenses.filter((e) => e.boutiqueId === boutique.id);
    const scopedProducts = products.filter((p) => p.boutiqueId === boutique.id);
    return computeBilan(
      { kind: 'day', date: today },
      { sales: scopedSales, expenses: scopedExpenses, products: scopedProducts },
    );
  }, [sales, expenses, products, boutique.id, today]);

  const whatsappUrl = useMemo(() => {
    const msg = formatBilanMessage([dayReport], {
      boutiqueName: boutique.name,
      isDemo: true,
    });
    return buildWhatsAppLink(boutique.phone, msg);
  }, [dayReport, boutique.name, boutique.phone]);

  useEffect(() => {
    if (open) {
      wasOpenRef.current = true;
      firstActionRef.current?.focus();
    } else if (wasOpenRef.current) {
      wasOpenRef.current = false;
      fabRef.current?.focus();
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  const closeAndNavigate = (target: MerchantSection) => {
    setOpen(false);
    setShowDayBilan(false);
    onNavigate(target);
  };

  const handleQuickSend = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = quickPhrase.trim();
    if (!cleaned) return;
    setQuickPhrase('');
    setOpen(false);
    setShowDayBilan(false);
    onSendToAssistant(cleaned);
  };

  const noAiMode = !isOnline || quotaExhausted;

  return (
    <>
      <button
        ref={fabRef}
        type="button"
        onClick={() => {
          setShowDayBilan(false);
          setOpen(true);
        }}
        aria-label="Ouvrir l’accès rapide boutique"
        style={{ bottom: 'calc(env(safe-area-inset-bottom) + 16px)', right: '16px' }}
        className="fixed z-40 w-14 h-14 min-w-[56px] min-h-[56px] rounded-full bg-[#080E1E] text-amber-400 shadow-lg border border-slate-700 flex items-center justify-center hover:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
      >
        <Zap className="w-6 h-6" />
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center sm:items-center"
          role="dialog"
          aria-modal="true"
          aria-label="Accès rapide"
        >
          <div
            className="fixed inset-0 bg-black/50"
            onClick={() => setOpen(false)}
          />

          <div
            className="relative z-10 w-full max-w-md bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4 shadow-xl"
            style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 16px)' }}
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-display font-bold text-[#080E1E]">Accès rapide</h2>
                {noAiMode && (
                  <p className="text-[11px] font-semibold text-amber-700">
                    Mode sans IA : commandes structurées disponibles hors ligne
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Fermer l’accès rapide"
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                ref={firstActionRef}
                type="button"
                onClick={() => closeAndNavigate('sales')}
                className="min-h-[64px] px-3 py-3 rounded-xl border border-slate-200 bg-blue-600 text-white hover:bg-blue-700 flex flex-col items-start justify-center gap-1 text-left"
              >
                <ShoppingCart className="w-4 h-4 shrink-0" />
                <span className="text-xs font-bold">Nouvelle vente</span>
              </button>

              <button
                type="button"
                onClick={() => closeAndNavigate('stock')}
                className="min-h-[64px] px-3 py-3 rounded-xl border border-slate-200 bg-slate-50 text-[#080E1E] hover:bg-slate-100 flex flex-col items-start justify-center gap-1 text-left"
              >
                <Boxes className="w-4 h-4 text-blue-600 shrink-0" />
                <span className="text-xs font-bold">Stock</span>
              </button>

              <button
                type="button"
                onClick={() => setShowDayBilan((v) => !v)}
                className="min-h-[64px] px-3 py-3 rounded-xl border border-slate-200 bg-slate-50 text-[#080E1E] hover:bg-slate-100 flex flex-col items-start justify-center gap-1 text-left"
              >
                <BarChart3 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span className="text-xs font-bold">Bilan du jour</span>
              </button>

              <button
                type="button"
                onClick={() => closeAndNavigate('assistant')}
                className="min-h-[64px] px-3 py-3 rounded-xl border border-slate-200 bg-[#080E1E] text-white hover:bg-slate-800 flex flex-col items-start justify-center gap-1 text-left"
              >
                <Bot className="w-4 h-4 text-amber-400 shrink-0" />
                <span className="text-xs font-bold">Parler à l'assistant</span>
              </button>
            </div>

            {showDayBilan && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-[#080E1E]">Bilan du jour ({dayReport.label})</span>
                  <button
                    type="button"
                    onClick={() => closeAndNavigate('reports')}
                    className="text-blue-600 font-semibold hover:underline"
                  >
                    Détails
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2 font-mono tabular-nums">
                  <p>Ventes : {formatFCFA(dayReport.revenue)} ({dayReport.salesCount})</p>
                  <p>Dépenses : {formatFCFA(dayReport.expenses)}</p>
                  <p>Marge : {formatFCFA(dayReport.grossMargin)}</p>
                  <p className={dayReport.netProfit >= 0 ? 'text-emerald-700 font-bold' : 'text-red-600 font-bold'}>
                    Bénéfice : {formatFCFA(dayReport.netProfit)}
                  </p>
                </div>
                {whatsappUrl && (
                  <a
                    href={whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    <span>Envoyer sur WhatsApp</span>
                  </a>
                )}
              </div>
            )}

            <form onSubmit={handleQuickSend} className="flex items-center gap-2 pt-1">
              <input
                type="text"
                value={quickPhrase}
                onChange={(e) => setQuickPhrase(e.target.value)}
                placeholder="Ex. bilan du mois, ajoute 5 pagnes..."
                className="flex-1 min-h-[44px] px-3 py-2 text-xs rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              <button
                type="submit"
                aria-label="Envoyer à l’assistant"
                className="min-w-[44px] min-h-[44px] px-3 bg-blue-600 hover:bg-blue-700 text-white rounded-xl flex items-center justify-center shrink-0"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        </div>
      )}
    </>
  );
};
