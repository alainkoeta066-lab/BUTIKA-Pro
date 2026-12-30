import { calculateBoutiqueFinancials } from '../../utils/finance';
import {
  formatFCFA,
  normalizeText,
  readBoutiqueRows,
} from './extractors';
import type { ShopTool } from './types';

function makeBoutiqueProfileTool(): ShopTool<Record<string, never>> {
  return {
    name: 'boutique.profile',
    entities: ['boutiqueProfile'],
    description: 'Fournit les informations d’identité, adresse, ville, horaires et moyens de paiement de la boutique.',
    samples: [
      'Quels sont les horaires d’ouverture de ma boutique ?',
      'Quelle est l’adresse et le téléphone de la boutique ?',
      'Donne les informations générales de ma boutique',
    ],
    score(text) {
      const q = normalizeText(text);
      if (/\b(etat complet|resume general|vue d ensemble|toute l activite)\b/.test(q)) return 0.1;
      if (/\b(horaires? d ouverture|adresse.*boutique|informations generales.*boutique|moyens de paiement acceptes|ville.*boutique)\b/.test(q)) {
        return 0.94;
      }
      if (q.includes('boutique') && /\b(horaire|horaires|adresse|telephone|ville|nom|infos?)\b/.test(q)) {
        return 0.88;
      }
      return 0;
    },
    parse(text) {
      const q = normalizeText(text);
      if (/\b(proprietaire|whatsapp|abonnement|etat complet|resume general|vue d ensemble)\b/.test(q)) {
        return null;
      }
      if (/\b(horaire|horaires|adresse|moyens de paiement acceptes)\b/.test(q)) {
        return {};
      }
      if (q.includes('boutique') && /\b(info|infos|information|informations|telephone|ville|profil)\b/.test(q)) {
        return {};
      }
      return null;
    },
    run(snap) {
      const b = snap.boutique;
      const lines = [
        `• Nom & identifiant : ${b.name} (${b.id})`,
        `• Gérant / propriétaire : ${b.ownerName}`,
        `• Téléphone : ${b.phone}`,
        `• Ville & adresse : ${b.city} — ${b.address}`,
        `• Horaires : ${b.openingHours}`,
        `• Secteur : ${b.category}`,
        `• Paiements acceptés : ${b.acceptedPayments.join(', ')}`,
        `• Devise : ${b.currency}`,
      ];

      return {
        ok: true,
        text: `Fiche boutique « ${b.name} » :\n${lines.join('\n')}`,
        data: { boutiqueId: b.id, name: b.name, city: b.city, openingHours: b.openingHours },
        sources: [`Profil boutique (${b.id})`],
        rowsUsed: 1,
      };
    },
  };
}

function makeBoutiqueOverviewTool(): ShopTool<Record<string, never>> {
  return {
    name: 'boutique.overview',
    entities: [
      'boutiqueProfile',
      'product',
      'sale',
      'order',
      'client',
      'expense',
      'supplier',
      'subscription',
    ],
    description: 'Vue complète 360° de la boutique (produits, ruptures, ventes, commandes, clients, fournisseurs, dépenses, bénéfice et abonnement).',
    samples: [
      'Quel est l’état complet de ma boutique ?',
      'Donne-moi un résumé général de toute l’activité',
      'Vue d’ensemble complète de la boutique',
    ],
    score(text) {
      const q = normalizeText(text);
      if (/\b(etat complet|resume general|vue d ensemble|toute l activite|situation generale)\b/.test(q)) {
        return 0.95;
      }
      return 0;
    },
    parse(text) {
      const q = normalizeText(text);
      if (/\b(etat complet|resume general|vue d ensemble|toute l activite|situation generale)\b/.test(q)) {
        return {};
      }
      return null;
    },
    run(snap) {
      const b = snap.boutique;
      const products = readBoutiqueRows(b.id, snap.products, 'product');
      const salesAll = readBoutiqueRows(b.id, snap.sales, 'sale');
      const validSales = salesAll.filter((s) => s.status === 'Validée');
      const orders = readBoutiqueRows(b.id, snap.orders, 'order');
      const clients = readBoutiqueRows(b.id, snap.clients, 'client');
      const expenses = readBoutiqueRows(b.id, snap.expenses, 'expense');
      const suppliers = readBoutiqueRows(b.id, snap.suppliers, 'supplier');

      const outCount = products.filter((p) => p.quantity <= 0).length;
      const lowCount = products.filter((p) => p.quantity > 0 && p.quantity <= p.alertThreshold).length;
      const pendingOrders = orders.filter((o) => o.status === 'En attente' || o.status === 'En préparation').length;
      const fin = calculateBoutiqueFinancials(validSales, products, expenses);

      const lines = [
        `• Abonnement : ${(snap.plan || { name: 'Essai / À vie' }).name} — ${snap.subscription.status} (exp. ${snap.subscription.expirationDate})`,
        `• Produits : ${products.length} référence(s) (${outCount} fini(s), ${lowCount} stock bas)`,
        `• Ventes validées : ${validSales.length} (${formatFCFA(fin.totalRevenue)})`,
        `• Commandes en cours : ${pendingOrders} sur ${orders.length}`,
        `• Clients : ${clients.length} · Fournisseurs : ${suppliers.length}`,
        `• Dépenses : ${formatFCFA(fin.totalExpenses)} (${expenses.length} écritures)`,
        `• Bénéfice net estimé : ${fin.netProfit >= 0 ? '+' : ''}${formatFCFA(fin.netProfit)}`,
      ];

      return {
        ok: true,
        text: `État complet de ${b.name} (${b.city}) au ${snap.today} :\n${lines.join('\n')}`,
        data: {
          productsCount: products.length,
          validSalesCount: validSales.length,
          totalRevenue: fin.totalRevenue,
          totalExpenses: fin.totalExpenses,
          netProfit: fin.netProfit,
        },
        sources: [
          `Profil ${b.name}`,
          `Produits (${products.length})`,
          `Ventes (${validSales.length})`,
          `Commandes (${orders.length})`,
          `Clients (${clients.length})`,
          `Dépenses (${expenses.length})`,
          `Fournisseurs (${suppliers.length})`,
        ],
        rowsUsed: products.length + salesAll.length + orders.length + clients.length + expenses.length + suppliers.length,
      };
    },
  };
}

export const BOUTIQUE_TOOLS: readonly ShopTool<unknown>[] = [
  makeBoutiqueProfileTool() as ShopTool<unknown>,
  makeBoutiqueOverviewTool() as ShopTool<unknown>,
];
