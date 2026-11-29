import { normalizeText, readBoutiqueRows } from './extractors';
import type { ShopTool } from './types';

function makeHelpCapabilitiesTool(): ShopTool<Record<string, never>> {
  return {
    name: 'help.capabilities',
    entities: ['boutiqueProfile'],
    description: 'Présente les capacités de l’assistant connecté à toute la boutique et des exemples concrets de questions.',
    samples: [
      'Bonjour, que sais-tu faire ?',
      'Aide-moi à utiliser l’assistant',
      'Quelles questions puis-je te poser ?',
    ],
    score(text) {
      const q = normalizeText(text);
      if (/^(bonjour|bonsoir|salut|cc|coucou|aide|help)\b/.test(q) && q.split(' ').length <= 6) {
        return 0.9;
      }
      if (/\b(que sais tu faire|quelles questions|aide moi a utiliser|comment t utiliser)\b/.test(q)) {
        return 0.94;
      }
      return 0;
    },
    parse(text) {
      const q = normalizeText(text);
      if (/^(bonjour|bonsoir|salut|cc|coucou|aide|help)\b/.test(q) && q.split(' ').length <= 6) {
        return {};
      }
      if (/\b(que sais tu faire|quelles questions|aide moi a utiliser|comment t utiliser)\b/.test(q)) {
        return {};
      }
      return null;
    },
    run(snap) {
      const productsCount = readBoutiqueRows(snap.boutique.id, snap.products, 'product').length;
      const salesCount = readBoutiqueRows(snap.boutique.id, snap.sales, 'sale').length;
      const clientsCount = readBoutiqueRows(snap.boutique.id, snap.clients, 'client').length;

      return {
        ok: true,
        text: `Je suis connecté à toute votre boutique ${snap.boutique.name} (${productsCount} produits, ${salesCount} ventes, ${clientsCount} clients).\n\nExemples de questions :\n• « Quel produit est fini ou épuisé ? »\n• « Est-ce que le client Mariam Kaboré a fait ses achats et qu'a-t-elle acheté ? »\n• « Quel est mon bénéfice net réel ce mois-ci ? »\n• « Liste les commandes en cours à livrer »\n• « Génère un PDF avec toutes mes actions d'aujourd'hui pour WhatsApp »`,
        data: { productsCount, salesCount, clientsCount },
        sources: [`Profil ${snap.boutique.name}`],
        rowsUsed: 1,
      };
    },
  };
}

export const HELP_TOOLS: readonly ShopTool<unknown>[] = [
  makeHelpCapabilitiesTool() as ShopTool<unknown>,
];
