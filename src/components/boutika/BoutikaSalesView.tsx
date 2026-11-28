import React, { useMemo, useState } from 'react';
import { Check, Minus, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { formatFCFA } from '../../data/boutikaSeed';
import {
  BoutikaProduct,
  BoutikaSale,
  BoutiqueProfile,
  PaymentMethodBF,
  SaleLineItem,
} from '../../types/boutika';

interface Props {
  boutique: BoutiqueProfile;
  products: BoutikaProduct[];
  sales: BoutikaSale[];
  onValidateSale: (params: {
    items: SaleLineItem[];
    discount: number;
    paymentMethod: PaymentMethodBF;
    clientName: string;
  }) => void;
  onCancelSale: (saleId: string, reason: string) => void;
}

export const BoutikaSalesView: React.FC<Props> = ({
  boutique,
  products,
  sales,
  onValidateSale,
  onCancelSale,
}) => {
  const [cart, setCart] = useState<Record<string, number>>({});
  const [discount, setDiscount] = useState('0');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodBF>(
    boutique.acceptedPayments[0] || 'Orange Money',
  );
  const [clientName, setClientName] = useState('');
  const [notice, setNotice] = useState<string | null>(null);

  const cartLines = useMemo<SaleLineItem[]>(() => {
    return Object.entries(cart)
      .map<SaleLineItem | null>(([productId, quantity]) => {
        const prod = products.find((p) => p.id === productId);
        if (!prod || quantity <= 0) return null;
        return {
          productId: prod.id,
          productName: prod.name,
          quantity,
          unitPrice: prod.sellingPrice,
          unitCost: prod.costPrice,
          lineTotal: prod.sellingPrice * quantity,
        };
      })
      .filter((x): x is SaleLineItem => x !== null);
  }, [cart, products]);

  const subtotal = useMemo(
    () => cartLines.reduce((acc, l) => acc + l.lineTotal, 0),
    [cartLines],
  );
  const numericDiscount = Math.max(0, Math.min(subtotal, Number(discount) || 0));
  const total = Math.max(0, subtotal - numericDiscount);

  const adjustCart = (product: BoutikaProduct, delta: number) => {
    setCart((prev) => {
      const next = Math.min(product.quantity, (prev[product.id] || 0) + delta);
      if (next <= 0) {
        const copy = { ...prev };
        delete copy[product.id];
        return copy;
      }
      return { ...prev, [product.id]: next };
    });
  };

  const handleSubmit = () => {
    if (cartLines.length === 0) return;
    onValidateSale({
      items: cartLines,
      discount: numericDiscount,
      paymentMethod,
      clientName: clientName.trim() || 'Client comptoir',
    });
    setCart({});
    setDiscount('0');
    setClientName('');
    setNotice('Vente validée et stock mis à jour.');
    setTimeout(() => setNotice(null), 3000);
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Product picker */}
        <section className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-display font-bold text-[#080E1E]">
              Nouvelle vente (Caisse)
            </h2>
            <span className="text-xs text-slate-500">
              Stock déduit uniquement après validation
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {products.map((p) => {
              const inCart = cart[p.id] || 0;
              return (
                <button
                  key={p.id}
                  type="button"
                  disabled={p.quantity <= 0 || inCart >= p.quantity}
                  onClick={() => adjustCart(p, 1)}
                  className="text-left p-3.5 rounded-xl border border-slate-200 hover:border-blue-600 disabled:opacity-50 flex items-center justify-between gap-3 transition-colors"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#080E1E] truncate">{p.name}</p>
                    <p className="text-xs text-slate-500 tabular-nums">
                      {p.quantity} en stock{inCart > 0 ? ` · ${inCart} choisi(s)` : ''}
                    </p>
                    <p className="text-sm font-mono font-bold text-blue-600 mt-1 tabular-nums">
                      {formatFCFA(p.sellingPrice)}
                    </p>
                  </div>
                  <span className="w-9 h-9 rounded-lg bg-slate-100 flex items-center justify-center shrink-0">
                    <Plus className="w-4 h-4 text-[#080E1E]" />
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Checkout summary */}
        <aside className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
          <h3 className="text-base font-display font-bold text-[#080E1E]">Ticket de vente</h3>

          {notice && (
            <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs font-medium text-emerald-800">
              {notice}
            </div>
          )}

          {cartLines.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-500">
              Sélectionnez un ou plusieurs articles pour constituer la vente.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {cartLines.map((line) => {
                const prod = products.find((p) => p.id === line.productId)!;
                return (
                  <div
                    key={line.productId}
                    className="py-2.5 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 text-sm"
                  >
                    <div className="min-w-0 flex-1 basis-full sm:basis-auto">
                      <p className="font-medium text-[#080E1E] break-words">{line.productName}</p>
                      <p className="text-xs font-mono text-slate-500 tabular-nums">
                        {formatFCFA(line.unitPrice)} / u
                      </p>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => adjustCart(prod, -1)}
                        className="w-8 h-8 rounded border border-slate-200 flex items-center justify-center"
                      >
                        {line.quantity === 1 ? <Trash2 className="w-3.5 h-3.5" /> : <Minus className="w-3.5 h-3.5" />}
                      </button>
                      <span className="w-6 text-center font-mono text-xs font-bold">{line.quantity}</span>
                      <button
                        type="button"
                        onClick={() => adjustCart(prod, 1)}
                        disabled={line.quantity >= prod.quantity}
                        className="w-8 h-8 rounded border border-slate-200 flex items-center justify-center disabled:opacity-40"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <span className="font-mono text-xs font-bold tabular-nums sm:w-24 text-right ml-auto">
                      {formatFCFA(line.lineTotal)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}

          <div className="space-y-3 pt-3 border-t border-slate-200">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Nom du client</label>
                <input
                  type="text"
                  value={clientName}
                  onChange={(e) => setClientName(e.target.value)}
                  placeholder="Client comptoir"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Réduction (F CFA)</label>
                <input
                  type="number"
                  min={0}
                  max={subtotal}
                  step={500}
                  value={discount}
                  onChange={(e) => setDiscount(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">Moyen de paiement</label>
              <div className="flex flex-wrap gap-2">
                {boutique.acceptedPayments.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setPaymentMethod(m)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg border ${
                      paymentMethod === m
                        ? 'bg-[#080E1E] text-white border-[#080E1E]'
                        : 'bg-white text-slate-700 border-slate-300'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-slate-200 text-base font-display font-bold">
              <span>Total net</span>
              <span className="font-mono text-blue-600 tabular-nums">{formatFCFA(total)}</span>
            </div>

            <button
              type="button"
              disabled={cartLines.length === 0}
              onClick={handleSubmit}
              className="w-full py-3 min-h-[46px] text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 rounded-lg inline-flex items-center justify-center gap-2"
            >
              <Check className="w-4 h-4" />
              <span>Valider la vente</span>
            </button>
          </div>
        </aside>
      </div>

      {/* Past sales ledger */}
      <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="text-base font-display font-bold text-[#080E1E]">
            Historique des ventes &amp; traçabilité
          </h2>
        </div>

        <div className="sm:hidden divide-y divide-slate-100">
          {sales.map((s) => (
            <div key={s.id} className="p-4 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[#080E1E] break-words">{s.clientName}</p>
                  <p className="text-[11px] font-mono text-slate-500">
                    {s.id} · {s.createdAt}
                  </p>
                </div>
                <span className="font-mono text-sm font-bold tabular-nums text-[#080E1E] shrink-0">
                  {formatFCFA(s.total)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2">
                  <span className="text-slate-600">{s.paymentMethod}</span>
                  <span
                    className={`font-semibold ${
                      s.status === 'Validée' ? 'text-emerald-700' : 'text-red-600'
                    }`}
                  >
                    {s.status}
                  </span>
                </div>
                {s.status === 'Validée' ? (
                  <button
                    type="button"
                    onClick={() => onCancelSale(s.id, 'Annulation commerçant avec retour stock')}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-600 border border-red-200 bg-red-50 hover:bg-red-100 rounded-lg"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Annuler</span>
                  </button>
                ) : (
                  <span className="text-[11px] text-slate-400">Tracée</span>
                )}
              </div>
            </div>
          ))}
        </div>

        <div className="hidden sm:block overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead>
              <tr className="border-b border-slate-200 text-xs text-slate-500 bg-slate-50">
                <th className="py-3 px-4 font-medium">Référence</th>
                <th className="py-3 px-4 font-medium">Date</th>
                <th className="py-3 px-4 font-medium">Client</th>
                <th className="py-3 px-4 font-medium">Paiement</th>
                <th className="py-3 px-4 font-medium">Statut</th>
                <th className="py-3 px-4 text-right font-medium">Montant</th>
                <th className="py-3 px-4 text-right font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {sales.map((s) => (
                <tr key={s.id} className="hover:bg-slate-50">
                  <td className="py-3 px-4 font-mono text-xs text-slate-600">{s.id}</td>
                  <td className="py-3 px-4 font-mono text-xs text-slate-500 whitespace-nowrap">
                    {s.createdAt}
                  </td>
                  <td className="py-3 px-4 font-medium text-[#080E1E]">{s.clientName}</td>
                  <td className="py-3 px-4 text-xs text-slate-600">{s.paymentMethod}</td>
                  <td className="py-3 px-4">
                    <span
                      className={`text-xs font-semibold ${
                        s.status === 'Validée' ? 'text-emerald-700' : 'text-red-600'
                      }`}
                    >
                      {s.status}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right font-mono font-bold tabular-nums text-[#080E1E] whitespace-nowrap">
                    {formatFCFA(s.total)}
                  </td>
                  <td className="py-3 px-4 text-right">
                    {s.status === 'Validée' ? (
                      <button
                        type="button"
                        onClick={() => onCancelSale(s.id, 'Annulation commerçant avec retour stock')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-red-600 hover:bg-red-50 rounded-lg"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Annuler</span>
                      </button>
                    ) : (
                      <span className="text-[11px] text-slate-400">Tracée</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
