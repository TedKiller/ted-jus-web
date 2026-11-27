import React, { useEffect, useState } from 'react';
import { Award, Check, Cpu, ExternalLink, Key, RefreshCw, Shield, Upload, Wifi, X } from 'lucide-react';
import type { EngineSettings, OmniRouteHealthStatus, PracticeProfile } from '../types/legal';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: EngineSettings;
  omnirouteHealth?: OmniRouteHealthStatus | null;
  profiles: PracticeProfile[];
  onSaveSettings: (next: EngineSettings) => Promise<void>;
  onSaveProfile: (area: string, markdown: string) => Promise<void>;
  onRefreshOllama: (baseUrl: string) => Promise<string[]>;
  onCheckOmniRoute?: (baseUrl?: string, apiKey?: string) => Promise<OmniRouteHealthStatus>;
  onTestConnection: (next: EngineSettings) => Promise<{ ok: boolean; message: string; models?: string[] }>;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  settings,
  omnirouteHealth,
  profiles,
  onSaveSettings,
  onSaveProfile,
  onRefreshOllama,
  onCheckOmniRoute,
  onTestConnection,
}) => {
  const [tab, setTab] = useState<'llm' | 'profiles' | 'credits'>('llm');
  const [form, setForm] = useState<EngineSettings>(settings);
  const [selectedArea, setSelectedArea] = useState(profiles[0]?.area || 'litigation-legal');
  const [profileText, setProfileText] = useState(
    profiles[0]?.customMarkdown || profiles[0]?.templateMarkdown || ''
  );
  const [ollamaFound, setOllamaFound] = useState<string[]>([]);
  const [omniChecking, setOmniChecking] = useState(false);
  const [omniLive, setOmniLive] = useState<OmniRouteHealthStatus | null>(omnirouteHealth || null);
  const [connStatus, setConnStatus] = useState<{ ok: boolean; message: string } | null>(null);
  const [testingConn, setTestingConn] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setForm(settings);
      setConnStatus(null);
      setOmniLive(omnirouteHealth || null);
      const p = profiles.find((x) => x.area === selectedArea) || profiles[0];
      if (p) {
        setSelectedArea(p.area);
        setProfileText(p.customMarkdown || p.templateMarkdown || '');
      }
    }
  }, [isOpen, settings, profiles, omnirouteHealth]);

  if (!isOpen) return null;

  const handleAreaSwitch = (area: string) => {
    setSelectedArea(area);
    const p = profiles.find((x) => x.area === area);
    setProfileText(p?.customMarkdown || p?.templateMarkdown || '');
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSaveSettings(form);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleSaveProf = async () => {
    setSaving(true);
    try {
      await onSaveProfile(selectedArea, profileText);
    } finally {
      setSaving(false);
    }
  };

  const handleDetectOllama = async () => {
    const models = await onRefreshOllama(form.ollamaBaseUrl);
    setOllamaFound(models);
    if (models.length > 0 && !models.includes(form.ollamaModel)) {
      setForm({ ...form, ollamaModel: models[0] });
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-4xl bg-[#121418] border border-[#22262E] rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        <div className="px-5 py-3.5 bg-[#0A0B0D] border-b border-[#22262E] flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Cpu className="w-4 h-4 text-[#00E5FF]" />
            <h2 className="text-sm font-semibold text-[#E6EDF3]">
              Configurações Multi-LLM, APIs &amp; Perfis Jurídicos (CLAUDE.md)
            </h2>
          </div>
          <button onClick={onClose} className="text-[#8B949E] hover:text-white cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex border-b border-[#22262E] bg-[#0A0B0D] px-5 gap-4 text-xs">
          <button
            onClick={() => setTab('llm')}
            className={`py-2.5 border-b-2 flex items-center gap-1.5 cursor-pointer ${
              tab === 'llm' ? 'border-[#00E5FF] text-[#00E5FF]' : 'border-transparent text-[#8B949E]'
            }`}
          >
            <Key className="w-3.5 h-3.5" /> Chaves de API &amp; Motores de IA
          </button>
          <button
            onClick={() => setTab('profiles')}
            className={`py-2.5 border-b-2 flex items-center gap-1.5 cursor-pointer ${
              tab === 'profiles' ? 'border-[#D4FF00] text-[#D4FF00]' : 'border-transparent text-[#8B949E]'
            }`}
          >
            <Shield className="w-3.5 h-3.5" /> Playbooks &amp; Perfis das 12 Áreas
          </button>
          <button
            onClick={() => setTab('credits')}
            className={`py-2.5 border-b-2 flex items-center gap-1.5 cursor-pointer ${
              tab === 'credits' ? 'border-[#00E5FF] text-[#00E5FF]' : 'border-transparent text-[#8B949E]'
            }`}
          >
            <Award className="w-3.5 h-3.5" /> Créditos &amp; Sobre o Ted JUS
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {tab === 'llm' ? (
            <div className="space-y-5 text-xs">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <Field label="Advogado / Usuário" value={form.userName} onChange={(v) => setForm({ ...form, userName: v })} />
                <Field label="Escritório / Departamento" value={form.firmName} onChange={(v) => setForm({ ...form, firmName: v })} />
                <Field label="Registro OAB" value={form.oabNumber} onChange={(v) => setForm({ ...form, oabNumber: v })} />
              </div>

              <div className="border-t border-[#22262E] pt-4 space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <span className="text-[11px] text-[#8B949E]">Motor / Provedor Ativo</span>
                    <select
                      value={form.activeProvider}
                      onChange={(e) => {
                        const prov = e.target.value as EngineSettings['activeProvider'];
                        const defaultByProv: Record<EngineSettings['activeProvider'], string> = {
                          omniroute: form.omnirouteModel || 'auto',
                          openai: 'gpt-4o',
                          gemini: 'gemini-2.5-pro',
                          vertex: 'gemini-2.5-pro',
                          anthropic: 'claude-3-7-sonnet-latest',
                          ollama: form.ollamaModel || 'qwen3.5:4b',
                          offline: 'ted-jus-local-engine',
                        };
                        setForm({ ...form, activeProvider: prov, activeModel: defaultByProv[prov] });
                      }}
                      className="w-full bg-[#0A0B0D] border border-[#22262E] rounded px-3 py-1.5 text-xs text-[#E6EDF3]"
                    >
                      <option value="omniroute">OmniRoute Local Gateway (http://localhost:20128/home)</option>
                      <option value="ollama">Ollama Local (Modelos na Máquina — Grátis &amp; Offline)</option>
                      <option value="vertex">Google Cloud Vertex AI (Usa Créditos GCP)</option>
                      <option value="gemini">Google AI Studio — Gemini (Carteira Prepay AI Studio)</option>
                      <option value="openai">OpenAI (GPT-4o / o3)</option>
                      <option value="anthropic">Anthropic (Claude 3.7 Sonnet / 4)</option>
                      <option value="offline">Motor Local Determinístico (OCR + Regras)</option>
                    </select>
                  </label>
                  <div className="flex items-end gap-2">
                    <div className="flex-1">
                      <Field
                        label="Modelo Ativo"
                        value={form.activeModel}
                        onChange={(v) =>
                          setForm({
                            ...form,
                            activeModel: v,
                            ...(form.activeProvider === 'ollama' ? { ollamaModel: v } : {}),
                            ...(form.activeProvider === 'omniroute' ? { omnirouteModel: v } : {}),
                          })
                        }
                      />
                    </div>
                    <button
                      onClick={async () => {
                        setTestingConn(true);
                        try {
                          const res = await onTestConnection(form);
                          setConnStatus(res);
                          if (res.models?.length && form.activeProvider === 'ollama') {
                            setOllamaFound(res.models);
                          }
                        } finally {
                          setTestingConn(false);
                        }
                      }}
                      disabled={testingConn}
                      className="px-3 py-1.5 rounded bg-[#00E5FF]/15 border border-[#00E5FF]/40 text-[#00E5FF] flex items-center gap-1.5 cursor-pointer shrink-0 h-[30px]"
                    >
                      <Wifi className="w-3.5 h-3.5" /> {testingConn ? 'Testando...' : 'Testar Motor Ativo'}
                    </button>
                  </div>
                </div>

                {connStatus && (
                  <div
                    className={`p-2.5 rounded border text-[11px] leading-relaxed ${
                      connStatus.ok
                        ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-300'
                        : 'bg-red-500/10 border-red-500/40 text-red-300'
                    }`}
                  >
                    {connStatus.message}
                  </div>
                )}
              </div>

              {/* OmniRoute Local Gateway Panel */}
              <div
                data-testid="omniroute-settings-panel"
                className="border border-[#00E5FF]/30 bg-[#0A0B0D]/80 rounded-lg p-3.5 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-mono-tabular uppercase text-[#00E5FF] font-semibold">
                      OmniRoute Local Gateway (http://localhost:20128/home)
                    </span>
                    {omniLive && (
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-mono-tabular border ${
                          omniLive.online && omniLive.authenticated
                            ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                            : omniLive.online
                              ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                              : 'bg-red-500/15 border-red-500/40 text-red-300'
                        }`}
                      >
                        {omniLive.online && omniLive.authenticated
                          ? `ONLINE • ${omniLive.latencyMs}ms`
                          : omniLive.online
                            ? `ONLINE • ${omniLive.latencyMs}ms (Requer Key)`
                            : 'OFFLINE'}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {onCheckOmniRoute && (
                      <button
                        type="button"
                        disabled={omniChecking}
                        onClick={async () => {
                          setOmniChecking(true);
                          try {
                            const status = await onCheckOmniRoute(form.omnirouteBaseUrl, form.omnirouteApiKey);
                            setOmniLive(status);
                            setConnStatus({
                              ok: status.online && status.authenticated,
                              message: status.message,
                            });
                          } finally {
                            setOmniChecking(false);
                          }
                        }}
                        className="px-2.5 py-1 rounded bg-[#00E5FF]/15 border border-[#00E5FF]/40 text-[#00E5FF] flex items-center gap-1 text-[11px] cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw className={`w-3 h-3 ${omniChecking ? 'animate-spin' : ''}`} />
                        {omniChecking ? 'Verificando...' : 'Verificar Saúde (:20128)'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        void window.tedJusAPI?.window.openExternal(form.omnirouteBaseUrl || 'http://localhost:20128/home')
                      }
                      className="px-2.5 py-1 rounded bg-[#121418] border border-[#22262E] text-[#D4FF00] hover:border-[#D4FF00]/50 flex items-center gap-1 text-[11px] cursor-pointer"
                    >
                      <ExternalLink className="w-3 h-3" /> Abrir Dashboard (/home)
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <Field
                    label="URL do OmniRoute (Base ou /home)"
                    placeholder="http://localhost:20128/home"
                    value={form.omnirouteBaseUrl || 'http://localhost:20128/home'}
                    onChange={(v) => setForm({ ...form, omnirouteBaseUrl: v })}
                  />
                  <Field
                    label="OmniRoute API Key (Bearer Token de /home → API Keys)"
                    type="password"
                    placeholder="sk-..."
                    value={form.omnirouteApiKey || ''}
                    onChange={(v) => setForm({ ...form, omnirouteApiKey: v })}
                  />
                  <Field
                    label="Combo / Modelo Padrão OmniRoute"
                    placeholder="auto"
                    value={form.omnirouteModel || 'auto'}
                    onChange={(v) =>
                      setForm({
                        ...form,
                        omnirouteModel: v,
                        ...(form.activeProvider === 'omniroute' ? { activeModel: v } : {}),
                      })
                    }
                  />
                  <Field
                    label="Timeout de Inferência (ms)"
                    placeholder="120000"
                    value={String(form.omnirouteTimeoutMs ?? 120000)}
                    onChange={(v) =>
                      setForm({
                        ...form,
                        omnirouteTimeoutMs: Number(v.replace(/\D/g, '')) || 120000,
                      })
                    }
                  />
                </div>

                {omniLive && omniLive.models.length > 0 && (
                  <div className="space-y-1">
                    <div className="text-[10px] font-mono-tabular text-[#8B949E]">
                      Combos / Modelos detectados no OmniRoute ({omniLive.models.length}) — clique para ativar:
                    </div>
                    <div className="flex flex-wrap gap-1 max-h-20 overflow-y-auto">
                      {omniLive.models.slice(0, 18).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() =>
                            setForm({
                              ...form,
                              activeProvider: 'omniroute',
                              omnirouteModel: m,
                              activeModel: m,
                            })
                          }
                          className={`px-2 py-0.5 rounded border text-[10px] font-mono-tabular cursor-pointer ${
                            form.activeProvider === 'omniroute' && form.activeModel === m
                              ? 'bg-[#00E5FF]/20 border-[#00E5FF] text-[#00E5FF]'
                              : 'bg-[#121418] border-[#22262E] text-[#CBD5E1] hover:border-[#00E5FF]/50'
                          }`}
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="border-t border-[#22262E] pt-4 space-y-3">
                <div className="text-[11px] font-mono-tabular uppercase text-[#00E5FF]">
                  Chaves de API (Armazenamento Local Criptografado via Electron SafeStorage)
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <Field
                    label="OpenAI API Key (GPT-4o / o3)"
                    type="password"
                    placeholder="sk-..."
                    value={form.openaiApiKey}
                    onChange={(v) => setForm({ ...form, openaiApiKey: v })}
                  />
                  <Field
                    label="Google Gemini / Vertex Express API Key (AI Studio ou GCP Express)"
                    type="password"
                    placeholder="AQ.... ou AIza..."
                    value={form.geminiApiKey}
                    onChange={(v) => setForm({ ...form, geminiApiKey: v })}
                  />
                  <Field
                    label="Anthropic API Key (Claude 3.7 Sonnet / 4)"
                    type="password"
                    placeholder="sk-ant-..."
                    value={form.anthropicApiKey}
                    onChange={(v) => setForm({ ...form, anthropicApiKey: v })}
                  />
                  <Field
                    label="Tavily Search API Key (Opcional — além de LexML/DDG)"
                    type="password"
                    placeholder="tvly-..."
                    value={form.tavilyApiKey}
                    onChange={(v) => setForm({ ...form, tavilyApiKey: v })}
                  />
                </div>
              </div>

              <div className="border-t border-[#22262E] pt-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-mono-tabular uppercase text-[#00E5FF]">
                    Google Cloud Vertex AI (Para usar seus Créditos GCP / Developer Program)
                  </span>
                  <label className="px-2.5 py-1 rounded bg-[#00E5FF]/15 border border-[#00E5FF]/40 text-[#00E5FF] flex items-center gap-1.5 cursor-pointer text-[11px]">
                    <Upload className="w-3 h-3" /> Carregar JSON da Service Account
                    <input
                      type="file"
                      accept=".json,application/json"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        const text = await file.text();
                        let nextProject = form.vertexProjectId || '';
                        try {
                          const parsed = JSON.parse(text) as { project_id?: string };
                          if (parsed.project_id) nextProject = parsed.project_id;
                        } catch {
                          // Mantém JSON bruto para validação no teste de conexão
                        }
                        setForm({
                          ...form,
                          vertexServiceAccountJson: text,
                          vertexProjectId: nextProject,
                          vertexLocation: form.vertexLocation || 'us-central1',
                        });
                        e.target.value = '';
                      }}
                    />
                  </label>
                </div>
                <p className="text-[11px] text-[#9CA3AF] leading-relaxed">
                  Créditos promocionais do Google Cloud (ex.: Google Developer Program) não são aceitos no endpoint Prepay
                  do AI Studio (erro HTTP 402). Para usá-los aqui, selecione <strong>Google Cloud Vertex AI</strong> acima
                  e informe o <strong>Project ID</strong> + <strong>JSON da Service Account</strong> (com papel{' '}
                  <em>Vertex AI User</em>) <strong>ou</strong> uma chave Vertex Express (<code>AQ....</code>) no campo acima.
                </p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <Field
                    label="GCP Project ID"
                    placeholder="meu-projeto-gcp"
                    value={form.vertexProjectId || ''}
                    onChange={(v) => setForm({ ...form, vertexProjectId: v })}
                  />
                  <Field
                    label="Região Vertex AI"
                    placeholder="us-central1"
                    value={form.vertexLocation || 'us-central1'}
                    onChange={(v) => setForm({ ...form, vertexLocation: v })}
                  />
                </div>
                <label className="block space-y-1">
                  <span className="text-[11px] text-[#8B949E]">
                    JSON da Service Account GCP (criptografado localmente via SafeStorage)
                  </span>
                  <textarea
                    rows={3}
                    placeholder='{"type":"service_account","project_id":"...","private_key":"-----BEGIN PRIVATE KEY-----...","client_email":"..."}'
                    value={form.vertexServiceAccountJson || ''}
                    onChange={(e) => setForm({ ...form, vertexServiceAccountJson: e.target.value })}
                    className="w-full bg-[#0A0B0D] border border-[#22262E] rounded p-2.5 font-mono-tabular text-[11px] text-[#E6EDF3] focus:outline-none focus:border-[#00E5FF]"
                  />
                </label>
              </div>

              <div className="border-t border-[#22262E] pt-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-mono-tabular uppercase text-[#D4FF00]">
                    Ollama Local (Privacidade 100% Offline • Visão: qwen3.5:4b / gemma4:12b)
                  </span>
                  <button
                    onClick={handleDetectOllama}
                    className="px-2.5 py-1 rounded bg-[#0A0B0D] border border-[#22262E] text-[#00E5FF] flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" /> Detectar Modelos Ollama
                  </button>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <Field
                    label="Ollama Endpoint URL"
                    value={form.ollamaBaseUrl}
                    onChange={(v) => setForm({ ...form, ollamaBaseUrl: v })}
                  />
                  <Field
                    label="Modelo Ollama Padrão"
                    value={form.ollamaModel}
                    onChange={(v) => setForm({ ...form, ollamaModel: v })}
                  />
                </div>
                {ollamaFound.length > 0 && (
                  <div className="text-[11px] text-[#D4FF00]">
                    Modelos detectados: {ollamaFound.join(', ')}
                  </div>
                )}
              </div>

              <div className="border-t border-[#22262E] pt-4 flex flex-wrap gap-5">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.backgroundAgentsEnabled}
                    onChange={(e) => setForm({ ...form, backgroundAgentsEnabled: e.target.checked })}
                  />
                  <span>Executar os 10 subagentes em segundo plano</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.voiceAutoSpeak}
                    onChange={(e) => setForm({ ...form, voiceAutoSpeak: e.target.checked })}
                  />
                  <span>Leitura automática de respostas por voz (TTS)</span>
                </label>
              </div>
            </div>
          ) : tab === 'profiles' ? (
            <div className="space-y-3 text-xs">
              <div className="flex items-center justify-between gap-3">
                <select
                  value={selectedArea}
                  onChange={(e) => handleAreaSwitch(e.target.value)}
                  className="bg-[#0A0B0D] border border-[#22262E] rounded px-3 py-1.5 text-xs text-[#E6EDF3]"
                >
                  {profiles.map((p) => (
                    <option key={p.area} value={p.area}>
                      {p.areaLabel} ({p.area})
                    </option>
                  ))}
                </select>
                <button
                  onClick={handleSaveProf}
                  className="px-3 py-1.5 rounded bg-[#D4FF00] text-[#0A0B0D] font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" /> Salvar Perfil {selectedArea}
                </button>
              </div>
              <textarea
                value={profileText}
                onChange={(e) => setProfileText(e.target.value)}
                rows={16}
                className="w-full bg-[#0A0B0D] border border-[#22262E] rounded-lg p-3 font-mono-tabular text-[11px] text-[#E6EDF3] leading-relaxed focus:outline-none focus:border-[#00E5FF]"
              />
            </div>
          ) : (
            <div className="space-y-4 text-xs">
              <div className="bg-[#0A0B0D] border border-[#00E5FF]/35 rounded-xl p-5 space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-lg font-bold text-[#E6EDF3]">Ted JUS</h3>
                  <span className="px-2 py-0.5 rounded-full bg-[#D4FF00]/15 border border-[#D4FF00]/40 text-[#D4FF00] font-mono-tabular text-[10px]">
                    v1.0.0
                  </span>
                </div>
                <p className="text-[#9CA3AF] leading-relaxed">
                  Plataforma desktop jurídica multiagentes com 158 skills especializadas, 10 subagentes autônomos,
                  OCR integrado, pesquisa jurisprudencial verificável e suporte Multi-LLM.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="bg-[#0A0B0D] border border-[#22262E] rounded-lg p-4 space-y-1">
                  <div className="text-[10px] font-mono-tabular uppercase text-[#8B949E]">Nome / Autor</div>
                  <div className="text-sm font-semibold text-[#E6EDF3]">Jheison Douglas Souto</div>
                </div>
                <div className="bg-[#0A0B0D] border border-[#22262E] rounded-lg p-4 space-y-1">
                  <div className="text-[10px] font-mono-tabular uppercase text-[#8B949E]">Data de Criação</div>
                  <div className="text-sm font-semibold text-[#D4FF00] font-mono-tabular">2026</div>
                </div>
                <div className="bg-[#0A0B0D] border border-[#22262E] rounded-lg p-4 space-y-1">
                  <div className="text-[10px] font-mono-tabular uppercase text-[#8B949E]">Cargo</div>
                  <div className="text-sm font-semibold text-[#00E5FF]">Analista de TI</div>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="px-5 py-3 bg-[#0A0B0D] border-t border-[#22262E] flex items-center justify-end gap-2">
          <button
            onClick={onClose}
            className="px-4 py-1.5 rounded border border-[#22262E] text-xs text-[#8B949E] hover:text-white cursor-pointer"
          >
            Cancelar
          </button>
          <button
            onClick={handleSave}
            disabled={saving}
            className="px-4 py-1.5 rounded bg-[#00E5FF] text-[#0A0B0D] text-xs font-semibold cursor-pointer"
          >
            {saving ? 'Salvando...' : 'Salvar Configurações'}
          </button>
        </div>
      </div>
    </div>
  );
};

const Field: React.FC<{
  label: string;
  value: string;
  onChange: (val: string) => void;
  type?: string;
  placeholder?: string;
}> = ({ label, value, onChange, type = 'text', placeholder }) => (
  <label className="block space-y-1">
    <span className="text-[11px] text-[#8B949E]">{label}</span>
    <input
      type={type}
      value={value}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      className="w-full bg-[#0A0B0D] border border-[#22262E] rounded px-3 py-1.5 text-xs text-[#E6EDF3] focus:outline-none focus:border-[#00E5FF]"
    />
  </label>
);
