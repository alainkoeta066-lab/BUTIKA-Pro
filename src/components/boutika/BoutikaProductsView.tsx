import React, { useMemo, useState } from 'react';
import { Edit3, Package, Plus, Search, Trash2, X } from 'lucide-react';
import {
  IMG_BOUBOU_BRODE,
  IMG_PAGNE_WAX,
  IMG_SAC_ELEGANCE,
  formatFCFA,
  resolveBoutikaImageUrl,
} from '../../data/boutikaSeed';
import { BoutikaProduct, BoutiqueProfile } from '../../types/boutika';
import { useDelayedValidation } from '../../hooks/useDelayedValidation';
import { ValidationSpinner } from './ValidationSpinner';
import { StatusBadge } from './ui/TrustPrimitives';

interface Props {
  boutique: BoutiqueProfile;
  products: BoutikaProduct[];
  onAddProduct: (p: Omit<BoutikaProduct, 'id' | 'boutiqueId' | 'createdAt'>) => void;
  onUpdateProduct: (id: string, p: Omit<BoutikaProduct, 'id' | 'boutiqueId' | 'createdAt'>) => void;
  onDeleteProduct: (id: string) => void;
}

export const BoutikaProductsView: React.FC<Props> = ({
  boutique,
  products,
  onAddProduct,
  onUpdateProduct,
  onDeleteProduct,
}) => {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('Toutes');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<BoutikaProduct | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [failedImageIds, setFailedImageIds] = useState<Record<string, boolean>>({});
  const { isPending, isPendingKey, runDelayed } = useDelayedValidation();

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('Tissus & Pagnes');
  const [costPrice, setCostPrice] = useState('8000');
  const [sellingPrice, setSellingPrice] = useState('12000');
  const [wholesalePrice, setWholesalePrice] = useState('');
  const [wholesaleMinQty, setWholesaleMinQty] = useState('5');
  const [quantity, setQuantity] = useState('10');
  const [alertThreshold, setAlertThreshold] = useState('5');
  const [imageUrl, setImageUrl] = useState(IMG_PAGNE_WAX);

  const categories = useMemo(
    () => ['Toutes', ...Array.from(new Set(products.map((p) => p.category)))],
    [products],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      const catOk = categoryFilter === 'Toutes' || p.category === categoryFilter;
      const qOk =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.id.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q);
      return catOk && qOk;
    });
  }, [products, search, categoryFilter]);

  const openCreate = () => {
    setEditing(null);
    setName('');
    setDescription('');
    setCategory('Tissus & Pagnes');
    setCostPrice('8000');
    setSellingPrice('12000');
    setWholesalePrice('');
    setWholesaleMinQty('5');
    setQuantity('10');
    setAlertThreshold('5');
    setImageUrl(IMG_PAGNE_WAX);
    setModalOpen(true);
  };

  const openEdit = (p: BoutikaProduct) => {
    setEditing(p);
    setName(p.name);
    setDescription(p.description);
    setCategory(p.category);
    setCostPrice(String(p.costPrice));
    setSellingPrice(String(p.sellingPrice));
    setWholesalePrice(
      typeof p.wholesalePrice === 'number' && p.wholesalePrice > 0 ? String(p.wholesalePrice) : '',
    );
    setWholesaleMinQty(
      typeof p.wholesaleMinQty === 'number' && p.wholesaleMinQty > 0
        ? String(p.wholesaleMinQty)
        : '5',
    );
    setQuantity(String(p.quantity));
    setAlertThreshold(String(p.alertThreshold));
    setImageUrl(resolveBoutikaImageUrl(p.imageUrl));
    setModalOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isPending || !name.trim()) return;
    const parsedWholesale = Math.max(0, Math.round(Number(wholesalePrice) || 0));
    const parsedWholesaleMin = Math.max(0, Math.floor(Number(wholesaleMinQty) || 0));
    const payload: Omit<BoutikaProduct, 'id' | 'boutiqueId' | 'createdAt'> = {
      name: name.trim(),
      description: description.trim(),
      category: category.trim() || 'Divers',
      costPrice: Math.max(0, Number(costPrice) || 0),
      sellingPrice: Math.max(0, Number(sellingPrice) || 0),
      ...(parsedWholesale > 0 ? { wholesalePrice: parsedWholesale } : {}),
      ...(parsedWholesale > 0 && parsedWholesaleMin > 0
        ? { wholesaleMinQty: parsedWholesaleMin }
        : {}),
      quantity: Math.max(0, Math.floor(Number(quantity) || 0)),
      alertThreshold: Math.max(0, Math.floor(Number(alertThreshold) || 0)),
      imageUrl: imageUrl.trim(),
    };
    const editingId = editing?.id ?? null;
    runDelayed('save-product', () => {
      if (editingId) {
        onUpdateProduct(editingId, payload);
      } else {
        onAddProduct(payload);
      }
      setModalOpen(false);
    });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-[#5A6B7C] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher un produit par nom ou identifiant…"
            className="w-full pl-10 pr-4 py-2.5 min-h-[44px] text-sm rounded-xl border border-[#DCE4ED] bg-white text-[#0F2336] placeholder:text-[#5A6B7C] focus:outline-none focus:border-[#1D5CA4] focus:ring-2 focus:ring-[#1D5CA4]"
          />
        </div>

        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] text-sm font-semibold text-white bg-[#0B1F33] hover:bg-[#1E4163] rounded-xl shadow-xs whitespace-nowrap transition-colors"
        >
          <Plus className="w-4 h-4" />
          <span>Ajouter un produit</span>
        </button>
      </div>

      <div className="flex items-center gap-1 p-1 bg-white border border-[#DCE4ED] rounded-xl overflow-x-auto">
        {categories.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setCategoryFilter(cat)}
            className={`px-3.5 py-2 min-h-[40px] text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 transition-colors ${
              categoryFilter === cat
                ? 'bg-[#0B1F33] text-white shadow-xs'
                : 'text-[#5A6B7C] hover:text-[#0B1F33] hover:bg-[#F1F5F9]'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-xl border border-[#DCE4ED] bg-white p-8 text-center space-y-2">
          <Package className="w-8 h-8 text-[#5A6B7C] mx-auto" />
          <p className="text-sm font-semibold text-[#0F2336]">Aucun article trouvé</p>
          <p className="text-xs text-[#5A6B7C]">
            Essayez un autre mot-clé ou ajoutez un nouveau produit au catalogue.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((p) => {
            const isOut = p.quantity <= 0;
            const isLow = p.quantity > 0 && p.quantity <= p.alertThreshold;
            const margin = p.sellingPrice - p.costPrice;
            return (
              <div
                key={p.id}
                className="rounded-xl border border-[#DCE4ED] bg-white shadow-xs overflow-hidden flex flex-col justify-between"
              >
                <div>
                  <div className="aspect-[16/10] bg-[#F1F5F9] relative overflow-hidden border-b border-[#DCE4ED]">
                    {(() => {
                      const resolvedSrc = resolveBoutikaImageUrl(p.imageUrl);
                      const hasValidSrc = Boolean(resolvedSrc) && !failedImageIds[p.id];
                      return hasValidSrc ? (
                        <img
                          src={resolvedSrc}
                          alt={p.name}
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                          onError={() =>
                            setFailedImageIds((prev) =>
                              prev[p.id] ? prev : { ...prev, [p.id]: true },
                            )
                          }
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 text-[#5A6B7C] bg-[#F1F5F9]">
                          <Package className="w-8 h-8 text-[#1D5CA4]/70" />
                          <span className="text-xs font-medium text-[#5A6B7C] px-3 truncate max-w-full">
                            {p.category || 'Produit'}
                          </span>
                        </div>
                      );
                    })()}
                    <div className="absolute top-2.5 right-2.5">
                      {isOut ? (
                        <StatusBadge tone="danger" label="Rupture" />
                      ) : isLow ? (
                        <StatusBadge tone="warning" label="Stock bas" />
                      ) : (
                        <StatusBadge tone="success" label="En stock" />
                      )}
                    </div>
                  </div>

                  <div className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs text-[#5A6B7C] font-mono">
                          {p.id} · {p.category}
                        </p>
                        <h3 className="text-base font-display font-bold text-[#0F2336] truncate">
                          {p.name}
                        </h3>
                      </div>
                      <div className="text-right shrink-0">
                        <span className="font-mono text-sm font-bold text-[#1D5CA4] tabular-nums block">
                          {formatFCFA(p.sellingPrice)}
                        </span>
                        {typeof p.wholesalePrice === 'number' && p.wholesalePrice > 0 && (
                          <span className="text-xs font-mono font-semibold text-[#1D5CA4] tabular-nums block">
                            Gros : {formatFCFA(p.wholesalePrice)}
                            {typeof p.wholesaleMinQty === 'number' && p.wholesaleMinQty > 0
                              ? ` (≥${p.wholesaleMinQty})`
                              : ''}
                          </span>
                        )}
                      </div>
                    </div>

                    {p.description && (
                      <p className="text-xs text-[#5A6B7C] line-clamp-2">{p.description}</p>
                    )}

                    <div className="pt-2.5 border-t border-[#DCE4ED] grid grid-cols-3 gap-2 text-xs">
                      <div>
                        <p className="text-[#5A6B7C]">Achat</p>
                        <p className="font-mono font-semibold tabular-nums text-[#0F2336]">
                          {formatFCFA(p.costPrice)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[#5A6B7C]">Marge</p>
                        <p
                          className="font-mono font-semibold tabular-nums"
                          style={{ color: margin >= 0 ? '#16794B' : '#B83737' }}
                        >
                          {margin >= 0 ? `+${formatFCFA(margin)}` : formatFCFA(margin)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[#5A6B7C]">Stock</p>
                        <p
                          className="font-mono font-semibold tabular-nums"
                          style={{
                            color: isOut ? '#B83737' : isLow ? '#A67617' : '#0F2336',
                          }}
                        >
                          {p.quantity} u (seuil {p.alertThreshold})
                        </p>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="px-4 py-3 bg-[#F1F5F9] border-t border-[#DCE4ED] flex items-center justify-between gap-2 text-xs">
                  <span className="text-[#5A6B7C] font-mono">Ajouté le {p.createdAt}</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openEdit(p)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[44px] rounded-lg border border-[#DCE4ED] bg-white text-[#0F2336] font-medium hover:border-[#1D5CA4] hover:text-[#1D5CA4] transition-colors"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>Modifier</span>
                    </button>
                    {confirmDeleteId === p.id ? (
                      <button
                        type="button"
                        disabled={isPending}
                        onClick={() =>
                          runDelayed(`delete-${p.id}`, () => {
                            onDeleteProduct(p.id);
                            setConfirmDeleteId(null);
                          })
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[44px] rounded-lg bg-[#B83737] text-white font-semibold disabled:opacity-75"
                      >
                        {isPendingKey(`delete-${p.id}`) ? (
                          <>
                            <ValidationSpinner size="xs" />
                            <span>Suppression…</span>
                          </>
                        ) : (
                          <span>Confirmer</span>
                        )}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(p.id)}
                        className="p-2 min-w-[44px] min-h-[44px] rounded-lg text-[#5A6B7C] hover:text-[#B83737] hover:bg-[#FDF1F1] transition-colors inline-flex items-center justify-center"
                        aria-label="Supprimer le produit"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ backgroundColor: 'rgba(23, 50, 77, 0.58)' }}
        >
          <div className="w-full max-w-lg rounded-xl bg-white border border-[#DCE4ED] shadow-xl p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-[#DCE4ED] pb-3">
              <h2 className="text-lg font-display font-bold text-[#0B1F33]">
                {editing ? 'Modifier le produit' : `Nouveau produit · ${boutique.name}`}
              </h2>
              <button
                type="button"
                disabled={isPendingKey('save-product')}
                onClick={() => setModalOpen(false)}
                aria-label="Fermer"
                className="p-2 min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-lg text-[#5A6B7C] hover:text-[#0F2336] hover:bg-[#F1F5F9] disabled:opacity-40"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#0F2336] mb-1.5">
                  Nom du produit *
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3.5 py-2.5 min-h-[44px] text-sm rounded-lg border border-[#DCE4ED] bg-white text-[#0F2336] focus:outline-none focus:border-[#1D5CA4] focus:ring-2 focus:ring-[#1D5CA4]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#0F2336] mb-1.5">
                  Description
                </label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-[#DCE4ED] bg-white text-[#0F2336] focus:outline-none focus:border-[#1D5CA4] focus:ring-2 focus:ring-[#1D5CA4]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#0F2336] mb-1.5">
                    Catégorie
                  </label>
                  <input
                    type="text"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full px-3.5 py-2.5 min-h-[44px] text-sm rounded-lg border border-[#DCE4ED] bg-white text-[#0F2336] focus:outline-none focus:border-[#1D5CA4] focus:ring-2 focus:ring-[#1D5CA4]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0F2336] mb-1.5">
                    Photo (présélections)
                  </label>
                  <select
                    value={imageUrl}
                    onChange={(e) => setImageUrl(e.target.value)}
                    className="w-full px-3.5 py-2.5 min-h-[44px] text-sm rounded-lg border border-[#DCE4ED] bg-white text-[#0F2336] focus:outline-none focus:border-[#1D5CA4] focus:ring-2 focus:ring-[#1D5CA4]"
                  >
                    <option value={IMG_PAGNE_WAX}>Pagne Wax</option>
                    <option value={IMG_SAC_ELEGANCE}>Sac Élégance</option>
                    <option value={IMG_BOUBOU_BRODE}>Boubou Brodé</option>
                    <option value="">Sans photo</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#0F2336] mb-1.5">
                    Prix d’achat ({boutique.currency})
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={costPrice}
                    onChange={(e) => setCostPrice(e.target.value)}
                    className="w-full px-3.5 py-2.5 min-h-[44px] text-sm font-mono tabular-nums rounded-lg border border-[#DCE4ED] bg-white text-[#0F2336] focus:outline-none focus:border-[#1D5CA4] focus:ring-2 focus:ring-[#1D5CA4]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0F2336] mb-1.5">
                    Prix détail ({boutique.currency})
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={sellingPrice}
                    onChange={(e) => setSellingPrice(e.target.value)}
                    className="w-full px-3.5 py-2.5 min-h-[44px] text-sm font-mono tabular-nums rounded-lg border border-[#DCE4ED] bg-white text-[#0F2336] focus:outline-none focus:border-[#1D5CA4] focus:ring-2 focus:ring-[#1D5CA4]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#0F2336] mb-1.5">
                    Prix en gros (optionnel)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={wholesalePrice}
                    onChange={(e) => setWholesalePrice(e.target.value)}
                    placeholder="Ex. 10500"
                    className="w-full px-3.5 py-2.5 min-h-[44px] text-sm font-mono tabular-nums rounded-lg border border-[#DCE4ED] bg-white text-[#0F2336] focus:outline-none focus:border-[#1D5CA4] focus:ring-2 focus:ring-[#1D5CA4]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0F2336] mb-1.5">
                    Qté min. gros auto
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={wholesaleMinQty}
                    onChange={(e) => setWholesaleMinQty(e.target.value)}
                    placeholder="Ex. 5"
                    className="w-full px-3.5 py-2.5 min-h-[44px] text-sm font-mono tabular-nums rounded-lg border border-[#DCE4ED] bg-white text-[#0F2336] focus:outline-none focus:border-[#1D5CA4] focus:ring-2 focus:ring-[#1D5CA4]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#0F2336] mb-1.5">
                    Quantité disponible
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={quantity}
                    onChange={(e) => setQuantity(e.target.value)}
                    className="w-full px-3.5 py-2.5 min-h-[44px] text-sm font-mono tabular-nums rounded-lg border border-[#DCE4ED] bg-white text-[#0F2336] focus:outline-none focus:border-[#1D5CA4] focus:ring-2 focus:ring-[#1D5CA4]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#0F2336] mb-1.5">
                    Seuil d’alerte
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={alertThreshold}
                    onChange={(e) => setAlertThreshold(e.target.value)}
                    className="w-full px-3.5 py-2.5 min-h-[44px] text-sm font-mono tabular-nums rounded-lg border border-[#DCE4ED] bg-white text-[#0F2336] focus:outline-none focus:border-[#1D5CA4] focus:ring-2 focus:ring-[#1D5CA4]"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[#DCE4ED]">
                <button
                  type="button"
                  disabled={isPendingKey('save-product')}
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2.5 min-h-[44px] text-sm font-semibold border border-[#DCE4ED] text-[#0F2336] bg-white hover:bg-[#F1F5F9] rounded-lg disabled:opacity-50"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={isPendingKey('save-product')}
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 min-h-[44px] text-sm font-semibold text-white bg-[#0B1F33] hover:bg-[#1E4163] disabled:opacity-75 rounded-lg"
                >
                  {isPendingKey('save-product') ? (
                    <>
                      <ValidationSpinner size="sm" />
                      <span>Vérification &amp; enregistrement…</span>
                    </>
                  ) : (
                    <span>Enregistrer</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
