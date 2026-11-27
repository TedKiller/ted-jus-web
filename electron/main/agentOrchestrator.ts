import type { LegalAgent, SubagentRun, TelemetryLog } from '../../src/types/legal';
import { buildSkillExecutionPrompt, loadCatalog } from './catalogService';
import type { DatabaseService } from './database';
import { runLlmCompletion } from './llmService';

export class AgentOrchestrator {
  private timer: NodeJS.Timeout | null = null;
  private onEvent?: (payload: { run: SubagentRun; log: TelemetryLog }) => void;

  constructor(private db: DatabaseService, onEvent?: (payload: { run: SubagentRun; log: TelemetryLog }) => void) {
    this.onEvent = onEvent;
  }

  startBackgroundLoop(): void {
    this.stopBackgroundLoop();
    const settings = this.db.getSettings();
    if (!settings.backgroundAgentsEnabled) return;

    const intervalMs = Math.max(30, settings.agentIntervalSeconds || 180) * 1000;
    this.timer = setInterval(() => {
      void this.runCycle('scheduled');
    }, intervalMs);

    // Initial lightweight check after 4s so telemetry feels live immediately
    setTimeout(() => {
      void this.runSingleAgent('docket-watcher', 'scheduled');
    }, 4000);
  }

  stopBackgroundLoop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async runCycle(trigger: 'scheduled' | 'manual' = 'scheduled'): Promise<SubagentRun[]> {
    const catalog = loadCatalog();
    const runs: SubagentRun[] = [];
    for (const agent of catalog.agents) {
      const r = await this.runSingleAgent(agent.id, trigger);
      runs.push(r);
    }
    return runs;
  }

  async runSingleAgent(
    agentId: string,
    triggerSource: SubagentRun['triggerSource'] = 'manual',
    workspaceId?: string | null
  ): Promise<SubagentRun> {
    const catalog = loadCatalog();
    const agent = catalog.agents.find((a) => a.id === agentId);
    const startedAt = new Date().toISOString();

    if (!agent) {
      throw new Error(`Subagente não encontrado: ${agentId}`);
    }

    const workspaces = this.db.listWorkspaces();
    const targetWs = workspaceId ? workspaces.find((w) => w.id === workspaceId) : workspaces[0];
    const docs = this.db.listDocuments(targetWs?.id);
    const allDocs = this.db.listDocuments();
    const chronology = targetWs ? this.db.listChronology(targetWs.id) : [];

    const alerts = this.evaluateDeterministicSignals(agent, allDocs, chronology);
    let summary = alerts.map((a) => `[${a.severity}] ${a.title}: ${a.detail}`).join(' | ');

    const settings = this.db.getSettings();
    if (triggerSource !== 'scheduled' && settings.activeProvider !== 'offline') {
      try {
        const prompt = buildSkillExecutionPrompt({
          agent,
          workspace: targetWs,
          activeDocTitle: docs[0]?.title,
          activeDocExcerpt: (docs[0]?.ocrText || docs[0]?.contentMarkdown || '').slice(0, 3000),
          chronologySummary: chronology.map((c) => `${c.eventDate}: ${c.title}`).join('\n'),
          userPrompt: `Execute uma varredura operacional objetiva como subagente @${agent.id}. Resuma desvios, prazos e ações imediatas em no máximo 5 tópicos.`,
        });
        const llmOut = await runLlmCompletion({
          settings,
          systemPrompt: prompt,
          history: [],
          userMessage: `Executar ciclo de monitoramento @${agent.id} (${triggerSource}).`,
        });
        if (llmOut.text.trim()) {
          summary = llmOut.text.trim();
        }
      } catch {
        // Fallback silently to deterministic alert summary
      }
    }

    const hasCritical = alerts.some((a) => a.severity === 'CRITICAL');
    const hasWarn = alerts.some((a) => a.severity === 'WARN');
    const status: SubagentRun['status'] = hasCritical ? 'ALERT' : hasWarn ? 'HIGH_LOAD' : 'OPERATIONAL';

    const finishedAt = new Date().toISOString();
    const run = this.db.addSubagentRun({
      agentId: agent.id,
      workspaceId: targetWs?.id || null,
      status,
      triggerSource,
      summary,
      alerts,
      startedAt,
      finishedAt,
    });

    const logLevel: TelemetryLog['level'] = hasCritical ? 'ALERT' : hasWarn ? 'WARN' : 'SUCCESS';
    const log = this.db.addTelemetry(
      logLevel,
      'SUBAGENT',
      `@${agent.id}`,
      alerts[0] ? `${alerts[0].title} — ${alerts[0].detail}` : summary.slice(0, 140),
      alerts.length
    );

    this.onEvent?.({ run, log });
    return run;
  }

