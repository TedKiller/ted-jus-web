import React, { useEffect, useMemo, useRef, useState } from 'react';
import DOMPurify from 'dompurify';
import { marked } from 'marked';
import {
  AlertOctagon,
  AlertTriangle,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Download,
  Eye,
  FileCheck2,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Layers,
  PenLine,
  Presentation,
  Printer,
  Save,
  ShieldAlert,
  Sparkles,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  ChronologyEvent,
  ClauseFinding,
  CrossAnalysisType,
  JurisprudenceResult,
  LegalDocument,
  PipelineProgress,
  VirtualFolderCategory,
  Workspace,
} from '../types/legal';
import { buildProcessFolios } from '../utils/sajPagination';
import { RedStarCloseButton } from './RedStarCloseButton';
import { VirtualFolderPanel } from './VirtualFolderPanel';
import {
  DEFAULT_WORD_STYLE,
  type WordDocStyle,
  type WordFormatAction,
  WordFormattingRibbon,
} from './WordFormattingRibbon';

export type CentralSubView = 'editor' | 'vdr' | 'playbook' | 'ocr' | 'chronology';

function renderSanitizedLegalHtml(markdownText: string): string {
  const html = marked.parse(markdownText || '', { async: false }) as string;
  return DOMPurify.sanitize(html, {
    ADD_TAGS: ['u', 'sub', 'sup', 'mark', 'span', 'div'],
    ADD_ATTR: ['style', 'align'],
  });
}

