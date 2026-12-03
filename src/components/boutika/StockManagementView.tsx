import React, { useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, AlertTriangle } from 'lucide-react';
import { BoutikaProduct, StockMovement } from '../../types/boutika';
import { useDelayedValidation } from '../../hooks/useDelayedValidation';
import { ValidationSpinner } from './ValidationSpinner';
import { StatusBadge, TrustCallout } from './ui/TrustPrimitives';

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
        <TrustCallout
          tone="warning"
          icon={<AlertTriangle className="w-4 h-4" />}
          title={`${lowStock.length} produit${lowStock.length > 1 ? 's' : ''} sous le seuil d’alerte`}
        >
          <p className="text-xs text-[#617282]">
            {lowStock.map((p) => `${p.name} (${p.quantity} u)`).join(' · ')}
          </p>
        </TrustCallout>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-5 rounded-xl border border-[#E1E8EF] bg-white shadow-xs p-5 space-y-4"
        >
          <h2 className="text-base font-display font-bold text-[#17324D]">
            Enregistrer un mouvement de stock
          </h2>

          <div>
            <label className="block text-xs font-semibold text-[#172B3A] mb-1.5">Produit</label>
            <select
              value={productId}
              onChange={(e) => setProductId(e.target.value)}
              className="w-full px-3.5 py-2.5 min-h-[44px] text-sm rounded-lg border border-[#E1E8EF] bg-white text-[#172B3A] focus:outline-none focus:border-[#2864A5] focus:ring-2 focus:ring-[#2864A5]"
            >
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} (Stock : {p.quantity})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => {
                setType('Entrée');
                setReason('Réassort fournisseur');
              }}
              className={`py-2.5 min-h-[44px] text-xs font-semibold rounded-lg border inline-flex items-center justify-center gap-1.5 transition-colors ${
                type === 'Entrée'
                  ? 'bg-[#218653] text-white border-[#218653]'
                  : 'bg-white text-[#172B3A] border-[#E1E8EF] hover:bg-[#F4F7FA]'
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
              className={`py-2.5 min-h-[44px] text-xs font-semibold rounded-lg border inline-flex items-center justify-center gap-1.5 transition-colors ${
                type === 'Sortie'
                  ? 'bg-[#17324D] text-white border-[#17324D]'
                  : 'bg-white text-[#172B3A] border-[#E1E8EF] hover:bg-[#F4F7FA]'
              }`}
            >
              <ArrowUpRight className="w-4 h-4" />
              <span>Sortie (−)</span>
            </button>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#172B3A] mb-1.5">Quantité</label>
            <input
              type="number"
              min={1}
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              className="w-full px-3.5 py-2.5 min-h-[44px] text-sm font-mono tabular-nums rounded-lg border border-[#E1E8EF] bg-white text-[#172B3A] focus:outline-none focus:border-[#2864A5] focus:ring-2 focus:ring-[#2864A5]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#172B3A] mb-1.5">Motif</label>
            <input
              type="text"
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="w-full px-3.5 py-2.5 min-h-[44px] text-sm rounded-lg border border-[#E1E8EF] bg-white text-[#172B3A] focus:outline-none focus:border-[#2864A5] focus:ring-2 focus:ring-[#2864A5]"
            />
          </div>

          {savedNotice && (
            <TrustCallout tone="success">
              <p className="text-xs font-semibold">{savedNotice}</p>
            </TrustCallout>
          )}

          <button
            type="submit"
            disabled={isPendingKey('stock-movement') || products.length === 0}
            className="w-full py-2.5 min-h-[44px] text-sm font-semibold text-white bg-[#17324D] hover:bg-[#1E4163] disabled:opacity-75 rounded-lg inline-flex items-center justify-center gap-2 transition-colors"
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

        <section className="lg:col-span-7 rounded-xl border border-[#E1E8EF] bg-white shadow-xs overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E1E8EF]">
            <h2 className="text-base font-display font-bold text-[#17324D]">
              Historique des mouvements
            </h2>
          </div>

          <div className="sm:hidden divide-y divide-[#E1E8EF]">
            {movements.map((m) => (
              <div key={m.id} className="p-4 flex items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <p className="text-sm font-semibold text-[#172B3A] break-words">{m.productName}</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge
                      tone={m.quantityDelta > 0 ? 'success' : 'neutral'}
                      label={m.type}
                      icon={
                        m.quantityDelta > 0 ? (
                          <ArrowDownLeft className="w-3 h-3 shrink-0" />
                        ) : (
                          <ArrowUpRight className="w-3 h-3 shrink-0" />
                        )
                      }
                    />
                    <span className="text-xs text-[#617282] break-words">{m.reason}</span>
                  </div>
                  <p className="text-xs font-mono text-[#617282]">{m.createdAt}</p>
                </div>
                <span
                  className="font-mono text-sm font-bold tabular-nums shrink-0"
                  style={{ color: m.quantityDelta > 0 ? '#218653' : '#172B3A' }}
                >
                  {m.quantityDelta > 0 ? `+${m.quantityDelta}` : m.quantityDelta}
                </span>
              </div>
            ))}
          </div>

          <div className="hidden sm:block overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="border-b border-[#E1E8EF] text-xs font-semibold text-[#617282] bg-[#F4F7FA]">
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Produit</th>
                  <th className="py-3 px-4">Type</th>
                  <th className="py-3 px-4">Motif</th>
                  <th className="py-3 px-4 text-right">Variation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E1E8EF]">
                {movements.map((m) => (
                  <tr key={m.id} className="hover:bg-[#F4F7FA]">
                    <td className="py-3 px-4 font-mono text-xs text-[#617282] whitespace-nowrap">
                      {m.createdAt}
                    </td>
                    <td className="py-3 px-4 font-semibold text-[#172B3A]">{m.productName}</td>
                    <td className="py-3 px-4">
                      <StatusBadge
                        tone={m.quantityDelta > 0 ? 'success' : 'neutral'}
                        label={m.type}
                        icon={
                          m.quantityDelta > 0 ? (
                            <ArrowDownLeft className="w-3 h-3 shrink-0" />
                          ) : (
                            <ArrowUpRight className="w-3 h-3 shrink-0" />
                          )
                        }
                      />
                    </td>
                    <td className="py-3 px-4 text-xs text-[#617282]">{m.reason}</td>
                    <td
                      className="py-3 px-4 text-right font-mono font-bold tabular-nums whitespace-nowrap"
                      style={{ color: m.quantityDelta > 0 ? '#218653' : '#172B3A' }}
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
