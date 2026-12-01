import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BarChart3, Bot, Boxes, MessageCircle, Send, ShoppingCart, X } from 'lucide-react';
import {
  BoutikaExpense,
  BoutikaProduct,
  BoutikaSale,
  BoutiqueProfile,
  MerchantSection,
} from '../../types/boutika';
import { computeBilan, DateKey, formatFCFA } from '../../utils/bilan';
import { safeLoad, safeSave } from '../../utils/safeStorage';
import { buildWhatsAppLink, formatBilanMessage } from '../../utils/whatsapp';

const FAB_HINT_KEY = 'boutika-fab-hint-seen-v1';

interface Props {
  boutique: BoutiqueProfile;
  products: BoutikaProduct[];
  sales: BoutikaSale[];
  expenses: BoutikaExpense[];
  today: DateKey;
  isOnline: boolean;
  quotaExhausted?: boolean;
  isDemo?: boolean;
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
  isDemo = false,
  onNavigate,
  onSendToAssistant,
}) => {
  const [open, setOpen] = useState(false);
  const [showDayBilan, setShowDayBilan] = useState(false);
  const [quickPhrase, setQuickPhrase] = useState('');
  const [showHint, setShowHint] = useState<boolean>(
    () => !(safeLoad<boolean>(FAB_HINT_KEY, (u): u is boolean => typeof u === 'boolean') ?? false),
  );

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
      isDemo,
    });
    return buildWhatsAppLink(boutique.phone, msg);
  }, [dayReport, boutique.name, boutique.phone, isDemo]);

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

  const dismissHint = () => {
    setShowHint(false);
    safeSave(FAB_HINT_KEY, true);
  };

  const openPanel = () => {
    dismissHint();
    setShowDayBilan(false);
    setOpen(true);
  };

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

  const noAiMode = !isOnline || quotaExhausted || isDemo;
  const noAiLabel = !isOnline
    ? 'Mode sans IA : commandes structurées disponibles hors ligne'
    : isDemo
      ? 'Mode local : outils structurés actifs (Google requis pour IA en ligne)'
      : 'Quota IA atteint : outils structurés locaux disponibles';

  return (
    <>
      {showHint && !open && (
        <div
          className="fixed z-40 flex items-center gap-2 px-3.5 py-2 rounded-xl shadow-lg border text-xs font-semibold max-w-[260px]"
          style={{
            right: '16px',
            bottom: 'calc(env(safe-area-inset-bottom) + 80px)',
            backgroundColor: '#080E1E',
            color: '#FFFFFF',
            borderColor: '#334155',
          }}
        >
          <button
            type="button"
            onClick={openPanel}
            className="text-left leading-snug"
            style={{ color: '#FFFFFF' }}
          >
            Besoin d&apos;aide ? Touchez ici
          </button>
          <button
            type="button"
            onClick={dismissHint}
            aria-label="Fermer l’astuce"
            className="p-1 rounded hover:opacity-80 shrink-0"
            style={{ color: '#CBD5E1' }}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <button
        ref={fabRef}
        type="button"
        onClick={openPanel}
        aria-label="Ouvrir l’assistant et l’accès rapide"
        style={{
          bottom: 'calc(env(safe-area-inset-bottom) + 16px)',
          right: '16px',
          backgroundColor: '#1D4ED8',
          color: '#FFFFFF',
          borderColor: '#1E40AF',
        }}
        className="fixed z-40 min-h-[56px] px-5 py-3 rounded-full shadow-xl border flex items-center justify-center gap-2.5 text-sm font-bold focus:outline-none"
      >
        <Bot className="w-5 h-5 shrink-0" style={{ color: '#FFFFFF' }} />
        <span style={{ color: '#FFFFFF' }}>Assistant</span>
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center sm:items-center overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label="Accès rapide"
        >
          <div
            className="fixed inset-0 bg-black/50"
            onClick={() => setOpen(false)}
          />

          <div
            className="relative z-10 w-full max-w-md rounded-t-2xl sm:rounded-2xl border p-4 sm:p-5 space-y-4 shadow-xl max-h-[90vh] overflow-y-auto"
            style={{
              backgroundColor: '#FFFFFF',
              borderColor: '#CBD5E1',
              paddingBottom: 'calc(env(safe-area-inset-bottom) + 16px)',
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-display font-bold" style={{ color: '#080E1E' }}>
                  Accès rapide
                </h2>
                {noAiMode && (
                  <p className="text-[11px] font-semibold" style={{ color: '#B45309' }}>
                    {noAiLabel}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Fermer l’accès rapide"
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg border"
                style={{
                  backgroundColor: '#F8FAFC',
                  borderColor: '#E2E8F0',
                  color: '#080E1E',
                }}
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                ref={firstActionRef}
                type="button"
                onClick={() => closeAndNavigate('sales')}
                className="min-h-[64px] px-3 py-3 rounded-xl border flex flex-col items-start justify-center gap-1.5 text-left"
                style={{
                  backgroundColor: '#F8FAFC',
                  borderColor: '#CBD5E1',
                  color: '#080E1E',
                }}
              >
                <ShoppingCart className="w-4 h-4 shrink-0" style={{ color: '#1D4ED8' }} />
                <span className="text-xs font-bold" style={{ color: '#080E1E' }}>
                  Nouvelle vente
                </span>
              </button>

              <button
                type="button"
                onClick={() => closeAndNavigate('stock')}
                className="min-h-[64px] px-3 py-3 rounded-xl border flex flex-col items-start justify-center gap-1.5 text-left"
                style={{
                  backgroundColor: '#F8FAFC',
                  borderColor: '#CBD5E1',
                  color: '#080E1E',
                }}
              >
                <Boxes className="w-4 h-4 shrink-0" style={{ color: '#1D4ED8' }} />
                <span className="text-xs font-bold" style={{ color: '#080E1E' }}>
                  Stock
                </span>
              </button>

              <button
                type="button"
                onClick={() => setShowDayBilan((v) => !v)}
                className="min-h-[64px] px-3 py-3 rounded-xl border flex flex-col items-start justify-center gap-1.5 text-left"
                style={{
                  backgroundColor: '#F8FAFC',
                  borderColor: '#CBD5E1',
                  color: '#080E1E',
                }}
              >
                <BarChart3 className="w-4 h-4 shrink-0" style={{ color: '#15803D' }} />
                <span className="text-xs font-bold" style={{ color: '#080E1E' }}>
                  Bilan du jour
                </span>
              </button>

              <button
                type="button"
                onClick={() => closeAndNavigate('assistant')}
                className="min-h-[64px] px-3 py-3 rounded-xl border flex flex-col items-start justify-center gap-1.5 text-left"
                style={{
                  backgroundColor: '#F8FAFC',
                  borderColor: '#CBD5E1',
                  color: '#080E1E',
                }}
              >
                <Bot className="w-4 h-4 shrink-0" style={{ color: '#080E1E' }} />
                <span className="text-xs font-bold" style={{ color: '#080E1E' }}>
                  Parler à l&apos;assistant
                </span>
              </button>
            </div>

            {showDayBilan && (
              <div
                className="rounded-xl border p-3.5 space-y-2 text-xs"
                style={{
                  backgroundColor: '#F8FAFC',
                  borderColor: '#CBD5E1',
                  color: '#080E1E',
                }}
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold" style={{ color: '#080E1E' }}>
                    Bilan du jour ({dayReport.label})
                  </span>
                  <button
                    type="button"
                    onClick={() => closeAndNavigate('reports')}
                    className="font-bold underline"
                    style={{ color: '#1D4ED8' }}
                  >
                    Détails
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2 font-mono tabular-nums">
                  <p>Ventes : {formatFCFA(dayReport.revenue)} ({dayReport.salesCount})</p>
                  <p>Dépenses : {formatFCFA(dayReport.expenses)}</p>
                  <p>Marge : {formatFCFA(dayReport.grossMargin)}</p>
                  <p
                    className="font-bold"
                    style={{ color: dayReport.netProfit >= 0 ? '#15803D' : '#DC2626' }}
                  >
                    Bénéfice : {formatFCFA(dayReport.netProfit)}
                  </p>
                </div>
                {whatsappUrl && (
                  <a
                    href={whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg"
                    style={{ backgroundColor: '#15803D', color: '#FFFFFF' }}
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
                className="flex-1 min-w-0 min-h-[44px] px-3 py-2 text-xs rounded-xl border"
                style={{
                  backgroundColor: '#FFFFFF',
                  borderColor: '#94A3B8',
                  color: '#080E1E',
                }}
              />
              <button
                type="submit"
                aria-label="Envoyer à l’assistant"
                className="min-h-[44px] px-3.5 rounded-xl flex items-center justify-center gap-1.5 text-xs font-bold shrink-0"
                style={{ backgroundColor: '#1D4ED8', color: '#FFFFFF' }}
              >
                <Send className="w-3.5 h-3.5 shrink-0" style={{ color: '#FFFFFF' }} />
                <span>Envoyer</span>
              </button>
            </form>
          </div>
        </div>
      )}
    </>
  );
};
