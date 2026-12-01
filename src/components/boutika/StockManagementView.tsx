import React, { useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, AlertTriangle } from 'lucide-react';
import { BoutikaProduct, StockMovement } from '../../types/boutika';
import { useDelayedValidation } from '../../hooks/useDelayedValidation';
import { ValidationSpinner } from './ValidationSpinner';

interface Props {
  products: BoutikaProduct[];
  movements: StockMovement[];
  onRecordMovement: (params: {
    productId: string;
    type: 'Entrée' | 'Sortie';
    quantity: number;
    reason: string;
  }) => void;
}

export const StockManagementView: React.FC<Props> = ({
  products,
  movements,
  onRecordMovement,
}) => {
  const [productId, setProductId] = useState(products[0]?.id || '');
  const [type, setType] = useState<'Entrée' | 'Sortie'>('Entrée');
  const [quantity, setQuantity] = useState('5');
  const [reason, setReason] = useState('Réassort fournisseur');
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const { isPendingKey, runDelayed } = useDelayedValidation();

  const lowStock = products.filter((p) => p.quantity <= p.alertThreshold);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isPendingKey('stock-movement')) return;
    const targetId = productId || products[0]?.id;
    if (!targetId) return;
    const safeQty = Math.max(1, Math.floor(Number(quantity) || 1));
    const safeReason =
      reason.trim() || (type === 'Entrée' ? 'Approvisionnement' : 'Sortie manuelle');
    setSavedNotice(null);
    runDelayed('stock-movement', () => {
      onRecordMovement({
        productId: targetId,
        type,
        quantity: safeQty,
        reason: safeReason,
      });
      setQuantity('5');
      setSavedNotice('Mouvement vérifié et enregistré · stock mis à jour.');
    });
  };

  return (
    <div className="space-y-6">
      {lowStock.length > 0 && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs text-amber-950">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">
                {lowStock.length} produit{lowStock.length > 1 ? 's' : ''} sous le seuil d’alerte
              </p>
              <p className="mt-0.5">
                {lowStock.map((p) => `${p.name} (${p.quantity} u)`).join(' · ')}
              </p>
            </div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-5 space-y-4"
        >
          <h2 className="text-base font-display font-bold text-[#080E1E]">
            Enregistrer un mouvement de stock
          </h2>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">Produit</label>
            <select
              value={productId}
              onChange={(e) => setProductId(e.target.value)}
              className="w-full px-3 py-2.5 text-sm rounded-lg border border-slate-300 bg-white"
            >
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} (Stock : {p.quantity})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                setType('Entrée');
                setReason('Réassort fournisseur');
              }}
              className={`py-2.5 text-xs font-semibold rounded-lg border inline-flex items-center justify-center gap-1.5 ${
                type === 'Entrée'
                  ? 'bg-emerald-600 text-white border-emerald-600'
                  : 'bg-white text-slate-700 border-slate-300'
              }`}
            >
              <ArrowDownLeft className="w-4 h-4" />
              <span>Entrée (+)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setType('Sortie');
                setReason('Ajustement inventaire / perte');
              }}
              className={`py-2.5 text-xs font-semibold rounded-lg border inline-flex items-center justify-center gap-1.5 ${
                type === 'Sortie'
                  ? 'bg-[#080E1E] text-white border-[#080E1E]'
                  : 'bg-white text-slate-700 border-slate-300'
              }`}
            >
              <ArrowUpRight className="w-4 h-4" />
              <span>Sortie (−)</span>
            </button>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">Quantité</label>
            <input
              type="number"
              min={1}
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              className="w-full px-3 py-2.5 text-sm font-mono rounded-lg border border-slate-300"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">Motif</label>
            <input
              type="text"
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="w-full px-3 py-2.5 text-sm rounded-lg border border-slate-300"
            />
          </div>

          {savedNotice && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">
              {savedNotice}
            </div>
          )}

          <button
            type="submit"
            disabled={isPendingKey('stock-movement') || products.length === 0}
            className="w-full py-2.5 min-h-[44px] text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-75 rounded-lg inline-flex items-center justify-center gap-2"
          >
            {isPendingKey('stock-movement') ? (
              <>
                <ValidationSpinner size="sm" />
                <span>Vérification &amp; validation…</span>
              </>
            ) : (
              <span>Valider le mouvement</span>
            )}
          </button>
        </form>

        <section className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200">
            <h2 className="text-base font-display font-bold text-[#080E1E]">
              Historique des mouvements
            </h2>
          </div>

          <div className="sm:hidden divide-y divide-slate-100">
            {movements.map((m) => (
              <div key={m.id} className="p-4 flex items-start justify-between gap-3">
                <div className="min-w-0 space-y-0.5">
                  <p className="text-sm font-semibold text-[#080E1E] break-words">{m.productName}</p>
                  <p className="text-xs text-slate-600 break-words">
                    {m.type} · {m.reason}
                  </p>
                  <p className="text-[11px] font-mono text-slate-500">{m.createdAt}</p>
                </div>
                <span
                  className={`font-mono text-sm font-bold tabular-nums shrink-0 ${
                    m.quantityDelta > 0 ? 'text-emerald-700' : 'text-slate-800'
                  }`}
                >
                  {m.quantityDelta > 0 ? `+${m.quantityDelta}` : m.quantityDelta}
                </span>
              </div>
            ))}
          </div>

          <div className="hidden sm:block overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500 bg-slate-50">
                  <th className="py-3 px-4 font-medium">Date</th>
                  <th className="py-3 px-4 font-medium">Produit</th>
                  <th className="py-3 px-4 font-medium">Type</th>
                  <th className="py-3 px-4 font-medium">Motif</th>
                  <th className="py-3 px-4 text-right font-medium">Variation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {movements.map((m) => (
                  <tr key={m.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-mono text-xs text-slate-500 whitespace-nowrap">
                      {m.createdAt}
                    </td>
                    <td className="py-3 px-4 font-medium text-[#080E1E]">{m.productName}</td>
                    <td className="py-3 px-4 text-xs text-slate-600">{m.type}</td>
                    <td className="py-3 px-4 text-xs text-slate-500">{m.reason}</td>
                    <td
                      className={`py-3 px-4 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                        m.quantityDelta > 0 ? 'text-emerald-700' : 'text-slate-800'
                      }`}
                    >
                      {m.quantityDelta > 0 ? `+${m.quantityDelta}` : m.quantityDelta}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
};
