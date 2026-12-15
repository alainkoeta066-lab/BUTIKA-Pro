import React, { useMemo, useState } from 'react';
import {
  Archive,
  BookOpen,
  Check,
  Database,
  FileText,
  Pencil,
  Plus,
  RotateCcw,
  Sliders,
  Trash2,
} from 'lucide-react';
import { formatFCFA } from '../../data/boutikaSeed';
import {
  BoutikaClient,
  BoutikaExpense,
  BoutikaProduct,
  BoutikaSale,
  BoutiqueMemoryCategory,
  BoutiqueMemoryEntry,
  BoutiqueProfile,
  BoutiqueSupplier,
} from '../../types/boutika';
import { calculateBoutiqueFinancials } from '../../utils/finance';
import { useDelayedValidation } from '../../hooks/useDelayedValidation';
import { ValidationSpinner } from './ValidationSpinner';

interface Props {
  boutique: BoutiqueProfile;
  products: BoutikaProduct[];
  sales: BoutikaSale[];
  clients: BoutikaClient[];
  expenses: BoutikaExpense[];
  suppliers: BoutiqueSupplier[];
  memories: BoutiqueMemoryEntry[];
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
}

type MemoryTab = 'commercial' | 'preferences' | 'conversational' | 'documentary';

export const BoutiqueMemoryPanel: React.FC<Props> = ({
  boutique,
  products,
  sales,
  clients,
  expenses,
  suppliers,
  memories,
  onAddMemory,
  onUpdateMemory,
  onToggleArchiveMemory,
  onDeleteMemory,
}) => {
  const [activeTab, setActiveTab] = useState<MemoryTab>('preferences');
  const [showArchived, setShowArchived] = useState(false);

  // Add form state
  const [newTitle, setNewTitle] = useState('');
  const [newContent, setNewContent] = useState('');
  const [docFileName, setDocFileName] = useState('catalogue-boutique-2026.pdf');
  const [docFileType, setDocFileType] = useState<
    'PDF' | 'Catalogue' | 'Liste de prix' | 'Note fournisseur'
  >('PDF');

  // Edit state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editContent, setEditContent] = useState('');
  const { isPending, isPendingKey, runDelayed } = useDelayedValidation();

  const scopedMemories = useMemo(
    () => memories.filter((m) => m.boutiqueId === boutique.id),
    [memories, boutique.id],
  );

  const financials = useMemo(
    () => calculateBoutiqueFinancials(sales, products, expenses),
    [sales, products, expenses],
  );

  const visibleEntries = useMemo(() => {
    if (activeTab === 'commercial') return [];
    return scopedMemories.filter(
      (m) => m.category === activeTab && Boolean(m.archived) === showArchived,
    );
  }, [scopedMemories, activeTab, showArchived]);

  const counts = useMemo(
    () => ({
      preferences: scopedMemories.filter((m) => m.category === 'preferences' && !m.archived).length,
      conversational: scopedMemories.filter((m) => m.category === 'conversational' && !m.archived)
        .length,
      documentary: scopedMemories.filter((m) => m.category === 'documentary' && !m.archived).length,
    }),
    [scopedMemories],
  );

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (isPending || activeTab === 'commercial' || !newTitle.trim() || !newContent.trim()) return;
    const categoryToAdd = activeTab;
    const payload = {
      category: categoryToAdd,
      title: newTitle.trim(),
      content: newContent.trim(),
      fileName: categoryToAdd === 'documentary' ? docFileName.trim() || 'document.pdf' : undefined,
      fileType: categoryToAdd === 'documentary' ? docFileType : undefined,
    };
    runDelayed('create-memory', () => {
      onAddMemory(payload);
      setNewTitle('');
      setNewContent('');
    });
  };

  const startEdit = (entry: BoutiqueMemoryEntry) => {
    if (isPending) return;
    setEditingId(entry.id);
    setEditTitle(entry.title);
    setEditContent(entry.content);
  };

  const saveEdit = (id: string) => {
    if (isPending || !editTitle.trim() || !editContent.trim()) return;
    const patch = { title: editTitle.trim(), content: editContent.trim() };
    runDelayed(`edit-memory-${id}`, () => {
      onUpdateMemory(id, patch);
      setEditingId(null);
    });
  };

  return (
    <div className="space-y-5">
      {/* Navigation des 4 catégories de mémoire */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-white border border-[#E1E8EF] rounded-xl overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('commercial')}
            className={`inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 transition-colors ${
              activeTab === 'commercial'
                ? 'bg-[#17324D] text-white'
                : 'text-[#617282] hover:text-[#17324D] hover:bg-[#F4F7FA]'
            }`}
          >
            <Database className="w-3.5 h-3.5" />
            <span>A. Commerciale</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('preferences')}
            className={`inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 transition-colors ${
              activeTab === 'preferences'
                ? 'bg-[#17324D] text-white'
                : 'text-[#617282] hover:text-[#17324D] hover:bg-[#F4F7FA]'
            }`}
          >
            <Sliders className="w-3.5 h-3.5" />
            <span>B. Préférences ({counts.preferences})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('conversational')}
            className={`inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 transition-colors ${
              activeTab === 'conversational'
                ? 'bg-[#17324D] text-white'
                : 'text-[#617282] hover:text-[#17324D] hover:bg-[#F4F7FA]'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>C. Conversationnelle ({counts.conversational})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('documentary')}
            className={`inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 transition-colors ${
              activeTab === 'documentary'
                ? 'bg-[#17324D] text-white'
                : 'text-[#617282] hover:text-[#17324D] hover:bg-[#F4F7FA]'
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            <span>D. Documentaire ({counts.documentary})</span>
          </button>
        </div>

        {activeTab !== 'commercial' && (
          <div className="flex items-center gap-1 p-1 bg-white border border-[#E1E8EF] rounded-xl shrink-0 self-start sm:self-auto">
            <button
              type="button"
              onClick={() => setShowArchived(false)}
              className={`px-3 py-1.5 min-h-[36px] text-xs font-semibold rounded-lg ${
                !showArchived ? 'bg-[#087E83] text-white' : 'text-[#617282] hover:text-[#17324D]'
              }`}
            >
              Actifs
            </button>
            <button
              type="button"
              onClick={() => setShowArchived(true)}
              className={`px-3 py-1.5 min-h-[36px] text-xs font-semibold rounded-lg ${
                showArchived ? 'bg-[#087E83] text-white' : 'text-[#617282] hover:text-[#17324D]'
              }`}
            >
              Archivés
            </button>
          </div>
        )}
      </div>

      {/* Catégorie A : Mémoire commerciale structurée (Base relationnelle) */}
      {activeTab === 'commercial' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-[#E1E8EF] bg-white shadow-xs p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-display font-bold text-[#17324D]">
                A. Mémoire commerciale structurée (Boutique {boutique.id})
              </h3>
              <span className="text-xs text-[#617282]">
                Interrogée directement en base de données (calculs exacts)
              </span>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div className="p-3.5 rounded-xl bg-[#F4F7FA] border border-[#E1E8EF]">
                <p className="text-[#617282]">Catalogue &amp; Stocks</p>
                <p className="font-mono font-bold text-base text-[#172B3A] tabular-nums mt-1">
                  {products.length} produits
                </p>
              </div>
              <div className="p-3.5 rounded-xl bg-[#F4F7FA] border border-[#E1E8EF]">
                <p className="text-[#617282]">Ventes &amp; CA validé</p>
                <p className="font-mono font-bold text-base text-[#17324D] tabular-nums mt-1">
                  {formatFCFA(financials.totalRevenue)}
                </p>
              </div>
              <div className="p-3.5 rounded-xl bg-[#F4F7FA] border border-[#E1E8EF]">
                <p className="text-[#617282]">Bénéfice net calculé</p>
                <p className="font-mono font-bold text-base text-[#218653] tabular-nums mt-1">
                  {formatFCFA(financials.netProfit)}
                </p>
              </div>
              <div className="p-3.5 rounded-xl bg-[#F4F7FA] border border-[#E1E8EF]">
                <p className="text-[#617282]">Clients enregistrés</p>
                <p className="font-mono font-bold text-base text-[#172B3A] tabular-nums mt-1">
                  {clients.length} fiches
                </p>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-[#E1E8EF] bg-white shadow-xs overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#E1E8EF] flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-display font-bold text-[#17324D]">
                Fournisseurs enregistrés ({suppliers.length})
              </h4>
              <span className="text-xs text-[#617282]">Utilisés pour le suivi des livraisons</span>
            </div>
            <div className="divide-y divide-[#E1E8EF]">
              {suppliers.map((sup) => (
                <div
                  key={sup.id}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div className="space-y-0.5">
                    <p className="font-semibold text-sm text-[#172B3A]">{sup.name}</p>
                    <p className="text-[#617282]">
                      {sup.city} · {sup.specialty} · {sup.phone}
                    </p>
                  </div>
                  <div className="sm:text-right font-mono text-[#617282]">
                    <p className="text-[#172B3A] font-medium">{sup.lastProductDelivered}</p>
                    <p className="text-xs text-[#617282]">Livré le {sup.lastDeliveryDate}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Catégories B, C, D : Mémoire éditable, archivable et supprimable */}
      {activeTab !== 'commercial' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Formulaire d'ajout */}
          {!showArchived && (
            <form
              onSubmit={handleCreate}
              className="lg:col-span-4 rounded-xl border border-[#E1E8EF] bg-white shadow-xs p-5 space-y-3.5"
            >
              <h3 className="text-sm font-display font-bold text-[#17324D]">
                {activeTab === 'preferences'
                  ? 'Ajouter une règle / préférence'
                  : activeTab === 'conversational'
                    ? 'Enregistrer une note importante'
                    : 'Importer un document (Phase 1)'}
              </h3>

              <div>
                <label className="block text-xs font-semibold text-[#172B3A] mb-1.5">
                  Titre *
                </label>
                <input
                  type="text"
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder={
                    activeTab === 'preferences'
                      ? 'Ex : Livraison centre-ville'
                      : activeTab === 'conversational'
                        ? 'Ex : Décision réassort décembre'
                        : 'Ex : Liste de prix fournisseur 2026'
                  }
                  className="w-full px-3.5 py-2.5 min-h-[44px] text-sm rounded-lg border border-[#E1E8EF] bg-white text-[#172B3A] focus:outline-none focus:border-[#2864A5] focus:ring-2 focus:ring-[#2864A5]"
                />
              </div>

              {activeTab === 'documentary' && (
                <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-semibold text-[#172B3A] mb-1.5">
                      Nom du fichier
                    </label>
                    <input
                      type="text"
                      value={docFileName}
                      onChange={(e) => setDocFileName(e.target.value)}
                      className="w-full px-3 py-2 min-h-[40px] text-xs font-mono rounded-lg border border-[#E1E8EF] bg-white text-[#172B3A]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#172B3A] mb-1.5">
                      Type
                    </label>
                    <select
                      value={docFileType}
                      onChange={(e) =>
                        setDocFileType(
                          e.target.value as
                            | 'PDF'
                            | 'Catalogue'
                            | 'Liste de prix'
                            | 'Note fournisseur',
                        )
                      }
                      className="w-full px-2.5 py-2 min-h-[40px] text-xs rounded-lg border border-[#E1E8EF] bg-white text-[#172B3A]"
                    >
                      <option value="PDF">PDF</option>
                      <option value="Catalogue">Catalogue</option>
                      <option value="Liste de prix">Liste de prix</option>
                      <option value="Note fournisseur">Note fournisseur</option>
                    </select>
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-[#172B3A] mb-1.5">
                  Contenu mémorisé *
                </label>
                <textarea
                  rows={3}
                  required
                  value={newContent}
                  onChange={(e) => setNewContent(e.target.value)}
                  placeholder="Rédigez l'information exacte à conserver pour cette boutique..."
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-[#E1E8EF] bg-white text-[#172B3A] focus:outline-none focus:border-[#2864A5] focus:ring-2 focus:ring-[#2864A5]"
                />
              </div>

              <button
                type="submit"
                disabled={isPendingKey('create-memory')}
                className="w-full py-2.5 min-h-[44px] text-xs font-semibold text-white bg-[#17324D] hover:bg-[#1E4163] disabled:opacity-75 rounded-lg inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                {isPendingKey('create-memory') ? (
                  <>
                    <ValidationSpinner size="sm" />
                    <span>Vérification &amp; enregistrement…</span>
                  </>
                ) : (
                  <>
                    <Plus className="w-4 h-4" />
                    <span>
                      {activeTab === 'documentary'
                        ? 'Enregistrer le document'
                        : 'Enregistrer dans la mémoire'}
                    </span>
                  </>
                )}
              </button>

              <p className="text-xs text-[#617282] leading-relaxed">
                En Phase 5, les documents importés seront découpés et indexés par embeddings vectoriels côté serveur, isolés par {boutique.id}.
              </p>
            </form>
          )}

          {/* Liste des souvenirs enregistrés */}
          <div
            className={`${
              showArchived ? 'lg:col-span-12' : 'lg:col-span-8'
            } space-y-3`}
          >
            {visibleEntries.length === 0 ? (
              <div className="rounded-xl border border-[#E1E8EF] bg-white p-8 text-center text-sm text-[#617282]">
                {showArchived
                  ? 'Aucun élément archivé dans cette catégorie.'
                  : 'Aucun souvenir enregistré dans cette catégorie pour le moment.'}
              </div>
            ) : (
              visibleEntries.map((entry) => {
                const isEditing = editingId === entry.id;
                return (
                  <div
                    key={entry.id}
                    className="rounded-xl border border-[#E1E8EF] bg-white shadow-xs p-5 space-y-3"
                  >
                    {isEditing ? (
                      <div className="space-y-3">
                        <input
                          type="text"
                          value={editTitle}
                          onChange={(e) => setEditTitle(e.target.value)}
                          className="w-full px-3.5 py-2.5 min-h-[44px] text-sm font-semibold rounded-lg border border-[#E1E8EF] bg-white text-[#172B3A]"
                        />
                        <textarea
                          rows={3}
                          value={editContent}
                          onChange={(e) => setEditContent(e.target.value)}
                          className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-[#E1E8EF] bg-white text-[#172B3A]"
                        />
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={isPending}
                            onClick={() => saveEdit(entry.id)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-semibold text-white bg-[#218653] hover:bg-[#1B6E44] rounded-lg disabled:opacity-75"
                          >
                            {isPendingKey(`edit-memory-${entry.id}`) ? (
                              <>
                                <ValidationSpinner size="xs" />
                                <span>Validation…</span>
                              </>
                            ) : (
                              <>
                                <Check className="w-3.5 h-3.5" />
                                <span>Enregistrer</span>
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            disabled={isPending}
                            onClick={() => setEditingId(null)}
                            className="px-3.5 py-2 min-h-[40px] text-xs font-semibold text-[#172B3A] border border-[#E1E8EF] bg-white rounded-lg disabled:opacity-40"
                          >
                            Annuler
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                          <div className="space-y-1">
                            <h4 className="text-sm font-display font-bold text-[#17324D]">
                              {entry.title}
                            </h4>
                            <p className="text-xs text-[#617282]">
                              {entry.sourceLabel} · {entry.confidence} · Mis à jour le{' '}
                              {entry.updatedAt}
                            </p>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => startEdit(entry)}
                              title="Corriger"
                              className="p-2 min-w-[44px] min-h-[44px] text-[#617282] hover:text-[#2864A5] border border-[#E1E8EF] rounded-lg inline-flex items-center justify-center"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onToggleArchiveMemory(entry.id)}
                              title={entry.archived ? 'Restaurer' : 'Archiver'}
                              className="p-2 min-w-[44px] min-h-[44px] text-[#617282] hover:text-[#B7791F] border border-[#E1E8EF] rounded-lg inline-flex items-center justify-center"
                            >
                              {entry.archived ? (
                                <RotateCcw className="w-3.5 h-3.5" />
                              ) : (
                                <Archive className="w-3.5 h-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteMemory(entry.id)}
                              title="Supprimer définitivement"
                              className="p-2 min-w-[44px] min-h-[44px] text-[#617282] hover:text-[#C34242] border border-[#E1E8EF] rounded-lg inline-flex items-center justify-center"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        <p className="text-sm text-[#172B3A] leading-relaxed">{entry.content}</p>

                        {entry.documentMeta && (
                          <div className="pt-2 border-t border-[#E1E8EF] flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#617282] font-mono">
                            <span>{entry.documentMeta.fileName}</span>
                            <span>{entry.documentMeta.fileType}</span>
                            <span>{entry.documentMeta.sizeLabel}</span>
                            <span>{entry.documentMeta.indexedChunks} segments (Phase 5 RAG)</span>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
