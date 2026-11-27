import React, { useEffect, useMemo, useRef, useState } from 'react';
import DOMPurify from 'dompurify';
import { marked } from 'marked';
import {
  ArrowRight,
  AtSign,
  Cpu,
  Folder,
  Mic,
  MicOff,
  Plus,
  Slash,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  ChatMessage,
  EngineSettings,
  LegalAgent,
  LegalDocument,
  LegalSkill,
  LlmProvider,
  OmniRouteHealthStatus,
  OrbState,
  Workspace,
} from '../types/legal';
import { createSpeechController } from '../utils/speechClient';
import { ParticleOrb } from './ParticleOrb';

interface RightAssistantProps {
  workspace?: Workspace;
  activeDocument?: LegalDocument;
  messages: ChatMessage[];
  streamingText: string;
  isBusy: boolean;
  skills: LegalSkill[];
  agents: LegalAgent[];
  settings: EngineSettings;
  ollamaModels: string[];
  omnirouteModels?: string[];
  omnirouteHealth?: OmniRouteHealthStatus | null;
  inputRef: React.RefObject<HTMLTextAreaElement | null>;
  externalDraftPrompt: string;
  onConsumeExternalDraft: () => void;
  onSendMessage: (message: string, mode: 'agent' | 'draft' | 'audit') => Promise<string | void>;
  onClearChat: () => void;
  onChangeEngine: (provider: LlmProvider, model: string) => void;
  onOpenSettings: () => void;
  onInsertAssistantToDoc: (text: string) => void;
}

const MODEL_OPTIONS: Array<{ provider: LlmProvider; model: string; label: string }> = [
  { provider: 'omniroute', model: 'auto', label: 'OmniRoute (:20128) • auto (Smart Combo)' },
  { provider: 'omniroute', model: 'codex/gpt-6-luna', label: 'OmniRoute (:20128) • codex/gpt-6-luna (Visão)' },
  { provider: 'omniroute', model: 'github/gpt-4.1', label: 'OmniRoute (:20128) • github/gpt-4.1 (Visão)' },
  { provider: 'omniroute', model: 'codex/gpt-5.6-luna', label: 'OmniRoute (:20128) • codex/gpt-5.6-luna' },
  { provider: 'omniroute', model: 'github/gpt-4o', label: 'OmniRoute (:20128) • github/gpt-4o' },
  { provider: 'vertex', model: 'gemini-2.5-pro', label: 'Vertex AI (Créditos GCP) • Gemini 2.5 Pro' },
  { provider: 'vertex', model: 'gemini-2.5-flash', label: 'Vertex AI (Créditos GCP) • Gemini 2.5 Flash' },
  { provider: 'openai', model: 'gpt-4o', label: 'OpenAI • GPT-4o' },
  { provider: 'openai', model: 'o3', label: 'OpenAI • o3 Reasoning' },
  { provider: 'gemini', model: 'gemini-2.5-pro', label: 'AI Studio • Gemini 2.5 Pro' },
  { provider: 'gemini', model: 'gemini-2.5-flash', label: 'AI Studio • Gemini 2.5 Flash' },
  { provider: 'anthropic', model: 'claude-3-7-sonnet-latest', label: 'Claude 3.7 Sonnet' },
  { provider: 'anthropic', model: 'claude-sonnet-4-20250514', label: 'Claude Sonnet 4' },
  { provider: 'ollama', model: 'qwen3.5:4b', label: 'Ollama Local • qwen3.5:4b (Visão)' },
  { provider: 'ollama', model: 'gemma4:12b', label: 'Ollama Local • gemma4:12b (Visão)' },
  { provider: 'offline', model: 'ted-jus-local-engine', label: 'Motor Local (OCR + Regras)' },
];

