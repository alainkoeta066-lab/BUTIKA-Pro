import { slugifyBoutique } from '../data/boutikaSeed';
import type {
  BoutikaClient,
  BoutikaExpense,
  BoutikaOrder,
  BoutikaProduct,
  BoutikaSale,
  BoutiqueMemoryEntry,
  BoutiqueProfile,
  OwnerProfileRecord,
  StockMovement,
  SubscriptionPayment,
  SubscriptionRecord,
  UnsupportedQuestionEntry,
} from '../types/boutika';
import type { DailyDigestSettings } from './digestSchedule';

export interface BlankShopInput {
  name: string;
  ownerName: string;
  phone: string;
  city: string;
  today: string;
}

export interface BlankShopState {
  boutique: BoutiqueProfile;
  subscription: SubscriptionRecord;
  subscriptionPayments: SubscriptionPayment[];
  ownerProfile: OwnerProfileRecord;
  digestSettings: DailyDigestSettings;
  products: BoutikaProduct[];
  movements: StockMovement[];
  sales: BoutikaSale[];
  orders: BoutikaOrder[];
  clients: BoutikaClient[];
  expenses: BoutikaExpense[];
  memories: BoutiqueMemoryEntry[];
  unsupportedQuestions: UnsupportedQuestionEntry[];
}

export interface ShopBackupData {
  boutique: BoutiqueProfile;
  products: BoutikaProduct[];
  movements: StockMovement[];
  sales: BoutikaSale[];
  orders: BoutikaOrder[];
  clients: BoutikaClient[];
  expenses: BoutikaExpense[];
  memories: BoutiqueMemoryEntry[];
  unsupportedQuestions: UnsupportedQuestionEntry[];
}

export interface ShopBackupEnvelope {
  version: 1;
  exportedAt: string;
  data: ShopBackupData;
}

export type ParseBackupResult =
  | { ok: true; backup: ShopBackupEnvelope }
  | { ok: false; error: string };

function parseDateParts(ymd: string): { year: number; month: number; day: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd.trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { year, month, day };
}

function addDaysYmd(ymd: string, days: number): string {
  const parts = parseDateParts(ymd);
  const baseMs = parts
    ? Date.UTC(parts.year, parts.month - 1, parts.day)
    : Date.UTC(2026, 10, 28);
  const d = new Date(baseMs + Math.max(1, days) * 86400_000);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function createBlankShopState(input: BlankShopInput): BlankShopState {
  const cleanName = input.name.trim() || 'Ma Boutique';
  const cleanOwner = input.ownerName.trim() || 'Commerçant';
  const cleanPhone = input.phone.trim() || '+226 70 00 00 00';
  const cleanCity = input.city.trim() || 'Ouahigouya';
  const slug = slugifyBoutique(cleanName);
  const uniqueSuffix = Math.random().toString(36).slice(2, 8).toUpperCase();
  const boutiqueId = `btk-${slug}-${input.today.replace(/-/g, '')}-${uniqueSuffix}`;

  const boutique: BoutiqueProfile = {
    id: boutiqueId,
    subdomainSlug: slug,
    name: cleanName,
    logoPreset: 'emerald-crown',
    ownerName: cleanOwner,
    phone: cleanPhone,
    city: cleanCity,
    address: cleanCity,
    openingHours: '08h00 - 20h00',
    category: 'Commerce général',
    acceptedPayments: ['Espèces', 'Orange Money', 'Moov Money'],
    currency: 'F CFA',
  };

  const subscription: SubscriptionRecord = {
    planId: 'standard',
    status: 'Actif',
    startDate: input.today,
    expirationDate: addDaysYmd(input.today, 30),
    autoRenew: false,
  };

  const ownerProfile: OwnerProfileRecord = {
    fullName: cleanOwner,
    whatsappPhone: cleanPhone,
    secondaryPhone: '',
    email: '',
    notes: '',
    passwordHash: null,
    passwordSalt: null,
    updatedAt: input.today,
  };

  const digestSettings: DailyDigestSettings = {
    enabled: false,
    time: '19:00',
    recipientPhone: cleanPhone,
    appendMonthEnd: true,
    appendYearEnd: true,
    lastTriggeredDate: null,
  };

  return {
    boutique,
    subscription,
    subscriptionPayments: [],
    ownerProfile,
    digestSettings,
    products: [],
    movements: [],
    sales: [],
    orders: [],
    clients: [],
    expenses: [],
    memories: [],
    unsupportedQuestions: [],
  };
}

export function buildBackupFilename(boutiqueName: string, dateKey: string): string {
  const slug = slugifyBoutique(boutiqueName);
  return `boutika-sauvegarde-${slug}-${dateKey}.json`;
}

export function serializeShopBackup(data: ShopBackupData, exportedAt: string): string {
  const envelope: ShopBackupEnvelope = {
    version: 1,
    exportedAt,
    data,
  };
  return JSON.stringify(envelope, null, 2);
}

function isPlainRecord(u: unknown): u is Record<string, unknown> {
  return typeof u === 'object' && u !== null && !Array.isArray(u);
}

function isValidBoutiqueSummary(u: unknown): u is BoutiqueProfile {
  if (!isPlainRecord(u)) return false;
  return (
    typeof u.id === 'string' &&
    u.id.length > 0 &&
    typeof u.name === 'string' &&
    u.name.length > 0 &&
    typeof u.ownerName === 'string' &&
    typeof u.phone === 'string' &&
    typeof u.city === 'string' &&
    Array.isArray(u.acceptedPayments)
  );
}

export function parseShopBackup(rawJson: string): ParseBackupResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { ok: false, error: 'Le fichier sélectionné n’est pas un JSON valide.' };
  }

  if (!isPlainRecord(parsed) || parsed.version !== 1 || typeof parsed.exportedAt !== 'string') {
    return { ok: false, error: 'Format ou version de sauvegarde non reconnue.' };
  }

  const data = parsed.data;
  if (!isPlainRecord(data)) {
    return { ok: false, error: 'Sauvegarde incomplète : section data manquante.' };
  }

  if (!isValidBoutiqueSummary(data.boutique)) {
    return { ok: false, error: 'Sauvegarde invalide : profil boutique manquant ou incomplet.' };
  }

  if (
    !Array.isArray(data.products) ||
    !Array.isArray(data.movements) ||
    !Array.isArray(data.sales) ||
    !Array.isArray(data.orders) ||
    !Array.isArray(data.clients) ||
    !Array.isArray(data.expenses) ||
    !Array.isArray(data.memories)
  ) {
    return {
      ok: false,
      error: 'Sauvegarde invalide : listes produits, ventes ou dépenses manquantes.',
    };
  }

  const unsupportedQuestions = Array.isArray(data.unsupportedQuestions)
    ? (data.unsupportedQuestions as UnsupportedQuestionEntry[])
    : [];

  return {
    ok: true,
    backup: {
      version: 1,
      exportedAt: parsed.exportedAt,
      data: {
        boutique: data.boutique,
        products: data.products as BoutikaProduct[],
        movements: data.movements as StockMovement[],
        sales: data.sales as BoutikaSale[],
        orders: data.orders as BoutikaOrder[],
        clients: data.clients as BoutikaClient[],
        expenses: data.expenses as BoutikaExpense[],
        memories: data.memories as BoutiqueMemoryEntry[],
        unsupportedQuestions,
      },
    },
  };
}
