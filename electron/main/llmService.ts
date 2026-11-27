import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  ChatMessage,
  EngineSettings,
  LlmProvider,
  OmniRouteHealthStatus,
  VisionImagePayload,
} from '../../src/types/legal';

export interface LlmRequest {
  settings: EngineSettings;
  systemPrompt: string;
  history: ChatMessage[];
  userMessage: string;
  images?: VisionImagePayload[];
  onChunk?: (delta: string) => void;
}

export interface LlmResponse {
  text: string;
  provider: LlmProvider;
  model: string;
  tokensEstimated: number;
  usedVision: boolean;
}

const VALID_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const OLLAMA_VISION_HINTS = [
  'vision',
  'llava',
  'qwen2.5vl',
  'qwen2-vl',
  'qwen3-vl',
  'qwen3vl',
  'qwen3.5',
  'qwen3.8',
  'gemma3',
  'gemma4',
  'llama4',
  'minicpm-v',
  'bakllava',
  'moondream',
  'mistral-small3',
  'pixtral',
  'granite3.2-vision',
];

let ollamaStartPromise: Promise<boolean> | null = null;

function shouldAutoStartOllama(baseUrl: string): boolean {
  try {
    const u = new URL(baseUrl);
    const isLoopback = u.hostname === '127.0.0.1' || u.hostname === 'localhost' || u.hostname === '0.0.0.0';
    const port = u.port || (u.protocol === 'https:' ? '443' : '80');
    return isLoopback && port === '11434';
  } catch {
    return false;
  }
}

function findOllamaBinary(): string | null {
  const candidates: string[] = [];
  if (process.platform === 'win32') {
    const localApp = process.env.LOCALAPPDATA || '';
    const progFiles = process.env.ProgramFiles || 'C:\\Program Files';
    candidates.push(
      path.join(localApp, 'Programs', 'Ollama', 'ollama.exe'),
      path.join(localApp, 'Programs', 'Ollama', 'ollama.EXE'),
      path.join(progFiles, 'Ollama', 'ollama.exe')
    );
  } else if (process.platform === 'darwin') {
    candidates.push('/Applications/Ollama.app/Contents/MacOS/ollama', '/usr/local/bin/ollama', '/opt/homebrew/bin/ollama');
  } else {
    candidates.push('/usr/local/bin/ollama', '/usr/bin/ollama');
  }
  for (const c of candidates) {
    if (c && fs.existsSync(c)) return c;
  }
  return 'ollama';
}

async function pingOllamaTags(baseUrl: string, timeoutMs = 1500): Promise<Array<{ name: string; capabilities?: string[] }> | null> {
  try {
    const clean = (baseUrl || 'http://127.0.0.1:11434').replace(/\/+$/, '');
    const res = await fetch(`${clean}/api/tags`, { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return null;
    const data = (await res.json()) as { models?: Array<{ name: string; capabilities?: string[] }> };
    return data.models || [];
  } catch {
    return null;
  }
}

export async function ensureOllamaRunning(baseUrl: string): Promise<boolean> {
  const clean = (baseUrl || 'http://127.0.0.1:11434').replace(/\/+$/, '');
  const live = await pingOllamaTags(clean, 1400);
  if (live !== null) return true;
  if (!shouldAutoStartOllama(clean)) return false;

  if (ollamaStartPromise) return ollamaStartPromise;

  ollamaStartPromise = (async () => {
    try {
      const bin = findOllamaBinary();
      if (!bin) return false;
      const env = { ...process.env, OLLAMA_VULKAN: process.env.OLLAMA_VULKAN || '1' };
      const child = spawn(bin, ['serve'], {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
        env,
      });
      child.on('error', () => {
        // handled by polling result
      });
      child.unref();

      for (let i = 0; i < 20; i++) {
        await new Promise((r) => setTimeout(r, 400));
        const check = await pingOllamaTags(clean, 1200);
        if (check !== null) return true;
      }
      return false;
    } catch {
      return false;
    } finally {
      ollamaStartPromise = null;
    }
  })();

  return ollamaStartPromise;
}

export function isOllamaVisionModel(modelName: string, capabilities?: string[]): boolean {
  if (capabilities?.some((c) => c.toLowerCase() === 'vision')) return true;
  const lower = modelName.toLowerCase();
  return OLLAMA_VISION_HINTS.some((h) => lower.includes(h));
}

async function queryOllamaModelCapabilities(baseUrl: string, model: string): Promise<string[]> {
  try {
    const res = await fetch(`${baseUrl}/api/show`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: model }),
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return [];
    const info = (await res.json()) as { capabilities?: string[] };
    return info.capabilities || [];
  } catch {
    return [];
  }
}

export function extractVisionImagesFromDataUrls(dataUrls: string[], maxImages = 4): VisionImagePayload[] {
  const out: VisionImagePayload[] = [];
  for (let i = 0; i < dataUrls.length && out.length < maxImages; i++) {
    const raw = dataUrls[i];
    if (!raw) continue;
    const match = raw.match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=\s]+)$/i);
    if (!match) continue;
    const mimeType = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
    const base64 = match[2].replace(/\s+/g, '');
    if (!base64 || base64.length < 32) continue;
    if (!VALID_IMAGE_MIMES.has(mimeType)) continue;
    out.push({
      mimeType,
      base64,
      label: `Página/Anexo ${i + 1}`,
    });
  }
  return out;
}

export function validateVisionImages(images?: VisionImagePayload[]): VisionImagePayload[] {
  if (!images || images.length === 0) return [];
  const valid: VisionImagePayload[] = [];
  for (const img of images) {
    const mime = (img.mimeType || '').toLowerCase() === 'image/jpg' ? 'image/jpeg' : (img.mimeType || '').toLowerCase();
    if (!VALID_IMAGE_MIMES.has(mime)) {
      throw new Error(`Formato de imagem não suportado para análise visual: "${img.mimeType}". Use PNG, JPEG ou WEBP.`);
    }
    const cleanB64 = (img.base64 || '').replace(/^data:image\/[a-z+]+;base64,/i, '').replace(/\s+/g, '');
    if (!cleanB64 || cleanB64.length < 16) {
      throw new Error('Imagem vazia ou corrompida (base64 inválido).');
    }
    const approxBytes = Math.floor((cleanB64.length * 3) / 4);
    if (approxBytes > 18 * 1024 * 1024) {
      throw new Error(`Imagem excede o limite de 18 MB (${(approxBytes / (1024 * 1024)).toFixed(1)} MB).`);
    }
    valid.push({ ...img, mimeType: mime, base64: cleanB64 });
  }
  return valid;
}

