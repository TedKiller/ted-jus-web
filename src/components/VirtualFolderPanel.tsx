import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  CheckSquare,
  Edit3,
  Eye,
  FileSpreadsheet,
  FileText,
  FolderInput,
  FolderOpen,
  Image as ImageIcon,
  Loader2,
  Scale,
  Search,
  Sparkles,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import type { CrossAnalysisType, LegalDocument, VirtualFolderCategory } from '../types/legal';
import { RedStarCloseButton } from './RedStarCloseButton';

export const VIRTUAL_FOLDER_CATEGORIES: Array<{
  id: 'all' | VirtualFolderCategory;
  label: string;
}> = [
  { id: 'all', label: 'Todos' },
  { id: 'processos', label: 'Processos / Autos' },
  { id: 'peticoes', label: 'Petições' },
  { id: 'provas', label: 'Provas Documentais' },
  { id: 'planilhas', label: 'Planilhas e Cálculos' },
  { id: 'imagens', label: 'Imagens e Prints' },
];

type FormatFilter = 'all' | 'pdf' | 'word' | 'excel' | 'image' | 'text';

interface VirtualFolderPanelProps {
  documents: LegalDocument[];
  activeDocumentId?: string;
  ocrProgressText: string | null;
  ocrErrorText: string | null;
  chatBusy: boolean;
  onAttachFiles: () => void;
  onDropFiles: (files: FileList) => void;
  onSelectDocument: (id: string) => void;
  onRenameDocument: (id: string, title: string, category?: VirtualFolderCategory) => Promise<void>;
  onDeleteDocument: (id: string) => Promise<void>;
  onRunCrossAnalysis: (docIds: string[], analysisType: CrossAnalysisType) => void;
  onClose?: () => void;
}

function getExt(doc: LegalDocument): string {
  return (doc.fileExt || (doc.title.includes('.') ? doc.title.split('.').pop() : 'md') || 'md').toLowerCase();
}

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function matchesFormatFilter(ext: string, fmt: FormatFilter): boolean {
  if (fmt === 'all') return true;
  if (fmt === 'pdf') return ext === 'pdf';
  if (fmt === 'word') return ext === 'doc' || ext === 'docx';
  if (fmt === 'excel') return ext === 'xls' || ext === 'xlsx' || ext === 'csv';
  if (fmt === 'image') return ['jpg', 'jpeg', 'png', 'webp'].includes(ext);
  if (fmt === 'text') return ['txt', 'rtf', 'md'].includes(ext);
  return true;
}

