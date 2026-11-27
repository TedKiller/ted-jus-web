import React from 'react';
import {
  ArrowLeft,
  Award,
  Briefcase,
  Calendar,
  Cpu,
  Database,
  FileCheck2,
  Scale,
  ShieldCheck,
  Sparkles,
  User,
} from 'lucide-react';

interface CreditsViewProps {
  totalSkills: number;
  totalAgents: number;
  totalProfiles: number;
  onClose: () => void;
}

export const CreditsView: React.FC<CreditsViewProps> = ({
  totalSkills,
  totalAgents,
  totalProfiles,
  onClose,
}) => {
  return (
    <div className="h-full overflow-y-auto bg-[#0A0B0D] dot-grid-bg p-6">
      <div className="max-w-4xl mx-auto space-y-6">
        {/* Top Action Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#22262E] pb-4">
          <div>
            <div className="text-[10px] font-mono-tabular uppercase tracking-[0.22em] text-[#00E5FF]">
              TED JUS • SOBRE &amp; CRÉDITOS OFICIAIS
            </div>
            <h1 className="text-xl font-semibold text-[#E6EDF3] mt-1">
              Créditos do Sistema e Autoria
            </h1>
          </div>

          <button
            onClick={onClose}
            className="flex items-center gap-2 px-3.5 py-2 rounded-md bg-[#121418] hover:bg-[#1B2028] border border-[#00E5FF]/40 text-xs font-medium text-[#00E5FF] transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Voltar ao Editor Principal
          </button>
        </div>

        {/* Brand Identity Card */}
        <div className="romer-card-glow-cyan rounded-xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-5">
          <div className="flex items-start gap-4">
            <div className="w-14 h-14 rounded-xl bg-[#0A0B0D] border border-[#00E5FF]/50 flex items-center justify-center shrink-0 shadow-[0_0_24px_rgba(0,229,255,0.18)]">
              <Scale className="w-7 h-7 text-[#00E5FF]" />
            </div>
            <div>
              <div className="flex items-center gap-2.5">
                <h2 className="text-2xl font-bold tracking-tight text-[#E6EDF3]">Ted JUS</h2>
                <span className="px-2 py-0.5 rounded-full bg-[#D4FF00]/15 border border-[#D4FF00]/40 text-[#D4FF00] text-[10px] font-mono-tabular font-semibold">
                  v1.0.0
                </span>
              </div>
              <p className="text-xs text-[#9CA3AF] mt-1.5 max-w-xl leading-relaxed">
                Ambiente Desktop Jurídico Multiagentes com Orquestração de {totalSkills} Skills Especializadas,{' '}
                {totalAgents} Subagentes Autônomos, {totalProfiles} Perfis de Prática, OCR Local, Pesquisa
                Jurisprudencial Verificável e Motores Multi-LLM.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 text-[11px] font-mono-tabular text-[#00E5FF] bg-[#0A0B0D] border border-[#22262E] px-3 py-2 rounded-lg shrink-0">
            <Award className="w-4 h-4 text-[#D4FF00]" />
            <span>ENGENHARIA LEGALTECH</span>
          </div>
        </div>

        {/* Mandatory Credits Metadata Cards */}
        <div>
          <div className="text-[11px] font-mono-tabular uppercase tracking-wider text-[#8B949E] mb-3">
            Ficha Técnica de Autoria
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <CreditFieldCard
              icon={<User className="w-4 h-4 text-[#00E5FF]" />}
              label="Nome / Autor"
              value="Jheison Douglas Souto"
              accent="cyan"
            />
            <CreditFieldCard
              icon={<Calendar className="w-4 h-4 text-[#D4FF00]" />}
              label="Data de Criação"
              value="2026"
              accent="lime"
            />
            <CreditFieldCard
              icon={<Briefcase className="w-4 h-4 text-[#00E5FF]" />}
              label="Cargo"
              value="Analista de TI"
              accent="cyan"
            />
          </div>
        </div>

        {/* System Architecture Summary */}
        <div className="romer-card rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-[#22262E] pb-3">
            <span className="text-xs font-mono-tabular uppercase tracking-wider text-[#E6EDF3]">
              Arquitetura &amp; Módulos Integrados do Ted JUS
            </span>
            <span className="text-[10px] font-mono-tabular text-[#D4FF00]">OPERATIONAL</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <SpecTile
              icon={<Sparkles className="w-4 h-4 text-[#00E5FF]" />}
              title={`${totalSkills} Skills Jurídicas`}
              desc="12 áreas práticas + 8 plugins complementares (OCR, PDF, Office, Grounded Citations)."
            />
            <SpecTile
              icon={<Cpu className="w-4 h-4 text-[#D4FF00]" />}
              title="Motores Multi-LLM"
              desc="OpenAI (GPT-4o / o3), Google Gemini 2.5, Anthropic Claude e Ollama Local."
            />
            <SpecTile
              icon={<FileCheck2 className="w-4 h-4 text-[#00E5FF]" />}
              title="Pipeline & Playbook"
              desc="Triagem GREEN/YELLOW/RED, cronologia probatória e exportação .DOCX/.PDF/.XLSX/.PPTX."
            />
            <SpecTile
              icon={<Database className="w-4 h-4 text-[#D4FF00]" />}
              title="Persistência Local SQLite"
              desc="Armazenamento seguro de workspaces, documentos, citações e chaves com SafeStorage."
            />
          </div>
        </div>

        {/* Footer Return Action */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#22262E]">
          <div className="flex items-center gap-2 text-[11px] text-[#8B949E]">
            <ShieldCheck className="w-4 h-4 text-[#00E5FF]" />
            <span>Ted JUS © 2026 — Desenvolvido por Jheison Douglas Souto (Analista de TI).</span>
          </div>
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-md bg-[#D4FF00] hover:bg-[#c5ee00] text-[#0A0B0D] text-xs font-semibold transition-colors cursor-pointer"
          >
            Fechar e Retornar ao Workspace
          </button>
        </div>
      </div>
    </div>
  );
};

const CreditFieldCard: React.FC<{
  icon: React.ReactNode;
  label: string;
  value: string;
  accent: 'cyan' | 'lime';
}> = ({ icon, label, value, accent }) => (
  <div className="romer-card rounded-xl p-4 space-y-2 hover:border-[#00E5FF]/40 transition-colors">
    <div className="flex items-center justify-between">
      <span className="text-[10px] font-mono-tabular uppercase tracking-wider text-[#8B949E]">
        {label}
      </span>
      <span
        className={`p-1.5 rounded-md bg-[#0A0B0D] border ${
          accent === 'lime' ? 'border-[#D4FF00]/30' : 'border-[#00E5FF]/30'
        }`}
      >
        {icon}
      </span>
    </div>
    <div className="text-base font-semibold text-[#E6EDF3] tracking-tight">{value}</div>
  </div>
);

const SpecTile: React.FC<{
  icon: React.ReactNode;
  title: string;
  desc: string;
}> = ({ icon, title, desc }) => (
  <div className="bg-[#0A0B0D] border border-[#22262E] rounded-lg p-3 space-y-1.5">
    <div className="flex items-center gap-2 text-[#E6EDF3] font-medium">
      {icon}
      <span>{title}</span>
    </div>
    <p className="text-[11px] text-[#8B949E] leading-relaxed">{desc}</p>
  </div>
);