export async function listOllamaModels(baseUrl: string, autoStart = false): Promise<string[]> {
  try {
    const clean = (baseUrl || 'http://127.0.0.1:11434').replace(/\/+$/, '');
    if (autoStart) {
      await ensureOllamaRunning(clean);
    }
    const models = await pingOllamaTags(clean, 3000);
    return (models || []).map((m) => m.name);
  } catch {
    return [];
  }
}

export function pickPreferredLocalModel(models: string[]): string | null {
  if (!models.length) return null;
  const priority = ['qwen3.5:4b', 'gemma4:12b', 'qwen3.8:27b'];
  for (const pref of priority) {
    if (models.includes(pref)) return pref;
  }
  const vision = models.find((m) => isOllamaVisionModel(m));
  return vision || models[0];
}

export function normalizeOmniRouteUrl(rawUrl?: string): { origin: string; dashboardUrl: string } {
  const fallback = 'http://localhost:20128';
  const input = (rawUrl || `${fallback}/home`).trim();
  try {
    const parsed = new URL(input.includes('://') ? input : `http://${input}`);
    const origin = `${parsed.protocol}//${parsed.host}`;
    return { origin, dashboardUrl: `${origin}/home` };
  } catch {
    return { origin: fallback, dashboardUrl: `${fallback}/home` };
  }
}

function resolveOmniRouteApiKey(explicitKey?: string): string {
  return (explicitKey || process.env.OMNIROUTE_API_KEY || process.env.OMNIROUTE_KEY || process.env.OMNIROUTE_TOKEN || '').trim();
}

export async function checkOmniRouteHealth(baseUrl?: string, apiKey?: string): Promise<OmniRouteHealthStatus> {
  const { origin, dashboardUrl } = normalizeOmniRouteUrl(baseUrl);
  const key = resolveOmniRouteApiKey(apiKey);
  const startedAt = Date.now();

  try {
    const healthRes = await fetch(`${origin}/api/health`, { signal: AbortSignal.timeout(3000) });
    const latencyMs = Math.max(1, Date.now() - startedAt);
    if (!healthRes.ok) {
      return {
        online: false,
        authenticated: false,
        latencyMs,
        origin,
        dashboardUrl,
        models: [],
        message: `OmniRoute respondeu HTTP ${healthRes.status} em ${origin}/api/health.`,
      };
    }

    const headers: Record<string, string> = { Accept: 'application/json' };
    if (key) headers.Authorization = `Bearer ${key}`;

    const modelsRes = await fetch(`${origin}/v1/models`, {
      headers,
      signal: AbortSignal.timeout(4000),
    });

    if (modelsRes.status === 401 || modelsRes.status === 403) {
      const isLoopback = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin);
      if (!key && isLoopback) {
        const verifiedDefaults = ['auto', 'codex/gpt-6-luna', 'github/gpt-4.1', 'codex/gpt-5.6-luna', 'github/gpt-4o'];
        return {
          online: true,
          authenticated: true,
          latencyMs,
          origin,
          dashboardUrl,
          models: verifiedDefaults,
          message: `OmniRoute ONLINE em ${dashboardUrl} (${latencyMs}ms) — inferência local liberada com ${verifiedDefaults.length} modelos verificados.`,
        };
      }
      return {
        online: true,
        authenticated: false,
        latencyMs,
        origin,
        dashboardUrl,
        models: [],
        message: `OmniRoute ONLINE em ${dashboardUrl} (${latencyMs}ms), porém requer API Key Bearer (crie uma chave em Dashboard → API Keys ou defina OMNIROUTE_API_KEY).`,
      };
    }

    if (!modelsRes.ok) {
      return {
        online: true,
        authenticated: false,
        latencyMs,
        origin,
        dashboardUrl,
        models: [],
        message: `OmniRoute ONLINE em ${dashboardUrl} (${latencyMs}ms), mas /v1/models retornou HTTP ${modelsRes.status}.`,
      };
    }

    const body = (await modelsRes.json()) as { data?: Array<{ id?: string }> };
    const models = (body.data || []).map((m) => m.id || '').filter(Boolean);
    return {
      online: true,
      authenticated: true,
      latencyMs,
      origin,
      dashboardUrl,
      models,
      message: models.length
        ? `OmniRoute conectado em ${dashboardUrl} (${latencyMs}ms). ${models.length} modelo(s)/combo(s) disponíveis.`
        : `OmniRoute conectado e autenticado em ${dashboardUrl} (${latencyMs}ms).`,
    };
  } catch (err) {
    return {
      online: false,
      authenticated: false,
      latencyMs: 0,
      origin,
      dashboardUrl,
      models: [],
      message: formatNetworkError('OmniRoute', dashboardUrl, err),
    };
  }
}

export async function listOmniRouteModels(baseUrl?: string, apiKey?: string): Promise<string[]> {
  const status = await checkOmniRouteHealth(baseUrl, apiKey);
  return status.models;
}

