import React, { useMemo, useState } from 'react';
import { Check, Plus, Search, UserPlus } from 'lucide-react';
import { formatFCFA } from '../../data/boutikaSeed';
import { summarizeClientDebts } from '../../utils/credits';
import {
  BoutikaClient,
  BoutikaExpense,
  BoutikaOrder,
  BoutikaProduct,
  BoutiqueProfile,
  PaymentMethodBF,
} from '../../types/boutika';
import { useDelayedValidation } from '../../hooks/useDelayedValidation';
import { ValidationSpinner } from './ValidationSpinner';

/* ── 6. COMMANDES ── */
export const OrdersView: React.FC<{
  boutique: BoutiqueProfile;
  orders: BoutikaOrder[];
  products: BoutikaProduct[];
  onCreateOrder: (params: {
    clientName: string;
    clientPhone: string;
    productId: string;
    quantity: number;
    paymentMethod: PaymentMethodBF;
  }) => void;
  onUpdateOrderStatus: (orderId: string, status: BoutikaOrder['status']) => void;
}> = ({ boutique, orders, products, onCreateOrder, onUpdateOrderStatus }) => {
  const [filterStatus, setFilterStatus] = useState<'Toutes' | BoutikaOrder['status']>('Toutes');
  const [clientName, setClientName] = useState('');
  const [clientPhone, setClientPhone] = useState('+226 ');
  const [productId, setProductId] = useState(products[0]?.id || '');
  const [quantity, setQuantity] = useState('1');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodBF>(
    boutique.acceptedPayments[0] || 'Orange Money',
  );
  const { isPending, isPendingKey, runDelayed } = useDelayedValidation();

  const visible = useMemo(
    () => (filterStatus === 'Toutes' ? orders : orders.filter((o) => o.status === filterStatus)),
    [orders, filterStatus],
  );

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (isPending) return;
    const targetPid = productId || products[0]?.id;
    if (!clientName.trim() || !targetPid) return;
    const payload = {
      clientName: clientName.trim(),
      clientPhone: clientPhone.trim() || '+226',
      productId: targetPid,
      quantity: Math.max(1, Math.floor(Number(quantity) || 1)),
      paymentMethod,
    };
    runDelayed('create-order', () => {
      onCreateOrder(payload);
      setClientName('');
      setClientPhone('+226 ');
      setQuantity('1');
    });
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <form
        onSubmit={handleCreate}
        className="order-2 lg:order-1 lg:col-span-4 rounded-2xl border border-slate-200 bg-white p-5 space-y-4"
      >
        <h2 className="text-base font-display font-bold text-[#080E1E]">Nouvelle commande client</h2>

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">Nom du client *</label>
          <input
            type="text"
            required
            value={clientName}
            onChange={(e) => setClientName(e.target.value)}
            placeholder="Ex : Awa Ouédraogo"
            className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">Téléphone</label>
          <input
            type="text"
            value={clientPhone}
            onChange={(e) => setClientPhone(e.target.value)}
            className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">Produit</label>
          <select
            value={productId}
            onChange={(e) => setProductId(e.target.value)}
            className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white"
          >
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} — {formatFCFA(p.sellingPrice)}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Quantité</label>
            <input
              type="number"
              min={1}
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Paiement</label>
            <select
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value as PaymentMethodBF)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white"
            >
              {boutique.acceptedPayments.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
        </div>

        <button
          type="submit"
          disabled={isPendingKey('create-order')}
          className="w-full py-2.5 min-h-[44px] text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-75 rounded-lg inline-flex items-center justify-center gap-2"
        >
          {isPendingKey('create-order') ? (
            <>
              <ValidationSpinner size="sm" />
              <span>Vérification &amp; validation…</span>
            </>
          ) : (
            <>
              <Plus className="w-4 h-4" />
              <span>Créer la commande</span>
            </>
          )}
        </button>
      </form>

      <section className="order-1 lg:order-2 lg:col-span-8 space-y-4">
        <div className="flex items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-xl overflow-x-auto">
          {(['Toutes', 'En attente', 'En préparation', 'Livrée', 'Annulée'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setFilterStatus(st)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 ${
                filterStatus === st ? 'bg-white text-[#080E1E] shadow-sm' : 'text-slate-600'
              }`}
            >
              {st}
            </button>
          ))}
        </div>

        <div className="space-y-3">
          {visible.map((order) => (
            <div
              key={order.id}
              className="rounded-2xl border border-slate-200 bg-white p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  <span className="font-mono font-semibold text-[#080E1E]">{order.id}</span>
                  <span>·</span>
                  <span>{order.createdAt}</span>
                  <span>·</span>
                  <span>{order.paymentMethod}</span>
                </div>
                <p className="text-base font-display font-bold text-[#080E1E]">
                  {order.clientName}{' '}
                  <span className="text-xs font-mono font-normal text-slate-500">
                    ({order.clientPhone})
                  </span>
                </p>
                <p className="text-xs text-slate-600">
                  {order.items.map((i) => `${i.quantity} × ${i.productName}`).join(' · ')}
                </p>
              </div>

              <div className="flex flex-col sm:items-end gap-2 shrink-0">
                <span className="font-mono text-base font-bold text-blue-600 tabular-nums">
                  {formatFCFA(order.total)}
                </span>
                <div className="inline-flex items-center gap-2">
                  {isPendingKey(`order-status-${order.id}`) && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700">
                      <ValidationSpinner size="xs" />
                      <span>Vérification…</span>
                    </span>
                  )}
                  <select
                    value={order.status}
                    disabled={isPending}
                    onChange={(e) => {
                      const nextStatus = e.target.value as BoutikaOrder['status'];
                      runDelayed(`order-status-${order.id}`, () =>
                        onUpdateOrderStatus(order.id, nextStatus),
                      );
                    }}
                    aria-label="Statut de commande"
                    className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 bg-slate-50 text-[#080E1E] disabled:opacity-60"
                  >
                    <option value="En attente">En attente</option>
                    <option value="En préparation">En préparation</option>
                    <option value="Livrée">Livrée</option>
                    <option value="Annulée">Annulée</option>
                  </select>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};

/* ── 7. CLIENTS & CRÉDITS ── */
export const ClientsView: React.FC<{
  clients: BoutikaClient[];
  onAddClient: (c: { name: string; phone: string; city: string }) => void;
  onRecordCreditRepayment?: (clientId: string, amount: number) => void;
}> = ({ clients, onAddClient, onRecordCreditRepayment }) => {
  const [search, setSearch] = useState('');
  const [onlyDebtors, setOnlyDebtors] = useState(false);
  const [repayingClientId, setRepayingClientId] = useState<string | null>(null);
  const [repayAmount, setRepayAmount] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('+226 ');
  const [city, setCity] = useState('Ouagadougou');
  const { isPending, isPendingKey, runDelayed } = useDelayedValidation();

  const debtsSummary = useMemo(() => summarizeClientDebts(clients, []), [clients]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return clients.filter((c) => {
      if (onlyDebtors && (c.creditBalance ?? 0) <= 0) return false;
      return (
        !q ||
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        c.city.toLowerCase().includes(q)
      );
    });
  }, [clients, search, onlyDebtors]);

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (isPending || !name.trim()) return;
    const payload = {
      name: name.trim(),
      phone: phone.trim() || '+226',
      city: city.trim() || 'Ouagadougou',
    };
    runDelayed('add-client', () => {
      onAddClient(payload);
      setName('');
      setPhone('+226 ');
    });
  };

  const startRepayment = (c: BoutikaClient) => {
    if (isPending) return;
    setRepayingClientId(c.id);
    setRepayAmount(String(c.creditBalance ?? 0));
  };

  const confirmRepayment = (clientId: string) => {
    if (isPending) return;
    const amt = Math.max(0, Math.round(Number(repayAmount) || 0));
    runDelayed(`repay-${clientId}`, () => {
      if (amt > 0) {
        onRecordCreditRepayment?.(clientId, amt);
      }
      setRepayingClientId(null);
      setRepayAmount('');
    });
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <form
        onSubmit={handleAdd}
        className="lg:col-span-4 rounded-2xl border border-slate-200 bg-white p-5 space-y-4"
      >
        <h2 className="text-base font-display font-bold text-[#080E1E]">Ajouter un client</h2>
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">Nom complet *</label>
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">Téléphone</label>
          <input
            type="text"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">Ville / Quartier</label>
          <input
            type="text"
            value={city}
            onChange={(e) => setCity(e.target.value)}
            className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
          />
        </div>
        <button
          type="submit"
          disabled={isPendingKey('add-client')}
          className="w-full py-2.5 min-h-[44px] text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-75 rounded-lg inline-flex items-center justify-center gap-2"
        >
          {isPendingKey('add-client') ? (
            <>
              <ValidationSpinner size="sm" />
              <span>Vérification &amp; enregistrement…</span>
            </>
          ) : (
            <>
              <UserPlus className="w-4 h-4" />
              <span>Enregistrer le client</span>
            </>
          )}
        </button>
      </form>

      <section className="lg:col-span-8 space-y-4">
        {/* Résumé des dettes / crédits clients */}
        <div
          className="rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-3"
          style={
            debtsSummary.totalDebt > 0
              ? { backgroundColor: '#FEF2F2', borderColor: '#FECACA', color: '#991B1B' }
              : { backgroundColor: '#ECFDF5', borderColor: '#A7F3D0', color: '#065F46' }
          }
        >
          <div>
            <p className="text-xs font-semibold">Total crédits clients à encaisser</p>
            <p className="text-xl font-display font-bold font-mono tabular-nums mt-0.5">
              {formatFCFA(debtsSummary.totalDebt)}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium">
              {debtsSummary.debtors.length} client(s) débiteur(s)
            </span>
            <button
              type="button"
              onClick={() => setOnlyDebtors((v) => !v)}
              className="px-3 py-1.5 text-xs font-semibold rounded-lg border"
              style={
                onlyDebtors
                  ? { backgroundColor: '#080E1E', color: '#FFFFFF', borderColor: '#080E1E' }
                  : { backgroundColor: '#FFFFFF', color: '#080E1E', borderColor: '#CBD5E1' }
              }
            >
              {onlyDebtors ? 'Voir tous les clients' : 'Filtrer avec crédit dû'}
            </button>
          </div>
        </div>

        <div className="relative max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher un client par nom, téléphone ou ville..."
            className="w-full pl-9 pr-4 py-2.5 min-h-[44px] text-sm rounded-xl border border-slate-300 bg-white"
          />
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
          {filtered.length === 0 ? (
            <p className="p-6 text-center text-xs text-slate-500">
              {onlyDebtors
                ? 'Aucun client avec un crédit en cours.'
                : 'Aucun client enregistré pour le moment.'}
            </p>
          ) : (
            <>
              <div className="sm:hidden divide-y divide-slate-100">
                {filtered.map((c) => {
                  const debt = c.creditBalance ?? 0;
                  const isRepaying = repayingClientId === c.id;
                  return (
                    <div key={c.id} className="p-4 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[#080E1E] break-words">{c.name}</p>
                          <p className="text-xs font-mono text-slate-600">{c.phone}</p>
                        </div>
                        <span className="font-mono text-sm font-bold tabular-nums text-[#080E1E] shrink-0">
                          {formatFCFA(c.totalSpent)}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="text-slate-500">
                          {c.city} · {c.ordersCount} achat{c.ordersCount > 1 ? 's' : ''}
                        </span>
                        <span
                          className="font-mono font-bold"
                          style={{ color: debt > 0 ? '#DC2626' : '#047857' }}
                        >
                          {debt > 0 ? `Dette : ${formatFCFA(debt)}` : 'À jour'}
                        </span>
                      </div>
                      {debt > 0 && onRecordCreditRepayment && (
                        isRepaying ? (
                          <div className="flex items-center gap-2 pt-1">
                            <input
                              type="number"
                              min={1}
                              max={debt}
                              value={repayAmount}
                              onChange={(e) => setRepayAmount(e.target.value)}
                              className="flex-1 min-w-0 px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-300"
                            />
                            <button
                              type="button"
                              disabled={isPending}
                              onClick={() => confirmRepayment(c.id)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg disabled:opacity-75"
                              style={{ backgroundColor: '#15803D', color: '#FFFFFF' }}
                            >
                              {isPendingKey(`repay-${c.id}`) ? (
                                <>
                                  <ValidationSpinner size="xs" />
                                  <span>Validation…</span>
                                </>
                              ) : (
                                <span>Valider</span>
                              )}
                            </button>
                            <button
                              type="button"
                              disabled={isPending}
                              onClick={() => setRepayingClientId(null)}
                              className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-300 disabled:opacity-40"
                            >
                              Annuler
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => startRepayment(c)}
                            className="w-full py-1.5 text-xs font-semibold rounded-lg border"
                            style={{ backgroundColor: '#ECFDF5', borderColor: '#10B981', color: '#065F46' }}
                          >
                            Encaisser un remboursement
                          </button>
                        )
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="hidden sm:block overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs text-slate-500 bg-slate-50">
                      <th className="py-3 px-4 font-medium">Client</th>
                      <th className="py-3 px-4 font-medium">Téléphone</th>
                      <th className="py-3 px-4 font-medium">Localisation</th>
                      <th className="py-3 px-4 text-right font-medium">Achats</th>
                      <th className="py-3 px-4 text-right font-medium">Total dépensé</th>
                      <th className="py-3 px-4 text-right font-medium">Crédit dû</th>
                      <th className="py-3 px-4 text-right font-medium">Remboursement</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filtered.map((c) => {
                      const debt = c.creditBalance ?? 0;
                      const isRepaying = repayingClientId === c.id;
                      return (
                        <tr key={c.id} className="hover:bg-slate-50">
                          <td className="py-3 px-4 font-semibold text-[#080E1E]">{c.name}</td>
                          <td className="py-3 px-4 font-mono text-xs text-slate-600 whitespace-nowrap">
                            {c.phone}
                          </td>
                          <td className="py-3 px-4 text-xs text-slate-600">{c.city}</td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                            {c.ordersCount}
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-bold tabular-nums text-[#080E1E] whitespace-nowrap">
                            {formatFCFA(c.totalSpent)}
                          </td>
                          <td
                            className="py-3 px-4 text-right font-mono font-bold tabular-nums whitespace-nowrap"
                            style={{ color: debt > 0 ? '#DC2626' : '#047857' }}
                          >
                            {debt > 0 ? formatFCFA(debt) : '0 F CFA'}
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            {debt > 0 && onRecordCreditRepayment ? (
                              isRepaying ? (
                                <div className="inline-flex items-center gap-1.5">
                                  <input
                                    type="number"
                                    min={1}
                                    max={debt}
                                    value={repayAmount}
                                    onChange={(e) => setRepayAmount(e.target.value)}
                                    className="w-24 px-2 py-1 text-xs font-mono rounded border border-slate-300"
                                  />
                                  <button
                                    type="button"
                                    disabled={isPending}
                                    onClick={() => confirmRepayment(c.id)}
                                    aria-label="Confirmer l'encaissement"
                                    className="p-1.5 rounded inline-flex items-center justify-center disabled:opacity-75"
                                    style={{ backgroundColor: '#15803D', color: '#FFFFFF' }}
                                  >
                                    {isPendingKey(`repay-${c.id}`) ? (
                                      <ValidationSpinner size="xs" />
                                    ) : (
                                      <Check className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => startRepayment(c)}
                                  className="px-2.5 py-1 text-xs font-semibold rounded-lg border"
                                  style={{ backgroundColor: '#ECFDF5', borderColor: '#10B981', color: '#065F46' }}
                                >
                                  Encaisser
                                </button>
                              )
                            ) : (
                              <span className="text-xs text-slate-400">À jour</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </section>
    </div>
  );
};

/* ── 8. DÉPENSES ── */
export const ExpensesView: React.FC<{
  expenses: BoutikaExpense[];
  onAddExpense: (e: { label: string; category: string; amount: number }) => void;
}> = ({ expenses, onAddExpense }) => {
  const [label, setLabel] = useState('');
  const [category, setCategory] = useState('Transport & Livraison');
  const [amount, setAmount] = useState('2500');
  const { isPendingKey, runDelayed } = useDelayedValidation();

  const totalExpenses = useMemo(() => expenses.reduce((a, e) => a + e.amount, 0), [expenses]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isPendingKey('add-expense') || !label.trim()) return;
    const payload = {
      label: label.trim(),
      category,
      amount: Math.max(0, Number(amount) || 0),
    };
    runDelayed('add-expense', () => {
      onAddExpense(payload);
      setLabel('');
      setAmount('2500');
    });
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <form
        onSubmit={handleSubmit}
        className="lg:col-span-4 rounded-2xl border border-slate-200 bg-white p-5 space-y-4"
      >
        <h2 className="text-base font-display font-bold text-[#080E1E]">Enregistrer une dépense</h2>
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">Libellé *</label>
          <input
            type="text"
            required
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Ex : Facture SONABEL, transport..."
            className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">Catégorie</label>
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white"
          >
            <option value="Transport & Livraison">Transport &amp; Livraison</option>
            <option value="Loyer & Charges">Loyer &amp; Charges</option>
            <option value="Fournitures">Fournitures</option>
            <option value="Télécoms">Télécoms</option>
            <option value="Salaires">Salaires</option>
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">Montant (F CFA)</label>
          <input
            type="number"
            min={0}
            step={500}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300"
          />
        </div>
        <button
          type="submit"
          disabled={isPendingKey('add-expense')}
          className="w-full py-2.5 min-h-[44px] text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-75 rounded-lg inline-flex items-center justify-center gap-2"
        >
          {isPendingKey('add-expense') ? (
            <>
              <ValidationSpinner size="sm" />
              <span>Vérification &amp; enregistrement…</span>
            </>
          ) : (
            <>
              <Plus className="w-4 h-4" />
              <span>Ajouter la dépense</span>
            </>
          )}
        </button>
      </form>

      <section className="lg:col-span-8 rounded-2xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-base font-display font-bold text-[#080E1E]">Journal des dépenses</h2>
          <span className="font-mono text-sm font-bold text-[#080E1E] tabular-nums">
            Total : {formatFCFA(totalExpenses)}
          </span>
        </div>

        <div className="sm:hidden divide-y divide-slate-100">
          {expenses.map((exp) => (
            <div key={exp.id} className="p-4 flex items-start justify-between gap-3">
              <div className="min-w-0 space-y-0.5">
                <p className="text-sm font-medium text-[#080E1E] break-words">{exp.label}</p>
                <p className="text-xs text-slate-500">
                  {exp.date} · {exp.category}
                </p>
              </div>
              <span className="font-mono text-sm font-semibold tabular-nums text-red-600 shrink-0">
                -{formatFCFA(exp.amount)}
              </span>
            </div>
          ))}
        </div>

        <div className="hidden sm:block overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead>
              <tr className="border-b border-slate-200 text-xs text-slate-500 bg-slate-50">
                <th className="py-3 px-4 font-medium">Date</th>
                <th className="py-3 px-4 font-medium">Libellé</th>
                <th className="py-3 px-4 font-medium">Catégorie</th>
                <th className="py-3 px-4 text-right font-medium">Montant</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {expenses.map((exp) => (
                <tr key={exp.id} className="hover:bg-slate-50">
                  <td className="py-3 px-4 font-mono text-xs text-slate-500 whitespace-nowrap">
                    {exp.date}
                  </td>
                  <td className="py-3 px-4 font-medium text-[#080E1E]">{exp.label}</td>
                  <td className="py-3 px-4 text-xs text-slate-600">{exp.category}</td>
                  <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums text-red-600 whitespace-nowrap">
                    -{formatFCFA(exp.amount)}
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