function transformTextWithAction(text: string, action: WordFormatAction, value?: string): string {
  switch (action) {
    case 'bold':
      return text.startsWith('**') && text.endsWith('**') ? text.slice(2, -2) : `**${text}**`;
    case 'italic':
      return text.startsWith('*') && text.endsWith('*') && !text.startsWith('**')
        ? text.slice(1, -1)
        : `*${text}*`;
    case 'underline':
      return text.startsWith('<u>') && text.endsWith('</u>') ? text.slice(3, -4) : `<u>${text}</u>`;
    case 'strikethrough':
      return text.startsWith('~~') && text.endsWith('~~') ? text.slice(2, -2) : `~~${text}~~`;
    case 'subscript':
      return text.startsWith('<sub>') && text.endsWith('</sub>') ? text.slice(5, -6) : `<sub>${text}</sub>`;
    case 'superscript':
      return text.startsWith('<sup>') && text.endsWith('</sup>') ? text.slice(5, -6) : `<sup>${text}</sup>`;
    case 'effect':
      return `> **${text}**`;
    case 'highlight': {
      const bg = value || '#FEF08A';
      return `<mark style="background-color: ${bg}; color: #0A0B0D; padding: 0 3px; border-radius: 2px;">${text}</mark>`;
    }
    case 'color': {
      const col = value || '#EF4444';
      return `<span style="color: ${col};">${text}</span>`;
    }
    case 'clear':
      return text
        .replace(/<\/?(u|sub|sup|mark|span)[^>]*>/gi, '')
        .replace(/\*\*(.*?)\*\*/g, '$1')
        .replace(/\*(.*?)\*/g, '$1')
        .replace(/~~(.*?)~~/g, '$1');
    case 'case-upper':
      return text.toUpperCase();
    case 'case-lower':
      return text.toLowerCase();
    case 'case-sentence':
      return text.charAt(0).toUpperCase() + text.slice(1).toLowerCase();
    case 'case-title':
      return text.replace(/\S+/g, (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());
    case 'bullet':
      return text
        .split('\n')
        .map((l) => (l.trim() ? `- ${l.replace(/^[-*]\s+/, '')}` : l))
        .join('\n');
    case 'numbered':
      return text
        .split('\n')
        .map((l, idx) => (l.trim() ? `${idx + 1}. ${l.replace(/^\d+\.\s+/, '')}` : l))
        .join('\n');
    case 'multilevel':
      return text
        .split('\n')
        .map((l, idx) => (l.trim() ? `1.${idx + 1}. ${l.replace(/^(\d+(\.\d+)*\.|[a-z]\))\s+/i, '')}` : l))
        .join('\n');
    case 'indent-increase':
      return text
        .split('\n')
        .map((l) => (l.trim() ? `> ${l}` : l))
        .join('\n');
    case 'indent-decrease':
      return text
        .split('\n')
        .map((l) => l.replace(/^>\s?/, ''))
        .join('\n');
  }
}

interface CentralWorkspaceProps {
  workspace?: Workspace;
  documents: LegalDocument[];
  allDocuments?: LegalDocument[];
  activeDocument?: LegalDocument;
  requestedPage?: { docId: string; page: number; seq: number } | null;
  onSelectDocument: (id: string, page?: number) => void;
  onCloseDocumentTab?: (id: string) => void;
  onUpdateDocumentContent: (docId: string, markdown: string) => void;
  onCreateBlankPetition: () => void;
  onAnalyzePlaybook: (docId: string) => void;
  onAnalyzeImage: (docId: string) => void;
  imageBusy: boolean;
  imageErrorText: string | null;
  onExtractChronology: (docId: string) => void;
  onExport: (format: 'docx' | 'pdf' | 'xlsx' | 'pptx') => void;
  onFocusAssistant: () => void;
  onRunBriefDrafter: () => void;
  onRunPipeline: () => void;
  chronology: ChronologyEvent[];
  savedCitations: JurisprudenceResult[];
  pipelineProgress: PipelineProgress | null;
  chatBusy?: boolean;
  ocrProgressText?: string | null;
  ocrErrorText?: string | null;
  requestedSubView?: { view: CentralSubView; seq: number } | null;
  onAttachFiles?: () => void;
  onDropFiles?: (files: FileList) => void;
  onRenameDocument?: (id: string, title: string, category?: VirtualFolderCategory) => Promise<void>;
  onDeleteDocument?: (id: string) => Promise<void>;
  onRunCrossAnalysis?: (docIds: string[], analysisType: CrossAnalysisType) => void;
}

export const CentralWorkspace: React.FC<CentralWorkspaceProps> = ({
  workspace,
  documents,
  allDocuments,
  activeDocument,
  requestedPage,
  onSelectDocument,
  onCloseDocumentTab,
  onUpdateDocumentContent,
  onCreateBlankPetition,
  onAnalyzePlaybook,
  onAnalyzeImage,
  imageBusy,
  imageErrorText,
  onExtractChronology,
  onExport,
  onFocusAssistant,
  onRunBriefDrafter,
  onRunPipeline,
  chronology,
  savedCitations,
  pipelineProgress,
  chatBusy = false,
  ocrProgressText = null,
  ocrErrorText = null,
  requestedSubView,
  onAttachFiles,
  onDropFiles,
  onRenameDocument,
  onDeleteDocument,
  onRunCrossAnalysis,
}) => {
  const [subView, setSubView] = useState<CentralSubView>('editor');
  const [viewerMode, setViewerMode] = useState<'read' | 'edit'>('read');
  const [editorLayout, setEditorLayout] = useState<'split' | 'write' | 'preview'>('split');
  const [scrollMode, setScrollMode] = useState<'continuous' | 'single'>('continuous');
  const [zoom, setZoom] = useState<number>(100);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [thumbFilter, setThumbFilter] = useState('');
  const [showReopenMenu, setShowReopenMenu] = useState(false);
  const [showPlaybookShortcut, setShowPlaybookShortcut] = useState(true);
  const [showDrafterShortcut, setShowDrafterShortcut] = useState(true);
  const [draftContent, setDraftContent] = useState<string>('');
  const [dirty, setDirty] = useState(false);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);
  const [wordStyle, setWordStyle] = useState<WordDocStyle>(DEFAULT_WORD_STYLE);
  const [activeFormats, setActiveFormats] = useState<string[]>([]);

  const pageRefs = useRef<Record<number, HTMLDivElement | null>>({});
  const thumbRefs = useRef<Record<number, HTMLButtonElement | null>>({});
  const editorTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const feedbackTimerRef = useRef<number | null>(null);

  const triggerFeedback = (msg: string) => {
    setActionFeedback(msg);
    if (feedbackTimerRef.current) {
      window.clearTimeout(feedbackTimerRef.current);
    }
    feedbackTimerRef.current = window.setTimeout(() => {
      setActionFeedback(null);
    }, 2600);
  };

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current) window.clearTimeout(feedbackTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (requestedSubView) {
      setSubView(requestedSubView.view);
    }
  }, [requestedSubView]);

  useEffect(() => {
    setDraftContent(activeDocument?.contentMarkdown || activeDocument?.ocrText || '');
    setDirty(false);
  }, [activeDocument?.id, activeDocument?.contentMarkdown, activeDocument?.ocrText]);

  const catalogDocs = allDocuments || documents;
  const effectiveCatalogDocs = useMemo(() => {
    if (!activeDocument) return catalogDocs;
    return catalogDocs.map((d) =>
      d.id === activeDocument.id ? { ...d, contentMarkdown: draftContent } : d
    );
  }, [catalogDocs, activeDocument, draftContent]);

  const closedDocuments = useMemo(
    () => catalogDocs.filter((d) => !documents.some((openDoc) => openDoc.id === d.id)),
    [catalogDocs, documents]
  );

  const { folios } = useMemo(() => buildProcessFolios(effectiveCatalogDocs), [effectiveCatalogDocs]);

  const docPages = useMemo(() => {
    if (!activeDocument) return [];
    const matched = folios.filter((f) => f.docId === activeDocument.id);
    if (matched.length > 0) return matched;
    return buildProcessFolios([{ ...activeDocument, contentMarkdown: draftContent }]).folios;
  }, [folios, activeDocument, draftContent]);

  const renderedPagesHtml = useMemo(
    () => docPages.map((pg) => renderSanitizedLegalHtml(pg.contentMarkdown)),
    [docPages]
  );

  const renderedFullHtml = useMemo(() => renderSanitizedLegalHtml(draftContent), [draftContent]);

  const filteredThumbPages = useMemo(() => {
    const q = thumbFilter.trim().toLowerCase();
    if (!q) return docPages;
    return docPages.filter(
      (p) =>
        p.shortCode.toLowerCase().includes(q) ||
        `fl. ${p.folioNumber}`.includes(q) ||
        String(p.pageNumber) === q ||
        p.contentMarkdown.toLowerCase().includes(q)
    );
  }, [docPages, thumbFilter]);

  useEffect(() => {
    setCurrentPage(1);
    setThumbFilter('');
  }, [activeDocument?.id]);

  useEffect(() => {
    if (requestedPage && requestedPage.docId === activeDocument?.id) {
      const clamped = Math.max(1, Math.min(requestedPage.page, docPages.length || 1));
      setSubView('editor');
      setViewerMode('read');
      setCurrentPage(clamped);
      setTimeout(() => {
        pageRefs.current[clamped]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        thumbRefs.current[clamped]?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 40);
    }
  }, [requestedPage, activeDocument?.id, docPages.length]);

  const goToPage = (pageNum: number) => {
    if (docPages.length === 0) return;
    const clamped = Math.max(1, Math.min(pageNum, docPages.length));
    setCurrentPage(clamped);
    thumbRefs.current[clamped]?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    if (scrollMode === 'continuous' && viewerMode === 'read') {
      pageRefs.current[clamped]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleToggleEdit = () => {
    if (!activeDocument) return;
    setSubView('editor');
    setViewerMode((prev) => (prev === 'edit' ? 'read' : 'edit'));
  };

  const handleSaveDocument = () => {
    if (!activeDocument) return;
    onUpdateDocumentContent(activeDocument.id, draftContent);
    setDirty(false);
    triggerFeedback('Documento salvo no processo');
  };

  const handleCopyDocument = async () => {
    if (!activeDocument) return;
    const selection = window.getSelection()?.toString().trim();
    const textToCopy = selection || draftContent || activeDocument.contentMarkdown || activeDocument.ocrText || '';
    if (!textToCopy.trim()) {
      triggerFeedback('Documento vazio para cópia');
      return;
    }
    try {
      await navigator.clipboard.writeText(textToCopy);
      triggerFeedback(selection ? 'Trecho selecionado copiado' : 'Conteúdo completo copiado');
    } catch {
      const helper = document.createElement('textarea');
      helper.value = textToCopy;
      helper.style.position = 'fixed';
      helper.style.opacity = '0';
      document.body.appendChild(helper);
      helper.select();
      document.execCommand('copy');
      document.body.removeChild(helper);
      triggerFeedback(selection ? 'Trecho selecionado copiado' : 'Conteúdo completo copiado');
    }
  };

  const handlePrintDocument = () => {
    if (!activeDocument) return;
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);

    const printDoc = iframe.contentDocument || iframe.contentWindow?.document;
    if (!printDoc || !iframe.contentWindow) {
      document.body.removeChild(iframe);
      window.print();
      return;
    }

    const bodyHtml = renderedFullHtml || '<p>(Documento sem conteúdo textual)</p>';
    const courtHeader = workspace?.court || 'PODER JUDICIÁRIO';
    const caseHeader = workspace?.caseNumber || '';
    printDoc.open();
    printDoc.write(`<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <title>${activeDocument.title}</title>
  <style>
    @page { size: A4; margin: 18mm 20mm; }
    body {
      font-family: ${wordStyle.fontFamily};
      color: #111827;
      font-size: ${wordStyle.fontSizePt}pt;
      line-height: ${wordStyle.lineHeight};
      text-align: ${wordStyle.textAlign};
      margin: 0;
      padding-left: ${wordStyle.indentLevel * 1.25}cm;
    }
    .meta { border-bottom: 1px solid #d1d5db; padding-bottom: 8px; margin-bottom: 18px; font-size: 9.5pt; color: #4b5563; display: flex; justify-content: space-between; text-align: left; }
    h1, h2, h3 { color: #0f172a; margin-top: 14pt; margin-bottom: 6pt; }
    p { margin: 0 0 8pt; }
    blockquote { border-left: 3px solid #9ca3af; padding-left: 10pt; margin: 10pt 0; color: #374151; }
  </style>
</head>
<body>
  <div class="meta">
    <span><strong>${courtHeader}</strong> — ${activeDocument.title}</span>
    <span>${caseHeader}</span>
  </div>
  ${bodyHtml}
</body>
</html>`);
    printDoc.close();

    const cleanup = () => {
      if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
    };
    iframe.contentWindow.focus();
    iframe.contentWindow.onafterprint = cleanup;
    iframe.contentWindow.print();
    window.setTimeout(cleanup, 4000);
    triggerFeedback('Janela de impressão acionada');
  };

  const handleWordStyleChange = (patch: Partial<WordDocStyle>) => {
    setWordStyle((prev) => ({ ...prev, ...patch }));
    if (patch.fontSizePt !== undefined) {
      triggerFeedback(`Fonte ajustada para ${patch.fontSizePt}pt`);
    } else if (patch.fontFamilyLabel) {
      triggerFeedback(`Fonte: ${patch.fontFamilyLabel}`);
    }
  };

  const handleApplyWordFormat = (action: WordFormatAction, value?: string) => {
    if (!activeDocument) return;

    if (['bold', 'italic', 'underline', 'strikethrough', 'subscript', 'superscript'].includes(action)) {
      setActiveFormats((prev) =>
        prev.includes(action) ? prev.filter((a) => a !== action) : [...prev, action]
      );
    }

    const ta = editorTextareaRef.current;
    if (ta && viewerMode === 'edit') {
      const start = ta.selectionStart ?? 0;
      const end = ta.selectionEnd ?? 0;
      const targetSlice = start !== end ? draftContent.slice(start, end) : 'Texto formatado';
      const replaced = transformTextWithAction(targetSlice, action, value);
      const next = draftContent.slice(0, start) + replaced + draftContent.slice(end);
      setDraftContent(next);
      setDirty(true);
      requestAnimationFrame(() => {
        ta.focus();
        ta.setSelectionRange(start, start + replaced.length);
      });
      triggerFeedback('Formatação aplicada');
      return;
    }

    const selectedReadText = window.getSelection()?.toString().trim();
    if (selectedReadText) {
      const idx = draftContent.indexOf(selectedReadText);
      if (idx !== -1) {
        const replaced = transformTextWithAction(selectedReadText, action, value);
        const next = draftContent.slice(0, idx) + replaced + draftContent.slice(idx + selectedReadText.length);
        setDraftContent(next);
        setDirty(true);
        triggerFeedback('Formatação aplicada ao trecho selecionado');
        return;
      }
    }

    if (action === 'clear') {
      setWordStyle(DEFAULT_WORD_STYLE);
      setActiveFormats([]);
      triggerFeedback('Formatação restaurada');
      return;
    }

    // Se nenhuma seleção ativa no modo leitura, aplica no primeiro parágrafo visível apenas se comando de recuo, senão orienta ou abre editor
    setViewerMode('edit');
    triggerFeedback('Selecione o trecho no editor para formatar ou digite com o estilo ativo');
  };

  const documentDynamicStyle: React.CSSProperties = {
    fontFamily: wordStyle.fontFamily,
    fontSize: `${Math.round(((wordStyle.fontSizePt * 1.333) * zoom) / 100)}px`,
    textAlign: wordStyle.textAlign,
    lineHeight: wordStyle.lineHeight,
    paddingLeft: wordStyle.indentLevel > 0 ? `${wordStyle.indentLevel * 1.25}rem` : undefined,
    color: wordStyle.textColor !== '#E6EDF3' ? wordStyle.textColor : undefined,
  };

  const activeSajPage = docPages[currentPage - 1] || docPages[0];
  const findings = activeDocument?.riskAnalysis || [];
  const redCount = findings.filter((f) => f.level === 'RED').length;
  const yellowCount = findings.filter((f) => f.level === 'YELLOW').length;
  const greenCount = findings.filter((f) => f.level === 'GREEN').length;

  const applyRedlineToDocument = (finding: ClauseFinding) => {
    if (!activeDocument) return;
    const base = draftContent || activeDocument.contentMarkdown || activeDocument.ocrText || '';
    const note = `\n\n> **[REDLINE APLICADO — ${finding.clauseTitle} (${finding.sectionRef})]**\n> ${finding.suggestedRedline}\n`;
    const nextText = base + note;
    setDraftContent(nextText);
    onUpdateDocumentContent(activeDocument.id, nextText);
    setSubView('editor');
    setViewerMode('edit');
  };

  return (
    <main className="flex-1 flex flex-col h-full bg-[#0A0B0D] min-w-0 overflow-hidden">
      {/* Document Tabs Bar (SAJ Windows + Windows 'X' Close) */}
      <div className="h-9 bg-[#121418] border-b border-[#22262E] flex items-center justify-between px-2">
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar relative">
          {documents.map((doc) => {
            const active = doc.id === activeDocument?.id;
            return (
              <div
                key={doc.id}
                onClick={() => onSelectDocument(doc.id)}
                role="tab"
                aria-selected={active}
                className={`pl-2.5 pr-1.5 py-1.5 rounded-t text-xs flex items-center gap-1.5 border-t-2 shrink-0 cursor-pointer transition-colors ${
                  active
                    ? 'bg-[#0A0B0D] text-[#E6EDF3] border-t-[#00E5FF] border-x border-x-[#22262E]'
                    : 'text-[#8B949E] border-t-transparent hover:text-[#E6EDF3] hover:bg-[#171A20]'
                }`}
              >
                <FileText className="w-3 h-3 text-[#00E5FF] shrink-0" />
                <span className="max-w-[165px] truncate">{doc.title}</span>
                {onCloseDocumentTab && (
                  <RedStarCloseButton
                    size="xs"
                    title={`Fechar aba ${doc.title} (X)`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onCloseDocumentTab(doc.id);
                    }}
                  />
                )}
              </div>
            );
          })}

          <button
            onClick={onCreateBlankPetition}
            title="Nova Petição / Minuta"
            className="px-2 py-1 text-[#8B949E] hover:text-[#D4FF00] cursor-pointer shrink-0"
          >
            <FilePlus2 className="w-3.5 h-3.5" />
          </button>

          {closedDocuments.length > 0 && (
            <div className="relative shrink-0">
              <button
                onClick={() => setShowReopenMenu((v) => !v)}
                className="px-2 py-0.5 rounded bg-[#0A0B0D] border border-[#22262E] hover:border-[#00E5FF]/50 text-[10px] font-mono-tabular text-[#00E5FF] flex items-center gap-1 cursor-pointer"
                title="Reabrir documentos fechados do processo"
              >
                <FolderOpen className="w-3 h-3" /> Abrir Peça ({closedDocuments.length})
              </button>
              {showReopenMenu && (
                <div className="absolute left-0 top-full mt-1 w-64 bg-[#121418] border border-[#22262E] rounded-lg shadow-2xl py-1 z-40">
                  {closedDocuments.map((d) => (
                    <button
                      key={d.id}
                      onClick={() => {
                        onSelectDocument(d.id);
                        setShowReopenMenu(false);
                      }}
                      className="w-full text-left px-3 py-1.5 text-[11px] text-[#E6EDF3] hover:bg-[#1A2029] flex items-center gap-2 cursor-pointer"
                    >
                      <FileText className="w-3 h-3 text-[#00E5FF] shrink-0" />
                      <span className="truncate">{d.title}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0 pl-2">
          <button
            onClick={() => onExport('docx')}
            disabled={!activeDocument}
            className="px-2 py-1 rounded bg-[#0A0B0D] hover:bg-[#1B2028] border border-[#22262E] text-[10px] font-mono-tabular text-[#00E5FF] flex items-center gap-1 cursor-pointer disabled:opacity-40"
            title="Exportar peça formatada em Word (.docx)"
          >
            <Download className="w-3 h-3" /> .DOCX
          </button>
          <button
            onClick={() => onExport('pdf')}
            disabled={!activeDocument}
            className="px-2 py-1 rounded bg-[#0A0B0D] hover:bg-[#1B2028] border border-[#22262E] text-[10px] font-mono-tabular text-[#D4FF00] flex items-center gap-1 cursor-pointer disabled:opacity-40"
            title="Exportar peça formatada em PDF A4"
          >
            <Download className="w-3 h-3" /> .PDF
          </button>
          <button
            onClick={() => onExport('xlsx')}
            disabled={!activeDocument}
            className="hidden xl:flex px-2 py-1 rounded bg-[#0A0B0D] hover:bg-[#1B2028] border border-[#22262E] text-[10px] font-mono-tabular text-[#E6EDF3] items-center gap-1 cursor-pointer disabled:opacity-40"
            title="Exportar Matriz de Riscos & Cronologia (.xlsx)"
          >
            <FileSpreadsheet className="w-3 h-3" /> .XLSX
          </button>
          <button
            onClick={() => onExport('pptx')}
            disabled={!activeDocument}
            className="hidden xl:flex px-2 py-1 rounded bg-[#0A0B0D] hover:bg-[#1B2028] border border-[#22262E] text-[10px] font-mono-tabular text-[#E6EDF3] items-center gap-1 cursor-pointer disabled:opacity-40"
            title="Exportar Briefing Executivo (.pptx)"
          >
            <Presentation className="w-3 h-3" /> .PPTX
          </button>
        </div>
      </div>

      {/* Sub-navigation + SAJ Reader Toolbar */}
      <div className="bg-[#0A0B0D] border-b border-[#22262E] px-3 py-1.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1 flex-wrap">
          <SubViewTab
            active={subView === 'editor'}
            onClick={() => setSubView('editor')}
            icon={<BookOpen className="w-3.5 h-3.5" />}
            label="Autos / Leitura SAJ"
          />
          <SubViewTab
            active={subView === 'vdr'}
            onClick={() => setSubView('vdr')}
            icon={<FolderOpen className="w-3.5 h-3.5" />}
            label={`Pasta Virtual IA (${catalogDocs.length})`}
            onClose={subView === 'vdr' ? () => setSubView('editor') : undefined}
          />
          <SubViewTab
            active={subView === 'playbook'}
            onClick={() => setSubView('playbook')}
            icon={<ShieldAlert className="w-3.5 h-3.5" />}
            label={`Playbook (${redCount}R / ${yellowCount}Y / ${greenCount}G)`}
            onClose={subView === 'playbook' ? () => setSubView('editor') : undefined}
          />
          <SubViewTab
            active={subView === 'ocr'}
            onClick={() => setSubView('ocr')}
            icon={<Eye className="w-3.5 h-3.5" />}
            label="Prova / OCR Original"
            onClose={subView === 'ocr' ? () => setSubView('editor') : undefined}
          />
          <SubViewTab
            active={subView === 'chronology'}
            onClick={() => setSubView('chronology')}
            icon={<Clock className="w-3.5 h-3.5" />}
            label={`Probatório & Cronologia (${chronology.length})`}
            onClose={subView === 'chronology' ? () => setSubView('editor') : undefined}
          />
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {subView === 'editor' && activeDocument && (
            <>
              {docPages.length > 0 && (
                <div className="flex items-center gap-1 bg-[#121418] border border-[#22262E] rounded px-1.5 py-0.5 text-[10px] font-mono-tabular">
                  <button
                    onClick={() => goToPage(currentPage - 1)}
                    disabled={currentPage <= 1}
                    title="Página anterior"
                    className="p-0.5 text-[#8B949E] hover:text-[#00E5FF] disabled:opacity-30 cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <span className="text-[#E6EDF3] px-1">
                    Página <strong className="text-[#00E5FF]">{currentPage}</strong> de {docPages.length}
                    {activeSajPage ? <span className="text-[#D4FF00]"> • Fl. {activeSajPage.folioNumber}</span> : null}
                  </span>
                  <button
                    onClick={() => goToPage(currentPage + 1)}
                    disabled={currentPage >= docPages.length}
                    title="Próxima página"
                    className="p-0.5 text-[#8B949E] hover:text-[#00E5FF] disabled:opacity-30 cursor-pointer"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {viewerMode === 'read' && (
                <div className="flex items-center bg-[#121418] border border-[#22262E] rounded px-1 py-0.5 text-[10px] font-mono-tabular">
                  <button
                    onClick={() => setZoom((z) => Math.max(75, z - 10))}
                    title="Reduzir zoom"
                    className="p-0.5 text-[#8B949E] hover:text-[#00E5FF] cursor-pointer"
                  >
                    <ZoomOut className="w-3 h-3" />
                  </button>
                  <span className="px-1.5 text-[#CBD5E1]">{zoom}%</span>
                  <button
                    onClick={() => setZoom((z) => Math.min(150, z + 10))}
                    title="Aumentar zoom"
                    className="p-0.5 text-[#8B949E] hover:text-[#00E5FF] cursor-pointer"
                  >
                    <ZoomIn className="w-3 h-3" />
                  </button>
                </div>
              )}

              {viewerMode === 'read' && (
                <button
                  onClick={() => setScrollMode((m) => (m === 'continuous' ? 'single' : 'continuous'))}
                  title="Alternar entre rolagem contínua ou página a página"
                  className="px-2 py-0.5 rounded bg-[#121418] border border-[#22262E] text-[10px] font-mono-tabular text-[#CBD5E1] hover:text-[#00E5FF] flex items-center gap-1 cursor-pointer"
                >
                  <Layers className="w-3 h-3 text-[#00E5FF]" />
                  {scrollMode === 'continuous' ? 'Contínuo' : 'Página a Página'}
                </button>
              )}

              {viewerMode === 'edit' && (
                <div className="flex items-center bg-[#121418] border border-[#22262E] rounded p-0.5 text-[10px]">
                  {(['split', 'write', 'preview'] as const).map((m) => (
                    <button
                      key={m}
                      onClick={() => setEditorLayout(m)}
                      className={`px-2 py-0.5 rounded capitalize cursor-pointer ${
                        editorLayout === m ? 'bg-[#1D222B] text-[#00E5FF]' : 'text-[#8B949E]'
                      }`}
                    >
                      {m === 'split' ? 'Dividido' : m === 'write' ? 'Markdown' : 'Peça'}
                    </button>
                  ))}
                  <RedStarCloseButton
                    size="xs"
                    title="Fechar editor e voltar para leitura SAJ (X)"
                    onClick={() => setViewerMode('read')}
                    className="ml-0.5"
                  />
                </div>
              )}
            </>
          )}

          {activeDocument && (
            <>
              {activeDocument.thumbnails.length > 0 && (
                <button
                  onClick={() => onAnalyzeImage(activeDocument.id)}
                  disabled={imageBusy}
                  className="px-2.5 py-1 rounded bg-[#00E5FF]/15 hover:bg-[#00E5FF]/25 border border-[#00E5FF]/40 text-[11px] text-[#00E5FF] font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  <Eye className="w-3 h-3" /> {imageBusy ? 'Analisando Imagem...' : 'Analisar Imagem com IA'}
                </button>
              )}

              {showPlaybookShortcut && (
                <div className="inline-flex items-center rounded bg-[#121418] border border-[#22262E] pr-1">
                  <button
                    onClick={() => onAnalyzePlaybook(activeDocument.id)}
                    className="px-2 py-1 text-[11px] text-[#D4FF00] hover:text-[#e5ff4d] flex items-center gap-1 cursor-pointer"
                  >
                    <FileCheck2 className="w-3 h-3" /> Auditar Playbook
                  </button>
                  <RedStarCloseButton
                    size="xs"
                    title="Fechar atalho Auditar Playbook (X)"
                    onClick={() => setShowPlaybookShortcut(false)}
                  />
                </div>
              )}

              {showDrafterShortcut && (
                <div className="inline-flex items-center rounded bg-[#00E5FF]/10 border border-[#00E5FF]/40 pr-1">
                  <button
                    onClick={onRunBriefDrafter}
                    className="px-2 py-1 text-[11px] text-[#00E5FF] hover:text-[#66f0ff] flex items-center gap-1 cursor-pointer"
                  >
                    <Sparkles className="w-3 h-3" /> /brief-section-drafter
                  </button>
                  <RedStarCloseButton
                    size="xs"
                    title="Fechar atalho /brief-section-drafter (X)"
                    onClick={() => setShowDrafterShortcut(false)}
                  />
                </div>
              )}

              {(!showPlaybookShortcut || !showDrafterShortcut) && (
                <button
                  onClick={() => {
                    setShowPlaybookShortcut(true);
                    setShowDrafterShortcut(true);
                  }}
                  title="Mostrar atalhos de IA"
                  className="px-1.5 py-0.5 rounded border border-[#22262E] text-[10px] text-[#8B949E] hover:text-[#00E5FF] cursor-pointer"
                >
                  + IA
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {imageErrorText && (
        <div className="bg-red-500/10 border-b border-red-500/40 px-4 py-2 text-xs text-red-300 flex items-center justify-between gap-3">
          <span>
            <strong className="text-red-200">Falha na Análise de Imagem por IA:</strong> {imageErrorText}
          </span>
        </div>
      )}

      {/* Pipeline Progress Banner */}
      {pipelineProgress && pipelineProgress.stage !== 'complete' && (
        <div className="bg-[#121418] border-b border-[#00E5FF]/40 px-4 py-2 flex items-center justify-between gap-4">
          <div className="text-xs text-[#00E5FF] font-mono-tabular flex items-center gap-2">
            <Sparkles className="w-3.5 h-3.5 animate-spin" />
            {pipelineProgress.message}
          </div>
          <div className="w-40 h-1.5 bg-[#0A0B0D] rounded-full overflow-hidden border border-[#22262E]">
            <div
              className="h-full bg-gradient-to-r from-[#00E5FF] to-[#D4FF00] transition-all duration-300"
              style={{ width: `${pipelineProgress.percent}%` }}
            />
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 overflow-hidden">
        {subView === 'vdr' ? (
          <VirtualFolderPanel
            documents={catalogDocs}
            activeDocumentId={activeDocument?.id}
            ocrProgressText={ocrProgressText}
            ocrErrorText={ocrErrorText}
            chatBusy={chatBusy}
            onAttachFiles={() => onAttachFiles?.()}
            onDropFiles={(files) => onDropFiles?.(files)}
            onSelectDocument={(id) => {
              onSelectDocument(id);
              setSubView('editor');
            }}
            onRenameDocument={async (id, title, cat) => {
              if (onRenameDocument) await onRenameDocument(id, title, cat);
            }}
            onDeleteDocument={async (id) => {
              if (onDeleteDocument) await onDeleteDocument(id);
            }}
            onRunCrossAnalysis={(docIds, analysisType) => {
              onRunCrossAnalysis?.(docIds, analysisType);
            }}
            onClose={() => setSubView('editor')}
          />
        ) : !activeDocument ? (
          <div className="h-full flex flex-col items-center justify-center text-center p-8 text-[#8B949E] space-y-3">
            <FileText className="w-10 h-10 text-[#22262E]" />
            <p className="text-sm text-[#E6EDF3]">
              {documents.length === 0 && catalogDocs.length > 0
                ? 'Todas as janelas de documentos foram fechadas. O processo permanece íntegro.'
                : `Nenhum documento selecionado em ${workspace?.name || 'Ted JUS'}`}
            </p>
            {closedDocuments.length > 0 && (
              <div className="flex flex-wrap justify-center gap-2 max-w-lg">
                {closedDocuments.map((d) => (
                  <button
                    key={d.id}
                    onClick={() => onSelectDocument(d.id)}
                    className="px-3 py-1.5 rounded bg-[#121418] hover:bg-[#1B2028] border border-[#22262E] hover:border-[#00E5FF]/50 text-xs text-[#00E5FF] flex items-center gap-1.5 cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5" /> Reabrir {d.title}
                  </button>
                ))}
              </div>
            )}
            <button
              onClick={onCreateBlankPetition}
              className="px-4 py-2 rounded-md bg-[#00E5FF] text-[#0A0B0D] text-xs font-semibold cursor-pointer"
            >
              Criar Nova Petição / Minuta
            </button>
          </div>
        ) : subView === 'editor' ? (
          <div className="h-full flex overflow-hidden">
            {/* Left Thumbnail Strip (PG1, PG2, PG3 / Fl. X) */}
            <div className="w-[132px] bg-[#0C0E12] border-r border-[#22262E] flex flex-col shrink-0 overflow-hidden">
              <div className="p-1.5 border-b border-[#22262E] space-y-1">
                <div className="text-[9px] font-mono-tabular uppercase text-[#8B949E] flex items-center justify-between px-0.5">
                  <span>FOLHAS</span>
                  <span className="text-[#00E5FF]">{docPages.length}p</span>
                </div>
                <input
                  value={thumbFilter}
                  onChange={(e) => setThumbFilter(e.target.value)}
                  placeholder="Ir p/ Fl..."
                  className="w-full bg-[#0A0B0D] border border-[#22262E] rounded px-1.5 py-0.5 text-[10px] text-[#E6EDF3] focus:outline-none focus:border-[#00E5FF]"
                />
              </div>

              <div className="flex-1 overflow-y-auto p-2 space-y-3">
                {filteredThumbPages.map((pg) => {
                  const isActive = pg.pageNumber === currentPage;
                  return (
                    <button
                      key={pg.id}
                      ref={(el) => {
                        thumbRefs.current[pg.pageNumber] = el;
                      }}
                      onClick={() => goToPage(pg.pageNumber)}
                      title={`${pg.label} (${pg.shortCode})`}
                      className="w-full flex flex-col items-center gap-1 group cursor-pointer focus:outline-none"
                    >
                      <div
                        className={`w-[88px] aspect-[210/297] rounded border overflow-hidden transition-all text-left relative ${
                          isActive
                            ? 'border-[#00E5FF] ring-1 ring-[#00E5FF]/50 shadow-[0_0_12px_rgba(0,229,255,0.25)] bg-[#141A23]'
                            : 'border-[#22262E] group-hover:border-[#00E5FF]/50 bg-[#121418]'
                        }`}
                      >
                        {pg.thumbnailUrl ? (
                          <img
                            src={pg.thumbnailUrl}
                            alt={pg.shortCode}
                            className="w-full h-full object-cover bg-white"
                          />
                        ) : (
                          <div className="p-1.5 space-y-0.5 overflow-hidden h-full">
                            {pg.previewLines.length > 0 ? (
                              pg.previewLines.map((ln, idx) => (
                                <div
                                  key={idx}
                                  className="text-[4.5px] leading-[1.35] text-[#CBD5E1]/85 truncate font-mono-tabular"
                                >
                                  {ln}
                                </div>
                              ))
                            ) : (
                              <div className="text-[5px] text-[#8B949E] font-mono-tabular">Folha em branco</div>
                            )}
                          </div>
                        )}
                        <span className="absolute top-1 right-1 px-1 py-0.2 rounded bg-black/70 text-[8px] font-mono-tabular text-[#D4FF00]">
                          Fl.{pg.folioNumber}
                        </span>
                      </div>
                      <span
                        className={`text-[10px] font-mono-tabular font-semibold ${
                          isActive ? 'text-[#00E5FF]' : 'text-[#8B949E] group-hover:text-[#E6EDF3]'
                        }`}
                      >
                        {pg.shortCode}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Right Pane: Action Bar + Word Ribbon + Document Reader/Editor */}
            <div className="flex-1 flex flex-col min-w-0 overflow-hidden bg-[#0D0F13]">
              {/* Document Action Bar (Editar, Salvar, Copiar, Imprimir) */}
              <div
                data-testid="doc-action-bar"
                className="shrink-0 bg-[#121418] border-b border-[#22262E] px-4 py-1.5 flex flex-wrap items-center justify-between gap-2"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-[11px] font-medium text-[#E6EDF3] truncate max-w-[220px]">
                    {activeDocument.title}
                  </span>
                  {activeSajPage && (
                    <span className="px-1.5 py-0.5 rounded bg-[#0A0B0D] border border-[#22262E] text-[10px] font-mono-tabular text-[#8B949E] shrink-0">
                      Fl. {activeSajPage.folioNumber} • {activeSajPage.shortCode}
                    </span>
                  )}
                  {dirty && (
                    <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 text-[10px] font-mono-tabular text-amber-300 shrink-0">
                      Não salvo
                    </span>
                  )}
                  {actionFeedback && (
                    <span
                      data-testid="doc-action-feedback"
                      className="px-2 py-0.5 rounded bg-[#D4FF00]/15 border border-[#D4FF00]/40 text-[10px] font-mono-tabular text-[#D4FF00] flex items-center gap-1 shrink-0"
                    >
                      <Check className="w-3 h-3" /> {actionFeedback}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={handleToggleEdit}
                    title={viewerMode === 'edit' ? 'Voltar para visualização SAJ' : 'Habilitar edição do documento'}
                    className={`px-2.5 py-1 rounded border text-[11px] font-medium flex items-center gap-1.5 transition-colors cursor-pointer ${
                      viewerMode === 'edit'
                        ? 'bg-[#00E5FF]/20 border-[#00E5FF] text-[#00E5FF]'
                        : 'bg-[#0A0B0D] hover:bg-[#1B2028] border-[#22262E] text-[#E6EDF3] hover:text-[#00E5FF]'
                    }`}
                  >
                    <PenLine className="w-3.5 h-3.5" />
                    <span>{viewerMode === 'edit' ? 'Editando' : 'Editar'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleSaveDocument}
                    title="Salvar alterações no documento ativo"
                    className="px-2.5 py-1 rounded bg-[#D4FF00]/15 hover:bg-[#D4FF00]/25 border border-[#D4FF00]/45 text-[11px] font-medium text-[#D4FF00] flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>Salvar</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleCopyDocument()}
                    title="Copiar trecho selecionado ou texto completo do documento"
                    className="px-2.5 py-1 rounded bg-[#0A0B0D] hover:bg-[#1B2028] border border-[#22262E] text-[11px] font-medium text-[#E6EDF3] hover:text-[#00E5FF] flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copiar</span>
                  </button>

                  <button
                    type="button"
                    onClick={handlePrintDocument}
                    title="Imprimir documento formatado"
                    className="px-2.5 py-1 rounded bg-[#0A0B0D] hover:bg-[#1B2028] border border-[#22262E] text-[11px] font-medium text-[#E6EDF3] hover:text-[#00E5FF] flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>Imprimir</span>
                  </button>
                </div>
              </div>

              {/* Word-style Fonte & Parágrafo Ribbon */}
              <WordFormattingRibbon
                styleState={wordStyle}
                activeFormats={activeFormats}
                onChangeStyle={handleWordStyleChange}
                onApplyFormat={handleApplyWordFormat}
                onResetFormatting={() => {
                  setWordStyle(DEFAULT_WORD_STYLE);
                  setActiveFormats([]);
                  triggerFeedback('Formatação padrão restaurada');
                }}
              />

              {viewerMode === 'read' ? (
                /* Wide Document Reader Surface */
                <div className="flex-1 overflow-y-auto p-4 md:p-6">
                  <div
                    className="mx-auto space-y-5 transition-all"
                    style={{ maxWidth: `${Math.round((780 * zoom) / 100)}px` }}
                  >
                    {(scrollMode === 'continuous' ? docPages : activeSajPage ? [activeSajPage] : []).map((pg) => {
                      const html = renderedPagesHtml[pg.pageNumber - 1] || '';
                      const isActive = pg.pageNumber === currentPage;
                      return (
                        <div
                          key={pg.id}
                          ref={(el) => {
                            pageRefs.current[pg.pageNumber] = el;
                          }}
                          onClick={() => setCurrentPage(pg.pageNumber)}
                          className={`bg-[#121418] border rounded-lg shadow-xl overflow-hidden transition-colors ${
                            isActive ? 'border-[#00E5FF]/50' : 'border-[#22262E]'
                          }`}
                        >
                          <div className="flex items-center justify-between border-b border-[#22262E] px-5 py-2.5 text-[10px] font-mono-tabular text-[#8B949E] bg-[#0A0B0D]/60">
                            <span className="truncate">{workspace?.court || 'AUTOS DIGITAIS SAJ'}</span>
                            <div className="flex items-center gap-3 shrink-0">
                              <span className="text-[#D4FF00]">{workspace?.caseNumber || 'PROCESSO'}</span>
                              <span className="px-1.5 py-0.5 rounded bg-[#00E5FF]/10 border border-[#00E5FF]/30 text-[#00E5FF]">
                                {pg.shortCode} • Fl. {pg.folioNumber}
                              </span>
                            </div>
                          </div>

                          <div className="p-6 md:p-8 space-y-4">
                            {pg.thumbnailUrl && (
                              <div className="bg-white rounded p-1.5 shadow border border-[#22262E]">
                                <img src={pg.thumbnailUrl} alt={pg.label} className="w-full h-auto" />
                              </div>
                            )}
                            {(!pg.thumbnailUrl || !pg.contentMarkdown.startsWith('[Página ')) && (
                              <div
                                data-testid="saj-doc-prose"
                                className="legal-prose"
                                style={documentDynamicStyle}
                                dangerouslySetInnerHTML={{ __html: html }}
                              />
                            )}
                          </div>

                          <div className="border-t border-[#22262E] px-5 py-1.5 flex items-center justify-between text-[10px] font-mono-tabular text-[#8B949E]">
                            <span>{pg.docTitle}</span>
                            <span>
                              Página {pg.pageNumber} de {docPages.length}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                /* Integrated Edit / Markdown Mode */
                <div className="flex-1 flex overflow-hidden">
                  {(editorLayout === 'split' || editorLayout === 'write') && (
                    <div className={`${editorLayout === 'split' ? 'w-1/2 border-r border-[#22262E]' : 'w-full'} h-full flex flex-col`}>
                      <div className="px-3 py-1 bg-[#121418]/70 border-b border-[#22262E] text-[10px] font-mono-tabular text-[#8B949E] flex items-center justify-between">
                        <span>EDITOR MARKDOWN / FORENSE • {activeDocument.title}</span>
                        <div className="flex items-center gap-2">
                          <span className="text-[#00E5FF]">Clique em Salvar para gravar</span>
                          <RedStarCloseButton
                            size="xs"
                            title="Fechar editor e voltar à leitura SAJ (X)"
                            onClick={() => setViewerMode('read')}
                          />
                        </div>
                      </div>
                      <textarea
                        ref={editorTextareaRef}
                        value={draftContent}
                        onChange={(e) => {
                          setDraftContent(e.target.value);
                          setDirty(true);
                        }}
                        style={{ fontSize: `${Math.round(wordStyle.fontSizePt * 1.15)}px` }}
                        className="flex-1 w-full bg-[#0A0B0D] text-[#E6EDF3] p-4 font-mono-tabular leading-relaxed resize-none focus:outline-none"
                        placeholder="Digite sua petição, contrato ou use /brief-section-drafter..."
                      />
                    </div>
                  )}

                  {(editorLayout === 'split' || editorLayout === 'preview') && (
                    <div className={`${editorLayout === 'split' ? 'w-1/2' : 'w-full'} h-full overflow-y-auto bg-[#0D0F13] p-6`}>
                      <div className="max-w-3xl mx-auto bg-[#121418] border border-[#22262E] rounded-lg p-7 shadow-xl">
                        <div className="flex items-center justify-between border-b border-[#22262E] pb-3 mb-5 text-[10px] font-mono-tabular text-[#8B949E]">
                          <span>{workspace?.court || 'VISUALIZAÇÃO FORENSE'}</span>
                          <span className="text-[#D4FF00]">{workspace?.caseNumber}</span>
                        </div>
                        <div
                          className="legal-prose"
                          style={documentDynamicStyle}
                          dangerouslySetInnerHTML={{ __html: renderedFullHtml }}
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        ) : subView === 'playbook' ? (
          <div className="h-full overflow-y-auto p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 bg-[#121418] border border-[#22262E] rounded-lg p-4">
              <div>
                <div className="text-[10px] font-mono-tabular uppercase text-[#00E5FF]">
                  ANÁLISE CONTRA PLAYBOOK (GREEN / YELLOW / RED)
                </div>
                <h3 className="text-sm font-semibold text-[#E6EDF3] mt-0.5">{activeDocument.title}</h3>
              </div>
              <div className="flex items-center gap-2">
                <span className="px-2.5 py-1 rounded bg-red-500/15 border border-red-500/40 text-red-300 text-xs font-mono-tabular">
                  {redCount} RED
                </span>
                <span className="px-2.5 py-1 rounded bg-amber-500/15 border border-amber-500/40 text-amber-300 text-xs font-mono-tabular">
                  {yellowCount} YELLOW
                </span>
                <span className="px-2.5 py-1 rounded bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-xs font-mono-tabular">
                  {greenCount} GREEN
                </span>
                <button
                  onClick={() => onAnalyzePlaybook(activeDocument.id)}
                  className="px-3 py-1 rounded bg-[#D4FF00] text-[#0A0B0D] text-xs font-semibold cursor-pointer"
                >
                  Reanalisar
                </button>
                <RedStarCloseButton title="Fechar painel Playbook (X)" onClick={() => setSubView('editor')} />
              </div>
            </div>

            <div className="space-y-3">
              {findings.map((f) => {
                const style =
                  f.level === 'RED'
                    ? { border: 'border-red-500/40', badge: 'bg-red-500/20 text-red-300', icon: <AlertOctagon className="w-4 h-4 text-red-400" /> }
                    : f.level === 'YELLOW'
                      ? { border: 'border-amber-500/40', badge: 'bg-amber-500/20 text-amber-300', icon: <AlertTriangle className="w-4 h-4 text-amber-400" /> }
                      : { border: 'border-emerald-500/40', badge: 'bg-emerald-500/20 text-emerald-300', icon: <CheckCircle2 className="w-4 h-4 text-emerald-400" /> };
                return (
                  <div key={f.id} className={`bg-[#121418] border ${style.border} rounded-lg p-4 space-y-2`}>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        {style.icon}
                        <span className="text-sm font-semibold text-[#E6EDF3]">{f.clauseTitle}</span>
                        <span className="text-[11px] font-mono-tabular text-[#8B949E]">• {f.sectionRef}</span>
                      </div>
                      <span className={`px-2 py-0.5 rounded text-[10px] font-mono-tabular font-bold ${style.badge}`}>
                        {f.level}
                      </span>
                    </div>
                    <blockquote className="text-xs text-[#CBD5E1] bg-[#0A0B0D] border-l-2 border-[#22262E] p-2.5 rounded-r italic">
                      “{f.excerpt}”
                    </blockquote>
                    <p className="text-xs text-[#9CA3AF]">
                      <strong className="text-[#E6EDF3]">Fundamentação:</strong> {f.rationale}
                    </p>
                    <p className="text-xs text-[#00E5FF]">
                      <strong>Regra Playbook:</strong> {f.playbookRule}
                    </p>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[#22262E]">
                      <span className="text-xs text-[#D4FF00]">
                        <strong>Sugestão Redline:</strong> {f.suggestedRedline}
                      </span>
                      <button
                        onClick={() => applyRedlineToDocument(f)}
                        className="px-2.5 py-1 rounded bg-[#00E5FF]/15 hover:bg-[#00E5FF]/25 border border-[#00E5FF]/40 text-[#00E5FF] text-[11px] font-medium cursor-pointer"
                      >
                        Aplicar Redline no Editor
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : subView === 'ocr' ? (
          <div className="h-full grid grid-cols-1 lg:grid-cols-2 overflow-hidden">
            <div className="border-r border-[#22262E] overflow-y-auto p-4 bg-[#0D0F13]">
              <div className="flex items-center justify-between mb-3 gap-2">
                <span className="text-xs font-mono-tabular uppercase text-[#8B949E]">
                  DOCUMENTO ORIGINAL / PÁGINAS ({activeDocument.thumbnails.length || 1})
                </span>
                <div className="flex items-center gap-2">
                  {activeDocument.thumbnails.length > 0 && (
                    <button
                      onClick={() => onAnalyzeImage(activeDocument.id)}
                      disabled={imageBusy}
                      className="px-2.5 py-1 rounded bg-[#00E5FF] text-[#0A0B0D] text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                    >
                      {imageBusy ? 'Analisando...' : 'Analisar Imagem com IA (Visão)'}
                    </button>
                  )}
                  <button
                    onClick={onRunPipeline}
                    className="px-2.5 py-1 rounded bg-[#D4FF00] text-[#0A0B0D] text-[11px] font-semibold cursor-pointer"
                  >
                    Pipeline Completo de Petição
                  </button>
                  <RedStarCloseButton title="Fechar Prova/OCR (X)" onClick={() => setSubView('editor')} />
                </div>
              </div>
              {activeDocument.thumbnails.length > 0 ? (
                <div className="space-y-4">
                  {activeDocument.thumbnails.map((src, i) => (
                    <div key={i} className="bg-white rounded p-2 shadow-lg">
                      <img src={src} alt={`Página ${i + 1}`} className="w-full h-auto" />
                    </div>
                  ))}
                </div>
              ) : (
                <div className="bg-[#121418] border border-[#22262E] rounded-lg p-5 text-xs text-[#9CA3AF] whitespace-pre-wrap leading-relaxed font-mono-tabular">
                  {activeDocument.ocrText || activeDocument.contentMarkdown}
                </div>
              )}
            </div>

            <div className="overflow-y-auto p-4 flex flex-col">
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-mono-tabular uppercase text-[#00E5FF]">
                  TEXTO EXTRAÍDO VIA OCR (TESSERACT / PDF.JS)
                </span>
                <button
                  onClick={() => onExtractChronology(activeDocument.id)}
                  className="px-2.5 py-1 rounded bg-[#00E5FF]/15 border border-[#00E5FF]/40 text-[#00E5FF] text-[11px] cursor-pointer"
                >
                  Extrair Fatos → Cronologia
                </button>
              </div>
              <pre className="flex-1 bg-[#121418] border border-[#22262E] rounded-lg p-4 text-xs text-[#E6EDF3] whitespace-pre-wrap font-mono-tabular leading-relaxed">
                {activeDocument.ocrText || activeDocument.contentMarkdown}
              </pre>
            </div>
          </div>
        ) : (
          <div className="h-full overflow-y-auto p-5 space-y-5">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-[10px] font-mono-tabular uppercase text-[#D4FF00]">
                  ANÁLISE PROBATÓRIA &amp; LINHA DO TEMPO (/chronology)
                </div>
                <h3 className="text-sm font-semibold text-[#E6EDF3] mt-0.5">
                  Fatos Cronológicos e Precedentes Vinculados
                </h3>
              </div>
              <div className="flex items-center gap-2">
                {activeDocument && (
                  <button
                    onClick={() => onExtractChronology(activeDocument.id)}
                    className="px-3 py-1.5 rounded bg-[#00E5FF] text-[#0A0B0D] text-xs font-semibold cursor-pointer"
                  >
                    Extrair Fatos do Documento Ativo
                  </button>
                )}
                <RedStarCloseButton title="Fechar Cronologia (X)" onClick={() => setSubView('editor')} />
              </div>
            </div>

            <div className="space-y-2.5">
              {chronology.map((ev) => (
                <div
                  key={ev.id}
                  className="bg-[#121418] border border-[#22262E] rounded-lg p-3.5 flex items-start gap-3"
                >
                  <div className="px-2 py-1 rounded bg-[#0A0B0D] border border-[#22262E] font-mono-tabular text-xs text-[#00E5FF] shrink-0">
                    {ev.eventDate}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#E6EDF3]">{ev.title}</span>
                      <span
                        className={`text-[10px] font-mono-tabular px-1.5 py-0.5 rounded ${
                          ev.significance === 'HIGH'
                            ? 'bg-red-500/20 text-red-300'
                            : 'bg-[#00E5FF]/15 text-[#00E5FF]'
                        }`}
                      >
                        {ev.significance}
                      </span>
                    </div>
                    <p className="text-xs text-[#9CA3AF] mt-1">{ev.description}</p>
                    <div className="text-[10px] font-mono-tabular text-[#8B949E] mt-1.5">
                      Fonte: {ev.sourceCitation} • {ev.pageRef}
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div>
              <div className="text-xs font-mono-tabular uppercase text-[#8B949E] mb-2">
                Citações &amp; Jurisprudências Salvas no Caso ({savedCitations.length})
              </div>
              <div className="space-y-2">
                {savedCitations.map((c) => (
                  <div key={c.id} className="bg-[#121418] border border-[#22262E] rounded-lg p-3 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-mono-tabular text-[#00E5FF] font-semibold">
                        {c.tribunal} — {c.processNumber}
                      </span>
                      <span className="text-[10px] text-[#D4FF00]">{c.sourceName}</span>
                    </div>
                    <div className="font-medium text-[#E6EDF3] mt-1">{c.title}</div>
                    <p className="text-[#9CA3AF] mt-1">{c.ementa}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Bottom Bar */}
      <div className="h-8 bg-[#121418] border-t border-[#22262E] px-3 flex items-center justify-between text-[11px] text-[#8B949E]">
        <button
          onClick={onFocusAssistant}
          className="flex items-center gap-2 hover:text-[#00E5FF] transition-colors cursor-pointer"
        >
          <span>Redigir com Ted JUS</span>
          <kbd className="px-1.5 py-0.5 rounded bg-[#0A0B0D] border border-[#22262E] text-[10px] font-mono-tabular text-[#E6EDF3]">
            Ctrl + L
          </kbd>
        </button>
        <div className="flex items-center gap-3 font-mono-tabular text-[10px]">
          <span>ÁREA: {workspace?.area || 'litigation-legal'}</span>
          <span className="text-[#00E5FF]">Pasta Digital SAJ • SQLite</span>
        </div>
      </div>
    </main>
  );
};

const SubViewTab: React.FC<{
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
  onClose?: () => void;
}> = ({ active, onClick, icon, label, onClose }) => (
  <div
    className={`rounded text-[11px] inline-flex items-center gap-1 transition-colors ${
      active
        ? 'bg-[#171C24] text-[#00E5FF] border border-[#00E5FF]/35 pr-1'
        : 'text-[#8B949E] hover:text-[#E6EDF3] hover:bg-[#121418]'
    }`}
  >
    <button onClick={onClick} className="px-2.5 py-1 flex items-center gap-1.5 cursor-pointer">
      {icon}
      <span>{label}</span>
    </button>
    {onClose && <RedStarCloseButton size="xs" title={`Fechar ${label} (X)`} onClick={onClose} />}
  </div>
);