export const RightAssistant: React.FC<RightAssistantProps> = ({
  workspace,
  activeDocument,
  messages,
  streamingText,
  isBusy,
  skills,
  agents,
  settings,
  ollamaModels,
  omnirouteModels = [],
  omnirouteHealth,
  inputRef,
  externalDraftPrompt,
  onConsumeExternalDraft,
  onSendMessage,
  onClearChat,
  onChangeEngine,
  onOpenSettings,
  onInsertAssistantToDoc,
}) => {
  const [input, setInput] = useState('');
  const [mode, setMode] = useState<'agent' | 'draft' | 'audit'>('agent');
  const [orbState, setOrbState] = useState<OrbState>('IDLE');
  const [audioEnergy, setAudioEnergy] = useState(0);
  const [voiceActive, setVoiceActive] = useState(false);
  const [autoSpeak, setAutoSpeak] = useState(settings.voiceAutoSpeak);
  const [transcriptPreview, setTranscriptPreview] = useState<{ user?: string; ai?: string }>({});
  const [showModelMenu, setShowModelMenu] = useState(false);

  const stopSpeechRef = useRef<(() => void) | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const speech = useMemo(() => createSpeechController(), []);

  useEffect(() => {
    if (externalDraftPrompt) {
      setInput(externalDraftPrompt);
      onConsumeExternalDraft();
      inputRef.current?.focus();
    }
  }, [externalDraftPrompt, onConsumeExternalDraft, inputRef]);

  useEffect(() => {
    if (isBusy) {
      setOrbState('EXECUTING');
    } else if (!voiceActive && orbState !== 'SPEAKING') {
      setOrbState('IDLE');
    }
  }, [isBusy, voiceActive, orbState]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages.length, streamingText]);

  // Detect @ or / trigger at the end of input
  const triggerInfo = useMemo(() => {
    const match = input.match(/(?:^|\s)([@/])([a-z0-9-]*)$/i);
    if (!match) return null;
    const symbol = match[1] as '@' | '/';
    const query = match[2].toLowerCase();
    if (symbol === '@') {
      return {
        symbol,
        items: agents
          .filter((a) => a.id.toLowerCase().includes(query) || a.description.toLowerCase().includes(query))
          .slice(0, 8)
          .map((a) => ({ id: a.id, title: `@${a.id}`, subtitle: a.areaLabel, desc: a.description })),
      };
    }
    return {
      symbol,
      items: skills
        .filter((s) => s.id.toLowerCase().includes(query) || s.description.toLowerCase().includes(query))
        .slice(0, 10)
        .map((s) => ({ id: s.id, title: `/${s.id}`, subtitle: s.areaLabel, desc: s.description })),
    };
  }, [input, agents, skills]);

  const applyAutocomplete = (token: string) => {
    setInput((prev) => prev.replace(/(?:^|\s)([@/])([a-z0-9-]*)$/i, (full, sym) => (full.startsWith(' ') ? ` ${token} ` : `${token} `)));
    inputRef.current?.focus();
  };

  const handleSubmit = async (explicitText?: string) => {
    const text = (explicitText ?? input).trim();
    if (!text || isBusy) return;
    if (!explicitText) setInput('');
    setTranscriptPreview((p) => ({ ...p, user: text }));
    setOrbState('THINKING');

    const reply = await onSendMessage(text, mode);
    if (reply) {
      setTranscriptPreview({ user: text, ai: reply.slice(0, 140) });
      if (autoSpeak) {
        setOrbState('SPEAKING');
        speech.speakText(reply, {
          onEnergy: setAudioEnergy,
          onEnd: () => setOrbState('IDLE'),
        });
      } else {
        setOrbState('IDLE');
      }
    } else {
      setOrbState('IDLE');
    }
  };

  const toggleVoiceCommand = async () => {
    if (voiceActive) {
      stopSpeechRef.current?.();
      stopSpeechRef.current = null;
      setVoiceActive(false);
      setOrbState('IDLE');
      return;
    }

    setVoiceActive(true);
    setOrbState('LISTENING');
    let latestTranscript = '';

    const stop = await speech.startListening({
      onTranscript: (txt, isFinal) => {
        latestTranscript = txt;
        setInput(txt);
        setTranscriptPreview((p) => ({ ...p, user: txt }));
        if (isFinal && txt.trim()) {
          setVoiceActive(false);
          stopSpeechRef.current?.();
          void handleSubmit(txt.trim());
        }
      },
      onEnergy: setAudioEnergy,
      onError: (msg) => {
        setTranscriptPreview((p) => ({ ...p, ai: msg }));
      },
      onEnd: () => {
        setVoiceActive(false);
        if (!latestTranscript) setOrbState('IDLE');
      },
    });
    stopSpeechRef.current = stop;
  };

  const statusLabel =
    orbState === 'LISTENING'
      ? 'OUVINDO...'
      : orbState === 'THINKING'
        ? 'PROCESSANDO'
        : orbState === 'EXECUTING'
          ? 'EXECUTANDO'
          : orbState === 'SPEAKING'
            ? 'RESPONDENDO'
            : 'PRONTO';

  const allModels = useMemo(() => {
    const dynamicOmni = omnirouteModels.map((m) => ({
      provider: 'omniroute' as LlmProvider,
      model: m,
      label: `OmniRoute (:20128) • ${m}`,
    }));
    const dynamicOllama = ollamaModels.map((m) => ({
      provider: 'ollama' as LlmProvider,
      model: m,
      label: `Ollama Local • ${m}`,
    }));
    const cloudAndFallback = MODEL_OPTIONS.filter(
      (o) =>
        o.provider !== 'offline' &&
        !(o.provider === 'ollama' && dynamicOllama.length > 0) &&
        !(o.provider === 'omniroute' && dynamicOmni.length > 0)
    );
    const offlineOpt = MODEL_OPTIONS.filter((o) => o.provider === 'offline');
    return [...dynamicOmni, ...dynamicOllama, ...cloudAndFallback, ...offlineOpt];
  }, [ollamaModels, omnirouteModels]);

  return (
    <aside className="w-[380px] xl:w-[410px] h-full bg-[#0A0B0D] border-l border-[#22262E] flex flex-col shrink-0 overflow-hidden">
      {/* Top Animated Particle Orb + Voice Controls (Reference 1) */}
      <div className="relative">
        <ParticleOrb state={orbState} audioEnergy={audioEnergy} statusLabel={statusLabel} />

        {/* Voice Controls Strip */}
        <div className="px-3 pb-2.5 bg-[#0A0B0D] border-b border-[#22262E] space-y-2">
          {(transcriptPreview.user || transcriptPreview.ai) && (
            <div className="bg-[#121418] border border-[#22262E] rounded px-2.5 py-1.5 text-[10px] leading-snug space-y-0.5">
              {transcriptPreview.user && (
                <div className="text-[#8B949E] truncate">
                  <span className="font-mono-tabular text-[#D4FF00]">VOCÊ:</span> {transcriptPreview.user}
                </div>
              )}
              {transcriptPreview.ai && (
                <div className="text-[#E6EDF3] truncate">
                  <span className="font-mono-tabular text-[#00E5FF]">TED JUS:</span> {transcriptPreview.ai}
                </div>
              )}
            </div>
          )}

          <div className="flex items-center justify-between gap-2">
            <button
              onClick={toggleVoiceCommand}
              className={`flex-1 py-1.5 px-3 rounded-md text-xs font-medium flex items-center justify-center gap-2 border transition-colors cursor-pointer ${voiceActive
                  ? 'bg-[#00E5FF]/20 border-[#00E5FF] text-[#00E5FF]'
                  : 'bg-[#121418] hover:bg-[#191D24] border-[#22262E] text-[#E6EDF3]'
                }`}
            >
              {voiceActive ? <MicOff className="w-3.5 h-3.5 animate-pulse" /> : <Mic className="w-3.5 h-3.5 text-[#F5A623]" />}
              {voiceActive ? 'Parar Escuta' : 'Falar e Executar'}
            </button>

            <button
              onClick={() => {
                if (autoSpeak) speech.stopSpeaking();
                setAutoSpeak(!autoSpeak);
              }}
              title="Ativar/desativar resposta por voz (TTS)"
              className={`p-1.5 rounded-md border cursor-pointer ${autoSpeak
                  ? 'bg-[#D4FF00]/15 border-[#D4FF00]/40 text-[#D4FF00]'
                  : 'bg-[#121418] border-[#22262E] text-[#8B949E]'
                }`}
            >
              {autoSpeak ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            </button>

            <button
              onClick={onClearChat}
              title="Limpar histórico deste workspace"
              className="p-1.5 rounded-md bg-[#121418] border border-[#22262E] text-[#8B949E] hover:text-red-400 cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Chat Stream */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto px-3 py-3 space-y-3">
        {messages.length === 0 && !streamingText ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-4 py-6">
            <h3 className="text-lg font-medium text-[#E6EDF3] tracking-tight">
              Olá {settings.userName.split(' ')[0]}, qual peça vamos construir hoje?
            </h3>
            <p className="text-xs text-[#8B949E] mt-2 leading-relaxed">
              Digite <code className="text-[#00E5FF]">/</code> para executar qualquer uma das <strong>158 skills</strong> ou{' '}
              <code className="text-[#D4FF00]">@</code> para invocar os <strong>10 subagentes</strong>.
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-1.5">
              {['/brief-section-drafter', '/nda-review', '/chronology', '@docket-watcher'].map((cmd) => (
                <button
                  key={cmd}
                  onClick={() => setInput(`${cmd} `)}
                  className="px-2.5 py-1 rounded-full bg-[#121418] hover:bg-[#1A2029] border border-[#22262E] text-[11px] font-mono-tabular text-[#00E5FF] cursor-pointer"
                >
                  {cmd}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            {messages.map((m) => (
              <MessageBubble
                key={m.id}
                msg={m}
                ollamaFallbackModel={ollamaModels[0] || settings.ollamaModel || 'qwen3.5:4b'}
                omnirouteFallbackModel={omnirouteModels[0] || settings.omnirouteModel || 'auto'}
                onSwitchToOllama={() =>
                  onChangeEngine('ollama', ollamaModels[0] || settings.ollamaModel || 'qwen3.5:4b')
                }
                onSwitchToOmniRoute={() =>
                  onChangeEngine('omniroute', omnirouteModels[0] || settings.omnirouteModel || 'auto')
                }
                onOpenSettings={onOpenSettings}
                onInsertToDoc={m.role === 'assistant' ? () => onInsertAssistantToDoc(m.content) : undefined}
              />
            ))}
            {streamingText ? (
              <div className="bg-[#121418] border border-[#00E5FF]/35 rounded-lg p-3 text-xs">
                <div className="text-[10px] font-mono-tabular text-[#00E5FF] mb-1">GERANDO RESPOSTA...</div>
                <div className="text-[#E6EDF3] whitespace-pre-wrap leading-relaxed">{streamingText}</div>
              </div>
            ) : isBusy ? (
              <div className="bg-[#121418] border border-[#D4FF00]/35 rounded-lg p-3 text-xs space-y-1">
                <div className="text-[10px] font-mono-tabular text-[#D4FF00] animate-pulse">
                  PROCESSANDO EM {settings.activeModel.toUpperCase()}...
                </div>
                <p className="text-[11px] text-[#9CA3AF]">
                  Carregando modelo e analisando contexto
                  {activeDocument?.thumbnails?.length ? ` + ${activeDocument.thumbnails.length} imagem(ns)` : ''}.
                  Na 1ª execução local com Ollama, o carregamento na GPU pode levar ~20–45s.
                </p>
              </div>
            ) : null}
          </>
        )}
      </div>

      {/* @Agent / /Skill Autocomplete Popover + Footer Selector (Reference 1) */}
      <div className="relative p-3 border-t border-[#22262E] bg-[#0A0B0D]">
        {triggerInfo && triggerInfo.items.length > 0 && (
          <div className="absolute bottom-full left-3 right-3 mb-2 bg-[#121418] border border-[#00E5FF]/40 rounded-lg shadow-2xl max-h-56 overflow-y-auto z-30">
            <div className="px-3 py-1.5 border-b border-[#22262E] text-[10px] font-mono-tabular text-[#8B949E] flex items-center gap-1.5">
              {triggerInfo.symbol === '@' ? (
                <>
                  <AtSign className="w-3 h-3 text-[#D4FF00]" /> SUBAGENTES AUTÔNOMOS
                </>
              ) : (
                <>
                  <Slash className="w-3 h-3 text-[#00E5FF]" /> CATÁLOGO DE SKILLS JURÍDICAS
                </>
              )}
            </div>
            {triggerInfo.items.map((item) => (
              <button
                key={item.id}
                onClick={() => applyAutocomplete(item.title)}
                className="w-full text-left px-3 py-2 hover:bg-[#1A2029] border-b border-[#22262E]/50 last:border-b-0 cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono-tabular text-xs font-semibold text-[#00E5FF]">{item.title}</span>
                  <span className="text-[10px] text-[#D4FF00]">{item.subtitle}</span>
                </div>
                <p className="text-[11px] text-[#9CA3AF] truncate mt-0.5">{item.desc}</p>
              </button>
            ))}
          </div>
        )}

        {/* Workspace & Mode Pills */}
        <div className="bg-[#121418] border border-[#22262E] focus-within:border-[#00E5FF]/50 rounded-xl p-2.5 space-y-2">
          <div className="flex items-center justify-between gap-2 text-[10px]">
            <div className="flex items-center gap-1.5 px-2 py-0.5 rounded bg-[#0A0B0D] border border-[#22262E] text-[#8B949E] truncate max-w-[180px]">
              <Folder className="w-3 h-3 text-[#00E5FF] shrink-0" />
              <span className="truncate">{workspace?.name || 'Ted JUS'}</span>
            </div>
            <div className="flex items-center bg-[#0A0B0D] border border-[#22262E] rounded p-0.5">
              {(['agent', 'draft', 'audit'] as const).map((m) => (
                <button
                  key={m}
                  onClick={() => setMode(m)}
                  className={`px-1.5 py-0.5 rounded text-[10px] capitalize cursor-pointer ${mode === m ? 'bg-[#1A2029] text-[#D4FF00]' : 'text-[#8B949E]'
                    }`}
                >
                  {m === 'agent' ? 'Agente' : m === 'draft' ? 'Peça' : 'Auditoria'}
                </button>
              ))}
            </div>
          </div>

          {activeDocument && activeDocument.thumbnails && activeDocument.thumbnails.length > 0 && (
            <div className="px-2 py-1 rounded bg-[#00E5FF]/10 border border-[#00E5FF]/30 text-[10px] font-mono-tabular text-[#00E5FF] flex items-center justify-between">
              <span>📎 {activeDocument.thumbnails.length} imagem(ns) do anexo na Visão IA</span>
              <span className="text-[#D4FF00]">{activeDocument.ocrText ? 'OCR OK' : 'Sem OCR'}</span>
            </div>
          )}

          <textarea
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void handleSubmit();
              }
            }}
            rows={2}
            placeholder="Pergunte algo, @ para subagente, / para skill..."
            className="w-full bg-transparent text-xs text-[#E6EDF3] placeholder-[#6E7681] resize-none focus:outline-none leading-relaxed"
          />

          {/* Footer: Quick Multi-LLM Selector + Send Button (Reference 1) */}
          <div className="flex items-center justify-between pt-1 border-t border-[#22262E]/80 relative">
            <div className="flex items-center gap-1.5">
              <button
                onClick={onOpenSettings}
                title="Configurar Chaves API Multi-LLM"
                className="p-1 rounded hover:bg-[#1A2029] text-[#8B949E] hover:text-[#00E5FF] cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => setShowModelMenu(!showModelMenu)}
                className="flex items-center gap-1.5 px-2 py-1 rounded hover:bg-[#1A2029] text-[11px] text-[#C9D1D9] cursor-pointer"
              >
                <Cpu className="w-3 h-3 text-[#00E5FF]" />
                <span className="truncate max-w-[195px] font-mono-tabular">
                  {settings.activeProvider === 'offline'
                    ? 'Motor Local'
                    : settings.activeProvider === 'vertex'
                      ? `Vertex • ${settings.activeModel}`
                      : settings.activeProvider === 'omniroute'
                        ? `OmniRoute • ${settings.activeModel}`
                        : settings.activeModel}
                </span>
                <span className="text-[9px] text-[#8B949E]">▼</span>
              </button>
            </div>

            {showModelMenu && (
              <div className="absolute bottom-full left-0 mb-2 w-72 bg-[#121418] border border-[#22262E] rounded-lg shadow-2xl py-1 z-40 max-h-80 overflow-y-auto">
                {allModels.map((opt) => {
                  const selected =
                    settings.activeProvider === opt.provider && settings.activeModel === opt.model;
                  return (
                    <button
                      key={`${opt.provider}:${opt.model}`}
                      onClick={() => {
                        onChangeEngine(opt.provider, opt.model);
                        setShowModelMenu(false);
                      }}
                      className={`w-full text-left px-3 py-1.5 text-[11px] flex items-center justify-between hover:bg-[#1A2029] cursor-pointer ${selected ? 'text-[#00E5FF] font-semibold' : 'text-[#E6EDF3]'
                        }`}
                    >
                      <span className="truncate">{opt.label}</span>
                      {selected && <span className="w-1.5 h-1.5 rounded-full bg-[#D4FF00] shrink-0" />}
                    </button>
                  );
                })}
                <div className="border-t border-[#22262E] mt-1 pt-1 px-2">
                  <button
                    onClick={() => {
                      setShowModelMenu(false);
                      onOpenSettings();
                    }}
                    className="w-full text-left px-2 py-1 text-[11px] text-[#D4FF00] hover:underline cursor-pointer"
                  >
                    ⚙ Configurar OmniRoute / Vertex / Ollama...
                  </button>
                </div>
              </div>
            )}

            <button
              onClick={() => void handleSubmit()}
              disabled={isBusy || !input.trim()}
              className="w-7 h-7 rounded-full bg-[#E6EDF3] hover:bg-[#00E5FF] disabled:opacity-35 text-[#0A0B0D] flex items-center justify-center transition-colors cursor-pointer"
              title="Enviar comando"
            >
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
};

