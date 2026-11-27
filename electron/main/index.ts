import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { app, BrowserWindow, dialog, ipcMain, safeStorage, shell } from 'electron';
import type {
  ChronologyEvent,
  CrossAnalysisType,
  EngineSettings,
  ImageAnalysisResult,
  JurisprudenceResult,
  LegalDocument,
  VirtualFolderCategory,
  Workspace,
} from '../../src/types/legal';
import { AgentOrchestrator } from './agentOrchestrator';
import {
  buildSkillExecutionPrompt,
  buildVirtualFolderCrossPrompt,
  getAgentById,
  getSkillById,
  loadCatalog,
  resolveResourcePath,
} from './catalogService';
import { DatabaseService, SecretProtector } from './database';
import {
  exportAnalysisToXlsx,
  exportExecutiveDeckPptx,
  exportMarkdownToDocx,
  exportMarkdownToPdf,
  extractMultiFormatBuffer,
} from './documentService';
import { searchJurisprudence, TribunalFilter } from './jurisprudenceService';
import {
  checkOmniRouteHealth,
  extractVisionImagesFromDataUrls,
  listOllamaModels,
  listOmniRouteModels,
  pickPreferredLocalModel,
  runLlmCompletion,
  testProviderConnection,
} from './llmService';
import {
  analyzeDocumentPlaybookDeterministic,
  extractChronologyDeterministic,
  runPetitionPipeline,
} from './pipelineService';

let mainWindow: BrowserWindow | null = null;
let db: DatabaseService;
let orchestrator: AgentOrchestrator;
let ocrAssetServer: http.Server | null = null;
let ocrBaseUrl = '';

const OCR_ALLOWED_FILES: Record<string, string> = {
  'worker.min.js': 'application/javascript; charset=utf-8',
  'tesseract-core-simd-lstm.wasm.js': 'application/javascript; charset=utf-8',
  'tesseract-core-simd-lstm.wasm': 'application/wasm',
  'tesseract-core-lstm.wasm.js': 'application/javascript; charset=utf-8',
  'tesseract-core-lstm.wasm': 'application/wasm',
  'por.traineddata.gz': 'application/gzip',
  'eng.traineddata.gz': 'application/gzip',
};

function startOcrAssetServer(): Promise<string> {
  return new Promise((resolve) => {
    const ocrDir = resolveResourcePath('ocr');
    if (!fs.existsSync(ocrDir)) {
      console.warn('[Ted JUS OCR] Pasta resources/ocr não encontrada, OCR usará fallback CDN.');
      resolve('');
      return;
    }

    const server = http.createServer((req, res) => {
      const cleanName = path.basename((req.url || '/').split('?')[0]);
      const mime = OCR_ALLOWED_FILES[cleanName];
      if (!mime) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      const filePath = path.join(ocrDir, cleanName);
      if (!fs.existsSync(filePath)) {
        res.writeHead(404);
        res.end('Missing asset');
        return;
      }
      res.writeHead(200, {
        'Content-Type': mime,
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'public, max-age=3600',
      });
      fs.createReadStream(filePath).pipe(res);
    });

    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (addr && typeof addr === 'object') {
        ocrAssetServer = server;
        ocrBaseUrl = `http://127.0.0.1:${addr.port}`;
        console.log('[Ted JUS OCR] Servidor local ativo em', ocrBaseUrl);
        resolve(ocrBaseUrl);
      } else {
        resolve('');
      }
    });

    server.on('error', (err) => {
      console.error('[Ted JUS OCR] Falha ao iniciar servidor local de OCR:', err);
      resolve('');
    });
  });
}

