import React, { useMemo, useState } from 'react';
import {
  Award,
  Bot,
  Box,
  ChevronDown,
  ChevronRight,
  Clock,
  ExternalLink,
  FileText,
  FolderOpen,
  FolderPlus,
  ListTree,
  Plus,
  Scale,
  Search,
  Sparkles,
  Upload,
} from 'lucide-react';
import type {
  AreaMeta,
  ChronologyEvent,
  JurisprudenceResult,
  LegalAgent,
  LegalDocument,
  LegalSkill,
  Workspace,
} from '../types/legal';
import { buildProcessFolios } from '../utils/sajPagination';
import { RedStarCloseButton } from './RedStarCloseButton';

export type LeftTab = 'explorer' | 'search' | 'attachments' | 'agents';

interface LeftSidebarProps {
  activeTab: LeftTab;
  onChangeTab: (tab: LeftTab) => void;
  workspaces: Workspace[];
  activeWorkspaceId: string;
  onSelectWorkspace: (id: string) => void;
  onCreateWorkspace: (ws: Omit<Workspace, 'id' | 'createdAt' | 'updatedAt'>) => void;
  documents: LegalDocument[];
  openDocumentIds?: string[];
  activeDocumentId: string;
  onSelectDocument: (id: string, page?: number) => void;
  onCloseDocument?: (id: string) => void;
  chronology: ChronologyEvent[];
  skills: LegalSkill[];
  areas: Record<string, AreaMeta>;
  agents: LegalAgent[];
  onInvokeSkill: (skill: LegalSkill) => void;
  onInvokeAgent: (agentId: string) => void;
  onAttachFiles: () => void;
  onDropFiles: (files: FileList) => void;
  onRunPipelineForDoc: (docId: string) => void;
  onInsertCitation: (cit: JurisprudenceResult) => void;
  onOpenSettings: () => void;
  onOpenCredits: () => void;
  onAnalyzeImageForDoc: (docId: string) => void;
  onOpenVirtualFolder?: () => void;
  ocrProgressText: string | null;
  ocrErrorText: string | null;
}

const TRIBUNALS = ['TODOS', 'STF', 'STJ', 'TST', 'TRTs', 'TJs', 'PLANALTO', 'USPTO'] as const;

