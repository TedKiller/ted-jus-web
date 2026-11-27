import React, { useCallback, useEffect, useRef, useState } from 'react';
import { type CentralSubView, CentralWorkspace } from './components/CentralWorkspace';
import { CreditsView } from './components/CreditsView';
import { LeftSidebar, LeftTab } from './components/LeftSidebar';
import { RightAssistant } from './components/RightAssistant';
import { RomerTelemetry } from './components/RomerTelemetry';
import { SettingsModal } from './components/SettingsModal';
import { CenterMode, TitleBar } from './components/TitleBar';
import type {
  ChatMessage,
  ChronologyEvent,
  CrossAnalysisType,
  EngineSettings,
  JurisprudenceResult,
  LegalCatalog,
  LegalDocument,
  LegalSkill,
  LlmProvider,
  OmniRouteHealthStatus,
  PipelineProgress,
  SubagentRun,
  TelemetryLog,
  VirtualFolderCategory,
  Workspace,
} from './types/legal';
import { processAttachmentClient } from './utils/ocrClient';

const EMPTY_SETTINGS: EngineSettings = {
  activeProvider: 'offline',
  activeModel: 'ted-jus-local-engine',
  omnirouteBaseUrl: 'http://localhost:20128/home',
  omnirouteApiKey: '',
  omnirouteModel: 'auto',
  omnirouteTimeoutMs: 120000,
  openaiApiKey: '',
  geminiApiKey: '',
  vertexProjectId: '',
  vertexLocation: 'us-central1',
  vertexServiceAccountJson: '',
  anthropicApiKey: '',
  ollamaBaseUrl: 'http://127.0.0.1:11434',
  ollamaModel: 'qwen3.5:4b',
  tavilyApiKey: '',
  userName: 'Dr(a). Advogado',
  firmName: 'Advocacia & Consultoria Jurídica',
  oabNumber: 'OAB/SP 000.000',
  voiceAutoSpeak: false,
  backgroundAgentsEnabled: true,
  agentIntervalSeconds: 180,
};

