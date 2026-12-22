import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  Brain,
  Check,
  Copy,
  Database,
  Download,
  FileText,
  Gauge,
  MessageCircle,
  MessageSquarePlus,
  Pencil,
  Search,
  Send,
  Share2,
  Store,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { generateContextualAssistantReply } from '../../services/aiMemoryArchitecture';
import { askShopGeminiAssistant } from '../../services/assistantApi';
import type { ShopSnapshot } from '../../services/shopTools/types';
import {
  estimateAiCostFCFA,
  evaluateAiQuotaStatus,
} from '../../utils/aiQuotas';
import { DateKey, formatFCFA } from '../../utils/bilan';
import { todayKey } from '../../utils/digestSchedule';
import { formatDailyActionsWhatsAppText } from '../../utils/pdfDailyActions';
import { downloadDailyActionsPdf, shareDailyActionsPdf } from '../../utils/pdfDownloadShare';
import { buildWhatsAppLink, formatBilanMessage } from '../../utils/whatsapp';
import {
  AiConversationThread,
  AiMessage,
  AiPendingAction,
  AiUsageLogEntry,
  BoutikaClient,
  BoutikaExpense,
  BoutikaOrder,
  BoutikaProduct,
  BoutikaSale,
  BoutiqueMemoryCategory,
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
import { BoutiqueMemoryPanel } from './BoutiqueMemoryPanel';
import { useDelayedValidation } from '../../hooks/useDelayedValidation';
import { ValidationSpinner } from './ValidationSpinner';
import { StatusBadge, TrustCallout } from './ui/TrustPrimitives';

interface Props {
  boutique: BoutiqueProfile;
  currentPlan: SubscriptionPlan;
  isOnline: boolean;
  isSimulatedOffline: boolean;
  onToggleSimulatedOffline: () => void;
  products: BoutikaProduct[];
  sales: BoutikaSale[];
  orders: BoutikaOrder[];
  clients: BoutikaClient[];
  expenses: BoutikaExpense[];
  movements: StockMovement[];
  suppliers: BoutiqueSupplier[];
  memories: BoutiqueMemoryEntry[];
  conversations: AiConversationThread[];
  usageLogs: AiUsageLogEntry[];
  onCreateConversation: () => string;
  onRenameConversation: (id: string, title: string) => void;
  onAppendMessages: (
    conversationId: string,
    newMessages: AiMessage[],
    usageLog?: Omit<AiUsageLogEntry, 'id' | 'boutiqueId'>,
  ) => void;
  onResolvePendingAction: (
    conversationId: string,
    messageId: string,
    decision: 'confirmed' | 'cancelled',
    action: AiPendingAction,
  ) => void;
  onAddMemory: (entry: {
    category: BoutiqueMemoryCategory;
    title: string;
    content: string;
    fileName?: string;
    fileType?: 'PDF' | 'Catalogue' | 'Liste de prix' | 'Note fournisseur';
  }) => void;
  onUpdateMemory: (id: string, patch: { title: string; content: string }) => void;
  onToggleArchiveMemory: (id: string) => void;
  onDeleteMemory: (id: string) => void;
  prefillQuery?: { id: number; text: string } | null;
  subscription?: SubscriptionRecord;
  payments?: SubscriptionPayment[];
  sessions?: SessionRecord[];
  ownerProfile?: OwnerProfileRecord;
  ownerWhatsAppPhone?: string;
  today?: DateKey;
  isLocalMode?: boolean;
  onRecordUnsupportedQuestion?: (text: string, closestSamples: string[]) => void;
}

type PromptTheme = 'all' | 'sales' | 'margins' | 'stock' | 'clients';

const COMMERCE_PROMPTS: { theme: Exclude<PromptTheme, 'all'>; label: string }[] = [
  {
    theme: 'sales',
    label: 'Génère un PDF avec toutes mes actions d’aujourd’hui pour WhatsApp.',
  },
  {
    theme: 'sales',
    label: 'Bilan du jour',
  },
  {
    theme: 'sales',
    label: 'Bilan du mois',
  },
  {
    theme: 'stock',
    label: 'Quel produit est fini ou en rupture ?',
  },
  {
    theme: 'clients',
    label: 'Est-ce que Mariam Kaboré a fait ses achats et qu’a-t-elle acheté ?',
  },
  {
    theme: 'sales',
    label: 'Fais le bilan exact de mes ventes et de mon bénéfice net.',
  },
  {
    theme: 'sales',
    label: 'Détaille mes encaissements Orange Money, Moov Money et Espèces.',
  },
  {
    theme: 'sales',
    label: 'Quel est mon produit le plus vendu depuis le début de mon activité ?',
  },
  {
    theme: 'margins',
    label: 'Calcule mes marges par produit et mon résultat net.',
  },
  {
    theme: 'margins',
    label: 'Quel est le total de mes dépenses par catégorie ?',
  },
  {
    theme: 'margins',
    label: 'Ajoute une dépense de 3 000 F CFA pour le transport des colis.',
  },
  {
    theme: 'stock',
    label: 'Quelles marchandises dois-je renouveler en priorité ?',
  },
  {
    theme: 'stock',
    label: 'Quel fournisseur m’a livré mes derniers pagnes ?',
  },
  {
    theme: 'stock',
    label: 'Fais le point sur les commandes en cours à livrer.',
  },
  {
    theme: 'clients',
    label: 'Quels clients achètent régulièrement chez moi ?',
  },
  {
    theme: 'clients',
    label: 'Rédige un message WhatsApp client pour 2 Pagne Wax Prestige.',
  },
  {
    theme: 'clients',
    label: 'Quels clients me doivent de l’argent actuellement ?',
  },
  {
    theme: 'sales',
    label: 'Analyse toute ma boutique et donne-moi 3 priorités pour cette semaine.',
  },
  {
    theme: 'clients',
    label: 'À partir de maintenant, toutes les livraisons dans le centre-ville coûtent 1 000 F CFA.',
  },
];

const THEME_TABS: { id: PromptTheme; label: string }[] = [
  { id: 'all', label: 'Tout' },
  { id: 'sales', label: 'Ventes & Caisse' },
  { id: 'margins', label: 'Marges & Frais' },
  { id: 'stock', label: 'Stock & Commandes' },
  { id: 'clients', label: 'Clients & Règles' },
];

type AssistantSubTab = 'chat' | 'memory' | 'quotas';

export const AssistantAiView: React.FC<Props> = ({
  boutique,
  currentPlan,
  isOnline,
  isSimulatedOffline,
  onToggleSimulatedOffline,
  products,
  sales,
  orders,
  clients,
  expenses,
  movements,
  suppliers,
  memories,
  conversations,
  usageLogs,
  onCreateConversation,
  onRenameConversation,
  onAppendMessages,
  onResolvePendingAction,
  onAddMemory,
  onUpdateMemory,
  onToggleArchiveMemory,
  onDeleteMemory,
  prefillQuery,
  subscription,
  payments,
  sessions,
  ownerProfile,
  ownerWhatsAppPhone,
  today,
  isLocalMode = false,
  onRecordUnsupportedQuestion,
}) => {
  const [subTab, setSubTab] = useState<AssistantSubTab>('chat');
  const [language, setLanguage] = useState<'fr' | 'mos' | 'dyu'>('fr');
  const [activeConvId, setActiveConvId] = useState<string>(conversations[0]?.id || '');
  const [convSearch, setConvSearch] = useState('');
  const [promptTheme, setPromptTheme] = useState<PromptTheme>('all');
  const [input, setInput] = useState('');
  const [renamingConvId, setRenamingConvId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [copiedMessageId, setCopiedMessageId] = useState<string | null>(null);
  const [bilanPhoneErrorId, setBilanPhoneErrorId] = useState<string | null>(null);
  const [pdfFeedbackByMsg, setPdfFeedbackByMsg] = useState<Record<string, string>>({});
  const [expandedMsgIds, setExpandedMsgIds] = useState<Record<string, boolean>>({});
  const [isSendingAi, setIsSendingAi] = useState(false);
  const {
    isPending: isUiActionPending,
    isPendingKey: isUiActionPendingKey,
    runDelayed: runUiActionDelayed,
  } = useDelayedValidation();
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const handledPrefillIdRef = useRef<number | null>(null);

  const activeMemoriesCount = useMemo(
    () => memories.filter((m) => m.boutiqueId === boutique.id && !m.archived).length,
    [memories, boutique.id],
  );

  const activeToday = today ?? todayKey(new Date());
  const quotaStatus = useMemo(
    () =>
      evaluateAiQuotaStatus({
        usageLogs: usageLogs.filter((u) => u.boutiqueId === boutique.id),
        plan: currentPlan,
        today: activeToday,
      }),
    [usageLogs, boutique.id, currentPlan, activeToday],
  );
  const quotaExhausted = quotaStatus.exhausted;

  const monthlyTokenStats = useMemo(() => {
    const monthPrefix = activeToday.slice(0, 7);
    let totalTokens = 0;
    let totalCostFCFA = 0;
    for (const u of usageLogs) {
      if (u.boutiqueId !== boutique.id || !u.date.startsWith(monthPrefix)) continue;
      if (typeof u.totalTokens === 'number' && Number.isFinite(u.totalTokens)) {
        totalTokens += u.totalTokens;
      }
      if (typeof u.estimatedCostFCFA === 'number' && Number.isFinite(u.estimatedCostFCFA)) {
        totalCostFCFA += u.estimatedCostFCFA;
      }
    }
    return {
      totalTokens,
      totalCostFCFA: Math.round(totalCostFCFA * 100) / 100,
    };
  }, [usageLogs, boutique.id, activeToday]);

  const filteredConversations = useMemo(() => {
    const q = convSearch.trim().toLowerCase();
    return conversations.filter((c) => {
      if (!q) return true;
      return (
        c.title.toLowerCase().includes(q) ||
        c.messages.some((m) => m.text.toLowerCase().includes(q))
      );
    });
  }, [conversations, convSearch]);

  const activeConversation =
    conversations.find((c) => c.id === activeConvId) || conversations[0];

  const visiblePrompts = useMemo(
    () =>
      promptTheme === 'all'
        ? COMMERCE_PROMPTS.slice(0, 6)
        : COMMERCE_PROMPTS.filter((p) => p.theme === promptTheme),
    [promptTheme],
  );

  const canSendAi = !isSendingAi;

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [activeConversation?.id, activeConversation?.messages.length]);

  useEffect(() => {
    if (!prefillQuery || prefillQuery.id === handledPrefillIdRef.current) return;
    handledPrefillIdRef.current = prefillQuery.id;
    setSubTab('chat');
    setInput(prefillQuery.text);
  }, [prefillQuery]);

  const handleNewConversation = () => {
    const newId = onCreateConversation();
    setActiveConvId(newId);
    setSubTab('chat');
  };

  const handleCopyReply = async (msgId: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMessageId(msgId);
      setTimeout(() => {
        setCopiedMessageId((prev) => (prev === msgId ? null : prev));
      }, 1800);
    } catch {
      // Clipboard indisponible dans certains navigateurs restreints
    }
  };

  const buildScopedSnapshot = (): ShopSnapshot => {
    const activeToday = today ?? todayKey(new Date());
    return {
      today: activeToday,
      boutique,
      products: products.filter((p) => p.boutiqueId === boutique.id),
      movements: movements.filter((m) => m.boutiqueId === boutique.id),
      sales: sales.filter((s) => s.boutiqueId === boutique.id),
      orders: orders.filter((o) => o.boutiqueId === boutique.id),
      clients: clients.filter((c) => c.boutiqueId === boutique.id),
      expenses: expenses.filter((e) => e.boutiqueId === boutique.id),
      suppliers: suppliers.filter((s) => s.boutiqueId === boutique.id),
      memories: memories.filter((m) => m.boutiqueId === boutique.id && !m.archived),
      subscription: subscription ?? {
        planId: currentPlan.id,
        status: 'Actif',
        startDate: activeToday,
        expirationDate: activeToday,
        autoRenew: false,
      },
      plan: currentPlan,
      payments: payments ?? [],
      aiUsage: usageLogs.filter((u) => u.boutiqueId === boutique.id),
      sessions: sessions ?? [],
      ownerProfile,
    };
  };

  const askGeminiWithFullShop = async (
    conversationId: string,
    queryText: string,
    userMsgToAppend: AiMessage | null,
  ) => {
    if (userMsgToAppend) {
      onAppendMessages(conversationId, [userMsgToAppend]);
    }
    const existingMessages = activeConversation?.messages ?? [];
    const history = existingMessages.slice(-8).map((m) => ({
      sender: m.sender,
      text: m.text,
    }));

    setIsSendingAi(true);
    try {
      const res = await askShopGeminiAssistant({
        query: queryText,
        snapshot: buildScopedSnapshot(),
        history,
      });
      const replyTime = new Intl.DateTimeFormat('fr-FR', {
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date());

      if (res.ok) {
        const estimatedCostFCFA = res.usageMetadata
          ? estimateAiCostFCFA(res.usageMetadata)
          : undefined;
        const aiMsg: AiMessage = {
          id: `ai-gemini-${Date.now()}`,
          sender: 'assistant',
          timestamp: replyTime,
          executionMode: 'ai_synthesis',
          sources: res.sources,
          text: res.text,
        };
        onAppendMessages(conversationId, [aiMsg], {
          date: new Date().toISOString().slice(0, 16).replace('T', ' '),
          queryLabel: queryText.length > 62 ? `${queryText.slice(0, 59)}…` : queryText,
          mode: 'IA Gemini en ligne (Quota)',
          creditsUsed: 1,
          ...(res.usageMetadata
            ? {
                promptTokens: res.usageMetadata.promptTokens,
                outputTokens: res.usageMetadata.outputTokens,
                totalTokens: res.usageMetadata.totalTokens,
                estimatedCostFCFA,
              }
            : {}),
        });
      } else {
        onRecordUnsupportedQuestion?.(queryText, []);
        const errMsg: AiMessage = {
          id: `ai-gemini-err-${Date.now()}`,
          sender: 'assistant',
          timestamp: replyTime,
          executionMode: 'structured_function',
          sources: ['Serveur IA BOUTIKA-GESTION'],
          text: res.error,
        };
        onAppendMessages(conversationId, [errMsg]);
      }
    } finally {
      setIsSendingAi(false);
    }
  };

  const handleSend = async (textToSend?: string) => {
    if (!canSendAi || !activeConversation) return;
    const content = (textToSend ?? input).trim();
    if (!content) return;

    if (!textToSend) setInput('');

    const nowTime = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' }).format(
      new Date(),
    );

    const userMsg: AiMessage = {
      id: `usr-${Date.now()}`,
      sender: 'merchant',
      text: content,
      timestamp: nowTime,
    };

    try {
      const reply = generateContextualAssistantReply({
        rawQuery: content,
        boutique,
        products,
        sales,
        orders,
        clients,
        expenses,
        movements,
        suppliers,
        memories,
        subscription,
        currentPlan,
        payments,
        aiUsage: usageLogs,
        sessions,
        ownerProfile,
        todayOverride: today,
      });

      const shouldEscalateToGemini =
        reply.isUnsupported === true && reply.toolName !== 'security.isolation';

      if (shouldEscalateToGemini) {
        if (!isOnline) {
          onRecordUnsupportedQuestion?.(content, reply.unsupportedLogEntry?.closestSamples ?? []);
          const offlineGeminiMsg: AiMessage = {
            id: `ai-offline-gemini-${Date.now()}`,
            sender: 'assistant',
            timestamp: nowTime,
            executionMode: 'structured_function',
            sources: ['Mode hors ligne · Outils locaux'],
            text:
              'L’assistant IA génératif en ligne (Gemini) nécessite une connexion Internet.\n\nHors ligne, vos outils locaux restent 100 % disponibles : « Bilan du jour », « Bilan du mois », « Quel produit est en rupture ? », « Quels clients me doivent de l’argent ? » ou la gestion des ventes, stocks et dépenses.',
          };
          onAppendMessages(activeConversation.id, [userMsg, offlineGeminiMsg], {
            date: new Date().toISOString().slice(0, 16).replace('T', ' '),
            queryLabel: content.length > 62 ? `${content.slice(0, 59)}…` : content,
            mode: 'Fonction structurée (0 crédit IA)',
            creditsUsed: 0,
          });
          return;
        }

        if (isLocalMode) {
          onRecordUnsupportedQuestion?.(content, reply.unsupportedLogEntry?.closestSamples ?? []);
          const offlineAuthMsg: AiMessage = {
            id: `ai-local-auth-${Date.now()}`,
            sender: 'assistant',
            timestamp: nowTime,
            executionMode: 'structured_function',
            sources: ['Mode local · Outils hors ligne'],
            text:
              'L’assistant IA en ligne (Gemini) nécessite une session Cloud vérifiée côté serveur.\n\nEn mode local téléphone + PIN, tous vos outils métier fonctionnent immédiatement et hors ligne (0 crédit IA) : « Bilan du jour », « Bilan du mois », « Quel produit est en rupture ? », « Quels clients me doivent de l’argent ? » ou « Génère un PDF avec toutes mes actions d’aujourd’hui pour WhatsApp ».',
          };
          onAppendMessages(activeConversation.id, [userMsg, offlineAuthMsg], {
            date: new Date().toISOString().slice(0, 16).replace('T', ' '),
            queryLabel: content.length > 62 ? `${content.slice(0, 59)}…` : content,
            mode: 'Fonction structurée (0 crédit IA)',
            creditsUsed: 0,
          });
          return;
        }

        if (subscription && subscription.status !== 'Actif') {
          const blockedSubMsg: AiMessage = {
            id: `ai-sub-blocked-${Date.now()}`,
            sender: 'assistant',
            timestamp: nowTime,
            executionMode: 'structured_function',
            sources: ['Abonnement BOUTIKA-GESTION'],
            text: `Votre abonnement est actuellement en statut « ${subscription.status} ». Activez ou renouvelez votre formule dans « Mon abonnement » pour utiliser l’assistant IA en ligne.`,
          };
          onAppendMessages(activeConversation.id, [userMsg, blockedSubMsg]);
          return;
        }

        if (quotaExhausted) {
          const quotaMsg: AiMessage = {
            id: `ai-quota-limit-${Date.now()}`,
            sender: 'assistant',
            timestamp: nowTime,
            executionMode: 'structured_function',
            sources: ['Gestion des quotas IA'],
            text:
              quotaStatus.reason ||
              'Votre quota IA est atteint pour le moment. Les fonctions locales (bilans, stock, crédits, dépenses) restent disponibles gratuitement.',
          };
          onAppendMessages(activeConversation.id, [userMsg, quotaMsg]);
          return;
        }

        await askGeminiWithFullShop(activeConversation.id, content, userMsg);
        return;
      }

      if (reply.isUnsupported && reply.unsupportedLogEntry) {
        onRecordUnsupportedQuestion?.(
          reply.unsupportedLogEntry.text,
          reply.unsupportedLogEntry.closestSamples,
        );
      }

      const isStructured = reply.executionMode === 'structured_function';
      onAppendMessages(activeConversation.id, [userMsg, reply], {
        date: new Date().toISOString().slice(0, 16).replace('T', ' '),
        queryLabel: content.length > 62 ? `${content.slice(0, 59)}…` : content,
        mode: isStructured ? 'Fonction structurée (0 crédit IA)' : 'IA Gemini en ligne (Quota)',
        creditsUsed: isStructured ? 0 : 1,
      });
    } catch {
      const errMsg: AiMessage = {
        id: `ai-err-${Date.now()}`,
        sender: 'assistant',
        timestamp: nowTime,
        executionMode: 'structured_function',
        sources: ['Assistant BOUTIKA-GESTION'],
        text: 'Désolé, une erreur s’est produite lors du traitement de votre demande. Réessayez dans un instant.',
      };
      onAppendMessages(activeConversation.id, [userMsg, errMsg]);
    }
  };

  return (
    <div className="space-y-4">
      {/* Bandeau d'état Connexion, Spécialisation Commerce, Mémoire Active, Quota et Langue */}
      <div className="rounded-xl border border-[#E1E8EF] bg-white p-4 shadow-xs flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
          <StatusBadge
            tone={isOnline ? 'success' : 'danger'}
            icon={isOnline ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
          >
            {isOnline ? 'En ligne · IA disponible' : 'Hors ligne · IA désactivée'}
          </StatusBadge>

          <div className="flex items-center gap-1.5 text-[#17324D] font-semibold">
            <Store className="w-4 h-4 text-[#087E83] shrink-0" />
            <span>Spécialisé 100 % Commerce</span>
          </div>

          <span className="text-[#E1E8EF] hidden sm:inline" aria-hidden="true">
            |
          </span>

          <div className="flex items-center gap-2 text-[#172B3A]">
            <Brain className="w-4 h-4 text-[#2864A5] shrink-0" />
            <span>
              Mémoire :{' '}
              <strong className="font-mono tabular-nums">{activeMemoriesCount}</strong> règles ·{' '}
              <strong className="font-mono tabular-nums">{products.length}</strong> produits
            </span>
          </div>

          <span className="text-[#E1E8EF] hidden sm:inline" aria-hidden="true">
            |
          </span>

          <div
            className="flex items-center gap-2"
            style={{
              color: isLocalMode ? '#B7791F' : quotaExhausted ? '#C34242' : '#218653',
            }}
          >
            <Gauge
              className="w-4 h-4 shrink-0"
              style={{
                color: isLocalMode ? '#B7791F' : quotaExhausted ? '#C34242' : '#218653',
              }}
            />
            <span className="font-semibold">
              {isLocalMode
                ? 'Mode local · Outils métier actifs (0 crédit IA)'
                : `Quota IA : ${quotaStatus.usedToday}/${quotaStatus.dailyLimit} ajd. · ${quotaStatus.usedThisMonth}/${quotaStatus.monthlyLimit} mois`}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onToggleSimulatedOffline}
            className={`px-3 py-1.5 min-h-[38px] text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap ${
              isSimulatedOffline
                ? 'bg-[#218653] text-white border-[#218653] hover:bg-[#1B6E44]'
                : 'bg-[#F4F7FA] text-[#172B3A] border-[#E1E8EF] hover:bg-[#E1E8EF]'
            }`}
          >
            {isSimulatedOffline ? 'Rétablir connexion (Test)' : 'Simuler hors ligne (Test)'}
          </button>

          <div className="flex items-center gap-1 p-1 bg-[#F4F7FA] rounded-lg border border-[#E1E8EF]">
            <button
              type="button"
              onClick={() => setLanguage('fr')}
              className={`px-2.5 py-1 text-xs font-semibold rounded whitespace-nowrap shrink-0 transition-colors ${
                language === 'fr' ? 'bg-[#17324D] text-white' : 'text-[#617282] hover:text-[#17324D]'
              }`}
            >
              Français
            </button>
            <button
              type="button"
              onClick={() => setLanguage('mos')}
              className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap shrink-0 transition-colors ${
                language === 'mos' ? 'bg-[#17324D] text-white' : 'text-[#617282] hover:text-[#17324D]'
              }`}
            >
              Mooré (bientôt)
            </button>
            <button
              type="button"
              onClick={() => setLanguage('dyu')}
              className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap shrink-0 transition-colors ${
                language === 'dyu' ? 'bg-[#17324D] text-white' : 'text-[#617282] hover:text-[#17324D]'
              }`}
            >
              Dioula (bientôt)
            </button>
          </div>
        </div>
      </div>

      {/* Indicateur clair en mode hors ligne : séparation outils locaux vs IA générative en ligne */}
      {!isOnline && (
        <TrustCallout tone="warning" icon={<WifiOff className="w-4 h-4" />}>
          <div role="alert" className="space-y-1 text-xs">
            <p className="font-bold text-sm">
              Hors ligne : ventes et outils locaux actifs · IA en ligne désactivée
            </p>
            <p>
              Votre boutique reste opérationnelle sans Internet (ventes, produits, stocks, dépenses,
              bilans du jour et du mois). Seule l’IA générative en ligne (Gemini) nécessite une
              connexion Internet.
            </p>
          </div>
        </TrustCallout>
      )}

      {isOnline && isLocalMode && (
        <TrustCallout tone="info">
          <p className="text-xs">
            <strong>Mode local téléphone + PIN :</strong> vos commandes métier (bilans, ruptures de
            stock, dettes clients, PDF WhatsApp) fonctionnent hors ligne et gratuitement (0 crédit
            IA). L’assistant IA en ligne (Gemini) nécessite une activation serveur dédiée.
          </p>
        </TrustCallout>
      )}

      {isOnline && !isLocalMode && quotaExhausted && quotaStatus.reason && (
        <TrustCallout tone="danger">
          <p className="text-xs">
            <strong>Quota IA atteint :</strong> {quotaStatus.reason}
          </p>
        </TrustCallout>
      )}

      {language !== 'fr' && (
        <TrustCallout tone="warning">
          <p className="text-xs">
            Le support vocal et textuel en <strong>{language === 'mos' ? 'Mooré' : 'Dioula'}</strong> arrive dans une prochaine mise à jour. L’interface actuelle utilise le français.
          </p>
        </TrustCallout>
      )}

      {/* Onglets principaux : Conversations / Mémoire permanente / Quotas & Coûts */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-[#F4F7FA] border border-[#E1E8EF] rounded-xl overflow-x-auto">
          <button
            type="button"
            onClick={() => setSubTab('chat')}
            className={`px-3.5 py-2 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 transition-colors ${
              subTab === 'chat'
                ? 'bg-[#17324D] text-white shadow-xs'
                : 'text-[#617282] hover:text-[#17324D]'
            }`}
          >
            Conversations ({conversations.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('memory')}
            className={`px-3.5 py-2 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 transition-colors ${
              subTab === 'memory'
                ? 'bg-[#17324D] text-white shadow-xs'
                : 'text-[#617282] hover:text-[#17324D]'
            }`}
          >
            Mémoire permanente ({activeMemoriesCount})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('quotas')}
            className={`px-3.5 py-2 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 transition-colors ${
              subTab === 'quotas'
                ? 'bg-[#17324D] text-white shadow-xs'
                : 'text-[#617282] hover:text-[#17324D]'
            }`}
          >
            Quotas &amp; Historique IA
          </button>
        </div>

        <p className="text-xs text-[#617282]">
          Périmètre strict : ventes, caisse, marges, stocks, fournisseurs, dépenses et relation client
        </p>
      </div>

      {/* VUE 1 : CONVERSATIONS */}
      {subTab === 'chat' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Colonne gauche : Historique, Recherche & Nouvelle conversation */}
          <aside className="order-3 lg:order-1 lg:col-span-4 xl:col-span-3 rounded-xl border border-[#E1E8EF] bg-white p-4 shadow-xs space-y-3">
            <button
              type="button"
              onClick={handleNewConversation}
              className="w-full py-2.5 min-h-[44px] px-3 text-xs font-semibold text-white bg-[#17324D] hover:bg-[#1E4163] rounded-xl inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-colors"
            >
              <MessageSquarePlus className="w-4 h-4 shrink-0" />
              <span>Nouvelle conversation</span>
            </button>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#617282] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={convSearch}
                onChange={(e) => setConvSearch(e.target.value)}
                placeholder="Rechercher dans l’historique..."
                className="w-full pl-8 pr-3 py-2 text-xs rounded-lg border border-[#E1E8EF] bg-[#F4F7FA] text-[#172B3A] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#2864A5]"
              />
            </div>

            <div className="space-y-1.5 max-h-[360px] overflow-y-auto pr-0.5">
              {filteredConversations.length === 0 ? (
                <p className="py-6 text-center text-xs text-[#617282]">
                  Aucune conversation trouvée.
                </p>
              ) : (
                filteredConversations.map((conv) => {
                  const selected = conv.id === activeConversation?.id;
                  const isRenaming = renamingConvId === conv.id;
                  return (
                    <div
                      key={conv.id}
                      className={`rounded-xl border p-2.5 transition-colors ${
                        selected
                          ? 'border-[#2864A5] bg-[#EFF5FB]'
                          : 'border-[#E1E8EF] hover:bg-[#F4F7FA]'
                      }`}
                    >
                      {isRenaming ? (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            const nextTitle = renameDraft.trim();
                            if (!nextTitle) {
                              setRenamingConvId(null);
                              return;
                            }
                            runUiActionDelayed(`rename-${conv.id}`, () => {
                              onRenameConversation(conv.id, nextTitle);
                              setRenamingConvId(null);
                            });
                          }}
                          className="flex items-center gap-1"
                        >
                          <input
                            type="text"
                            disabled={isUiActionPendingKey(`rename-${conv.id}`)}
                            value={renameDraft}
                            onChange={(e) => setRenameDraft(e.target.value)}
                            className="flex-1 px-2 py-1 text-xs rounded border border-[#E1E8EF] bg-white text-[#172B3A] disabled:opacity-60"
                            autoFocus
                          />
                          <button
                            type="submit"
                            disabled={isUiActionPending}
                            className="p-1 text-[#218653] disabled:opacity-60"
                            aria-label="Valider le nom"
                          >
                            {isUiActionPendingKey(`rename-${conv.id}`) ? (
                              <ValidationSpinner size="xs" />
                            ) : (
                              <Check className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </form>
                      ) : (
                        <div className="flex items-start justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => setActiveConvId(conv.id)}
                            className="flex-1 text-left min-w-0"
                          >
                            <p className="text-xs font-semibold text-[#17324D] truncate">
                              {conv.title}
                            </p>
                            <p className="text-xs text-[#617282] mt-0.5 font-mono tabular-nums">
                              {conv.messages.length} msg · {conv.updatedAt.slice(5, 16)}
                            </p>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRenamingConvId(conv.id);
                              setRenameDraft(conv.title);
                            }}
                            title="Renommer"
                            className="p-1 text-[#617282] hover:text-[#2864A5] shrink-0"
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            <button
              type="button"
              onClick={() => setSubTab('memory')}
              className="w-full py-2 min-h-[40px] px-3 text-xs font-semibold text-[#17324D] bg-[#F4F7FA] hover:bg-[#E1E8EF] border border-[#E1E8EF] rounded-lg inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              <Database className="w-3.5 h-3.5 text-[#087E83] shrink-0" />
              <span>Consulter la mémoire ({activeMemoriesCount})</span>
            </button>
          </aside>

          {/* Zone centrale : Fil actif */}
          <div className="order-1 lg:order-2 lg:col-span-8 xl:col-span-6 rounded-xl border border-[#E1E8EF] bg-white shadow-xs flex flex-col h-[460px] sm:h-[580px]">
            <div className="px-5 py-3.5 border-b border-[#E1E8EF] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-[#17324D] text-[#087E83] flex items-center justify-center shrink-0">
                  <Bot className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-display font-bold text-[#17324D] truncate">
                    {activeConversation?.title || 'Assistant Commerce BOUTIKA-GESTION'}
                  </p>
                  <p className="text-xs text-[#617282] truncate">
                    Conseiller commerce exclusif · {boutique.name} ({boutique.id})
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSubTab('memory')}
                className="text-xs font-semibold text-[#2864A5] hover:underline whitespace-nowrap shrink-0"
              >
                Gérer les souvenirs
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
              {activeConversation?.messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex flex-col ${
                    msg.sender === 'merchant' ? 'items-end' : 'items-start'
                  }`}
                >
                  <div
                    className={`max-w-[92%] sm:max-w-[85%] rounded-2xl px-4 py-3 text-sm whitespace-pre-line leading-relaxed break-words ${
                      msg.sender === 'merchant'
                        ? 'bg-[#17324D] text-white'
                        : 'bg-[#F4F7FA] text-[#172B3A] border border-[#E1E8EF]'
                    }`}
                  >
                    {msg.toolFullText && expandedMsgIds[msg.id] ? msg.toolFullText : msg.text}

                    {msg.toolFullText && (
                      <div className="mt-2">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedMsgIds((prev) => ({
                              ...prev,
                              [msg.id]: !prev[msg.id],
                            }))
                          }
                          className="inline-flex items-center px-3 py-1.5 min-h-[36px] text-xs font-semibold text-[#2864A5] bg-white border border-[#E1E8EF] rounded-lg hover:bg-[#F4F7FA] transition-colors"
                        >
                          {expandedMsgIds[msg.id] ? 'Voir moins' : 'Voir plus'}
                        </button>
                      </div>
                    )}

                    {msg.toolChoices && msg.toolChoices.length > 0 && (
                      <div className="mt-3 pt-2.5 border-t border-[#E1E8EF] flex flex-wrap gap-2">
                        {msg.toolChoices.map((choice) => (
                          <button
                            key={choice}
                            type="button"
                            disabled={!canSendAi}
                            onClick={() => handleSend(choice)}
                            className="text-left px-3 py-1.5 min-h-[36px] text-xs font-semibold bg-white text-[#17324D] border border-[#E1E8EF] hover:bg-[#EFF5FB] hover:border-[#2864A5] rounded-lg disabled:opacity-50 transition-colors"
                          >
                            {choice}
                          </button>
                        ))}
                      </div>
                    )}

                    {msg.bilanChoices && msg.bilanChoices.length > 0 && (
                      <div className="mt-3 pt-2.5 border-t border-[#E1E8EF] flex flex-wrap gap-2">
                        {msg.bilanChoices.map((choice) => {
                          const label =
                            choice === 'day' ? 'Jour' : choice === 'month' ? 'Mois' : 'Année';
                          const queryText =
                            choice === 'day'
                              ? 'Bilan du jour'
                              : choice === 'month'
                                ? 'Bilan du mois'
                                : 'Bilan de cette année';
                          return (
                            <button
                              key={choice}
                              type="button"
                              disabled={!canSendAi}
                              onClick={() => handleSend(queryText)}
                              className="px-3 py-1.5 min-h-[36px] text-xs font-semibold bg-[#17324D] text-white hover:bg-[#1E4163] rounded-lg disabled:opacity-50 transition-colors"
                            >
                              {label}
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {msg.bilanReport && (() => {
                      const targetPhone =
                        ownerWhatsAppPhone?.trim() ||
                        ownerProfile?.whatsappPhone.trim() ||
                        boutique.phone;
                      const waText = formatBilanMessage([msg.bilanReport], {
                        boutiqueName: boutique.name,
                        isLocalMode,
                      });
                      const waUrl = buildWhatsAppLink(targetPhone, waText);
                      return (
                        <div className="mt-3 rounded-xl border border-[#E1E8EF] bg-white p-3 space-y-2.5 text-xs text-[#172B3A]">
                          <div className="flex items-center justify-between gap-2 border-b border-[#E1E8EF] pb-1.5">
                            <span className="font-bold text-[#17324D] capitalize">
                              {msg.bilanReport.label}
                            </span>
                            {msg.bilanReport.unknownCostLines > 0 && (
                              <StatusBadge tone="warning">Bénéfice partiel</StatusBadge>
                            )}
                          </div>
                          <div className="grid grid-cols-2 gap-2 font-mono tabular-nums">
                            <div>
                              <span className="text-[#617282] block font-sans">Ventes</span>
                              <strong className="text-[#17324D]">
                                {formatFCFA(msg.bilanReport.revenue)} ({msg.bilanReport.salesCount})
                              </strong>
                            </div>
                            <div>
                              <span className="text-[#617282] block font-sans">Marge brute</span>
                              <strong className="text-[#2864A5]">
                                {formatFCFA(msg.bilanReport.grossMargin)}
                              </strong>
                            </div>
                            <div>
                              <span className="text-[#617282] block font-sans">Dépenses</span>
                              <strong className="text-[#C34242]">
                                {formatFCFA(msg.bilanReport.expenses)}
                              </strong>
                            </div>
                            <div>
                              <span className="text-[#617282] block font-sans">Bénéfice estimé</span>
                              <strong
                                className={
                                  msg.bilanReport.netProfit >= 0
                                    ? 'text-[#218653]'
                                    : 'text-[#C34242]'
                                }
                              >
                                {msg.bilanReport.netProfit > 0 ? '+' : ''}
                                {formatFCFA(msg.bilanReport.netProfit)}
                              </strong>
                            </div>
                          </div>

                          {bilanPhoneErrorId === msg.id && (
                            <p className="text-xs text-[#C34242] font-medium">
                              Numéro boutique invalide pour WhatsApp : corrigez-le dans Paramètres.
                            </p>
                          )}

                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            {waUrl ? (
                              <a
                                href={waUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[38px] text-xs font-semibold text-white bg-[#218653] hover:bg-[#1B6E44] rounded-lg transition-colors"
                              >
                                <MessageCircle className="w-3.5 h-3.5" />
                                <span>Envoyer sur WhatsApp</span>
                              </a>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setBilanPhoneErrorId(msg.id)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[38px] text-xs font-semibold text-white bg-[#218653] hover:bg-[#1B6E44] rounded-lg transition-colors"
                              >
                                <MessageCircle className="w-3.5 h-3.5" />
                                <span>Envoyer sur WhatsApp</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => void handleCopyReply(msg.id, waText)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[38px] text-xs font-semibold text-[#17324D] bg-[#F4F7FA] hover:bg-[#E1E8EF] border border-[#E1E8EF] rounded-lg transition-colors"
                            >
                              {copiedMessageId === msg.id ? (
                                <Check className="w-3.5 h-3.5 text-[#218653]" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                              <span>{copiedMessageId === msg.id ? 'Copié' : 'Copier'}</span>
                            </button>
                          </div>
                        </div>
                      );
                    })()}

                    {msg.dailyActionsReport && (() => {
                      const report = msg.dailyActionsReport;
                      const targetPhone =
                        ownerWhatsAppPhone?.trim() ||
                        ownerProfile?.whatsappPhone.trim() ||
                        boutique.phone;
                      const pdfCtx = {
                        boutiqueName: boutique.name,
                        ownerName: ownerProfile?.fullName.trim() || boutique.ownerName,
                        city: boutique.city,
                        whatsappPhone: targetPhone,
                        generatedAtStamp: `${report.date} ${msg.timestamp || ''}`.trim(),
                        isLocalMode,
                      };
                      const waSummary = formatDailyActionsWhatsAppText(report, { isLocalMode });
                      const waUrl = buildWhatsAppLink(targetPhone, waSummary);
                      const pdfStatus = pdfFeedbackByMsg[msg.id];

                      return (
                        <div className="mt-3 rounded-xl border border-[#E1E8EF] bg-white p-3 space-y-2.5 text-xs text-[#172B3A]">
                          <div className="flex items-center justify-between gap-2 border-b border-[#E1E8EF] pb-1.5">
                            <span className="inline-flex items-center gap-1.5 font-bold text-[#17324D]">
                              <FileText className="w-4 h-4 text-[#2864A5] shrink-0" />
                              PDF Actions du {report.date}
                            </span>
                            <span className="font-mono text-xs text-[#617282]">
                              {report.totalActionsCount} action(s)
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                const res = downloadDailyActionsPdf(report, pdfCtx);
                                setPdfFeedbackByMsg((prev) => ({ ...prev, [msg.id]: res.message }));
                              }}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[38px] text-xs font-semibold text-white bg-[#17324D] hover:bg-[#1E4163] rounded-lg transition-colors"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>Télécharger le PDF</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                void shareDailyActionsPdf(report, pdfCtx, waSummary).then((res) => {
                                  setPdfFeedbackByMsg((prev) => ({
                                    ...prev,
                                    [msg.id]: res.message,
                                  }));
                                });
                              }}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[38px] text-xs font-semibold text-white bg-[#2864A5] hover:bg-[#1F538C] rounded-lg transition-colors"
                            >
                              <Share2 className="w-3.5 h-3.5" />
                              <span>Partager PDF (WhatsApp)</span>
                            </button>

                            {waUrl ? (
                              <a
                                href={waUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[38px] text-xs font-semibold text-white bg-[#218653] hover:bg-[#1B6E44] rounded-lg transition-colors"
                              >
                                <MessageCircle className="w-3.5 h-3.5" />
                                <span>Envoyer résumé WhatsApp</span>
                              </a>
                            ) : (
                              <span className="text-xs text-[#C34242] font-medium">
                                Numéro WhatsApp invalide (Paramètres &gt; Espace Propriétaire).
                              </span>
                            )}
                          </div>

                          {pdfStatus && (
                            <p className="text-xs text-[#172B3A] bg-[#F4F7FA] border border-[#E1E8EF] rounded-lg px-2.5 py-1.5">
                              {pdfStatus}
                            </p>
                          )}
                        </div>
                      );
                    })()}

                    {msg.pendingAction && activeConversation && (
                      <div className="mt-3 pt-3 border-t border-[#E1E8EF] space-y-2.5">
                        <p className="text-xs font-semibold text-[#17324D]">
                          Action commerciale proposée : {msg.pendingAction.summary}
                        </p>
                        {msg.actionStatus === 'pending' ? (
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={isUiActionPending}
                              onClick={() => {
                                const actionToRun = msg.pendingAction;
                                const convId = activeConversation.id;
                                if (!actionToRun) return;
                                runUiActionDelayed(`action-${msg.id}`, () =>
                                  onResolvePendingAction(
                                    convId,
                                    msg.id,
                                    'confirmed',
                                    actionToRun,
                                  ),
                                );
                              }}
                              className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] text-xs font-semibold text-white bg-[#218653] hover:bg-[#1B6E44] disabled:opacity-75 rounded-lg whitespace-nowrap transition-colors"
                            >
                              {isUiActionPendingKey(`action-${msg.id}`) ? (
                                <>
                                  <ValidationSpinner size="xs" />
                                  <span>Vérification…</span>
                                </>
                              ) : (
                                <>
                                  <Check className="w-3.5 h-3.5" />
                                  <span>Confirmer</span>
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              disabled={isUiActionPending}
                              onClick={() => {
                                if (!msg.pendingAction) return;
                                onResolvePendingAction(
                                  activeConversation.id,
                                  msg.id,
                                  'cancelled',
                                  msg.pendingAction,
                                );
                              }}
                              className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] text-xs font-medium text-[#172B3A] bg-white border border-[#E1E8EF] rounded-lg hover:bg-[#F4F7FA] disabled:opacity-45 whitespace-nowrap transition-colors"
                            >
                              <X className="w-3.5 h-3.5" />
                              <span>Annuler</span>
                            </button>
                          </div>
                        ) : (
                          <p
                            className={`text-xs font-semibold ${
                              msg.actionStatus === 'confirmed'
                                ? 'text-[#218653]'
                                : 'text-[#617282]'
                            }`}
                          >
                            {msg.actionStatus === 'confirmed'
                              ? 'Confirmé et enregistré pour votre boutique.'
                              : 'Annulé par le commerçant.'}
                          </p>
                        )}
                      </div>
                    )}

                    {/* Sources utilisées + bouton Copier pour réponses commerciales */}
                    {msg.sender === 'assistant' && msg.sources && msg.sources.length > 0 && (
                      <div className="mt-2.5 pt-2 border-t border-[#E1E8EF] text-xs text-[#617282] flex items-end justify-between gap-2">
                        <div className="space-y-0.5 min-w-0">
                          <p>
                            <span className="font-semibold text-[#172B3A]">Sources :</span>{' '}
                            {msg.sources.join(' · ')}
                          </p>
                          {msg.executionMode && (
                            <p className="text-[11px] text-[#617282] font-mono">
                              {msg.executionMode === 'structured_function'
                                ? 'Fonction métier exacte (0 crédit IA)'
                                : 'Synthèse commerciale (1 crédit IA)'}
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleCopyReply(msg.id, msg.text)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#617282] hover:text-[#17324D] bg-white border border-[#E1E8EF] rounded-md shrink-0 whitespace-nowrap transition-colors"
                          title="Copier la réponse"
                        >
                          {copiedMessageId === msg.id ? (
                            <>
                              <Check className="w-3 h-3 text-[#218653]" />
                              <span className="text-[#218653]">Copié</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              <span>Copier</span>
                            </>
                          )}
                        </button>
                      </div>
                    )}
                  </div>
                  <span className="text-xs text-[#617282] mt-1 px-1">{msg.timestamp}</span>
                </div>
              ))}
              {isSendingAi && (
                <div className="flex flex-col items-start">
                  <div className="max-w-[85%] rounded-2xl px-4 py-3 text-xs font-medium border border-[#C6DAEE] bg-[#EFF5FB] text-[#2864A5]">
                    Analyse de toute votre boutique en cours…
                  </div>
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSend();
              }}
              className="p-3.5 border-t border-[#E1E8EF] flex items-center gap-2"
            >
              <input
                type="text"
                disabled={!canSendAi}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={
                  !isOnline
                    ? 'Hors ligne : commandes locales actives (ex. Bilan du jour, stock bas)…'
                    : isSendingAi
                      ? 'Analyse de toute votre boutique en cours…'
                      : 'Posez une question sur votre boutique…'
                }
                className="flex-1 min-w-0 px-3.5 py-2.5 min-h-[44px] text-sm rounded-xl border border-[#E1E8EF] bg-white text-[#172B3A] disabled:bg-[#F4F7FA] disabled:text-[#617282] focus:outline-none focus:ring-2 focus:ring-[#2864A5]"
              />
              <button
                type="submit"
                disabled={!canSendAi}
                aria-label="Envoyer"
                className="inline-flex items-center justify-center gap-2 px-3.5 sm:px-4 py-2.5 min-h-[44px] text-sm font-semibold text-white bg-[#17324D] hover:bg-[#1E4163] disabled:bg-[#E1E8EF] disabled:text-[#617282] disabled:cursor-not-allowed rounded-xl shrink-0 whitespace-nowrap transition-colors"
              >
                <Send className="w-4 h-4" />
                <span className="hidden sm:inline">Envoyer</span>
              </button>
            </form>
          </div>

          {/* Colonne droite : Suggestions métier par domaine commercial */}
          <aside className="order-2 lg:order-3 lg:col-span-12 xl:col-span-3 rounded-xl border border-[#E1E8EF] bg-white p-4 shadow-xs space-y-3">
            <div>
              <h3 className="text-sm font-display font-bold text-[#17324D]">
                Actions &amp; questions commerce
              </h3>
              <p className="text-xs text-[#617282] mt-1">
                Choisissez un thème commercial pour interroger vos données ou préparer un message client :
              </p>
            </div>

            <div className="flex flex-wrap gap-1 p-1 bg-[#F4F7FA] rounded-lg border border-[#E1E8EF]">
              {THEME_TABS.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setPromptTheme(tab.id)}
                  className={`px-2 py-1 text-xs font-semibold rounded transition-colors whitespace-nowrap shrink-0 ${
                    promptTheme === tab.id
                      ? 'bg-[#17324D] text-white'
                      : 'text-[#617282] hover:text-[#17324D]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-1 gap-2">
              {visiblePrompts.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  disabled={!canSendAi}
                  onClick={() => handleSend(item.label)}
                  className="w-full text-left px-3 py-2 text-xs font-medium text-[#172B3A] bg-[#F4F7FA] hover:bg-[#EFF5FB] hover:text-[#2864A5] disabled:opacity-50 disabled:cursor-not-allowed border border-[#E1E8EF] rounded-lg transition-colors leading-snug"
                >
                  « {item.label} »
                </button>
              ))}
            </div>

            <div className="pt-2 border-t border-[#E1E8EF] text-xs text-[#617282] leading-relaxed">
              Hors périmètre : les questions non commerciales (sport, météo, politique, code, etc.) sont automatiquement refusées.
            </div>
          </aside>
        </div>
      )}

      {/* VUE 2 : MÉMOIRE PERMANENTE (A, B, C, D) */}
      {subTab === 'memory' && (
        <BoutiqueMemoryPanel
          boutique={boutique}
          products={products}
          sales={sales}
          clients={clients}
          expenses={expenses}
          suppliers={suppliers}
          memories={memories}
          onAddMemory={onAddMemory}
          onUpdateMemory={onUpdateMemory}
          onToggleArchiveMemory={onToggleArchiveMemory}
          onDeleteMemory={onDeleteMemory}
        />
      )}

      {/* VUE 3 : QUOTAS & HISTORIQUE D'UTILISATION IA */}
      {subTab === 'quotas' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="rounded-xl border border-[#E1E8EF] bg-white p-5 shadow-xs space-y-2">
              <p className="text-xs font-medium text-[#617282]">Quota IA ({currentPlan.name})</p>
              <p
                className="text-2xl font-display font-bold font-mono tabular-nums"
                style={{ color: quotaExhausted ? '#C34242' : '#218653' }}
              >
                {quotaStatus.usedToday} / {quotaStatus.dailyLimit} ajd.
              </p>
              <p className="text-xs text-[#617282]">
                Mois en cours :{' '}
                <strong className="font-mono text-[#17324D] tabular-nums">
                  {quotaStatus.usedThisMonth} / {quotaStatus.monthlyLimit}
                </strong>{' '}
                requêtes Gemini
              </p>
            </div>

            <div className="rounded-xl border border-[#E1E8EF] bg-white p-5 shadow-xs space-y-1">
              <p className="text-xs font-medium text-[#617282]">Appels économisés (0 crédit IA)</p>
              <p className="text-2xl font-display font-bold font-mono tabular-nums text-[#218653]">
                {quotaStatus.savedCalls}
              </p>
              <p className="text-xs text-[#617282]">
                Bilans, ruptures et requêtes structurées traités sans appeler Gemini
              </p>
            </div>

            <div className="rounded-xl border border-[#E1E8EF] bg-white p-5 shadow-xs space-y-1">
              <p className="text-xs font-medium text-[#617282]">Consommation &amp; coût estimé (mois)</p>
              <p className="text-2xl font-display font-bold font-mono tabular-nums text-[#17324D]">
                {monthlyTokenStats.totalCostFCFA.toFixed(1)} F CFA
              </p>
              <p className="text-xs text-[#617282] font-mono tabular-nums">
                {monthlyTokenStats.totalTokens.toLocaleString('fr-FR')} jetons Gemini mesurés
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-[#E1E8EF] bg-white shadow-xs overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E1E8EF]">
              <h3 className="text-base font-display font-bold text-[#17324D]">
                Historique d’utilisation de l’IA ({boutique.name})
              </h3>
            </div>

            {usageLogs.length === 0 ? (
              <p className="p-6 text-xs text-[#617282] text-center">
                Aucune requête IA enregistrée pour le moment.
              </p>
            ) : (
              <>
                <div className="sm:hidden divide-y divide-[#E1E8EF]">
                  {usageLogs.map((log) => (
                    <div key={log.id} className="p-4 space-y-1">
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-xs font-semibold text-[#172B3A] break-words">
                          {log.queryLabel}
                        </p>
                        <StatusBadge tone={log.creditsUsed > 0 ? 'info' : 'success'}>
                          {log.creditsUsed} cr.
                        </StatusBadge>
                      </div>
                      <div className="flex items-center justify-between gap-2 text-xs text-[#617282]">
                        <span>{log.mode}</span>
                        <span className="font-mono">{log.date}</span>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="hidden sm:block overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead>
                      <tr className="border-b border-[#E1E8EF] text-xs text-[#617282] bg-[#F4F7FA]">
                        <th className="py-3 px-4 font-semibold">Date</th>
                        <th className="py-3 px-4 font-semibold">Requête</th>
                        <th className="py-3 px-4 font-semibold">Mode d’exécution</th>
                        <th className="py-3 px-4 text-right font-semibold">Jetons / Coût</th>
                        <th className="py-3 px-4 text-right font-semibold">Crédits</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E1E8EF]">
                      {usageLogs.map((log) => (
                        <tr key={log.id} className="hover:bg-[#F4F7FA] transition-colors">
                          <td className="py-3 px-4 font-mono text-xs text-[#617282] whitespace-nowrap">
                            {log.date}
                          </td>
                          <td className="py-3 px-4 text-sm text-[#172B3A]">{log.queryLabel}</td>
                          <td className="py-3 px-4 text-xs text-[#617282]">{log.mode}</td>
                          <td className="py-3 px-4 text-right font-mono text-xs text-[#617282] whitespace-nowrap">
                            {typeof log.totalTokens === 'number' && log.totalTokens > 0
                              ? `${log.totalTokens} tok (${(log.estimatedCostFCFA ?? 0).toFixed(2)} F)`
                              : '—'}
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums text-[#17324D]">
                            {log.creditsUsed}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