export const LeftSidebar: React.FC<LeftSidebarProps> = ({
  activeTab,
  onChangeTab,
  workspaces,
  activeWorkspaceId,
  onSelectWorkspace,
  onCreateWorkspace,
  documents,
  openDocumentIds,
  activeDocumentId,
  onSelectDocument,
  onCloseDocument,
  chronology,
  skills,
  areas,
  agents,
  onInvokeSkill,
  onInvokeAgent,
  onAttachFiles,
  onDropFiles,
  onRunPipelineForDoc,
  onInsertCitation,
  onOpenSettings,
  onOpenCredits,
  onAnalyzeImageForDoc,
  onOpenVirtualFolder,
  ocrProgressText,
  ocrErrorText,
}) => {
  const [skillQuery, setSkillQuery] = useState('');
  const [folioFilter, setFolioFilter] = useState('');
  const [expandedArea, setExpandedArea] = useState<string>('litigation-legal');
  const [showNewWs, setShowNewWs] = useState(false);
  const [newWsName, setNewWsName] = useState('');
  const [newWsArea, setNewWsArea] = useState('litigation-legal');
  const [newWsClient, setNewWsClient] = useState('');
  const [newWsCase, setNewWsCase] = useState('');
  const [newWsCourt, setNewWsCourt] = useState('');

  // Jurisprudence search state
  const [jurQuery, setJurQuery] = useState('');
  const [tribunal, setTribunal] = useState<(typeof TRIBUNALS)[number]>('TODOS');
  const [jurResults, setJurResults] = useState<JurisprudenceResult[]>([]);
  const [searchingJur, setSearchingJur] = useState(false);
  const [dragOver, setDragOver] = useState(false);

  const activeDoc = documents.find((d) => d.id === activeDocumentId);
  const headings = useMemo(() => {
    if (!activeDoc?.contentMarkdown) return [];
    return activeDoc.contentMarkdown
      .split('\n')
      .filter((l) => /^#{1,3}\s+/.test(l))
      .map((l) => l.replace(/^#+\s+/, '').trim());
  }, [activeDoc]);

  const filteredSkills = useMemo(() => {
    const q = skillQuery.trim().toLowerCase();
    if (!q) return skills;
    return skills.filter(
      (s) =>
        s.id.toLowerCase().includes(q) ||
        s.description.toLowerCase().includes(q) ||
        s.areaLabel.toLowerCase().includes(q)
    );
  }, [skills, skillQuery]);

  const skillsByArea = useMemo(() => {
    const map = new Map<string, LegalSkill[]>();
    for (const s of filteredSkills) {
      const list = map.get(s.area) || [];
      list.push(s);
      map.set(s.area, list);
    }
    return map;
  }, [filteredSkills]);

  const handleJurSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!jurQuery.trim()) return;
    setSearchingJur(true);
    try {
      const res = await window.tedJusAPI.jurisprudence.search(jurQuery, tribunal);
      setJurResults(res);
    } finally {
      setSearchingJur(false);
    }
  };

  const handleCreateWsSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newWsName.trim()) return;
    onCreateWorkspace({
      name: newWsName.trim(),
      area: newWsArea,
      clientName: newWsClient.trim() || 'Cliente Confidencial',
      caseNumber: newWsCase.trim() || 'NOVO-CASO-2026',
      court: newWsCourt.trim() || 'Tribunal / Consultivo',
      description: `Workspace jurídico (${newWsArea})`,
      status: 'ATIVO',
    });
    setNewWsName('');
    setNewWsClient('');
    setNewWsCase('');
    setNewWsCourt('');
    setShowNewWs(false);
  };

  const { folios, docStartFolio, docPageCount } = useMemo(() => buildProcessFolios(documents), [documents]);

  const filteredFolios = useMemo(() => {
    const q = folioFilter.trim().toLowerCase();
    if (!q) return folios;
    return folios.filter(
      (f) =>
        f.label.toLowerCase().includes(q) ||
        f.shortCode.toLowerCase().includes(q) ||
        `fl. ${f.folioNumber}`.includes(q) ||
        f.contentMarkdown.toLowerCase().includes(q)
    );
  }, [folios, folioFilter]);

  return (
    <aside className="flex h-full bg-[#0A0B0D] border-r border-[#22262E] select-none shrink-0">
      {/* Slim Activity Bar (Reference 1) */}
      <div className="w-12 bg-[#0A0B0D] border-r border-[#22262E] flex flex-col items-center justify-between py-2.5">
        <div className="flex flex-col items-center gap-2">
          <ActivityIcon
            active={activeTab === 'explorer'}
            onClick={() => onChangeTab('explorer')}
            title="Explorer de Workspaces & 158 Skills"
            icon={<FolderOpen className="w-5 h-5" />}
          />
          <ActivityIcon
            active={activeTab === 'search'}
            onClick={() => onChangeTab('search')}
            title="Lupa — Pesquisa Rápida Web & Jurisprudência (STF/STJ/TST/TRTs/TJs)"
            accent="cyan"
            icon={<Search className="w-5 h-5" />}
          />
          <ActivityIcon
            active={activeTab === 'attachments'}
            onClick={() => onChangeTab('attachments')}
            title="Cubo — Documentos, Atas e Fotos para Anexar (OCR)"
            accent="lime"
            icon={<Box className="w-5 h-5" />}
          />
          <ActivityIcon
            active={activeTab === 'agents'}
            onClick={() => onChangeTab('agents')}
            title="10 Subagentes Jurídicos Autônomos"
            icon={<Bot className="w-5 h-5" />}
          />
        </div>

        <div className="flex flex-col items-center gap-2">
          <button
            onClick={onOpenCredits}
            title="Créditos e Autoria do Ted JUS"
            className="w-9 h-9 rounded-md flex items-center justify-center text-[#8B949E] hover:text-[#00E5FF] hover:bg-[#121418] cursor-pointer"
          >
            <Award className="w-4 h-4" />
          </button>
          <button
            onClick={onOpenSettings}
            title="Configurar Chaves API Multi-LLM e Perfis"
            className="w-9 h-9 rounded-md flex items-center justify-center text-[#8B949E] hover:text-[#E6EDF3] hover:bg-[#121418] cursor-pointer"
          >
            <Scale className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Expandable Sidebar Panel */}
      <div className="w-[300px] bg-[#121418] flex flex-col h-full overflow-hidden">
        {activeTab === 'explorer' && (
          <div className="flex flex-col h-full overflow-hidden">
            <div className="px-3 py-2.5 border-b border-[#22262E] flex items-center justify-between">
              <span className="text-[11px] font-mono-tabular uppercase tracking-wider text-[#8B949E]">
                EXPLORER &amp; WORKSPACES
              </span>
              <button
                onClick={() => setShowNewWs(!showNewWs)}
                title="Novo Workspace (<area>-matter-workspace)"
                className="p-1 rounded hover:bg-[#1B2028] text-[#00E5FF] cursor-pointer"
              >
                <FolderPlus className="w-3.5 h-3.5" />
              </button>
            </div>

            {showNewWs && (
              <form onSubmit={handleCreateWsSubmit} className="p-2.5 bg-[#0A0B0D] border-b border-[#22262E] space-y-2 text-xs">
                <input
                  value={newWsName}
                  onChange={(e) => setNewWsName(e.target.value)}
                  placeholder="Nome do caso / cliente..."
                  className="w-full bg-[#121418] border border-[#22262E] rounded px-2 py-1 text-xs text-white focus:outline-none focus:border-[#00E5FF]"
                />
                <select
                  value={newWsArea}
                  onChange={(e) => setNewWsArea(e.target.value)}
                  className="w-full bg-[#121418] border border-[#22262E] rounded px-2 py-1 text-xs text-white"
                >
                  {Object.entries(areas).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v.name} ({k})
                    </option>
                  ))}
                </select>
                <div className="grid grid-cols-2 gap-1.5">
                  <input
                    value={newWsCase}
                    onChange={(e) => setNewWsCase(e.target.value)}
                    placeholder="Nº Processo"
                    className="bg-[#121418] border border-[#22262E] rounded px-2 py-1 text-xs text-white"
                  />
                  <input
                    value={newWsCourt}
                    onChange={(e) => setNewWsCourt(e.target.value)}
                    placeholder="Tribunal/Órgão"
                    className="bg-[#121418] border border-[#22262E] rounded px-2 py-1 text-xs text-white"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full py-1 rounded bg-[#00E5FF] text-[#0A0B0D] font-semibold text-xs cursor-pointer"
                >
                  Criar Workspace
                </button>
              </form>
            )}

            <div className="flex-1 overflow-y-auto px-2 py-2 space-y-3">
              {/* Workspaces */}
              <div>
                <div className="px-1.5 text-[10px] font-mono-tabular uppercase text-[#8B949E] mb-1">
                  Matter Workspaces ({workspaces.length})
                </div>
                <div className="space-y-1">
                  {workspaces.map((ws) => {
                    const selected = ws.id === activeWorkspaceId;
                    return (
                      <button
                        key={ws.id}
                        onClick={() => onSelectWorkspace(ws.id)}
                        className={`w-full text-left px-2 py-1.5 rounded-md border text-xs transition-colors cursor-pointer ${selected
                          ? 'bg-[#0A0B0D] border-[#00E5FF]/45 text-[#E6EDF3]'
                          : 'border-transparent hover:bg-[#171A20] text-[#9CA3AF]'
                          }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-medium truncate">{ws.name}</span>
                          <span className="text-[9px] font-mono-tabular text-[#D4FF00] ml-1 shrink-0">
                            {ws.status}
                          </span>
                        </div>
                        <div className="text-[10px] text-[#8B949E] font-mono-tabular truncate">
                          {ws.caseNumber}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Active Workspace Documents */}
              <div>
                <div className="px-1.5 flex items-center justify-between text-[10px] font-mono-tabular uppercase text-[#8B949E] mb-1">
                  <span>Documentos do Caso ({documents.length})</span>
                  <button
                    onClick={() => onChangeTab('attachments')}
                    className="text-[#00E5FF] hover:underline flex items-center gap-0.5 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" /> Anexar
                  </button>
                </div>
                <div className="space-y-0.5">
                  {documents.map((doc) => {
                    const startFolio = docStartFolio.get(doc.id) || 1;
                    const pageTotal = docPageCount.get(doc.id) || 1;
                    const isOpen = !openDocumentIds || openDocumentIds.includes(doc.id);
                    return (
                      <div
                        key={doc.id}
                        onClick={() => onSelectDocument(doc.id)}
                        className={`w-full text-left px-2 py-1.5 rounded flex items-center gap-1.5 text-xs cursor-pointer ${
                          doc.id === activeDocumentId
                            ? 'bg-[#1B2028] text-[#00E5FF]'
                            : 'text-[#C9D1D9] hover:bg-[#171A20]'
                        }`}
                      >
                        <FileText className="w-3.5 h-3.5 shrink-0" />
                        <span className="text-[10px] font-mono-tabular text-[#D4FF00] shrink-0">
                          Fl.{startFolio}
                        </span>
                        <span className="truncate flex-1">{doc.title}</span>
                        <span className="text-[9px] font-mono-tabular text-[#8B949E] shrink-0">
                          {pageTotal}p
                        </span>
                        {doc.riskAnalysis?.some((r) => r.level === 'RED') && (
                          <span className="w-1.5 h-1.5 rounded-full bg-red-400 shrink-0" />
                        )}
                        {isOpen && onCloseDocument && (
                          <RedStarCloseButton
                            size="xs"
                            title={`Fechar janela ${doc.title} (X)`}
                            onClick={(e) => {
                              e.stopPropagation();
                              onCloseDocument(doc.id);
                            }}
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* 158 Skills Catalog */}
              <div>
                <div className="px-1.5 text-[10px] font-mono-tabular uppercase text-[#8B949E] mb-1">
                  Catálogo Jurídico ({skills.length} Skills)
                </div>
                <input
                  value={skillQuery}
                  onChange={(e) => setSkillQuery(e.target.value)}
                  placeholder="Filtrar /skill (ex: review, dpa, brief)..."
                  className="w-full bg-[#0A0B0D] border border-[#22262E] rounded px-2 py-1 text-[11px] text-[#E6EDF3] mb-1.5 focus:outline-none focus:border-[#00E5FF]"
                />
                <div className="space-y-1">
                  {[...skillsByArea.entries()].map(([areaKey, list]) => {
                    const isOpen = Boolean(skillQuery.trim()) || expandedArea === areaKey;
                    const meta = areas[areaKey];
                    return (
                      <div key={areaKey} className="border border-[#22262E]/70 rounded bg-[#0A0B0D]/60">
                        <button
                          onClick={() => setExpandedArea(isOpen && !skillQuery ? '' : areaKey)}
                          className="w-full px-2 py-1.5 flex items-center justify-between text-[11px] text-[#E6EDF3] hover:bg-[#171A20] cursor-pointer"
                        >
                          <span className="flex items-center gap-1.5 truncate">
                            {isOpen ? (
                              <ChevronDown className="w-3 h-3 text-[#00E5FF]" />
                            ) : (
                              <ChevronRight className="w-3 h-3 text-[#8B949E]" />
                            )}
                            <span className="truncate font-medium">{meta?.name || areaKey}</span>
                          </span>
                          <span className="font-mono-tabular text-[10px] text-[#8B949E]">{list.length}</span>
                        </button>
                        {isOpen && (
                          <div className="px-1 pb-1 space-y-0.5 border-t border-[#22262E]/60">
                            {list.map((s) => (
                              <button
                                key={s.id}
                                onClick={() => onInvokeSkill(s)}
                                title={s.description}
                                className="w-full text-left px-2 py-1 rounded text-[11px] text-[#9CA3AF] hover:text-[#00E5FF] hover:bg-[#171A20] flex items-center justify-between gap-1 cursor-pointer"
                              >
                                <span className="font-mono-tabular truncate">/{s.id}</span>
                                <Sparkles className="w-2.5 h-2.5 opacity-60 shrink-0" />
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Bottom Outline & Timeline (Reference 1 bottom-left) */}
            <div className="border-t border-[#22262E] bg-[#0A0B0D] px-2.5 py-2 space-y-1.5 max-h-[155px] overflow-y-auto">
              <div className="flex items-center gap-1.5 text-[10px] font-mono-tabular uppercase text-[#8B949E]">
                <ListTree className="w-3 h-3 text-[#00E5FF]" /> Outline ({headings.length})
              </div>
              {headings.slice(0, 4).map((h, i) => (
                <div key={i} className="text-[11px] text-[#9CA3AF] truncate pl-2 border-l border-[#22262E]">
                  {h}
                </div>
              ))}
              <div className="flex items-center gap-1.5 text-[10px] font-mono-tabular uppercase text-[#8B949E] pt-1">
                <Clock className="w-3 h-3 text-[#D4FF00]" /> Timeline ({chronology.length})
              </div>
              {chronology.slice(0, 3).map((ev) => (
                <div key={ev.id} className="text-[10px] text-[#9CA3AF] truncate pl-2 border-l border-[#D4FF00]/40">
                  <span className="font-mono-tabular text-[#D4FF00]">{ev.eventDate}</span> — {ev.title}
                </div>
              ))}
            </div>
          </div>
        )}

        {activeTab === 'search' && (
          <div className="flex flex-col h-full overflow-hidden">
            <div className="px-3 py-2.5 border-b border-[#22262E]">
              <div className="text-[11px] font-mono-tabular uppercase tracking-wider text-[#00E5FF]">
                LUPA • PESQUISA WEB &amp; JURISPRUDÊNCIA
              </div>
              <form onSubmit={handleJurSearch} className="mt-2 space-y-2">
                <div className="flex gap-1.5">
                  <input
                    value={jurQuery}
                    onChange={(e) => setJurQuery(e.target.value)}
                    placeholder="Súmula, tema, processo, lei..."
                    className="flex-1 bg-[#0A0B0D] border border-[#22262E] rounded px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#00E5FF]"
                  />
                  <button
                    type="submit"
                    disabled={searchingJur}
                    className="px-2.5 py-1.5 rounded bg-[#00E5FF] text-[#0A0B0D] text-xs font-semibold cursor-pointer"
                  >
                    {searchingJur ? '...' : 'Buscar'}
                  </button>
                </div>
                <div className="flex flex-wrap gap-1">
                  {TRIBUNALS.map((t) => (
                    <button
                      type="button"
                      key={t}
                      onClick={() => setTribunal(t)}
                      className={`px-1.5 py-0.5 rounded text-[10px] font-mono-tabular border cursor-pointer ${tribunal === t
                        ? 'bg-[#00E5FF]/15 text-[#00E5FF] border-[#00E5FF]/50'
                        : 'bg-[#0A0B0D] text-[#8B949E] border-[#22262E]'
                        }`}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </form>
            </div>

            <div className="flex-1 overflow-y-auto p-2.5 space-y-2.5">
              {jurResults.length === 0 && (
                <div className="text-xs text-[#8B949E] p-3 border border-dashed border-[#22262E] rounded-lg leading-relaxed">
                  Consulte precedentes em tempo real no LexML Brasil, STF, STJ, TST, TRTs, TJs, Planalto ou USPTO e insira ementas verificáveis com 1 clique na petição ativa.
                </div>
              )}
              {jurResults.map((cit) => (
                <div key={cit.id} className="bg-[#0A0B0D] border border-[#22262E] rounded-lg p-2.5 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="px-1.5 py-0.5 rounded bg-[#00E5FF]/10 border border-[#00E5FF]/30 text-[#00E5FF] text-[10px] font-mono-tabular">
                      {cit.tribunal}
                    </span>
                    <span className="text-[10px] font-mono-tabular text-[#D4FF00] truncate">{cit.processNumber}</span>
                  </div>
                  <div className="text-xs font-medium text-[#E6EDF3] leading-snug">{cit.title}</div>
                  <p className="text-[11px] text-[#9CA3AF] line-clamp-3 leading-relaxed">{cit.ementa}</p>
                  <div className="flex items-center justify-between pt-1">
                    <button
                      onClick={() => window.tedJusAPI?.window.openExternal(cit.url)}
                      className="text-[10px] text-[#8B949E] hover:text-[#00E5FF] flex items-center gap-1 cursor-pointer"
                    >
                      <ExternalLink className="w-3 h-3" /> Fonte
                    </button>
                    <button
                      onClick={() => onInsertCitation(cit)}
                      className="px-2 py-1 rounded bg-[#D4FF00] text-[#0A0B0D] text-[10px] font-semibold cursor-pointer hover:bg-[#c5ee00]"
                    >
                      Inserir Citação (1 Clique)
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {activeTab === 'attachments' && (
          <div className="flex flex-col h-full overflow-hidden">
            <div className="px-3 py-2.5 border-b border-[#22262E] flex items-center justify-between gap-2">
              <div className="text-[11px] font-mono-tabular uppercase tracking-wider text-[#D4FF00]">
                PASTA VIRTUAL &amp; OCR
              </div>
              {onOpenVirtualFolder && (
                <button
                  type="button"
                  onClick={onOpenVirtualFolder}
                  className="px-2 py-0.5 rounded bg-[#00E5FF]/15 border border-[#00E5FF]/40 text-[10px] text-[#00E5FF] font-semibold cursor-pointer"
                >
                  Abrir Painel IA
                </button>
              )}
            </div>

            <div className="p-2.5 space-y-2.5 flex-1 overflow-y-auto">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  if (e.dataTransfer.files?.length) {
                    onDropFiles(e.dataTransfer.files);
                  }
                }}
                onClick={onAttachFiles}
                className={`border border-dashed rounded-lg p-3.5 text-center cursor-pointer transition-colors ${dragOver
                  ? 'border-[#D4FF00] bg-[#D4FF00]/10'
                  : 'border-[#22262E] bg-[#0A0B0D] hover:border-[#00E5FF]/50'
                  }`}
              >
                <Upload className="w-5 h-5 text-[#00E5FF] mx-auto mb-1.5" />
                <div className="text-xs font-medium text-[#E6EDF3]">
                  Arraste PDFs, DOCX, Fotos ou Atas
                </div>
                <div className="text-[10px] text-[#8B949E] mt-0.5">
                  OCR automático (Tesseract por+eng) + miniaturas
                </div>
              </div>

              {ocrProgressText && (
                <div className="p-2 rounded bg-[#00E5FF]/10 border border-[#00E5FF]/30 text-[11px] text-[#00E5FF] font-mono-tabular">
                  {ocrProgressText}
                </div>
              )}

              {ocrErrorText && (
                <div className="p-2.5 rounded bg-red-500/10 border border-red-500/40 text-[11px] text-red-300 leading-snug">
                  <strong className="block text-red-200 mb-0.5">Erro ao processar anexo/OCR:</strong>
                  {ocrErrorText}
                </div>
              )}

              <div className="space-y-1.5">
                <div className="text-[10px] font-mono-tabular uppercase text-[#8B949E]">
                  Anexos do Caso ({documents.length})
                </div>
                {documents.map((doc) => {
                  const startFolio = docStartFolio.get(doc.id) || 1;
                  const pageTotal = docPageCount.get(doc.id) || 1;
                  const endFolio = startFolio + pageTotal - 1;
                  const isOpen = !openDocumentIds || openDocumentIds.includes(doc.id);
                  return (
                    <div
                      key={doc.id}
                      className={`bg-[#0A0B0D] border rounded p-2 text-xs space-y-1.5 ${
                        doc.id === activeDocumentId ? 'border-[#00E5FF]/50' : 'border-[#22262E]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <button
                          type="button"
                          onClick={() => onSelectDocument(doc.id)}
                          className="flex-1 min-w-0 text-left flex items-center justify-between gap-1 cursor-pointer hover:text-[#00E5FF]"
                        >
                          <span className="font-medium truncate">{doc.title}</span>
                          <span className="text-[10px] font-mono-tabular text-[#8B949E] shrink-0">
                            Fl.{startFolio}{endFolio > startFolio ? `-${endFolio}` : ''} ({pageTotal}p)
                          </span>
                        </button>
                        {onCloseDocument && isOpen && (
                          <RedStarCloseButton
                            size="xs"
                            title={`Fechar janela de ${doc.title} (X)`}
                            onClick={(e) => {
                              e.stopPropagation();
                              onCloseDocument(doc.id);
                            }}
                          />
                        )}
                      </div>
                      <div className="flex flex-col gap-1">
                        {doc.thumbnails && doc.thumbnails.length > 0 && (
                          <button
                            onClick={() => onAnalyzeImageForDoc(doc.id)}
                            className="w-full py-1 rounded bg-[#00E5FF]/15 hover:bg-[#00E5FF]/25 border border-[#00E5FF]/40 text-[10px] text-[#00E5FF] font-semibold cursor-pointer"
                          >
                            Analisar Imagem com IA (Visão + OCR)
                          </button>
                        )}
                        <button
                          onClick={() => onRunPipelineForDoc(doc.id)}
                          className="w-full py-1 rounded bg-[#121418] hover:bg-[#1B2028] border border-[#00E5FF]/30 text-[10px] text-[#D4FF00] font-medium cursor-pointer"
                        >
                          Pipeline Completo (OCR → Fatos → Petição)
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* SAJ Digital Process Thumbnails Tree (Fl. 1, Fl. 2...) */}
              {folios.length > 0 && (
                <div className="space-y-1.5 pt-1 border-t border-[#22262E]">
                  <div className="flex items-center justify-between text-[10px] font-mono-tabular uppercase text-[#8B949E]">
                    <span>Pasta Digital SAJ ({filteredFolios.length} fls.)</span>
                  </div>
                  <input
                    value={folioFilter}
                    onChange={(e) => setFolioFilter(e.target.value)}
                    placeholder="Filtrar Fl. 1, PG2 ou peça..."
                    className="w-full bg-[#0A0B0D] border border-[#22262E] rounded px-2 py-1 text-[10px] text-[#E6EDF3] focus:outline-none focus:border-[#00E5FF]"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    {filteredFolios.map((fl) => {
                      const isDocActive = fl.docId === activeDocumentId;
                      return (
                        <button
                          key={fl.id}
                          onClick={() => onSelectDocument(fl.docId, fl.pageNumber)}
                          title={fl.label}
                          className={`bg-[#0A0B0D] border rounded p-1 text-left cursor-pointer transition-colors ${
                            isDocActive
                              ? 'border-[#00E5FF]/60 hover:border-[#00E5FF]'
                              : 'border-[#22262E] hover:border-[#00E5FF]/50'
                          }`}
                        >
                          {fl.thumbnailUrl ? (
                            <img
                              src={fl.thumbnailUrl}
                              alt={fl.label}
                              className="w-full h-24 object-cover rounded-sm bg-white"
                            />
                          ) : (
                            <div className="w-full h-24 rounded-sm bg-[#121418] border border-[#22262E] p-1 overflow-hidden space-y-0.5">
                              {fl.previewLines.slice(0, 9).map((line, i) => (
                                <div
                                  key={i}
                                  className="text-[4.5px] leading-[1.3] text-[#CBD5E1]/80 truncate font-mono-tabular"
                                >
                                  {line}
                                </div>
                              ))}
                            </div>
                          )}
                          <div className="text-[10px] font-mono-tabular text-[#D4FF00] mt-1 truncate">
                            Fl. {fl.folioNumber} • {fl.shortCode}
                          </div>
                          <div className="text-[9px] text-[#8B949E] truncate">{fl.docTitle}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'agents' && (
          <div className="flex flex-col h-full overflow-hidden">
            <div className="px-3 py-2.5 border-b border-[#22262E]">
              <div className="text-[11px] font-mono-tabular uppercase tracking-wider text-[#00E5FF]">
                10 SUBAGENTES AUTÔNOMOS
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-2.5 space-y-2">
              {agents.map((ag) => (
                <div key={ag.id} className="bg-[#0A0B0D] border border-[#22262E] rounded-md p-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-mono-tabular font-semibold text-[#D4FF00]">@{ag.id}</span>
                    <span className="text-[9px] text-[#8B949E]">{ag.areaLabel}</span>
                  </div>
                  <p className="text-[11px] text-[#9CA3AF] mt-1 line-clamp-2">{ag.description}</p>
                  <button
                    onClick={() => onInvokeAgent(ag.id)}
                    className="mt-2 w-full py-1 rounded bg-[#121418] hover:bg-[#1A2029] border border-[#22262E] text-[11px] text-[#00E5FF] cursor-pointer"
                  >
                    Acionar @{ag.id}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
};

const ActivityIcon: React.FC<{
  active: boolean;
  onClick: () => void;
  title: string;
  icon: React.ReactNode;
  accent?: 'cyan' | 'lime';
}> = ({ active, onClick, title, icon, accent = 'cyan' }) => {
  const activeBorder =
    accent === 'lime'
      ? 'border-l-2 border-[#D4FF00] text-[#D4FF00] bg-[#121418]'
      : 'border-l-2 border-[#00E5FF] text-[#00E5FF] bg-[#121418]';

  return (
    <button
      onClick={onClick}
      title={title}
      className={`w-10 h-10 rounded-r-md flex items-center justify-center transition-colors cursor-pointer ${active ? activeBorder : 'text-[#8B949E] hover:text-[#E6EDF3] hover:bg-[#121418]'
        }`}
    >
      {icon}
    </button>
  );
};