export const App: React.FC = () => {
  const [catalog, setCatalog] = useState<LegalCatalog | null>(null);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState('');
  const [documents, setDocuments] = useState<LegalDocument[]>([]);
  const [openDocumentIds, setOpenDocumentIds] = useState<string[]>([]);
  const [activeDocumentId, setActiveDocumentId] = useState('');
  const [requestedPage, setRequestedPage] = useState<{ docId: string; page: number; seq: number } | null>(null);
  const [requestedSubView, setRequestedSubView] = useState<{ view: CentralSubView; seq: number } | null>(null);
  const [chronology, setChronology] = useState<ChronologyEvent[]>([]);
  const [savedCitations, setSavedCitations] = useState<JurisprudenceResult[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [runs, setRuns] = useState<SubagentRun[]>([]);
  const [logs, setLogs] = useState<TelemetryLog[]>([]);
  const [settings, setSettings] = useState<EngineSettings>(EMPTY_SETTINGS);
  const [ollamaModels, setOllamaModels] = useState<string[]>([]);
  const [omnirouteHealth, setOmnirouteHealth] = useState<OmniRouteHealthStatus | null>(null);
  const [omnirouteModels, setOmnirouteModels] = useState<string[]>([]);

  const [leftTab, setLeftTab] = useState<LeftTab>('explorer');
  const [centerMode, setCenterMode] = useState<CenterMode>('editor');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [chatBusy, setChatBusy] = useState(false);
  const [runningAgentId, setRunningAgentId] = useState<string | null>(null);
  const [ocrProgressText, setOcrProgressText] = useState<string | null>(null);
  const [ocrErrorText, setOcrErrorText] = useState<string | null>(null);
  const [imageBusy, setImageBusy] = useState(false);
  const [imageErrorText, setImageErrorText] = useState<string | null>(null);
  const [pipelineProgress, setPipelineProgress] = useState<PipelineProgress | null>(null);
  const [externalDraftPrompt, setExternalDraftPrompt] = useState('');

  const assistantInputRef = useRef<HTMLTextAreaElement | null>(null);

  const loadWorkspaceContext = useCallback(async (wsId: string) => {
    if (!wsId) return;
    const [docs, chron, cits, msgs] = await Promise.all([
      window.tedJusAPI.documents.list(wsId),
      window.tedJusAPI.chronology.list(wsId),
      window.tedJusAPI.jurisprudence.listSaved(wsId),
      window.tedJusAPI.chat.list(wsId),
    ]);
    setDocuments(docs);
    setOpenDocumentIds(docs.map((d) => d.id));
    setActiveDocumentId((prev) => (docs.some((d) => d.id === prev) ? prev : docs[0]?.id || ''));
    setChronology(chron);
    setSavedCitations(cits);
    setMessages(msgs);
  }, []);

  useEffect(() => {
    const bootstrap = async () => {
      const settingsPromise = window.tedJusAPI.settings.get();
      const [cat, wss, agRuns, telLogs] = await Promise.all([
        window.tedJusAPI.catalog.get(),
        window.tedJusAPI.workspaces.list(),
        window.tedJusAPI.agents.listRuns(),
        window.tedJusAPI.telemetry.list(),
      ]);
      setCatalog(cat);
      setWorkspaces(wss);
      setRuns(agRuns);
      setLogs(telLogs);

      if (wss.length > 0) {
        setActiveWorkspaceId(wss[0].id);
        await loadWorkspaceContext(wss[0].id);
      }

      const cfg = await settingsPromise;
      setSettings(cfg);

      const [olModels, omniStatus] = await Promise.all([
        window.tedJusAPI.settings.listOllamaModels(cfg.ollamaBaseUrl),
        window.tedJusAPI.settings.checkOmniRouteHealth(cfg.omnirouteBaseUrl, cfg.omnirouteApiKey),
      ]);
      setOllamaModels(olModels);
      setOmnirouteHealth(omniStatus);
      setOmnirouteModels(omniStatus.models || []);
    };

    void bootstrap();

    const omniTimer = window.setInterval(() => {
      void window.tedJusAPI.settings
        .checkOmniRouteHealth()
        .then((st) => {
          setOmnirouteHealth(st);
          if (st.models?.length) setOmnirouteModels(st.models);
        })
        .catch(() => {});
    }, 20000);

    const offChunk = window.tedJusAPI.chat.onChunk(({ workspaceId, delta }) => {
      setStreamingText((prev) => (workspaceId ? prev + delta : prev));
    });
    const offTel = window.tedJusAPI.telemetry.onEvent(({ run, log }) => {
      setRuns((prev) => [run, ...prev].slice(0, 40));
      setLogs((prev) => [log, ...prev].slice(0, 80));
    });
    const offPipe = window.tedJusAPI.pipeline.onProgress((p) => {
      setPipelineProgress(p);
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        assistantInputRef.current?.focus();
      } else if (e.key === 'Escape') {
        setCenterMode((prev) => (prev === 'credits' ? 'editor' : prev));
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.clearInterval(omniTimer);
      offChunk();
      offTel();
      offPipe();
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [loadWorkspaceContext]);

  const openDocuments = openDocumentIds
    .map((id) => documents.find((d) => d.id === id))
    .filter((d): d is LegalDocument => Boolean(d));
  const activeWorkspace = workspaces.find((w) => w.id === activeWorkspaceId);
  const activeDocument = openDocuments.find((d) => d.id === activeDocumentId);

  const handleSelectOrOpenDocument = (docId: string, page?: number) => {
    setOpenDocumentIds((prev) => (prev.includes(docId) ? prev : [...prev, docId]));
    setActiveDocumentId(docId);
    setCenterMode('editor');
    if (page && page > 0) {
      setRequestedPage((prev) => ({ docId, page, seq: (prev?.seq || 0) + 1 }));
    }
  };

  const handleCloseDocumentTab = (docId: string) => {
    const nextOpen = openDocumentIds.filter((id) => id !== docId);
    setOpenDocumentIds(nextOpen);
    if (activeDocumentId === docId) {
      setActiveDocumentId(nextOpen[0] || '');
    }
  };

  const handleSelectWorkspace = async (id: string) => {
    setActiveWorkspaceId(id);
    await loadWorkspaceContext(id);
  };

  const handleCreateWorkspace = async (input: Omit<Workspace, 'id' | 'createdAt' | 'updatedAt'>) => {
    const created = await window.tedJusAPI.workspaces.create(input);
    setWorkspaces((prev) => [created, ...prev]);
    setActiveWorkspaceId(created.id);
    await loadWorkspaceContext(created.id);
  };

  const handleUpdateDocumentContent = async (docId: string, markdown: string) => {
    setDocuments((prev) => prev.map((d) => (d.id === docId ? { ...d, contentMarkdown: markdown } : d)));
    const target = documents.find((d) => d.id === docId);
    if (target) {
      await window.tedJusAPI.documents.upsert({ ...target, contentMarkdown: markdown });
    }
  };

  const handleCreateBlankPetition = async () => {
    if (!activeWorkspaceId) return;
    const created = await window.tedJusAPI.documents.upsert({
      workspaceId: activeWorkspaceId,
      title: `Nova Petição (${new Date().toLocaleDateString('pt-BR')}).md`,
      docType: 'petition',
      contentMarkdown: `# EXCELENTÍSSIMO(A) SENHOR(A) DOUTOR(A) JUIZ(A)\n\n**Processo nº:** ${
        activeWorkspace?.caseNumber || ''
      }\n\n## I. DOS FATOS\n\n## II. DO DIREITO\n\n## III. DOS PEDIDOS\n`,
    });
    setDocuments((prev) => [created, ...prev]);
    setOpenDocumentIds((prev) => (prev.includes(created.id) ? prev : [created.id, ...prev]));
    setActiveDocumentId(created.id);
    setCenterMode('editor');
  };

  const ingestFiles = async (
    items: Array<{
      filePath: string;
      fileName: string;
      ext: string;
      mimeType: string;
      base64: string;
      textContent: string;
      sheetNames?: string[];
      sizeBytes?: number;
      folderCategory?: VirtualFolderCategory;
      error?: string;
    }>
  ) => {
    if (!activeWorkspaceId || items.length === 0) return;
    setLeftTab('attachments');
    setOcrErrorText(null);
    setImageErrorText(null);

    for (const f of items) {
      try {
        if (f.error) {
          throw new Error(f.error);
        }
        setOcrProgressText(`Processando ${f.fileName}...`);
        const extracted = await processAttachmentClient({
          fileName: f.fileName,
          ext: f.ext,
          base64: f.base64,
          textContent: f.textContent,
          sheetNames: f.sheetNames,
          onProgress: setOcrProgressText,
        });

        const docType: LegalDocument['docType'] =
          extracted.folderCategory === 'peticoes'
            ? 'petition'
            : extracted.folderCategory === 'processos'
            ? 'transcript'
            : 'evidence';

        const saved = await window.tedJusAPI.documents.upsert({
          workspaceId: activeWorkspaceId,
          title: f.fileName,
          docType,
          folderCategory: f.folderCategory || extracted.folderCategory,
          processingStatus: 'READY',
          fileSizeBytes: f.sizeBytes ?? extracted.sizeBytes,
          fileExt: f.ext,
          sheetNames: f.sheetNames ?? extracted.sheetNames,
          filePath: f.filePath,
          mimeType: f.mimeType,
          contentMarkdown: extracted.text,
          ocrText: extracted.text,
          pageCount: extracted.pageCount,
          thumbnails: extracted.thumbnails,
        });

        const analyzed = await window.tedJusAPI.documents.analyzePlaybook(saved.id);
        const chron = await window.tedJusAPI.chronology.extractFromDoc(activeWorkspaceId, analyzed.id);

        setDocuments((prev) => [analyzed, ...prev.filter((x) => x.id !== analyzed.id)]);
        setOpenDocumentIds((prev) => (prev.includes(analyzed.id) ? prev : [analyzed.id, ...prev]));
        setActiveDocumentId(analyzed.id);
        setChronology(chron);
        setCenterMode('editor');
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.error('[Ted JUS OCR/Anexo Error]', err);
        setOcrErrorText(`Falha ao processar "${f.fileName}": ${msg}`);
        const errDoc = await window.tedJusAPI.documents.upsert({
          workspaceId: activeWorkspaceId,
          title: f.fileName,
          docType: 'evidence',
          folderCategory: f.folderCategory || 'provas',
          processingStatus: 'ERROR',
          processingError: msg,
          fileSizeBytes: f.sizeBytes ?? 0,
          fileExt: f.ext,
          filePath: f.filePath,
          mimeType: f.mimeType,
          contentMarkdown: `**Erro de leitura em ${f.fileName}:** ${msg}`,
          ocrText: '',
          pageCount: 1,
          thumbnails: [],
        });
        setDocuments((prev) => [errDoc, ...prev.filter((x) => x.id !== errDoc.id)]);
      } finally {
        setOcrProgressText(null);
      }
    }
  };

  const handleAttachFiles = async () => {
    const picked = await window.tedJusAPI.documents.pickAndRead();
    await ingestFiles(picked);
  };

  const handleDropFiles = async (fileList: FileList) => {
    const arr = Array.from(fileList);
    const items = await Promise.all(
      arr.map(async (file) => {
        const ext = file.name.split('.').pop()?.toLowerCase() || '';
        const textContent = ['md', 'txt', 'csv', 'rtf'].includes(ext) ? await file.text() : '';
        const dataUrl = await new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => resolve('');
          reader.readAsDataURL(file);
        });
        const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : '';
        return {
          filePath: (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name,
          fileName: file.name,
          ext,
          mimeType: file.type || 'application/octet-stream',
          base64,
          textContent,
          sizeBytes: file.size,
        };
      })
    );
    await ingestFiles(items);
  };

  const handleRenameDocument = async (id: string, title: string, category?: VirtualFolderCategory) => {
    const updated = await window.tedJusAPI.documents.rename(id, title, category);
    if (updated) {
      setDocuments((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
    }
  };

  const handleDeleteDocument = async (id: string) => {
    await window.tedJusAPI.documents.delete(id);
    setDocuments((prev) => prev.filter((d) => d.id !== id));
    const nextOpen = openDocumentIds.filter((x) => x !== id);
    setOpenDocumentIds(nextOpen);
    if (activeDocumentId === id) {
      setActiveDocumentId(nextOpen[0] || '');
    }
  };

  const handleRunCrossAnalysis = async (docIds: string[], analysisType: CrossAnalysisType) => {
    if (!activeWorkspaceId || docIds.length === 0 || chatBusy) return;
    const promptByType: Record<CrossAnalysisType, string> = {
      'evidence-analysis':
        'Execute uma Análise de Provas completa dos arquivos selecionados na Pasta Virtual: extraia fatos, datas, valores, contradições, classifique a força probatória e referencie cada arquivo e página/aba.',
      'process-analysis':
        'Execute uma Análise Integral de Processos sobre os autos da Pasta Virtual: apresente síntese executiva, partes, pedidos, decisões, prazos críticos e linha do tempo cronológica citando arquivo e folha/página.',
      'petition-cross-check':
        'Execute Análise e Cruzamento das Petições contra as Provas e Planilhas da Pasta Virtual: entregue a Matriz de Corroboração Probatória indicando o que está comprovado, parcial ou sem prova anexada, citando cada arquivo e página/aba.',
    };
    setChatBusy(true);
    setStreamingText('');
    try {
      const { userMsg, assistantMsg } = await window.tedJusAPI.chat.send({
        workspaceId: activeWorkspaceId,
        message: promptByType[analysisType],
        activeDocumentId: docIds[0] || activeDocument?.id,
        selectedDocumentIds: docIds,
        analysisType,
        mode: analysisType === 'petition-cross-check' ? 'audit' : 'agent',
      });
      setMessages((prev) => [...prev, userMsg, assistantMsg]);
    } catch (err) {
      const cleanErr = (err instanceof Error ? err.message : String(err)).replace(
        /^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/i,
        ''
      );
      setMessages((prev) => [
        ...prev,
        {
          id: `vdr-err-${Date.now()}`,
          workspaceId: activeWorkspaceId,
          role: 'assistant',
          content: `**Erro na execução do motor de IA:** ${cleanErr}`,
          engineProvider: settings.activeProvider,
          engineModel: settings.activeModel,
          citations: [],
          createdAt: new Date().toISOString(),
        },
      ]);
    } finally {
      setStreamingText('');
      setChatBusy(false);
    }
  };

  const handleSendMessage = async (message: string, mode: 'agent' | 'draft' | 'audit'): Promise<string | void> => {
    if (!activeWorkspaceId) return;
    setChatBusy(true);
    setStreamingText('');
    try {
      const { userMsg, assistantMsg } = await window.tedJusAPI.chat.send({
        workspaceId: activeWorkspaceId,
        message,
        activeDocumentId: activeDocument?.id,
        mode,
      });
      setMessages((prev) => [...prev, userMsg, assistantMsg]);
      return assistantMsg.content;
    } catch (err) {
      const cleanErr = (err instanceof Error ? err.message : String(err)).replace(
        /^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/i,
        ''
      );
      const errMsg: ChatMessage = {
        id: `err-${Date.now()}`,
        workspaceId: activeWorkspaceId,
        role: 'assistant',
        content: `**Erro na execução do motor de IA:** ${cleanErr}`,
        engineProvider: settings.activeProvider,
        engineModel: settings.activeModel,
        citations: [],
        createdAt: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, errMsg]);
    } finally {
      setStreamingText('');
      setChatBusy(false);
    }
  };

  const handleInvokeSkill = (skill: LegalSkill) => {
    setExternalDraftPrompt(`/${skill.id} `);
  };

  const handleInvokeAgent = async (agentId: string) => {
    setRunningAgentId(agentId);
    try {
      await window.tedJusAPI.agents.runOne(agentId, activeWorkspaceId);
      setCenterMode('telemetry');
    } finally {
      setRunningAgentId(null);
    }
  };

  const handleRunAllAgents = async () => {
    setRunningAgentId('ALL');
    try {
      await window.tedJusAPI.agents.runAll();
    } finally {
      setRunningAgentId(null);
    }
  };

  const handleRunPipeline = async (docId?: string) => {
    if (!activeWorkspaceId) return;
    const targetDocId = docId || activeDocument?.id || documents[0]?.id;
    if (!targetDocId) return;

    setCenterMode('editor');
    const res = await window.tedJusAPI.pipeline.runPetition({
      workspaceId: activeWorkspaceId,
      sourceDocumentId: targetDocId,
      objective: 'Extrair fatos da prova/ata, pesquisar jurisprudência verificável e gerar petição completa.',
    });
    await loadWorkspaceContext(activeWorkspaceId);
    setActiveDocumentId(res.createdPetition.id);
    setTimeout(() => setPipelineProgress(null), 2500);
  };

  const handleInsertCitation = async (cit: JurisprudenceResult) => {
    if (!activeWorkspaceId || !activeDocument) return;
    const updatedCits = await window.tedJusAPI.jurisprudence.save(activeWorkspaceId, cit);
    setSavedCitations(updatedCits);
    const block = `\n\n> **${cit.tribunal} — ${cit.processNumber}** (${cit.title})  \n> ${cit.ementa}  \n> *Fonte verificada:* ${cit.url}\n`;
    await handleUpdateDocumentContent(activeDocument.id, (activeDocument.contentMarkdown || '') + block);
    setCenterMode('editor');
  };

  const handleInsertAssistantToDoc = async (text: string) => {
    if (!activeDocument) return;
    await handleUpdateDocumentContent(activeDocument.id, `${activeDocument.contentMarkdown}\n\n${text}`);
  };

  const handleAnalyzeImageWithAI = async (docId?: string) => {
    const targetId = docId || activeDocument?.id;
    if (!activeWorkspaceId || !targetId) return;
    setImageBusy(true);
    setImageErrorText(null);
    setCenterMode('editor');
    try {
      const res = await window.tedJusAPI.documents.analyzeImage({
        workspaceId: activeWorkspaceId,
        documentId: targetId,
      });
      await loadWorkspaceContext(activeWorkspaceId);
      setActiveDocumentId(targetId);
      setMessages((prev) => [
        ...prev,
        {
          id: `vis-${Date.now()}`,
          workspaceId: activeWorkspaceId,
          role: 'assistant',
          content: res.analysisMarkdown,
          engineProvider: res.provider,
          engineModel: res.model,
          citations: [],
          createdAt: new Date().toISOString(),
        },
      ]);
    } catch (err) {
      const cleanErr = (err instanceof Error ? err.message : String(err)).replace(
        /^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/i,
        ''
      );
      setImageErrorText(cleanErr);
      setMessages((prev) => [
        ...prev,
        {
          id: `vis-err-${Date.now()}`,
          workspaceId: activeWorkspaceId,
          role: 'assistant',
          content: `**Erro na Análise de Imagem por IA:** ${cleanErr}`,
          engineProvider: settings.activeProvider,
          engineModel: settings.activeModel,
          citations: [],
          createdAt: new Date().toISOString(),
        },
      ]);
    } finally {
      setImageBusy(false);
    }
  };

  const handleChangeEngine = async (provider: LlmProvider, model: string) => {
    const next: EngineSettings = {
      ...settings,
      activeProvider: provider,
      activeModel: model,
      ...(provider === 'ollama' ? { ollamaModel: model } : {}),
      ...(provider === 'omniroute' ? { omnirouteModel: model } : {}),
    };
    const saved = await window.tedJusAPI.settings.save(next);
    setSettings(saved);
  };

  return (
    <div className="h-screen w-screen flex flex-col bg-[#0A0B0D] text-[#E6EDF3] overflow-hidden">
      <TitleBar
        activeWorkspace={activeWorkspace}
        settings={settings}
        omnirouteHealth={omnirouteHealth}
        centerMode={centerMode}
        onToggleCenterMode={setCenterMode}
        onOpenSettings={() => setSettingsOpen(true)}
        onRunPipeline={() => void handleRunPipeline()}
        skillCount={catalog?.counts.totalSkills || 158}
        agentCount={catalog?.counts.totalAgents || 10}
      />

      <div className="flex-1 flex overflow-hidden">
        <LeftSidebar
          activeTab={leftTab}
          onChangeTab={setLeftTab}
          workspaces={workspaces}
          activeWorkspaceId={activeWorkspaceId}
          onSelectWorkspace={(id) => void handleSelectWorkspace(id)}
          onCreateWorkspace={(ws) => void handleCreateWorkspace(ws)}
          documents={documents}
          openDocumentIds={openDocumentIds}
          activeDocumentId={activeDocumentId}
          onSelectDocument={(id, page) => handleSelectOrOpenDocument(id, page)}
          onCloseDocument={(id) => handleCloseDocumentTab(id)}
          chronology={chronology}
          skills={catalog?.skills || []}
          areas={catalog?.areas || {}}
          agents={catalog?.agents || []}
          onInvokeSkill={handleInvokeSkill}
          onInvokeAgent={(id) => void handleInvokeAgent(id)}
          onAttachFiles={() => void handleAttachFiles()}
          onDropFiles={(files) => void handleDropFiles(files)}
          onRunPipelineForDoc={(docId) => void handleRunPipeline(docId)}
          onInsertCitation={(cit) => void handleInsertCitation(cit)}
          onOpenSettings={() => setSettingsOpen(true)}
          onOpenCredits={() => setCenterMode('credits')}
          onAnalyzeImageForDoc={(docId) => void handleAnalyzeImageWithAI(docId)}
          onOpenVirtualFolder={() => {
            setCenterMode('editor');
            setRequestedSubView((prev) => ({ view: 'vdr', seq: (prev?.seq || 0) + 1 }));
          }}
          ocrProgressText={ocrProgressText}
          ocrErrorText={ocrErrorText}
        />

        <div className="flex-1 min-w-0 h-full overflow-hidden">
          {centerMode === 'credits' ? (
            <CreditsView
              totalSkills={catalog?.counts.totalSkills || 158}
              totalAgents={catalog?.counts.totalAgents || 10}
              totalProfiles={catalog?.counts.totalProfiles || 12}
              onClose={() => setCenterMode('editor')}
            />
          ) : centerMode === 'telemetry' ? (
            <RomerTelemetry
              agents={catalog?.agents || []}
              runs={runs}
              logs={logs}
              documents={documents}
              chronology={chronology}
              totalSkills={catalog?.counts.totalSkills || 158}
              runningAgentId={runningAgentId}
              onRunAgent={(id) => void handleInvokeAgent(id)}
              onRunAllAgents={() => void handleRunAllAgents()}
            />
          ) : (
            <CentralWorkspace
              workspace={activeWorkspace}
              documents={openDocuments}
              allDocuments={documents}
              activeDocument={activeDocument}
              requestedPage={requestedPage}
              onSelectDocument={(id, page) => handleSelectOrOpenDocument(id, page)}
              onCloseDocumentTab={(id) => handleCloseDocumentTab(id)}
              onUpdateDocumentContent={(id, md) => void handleUpdateDocumentContent(id, md)}
              onCreateBlankPetition={() => void handleCreateBlankPetition()}
              onAnalyzePlaybook={async (docId) => {
                const updated = await window.tedJusAPI.documents.analyzePlaybook(docId);
                setDocuments((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
              }}
              onAnalyzeImage={(docId) => void handleAnalyzeImageWithAI(docId)}
              imageBusy={imageBusy}
              imageErrorText={imageErrorText}
              onExtractChronology={async (docId) => {
                const evs = await window.tedJusAPI.chronology.extractFromDoc(activeWorkspaceId, docId);
                setChronology(evs);
              }}
              onExport={(fmt) => {
                if (activeWorkspaceId && activeDocument) {
                  void window.tedJusAPI.export.document({
                    format: fmt,
                    workspaceId: activeWorkspaceId,
                    documentId: activeDocument.id,
                  });
                }
              }}
              onFocusAssistant={() => assistantInputRef.current?.focus()}
              onRunBriefDrafter={() => setExternalDraftPrompt('/brief-section-drafter ')}
              onRunPipeline={() => void handleRunPipeline()}
              chronology={chronology}
              savedCitations={savedCitations}
              pipelineProgress={pipelineProgress}
              chatBusy={chatBusy}
              ocrProgressText={ocrProgressText}
              ocrErrorText={ocrErrorText}
              requestedSubView={requestedSubView}
              onAttachFiles={() => void handleAttachFiles()}
              onDropFiles={(files) => void handleDropFiles(files)}
              onRenameDocument={handleRenameDocument}
              onDeleteDocument={handleDeleteDocument}
              onRunCrossAnalysis={(docIds, analysisType) => void handleRunCrossAnalysis(docIds, analysisType)}
            />
          )}
        </div>

        <RightAssistant
          workspace={activeWorkspace}
          activeDocument={activeDocument}
          messages={messages}
          streamingText={streamingText}
          isBusy={chatBusy}
          skills={catalog?.skills || []}
          agents={catalog?.agents || []}
          settings={settings}
          ollamaModels={ollamaModels}
          omnirouteModels={omnirouteModels}
          omnirouteHealth={omnirouteHealth}
          inputRef={assistantInputRef}
          externalDraftPrompt={externalDraftPrompt}
          onConsumeExternalDraft={() => setExternalDraftPrompt('')}
          onSendMessage={handleSendMessage}
          onClearChat={async () => {
            await window.tedJusAPI.chat.clear(activeWorkspaceId);
            setMessages([]);
          }}
          onChangeEngine={(p, m) => void handleChangeEngine(p, m)}
          onOpenSettings={() => setSettingsOpen(true)}
          onInsertAssistantToDoc={(t) => void handleInsertAssistantToDoc(t)}
        />
      </div>

      <SettingsModal
        isOpen={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={settings}
        omnirouteHealth={omnirouteHealth}
        profiles={catalog?.profiles || []}
        onSaveSettings={async (next) => {
          const saved = await window.tedJusAPI.settings.save(next);
          setSettings(saved);
          const omni = await window.tedJusAPI.settings.checkOmniRouteHealth(
            saved.omnirouteBaseUrl,
            saved.omnirouteApiKey
          );
          setOmnirouteHealth(omni);
          setOmnirouteModels(omni.models || []);
        }}
        onSaveProfile={async (area, md) => {
          await window.tedJusAPI.catalog.saveProfile(area, md);
          const refreshed = await window.tedJusAPI.catalog.get();
          setCatalog(refreshed);
        }}
        onRefreshOllama={async (url) => {
          const list = await window.tedJusAPI.settings.listOllamaModels(url);
          setOllamaModels(list);
          return list;
        }}
        onCheckOmniRoute={async (url, key) => {
          const st = await window.tedJusAPI.settings.checkOmniRouteHealth(url, key);
          setOmnirouteHealth(st);
          if (st.models?.length) setOmnirouteModels(st.models);
          return st;
        }}
        onTestConnection={(next) => window.tedJusAPI.settings.testConnection(next)}
      />
    </div>
  );
};

export default App;
