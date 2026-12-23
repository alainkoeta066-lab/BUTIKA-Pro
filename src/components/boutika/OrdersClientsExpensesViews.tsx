import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Plus,
  Search,
  UserPlus,
  XCircle,
} from 'lucide-react';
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
import { StatusBadge, TrustTone } from './ui/TrustPrimitives';

const orderStatusMeta = (
  status: BoutikaOrder['status'],
): { tone: TrustTone; icon: React.ReactNode } => {
  switch (status) {
    case 'Livrée':
      return { tone: 'success', icon: <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> };
    case 'En préparation':
      return { tone: 'info', icon: <Clock className="w-3.5 h-3.5 shrink-0" /> };
    case 'Annulée':
      return { tone: 'danger', icon: <XCircle className="w-3.5 h-3.5 shrink-0" /> };
    case 'En attente':
    default:
      return { tone: 'warning', icon: <Clock className="w-3.5 h-3.5 shrink-0" /> };
  }
};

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
        className="order-2 lg:order-1 lg:col-span-4 rounded-xl border border-[#DCE4ED] bg-white shadow-xs p-5 space-y-4"
      >
        <h2 className="text-base font-display font-bold text-[#0B1F33]">
          Nouvelle commande client
        </h2>

        <div>
          <label className="block text-xs font-semibold text-[#0F2336] mb-1.5">
            Nom du client *
          </label>
          <input
            type="text"
            required
            value={clientName}
            onChange={(e) => setClientName(e.target.value)}
            placeholder="Ex : Awa Ouédraogo"
            className="w-full px-3.5 py-2.5 min-h-[44px] text-sm rounded-lg border border-[#DCE4ED] bg-white text-[#0F2336] focus:outline-none focus:border-[#1D5CA4] focus:ring-2 focus:ring-[#1D5CA4]"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-[#0F2336] mb-1.5">Téléphone</label>
          <input
            type="text"
            value={clientPhone}
            onChange={(e) => setClientPhone(e.target.value)}
            className="w-full px-3.5 py-2.5 min-h-[44px] text-sm font-mono rounded-lg border border-[#DCE4ED] bg-white text-[#0F2336] focus:outline-none focus:border-[#1D5CA4] focus:ring-2 focus:ring-[#1D5CA4]"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-[#0F2336] mb-1.5">Produit</label>
          <select
            value={productId}
            onChange={(e) => setProductId(e.target.value)}
            className="w-full px-3.5 py-2.5 min-h-[44px] text-sm rounded-lg border border-[#DCE4ED] bg-white text-[#0F2336] focus:outline-none focus:border-[#1D5CA4] focus:ring-2 focus:ring-[#1D5CA4]"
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
            <label className="block text-xs font-semibold text-[#0F2336] mb-1.5">Quantité</label>
            <input
              type="number"
              min={1}
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              className="w-full px-3.5 py-2.5 min-h-[44px] text-sm font-mono tabular-nums rounded-lg border border-[#DCE4ED] bg-white text-[#0F2336] focus:outline-none focus:border-[#1D5CA4] focus:ring-2 focus:ring-[#1D5CA4]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#0F2336] mb-1.5">Paiement</label>
            <select
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value as PaymentMethodBF)}
              className="w-full px-3.5 py-2.5 min-h-[44px] text-sm rounded-lg border border-[#DCE4ED] bg-white text-[#0F2336] focus:outline-none focus:border-[#1D5CA4] focus:ring-2 focus:ring-[#1D5CA4]"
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
          className="w-full py-2.5 min-h-[44px] text-sm font-semibold text-white bg-[#0B1F33] hover:bg-[#1E4163] disabled:opacity-75 rounded-lg inline-flex items-center justify-center gap-2 transition-colors"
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
        <div className="flex items-center gap-1 p-1 bg-white border border-[#DCE4ED] rounded-xl overflow-x-auto">
          {(['Toutes', 'En attente', 'En préparation', 'Livrée', 'Annulée'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setFilterStatus(st)}
              className={`px-3.5 py-2 min-h-[40px] text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 transition-colors ${
                filterStatus === st
                  ? 'bg-[#0B1F33] text-white shadow-xs'
                  : 'text-[#5A6B7C] hover:text-[#0B1F33] hover:bg-[#F1F5F9]'
              }`}
            >
              {st}
            </button>
          ))}
        </div>

        {visible.length === 0 ? (
          <div className="rounded-xl border border-[#DCE4ED] bg-white p-8 text-center">
            <p className="text-sm font-semibold text-[#0F2336]">Aucune commande dans cette catégorie</p>
            <p className="text-xs text-[#5A6B7C] mt-1">
              Créez une nouvelle commande ou changez de filtre de statut.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {visible.map((order) => {
              const meta = orderStatusMeta(order.status);
              return (
                <div
                  key={order.id}
                  className="rounded-xl border border-[#DCE4ED] bg-white shadow-xs p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#5A6B7C]">
                      <span className="font-mono font-semibold text-[#0B1F33]">{order.id}</span>
                      <span>·</span>
                      <span>{order.createdAt}</span>
                      <span>·</span>
                      <span>{order.paymentMethod}</span>
                      <StatusBadge tone={meta.tone} label={order.status} icon={meta.icon} />
                    </div>
                    <p className="text-base font-display font-bold text-[#0F2336]">
                      {order.clientName}{' '}
                      <span className="text-xs font-mono font-normal text-[#5A6B7C]">
                        ({order.clientPhone})
                      </span>
                    </p>
                    <p className="text-xs text-[#5A6B7C]">
                      {order.items.map((i) => `${i.quantity} × ${i.productName}`).join(' · ')}
                    </p>
                  </div>

                  <div className="flex flex-col sm:items-end gap-2 shrink-0">
                    <span className="font-mono text-base font-bold text-[#1D5CA4] tabular-nums">
                      {formatFCFA(order.total)}
                    </span>
                    <div className="inline-flex items-center gap-2">
                      {isPendingKey(`order-status-${order.id}`) && (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#1D5CA4]">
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
                        className="px-3 py-2 min-h-[40px] text-xs font-semibold rounded-lg border border-[#DCE4ED] bg-[#F1F5F9] text-[#0F2336] disabled:opacity-60 focus:outline-none focus:border-[#1D5CA4]"
                      >
                        <option value="En attente">En attente</option>
                        <option value="En préparation">En préparation</option>
                        <option value="Livrée">Livrée</option>
                        <option value="Annulée">Annulée</option>
                      </select>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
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
        className="lg:col-span-4 rounded-xl border border-[#DCE4ED] bg-white shadow-xs p-5 space-y-4"
      >
        <h2 className="text-base font-display font-bold text-[#0B1F33]">Ajouter un client</h2>
        <div>
          <label className="block text-xs font-semibold text-[#0F2336] mb-1.5">Nom complet *</label>
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full px-3.5 py-2.5 min-h-[44px] text-sm rounded-lg border border-[#DCE4ED] bg-white text-[#0F2336] focus:outline-none focus:border-[#1D5CA4] focus:ring-2 focus:ring-[#1D5CA4]"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-[#0F2336] mb-1.5">Téléphone</label>
          <input
            type="text"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className="w-full px-3.5 py-2.5 min-h-[44px] text-sm font-mono rounded-lg border border-[#DCE4ED] bg-white text-[#0F2336] focus:outline-none focus:border-[#1D5CA4] focus:ring-2 focus:ring-[#1D5CA4]"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-[#0F2336] mb-1.5">
            Ville / Quartier
          </label>
          <input
            type="text"
            value={city}
            onChange={(e) => setCity(e.target.value)}
            className="w-full px-3.5 py-2.5 min-h-[44px] text-sm rounded-lg border border-[#DCE4ED] bg-white text-[#0F2336] focus:outline-none focus:border-[#1D5CA4] focus:ring-2 focus:ring-[#1D5CA4]"
          />
        </div>
        <button
          type="submit"
          disabled={isPendingKey('add-client')}
          className="w-full py-2.5 min-h-[44px] text-sm font-semibold text-white bg-[#0B1F33] hover:bg-[#1E4163] disabled:opacity-75 rounded-lg inline-flex items-center justify-center gap-2 transition-colors"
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
        {/* Résumé des dettes / crédits clients — bien distinct des encaissements */}
        <div
          className="rounded-xl border p-4 flex flex-wrap items-center justify-between gap-3"
          style={
            debtsSummary.totalDebt > 0
              ? { backgroundColor: '#FCF6EA', borderColor: '#EAD3A1', color: '#0F2336' }
              : { backgroundColor: '#ECF7F1', borderColor: '#B6DFCA', color: '#0F2336' }
          }
        >
          <div className="flex items-start gap-2.5">
            {debtsSummary.totalDebt > 0 ? (
              <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" style={{ color: '#A67617' }} />
            ) : (
              <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" style={{ color: '#16794B' }} />
            )}
            <div>
              <p
                className="text-xs font-semibold"
                style={{ color: debtsSummary.totalDebt > 0 ? '#A67617' : '#16794B' }}
              >
                Total crédits clients à encaisser
              </p>
              <p className="text-xl font-display font-bold font-mono tabular-nums mt-0.5 text-[#0F2336]">
                {formatFCFA(debtsSummary.totalDebt)}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <span className="text-xs font-semibold text-[#0F2336]">
              {debtsSummary.debtors.length} client(s) débiteur(s)
            </span>
            <button
              type="button"
              onClick={() => setOnlyDebtors((v) => !v)}
              className="px-3.5 py-2 min-h-[40px] text-xs font-semibold rounded-lg border transition-colors"
              style={
                onlyDebtors
                  ? { backgroundColor: '#0B1F33', color: '#FFFFFF', borderColor: '#0B1F33' }
                  : { backgroundColor: '#FFFFFF', color: '#0B1F33', borderColor: '#DCE4ED' }
              }
            >
              {onlyDebtors ? 'Voir tous les clients' : 'Filtrer avec crédit dû'}
            </button>
          </div>
        </div>

        <div className="relative max-w-md">
          <Search className="w-4 h-4 text-[#5A6B7C] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher un client par nom, téléphone ou ville…"
            className="w-full pl-10 pr-4 py-2.5 min-h-[44px] text-sm rounded-xl border border-[#DCE4ED] bg-white text-[#0F2336] placeholder:text-[#5A6B7C] focus:outline-none focus:border-[#1D5CA4] focus:ring-2 focus:ring-[#1D5CA4]"
          />
        </div>

        <div className="rounded-xl border border-[#DCE4ED] bg-white shadow-xs overflow-hidden">
          {filtered.length === 0 ? (
            <p className="p-6 text-center text-xs text-[#5A6B7C]">
              {onlyDebtors
                ? 'Aucun client avec un crédit en cours.'
                : 'Aucun client enregistré pour le moment.'}
            </p>
          ) : (
            <>
              <div className="sm:hidden divide-y divide-[#DCE4ED]">
                {filtered.map((c) => {
                  const debt = c.creditBalance ?? 0;
                  const isRepaying = repayingClientId === c.id;
                  return (
                    <div key={c.id} className="p-4 space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[#0F2336] break-words">
                            {c.name}
                          </p>
                          <p className="text-xs font-mono text-[#5A6B7C]">{c.phone}</p>
                        </div>
                        <span className="font-mono text-sm font-bold tabular-nums text-[#0F2336] shrink-0">
                          {formatFCFA(c.totalSpent)}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="text-[#5A6B7C]">
                          {c.city} · {c.ordersCount} achat{c.ordersCount > 1 ? 's' : ''}
                        </span>
                        {debt > 0 ? (
                          <StatusBadge
                            tone="warning"
                            label={`Dette : ${formatFCFA(debt)}`}
                            icon={<AlertTriangle className="w-3 h-3 shrink-0" />}
                          />
                        ) : (
                          <StatusBadge tone="success" label="À jour" />
                        )}
                      </div>
                      {debt > 0 &&
                        onRecordCreditRepayment &&
                        (isRepaying ? (
                          <div className="flex items-center gap-2 pt-1">
                            <input
                              type="number"
                              min={1}
                              max={debt}
                              value={repayAmount}
                              onChange={(e) => setRepayAmount(e.target.value)}
                              className="flex-1 min-w-0 px-3 py-2 min-h-[44px] text-xs font-mono tabular-nums rounded-lg border border-[#DCE4ED] bg-white text-[#0F2336]"
                            />
                            <button
                              type="button"
                              disabled={isPending}
                              onClick={() => confirmRepayment(c.id)}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[44px] text-xs font-semibold rounded-lg disabled:opacity-75"
                              style={{ backgroundColor: '#16794B', color: '#FFFFFF' }}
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
                              className="px-3 py-2 min-h-[44px] text-xs font-semibold rounded-lg border border-[#DCE4ED] text-[#0F2336] bg-white disabled:opacity-40"
                            >
                              Annuler
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => startRepayment(c)}
                            className="w-full py-2 min-h-[44px] text-xs font-semibold rounded-lg border"
                            style={{
                              backgroundColor: '#ECF7F1',
                              borderColor: '#B6DFCA',
                              color: '#16794B',
                            }}
                          >
                            Encaisser un remboursement
                          </button>
                        ))}
                    </div>
                  );
                })}
              </div>

              <div className="hidden sm:block overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead>
                    <tr className="border-b border-[#DCE4ED] text-xs font-semibold text-[#5A6B7C] bg-[#F1F5F9]">
                      <th className="py-3 px-4">Client</th>
                      <th className="py-3 px-4">Téléphone</th>
                      <th className="py-3 px-4">Localisation</th>
                      <th className="py-3 px-4 text-right">Achats</th>
                      <th className="py-3 px-4 text-right">Total dépensé</th>
                      <th className="py-3 px-4 text-right">Crédit dû</th>
                      <th className="py-3 px-4 text-right">Remboursement</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DCE4ED]">
                    {filtered.map((c) => {
                      const debt = c.creditBalance ?? 0;
                      const isRepaying = repayingClientId === c.id;
                      return (
                        <tr key={c.id} className="hover:bg-[#F1F5F9]">
                          <td className="py-3 px-4 font-semibold text-[#0F2336]">{c.name}</td>
                          <td className="py-3 px-4 font-mono text-xs text-[#5A6B7C] whitespace-nowrap">
                            {c.phone}
                          </td>
                          <td className="py-3 px-4 text-xs text-[#5A6B7C]">{c.city}</td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-[#0F2336]">
                            {c.ordersCount}
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-bold tabular-nums text-[#0F2336] whitespace-nowrap">
                            {formatFCFA(c.totalSpent)}
                          </td>
                          <td
                            className="py-3 px-4 text-right font-mono font-bold tabular-nums whitespace-nowrap"
                            style={{ color: debt > 0 ? '#B83737' : '#16794B' }}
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
                                    className="w-24 px-2.5 py-1.5 min-h-[36px] text-xs font-mono tabular-nums rounded-lg border border-[#DCE4ED] bg-white text-[#0F2336]"
                                  />
                                  <button
                                    type="button"
                                    disabled={isPending}
                                    onClick={() => confirmRepayment(c.id)}
                                    aria-label="Confirmer l'encaissement"
                                    className="p-2 min-w-[36px] min-h-[36px] rounded-lg inline-flex items-center justify-center disabled:opacity-75"
                                    style={{ backgroundColor: '#16794B', color: '#FFFFFF' }}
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
                                  className="px-3 py-1.5 min-h-[36px] text-xs font-semibold rounded-lg border"
                                  style={{
                                    backgroundColor: '#ECF7F1',
                                    borderColor: '#B6DFCA',
                                    color: '#16794B',
                                  }}
                                >
                                  Encaisser
                                </button>
                              )
                            ) : (
                              <StatusBadge tone="success" label="À jour" />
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
        className="lg:col-span-4 rounded-xl border border-[#DCE4ED] bg-white shadow-xs p-5 space-y-4"
      >
        <h2 className="text-base font-display font-bold text-[#0B1F33]">
          Enregistrer une dépense
        </h2>
        <div>
          <label className="block text-xs font-semibold text-[#0F2336] mb-1.5">Libellé *</label>
          <input
            type="text"
            required
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Ex : Facture SONABEL, transport…"
            className="w-full px-3.5 py-2.5 min-h-[44px] text-sm rounded-lg border border-[#DCE4ED] bg-white text-[#0F2336] focus:outline-none focus:border-[#1D5CA4] focus:ring-2 focus:ring-[#1D5CA4]"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-[#0F2336] mb-1.5">Catégorie</label>
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="w-full px-3.5 py-2.5 min-h-[44px] text-sm rounded-lg border border-[#DCE4ED] bg-white text-[#0F2336] focus:outline-none focus:border-[#1D5CA4] focus:ring-2 focus:ring-[#1D5CA4]"
          >
            <option value="Transport & Livraison">Transport &amp; Livraison</option>
            <option value="Loyer & Charges">Loyer &amp; Charges</option>
            <option value="Fournitures">Fournitures</option>
            <option value="Télécoms">Télécoms</option>
            <option value="Salaires">Salaires</option>
          </select>
        </div>
        <div>
          <label className="block text-xs font-semibold text-[#0F2336] mb-1.5">
            Montant (F CFA)
          </label>
          <input
            type="number"
            min={0}
            step={500}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="w-full px-3.5 py-2.5 min-h-[44px] text-sm font-mono tabular-nums rounded-lg border border-[#DCE4ED] bg-white text-[#0F2336] focus:outline-none focus:border-[#1D5CA4] focus:ring-2 focus:ring-[#1D5CA4]"
          />
        </div>
        <button
          type="submit"
          disabled={isPendingKey('add-expense')}
          className="w-full py-2.5 min-h-[44px] text-sm font-semibold text-white bg-[#0B1F33] hover:bg-[#1E4163] disabled:opacity-75 rounded-lg inline-flex items-center justify-center gap-2 transition-colors"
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

      <section className="lg:col-span-8 rounded-xl border border-[#DCE4ED] bg-white shadow-xs overflow-hidden">
        <div className="px-5 py-4 border-b border-[#DCE4ED] flex items-center justify-between gap-2">
          <h2 className="text-base font-display font-bold text-[#0B1F33]">
            Journal des dépenses
          </h2>
          <span className="font-mono text-sm font-bold text-[#B83737] tabular-nums">
            Total : {formatFCFA(totalExpenses)}
          </span>
        </div>

        {expenses.length === 0 ? (
          <p className="p-6 text-center text-xs text-[#5A6B7C]">
            Aucune dépense enregistrée pour le moment.
          </p>
        ) : (
          <>
            <div className="sm:hidden divide-y divide-[#DCE4ED]">
              {expenses.map((exp) => (
                <div key={exp.id} className="p-4 flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-sm font-semibold text-[#0F2336] break-words">{exp.label}</p>
                    <p className="text-xs text-[#5A6B7C]">
                      {exp.date} · {exp.category}
                    </p>
                  </div>
                  <span className="font-mono text-sm font-bold tabular-nums text-[#B83737] shrink-0">
                    -{formatFCFA(exp.amount)}
                  </span>
                </div>
              ))}
            </div>

            <div className="hidden sm:block overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead>
                  <tr className="border-b border-[#DCE4ED] text-xs font-semibold text-[#5A6B7C] bg-[#F1F5F9]">
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4">Libellé</th>
                    <th className="py-3 px-4">Catégorie</th>
                    <th className="py-3 px-4 text-right">Montant</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DCE4ED]">
                  {expenses.map((exp) => (
                    <tr key={exp.id} className="hover:bg-[#F1F5F9]">
                      <td className="py-3 px-4 font-mono text-xs text-[#5A6B7C] whitespace-nowrap">
                        {exp.date}
                      </td>
                      <td className="py-3 px-4 font-semibold text-[#0F2336]">{exp.label}</td>
                      <td className="py-3 px-4 text-xs text-[#5A6B7C]">{exp.category}</td>
                      <td className="py-3 px-4 text-right font-mono font-bold tabular-nums text-[#B83737] whitespace-nowrap">
                        -{formatFCFA(exp.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </div>
  );
};