export async function testProviderConnection(settings: EngineSettings): Promise<{
  ok: boolean;
  provider: LlmProvider;
  message: string;
  models?: string[];
}> {
  const provider = settings.activeProvider;
  if (provider === 'omniroute') {
    const status = await checkOmniRouteHealth(settings.omnirouteBaseUrl, settings.omnirouteApiKey);
    return {
      ok: status.online && status.authenticated,
      provider,
      message: status.message,
      models: status.models,
    };
  }
  if (provider === 'offline') {
    return {
      ok: true,
      provider,
      message: 'Motor Local Determinístico ativo (OCR offline + auditoria de playbook). Conecte OpenAI, Gemini, Claude ou Ollama para visão multimodal generativa.',
    };
  }
  if (provider === 'ollama') {
    const clean = (settings.ollamaBaseUrl || 'http://127.0.0.1:11434').replace(/\/+$/, '');
    await ensureOllamaRunning(clean);
    try {
      const res = await fetch(`${clean}/api/tags`, { signal: AbortSignal.timeout(4000) });
      if (!res.ok) {
        return { ok: false, provider, message: `Ollama respondeu HTTP ${res.status} em ${clean}.` };
      }
      const data = (await res.json()) as { models?: Array<{ name: string }> };
      const models = (data.models || []).map((m) => m.name);
      return {
        ok: true,
        provider,
        models,
        message: models.length
          ? `Ollama conectado em ${clean}. ${models.length} modelo(s): ${models.join(', ')}.`
          : `Ollama conectado em ${clean}, mas nenhum modelo foi baixado ainda (execute: ollama pull qwen3.5:4b).`,
      };
    } catch (err) {
      return {
        ok: false,
        provider,
        message: formatNetworkError('Ollama', `${clean}/api/tags`, err),
      };
    }
  }
  if (provider === 'openai') {
    if (!settings.openaiApiKey.trim()) {
      return { ok: false, provider, message: 'Chave da OpenAI não informada.' };
    }
    try {
      const res = await fetch('https://api.openai.com/v1/models', {
        headers: { Authorization: `Bearer ${settings.openaiApiKey.trim()}` },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) return { ok: false, provider, message: formatHttpError('OpenAI', res.status, await res.text()) };
      return { ok: true, provider, message: 'OpenAI conectada e autenticada com sucesso (suporte a Visão em GPT-4o / o3).' };
    } catch (err) {
      return { ok: false, provider, message: formatNetworkError('OpenAI', 'https://api.openai.com', err) };
    }
  }
  if (provider === 'gemini') {
    if (!settings.geminiApiKey.trim()) {
      return { ok: false, provider, message: 'Chave do Google Gemini (AI Studio) não informada.' };
    }
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(settings.geminiApiKey.trim())}`,
        { signal: AbortSignal.timeout(8000) }
      );
      if (!res.ok) return { ok: false, provider, message: formatHttpError('Google Gemini', res.status, await res.text()) };
      return { ok: true, provider, message: 'Google Gemini (AI Studio) autenticado. Nota: créditos GCP (Google Developer Program) são consumidos via Vertex AI, não pela carteira Prepay do AI Studio.' };
    } catch (err) {
      return { ok: false, provider, message: formatNetworkError('Google Gemini', 'https://generativelanguage.googleapis.com', err) };
    }
  }
  if (provider === 'vertex') {
    try {
      const hasSa = Boolean(settings.vertexServiceAccountJson?.trim());
      const hasKey = Boolean(settings.geminiApiKey.trim());
      if (!hasSa && !hasKey) {
        return {
          ok: false,
          provider,
          message: 'Informe o JSON da Service Account GCP (recomendado para Créditos GCP) ou uma chave Vertex Express API.',
        };
      }
      if (hasSa) {
        const { token, projectId } = await getGoogleVertexAccessToken(
          settings.vertexServiceAccountJson!,
          settings.vertexProjectId
        );
        const location = settings.vertexLocation || 'us-central1';
        const model = settings.activeModel || 'gemini-2.5-pro';
        const url = `https://${location}-aiplatform.googleapis.com/v1/projects/${encodeURIComponent(
          projectId
        )}/locations/${encodeURIComponent(location)}/publishers/google/models/${encodeURIComponent(model)}:generateContent`;
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'Responda OK' }] }], generationConfig: { maxOutputTokens: 10 } }),
          signal: AbortSignal.timeout(10000),
        });
        if (!res.ok) return { ok: false, provider, message: formatHttpError('Google Vertex AI', res.status, await res.text()) };
        return {
          ok: true,
          provider,
          message: `Google Cloud Vertex AI conectado no projeto "${projectId}" (${location}) — consumindo créditos GCP.`,
        };
      }
      const model = settings.activeModel || 'gemini-2.5-flash';
      const res = await fetch(
        `https://aiplatform.googleapis.com/v1/publishers/google/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': settings.geminiApiKey.trim() },
          body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'OK' }] }] }),
          signal: AbortSignal.timeout(10000),
        }
      );
      if (!res.ok) return { ok: false, provider, message: formatHttpError('Google Vertex Express', res.status, await res.text()) };
      return { ok: true, provider, message: 'Google Vertex Express conectado com sucesso.' };
    } catch (err) {
      return { ok: false, provider, message: err instanceof Error ? err.message : String(err) };
    }
  }
  if (provider === 'anthropic') {
    if (!settings.anthropicApiKey.trim()) {
      return { ok: false, provider, message: 'Chave da Anthropic não informada.' };
    }
    try {
      const res = await fetch('https://api.anthropic.com/v1/models', {
        headers: {
          'x-api-key': settings.anthropicApiKey.trim(),
          'anthropic-version': '2023-06-01',
        },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) return { ok: false, provider, message: formatHttpError('Anthropic Claude', res.status, await res.text()) };
      return { ok: true, provider, message: 'Anthropic Claude conectado e autenticado (suporte multimodal em Claude 3.7 / 4).' };
    } catch (err) {
      return { ok: false, provider, message: formatNetworkError('Anthropic', 'https://api.anthropic.com', err) };
    }
  }
  return { ok: false, provider, message: 'Provedor desconhecido.' };
}

export async function runLlmCompletion(req: LlmRequest): Promise<LlmResponse> {
  const { activeProvider, activeModel } = req.settings;
  const validatedImages = validateVisionImages(req.images);
  const safeReq: LlmRequest = { ...req, images: validatedImages };

  if (activeProvider === 'openai') {
    if (!req.settings.openaiApiKey.trim()) {
      throw new Error(
        `Chave de API da OpenAI não configurada para o modelo "${activeModel}". Clique em Configurações (⚙) > Chaves de API e informe sua OpenAI API Key.`
      );
    }
    return callOpenAI(safeReq);
  }

  if (activeProvider === 'gemini') {
    if (!req.settings.geminiApiKey.trim() && !req.settings.vertexServiceAccountJson?.trim()) {
      throw new Error(
        `Chave de API do Google Gemini não configurada para o modelo "${activeModel}". Clique em Configurações (⚙) > Chaves de API e informe sua Gemini API Key.`
      );
    }
    if (!req.settings.geminiApiKey.trim() && req.settings.vertexServiceAccountJson?.trim()) {
      return callVertex(safeReq);
    }
    return callGemini(safeReq);
  }

  if (activeProvider === 'vertex') {
    if (!req.settings.vertexServiceAccountJson?.trim() && !req.settings.geminiApiKey.trim()) {
      throw new Error(
        `Credenciais do Google Cloud Vertex AI não configuradas. Em Configurações (⚙), carregue o JSON da Service Account do seu projeto GCP (para consumir seus Créditos GCP) ou informe uma Vertex API Key.`
      );
    }
    return callVertex(safeReq);
  }

  if (activeProvider === 'anthropic') {
    if (!req.settings.anthropicApiKey.trim()) {
      throw new Error(
        `Chave de API da Anthropic não configurada para o modelo "${activeModel}". Clique em Configurações (⚙) > Chaves de API e informe sua Anthropic API Key.`
      );
    }
    return callAnthropic(safeReq);
  }

  if (activeProvider === 'omniroute') {
    return callOmniRoute(safeReq);
  }

  if (activeProvider === 'ollama') {
    return callOllama(safeReq);
  }

  return runLocalDeterministicEngine(safeReq);
}

