import { contextBridge, ipcRenderer } from 'electron';
import type {
  ChatMessage,
  ChronologyEvent,
  CrossAnalysisType,
  EngineSettings,
  ImageAnalysisResult,
  JurisprudenceResult,
  LegalCatalog,
  LegalDocument,
  LlmProvider,
  OmniRouteHealthStatus,
  PipelineProgress,
  SubagentRun,
  TelemetryLog,
  VirtualFolderCategory,
  Workspace,
} from '../../src/types/legal';

const api = {
  window: {
    minimize: () => ipcRenderer.invoke('window:minimize'),
    maximize: (): Promise<boolean> => ipcRenderer.invoke('window:maximize'),
    close: () => ipcRenderer.invoke('window:close'),
    openExternal: (url: string) => ipcRenderer.invoke('shell:openExternal', url),
  },
  catalog: {
    get: (): Promise<LegalCatalog> => ipcRenderer.invoke('catalog:get'),
    saveProfile: (area: string, markdown: string) => ipcRenderer.invoke('profiles:save', area, markdown),
  },
  workspaces: {
    list: (): Promise<Workspace[]> => ipcRenderer.invoke('workspaces:list'),
    create: (input: Omit<Workspace, 'id' | 'createdAt' | 'updatedAt'>): Promise<Workspace> =>
      ipcRenderer.invoke('workspaces:create', input),
    delete: (id: string): Promise<boolean> => ipcRenderer.invoke('workspaces:delete', id),
  },
  documents: {
    list: (workspaceId?: string): Promise<LegalDocument[]> => ipcRenderer.invoke('documents:list', workspaceId),
    upsert: (doc: Partial<LegalDocument> & { workspaceId: string; title: string }): Promise<LegalDocument> =>
      ipcRenderer.invoke('documents:upsert', doc),
    rename: (id: string, title: string, folderCategory?: VirtualFolderCategory): Promise<LegalDocument | undefined> =>
      ipcRenderer.invoke('documents:rename', id, title, folderCategory),
    delete: (id: string): Promise<boolean> => ipcRenderer.invoke('documents:delete', id),
    analyzePlaybook: (docId: string): Promise<LegalDocument> => ipcRenderer.invoke('documents:analyzePlaybook', docId),
    analyzeImage: (payload: {
      workspaceId: string;
      documentId: string;
      prompt?: string;
    }): Promise<ImageAnalysisResult> => ipcRenderer.invoke('documents:analyzeImage', payload),
    pickAndRead: (): Promise<
      Array<{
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
      }>
    > => ipcRenderer.invoke('documents:pickAndRead'),
  },
  chronology: {
    list: (workspaceId: string): Promise<ChronologyEvent[]> => ipcRenderer.invoke('chronology:list', workspaceId),
    extractFromDoc: (workspaceId: string, documentId: string): Promise<ChronologyEvent[]> =>
      ipcRenderer.invoke('chronology:extractFromDoc', workspaceId, documentId),
  },
  jurisprudence: {
    search: (query: string, tribunal: string): Promise<JurisprudenceResult[]> =>
      ipcRenderer.invoke('jurisprudence:search', query, tribunal),
    listSaved: (workspaceId: string): Promise<JurisprudenceResult[]> =>
      ipcRenderer.invoke('jurisprudence:listSaved', workspaceId),
    save: (workspaceId: string, cit: JurisprudenceResult): Promise<JurisprudenceResult[]> =>
      ipcRenderer.invoke('jurisprudence:save', workspaceId, cit),
  },
  export: {
    document: (payload: {
      format: 'docx' | 'pdf' | 'xlsx' | 'pptx';
      workspaceId: string;
      documentId: string;
    }): Promise<string | null> => ipcRenderer.invoke('export:document', payload),
  },
  pipeline: {
    runPetition: (payload: {
      workspaceId: string;
      sourceDocumentId: string;
      objective: string;
    }): Promise<{
      createdPetition: LegalDocument;
      events: ChronologyEvent[];
      citations: JurisprudenceResult[];
    }> => ipcRenderer.invoke('pipeline:runPetition', payload),
    onProgress: (cb: (p: PipelineProgress) => void) => {
      const listener = (_e: unknown, p: PipelineProgress) => cb(p);
      ipcRenderer.on('pipeline:progress', listener);
      return () => ipcRenderer.removeListener('pipeline:progress', listener);
    },
  },
  chat: {
    list: (workspaceId: string): Promise<ChatMessage[]> => ipcRenderer.invoke('chat:list', workspaceId),
    clear: (workspaceId: string): Promise<boolean> => ipcRenderer.invoke('chat:clear', workspaceId),
    send: (payload: {
      workspaceId: string;
      message: string;
      activeDocumentId?: string;
      selectedDocumentIds?: string[];
      analysisType?: CrossAnalysisType;
      skillId?: string;
      agentId?: string;
      mode?: 'agent' | 'draft' | 'audit';
    }): Promise<{ userMsg: ChatMessage; assistantMsg: ChatMessage }> => ipcRenderer.invoke('chat:send', payload),
    onChunk: (cb: (data: { workspaceId: string; delta: string }) => void) => {
      const listener = (_e: unknown, data: { workspaceId: string; delta: string }) => cb(data);
      ipcRenderer.on('chat:chunk', listener);
      return () => ipcRenderer.removeListener('chat:chunk', listener);
    },
  },
  agents: {
    listRuns: (): Promise<SubagentRun[]> => ipcRenderer.invoke('agents:listRuns'),
    runOne: (agentId: string, workspaceId?: string): Promise<SubagentRun> =>
      ipcRenderer.invoke('agents:runOne', agentId, workspaceId),
    runAll: (): Promise<SubagentRun[]> => ipcRenderer.invoke('agents:runAll'),
  },
  telemetry: {
    list: (): Promise<TelemetryLog[]> => ipcRenderer.invoke('telemetry:list'),
    onEvent: (cb: (payload: { run: SubagentRun; log: TelemetryLog }) => void) => {
      const listener = (_e: unknown, payload: { run: SubagentRun; log: TelemetryLog }) => cb(payload);
      ipcRenderer.on('telemetry:event', listener);
      return () => ipcRenderer.removeListener('telemetry:event', listener);
    },
  },
  ocr: {
    getBaseUrl: (): Promise<string> => ipcRenderer.invoke('ocr:getBaseUrl'),
  },
  settings: {
    get: (): Promise<EngineSettings> => ipcRenderer.invoke('settings:get'),
    save: (next: EngineSettings): Promise<EngineSettings> => ipcRenderer.invoke('settings:save', next),
    listOllamaModels: (baseUrl: string): Promise<string[]> => ipcRenderer.invoke('ollama:models', baseUrl),
    checkOmniRouteHealth: (baseUrl?: string, apiKey?: string): Promise<OmniRouteHealthStatus> =>
      ipcRenderer.invoke('omniroute:health', baseUrl, apiKey),
    listOmniRouteModels: (baseUrl?: string, apiKey?: string): Promise<string[]> =>
      ipcRenderer.invoke('omniroute:models', baseUrl, apiKey),
    testConnection: (
      next: EngineSettings
    ): Promise<{ ok: boolean; provider: LlmProvider; message: string; models?: string[] }> =>
      ipcRenderer.invoke('settings:testConnection', next),
  },
};

contextBridge.exposeInMainWorld('tedJusAPI', api);

export type TedJusAPI = typeof api;
