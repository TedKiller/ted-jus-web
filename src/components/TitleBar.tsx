import React from 'react';
import {
  Award,
  Cpu,
  LayoutDashboard,
  Minus,
  Scale,
  Settings,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import type { EngineSettings, OmniRouteHealthStatus, Workspace } from '../types/legal';

export type CenterMode = 'editor' | 'telemetry' | 'credits';

interface TitleBarProps {
  activeWorkspace?: Workspace;
  settings: EngineSettings;
  omnirouteHealth?: OmniRouteHealthStatus | null;
  centerMode: CenterMode;
  onToggleCenterMode: (mode: CenterMode) => void;
  onOpenSettings: () => void;
  onRunPipeline: () => void;
  skillCount: number;
  agentCount: number;
}

export const TitleBar: React.FC<TitleBarProps> = ({
  activeWorkspace,
  settings,
  omnirouteHealth,
  centerMode,
  onToggleCenterMode,
  onOpenSettings,
  onRunPipeline,
  skillCount,
  agentCount,
}) => {
  const providerLabel =
    settings.activeProvider === 'offline'
      ? 'Local Engine'
      : settings.activeProvider === 'omniroute'
        ? `OMNIROUTE • ${settings.activeModel}`
        : `${settings.activeProvider.toUpperCase()} • ${settings.activeModel}`;

  const omniDotClass = !omnirouteHealth
    ? 'bg-[#8B949E]'
    : omnirouteHealth.online && omnirouteHealth.authenticated
      ? 'bg-emerald-400 shadow-[0_0_8px_#34d399]'
      : omnirouteHealth.online
        ? 'bg-amber-400 shadow-[0_0_8px_#fbbf24]'
        : 'bg-red-400';

  const omniLabel = !omnirouteHealth
    ? 'OmniRoute :20128'
    : omnirouteHealth.online && omnirouteHealth.authenticated
      ? `OmniRoute Online • ${omnirouteHealth.latencyMs}ms`
      : omnirouteHealth.online
        ? `OmniRoute :20128 • Chave`
        : 'OmniRoute Offline';

  return (
    <header className="h-10 bg-[#0A0B0D] border-b border-[#22262E] flex items-center justify-between px-3 select-none drag-region">
      <div className="flex items-center gap-3 no-drag">
        <div className="flex items-center gap-2">
          <div className="w-6 h-6 rounded-md bg-[#121418] border border-[#00E5FF]/40 flex items-center justify-center shadow-[0_0_12px_rgba(0,229,255,0.2)]">
            <Scale className="w-3.5 h-3.5 text-[#00E5FF]" />
          </div>
          <span className="text-xs font-semibold tracking-wide text-[#E6EDF3]">
            Ted JUS <span className="text-[#8B949E] font-normal">— AI Legal IDE</span>
          </span>
        </div>

        <div className="hidden md:flex items-center gap-1 ml-2 text-[11px] text-[#8B949E]">
          <span className="px-2 py-0.5 rounded bg-[#121418] border border-[#22262E] font-mono-tabular">
            {skillCount} Skills
          </span>
          <span className="px-2 py-0.5 rounded bg-[#121418] border border-[#22262E] font-mono-tabular text-[#D4FF00]">
            {agentCount} Subagentes
          </span>
        </div>

        {activeWorkspace && (
          <div className="hidden lg:flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#121418] border border-[#22262E] text-[11px]">
            <span className="w-1.5 h-1.5 rounded-full bg-[#00E5FF] animate-pulse" />
            <span className="text-[#E6EDF3] font-medium truncate max-w-[200px]">{activeWorkspace.name}</span>
            <span className="text-[#8B949E] font-mono-tabular text-[10px]">{activeWorkspace.caseNumber}</span>
          </div>
        )}
      </div>

      <div className="flex items-center gap-2 no-drag">
        <div className="flex items-center bg-[#121418] border border-[#22262E] rounded-md p-0.5">
          <button
            onClick={() => onToggleCenterMode('editor')}
            className={`px-2.5 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer ${
              centerMode === 'editor'
                ? 'bg-[#1B2028] text-[#00E5FF] border border-[#00E5FF]/30'
                : 'text-[#8B949E] hover:text-[#E6EDF3]'
            }`}
          >
            IDE Jurídica
          </button>
          <button
            onClick={() => onToggleCenterMode('telemetry')}
            className={`px-2.5 py-1 rounded text-[11px] font-medium flex items-center gap-1 transition-colors cursor-pointer ${
              centerMode === 'telemetry'
                ? 'bg-[#1B2028] text-[#D4FF00] border border-[#D4FF00]/30'
                : 'text-[#8B949E] hover:text-[#E6EDF3]'
            }`}
          >
            <LayoutDashboard className="w-3 h-3" />
            Telemetria Romer
          </button>
          <button
            onClick={() => onToggleCenterMode('credits')}
            className={`px-2.5 py-1 rounded text-[11px] font-medium flex items-center gap-1 transition-colors cursor-pointer ${
              centerMode === 'credits'
                ? 'bg-[#1B2028] text-[#00E5FF] border border-[#00E5FF]/30'
                : 'text-[#8B949E] hover:text-[#E6EDF3]'
            }`}
          >
            <Award className="w-3 h-3" />
            Créditos
          </button>
        </div>

        <button
          onClick={onOpenSettings}
          data-testid="omniroute-status-pill"
          title={
            omnirouteHealth?.message ||
            'Status da conexão local com OmniRoute (http://localhost:20128/home). Clique para configurar.'
          }
          className="hidden xl:flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#121418] hover:bg-[#1A1E25] border border-[#22262E] text-[10px] font-mono-tabular text-[#CBD5E1] transition-colors cursor-pointer"
        >
          <span className={`w-2 h-2 rounded-full ${omniDotClass}`} />
          <span>{omniLabel}</span>
        </button>

        <button
          onClick={onRunPipeline}
          title="Executar Pipeline OCR -> Cronologia -> Jurisprudência -> Petição"
          className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#00E5FF]/10 hover:bg-[#00E5FF]/20 border border-[#00E5FF]/40 text-[#00E5FF] text-[11px] font-medium transition-colors cursor-pointer"
        >
          <Sparkles className="w-3 h-3" />
          Pipeline Petição
        </button>

        <button
          onClick={onOpenSettings}
          className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#121418] hover:bg-[#1A1E25] border border-[#22262E] text-[11px] text-[#E6EDF3] transition-colors cursor-pointer"
          title="Configurar Chaves de API Multi-LLM e Perfis de Prática"
        >
          <Cpu className="w-3 h-3 text-[#D4FF00]" />
          <span className="max-w-[140px] truncate font-mono-tabular">{providerLabel}</span>
          <Settings className="w-3 h-3 text-[#8B949E]" />
        </button>

        <div className="flex items-center ml-1 border-l border-[#22262E] pl-1">
          <button
            onClick={() => window.tedJusAPI?.window.minimize()}
            className="p-1.5 text-[#8B949E] hover:text-white hover:bg-[#171A20] rounded cursor-pointer"
            title="Minimizar"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => window.tedJusAPI?.window.maximize()}
            className="p-1.5 text-[#8B949E] hover:text-white hover:bg-[#171A20] rounded cursor-pointer"
            title="Maximizar"
          >
            <Square className="w-3 h-3" />
          </button>
          <button
            onClick={() => window.tedJusAPI?.window.close()}
            className="p-1.5 text-[#8B949E] hover:text-white hover:bg-red-500/20 hover:text-red-400 rounded cursor-pointer"
            title="Fechar"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </header>
  );
};