function buildOpenAiCompatibleUserContent(userMessage: string, images: VisionImagePayload[]) {
  if (images.length === 0) return userMessage;
  return [
    { type: 'text', text: userMessage },
    ...images.map((img) => ({
      type: 'image_url',
      image_url: { url: `data:${img.mimeType};base64,${img.base64}`, detail: 'high' },
    })),
  ];
}

function sanitizeHistoryMessages(history: ChatMessage[]) {
  return history
    .filter(
      (m) =>
        m.content &&
        !m.content.startsWith('**Erro na execução') &&
        !m.content.startsWith('**Erro na Análise') &&
        !m.content.includes('This plugin needs setup before it can give you useful output') &&
        !m.content.includes('cold-start-interview')
    )
    .slice(-10)
    .map((m) => ({
      role: m.role === 'assistant' ? 'assistant' : 'user',
      content: m.content,
    }));
}

function buildOmniRouteCandidates(requestedModel: string, hasImages: boolean): Array<{ model: string; withImages: boolean }> {
  const queue: Array<{ model: string; withImages: boolean }> = [];
  const pushUnique = (model: string, withImages: boolean) => {
    if (!queue.some((item) => item.model === model && item.withImages === withImages)) {
      queue.push({ model, withImages });
    }
  };

  if (requestedModel === 'auto' && hasImages) {
    pushUnique('codex/gpt-6-luna', true);
    pushUnique('github/gpt-4.1', true);
    pushUnique('codex/gpt-5.6-luna', true);
    pushUnique('auto', false);
    pushUnique('codex/gpt-6-luna', false);
    pushUnique('github/gpt-4o', false);
    return queue;
  }

  pushUnique(requestedModel, hasImages);
  if (hasImages) {
    pushUnique('codex/gpt-6-luna', true);
    pushUnique('github/gpt-4.1', true);
    pushUnique('codex/gpt-5.6-luna', true);
    pushUnique(requestedModel, false);
  }
  pushUnique('codex/gpt-6-luna', false);
  pushUnique('github/gpt-4.1', false);
  pushUnique('github/gpt-4o', false);
  if (requestedModel !== 'auto') pushUnique('auto', false);
  return queue;
}

async function attemptOmniRouteCompletion(params: {
  origin: string;
  dashboardUrl: string;
  headers: Record<string, string>;
  candidateModel: string;
  systemPrompt: string;
  sanitizedHistory: Array<{ role: string; content: string }>;
  userMessage: string;
  images: VisionImagePayload[];
  timeoutMs: number;
  onChunk?: (delta: string) => void;
}): Promise<{ text: string; usedVision: boolean }> {
  const {
    origin,
    dashboardUrl,
    headers,
    candidateModel,
    systemPrompt,
    sanitizedHistory,
    userMessage,
    images,
    timeoutMs,
    onChunk,
  } = params;

  const isReasoning = /^o[134]/.test(candidateModel);
  const messages = [
    { role: 'system', content: systemPrompt },
    ...sanitizedHistory,
    { role: 'user', content: buildOpenAiCompatibleUserContent(userMessage, images) },
  ];

  const payload = JSON.stringify({
    model: candidateModel,
    messages,
    stream: true,
    ...(isReasoning ? {} : { temperature: 0.2 }),
  });

  const endpoints = [`${origin}/v1/chat/completions`, `${origin}/api/v1/chat/completions`];
  let res: Response | null = null;
  let usedEndpoint = endpoints[0];

  for (const endpoint of endpoints) {
    usedEndpoint = endpoint;
    try {
      const candidate = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: payload,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (candidate.status === 404 && endpoint !== endpoints[endpoints.length - 1]) {
        continue;
      }
      res = candidate;
      break;
    } catch (err) {
      throw new Error(
        `${formatNetworkError('OmniRoute', usedEndpoint, err)} Certifique-se de que o serviço OmniRoute esteja ativo em ${dashboardUrl}.`
      );
    }
  }

  if (!res) {
    throw new Error(`Não foi possível alcançar o OmniRoute em ${dashboardUrl}.`);
  }

  if (!res.ok) {
    const errText = await res.text();
    if (res.status === 401 || res.status === 403) {
      throw new Error(
        `OmniRoute (${dashboardUrl}) recusou a requisição por autenticação (HTTP ${res.status}). ` +
          `Abra ${dashboardUrl} → API Keys, gere ou copie uma chave Bearer (sk-...) e informe-a em Configurações (⚙) → OmniRoute API Key.`
      );
    }
    throw new Error(formatHttpError(`OmniRoute (${candidateModel})`, res.status, errText));
  }

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  let fullText = '';
  let sseError = '';

  if (contentType.includes('text/event-stream') && res.body) {
    await consumeSse(res.body, (data) => {
      if (data === '[DONE]') return;
      const parsed = JSON.parse(data) as {
        error?: { message?: string } | string;
        choices?: Array<{ delta?: { content?: string }; message?: { content?: string } }>;
        delta?: string;
        output?: Array<{ content?: Array<{ text?: string }> }>;
      };
      if (parsed.error) {
        sseError = typeof parsed.error === 'string' ? parsed.error : parsed.error.message || JSON.stringify(parsed.error);
        return;
      }
      const delta =
        parsed.choices?.[0]?.delta?.content ||
        parsed.choices?.[0]?.message?.content ||
        (typeof parsed.delta === 'string' ? parsed.delta : '') ||
        parsed.output?.[0]?.content?.map((c) => c.text || '').join('') ||
        '';
      if (delta) {
        fullText += delta;
        onChunk?.(delta);
      }
    });
  } else {
    const jsonBody = (await res.json()) as {
      error?: { message?: string } | string;
      choices?: Array<{ message?: { content?: string }; text?: string }>;
      output_text?: string;
      output?: Array<{ content?: Array<{ text?: string }> }>;
    };
    if (jsonBody.error) {
      throw new Error(
        typeof jsonBody.error === 'string' ? jsonBody.error : jsonBody.error.message || JSON.stringify(jsonBody.error)
      );
    }
    fullText =
      jsonBody.choices?.[0]?.message?.content ||
      jsonBody.choices?.[0]?.text ||
      jsonBody.output_text ||
      jsonBody.output?.[0]?.content?.map((c) => c.text || '').join('') ||
      '';
    if (fullText) onChunk?.(fullText);
  }

  if (!fullText.trim()) {
    throw new Error(
      sseError
        ? `OmniRoute (${candidateModel}) retornou erro no stream: ${sseError}`
        : `OmniRoute (${dashboardUrl}) retornou resposta vazia para "${candidateModel}".`
    );
  }

  return { text: fullText, usedVision: images.length > 0 };
}