export const VirtualFolderPanel: React.FC<VirtualFolderPanelProps> = ({
  documents,
  activeDocumentId,
  ocrProgressText,
  ocrErrorText,
  chatBusy,
  onAttachFiles,
  onDropFiles,
  onSelectDocument,
  onRenameDocument,
  onDeleteDocument,
  onRunCrossAnalysis,
  onClose,
}) => {
  const [category, setCategory] = useState<'all' | VirtualFolderCategory>('all');
  const [formatFilter, setFormatFilter] = useState<FormatFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [previewDocId, setPreviewDocId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [dragOver, setDragOver] = useState(false);

  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const multiFileInputRef = useRef<HTMLInputElement | null>(null);

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { all: documents.length };
    for (const d of documents) {
      const cat = d.folderCategory || 'provas';
      counts[cat] = (counts[cat] || 0) + 1;
    }
    return counts;
  }, [documents]);

  const filteredDocs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return documents.filter((d) => {
      const cat = d.folderCategory || 'provas';
      if (category !== 'all' && cat !== category) return false;
      const ext = getExt(d);
      if (!matchesFormatFilter(ext, formatFilter)) return false;
      if (!q) return true;
      return (
        d.title.toLowerCase().includes(q) ||
        ext.includes(q) ||
        (d.contentMarkdown || '').toLowerCase().includes(q) ||
        (d.ocrText || '').toLowerCase().includes(q)
      );
    });
  }, [documents, category, formatFilter, searchQuery]);

  const previewDoc = useMemo(
    () => documents.find((d) => d.id === previewDocId) || null,
    [documents, previewDocId]
  );

  const toggleSelectDoc = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const effectiveTargetIds = useMemo(() => {
    const readyFiltered = filteredDocs
      .filter((d) => d.processingStatus !== 'ERROR')
      .map((d) => d.id);
    if (selectedIds.length > 0) {
      return selectedIds.filter((id) => documents.some((d) => d.id === id && d.processingStatus !== 'ERROR'));
    }
    return readyFiltered.length > 0 ? readyFiltered : documents.map((d) => d.id);
  }, [selectedIds, filteredDocs, documents]);

  const commitRename = async (doc: LegalDocument) => {
    const trimmed = renameValue.trim();
    if (trimmed && trimmed !== doc.title) {
      await onRenameDocument(doc.id, trimmed, doc.folderCategory);
    }
    setRenamingId(null);
  };

  return (
    <div
      data-testid="virtual-folder-panel"
      className="h-full flex flex-col bg-[#0D0F13] overflow-hidden"
    >
      {/* Header & Dropzone */}
      <div className="shrink-0 bg-[#121418] border-b border-[#22262E] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-[10px] font-mono-tabular uppercase tracking-wider text-[#00E5FF] flex items-center gap-1.5">
              <FolderOpen className="w-3.5 h-3.5" />
              PASTA VIRTUAL INTELIGENTE • VDR MULTIFORMATO &amp; ANÁLISE CRUZADA POR IA
            </div>
            <h3 className="text-sm font-semibold text-[#E6EDF3] mt-0.5">
              Acervo Documental ({documents.length} arquivo(s) • PDF, Word, Excel/CSV, Imagens OCR e Texto)
            </h3>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => multiFileInputRef.current?.click()}
              className="px-2.5 py-1.5 rounded bg-[#00E5FF] hover:bg-[#33ecff] text-[#0A0B0D] text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" /> Selecionar Arquivos
            </button>
            <button
              type="button"
              onClick={() => folderInputRef.current?.click()}
              className="px-2.5 py-1.5 rounded bg-[#171A20] hover:bg-[#1E232C] border border-[#00E5FF]/40 text-[#00E5FF] text-[11px] font-medium flex items-center gap-1.5 cursor-pointer"
            >
              <FolderInput className="w-3.5 h-3.5" /> Importar Pasta
            </button>
            <button
              type="button"
              onClick={onAttachFiles}
              className="px-2.5 py-1.5 rounded bg-[#0A0B0D] hover:bg-[#171A20] border border-[#22262E] text-[#D4FF00] text-[11px] font-medium cursor-pointer"
              title="Abrir diálogo nativo com extração Word/Excel no servidor local"
            >
              Via Diálogo Nativo
            </button>
            {onClose && <RedStarCloseButton title="Voltar à Leitura SAJ (X)" onClick={onClose} />}
          </div>
        </div>

        <input
          ref={multiFileInputRef}
          type="file"
          multiple
          accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.jpg,.jpeg,.png,.webp,.txt,.rtf,.md"
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.length) onDropFiles(e.target.files);
            e.target.value = '';
          }}
        />
        <input
          ref={folderInputRef}
          type="file"
          multiple
          {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.length) onDropFiles(e.target.files);
            e.target.value = '';
          }}
        />

        {/* Drag and Drop Area */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            if (e.dataTransfer.files?.length) onDropFiles(e.dataTransfer.files);
          }}
          onClick={() => multiFileInputRef.current?.click()}
          className={`border border-dashed rounded-lg px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 cursor-pointer transition-colors ${
            dragOver
              ? 'border-[#D4FF00] bg-[#D4FF00]/10'
              : 'border-[#2A303C] bg-[#0A0B0D]/80 hover:border-[#00E5FF]/50'
          }`}
        >
          <div className="flex items-center gap-2.5 text-xs text-[#CBD5E1]">
            <Upload className="w-4 h-4 text-[#00E5FF] shrink-0" />
            <span>
              Arraste e solte arquivos ou pastas aqui — suportado:{' '}
              <strong className="text-[#00E5FF]">PDF</strong>, <strong className="text-[#00E5FF]">DOC/DOCX</strong>,{' '}
              <strong className="text-[#D4FF00]">XLS/XLSX/CSV</strong>,{' '}
              <strong className="text-[#F5A623]">JPG/PNG/WEBP (OCR+Visão)</strong> e <strong>TXT/RTF/MD</strong>
            </span>
          </div>
          {ocrProgressText && (
            <span className="text-[11px] font-mono-tabular text-[#D4FF00] flex items-center gap-1.5">
              <Loader2 className="w-3.5 h-3.5 animate-spin" /> {ocrProgressText}
            </span>
          )}
        </div>

        {ocrErrorText && (
          <div className="p-2.5 rounded bg-red-500/10 border border-red-500/40 text-xs text-red-300 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
            <span>{ocrErrorText}</span>
          </div>
        )}

        {/* Subfolders Tabs + Search + Format Filter */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1 flex-wrap">
            {VIRTUAL_FOLDER_CATEGORIES.map((cat) => {
              const active = category === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setCategory(cat.id)}
                  className={`px-2.5 py-1 rounded text-[11px] font-medium border transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#00E5FF]/15 border-[#00E5FF]/50 text-[#00E5FF]'
                      : 'bg-[#0A0B0D] border-[#22262E] text-[#8B949E] hover:text-[#E6EDF3]'
                  }`}
                >
                  {cat.label} ({categoryCounts[cat.id] || 0})
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#8B949E] absolute left-2 top-1/2 -translate-y-1/2" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar nome ou conteúdo..."
                className="bg-[#0A0B0D] border border-[#22262E] rounded pl-7 pr-2.5 py-1 text-[11px] text-[#E6EDF3] w-48 focus:outline-none focus:border-[#00E5FF]"
              />
            </div>
            <select
              value={formatFilter}
              onChange={(e) => setFormatFilter(e.target.value as FormatFilter)}
              className="bg-[#0A0B0D] border border-[#22262E] rounded px-2 py-1 text-[11px] text-[#E6EDF3] focus:outline-none focus:border-[#00E5FF]"
            >
              <option value="all">Todos Formatos</option>
              <option value="pdf">PDF (.pdf)</option>
              <option value="word">Word (.doc/.docx)</option>
              <option value="excel">Excel (.xls/.xlsx/.csv)</option>
              <option value="image">Imagens (.jpg/.png/.webp)</option>
              <option value="text">Texto (.txt/.rtf/.md)</option>
            </select>
          </div>
        </div>

        {/* AI Cross-Analysis Action Strip */}
        <div className="bg-[#0A0B0D] border border-[#22262E] rounded-lg px-3 py-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-[11px] flex-wrap">
            <button
              type="button"
              onClick={() => setSelectedIds(filteredDocs.map((d) => d.id))}
              className="px-2 py-0.5 rounded bg-[#121418] border border-[#22262E] text-[#CBD5E1] hover:text-[#00E5FF] cursor-pointer"
            >
              Selecionar Todos ({filteredDocs.length})
            </button>
            {selectedIds.length > 0 && (
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                className="px-2 py-0.5 rounded bg-[#121418] border border-[#22262E] text-[#8B949E] hover:text-white cursor-pointer"
              >
                Limpar Seleção
              </button>
            )}
            <span className="font-mono-tabular text-[#D4FF00]">
              {selectedIds.length > 0
                ? `${selectedIds.length} selecionado(s) para IA`
                : `Pasta ativa inteira (${effectiveTargetIds.length} arquivo(s))`}
            </span>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              disabled={chatBusy || effectiveTargetIds.length === 0}
              onClick={() => onRunCrossAnalysis(effectiveTargetIds, 'evidence-analysis')}
              className="px-2.5 py-1 rounded bg-[#00E5FF]/15 hover:bg-[#00E5FF]/25 border border-[#00E5FF]/45 text-[#00E5FF] text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
            >
              <Sparkles className="w-3.5 h-3.5" /> Análise de Provas
            </button>
            <button
              type="button"
              disabled={chatBusy || effectiveTargetIds.length === 0}
              onClick={() => onRunCrossAnalysis(effectiveTargetIds, 'process-analysis')}
              className="px-2.5 py-1 rounded bg-[#D4FF00]/15 hover:bg-[#D4FF00]/25 border border-[#D4FF00]/45 text-[#D4FF00] text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
            >
              <Scale className="w-3.5 h-3.5" /> Análise de Processos
            </button>
            <button
              type="button"
              disabled={chatBusy || effectiveTargetIds.length === 0}
              onClick={() => onRunCrossAnalysis(effectiveTargetIds, 'petition-cross-check')}
              className="px-2.5 py-1 rounded bg-[#F5A623]/15 hover:bg-[#F5A623]/25 border border-[#F5A623]/45 text-[#F5A623] text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
            >
              <CheckCircle2 className="w-3.5 h-3.5" /> Cruzamento Petição × Provas
            </button>
          </div>
        </div>
      </div>

      {/* Main List + Quick Preview Split */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        <div className="flex-1 overflow-y-auto p-4 space-y-2">
          {filteredDocs.length === 0 ? (
            <div className="border border-dashed border-[#22262E] rounded-lg p-8 text-center text-xs text-[#8B949E]">
              Nenhum arquivo encontrado nesta subpasta ou filtro. Arraste PDFs, Word, planilhas Excel/CSV ou imagens para começar.
            </div>
          ) : (
            filteredDocs.map((doc) => {
              const ext = getExt(doc);
              const isSelected = selectedIds.includes(doc.id);
              const isPreview = previewDocId === doc.id;
              const isActive = activeDocumentId === doc.id;
              const status = doc.processingStatus || 'READY';

              const FormatIcon =
                ['xls', 'xlsx', 'csv'].includes(ext)
                  ? FileSpreadsheet
                  : ['jpg', 'jpeg', 'png', 'webp'].includes(ext)
                  ? ImageIcon
                  : FileText;

              const statusBadge =
                status === 'ERROR'
                  ? { cls: 'bg-red-500/15 border-red-500/40 text-red-300', label: 'Erro de leitura' }
                  : status === 'OCR_PROCESSING'
                  ? { cls: 'bg-amber-500/15 border-amber-500/40 text-amber-300', label: 'Processando OCR' }
                  : status === 'LOADING'
                  ? { cls: 'bg-[#00E5FF]/15 border-[#00E5FF]/40 text-[#00E5FF]', label: 'Carregando' }
                  : { cls: 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300', label: 'Indexado / Pronto para IA' };

              return (
                <div
                  key={doc.id}
                  className={`bg-[#121418] border rounded-lg p-3 transition-colors space-y-2 ${
                    isSelected || isActive ? 'border-[#00E5FF]/55' : 'border-[#22262E] hover:border-[#2E3644]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => toggleSelectDoc(doc.id)}
                        title={isSelected ? 'Remover da seleção IA' : 'Selecionar para envio à IA'}
                        className="text-[#00E5FF] cursor-pointer shrink-0"
                      >
                        {isSelected ? <CheckSquare className="w-4 h-4" /> : <Square className="w-4 h-4 text-[#8B949E]" />}
                      </button>

                      <FormatIcon className="w-4 h-4 text-[#00E5FF] shrink-0" />

                      {renamingId === doc.id ? (
                        <input
                          autoFocus
                          value={renameValue}
                          onChange={(e) => setRenameValue(e.target.value)}
                          onBlur={() => void commitRename(doc)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void commitRename(doc);
                            if (e.key === 'Escape') setRenamingId(null);
                          }}
                          className="bg-[#0A0B0D] border border-[#00E5FF] rounded px-2 py-0.5 text-xs text-white flex-1 max-w-sm focus:outline-none"
                        />
                      ) : (
                        <button
                          type="button"
                          onClick={() => onSelectDocument(doc.id)}
                          className="text-xs font-medium text-[#E6EDF3] hover:text-[#00E5FF] truncate text-left cursor-pointer"
                        >
                          {doc.title}
                        </button>
                      )}

                      <span className="px-1.5 py-0.5 rounded bg-[#0A0B0D] border border-[#22262E] text-[10px] font-mono-tabular uppercase text-[#D4FF00] shrink-0">
                        .{ext}
                      </span>

                      <span className={`px-2 py-0.5 rounded border text-[10px] font-mono-tabular shrink-0 ${statusBadge.cls}`}>
                        {statusBadge.label}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <select
                        value={doc.folderCategory || 'provas'}
                        onChange={(e) =>
                          void onRenameDocument(doc.id, doc.title, e.target.value as VirtualFolderCategory)
                        }
                        title="Alterar subpasta / etiqueta jurídica"
                        className="bg-[#0A0B0D] border border-[#22262E] rounded px-1.5 py-0.5 text-[10px] text-[#CBD5E1] cursor-pointer"
                      >
                        {VIRTUAL_FOLDER_CATEGORIES.filter((c) => c.id !== 'all').map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.label}
                          </option>
                        ))}
                      </select>

                      <button
                        type="button"
                        onClick={() => setPreviewDocId(isPreview ? null : doc.id)}
                        title="Visualização rápida do conteúdo extraído"
                        className={`px-2 py-1 rounded border text-[10px] flex items-center gap-1 cursor-pointer ${
                          isPreview
                            ? 'bg-[#00E5FF]/20 border-[#00E5FF] text-[#00E5FF]'
                            : 'bg-[#0A0B0D] border-[#22262E] text-[#CBD5E1] hover:text-[#00E5FF]'
                        }`}
                      >
                        <Eye className="w-3 h-3" /> Preview
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setRenamingId(doc.id);
                          setRenameValue(doc.title);
                        }}
                        title="Renomear arquivo"
                        className="p-1 rounded bg-[#0A0B0D] border border-[#22262E] text-[#8B949E] hover:text-[#D4FF00] cursor-pointer"
                      >
                        <Edit3 className="w-3 h-3" />
                      </button>

                      <button
                        type="button"
                        onClick={() => void onDeleteDocument(doc.id)}
                        title="Remover arquivo da Pasta Virtual"
                        className="p-1 rounded bg-[#0A0B0D] border border-[#22262E] text-[#8B949E] hover:text-red-400 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>

                  {/* Metadata Line */}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono-tabular text-[#8B949E] pl-6">
                    <div className="flex items-center gap-3 flex-wrap">
                      <span>Tamanho: {formatBytes(doc.fileSizeBytes)}</span>
                      <span>Páginas/Abas: {doc.sheetNames?.length ? `${doc.sheetNames.length} aba(s) (${doc.sheetNames.join(', ')})` : `${doc.pageCount || 1}p`}</span>
                      <span>Atualizado: {new Date(doc.updatedAt).toLocaleString('pt-BR')}</span>
                    </div>
                    {doc.processingError && (
                      <span className="text-red-300">{doc.processingError}</span>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Quick Preview Drawer */}
        {previewDoc && (
          <div className="w-[380px] xl:w-[440px] border-l border-[#22262E] bg-[#0A0B0D] flex flex-col shrink-0 overflow-hidden">
            <div className="px-3 py-2 bg-[#121418] border-b border-[#22262E] flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[9px] font-mono-tabular uppercase text-[#00E5FF]">PREVIEW RÁPIDO &amp; CONTEÚDO EXTRAÍDO</div>
                <div className="text-xs font-medium text-[#E6EDF3] truncate">{previewDoc.title}</div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onSelectDocument(previewDoc.id)}
                  className="px-2 py-0.5 rounded bg-[#00E5FF]/15 border border-[#00E5FF]/40 text-[10px] text-[#00E5FF] cursor-pointer"
                >
                  Abrir SAJ
                </button>
                <RedStarCloseButton size="xs" onClick={() => setPreviewDocId(null)} />
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-3 space-y-3 text-xs">
              {previewDoc.thumbnails?.length > 0 && (
                <div className="space-y-2">
                  {previewDoc.thumbnails.slice(0, 3).map((src, i) => (
                    <div key={i} className="bg-white rounded p-1">
                      <img src={src} alt={`${previewDoc.title} p.${i + 1}`} className="w-full h-auto rounded-sm" />
                    </div>
                  ))}
                </div>
              )}
              <pre className="bg-[#121418] border border-[#22262E] rounded p-3 text-[11px] font-mono-tabular text-[#CBD5E1] whitespace-pre-wrap leading-relaxed">
                {previewDoc.contentMarkdown || previewDoc.ocrText || previewDoc.processingError || '(Sem texto extraído)'}
              </pre>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
