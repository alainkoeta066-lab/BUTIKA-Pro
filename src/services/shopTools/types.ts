import type {
  AiUsageLogEntry,
  BoutikaClient,
  BoutikaExpense,
  BoutikaOrder,
  BoutikaProduct,
  BoutikaSale,
  BoutiqueMemoryEntry,
  BoutiqueProfile,
  BoutiqueSupplier,
  OwnerProfileRecord,
  SessionRecord,
  StockMovement,
  SubscriptionPayment,
  SubscriptionPlan,
  SubscriptionRecord,
} from '../../types/boutika';
import type { DateKey } from '../../utils/bilan';

export type ShopEntity =
  | 'product'
  | 'stockMovement'
  | 'sale'
  | 'order'
  | 'client'
  | 'expense'
  | 'supplier'
  | 'memory'
  | 'subscription'
  | 'subscriptionPayment'
  | 'boutiqueProfile'
  | 'aiUsage'
  | 'session';

export interface ShopSnapshot {
  today: DateKey;
  boutique: BoutiqueProfile;
  products: BoutikaProduct[];
  movements: StockMovement[];
  sales: BoutikaSale[];
  orders: BoutikaOrder[];
  clients: BoutikaClient[];
  expenses: BoutikaExpense[];
  suppliers: BoutiqueSupplier[];
  memories: BoutiqueMemoryEntry[];
  subscription: SubscriptionRecord;
  plan: SubscriptionPlan;
  payments: SubscriptionPayment[];
  aiUsage: AiUsageLogEntry[];
  sessions: SessionRecord[];
  ownerProfile?: OwnerProfileRecord;
}

export type ToolResult =
  | {
      ok: true;
      text: string;
      data: unknown;
      sources: string[];
      rowsUsed: number;
    }
  | {
      ok: false;
      reason: 'not_available_offline' | 'no_data' | 'ambiguous' | 'invalid';
      text: string;
    };

export interface ShopTool<P = unknown> {
  name: string;
  entities: readonly ShopEntity[];
  description: string;
  samples: readonly string[];
  score(text: string): number;
  parse(text: string, ctx: { today: DateKey; snap: ShopSnapshot }): P | null;
  run(snap: ShopSnapshot, p: P): ToolResult;
}

export type Answer =
  | { kind: 'answered'; toolName: string; result: ToolResult }
  | { kind: 'clarify'; question: string; choices: string[] }
  | { kind: 'unsupported'; closestSamples: string[] };