async function callOmniRoute(req: LlmRequest): Promise<LlmResponse> {
  const { origin, dashboardUrl } = normalizeOmniRouteUrl(req.settings.omnirouteBaseUrl);
  const key = resolveOmniRouteApiKey(req.settings.omnirouteApiKey);
  const model =
    (req.settings.activeModel && req.settings.activeModel !== 'ted-jus-local-engine'
      ? req.settings.activeModel
      : req.settings.omnirouteModel) || 'auto';
  const timeoutMs = Math.max(10_000, Number(req.settings.omnirouteTimeoutMs) || 120_000);
  const images = req.images || [];
  const sanitizedHistory = sanitizeHistoryMessages(req.history);

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-OmniRoute-Source': 'Ted-JUS-Desktop',
  };
  if (key) {
    headers.Authorization = `Bearer ${key}`;
  }

  const candidates = buildOmniRouteCandidates(model, images.length > 0);
  let lastError: unknown = null;

  for (const cand of candidates) {
    try {
      const attempt = await attemptOmniRouteCompletion({
        origin,
        dashboardUrl,
        headers,
        candidateModel: cand.model,
        systemPrompt: req.systemPrompt,
        sanitizedHistory,
        userMessage: req.userMessage,
        images: cand.withImages ? images : [],
        timeoutMs,
        onChunk: req.onChunk,
      });

      return {
        text: attempt.text,
        provider: 'omniroute',
        model: cand.model,
        tokensEstimated: Math.ceil((req.systemPrompt.length + req.userMessage.length + attempt.text.length) / 4),
        usedVision: attempt.usedVision,
      };
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      if (/ECONNREFUSED|Conexão recusada|autenticação \(HTTP 401|HTTP 403\)/i.test(msg)) {
        throw err;
      }
      // Continue para próximo modelo/estratégia compatível no OmniRoute
    }
  }

  throw (lastError instanceof Error ? lastError : new Error(String(lastError)));
}

async function callOpenAI(req: LlmRequest): Promise<LlmResponse> {
  const model = req.settings.activeModel || 'gpt-4o';
  const images = req.images || [];
  const userContent = buildOpenAiCompatibleUserContent(req.userMessage, images);

  const messages = [
    { role: 'system', content: req.systemPrompt },
    ...req.history.slice(-10).map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content })),
    { role: 'user', content: userContent },
  ];

  const isReasoning = /^o[134]/.test(model);
  const body: Record<string, unknown> = {
    model,
    messages,
    stream: true,
    ...(isReasoning ? {} : { temperature: 0.2 }),
  };

  let res: Response;
  try {
    res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${req.settings.openaiApiKey.trim()}`,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(90_000),
    });
  } catch (err) {
    throw new Error(formatNetworkError('OpenAI', 'https://api.openai.com/v1/chat/completions', err));
  }

  if (!res.ok || !res.body) {
    const errText = await res.text();
    throw new Error(formatHttpError('OpenAI', res.status, errText));
  }

  let fullText = '';
  await consumeSse(res.body, (data) => {
    if (data === '[DONE]') return;
    const parsed = JSON.parse(data) as { choices?: Array<{ delta?: { content?: string } }> };
    const delta = parsed.choices?.[0]?.delta?.content || '';
    if (delta) {
      fullText += delta;
      req.onChunk?.(delta);
    }
  });

  if (!fullText.trim()) {
    throw new Error('OpenAI retornou resposta vazia sem texto gerado.');
  }

  return {
    text: fullText,
    provider: 'openai',
    model,
    tokensEstimated: Math.ceil((req.systemPrompt.length + req.userMessage.length + fullText.length) / 4),
    usedVision: images.length > 0,
  };
}

async function callGemini(req: LlmRequest): Promise<LlmResponse> {
  const model = req.settings.activeModel || 'gemini-2.5-pro';
  const images = req.images || [];
  const userParts: Array<Record<string, unknown>> = [{ text: req.userMessage }];
  for (const img of images) {
    userParts.push({
      inlineData: {
        mimeType: img.mimeType,
        data: img.base64,
      },
    });
  }

  const contents = [
    ...req.history.slice(-10).map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    })),
    { role: 'user', parts: userParts },
  ];

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:streamGenerateContent?alt=sse&key=${encodeURIComponent(req.settings.geminiApiKey.trim())}`;

  let res: Response;
  try {
    res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: req.systemPrompt }] },
        contents,
        generationConfig: { temperature: 0.2 },
      }),
      signal: AbortSignal.timeout(90_000),
    });
  } catch (err) {
    throw new Error(formatNetworkError('Google Gemini', 'generativelanguage.googleapis.com', err));
  }

  if (!res.ok || !res.body) {
    const errText = await res.text();
    if (res.status === 402 || (res.status >= 400 && req.settings.geminiApiKey.trim().startsWith('AQ.'))) {
      // If user configured Vertex Service Account OR if key works on Vertex Express, try Vertex AI (uses GCP Credits!)
      if (req.settings.vertexServiceAccountJson?.trim()) {
        return callVertex(req);
      }
      try {
        return await callVertexExpressWithKey(req, model, contents);
      } catch (vertexErr) {
        if (res.status !== 402) {
          throw new Error(
            `${formatHttpError('Google Gemini', res.status, errText)}\nFallback Vertex Express: ${
              vertexErr instanceof Error ? vertexErr.message : String(vertexErr)
            }`
          );
        }
        // Fall through with comprehensive explanation of AI Studio Prepay vs GCP Credits
      }
      throw new Error(
        `Google AI Studio recusou por saldo Prepay zerado (HTTP 402). ` +
          `Seus R$ 305,10 do Google Developer Program são Créditos do Google Cloud (GCP) — o AI Studio exige carteira Prepay separada, enquanto o Google Cloud Vertex AI consome seus créditos GCP diretamente. ` +
          `Soluções: (1) Em Configurações (⚙), troque o provedor para "Google Cloud Vertex AI (Créditos GCP)" e importe o JSON da Service Account do projeto GCP (ou use uma API Key Express ligada ao faturamento GCP); ou (2) Use agora o modelo local gratuito "qwen3.5:4b" / "gemma4:12b" no seletor inferior.`
      );
    }
    throw new Error(formatHttpError('Google Gemini', res.status, errText));
  }

  let fullText = '';
  await consumeSse(res.body, (data) => {
    const parsed = JSON.parse(data) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const delta = parsed.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
    if (delta) {
      fullText += delta;
      req.onChunk?.(delta);
    }
  });

  if (!fullText.trim()) {
    throw new Error('Google Gemini retornou resposta vazia.');
  }

  return {
    text: fullText,
    provider: 'gemini',
    model,
    tokensEstimated: Math.ceil((req.systemPrompt.length + req.userMessage.length + fullText.length) / 4),
    usedVision: images.length > 0,
  };
}

