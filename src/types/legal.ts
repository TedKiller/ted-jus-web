export type LlmProvider = 'omniroute' | 'openai' | 'gemini' | 'vertex' | 'anthropic' | 'ollama' | 'offline';

export type RiskLevel = 'GREEN' | 'YELLOW' | 'RED';

export type OrbState = 'IDLE' | 'LISTENING' | 'THINKING' | 'SPEAKING' | 'EXECUTING';

export type VirtualFolderCategory = 'processos' | 'peticoes' | 'provas' | 'planilhas' | 'imagens';

export type DocumentProcessingStatus = 'LOADING' | 'OCR_PROCESSING' | 'READY' | 'ERROR';

export type CrossAnalysisType = 'evidence-analysis' | 'process-analysis' | 'petition-cross-check';

export interface SkillReference {
  path: string;
  content: string;
}

export interface LegalSkill {
  id: string;
  name: string;
  area: string;
  areaLabel: string;
  description: string;
  argumentHint: string;
  userInvocable: boolean;
  source: string;
  instructions: string;
  references: SkillReference[];
}

export interface LegalAgent {
  id: string;
  name: string;
  area: string;
  areaLabel: string;
  description: string;
  instructions: string;
}

export interface PracticeProfile {
  area: string;
  areaLabel: string;
  hasWorkspace: boolean;
  templateMarkdown: string;
  customMarkdown?: string;
  customizedAt?: string;
}

export interface AreaMeta {
  name: string;
  enName: string;
  hasWorkspace: boolean;
  accent: string;
}

export interface LegalCatalog {
  version: string;
  areas: Record<string, AreaMeta>;
  counts: {
    coreLegalSkills: number;
    complementarySkills: number;
    totalSkills: number;
    totalAgents: number;
    totalProfiles: number;
  };
  skills: LegalSkill[];
  agents: LegalAgent[];
  profiles: PracticeProfile[];
  sharedTemplates: Record<string, string>;
}

export interface Workspace {
  id: string;
  name: string;
  area: string;
  clientName: string;
  caseNumber: string;
  court: string;
  description: string;
  status: string;
  createdAt: string;
  updatedAt: string;
}

export interface ClauseFinding {
  id: string;
  clauseTitle: string;
  sectionRef: string;
  level: RiskLevel;
  excerpt: string;
  rationale: string;
  playbookRule: string;
  suggestedRedline: string;
}

export interface VisionImagePayload {
  mimeType: string;
  base64: string;
  label?: string;
  width?: number;
  height?: number;
}

export interface ImageAnalysisResult {
  documentId: string;
  analysisMarkdown: string;
  findings: ClauseFinding[];
  provider: LlmProvider;
  model: string;
  imageCount: number;
  usedVision: boolean;
}

export interface LegalDocument {
  id: string;
  workspaceId: string;
  title: string;
  docType: 'petition' | 'contract' | 'evidence' | 'transcript' | 'memo' | 'note';
  folderCategory?: VirtualFolderCategory;
  processingStatus?: DocumentProcessingStatus;
  processingError?: string;
  fileSizeBytes?: number;
  fileExt?: string;
  sheetNames?: string[];
  filePath: string;
  mimeType: string;
  contentMarkdown: string;
  ocrText: string;
  pageCount: number;
  thumbnails: string[];
  riskAnalysis: ClauseFinding[];
  createdAt: string;
  updatedAt: string;
}

export interface ChronologyEvent {
  id: string;
  workspaceId: string;
  documentId: string | null;
  eventDate: string;
  title: string;
  description: string;
  significance: 'HIGH' | 'MEDIUM' | 'LOW';
  sourceCitation: string;
  pageRef: string;
  createdAt: string;
}

export interface JurisprudenceResult {
  id: string;
  tribunal: string;
  processNumber: string;
  title: string;
  relator: string;
  date: string;
  ementa: string;
  url: string;
  sourceName: string;
  verified: boolean;
}

export interface ChatMessage {
  id: string;
  workspaceId: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  engineProvider: LlmProvider;
  engineModel: string;
  invokedSkill?: string;
  invokedAgent?: string;
  citations: JurisprudenceResult[];
  createdAt: string;
}

export interface SubagentRun {
  id: string;
  agentId: string;
  workspaceId: string | null;
  status: 'OPERATIONAL' | 'HIGH_LOAD' | 'ALERT' | 'IDLE';
  triggerSource: 'scheduled' | 'manual' | 'mention';
  summary: string;
  alerts: Array<{
    severity: 'INFO' | 'WARN' | 'CRITICAL';
    title: string;
    detail: string;
  }>;
  startedAt: string;
  finishedAt: string;
}

export interface TelemetryLog {
  id: string;
  level: 'INFO' | 'WARN' | 'ALERT' | 'SUCCESS';
  category: string;
  source: string;
  message: string;
  metricValue?: number;
  createdAt: string;
}

export interface OmniRouteHealthStatus {
  online: boolean;
  authenticated: boolean;
  latencyMs: number;
  origin: string;
  dashboardUrl: string;
  message: string;
  models: string[];
}

export interface EngineSettings {
  activeProvider: LlmProvider;
  activeModel: string;
  omnirouteBaseUrl?: string;
  omnirouteApiKey?: string;
  omnirouteModel?: string;
  omnirouteTimeoutMs?: number;
  openaiApiKey: string;
  geminiApiKey: string;
  vertexProjectId?: string;
  vertexLocation?: string;
  vertexServiceAccountJson?: string;
  anthropicApiKey: string;
  ollamaBaseUrl: string;
  ollamaModel: string;
  tavilyApiKey: string;
  userName: string;
  firmName: string;
  oabNumber: string;
  voiceAutoSpeak: boolean;
  backgroundAgentsEnabled: boolean;
  agentIntervalSeconds: number;
}

export interface PipelineProgress {
  stage: 'ocr' | 'facts' | 'jurisprudence' | 'draft' | 'complete' | 'error';
  message: string;
  percent: number;
}