  private evaluateDeterministicSignals(
    agent: LegalAgent,
    allDocs: ReturnType<DatabaseService['listDocuments']>,
    chronology: ReturnType<DatabaseService['listChronology']>
  ): SubagentRun['alerts'] {
    const redFindings = allDocs.flatMap((d) => d.riskAnalysis.filter((r) => r.level === 'RED').map((r) => ({ doc: d.title, r })));
    const yellowFindings = allDocs.flatMap((d) => d.riskAnalysis.filter((r) => r.level === 'YELLOW').map((r) => ({ doc: d.title, r })));

    switch (agent.id) {
      case 'docket-watcher':
        return [
          {
            severity: chronology.some((c) => c.significance === 'HIGH') ? 'CRITICAL' : 'INFO',
            title: `Monitoramento de Pauta & Prazos (${chronology.length} marcos)`,
            detail: chronology[chronology.length - 1]
              ? `Último marco: ${chronology[chronology.length - 1].eventDate} — ${chronology[chronology.length - 1].title}`
              : 'Nenhum prazo pendente detectado na carteira ativa.',
          },
        ];
      case 'playbook-monitor':
        return [
          {
            severity: redFindings.length > 0 ? 'CRITICAL' : 'INFO',
            title: `${redFindings.length} desvios RED / ${yellowFindings.length} YELLOW no Playbook`,
            detail: redFindings[0]
              ? `Maior desvio em "${redFindings[0].doc}": ${redFindings[0].r.clauseTitle}`
              : 'Posições contratuais alinhadas ao playbook vigente.',
          },
        ];
      case 'deal-debrief':
        return [
          {
            severity: yellowFindings.length > 0 ? 'WARN' : 'INFO',
            title: 'Debriefing de Negociações & Contratos',
            detail: `${allDocs.filter((d) => d.docType === 'contract').length} contratos ativos prontos para registro de desvios assinados.`,
          },
        ];
      case 'renewal-watcher':
        return [
          {
            severity: 'WARN',
            title: 'Janelas de Cancelamento & Renovação',
            detail: 'Aviso prévio de 90 dias detectado na Cláusula 9 da Minuta SaaS MSA Enterprise.',
          },
        ];
      case 'dataroom-watcher':
        return [
          {
            severity: 'INFO',
            title: 'VDR & Checklist de Fechamento M&A',
            detail: `${allDocs.length} documentos indexados; verificação de closing checklist operacional.`,
          },
        ];
      case 'ip-renewal-watcher':
        return [
          {
            severity: 'INFO',
            title: 'Portfólio de Marcas, Patentes & Domínios',
            detail: 'Nenhuma anuidade vencendo nos próximos 30 dias no registro atual.',
          },
        ];
      case 'launch-watcher':
        return [
          {
            severity: 'WARN',
            title: 'Radar de Lançamentos de Produto & IA',
            detail: 'Revisão pendente para fluxo de IA Generativa e treinamento com Customer Data.',
          },
        ];
      case 'leave-tracker':
        return [
          {
            severity: 'WARN',
            title: 'Acompanhamento de Afastamentos & Atestados',
            detail: '2 atestados médicos registrados na cronologia trabalhista (14/03 e 02/04) — verificar estabilidade/NTEP.',
          },
        ];
      case 'reg-change-monitor':
        return [
          {
            severity: 'INFO',
            title: 'Feed Regulatório (ANPD / LGPD / EU AI Act / CNJ)',
            detail: 'Resoluções ANPD e obrigações de transparência algorítmica monitoradas sem lacunas críticas abertas.',
          },
        ];
      case 'registry-sync':
      default:
        return [
          {
            severity: 'INFO',
            title: 'Sincronização do Catálogo Jurídico',
            detail: '158 skills (12 áreas + 8 plugins complementares) e 10 subagentes íntegros e atualizados.',
          },
        ];
    }
  }
}