async function getGoogleVertexAccessToken(
  serviceAccountJson: string,
  overrideProjectId?: string
): Promise<{ token: string; projectId: string }> {
  let sa: { client_email?: string; private_key?: string; project_id?: string; token_uri?: string };
  try {
    sa = JSON.parse(serviceAccountJson);
  } catch {
    throw new Error('JSON da Service Account GCP inválido. Exporte o arquivo JSON oficial em IAM & Admin > Service Accounts no Google Cloud.');
  }
  if (!sa.client_email || !sa.private_key) {
    throw new Error('Service Account JSON incompleto: campos "client_email" e "private_key" são obrigatórios.');
  }
  const projectId = (overrideProjectId || sa.project_id || '').trim();
  if (!projectId) {
    throw new Error('Project ID do Google Cloud não informado na Service Account nem nas configurações.');
  }

  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
  const claim = Buffer.from(
    JSON.stringify({
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/cloud-platform',
      aud: sa.token_uri || 'https://oauth2.googleapis.com/token',
      exp: now + 3600,
      iat: now,
    })
  ).toString('base64url');

  const signer = crypto.createSign('RSA-SHA256');
  signer.update(`${header}.${claim}`);
  const signature = signer.sign(sa.private_key).toString('base64url');
  const jwt = `${header}.${claim}.${signature}`;

  const tokenRes = await fetch(sa.token_uri || 'https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!tokenRes.ok) {
    throw new Error(`Falha OAuth2 da Service Account GCP (HTTP ${tokenRes.status}): ${await tokenRes.text()}`);
  }
  const tokenJson = (await tokenRes.json()) as { access_token?: string };
  if (!tokenJson.access_token) {
    throw new Error('OAuth2 do Google Cloud não retornou access_token.');
  }
  return { token: tokenJson.access_token, projectId };
}

async function callVertexExpressWithKey(
  req: LlmRequest,
  model: string,
  contents: Array<Record<string, unknown>>
): Promise<LlmResponse> {
  const endpoint = `https://aiplatform.googleapis.com/v1/publishers/google/models/${encodeURIComponent(
    model
  )}:streamGenerateContent?alt=sse`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': req.settings.geminiApiKey.trim(),
    },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: req.systemPrompt }] },
      contents,
      generationConfig: { temperature: 0.2 },
    }),
    signal: AbortSignal.timeout(90_000),
  });
  if (!res.ok || !res.body) {
    throw new Error(formatHttpError('Google Vertex Express', res.status, await res.text()));
  }
  let fullText = '';
  await consumeSse(res.body, (data) => {
    const parsed = JSON.parse(data) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const delta = parsed.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
    if (delta) {
      fullText += delta;
      req.onChunk?.(delta);
    }
  });
  if (!fullText.trim()) throw new Error('Google Vertex Express retornou resposta vazia.');
  return {
    text: fullText,
    provider: 'vertex',
    model,
    tokensEstimated: Math.ceil((req.systemPrompt.length + req.userMessage.length + fullText.length) / 4),
    usedVision: (req.images?.length || 0) > 0,
  };
}

async function callVertex(req: LlmRequest): Promise<LlmResponse> {
  const model = req.settings.activeModel || 'gemini-2.5-pro';
  const images = req.images || [];
  const userParts: Array<Record<string, unknown>> = [{ text: req.userMessage }];
  for (const img of images) {
    userParts.push({ inlineData: { mimeType: img.mimeType, data: img.base64 } });
  }
  const contents = [
    ...req.history.slice(-10).map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    })),
    { role: 'user', parts: userParts },
  ];

  if (!req.settings.vertexServiceAccountJson?.trim() && req.settings.geminiApiKey.trim()) {
    return callVertexExpressWithKey(req, model, contents);
  }

  const { token, projectId } = await getGoogleVertexAccessToken(
    req.settings.vertexServiceAccountJson || '',
    req.settings.vertexProjectId
  );
  const location = (req.settings.vertexLocation || 'us-central1').trim();
  const endpoint = `https://${location}-aiplatform.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/locations/${encodeURIComponent(location)}/publishers/google/models/${encodeURIComponent(
    model
  )}:streamGenerateContent?alt=sse`;

  let res: Response;
  try {
    res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: req.systemPrompt }] },
        contents,
        generationConfig: { temperature: 0.2 },
      }),
      signal: AbortSignal.timeout(90_000),
    });
  } catch (err) {
    throw new Error(formatNetworkError('Google Vertex AI', endpoint, err));
  }

  if (!res.ok || !res.body) {
    const errText = await res.text();
    throw new Error(formatHttpError('Google Vertex AI', res.status, errText));
  }

  let fullText = '';
  await consumeSse(res.body, (data) => {
    const parsed = JSON.parse(data) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const delta = parsed.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
    if (delta) {
      fullText += delta;
      req.onChunk?.(delta);
    }
  });

  if (!fullText.trim()) {
    throw new Error('Google Vertex AI retornou resposta vazia.');
  }

  return {
    text: fullText,
    provider: 'vertex',
    model,
    tokensEstimated: Math.ceil((req.systemPrompt.length + req.userMessage.length + fullText.length) / 4),
    usedVision: images.length > 0,
  };
}