function createSafeStorageProtector(): SecretProtector {
  return {
    encrypt(plain: string): string {
      if (!plain) return '';
      try {
        if (safeStorage.isEncryptionAvailable()) {
          return `enc:${safeStorage.encryptString(plain).toString('base64')}`;
        }
      } catch {
        // fallback below
      }
      return `b64:${Buffer.from(plain, 'utf-8').toString('base64')}`;
    },
    decrypt(encoded: string): string {
      if (!encoded) return '';
      try {
        if (encoded.startsWith('enc:') && safeStorage.isEncryptionAvailable()) {
          return safeStorage.decryptString(Buffer.from(encoded.slice(4), 'base64'));
        }
        if (encoded.startsWith('b64:')) {
          return Buffer.from(encoded.slice(4), 'base64').toString('utf-8');
        }
      } catch {
        return '';
      }
      return encoded;
    },
  };
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1520,
    height: 940,
    minWidth: 1180,
    minHeight: 740,
    backgroundColor: '#0A0B0D',
    frame: false,
    titleBarStyle: 'hidden',
    icon: path.join(process.cwd(), 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  if (process.env.NODE_ENV === 'development') {
    void mainWindow.loadURL('http://localhost:5173');
  } else {
    void mainWindow.loadFile(path.join(__dirname, '..', '..', '..', 'dist', 'index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function registerIpcHandlers(): void {
  // Window controls
  ipcMain.handle('window:minimize', () => mainWindow?.minimize());
  ipcMain.handle('window:maximize', () => {
    if (!mainWindow) return false;
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
      return false;
    }
    mainWindow.maximize();
    return true;
  });
  ipcMain.handle('window:close', () => mainWindow?.close());
  ipcMain.handle('shell:openExternal', (_e, url: string) => shell.openExternal(url));

  // Catalog (158 skills, 10 agents, 12 profiles)
  ipcMain.handle('catalog:get', () => {
    const catalog = loadCatalog();
    const customProfiles = db.listCustomProfiles();
    return {
      ...catalog,
      profiles: catalog.profiles.map((p) => ({
        ...p,
        customMarkdown: customProfiles[p.area]?.markdown,
        customizedAt: customProfiles[p.area]?.customizedAt,
      })),
    };
  });

  ipcMain.handle('profiles:save', (_e, area: string, markdown: string) => {
    db.saveCustomProfile(area, markdown);
    return db.listCustomProfiles();
  });

  // Workspaces
  ipcMain.handle('workspaces:list', () => db.listWorkspaces());
  ipcMain.handle('workspaces:create', (_e, input: Omit<Workspace, 'id' | 'createdAt' | 'updatedAt'>) =>
    db.createWorkspace(input)
  );
  ipcMain.handle('workspaces:delete', (_e, id: string) => {
    db.deleteWorkspace(id);
    return true;
  });

  // Documents
  ipcMain.handle('documents:list', (_e, workspaceId?: string) => db.listDocuments(workspaceId));
  ipcMain.handle('documents:upsert', (_e, doc: Partial<LegalDocument> & { workspaceId: string; title: string }) =>
    db.upsertDocument(doc)
  );
  ipcMain.handle('documents:rename', (_e, id: string, title: string, folderCategory?: VirtualFolderCategory) =>
    db.renameDocument(id, title, folderCategory)
  );
  ipcMain.handle('documents:delete', (_e, id: string) => {
    db.deleteDocument(id);
    return true;
  });

  ipcMain.handle('documents:analyzePlaybook', (_e, docId: string) => {
    const docs = db.listDocuments();
    const doc = docs.find((d) => d.id === docId);
    if (!doc) throw new Error('Documento não encontrado.');
    const findings = analyzeDocumentPlaybookDeterministic(doc.ocrText || doc.contentMarkdown);
    const updated = db.upsertDocument({ ...doc, riskAnalysis: findings });
    db.addTelemetry('INFO', 'PLAYBOOK', doc.title, `Análise de playbook: ${findings.length} achados classificados.`, findings.length);
    return updated;
  });

  ipcMain.handle('ocr:getBaseUrl', () => ocrBaseUrl);

  ipcMain.handle('documents:analyzeImage', async (_e, payload: {
    workspaceId: string;
    documentId: string;
    prompt?: string;
  }): Promise<ImageAnalysisResult> => {
    const settings = db.getSettings();
    const ws = db.listWorkspaces().find((w) => w.id === payload.workspaceId);
    const doc = db.listDocuments(payload.workspaceId).find((d) => d.id === payload.documentId);
    if (!doc) {
      throw new Error('Nenhum documento ou imagem encontrado para análise.');
    }

    const images = extractVisionImagesFromDataUrls(doc.thumbnails || [], 4);
    if (images.length === 0 && !(doc.ocrText || doc.contentMarkdown || '').trim()) {
      throw new Error('O documento selecionado não contém imagens nem texto OCR extraído para análise.');
    }

    const findings = analyzeDocumentPlaybookDeterministic(doc.ocrText || doc.contentMarkdown);
    const customProfiles = db.listCustomProfiles();
    const area = ws?.area || 'litigation-legal';
    const systemPrompt = buildSkillExecutionPrompt({
      skill: getSkillById('document-to-action-items'),
      workspace: ws,
      customProfileMd: customProfiles[area]?.markdown,
      activeDocTitle: doc.title,
      activeDocExcerpt: doc.ocrText || doc.contentMarkdown,
      userPrompt:
        payload.prompt ||
        'Analise visualmente a(s) imagem(ns) anexada(s) em conjunto com o texto OCR extraído: identifique tipo de documento, órgão/partes, datas, pedidos, assinaturas/carimbos, riscos jurídicos (GREEN/YELLOW/RED) e próximos passos.',
    });

    const userPrompt =
      payload.prompt ||
      `Realize a análise jurídica completa e visual da(s) ${images.length} página(s)/imagem(ns) do anexo "${doc.title}". Compare o conteúdo visual da imagem com o OCR extraído, corrija eventuais falhas de leitura OCR, destaque datas, partes, pedidos, assinaturas/carimbos e classifique riscos.`;

    try {
      const llmRes = await runLlmCompletion({
        settings,
        systemPrompt,
        history: [],
        userMessage: userPrompt,
        images,
      });

      const updatedContent =
        llmRes.usedVision || settings.activeProvider !== 'offline'
          ? `${doc.contentMarkdown ? `${doc.contentMarkdown}\n\n---\n\n` : ''}## Análise Visual por IA (${llmRes.provider.toUpperCase()} • ${llmRes.model})\n\n${llmRes.text}`
          : doc.contentMarkdown;

      db.upsertDocument({
        ...doc,
        contentMarkdown: updatedContent,
        riskAnalysis: findings,
      });

      db.addTelemetry(
        'SUCCESS',
        'VISION_AI',
        `${llmRes.provider}/${llmRes.model}`,
        `Análise de imagem concluída (${images.length} imagem(ns), visão=${llmRes.usedVision}) em "${doc.title}".`,
        images.length
      );

      return {
        documentId: doc.id,
        analysisMarkdown: llmRes.text,
        findings,
        provider: llmRes.provider,
        model: llmRes.model,
        imageCount: images.length,
        usedVision: llmRes.usedVision,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error('[Ted JUS Vision Error]', msg);
      db.addTelemetry('ALERT', 'VISION_AI', `${settings.activeProvider}/${settings.activeModel}`, msg, 0);
      throw new Error(msg);
    }
  });

  ipcMain.handle('documents:pickAndRead', async () => {
    if (!mainWindow) return [];
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Anexar Documentos Jurídicos à Pasta Virtual Inteligente',
      properties: ['openFile', 'multiSelections'],
      filters: [
        {
          name: 'Documentos Jurídicos, Planilhas & Imagens',
          extensions: ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'csv', 'jpg', 'jpeg', 'png', 'webp', 'txt', 'rtf', 'md'],
        },
      ],
    });
    if (res.canceled) return [];

    const out: Array<{
      filePath: string;
      fileName: string;
      ext: string;
      mimeType: string;
      base64: string;
      textContent: string;
      sheetNames?: string[];
      pageCount?: number;
      folderCategory?: VirtualFolderCategory;
      fileSizeBytes?: number;
      error?: string;
    }> = [];

    for (const fp of res.filePaths) {
      const fileName = path.basename(fp);
      const ext = path.extname(fp).toLowerCase().replace('.', '');
      const buf = fs.readFileSync(fp);
      try {
        const extracted = await extractMultiFormatBuffer({ fileName, ext, buffer: buf });
        out.push({
          filePath: fp,
          fileName,
          ext,
          mimeType: extracted.mimeType,
          base64: buf.toString('base64'),
          textContent: extracted.textContent,
          sheetNames: extracted.sheetNames,
          pageCount: extracted.pageCount,
          folderCategory: extracted.folderCategory,
          fileSizeBytes: buf.length,
        });
      } catch (err) {
        out.push({
          filePath: fp,
          fileName,
          ext,
          mimeType: 'application/octet-stream',
          base64: buf.toString('base64'),
          textContent: '',
          fileSizeBytes: buf.length,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
    return out;
  });

  // Chronology
  ipcMain.handle('chronology:list', (_e, workspaceId: string) => db.listChronology(workspaceId));
  ipcMain.handle('chronology:extractFromDoc', (_e, workspaceId: string, documentId: string) => {
    const doc = db.listDocuments(workspaceId).find((d) => d.id === documentId);
    if (!doc) return [];
    const events = extractChronologyDeterministic(doc.ocrText || doc.contentMarkdown, doc.id, doc.title).map((e) => ({
      ...e,
      workspaceId,
    }));
    const existing = db.listChronology(workspaceId);
    const fresh = events.filter((e) => !existing.some((x) => x.eventDate === e.eventDate && x.title === e.title));
    if (fresh.length > 0) {
      db.replaceOrAddChronologyEvents(workspaceId, fresh);
      db.addTelemetry('SUCCESS', 'CHRONOLOGY', doc.title, `${fresh.length} marcos cronológicos extraídos.`, fresh.length);
    }
    return db.listChronology(workspaceId);
  });

  // Jurisprudence & Web search
  ipcMain.handle('jurisprudence:search', async (_e, query: string, tribunal: TribunalFilter) => {
    const settings = db.getSettings();
    const results = await searchJurisprudence(query, tribunal, settings.tavilyApiKey);
    db.addTelemetry('INFO', 'JURISPRUDENCE', tribunal, `Pesquisa web "${query}" retornou ${results.length} resultados.`, results.length);
    return results;
  });
  ipcMain.handle('jurisprudence:listSaved', (_e, workspaceId: string) => db.listSavedCitations(workspaceId));
  ipcMain.handle('jurisprudence:save', (_e, workspaceId: string, cit: JurisprudenceResult) => {
    db.saveCitation(workspaceId, cit);
    return db.listSavedCitations(workspaceId);
  });

  // Exports (.docx, .pdf, .xlsx, .pptx)
  ipcMain.handle('export:document', async (_e, payload: {
    format: 'docx' | 'pdf' | 'xlsx' | 'pptx';
    workspaceId: string;
    documentId: string;
  }) => {
    if (!mainWindow) return null;
    const ws = db.listWorkspaces().find((w) => w.id === payload.workspaceId);
    const doc = db.listDocuments(payload.workspaceId).find((d) => d.id === payload.documentId);
    if (!ws || !doc) throw new Error('Workspace ou documento não encontrado.');

    const defaultName = `${doc.title.replace(/\.[^.]+$/, '').replace(/[^\w\s-]/g, '')}.${payload.format}`;
    const saveRes = await dialog.showSaveDialog(mainWindow, {
      title: `Exportar ${payload.format.toUpperCase()}`,
      defaultPath: defaultName,
      filters: [{ name: payload.format.toUpperCase(), extensions: [payload.format] }],
    });
    if (saveRes.canceled || !saveRes.filePath) return null;

    const settings = db.getSettings();
    const chronology = db.listChronology(ws.id);

    if (payload.format === 'docx') {
      await exportMarkdownToDocx({
        outPath: saveRes.filePath,
        title: doc.title,
        markdown: doc.contentMarkdown || doc.ocrText,
        workspace: ws,
        firmName: settings.firmName,
        oabNumber: settings.oabNumber,
      });
    } else if (payload.format === 'pdf') {
      await exportMarkdownToPdf({
        outPath: saveRes.filePath,
        title: doc.title,
        markdown: doc.contentMarkdown || doc.ocrText,
        workspace: ws,
        firmName: settings.firmName,
        oabNumber: settings.oabNumber,
      });
    } else if (payload.format === 'xlsx') {
      await exportAnalysisToXlsx({
        outPath: saveRes.filePath,
        workspace: ws,
        findings: doc.riskAnalysis,
        chronology,
      });
    } else if (payload.format === 'pptx') {
      await exportExecutiveDeckPptx({
        outPath: saveRes.filePath,
        workspace: ws,
        findings: doc.riskAnalysis,
        chronology,
      });
    }

    db.addTelemetry('SUCCESS', 'EXPORT', payload.format.toUpperCase(), `Exportado para ${path.basename(saveRes.filePath)}`, 1);
    return saveRes.filePath;
  });

  // Petition Pipeline
  ipcMain.handle('pipeline:runPetition', async (_e, payload: {
    workspaceId: string;
    sourceDocumentId: string;
    objective: string;
  }) => {
    const ws = db.listWorkspaces().find((w) => w.id === payload.workspaceId);
    const doc = db.listDocuments(payload.workspaceId).find((d) => d.id === payload.sourceDocumentId);
    if (!ws || !doc) throw new Error('Selecione um workspace e um documento fonte válido.');

    return runPetitionPipeline({
      db,
      workspace: ws,
      sourceDocument: doc,
      objective: payload.objective,
      onProgress: (p) => {
        mainWindow?.webContents.send('pipeline:progress', p);
      },
    });
  });

  // Chat & Multi-LLM with @Agent and /Skill
  ipcMain.handle('chat:list', (_e, workspaceId: string) => db.listMessages(workspaceId));
  ipcMain.handle('chat:clear', (_e, workspaceId: string) => {
    db.clearMessages(workspaceId);
    return true;
  });
  ipcMain.handle('chat:send', async (_e, payload: {
    workspaceId: string;
    message: string;
    activeDocumentId?: string;
    selectedDocumentIds?: string[];
    analysisType?: CrossAnalysisType;
    skillId?: string;
    agentId?: string;
    mode?: 'agent' | 'draft' | 'audit';
  }) => {
    const settings = db.getSettings();
    const ws = db.listWorkspaces().find((w) => w.id === payload.workspaceId);
    const docs = db.listDocuments(payload.workspaceId);
    const activeDoc = docs.find((d) => d.id === payload.activeDocumentId) || docs[0];
    const selectedDocs =
      payload.selectedDocumentIds && payload.selectedDocumentIds.length > 0
        ? docs.filter((d) => payload.selectedDocumentIds!.includes(d.id))
        : [];
    const chronology = db.listChronology(payload.workspaceId);
    const savedCitations = db.listSavedCitations(payload.workspaceId);
    const customProfiles = db.listCustomProfiles();

    // Parse @agent or /skill directly from message if not passed explicitly
    const slashMatch = payload.message.match(/\/([a-z0-9-]+)/i);
    const atMatch = payload.message.match(/@([a-z0-9-]+)/i);
    const resolvedSkill = getSkillById(payload.skillId || slashMatch?.[1] || '');
    const resolvedAgent = getAgentById(payload.agentId || atMatch?.[1] || '');

    const userMsg = db.addMessage({
      workspaceId: payload.workspaceId,
      role: 'user',
      content: payload.message,
      engineProvider: settings.activeProvider,
      engineModel: settings.activeModel,
      invokedSkill: resolvedSkill?.id,
      invokedAgent: resolvedAgent?.id,
      citations: [],
    });

    if (resolvedAgent) {
      await orchestrator.runSingleAgent(resolvedAgent.id, 'mention', payload.workspaceId);
    }

    const area = resolvedSkill?.area || resolvedAgent?.area || ws?.area || 'litigation-legal';
    const chronStr = chronology.map((c) => `- ${c.eventDate}: ${c.title} (${c.sourceCitation})`).join('\n');
    const citsStr = savedCitations.map((c) => `- ${c.tribunal} ${c.processNumber}: ${c.ementa.slice(0, 220)} (${c.url})`).join('\n');

    let systemPrompt = '';
    if (selectedDocs.length > 0 || payload.analysisType) {
      const targetDocs = selectedDocs.length > 0 ? selectedDocs : activeDoc ? [activeDoc] : docs;
      systemPrompt = buildVirtualFolderCrossPrompt({
        analysisType: payload.analysisType,
        workspace: ws,
        selectedDocs: targetDocs,
        customProfileMd: customProfiles[area]?.markdown,
        chronologySummary: chronStr,
        citationsSummary: citsStr,
        userPrompt: payload.message,
      });
    } else {
      const otherDocsContext = docs
        .filter((d) => d.id !== activeDoc?.id)
        .slice(0, 4)
        .map((d) => `### Anexo adicional ("${d.title}"):\n${(d.contentMarkdown || d.ocrText || '').slice(0, 4000)}`)
        .join('\n\n');
      const combinedDocContext = [
        activeDoc ? `### [Arquivo: ${activeDoc.title}]\n${activeDoc.contentMarkdown || activeDoc.ocrText}` : '',
        otherDocsContext,
      ]
        .filter(Boolean)
        .join('\n\n---\n\n');

      systemPrompt = buildSkillExecutionPrompt({
        skill: resolvedSkill,
        agent: resolvedAgent,
        workspace: ws,
        customProfileMd: customProfiles[area]?.markdown,
        activeDocTitle: activeDoc?.title || docs[0]?.title,
        activeDocExcerpt: combinedDocContext,
        chronologySummary: chronStr,
        citationsSummary: citsStr,
        userPrompt: payload.message,
      });
    }

    const history = db.listMessages(payload.workspaceId).slice(0, -1);
    const visionPool =
      selectedDocs.length > 0
        ? selectedDocs.flatMap((d) => d.thumbnails || [])
        : activeDoc?.thumbnails?.length
          ? activeDoc.thumbnails
          : docs.flatMap((d) => d.thumbnails || []);
    const fallbackImages = extractVisionImagesFromDataUrls(visionPool, 4);

    let llmResponse;
    try {
      llmResponse = await runLlmCompletion({
        settings,
        systemPrompt,
        history,
        userMessage: payload.message,
        images: fallbackImages,
        onChunk: (delta) => {
          mainWindow?.webContents.send('chat:chunk', { workspaceId: payload.workspaceId, delta });
        },
      });
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      console.error('[Ted JUS chat:send Error]', errMsg);
      db.addTelemetry('ALERT', 'LLM', `${settings.activeProvider}/${settings.activeModel}`, errMsg, 0);
      const assistantErrMsg = db.addMessage({
        workspaceId: payload.workspaceId,
        role: 'assistant',
        content: `**Erro na execução do motor de IA:** ${errMsg}`,
        engineProvider: settings.activeProvider,
        engineModel: settings.activeModel,
        invokedSkill: resolvedSkill?.id,
        invokedAgent: resolvedAgent?.id,
        citations: [],
      });
      return { userMsg, assistantMsg: assistantErrMsg };
    }

    const assistantMsg = db.addMessage({
      workspaceId: payload.workspaceId,
      role: 'assistant',
      content: llmResponse.text,
      engineProvider: llmResponse.provider,
      engineModel: llmResponse.model,
      invokedSkill: resolvedSkill?.id,
      invokedAgent: resolvedAgent?.id,
      citations: savedCitations.slice(0, 3),
    });

    db.addTelemetry(
      'INFO',
      'LLM',
      `${llmResponse.provider}/${llmResponse.model}`,
      `Resposta gerada (${llmResponse.tokensEstimated} tokens est.` +
        (llmResponse.usedVision ? `, visão=${fallbackImages.length} img` : '') +
        `)` +
        (resolvedSkill ? ` via /${resolvedSkill.id}` : '') +
        (resolvedAgent ? ` + @${resolvedAgent.id}` : ''),
      llmResponse.tokensEstimated
    );

    return { userMsg, assistantMsg };
  });

  // Subagents & Telemetry
  ipcMain.handle('agents:listRuns', () => db.listSubagentRuns(40));
  ipcMain.handle('agents:runOne', (_e, agentId: string, workspaceId?: string) =>
    orchestrator.runSingleAgent(agentId, 'manual', workspaceId)
  );
  ipcMain.handle('agents:runAll', () => orchestrator.runCycle('manual'));
  ipcMain.handle('telemetry:list', () => db.listTelemetry(80));

  // Settings & Ollama / OmniRoute (auto-starts local Ollama when installed and resolves valid local models)
  ipcMain.handle('settings:get', async () => {
    const cur = db.getSettings();
    const hasCloudKey = Boolean(
      cur.openaiApiKey.trim() ||
        cur.geminiApiKey.trim() ||
        cur.anthropicApiKey.trim() ||
        cur.vertexServiceAccountJson?.trim() ||
        cur.omnirouteApiKey?.trim() ||
        cur.activeProvider === 'omniroute'
    );
    if (cur.activeProvider === 'ollama' || (cur.activeProvider === 'offline' && !hasCloudKey)) {
      const models = await listOllamaModels(cur.ollamaBaseUrl, true);
      if (models.length > 0) {
        const isCurrentInstalled = models.some((m) => m === cur.activeModel || m.startsWith(`${cur.activeModel}:`));
        if (cur.activeProvider === 'offline' || !isCurrentInstalled) {
          const preferred = pickPreferredLocalModel(models);
          if (preferred) {
            return db.saveSettings({
              ...cur,
              activeProvider: 'ollama',
              activeModel: preferred,
              ollamaModel: preferred,
            });
          }
        }
      }
    }
    return cur;
  });
  ipcMain.handle('settings:save', (_e, next: EngineSettings) => {
    const saved = db.saveSettings(next);
    orchestrator.startBackgroundLoop();
    return saved;
  });
  ipcMain.handle('ollama:models', (_e, baseUrl: string) => listOllamaModels(baseUrl, true));
  ipcMain.handle('omniroute:health', (_e, baseUrl?: string, apiKey?: string) => {
    const cur = db.getSettings();
    return checkOmniRouteHealth(baseUrl || cur.omnirouteBaseUrl, apiKey ?? cur.omnirouteApiKey);
  });
  ipcMain.handle('omniroute:models', (_e, baseUrl?: string, apiKey?: string) => {
    const cur = db.getSettings();
    return listOmniRouteModels(baseUrl || cur.omnirouteBaseUrl, apiKey ?? cur.omnirouteApiKey);
  });
  ipcMain.handle('settings:testConnection', (_e, next: EngineSettings) => testProviderConnection(next));
}

app.whenReady().then(async () => {
  await startOcrAssetServer();
  const dbPath = path.join(app.getPath('userData'), 'ted-jus.sqlite');
  db = new DatabaseService(dbPath, createSafeStorageProtector());
  await db.init();

  orchestrator = new AgentOrchestrator(db, (payload) => {
    mainWindow?.webContents.send('telemetry:event', payload);
  });

  registerIpcHandlers();
  createWindow();
  orchestrator.startBackgroundLoop();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  orchestrator?.stopBackgroundLoop();
  ocrAssetServer?.close();
  if (process.platform !== 'darwin') app.quit();
});
