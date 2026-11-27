import React from 'react';
import {
  Activity,
  AlertTriangle,
  Bot,
  CheckCircle2,
  Cpu,
  Play,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import type {
  ChronologyEvent,
  LegalAgent,
  LegalDocument,
  SubagentRun,
  TelemetryLog,
} from '../types/legal';

interface RomerTelemetryProps {
  agents: LegalAgent[];
  runs: SubagentRun[];
  logs: TelemetryLog[];
  documents: LegalDocument[];
  chronology: ChronologyEvent[];
  totalSkills: number;
  runningAgentId: string | null;
  onRunAgent: (agentId: string) => void;
  onRunAllAgents: () => void;
}

export const RomerTelemetry: React.FC<RomerTelemetryProps> = ({
  agents,
  runs,
  logs,
  documents,
  chronology,
  totalSkills,
  runningAgentId,
  onRunAgent,
  onRunAllAgents,
}) => {
  const allFindings = documents.flatMap((d) => d.riskAnalysis || []);
  const redCount = allFindings.filter((f) => f.level === 'RED').length;
  const yellowCount = allFindings.filter((f) => f.level === 'YELLOW').length;
  const highEvents = chronology.filter((c) => c.significance === 'HIGH').length;

  const latestByAgent = new Map<string, SubagentRun>();
  for (const r of runs) {
    if (!latestByAgent.has(r.agentId)) latestByAgent.set(r.agentId, r);
  }

  return (
    <div className="h-full overflow-y-auto bg-[#0A0B0D] p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#22262E] pb-4">
        <div>
          <div className="text-[10px] font-mono-tabular uppercase tracking-[0.2em] text-[#00E5FF]">
            ROMER COMMAND TELEMETRY • LEGAL OPERATIONS
          </div>
          <h2 className="text-lg font-semibold text-[#E6EDF3] mt-0.5">
            Painel Operacional Multiagente &amp; Auditoria em Tempo Real
          </h2>
        </div>

        <button
          onClick={onRunAllAgents}
          className="flex items-center gap-2 px-3.5 py-2 rounded-md bg-[#D4FF00] text-[#0A0B0D] text-xs font-semibold hover:bg-[#c5ee00] transition-colors cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${runningAgentId === 'ALL' ? 'animate-spin' : ''}`} />
          Executar Ciclo dos 10 Subagentes
        </button>
      </div>

      {/* Top Row: KPI Left + Curve Center + Signals Feed Right (Reference 2 layout) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* Left KPI Stack */}
        <div className="xl:col-span-3 space-y-3">
          <div className="romer-card rounded-lg p-3.5">
            <div className="flex items-center justify-between text-[11px] text-[#8B949E]">
              <span className="font-mono-tabular uppercase">Skills Ativas</span>
              <span className="text-[#00E5FF] font-mono-tabular">100%</span>
            </div>
            <div className="flex items-end justify-between mt-2">
              <span className="text-2xl font-bold font-mono-tabular text-[#E6EDF3]">{totalSkills}</span>
              <svg width="88" height="28" viewBox="0 0 88 28">
                <path d="M2 22 C18 20, 28 8, 44 14 C60 20, 72 5, 86 7" fill="none" stroke="#00E5FF" strokeWidth="2" />
              </svg>
            </div>
          </div>

          <div className="romer-card rounded-lg p-3.5">
            <div className="flex items-center justify-between text-[11px] text-[#8B949E]">
              <span className="font-mono-tabular uppercase">Riscos Críticos (RED)</span>
              <span className="text-[#D4FF00] font-mono-tabular">{yellowCount} YELLOW</span>
            </div>
            <div className="flex items-end justify-between mt-2">
              <span className="text-2xl font-bold font-mono-tabular text-[#D4FF00]">{redCount}</span>
              <svg width="88" height="28" viewBox="0 0 88 28">
                <path d="M2 18 L18 15 L34 22 L52 9 L68 13 L86 6" fill="none" stroke="#D4FF00" strokeWidth="2" />
              </svg>
            </div>
          </div>

          <div className="romer-card rounded-lg p-3.5">
            <div className="flex items-center justify-between text-[11px] text-[#8B949E]">
              <span className="font-mono-tabular uppercase">Marcos Probatórios</span>
              <span className="text-[#00E5FF] font-mono-tabular">{highEvents} Alta Prioridade</span>
            </div>
            <div className="flex items-end justify-between mt-2">
              <span className="text-2xl font-bold font-mono-tabular text-[#E6EDF3]">{chronology.length}</span>
              <svg width="88" height="28" viewBox="0 0 88 28">
                <path d="M2 24 Q24 22, 42 12 T86 4" fill="none" stroke="#00E5FF" strokeWidth="2" />
              </svg>
            </div>
          </div>
        </div>

        {/* Center Main Romer Wave Chart */}
        <div className="xl:col-span-5 romer-card-glow-cyan rounded-lg p-4 flex flex-col justify-between dot-grid-bg">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-[10px] font-mono-tabular uppercase tracking-widest text-[#8B949E]">
                SINAIS &amp; CARGA OPERACIONAL
              </div>
              <div className="text-sm font-semibold text-[#E6EDF3] mt-0.5">
                Fluxo de Execuções Jurídicas e Triagem
              </div>
            </div>
            <div className="flex items-center gap-3 text-[11px] font-mono-tabular">
              <span className="flex items-center gap-1 text-[#00E5FF]">
                <span className="w-2 h-2 rounded-full bg-[#00E5FF]" /> Precisão
              </span>
              <span className="flex items-center gap-1 text-[#D4FF00]">
                <span className="w-2 h-2 rounded-full bg-[#D4FF00]" /> Alertas
              </span>
            </div>
          </div>

          <div className="my-3">
            <svg viewBox="0 0 460 175" className="w-full h-44 overflow-visible">
              <defs>
                <linearGradient id="cyanFill" x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0%" stopColor="#00E5FF" stopOpacity="0.28" />
                  <stop offset="100%" stopColor="#00E5FF" stopOpacity="0.0" />
                </linearGradient>
              </defs>
              <line x1="0" y1="145" x2="460" y2="145" stroke="#22262E" strokeDasharray="3 3" />
              <line x1="0" y1="95" x2="460" y2="95" stroke="#22262E" strokeDasharray="3 3" />
              <line x1="0" y1="45" x2="460" y2="45" stroke="#22262E" strokeDasharray="3 3" />

              <path
                d="M10,125 C75,115 110,55 170,68 C230,82 265,132 325,112 C380,92 415,42 450,48 L450,160 L10,160 Z"
                fill="url(#cyanFill)"
              />
              <path
                d="M10,125 C75,115 110,55 170,68 C230,82 265,132 325,112 C380,92 415,42 450,48"
                fill="none"
                stroke="#00E5FF"
                strokeWidth="2.5"
              />
              <path
                d="M10,138 C85,130 135,98 195,92 C255,86 300,62 355,74 C405,84 425,65 450,58"
                fill="none"
                stroke="#D4FF00"
                strokeWidth="1.8"
                strokeDasharray="4 3"
              />
              <circle cx="170" cy="68" r="4.5" fill="#0A0B0D" stroke="#00E5FF" strokeWidth="2.5" />
              <circle cx="325" cy="112" r="4.5" fill="#0A0B0D" stroke="#00E5FF" strokeWidth="2.5" />
              <circle cx="450" cy="48" r="5" fill="#D4FF00" />
            </svg>
          </div>

          <div className="flex items-center justify-between text-[11px] font-mono-tabular text-[#8B949E] border-t border-[#22262E] pt-2.5">
            <span>DOCUMENTOS INDEXADOS: {documents.length}</span>
            <span>LOGS TELEMETRIA: {logs.length}</span>
            <span className="text-[#00E5FF]">STATUS: OPERATIONAL</span>
          </div>
        </div>

        {/* Right Live Signals Feed */}
        <div className="xl:col-span-4 romer-card rounded-lg p-4 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <span className="text-[11px] font-mono-tabular uppercase tracking-wider text-[#8B949E]">
              FEED AO VIVO DE SINAIS
            </span>
            <Activity className="w-3.5 h-3.5 text-[#00E5FF]" />
          </div>
          <div className="space-y-2 overflow-y-auto max-h-[250px] pr-1">
            {logs.slice(0, 8).map((l) => {
              const dotColor =
                l.level === 'ALERT'
                  ? 'bg-red-400'
                  : l.level === 'WARN'
                  ? 'bg-[#D4FF00]'
                  : 'bg-[#00E5FF]';
              return (
                <div
                  key={l.id}
                  className="bg-[#0A0B0D] border border-[#22262E] rounded-md p-2.5 text-xs flex items-start gap-2.5"
                >
                  <span className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${dotColor}`} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono-tabular text-[11px] font-semibold text-[#E6EDF3] truncate">
                        {l.source}
                      </span>
                      <span className="font-mono-tabular text-[10px] text-[#8B949E]">
                        {new Date(l.createdAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#9CA3AF] mt-0.5 leading-snug">{l.message}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* 10 Autonomous Subagents Grid */}
      <div>
        <div className="flex items-center justify-between mb-2.5">
          <h3 className="text-xs font-mono-tabular uppercase tracking-wider text-[#8B949E] flex items-center gap-2">
            <Bot className="w-4 h-4 text-[#00E5FF]" />
            Orquestração dos 10 Subagentes Jurídicos Autônomos
          </h3>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-3">
          {agents.map((ag) => {
            const run = latestByAgent.get(ag.id);
            const isAlert = run?.status === 'ALERT';
            const isWarn = run?.status === 'HIGH_LOAD';
            return (
              <div
                key={ag.id}
                className="romer-card rounded-lg p-3 flex flex-col justify-between hover:border-[#00E5FF]/40 transition-colors"
              >
                <div>
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-semibold font-mono-tabular text-[#E6EDF3] truncate">
                      @{ag.id}
                    </span>
                    <span
                      className={`text-[9px] font-mono-tabular px-1.5 py-0.5 rounded border ${
                        isAlert
                          ? 'text-red-300 border-red-500/40 bg-red-500/10'
                          : isWarn
                          ? 'text-[#D4FF00] border-[#D4FF00]/40 bg-[#D4FF00]/10'
                          : 'text-[#00E5FF] border-[#00E5FF]/40 bg-[#00E5FF]/10'
                      }`}
                    >
                      {run?.status || 'READY'}
                    </span>
                  </div>
                  <div className="text-[10px] text-[#8B949E] mt-0.5">{ag.areaLabel}</div>
                  <p className="text-[11px] text-[#9CA3AF] mt-2 line-clamp-3 leading-relaxed">
                    {run?.summary || ag.description}
                  </p>
                </div>

                <button
                  onClick={() => onRunAgent(ag.id)}
                  disabled={runningAgentId === ag.id}
                  className="mt-3 w-full flex items-center justify-center gap-1.5 py-1.5 rounded bg-[#0A0B0D] hover:bg-[#1A1F28] border border-[#22262E] text-[11px] text-[#00E5FF] transition-colors cursor-pointer"
                >
                  {runningAgentId === ag.id ? (
                    <RefreshCw className="w-3 h-3 animate-spin" />
                  ) : (
                    <Play className="w-3 h-3" />
                  )}
                  Executar Agora
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Bottom Romer Status Banner */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
        <div className="rounded-lg p-4 bg-[#E0F7FA] text-[#0A0B0D]">
          <div className="flex items-center gap-2 text-xs font-mono-tabular uppercase font-bold">
            <ShieldCheck className="w-4 h-4" /> Grounded Citations &amp; Compliance Guardrails
          </div>
          <p className="text-sm font-medium mt-1.5">
            Todas as peças redigidas preservam vínculo estrito com documentos OCR e URLs verificáveis de jurisprudência.
          </p>
        </div>
        <div className="rounded-lg p-4 bg-[#D4FF00] text-[#0A0B0D]">
          <div className="flex items-center gap-2 text-xs font-mono-tabular uppercase font-bold">
            <AlertTriangle className="w-4 h-4" /> Monitoramento Contínuo Ativo
          </div>
          <p className="text-sm font-medium mt-1.5">
            {redCount > 0
              ? `${redCount} desvios críticos detectados no Playbook. Revise os achados no Editor Central.`
              : 'Nenhum desvio RED pendente sem revisão no workspace ativo.'}
          </p>
        </div>
      </div>
    </div>
  );
};