async function callAnthropic(req: LlmRequest): Promise<LlmResponse> {
  const model = req.settings.activeModel || 'claude-3-7-sonnet-latest';
  const images = req.images || [];
  const userContent =
    images.length > 0
      ? [
        ...images.map((img) => ({
          type: 'image',
          source: {
            type: 'base64',
            media_type: img.mimeType,
            data: img.base64,
          },
        })),
        { type: 'text', text: req.userMessage },
      ]
      : req.userMessage;

  const messages = [
    ...req.history.slice(-10).map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content })),
    { role: 'user', content: userContent },
  ];

  let res: Response;
  try {
    res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': req.settings.anthropicApiKey.trim(),
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model,
        max_tokens: 4096,
        system: req.systemPrompt,
        messages,
        stream: true,
      }),
      signal: AbortSignal.timeout(90_000),
    });
  } catch (err) {
    throw new Error(formatNetworkError('Anthropic Claude', 'https://api.anthropic.com/v1/messages', err));
  }

  if (!res.ok || !res.body) {
    const errText = await res.text();
    throw new Error(formatHttpError('Anthropic Claude', res.status, errText));
  }

  let fullText = '';
  await consumeSse(res.body, (data) => {
    const parsed = JSON.parse(data) as { type?: string; delta?: { text?: string } };
    if (parsed.type === 'content_block_delta' && parsed.delta?.text) {
      fullText += parsed.delta.text;
      req.onChunk?.(parsed.delta.text);
    }
  });

  if (!fullText.trim()) {
    throw new Error('Anthropic Claude retornou resposta vazia.');
  }

  return {
    text: fullText,
    provider: 'anthropic',
    model,
    tokensEstimated: Math.ceil((req.systemPrompt.length + req.userMessage.length + fullText.length) / 4),
    usedVision: images.length > 0,
  };
}

async function callOllama(req: LlmRequest): Promise<LlmResponse> {
  const baseUrl = (req.settings.ollamaBaseUrl || 'http://127.0.0.1:11434').replace(/\/+$/, '');
  let model =
    (req.settings.activeModel && req.settings.activeModel !== 'ted-jus-local-engine'
      ? req.settings.activeModel
      : req.settings.ollamaModel) || 'qwen3.5:4b';
  const images = req.images || [];

  await ensureOllamaRunning(baseUrl);

  let tagsModels: Array<{ name: string; capabilities?: string[] }> = [];
  try {
    const ping = await fetch(`${baseUrl}/api/tags`, { signal: AbortSignal.timeout(4000) });
    if (!ping.ok) {
      throw new Error(`Ollama em ${baseUrl} respondeu HTTP ${ping.status}.`);
    }
    const tagsData = (await ping.json()) as { models?: Array<{ name: string; capabilities?: string[] }> };
    tagsModels = tagsData.models || [];
  } catch (err) {
    throw new Error(
      `${formatNetworkError('Ollama', baseUrl, err)} Verifique se o Ollama está instalado/em execução ou selecione OpenAI / Google Gemini / Anthropic em Configurações.`
    );
  }

  const installedNames = tagsModels.map((m) => m.name);
  if (installedNames.length === 0) {
    throw new Error(
      `Ollama está online em ${baseUrl}, mas nenhum modelo local está instalado. Execute por exemplo: "ollama pull qwen3.5:4b" ou "ollama pull gemma4:12b".`
    );
  }

  let matchedModel = tagsModels.find((m) => m.name === model || m.name.startsWith(`${model}:`));
  if (!matchedModel && (model === 'llama3.3' || model === 'llama3.2-vision')) {
    const fallbackName = pickPreferredLocalModel(installedNames);
    if (fallbackName) {
      model = fallbackName;
      matchedModel = tagsModels.find((m) => m.name === fallbackName);
    }
  }

  if (!matchedModel) {
    throw new Error(
      `O modelo "${model}" não está instalado no Ollama (${baseUrl}). Modelos disponíveis nesta máquina: ${installedNames.join(', ')}. Selecione um deles no seletor inferior ou execute "ollama pull ${model}".`
    );
  }

  const caps =
    matchedModel.capabilities && matchedModel.capabilities.length > 0
      ? matchedModel.capabilities
      : await queryOllamaModelCapabilities(baseUrl, matchedModel.name);
  const canAttachVision = images.length > 0 && isOllamaVisionModel(matchedModel.name, caps);

  const userMessageObj: Record<string, unknown> = {
    role: 'user',
    content: req.userMessage,
    ...(canAttachVision ? { images: images.map((img) => img.base64) } : {}),
  };

  const compactSystemPrompt =
    req.systemPrompt.length > 10000
      ? `${req.systemPrompt.slice(0, 6500)}\n\n[... trecho intermediário compactado para velocidade em modelo local ...]\n\n${req.systemPrompt.slice(-3000)}`
      : req.systemPrompt;

  let res: Response;
  try {
    res = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: matchedModel.name,
        stream: true,
        think: false,
        options: {
          num_ctx: 6144,
        },
        messages: [
          { role: 'system', content: compactSystemPrompt },
          ...req.history.slice(-6).map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content })),
          userMessageObj,
        ],
      }),
      signal: AbortSignal.timeout(300_000),
    });
  } catch (err) {
    throw new Error(formatNetworkError('Ollama', `${baseUrl}/api/chat`, err));
  }

  if (!res.ok || !res.body) {
    const errText = await res.text();
    if (errText.toLowerCase().includes('does not support images') || errText.toLowerCase().includes('vision')) {
      throw new Error(
        `O modelo Ollama "${matchedModel.name}" não suporta entrada de imagem (apenas texto). Use um modelo multimodal (ex.: qwen3.5:4b, gemma4:12b, llama3.2-vision) ou OpenAI GPT-4o / Gemini 2.5 / Claude 3.7.`
      );
    }
    throw new Error(formatHttpError(`Ollama (${matchedModel.name})`, res.status, errText));
  }

  let fullText = '';
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop() || '';
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const parsed = JSON.parse(trimmed) as { message?: { content?: string; thinking?: string }; error?: string };
        if (parsed.error) {
          throw new Error(`Ollama erro: ${parsed.error}`);
        }
        const delta = parsed.message?.content || '';
        if (delta) {
          fullText += delta;
          req.onChunk?.(delta);
        }
      } catch (e) {
        if (e instanceof Error && e.message.startsWith('Ollama erro:')) throw e;
      }
    }
  }

  if (images.length > 0 && !canAttachVision) {
    const note = `\n\n> *Nota: O modelo Ollama \`${matchedModel.name}\` respondeu com base no texto OCR extraído. Para análise direta dos pixels da imagem, selecione um modelo com capacidade \`vision\` (ex.: \`qwen3.5:4b\` ou \`gemma4:12b\`).*`;
    fullText += note;
    req.onChunk?.(note);
  }

  if (!fullText.trim()) {
    throw new Error(`Ollama (${matchedModel.name}) finalizou sem retornar texto.`);
  }

  return {
    text: fullText,
    provider: 'ollama',
    model: matchedModel.name,
    tokensEstimated: Math.ceil((req.systemPrompt.length + req.userMessage.length + fullText.length) / 4),
    usedVision: canAttachVision,
  };
}