const MessageBubble: React.FC<{
  msg: ChatMessage;
  ollamaFallbackModel?: string;
  omnirouteFallbackModel?: string;
  onSwitchToOllama?: () => void;
  onSwitchToOmniRoute?: () => void;
  onOpenSettings?: () => void;
  onInsertToDoc?: () => void;
}> = ({
  msg,
  ollamaFallbackModel,
  omnirouteFallbackModel,
  onSwitchToOllama,
  onSwitchToOmniRoute,
  onOpenSettings,
  onInsertToDoc,
}) => {
  const html = useMemo(() => {
    const raw = marked.parse(msg.content, { async: false }) as string;
    return DOMPurify.sanitize(raw);
  }, [msg.content]);

  if (msg.role === 'user') {
    return (
      <div className="bg-[#171B22] border border-[#22262E] rounded-lg p-2.5 text-xs text-[#E6EDF3] ml-5">
        <div className="flex items-center gap-1.5 mb-1 text-[10px] font-mono-tabular text-[#8B949E]">
          <span>VOCÊ</span>
          {msg.invokedSkill && <span className="text-[#00E5FF]">/{msg.invokedSkill}</span>}
          {msg.invokedAgent && <span className="text-[#D4FF00]">@{msg.invokedAgent}</span>}
        </div>
        <div className="whitespace-pre-wrap leading-relaxed">{msg.content}</div>
      </div>
    );
  }

  const isError =
    /Erro na execução|Erro na Análise de Imagem|HTTP 402|ECONNREFUSED|créditos GCP|OmniRoute/i.test(msg.content);

  return (
    <div
      className={`bg-[#121418] border rounded-lg p-3 text-xs space-y-2 ${
        isError ? 'border-red-500/40' : 'border-[#22262E]'
      }`}
    >
      <div className="flex items-center justify-between text-[10px] font-mono-tabular text-[#8B949E]">
        <span className={isError ? 'text-red-400' : 'text-[#00E5FF]'}>
          TED JUS • {msg.engineModel}
        </span>
        {onInsertToDoc && !isError && (
          <button
            onClick={onInsertToDoc}
            className="text-[#D4FF00] hover:underline cursor-pointer"
          >
            + Inserir no Editor
          </button>
        )}
      </div>
      <div className="legal-prose text-xs" dangerouslySetInnerHTML={{ __html: html }} />
      {isError && (onSwitchToOllama || onSwitchToOmniRoute || onOpenSettings) && (
        <div className="pt-1.5 border-t border-[#22262E] flex flex-wrap gap-2">
          {onSwitchToOmniRoute && msg.engineProvider !== 'omniroute' && (
            <button
              onClick={onSwitchToOmniRoute}
              className="px-2.5 py-1 rounded bg-[#00E5FF]/15 border border-[#00E5FF]/40 text-[#00E5FF] text-[11px] hover:bg-[#00E5FF]/25 cursor-pointer"
            >
              ⚡ Usar OmniRoute ({omnirouteFallbackModel || 'auto'})
            </button>
          )}
          {onSwitchToOllama && msg.engineProvider !== 'ollama' && (
            <button
              onClick={onSwitchToOllama}
              className="px-2.5 py-1 rounded bg-[#D4FF00]/15 border border-[#D4FF00]/40 text-[#D4FF00] text-[11px] hover:bg-[#D4FF00]/25 cursor-pointer"
            >
              ⚡ Mudar p/ Ollama Local ({ollamaFallbackModel || 'qwen3.5:4b'})
            </button>
          )}
          {onOpenSettings && (
            <button
              onClick={onOpenSettings}
              className="px-2.5 py-1 rounded bg-[#121418] border border-[#2A303C] text-[#E6EDF3] text-[11px] hover:border-[#00E5FF]/50 cursor-pointer"
            >
              ⚙ Configurar APIs / Gateway
            </button>
          )}
        </div>
      )}
    </div>
  );
};
