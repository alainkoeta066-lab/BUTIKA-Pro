import React, { useMemo, useState } from 'react';
import { Edit3, Package, Plus, Search, Trash2, X } from 'lucide-react';
import {
  IMG_BOUBOU_BRODE,
  IMG_PAGNE_WAX,
  IMG_SAC_ELEGANCE,
  formatFCFA,
} from '../../data/boutikaSeed';
import { BoutikaProduct, BoutiqueProfile } from '../../types/boutika';
import { useDelayedValidation } from '../../hooks/useDelayedValidation';
import { ValidationSpinner } from './ValidationSpinner';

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
    setImageUrl(p.imageUrl);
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
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher un produit par nom ou identifiant..."
            className="w-full pl-9 pr-4 py-2.5 min-h-[44px] text-sm rounded-xl border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>

        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          <span>Ajouter un produit</span>
        </button>
      </div>

      <div className="flex items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-xl overflow-x-auto">
        {categories.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setCategoryFilter(cat)}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 ${
              categoryFilter === cat
                ? 'bg-white text-[#080E1E] shadow-sm'
                : 'text-slate-600 hover:text-[#080E1E]'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {filtered.map((p) => {
          const isLow = p.quantity <= p.alertThreshold;
          const margin = p.sellingPrice - p.costPrice;
          return (
            <div
              key={p.id}
              className="rounded-2xl border border-slate-200 bg-white overflow-hidden flex flex-col justify-between"
            >
              <div>
                <div className="aspect-[16/10] bg-slate-100 relative overflow-hidden">
                  {p.imageUrl ? (
                    <img
                      src={p.imageUrl}
                      alt={p.name}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-slate-400">
                      <Package className="w-8 h-8" />
                    </div>
                  )}
                </div>

                <div className="p-4 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs text-slate-500 font-mono">
                        {p.id} · {p.category}
                      </p>
                      <h3 className="text-base font-display font-bold text-[#080E1E] truncate">
                        {p.name}
                      </h3>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="font-mono text-sm font-bold text-blue-600 tabular-nums block">
                        {formatFCFA(p.sellingPrice)}
                      </span>
                      {typeof p.wholesalePrice === 'number' && p.wholesalePrice > 0 && (
                        <span className="text-[11px] font-mono font-semibold text-emerald-700 tabular-nums block">
                          Gros : {formatFCFA(p.wholesalePrice)}
                          {typeof p.wholesaleMinQty === 'number' && p.wholesaleMinQty > 0
                            ? ` (≥${p.wholesaleMinQty})`
                            : ''}
                        </span>
                      )}
                    </div>
                  </div>

                  <p className="text-xs text-slate-600 line-clamp-2">{p.description}</p>

                  <div className="pt-2 border-t border-slate-100 grid grid-cols-3 gap-2 text-xs">
                    <div>
                      <p className="text-slate-400">Achat</p>
                      <p className="font-mono font-medium tabular-nums text-slate-700">
                        {formatFCFA(p.costPrice)}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-400">Marge</p>
                      <p className="font-mono font-medium tabular-nums text-emerald-700">
                        +{formatFCFA(margin)}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-400">Stock</p>
                      <p
                        className={`font-mono font-semibold tabular-nums ${
                          isLow ? 'text-amber-600' : 'text-[#080E1E]'
                        }`}
                      >
                        {p.quantity} u (seuil {p.alertThreshold})
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              <div className="px-4 py-3 bg-slate-50 border-t border-slate-100 flex items-center justify-between gap-2 text-xs">
                <span className="text-slate-500 font-mono">Ajouté le {p.createdAt}</span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => openEdit(p)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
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
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-red-600 text-white font-semibold disabled:opacity-75"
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
                      className="p-1.5 rounded-lg text-slate-400 hover:text-red-600"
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

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white border border-slate-200 p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-display font-bold text-[#080E1E]">
                {editing ? 'Modifier le produit' : `Nouveau produit · ${boutique.name}`}
              </h2>
              <button
                type="button"
                disabled={isPendingKey('save-product')}
                onClick={() => setModalOpen(false)}
                className="p-2 text-slate-400 hover:text-slate-700 disabled:opacity-40"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Nom du produit *</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Description</label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Catégorie</label>
                  <input
                    type="text"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Photo (présélections)</label>
                  <select
                    value={imageUrl}
                    onChange={(e) => setImageUrl(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white"
                  >
                    <option value={IMG_PAGNE_WAX}>Pagne Wax</option>
                    <option value={IMG_SAC_ELEGANCE}>Sac Élégance</option>
                    <option value={IMG_BOUBOU_BRODE}>Boubou Brodé</option>
                    <option value="">Sans photo</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Prix d’achat ({boutique.currency})
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={costPrice}
                    onChange={(e) => setCostPrice(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Prix détail ({boutique.currency})
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={sellingPrice}
                    onChange={(e) => setSellingPrice(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Prix en gros (optionnel)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={wholesalePrice}
                    onChange={(e) => setWholesalePrice(e.target.value)}
                    placeholder="Ex. 10500"
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Qté min. gros auto
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={wholesaleMinQty}
                    onChange={(e) => setWholesaleMinQty(e.target.value)}
                    placeholder="Ex. 5"
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Quantité disponible</label>
                  <input
                    type="number"
                    min={0}
                    value={quantity}
                    onChange={(e) => setQuantity(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Seuil d’alerte</label>
                  <input
                    type="number"
                    min={0}
                    value={alertThreshold}
                    onChange={(e) => setAlertThreshold(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  disabled={isPendingKey('save-product')}
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-sm font-medium border border-slate-300 rounded-lg disabled:opacity-50"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={isPendingKey('save-product')}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-75 rounded-lg"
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