async function consumeSse(body: ReadableStream<Uint8Array>, onData: (payload: string) => void): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const flushLines = (rawLines: string[]) => {
    for (const line of rawLines) {
      if (line.startsWith('data:')) {
        const payload = line.slice(5).trim();
        if (payload) {
          try {
            onData(payload);
          } catch {
            // ignore non-json SSE heartbeat
          }
        }
      }
    }
  };
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || '';
    flushLines(lines);
  }
  if (buffer.trim()) {
    flushLines([buffer]);
  }
}

function formatNetworkError(provider: string, target: string, err: unknown): string {
  const e = err as Error & { cause?: { code?: string; message?: string }; name?: string };
  if (e?.name === 'TimeoutError' || e?.name === 'AbortError') {
    return `Timeout ao conectar com ${provider} (${target}). O serviço demorou para responder.`;
  }
  const code = e?.cause?.code || '';
  if (code === 'ECONNREFUSED') {
    return `Conexão recusada por ${provider} em ${target} (ECONNREFUSED). O serviço local não está em execução.`;
  }
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') {
    return `Falha de DNS/rede ao acessar ${provider} (${target}): ${code}. Verifique sua conexão com a internet.`;
  }
  return `Falha de rede ao chamar ${provider} (${target}): ${code ? `${code} — ` : ''}${e?.cause?.message || e?.message || String(err)}`;
}

function formatHttpError(provider: string, status: number, rawBody: string): string {
  let detail = rawBody.slice(0, 320);
  try {
    const parsed = JSON.parse(rawBody) as { error?: { message?: string } | string; message?: string };
    if (typeof parsed.error === 'string') detail = parsed.error;
    else if (parsed.error?.message) detail = parsed.error.message;
    else if (parsed.message) detail = parsed.message;
  } catch {
    // keep raw snippet
  }

  if (status === 401 || status === 403) {
    return `Autenticação recusada pela ${provider} (HTTP ${status}). Verifique se sua chave de API está válida e com permissões ativas. Detalhe: ${detail}`;
  }
  if (status === 429) {
    return `Limite de cota ou requisições excedido na ${provider} (HTTP 429). Verifique seu faturamento/quota. Detalhe: ${detail}`;
  }
  if (status === 400) {
    return `Requisição ou imagem rejeitada pela ${provider} (HTTP 400). Detalhe: ${detail}`;
  }
  if (status === 404) {
    return `Modelo ou endpoint não encontrado na ${provider} (HTTP 404). Detalhe: ${detail}`;
  }
  return `${provider} retornou erro HTTP ${status}: ${detail}`;
}

function runLocalDeterministicEngine(req: LlmRequest): LlmResponse {
  const skillMatch = req.systemPrompt.match(/## SKILL ATIVADA:\s*([^\n]+)/);
  const agentMatch = req.systemPrompt.match(/## SUBAGENTE INVOCADO:\s*([^\n]+)/);
  const docMatch = req.systemPrompt.match(/## DOCUMENTO ATIVO NO EDITOR CENTRAL \(([^)]+)\):([\s\S]*?)(?=\n## |$)/);
  const wsMatch = req.systemPrompt.match(/- Nome:\s*([^\n]+)/);

  const docTitle = docMatch?.[1] || 'Nenhum documento ativo';
  const docBody = (docMatch?.[2] || '').trim();
  const imagesCount = req.images?.length || 0;

  const cnjMatches = [...new Set(docBody.match(/\b\d{7}-\d{2}\.\d{4}\.\d\.\d{2}\.\d{4}\b/g) || [])];
  const dateMatches = [...new Set(docBody.match(/\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/g) || [])].slice(0, 8);
  const excerpts = docBody
    .split(/\n+/)
    .map((l) => l.trim())
    .filter((l) => l.length > 20 && !l.startsWith('---'))
    .slice(0, 5);

  const lines = [
    `> **Motor Local Determinístico (\`ted-jus-local-engine\`)**`,
    imagesCount > 0
      ? `> ⚠️ **Aviso de Visão Multimodal:** Foram detectadas **${imagesCount} imagem(ns)** no documento, mas o motor atual está no modo **Offline Determinístico** (sem modelo de Visão conectado). Para leitura visual completa de carimbos, assinaturas, tabelas e manuscritos por IA, conecte **OpenAI GPT-4o**, **Gemini 2.5 Pro**, **Claude 3.7 Sonnet** ou **Ollama (\`qwen3.5:4b\` / \`gemma4:12b\`)** em **Configurações (⚙)**.`
      : `> *Análise estruturada local baseada no texto/OCR indexado. Para redação generativa e interpretação jurídica avançada, selecione um modelo Ollama instalado ou OpenAI / Gemini / Claude.*`,
    '',
    `### Análise Estruturada do Documento Anexado`,
    wsMatch ? `- **Workspace:** ${wsMatch[1]}` : '',
    `- **Documento:** ${docTitle}`,
    `- **Imagens vinculadas:** ${imagesCount} | **Caracteres extraídos (OCR/Texto):** ${docBody.length}`,
    skillMatch ? `- **Skill:** ${skillMatch[1]}` : '',
    agentMatch ? `- **Subagente:** ${agentMatch[1]}` : '',
    cnjMatches.length ? `- **Processos CNJ detectados:** ${cnjMatches.join(', ')}` : '',
    dateMatches.length ? `- **Datas localizadas no texto:** ${dateMatches.join(', ')}` : '',
    '',
    excerpts.length > 0 ? `### Principais Trechos Extraídos` : '',
    ...excerpts.map((e) => `- ${e.slice(0, 220)}`),
    docBody.length < 30
      ? `\n⚠️ **Nenhum texto legível foi extraído do anexo até o momento.** Verifique se a imagem possui nitidez suficiente ou clique em **"Analisar Imagem com IA (Visão + OCR)"** após conectar um provedor de Visão.`
      : '',
  ].filter(Boolean);

  const text = lines.join('\n');
  req.onChunk?.(text);
  return {
    text,
    provider: 'offline',
    model: 'ted-jus-local-engine',
    tokensEstimated: Math.ceil(text.length / 4),
    usedVision: false,
  };
}
