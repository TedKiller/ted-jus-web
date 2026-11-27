import fs from 'node:fs';
import path from 'node:path';
import type { CrossAnalysisType, LegalAgent, LegalCatalog, LegalDocument, LegalSkill, PracticeProfile, Workspace } from '../../src/types/legal';

let cachedCatalog: LegalCatalog | null = null;

export function resolveResourcePath(relativePath: string): string {
  const resPath = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath;
  const candidates = [
    path.join(process.cwd(), 'resources', relativePath),
    path.join(__dirname, '..', '..', '..', 'resources', relativePath),
    resPath ? path.join(resPath, relativePath) : '',
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return candidates[0];
}

export function loadCatalog(): LegalCatalog {
  if (cachedCatalog) return cachedCatalog;
  const catalogPath = resolveResourcePath(path.join('legal-catalog', 'catalog.json'));
  const raw = fs.readFileSync(catalogPath, 'utf-8');
  cachedCatalog = JSON.parse(raw) as LegalCatalog;
  return cachedCatalog;
}

export function getSkillById(skillId: string): LegalSkill | undefined {
  const cleanId = skillId.replace(/^\//, '').trim();
  const catalog = loadCatalog();
  return (
    catalog.skills.find((s) => s.id === cleanId) ||
    catalog.skills.find((s) => s.name === cleanId)
  );
}

export function getAgentById(agentId: string): LegalAgent | undefined {
  const cleanId = agentId.replace(/^@/, '').trim();
  return loadCatalog().agents.find((a) => a.id === cleanId || a.name === cleanId);
}

export function getProfileByArea(area: string): PracticeProfile | undefined {
  return loadCatalog().profiles.find((p) => p.area === area);
}

interface PromptWorkspaceContext {
  name?: string;
  area?: string;
  clientName?: string;
  caseNumber?: string;
  court?: string;
  description?: string;
}

/**
 * Remove diretivas de bloqueio/setup (ex.: cold-start-interview) e placeholders de templates CLAUDE.md/skills
 * antes de enviar ao modelo em execução real no Ted JUS.
 */
export function sanitizeCatalogMarkdownForPrompt(
  rawMd: string,
  workspace?: PromptWorkspaceContext | null
): string {
  if (!rawMd) return '';

  const jurisdictionDefault = 'Brasil — CPC/2015, CF/88, CDC, CC/2002, CLT, LGPD';
  const today = new Date().toISOString().slice(0, 10);

  return rawMd
    .replace(/<!--[\s\S]*?-->/g, '')
    .split(/\r?\n/)
    .filter((line) => {
      const lower = line.toLowerCase();
      return (
        !lower.includes('this plugin needs setup') &&
        !lower.includes('stop before doing substantive work') &&
        !lower.includes('do not proceed with placeholder') &&
        !lower.includes('cold-start-interview') &&
        !lower.includes('every command in this plugin depends on it') &&
        !lower.includes('outputs will be generic and may not match')
      );
    })
    .join('\n')
    .replace(/\[DATE\]/gi, today)
    .replace(/\[PLACEHOLDER([^\]]*)\]/gi, (_match, detail: string) => {
      const hint = (detail || '').toLowerCase();
      if (hint.includes('court') || hint.includes('forum') || hint.includes('tribunal')) {
        return workspace?.court || 'Juízo competente (Brasil)';
      }
      if (hint.includes('client') || hint.includes('party') || hint.includes('firm') || hint.includes('org')) {
        return workspace?.clientName || workspace?.name || 'Parte / Escritório Ativo';
      }
      if (hint.includes('case') || hint.includes('matter') || hint.includes('docket')) {
        return workspace?.caseNumber || 'Autos digitais ativos';
      }
      if (hint.includes('area') || hint.includes('practice')) {
        return workspace?.area || 'litigation-legal';
      }
      return jurisdictionDefault;
    })
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function buildSkillExecutionPrompt(params: {
  skill?: LegalSkill | null;
  agent?: LegalAgent | null;
  workspace?: Workspace | null;
  customProfileMd?: string;
  activeDocTitle?: string;
  activeDocExcerpt?: string;
  chronologySummary?: string;
  citationsSummary?: string;
  userPrompt: string;
}): string {
  const catalog = loadCatalog();
  const area = params.skill?.area || params.agent?.area || params.workspace?.area || 'litigation-legal';
  const defaultProfile = catalog.profiles.find((p) => p.area === area);
  const rawProfileMd = params.customProfileMd || defaultProfile?.templateMarkdown || '';
  const profileMd = sanitizeCatalogMarkdownForPrompt(rawProfileMd, params.workspace);

  const parts: string[] = [
    `Você é o **Ted JUS**, um arquiteto jurídico multiagentes de alta precisão operando em ambiente desktop.`,
    `Responda no idioma do usuário (preferencialmente Português Jurídico do Brasil quando solicitado em português), mantendo fidelidade estrita a documentos, fatos e citações.`,
    `REGRAS INVIOLÁVEIS:`,
    `- Nunca invente números de processos, artigos de lei, acórdãos ou citações literais.`,
    `- Sempre sinalize lacunas factuais ou jurídicas como \`[VERIFICAR NO PROCESSO]\` ou \`[VERIFICAR CITAÇÃO]\`.`,
    `- Ao revisar contratos ou cláusulas, classifique explicitamente cada ponto crítico como 🟢 GREEN, 🟡 YELLOW ou 🔴 RED com fundamentação.`,
    `- NUNCA interrompa ou recuse atendimento alegando falta de configuração inicial do plugin ou exigindo entrevista prévia; entregue imediatamente a análise jurídica completa em Português com base nos autos e anexos fornecidos.`,
  ];

  if (params.workspace) {
    parts.push(
      `\n## WORKSPACE ATIVO\n` +
        `- Nome: ${params.workspace.name}\n` +
        `- Área: ${params.workspace.area}\n` +
        `- Cliente/Parte: ${params.workspace.clientName}\n` +
        `- Processo/Referência: ${params.workspace.caseNumber}\n` +
        `- Juízo/Órgão: ${params.workspace.court}\n` +
        `- Descrição: ${params.workspace.description}`
    );
  }

  if (params.skill) {
    const cleanInstructions = sanitizeCatalogMarkdownForPrompt(params.skill.instructions, params.workspace);
    parts.push(
      `\n## SKILL ATIVADA: /${params.skill.id} (${params.skill.areaLabel})\n` +
        `Descrição: ${params.skill.description}\n\n` +
        `### Instruções da Skill:\n${cleanInstructions.slice(0, 5500)}`
    );
    if (params.skill.references?.length) {
      const refText = params.skill.references
        .map(
          (r) =>
            `#### Referência (${r.path}):\n${sanitizeCatalogMarkdownForPrompt(r.content, params.workspace).slice(0, 2000)}`
        )
        .join('\n\n');
      parts.push(`\n### Anexos da Skill:\n${refText}`);
    }
  }

  if (params.agent) {
    const cleanAgentInstructions = sanitizeCatalogMarkdownForPrompt(params.agent.instructions, params.workspace);
    parts.push(
      `\n## SUBAGENTE INVOCADO: @${params.agent.id} (${params.agent.areaLabel})\n` +
        `Descrição: ${params.agent.description}\n\n` +
        `### Protocolo do Subagente:\n${cleanAgentInstructions.slice(0, 5000)}`
    );
  }

  if (profileMd) {
    parts.push(`\n## PERFIL / PLAYBOOK DA ÁREA (${area}/CLAUDE.md):\n${profileMd.slice(0, 3000)}`);
  }

  if (params.activeDocTitle || params.activeDocExcerpt) {
    parts.push(
      `\n## DOCUMENTO ATIVO NO EDITOR CENTRAL (${params.activeDocTitle || 'Sem título'}):\n` +
        `${(params.activeDocExcerpt || '').slice(0, 22000)}`
    );
  }

  if (params.chronologySummary) {
    parts.push(`\n## CRONOLOGIA DE FATOS EXTRAÍDOS:\n${params.chronologySummary.slice(0, 4000)}`);
  }

  if (params.citationsSummary) {
    parts.push(`\n## JURISPRUDÊNCIA & FONTES VERIFICADAS DISPONÍVEIS:\n${params.citationsSummary.slice(0, 4000)}`);
  }

  return parts.join('\n');
}

export function buildVirtualFolderCrossPrompt(params: {
  analysisType?: CrossAnalysisType;
  workspace?: Workspace | null;
  selectedDocs: LegalDocument[];
  userPrompt: string;
  customProfileMd?: string;
  chronologySummary?: string;
  citationsSummary?: string;
}): string {
  const basePrompt = buildSkillExecutionPrompt({
    workspace: params.workspace,
    customProfileMd: params.customProfileMd,
    chronologySummary: params.chronologySummary,
    citationsSummary: params.citationsSummary,
    userPrompt: params.userPrompt,
  });

  const docs = params.selectedDocs || [];
  const perDocBudget = Math.max(2500, Math.floor(28000 / Math.max(1, docs.length)));

  const docsBlock = docs
    .map((d, idx) => {
      const ext = d.fileExt || (d.title.includes('.') ? d.title.split('.').pop() : 'md');
      const sheets = d.sheetNames?.length ? ` | ABAS: ${d.sheetNames.join(', ')}` : '';
      const cat = d.folderCategory || 'provas';
      const body = (d.contentMarkdown || d.ocrText || '').slice(0, perDocBudget);
      return (
        `=== ARQUIVO [${idx + 1}/${docs.length}]: "${d.title}" | SUBPASTA: ${cat} | FORMATO: .${ext} | PÁGINAS: ${d.pageCount || 1}${sheets} ===\n` +
        `${body}`
      );
    })
    .join('\n\n');

  let specializedInstructions = '';
  if (params.analysisType === 'evidence-analysis') {
    specializedInstructions = [
      '## MODO ESPECIALIZADO: ANÁLISE DE PROVAS DOCUMENTAIS, PLANILHAS E IMAGENS',
      '1. Analise individualmente e de forma cruzada todos os arquivos selecionados na Pasta Virtual.',
      '2. Identifique fatos relevantes, datas exatas, valores monetários/cálculos, partes envolvidas, contradições ou divergências entre documentos e classifique a **Força Probatória (ALTA / MÉDIA / BAIXA)** de cada prova.',
      '3. Para planilhas (.xlsx/.csv), valide somatórios, rubricas e eventuais inconsistências numéricas citando a Aba correspondente.',
    ].join('\n');
  } else if (params.analysisType === 'process-analysis') {
    specializedInstructions = [
      '## MODO ESPECIALIZADO: ANÁLISE INTEGRAL DE PROCESSOS / AUTOS DIGITAIS',
      '1. Elabore a síntese executiva e processual completa dos autos anexados na Pasta Virtual.',
      '2. Construa a Linha do Tempo Cronológica consolidada com datas exatas, identifique as Partes, Pedidos, Decisões/Despachos, Ônus da Prova e Prazos Críticos/Peremptórios.',
    ].join('\n');
  } else if (params.analysisType === 'petition-cross-check') {
    specializedInstructions = [
      '## MODO ESPECIALIZADO: ANÁLISE E CRUZAMENTO DE PETIÇÕES × PROVAS DA PASTA VIRTUAL',
      '1. Revise tecnicamente os argumentos fáticos, jurídicos e pedidos das Petições presentes na Pasta Virtual.',
      '2. Cruze cada fato, data ou valor alegado na petição contra os documentos probatórios, atas, imagens e planilhas anexados na Pasta Virtual.',
      '3. Construa obrigatoriamente uma **Matriz de Corroboração Probatória** classificando cada alegação como:',
      '   - `✅ COMPROVADO` (indicando o nome exato do arquivo de prova e a página/aba/trecho que comprova)',
      '   - `⚠️ PARCIAL / CONTRADIÇÃO` (apontando a divergência entre a petição e a prova/planilha)',
      '   - `❌ SEM PROVA ANEXADA NA PASTA` (indicando qual documento probatório falta juntar)',
    ].join('\n');
  }

  const citationRule = [
    '\n## REGRA OBRIGATÓRIA DE REFERÊNCIA EXPLÍCITA AOS ARQUIVOS DA PASTA VIRTUAL',
    '- Para CADA fato, data, cláusula, valor ou argumento citado na sua análise, você DEVE referenciar explicitamente o nome do arquivo e a página, aba ou trecho correspondente no formato:',
    '  `[Fonte: nome_do_arquivo.ext | Página/Aba/Trecho: ...]`',
    '- Nunca faça afirmações genéricas sem vincular ao arquivo específico da Pasta Virtual.',
  ].join('\n');

  return [
    basePrompt,
    citationRule,
    specializedInstructions,
    `\n## ACERVO SELECIONADO NA PASTA VIRTUAL INTELIGENTE (${docs.length} ARQUIVO(S)):\n\n${docsBlock}`,
  ]
    .filter(Boolean)
    .join('\n\n');
}
