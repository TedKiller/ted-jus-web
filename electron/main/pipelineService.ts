import crypto from 'node:crypto';
import type {
  ChronologyEvent,
  ClauseFinding,
  JurisprudenceResult,
  LegalDocument,
  PipelineProgress,
  Workspace,
} from '../../src/types/legal';
import { buildSkillExecutionPrompt, getSkillById } from './catalogService';
import type { DatabaseService } from './database';
import { searchJurisprudence } from './jurisprudenceService';
import { runLlmCompletion } from './llmService';

export function extractChronologyDeterministic(text: string, documentId: string, sourceTitle: string): Array<Omit<ChronologyEvent, 'id' | 'createdAt'>> {
  const lines = text.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const events: Array<Omit<ChronologyEvent, 'id' | 'createdAt'>> = [];
  const seen = new Set<string>();

  const dateRegex = /\b(\d{1,2}\/\d{1,2}\/\d{2,4}|\d{4}-\d{2}-\d{2}|\d{1,2}\s+de\s+(?:janeiro|fevereiro|março|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)\s+de\s+\d{4})\b/gi;

  const monthMap: Record<string, string> = {
    janeiro: '01', fevereiro: '02', março: '03', marco: '03', abril: '04',
    maio: '05', junho: '06', julho: '07', agosto: '08', setembro: '09',
    outubro: '10', novembro: '11', dezembro: '12',
  };

  for (const line of lines) {
    const matches = [...line.matchAll(dateRegex)];
    for (const m of matches) {
      const rawDate = m[1];
      let isoDate = rawDate;
      if (/^\d{1,2}\/\d{1,2}\/\d{2,4}$/.test(rawDate)) {
        const [d, mo, y] = rawDate.split('/');
        const fullY = y.length === 2 ? `20${y}` : y;
        isoDate = `${fullY}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`;
      } else {
        const ext = rawDate.toLowerCase().match(/(\d{1,2})\s+de\s+([a-zç]+)\s+de\s+(\d{4})/);
        if (ext && monthMap[ext[2]]) {
          isoDate = `${ext[3]}-${monthMap[ext[2]]}-${ext[1].padStart(2, '0')}`;
        }
      }

      const key = `${isoDate}:${line.slice(0, 40)}`;
      if (seen.has(key)) continue;
      seen.add(key);

      const lower = line.toLowerCase();
      const significance: ChronologyEvent['significance'] =
        /audi[eê]ncia|prazo|senten[çc]a|confiss|atestado|demiss|rescis|acidente|intima[çc]|liminar/.test(lower)
          ? 'HIGH'
          : /contrato|pagamento|admiss|notifica|juntada/.test(lower)
          ? 'MEDIUM'
          : 'LOW';

      events.push({
        workspaceId: '',
        documentId,
        eventDate: isoDate,
        title: line.slice(0, 78) + (line.length > 78 ? '...' : ''),
        description: line.slice(0, 280),
        significance,
        sourceCitation: sourceTitle,
        pageRef: 'OCR/Doc',
      });
    }
  }

  return events.slice(0, 25);
}

export function analyzeDocumentPlaybookDeterministic(text: string): ClauseFinding[] {
  const findings: ClauseFinding[] = [];
  const lower = text.toLowerCase();

  const rules: Array<{
    test: RegExp;
    title: string;
    section: string;
    level: ClauseFinding['level'];
    rationale: string;
    playbookRule: string;
    redline: string;
  }> = [
    {
      test: /(limitad[ao]\s+a[o]?\s+(?:1|um)\s+m[eê]s|cap\s+de\s+1\s+m[eê]s|limita[çc][ãa]o\s+de\s+responsabilidade)/i,
      title: 'Limitação de Responsabilidade (Liability Cap)',
      section: 'Cláusula de Responsabilidade',
      level: 'RED',
      rationale: 'Teto indenizatório restrito ou que inclui vazamento de dados/LGPD e propriedade intelectual abaixo do padrão do playbook (12x mensalidade).',
      playbookRule: 'Playbook Comercial §3.2 — Cap & Super-Caps',
      redline: 'Elevar teto para 12 meses de ACV e excluir dolo, violação de IP, sigilo e incidentes LGPD.',
    },
    {
      test: /(treinar|treinamento).*(ia|intelig[eê]ncia artificial|modelos)|dados\s+de\s+entrada.*trein/i,
      title: 'Uso de Dados para Treinamento de Modelos de IA',
      section: 'Cláusula de IA & Dados',
      level: 'RED',
      rationale: 'Permite uso de documentos confidenciais do cliente para treinar modelos terceiros, violando sigilo advocatício e política de Governança de IA.',
      playbookRule: 'AI Governance §5.1 — Zero Training on Client Data',
      redline: 'Inserir vedação expressa de treinamento e retenção zero de prompts/anexos pelo fornecedor.',
    },
    {
      test: /(renova[çc][ãa]o\s+autom[áa]tica|aviso\s+pr[ée]vio\s+de\s+(?:60|90)\s+dias)/i,
      title: 'Renovação Automática / Janela de Cancelamento',
      section: 'Cláusula de Vigência',
      level: 'YELLOW',
      rationale: 'Janela de aviso prévio extensa (60-90 dias) aumenta risco de renovação indesejada.',
      playbookRule: 'Playbook Comercial §7.1 — Renewal Tracker',
      redline: 'Alterar aviso de não renovação para 30 dias e cadastrar marco no renewal-tracker.',
    },
    {
      test: /(confiss[ãa]o|s[úu]mula\s+74|revelia|preclus[ãa]o)/i,
      title: 'Cominação Processual / Risco de Confissão Ficta',
      section: 'Despacho / Audiência',
      level: 'RED',
      rationale: 'Audiência ou intimação com cominação expressa de confissão ou preclusão probatória.',
      playbookRule: 'Litigation — Gestão de Prazos & Depoimentos',
      redline: 'Agendar preparação da parte/testemunhas com 15 dias de antecedência e validar intimação.',
    },
    {
      test: /(vista\s+ao|prazo\s+de\s+\d+\s+dias|intima[çc][ãa]o|cpc,\s*art)/i,
      title: 'Prazo Processual Aberto nos Autos',
      section: 'Movimentação / Despacho',
      level: 'YELLOW',
      rationale: 'Prazo judicial em curso exigindo protocolo tempestivo de manifestação ou impugnação.',
      playbookRule: 'Litigation — Controle de Prazos Peremptórios',
      redline: 'Protocolar peça antes do termo final com comprovação documental anexada.',
    },
    {
      test: /(sigilo|confidencialidade\s+m[úu]tua|foro\s+central|lgpd)/i,
      title: 'Cláusula Padrão de Confidencialidade / Foro / LGPD',
      section: 'Disposições Gerais',
      level: 'GREEN',
      rationale: 'Redação compatível com os parâmetros usuais de reciprocidade e conformidade legal.',
      playbookRule: 'Playbook Geral — Cláusulas Padrão',
      redline: 'Manter redação atual sem objeções.',
    },
  ];

  for (const r of rules) {
    const match = text.match(r.test);
    if (match) {
      const idx = match.index ?? 0;
      const excerpt = text.slice(Math.max(0, idx - 35), Math.min(text.length, idx + 140)).replace(/\s+/g, ' ').trim();
      findings.push({
        id: `clf-${crypto.randomUUID().slice(0, 6)}`,
        clauseTitle: r.title,
        sectionRef: r.section,
        level: r.level,
        excerpt,
        rationale: r.rationale,
        playbookRule: r.playbookRule,
        suggestedRedline: r.redline,
      });
    }
  }

  if (findings.length === 0 && lower.length > 0) {
    findings.push({
      id: `clf-default`,
      clauseTitle: 'Revisão Estrutural Inicial',
      sectionRef: 'Documento Completo',
      level: 'YELLOW',
      excerpt: text.slice(0, 140).replace(/\s+/g, ' ').trim(),
      rationale: 'Nenhum gatilho automático de risco crítico encontrado; recomenda-se revisão humana ou via LLM contra o playbook da área.',
      playbookRule: 'Triagem Padrão',
      suggestedRedline: 'Executar skill /review ou /brief-section-drafter para análise aprofundada.',
    });
  }

  return findings;
}

export async function runPetitionPipeline(params: {
  db: DatabaseService;
  workspace: Workspace;
  sourceDocument: LegalDocument;
  objective: string;
  onProgress: (p: PipelineProgress) => void;
}): Promise<{
  createdPetition: LegalDocument;
  events: ChronologyEvent[];
  citations: JurisprudenceResult[];
}> {
  const { db, workspace, sourceDocument, objective, onProgress } = params;

  onProgress({ stage: 'ocr', message: 'Consolidando texto OCR e analisando peças anexadas...', percent: 20 });
  const rawText = (sourceDocument.ocrText || sourceDocument.contentMarkdown || '').trim();
  const findings = analyzeDocumentPlaybookDeterministic(rawText);
  db.upsertDocument({ ...sourceDocument, riskAnalysis: findings });

  onProgress({ stage: 'facts', message: 'Extraindo fatos, datas e construindo cronologia (/chronology)...', percent: 45 });
  const extracted = extractChronologyDeterministic(rawText, sourceDocument.id, sourceDocument.title).map((ev) => ({
    ...ev,
    workspaceId: workspace.id,
  }));
  const existingEvents = db.listChronology(workspace.id);
  const newEvents = extracted.filter((e) => !existingEvents.some((x) => x.eventDate === e.eventDate && x.title === e.title));
  const createdEvents = newEvents.length > 0 ? db.replaceOrAddChronologyEvents(workspace.id, newEvents) : [];
  const allEvents = db.listChronology(workspace.id);

  onProgress({ stage: 'jurisprudence', message: 'Consultando jurisprudência real com citações verificáveis (/grounded-citations)...', percent: 70 });
  const settings = db.getSettings();
  const searchTerms = extractSearchKeywords(rawText + ' ' + objective);
  const citations = await searchJurisprudence(searchTerms, 'TODOS', settings.tavilyApiKey);
  citations.slice(0, 4).forEach((c) => db.saveCitation(workspace.id, c));

  onProgress({ stage: 'draft', message: 'Redigindo minuta da petição com citações (/brief-section-drafter)...', percent: 90 });
  const drafterSkill = getSkillById('brief-section-drafter');
  const customProfiles = db.listCustomProfiles();
  const chronologyText = allEvents.map((e) => `- [${e.eventDate}] ${e.title} (${e.sourceCitation})`).join('\n');
  const citationsText = citations
    .slice(0, 5)
    .map((c, i) => `[${i + 1}] ${c.tribunal} — ${c.processNumber}: ${c.title}\nEmenta: ${c.ementa}\nFonte: ${c.url}`)
    .join('\n\n');

  let petitionContent = '';
  if (settings.activeProvider !== 'offline') {
    const sysPrompt = buildSkillExecutionPrompt({
      skill: drafterSkill,
      workspace,
      customProfileMd: customProfiles[workspace.area]?.markdown,
      activeDocTitle: sourceDocument.title,
      activeDocExcerpt: rawText,
      chronologySummary: chronologyText,
      citationsSummary: citationsText,
      userPrompt: objective || 'Redigir petição fundamentada baseada nos fatos do documento OCR e nas citações verificadas.',
    });
    const res = await runLlmCompletion({
      settings,
      systemPrompt: sysPrompt,
      history: [],
      userMessage: `Elabore uma petição jurídica completa e estruturada (Endereçamento, Qualificação, Síntese Fática com datas exatas, Direito com citações numeradas e URLs verificáveis, Requerimentos). Objetivo: ${objective}`,
    });
    petitionContent = res.text;
  } else {
    petitionContent = buildStructuredPetitionDraft({
      workspace,
      sourceDocument,
      events: allEvents,
      citations: citations.slice(0, 4),
      objective,
    });
  }

  const createdPetition = db.upsertDocument({
    workspaceId: workspace.id,
    title: `Petição Gerada — ${sourceDocument.title.slice(0, 32)}.md`,
    docType: 'petition',
    mimeType: 'text/markdown',
    contentMarkdown: petitionContent,
    riskAnalysis: findings,
  });

  db.addTelemetry('SUCCESS', 'PIPELINE', 'petition-pipeline', `Pipeline concluído: ${allEvents.length} fatos, ${citations.length} citações verificadas.`, 100);
  onProgress({ stage: 'complete', message: 'Petição gerada e pronta no Editor Central!', percent: 100 });

  return {
    createdPetition,
    events: createdEvents.length ? createdEvents : allEvents,
    citations,
  };
}

function extractSearchKeywords(text: string): string {
  const legalHits = text.match(/(?:horas extras|atestado m[ée]dico|abandono de emprego|confiss[ãa]o|s[úu]mula \d+|lgpd|responsabilidade civil|rescis[ãa]o indireta|adicional de insalubridade|dano moral|vínculo empregatício)/gi);
  if (legalHits && legalHits.length > 0) {
    return [...new Set(legalHits.map((h) => h.toLowerCase()))].slice(0, 3).join(' ');
  }
  return text.replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter((w) => w.length > 4).slice(0, 5).join(' ') || 'ônus da prova CLT CPC';
}

function buildStructuredPetitionDraft(params: {
  workspace: Workspace;
  sourceDocument: LegalDocument;
  events: ChronologyEvent[];
  citations: JurisprudenceResult[];
  objective: string;
}): string {
  const { workspace, sourceDocument, events, citations, objective } = params;
  const chronMd =
    events.length > 0
      ? events.map((e, idx) => `${idx + 1}. **${e.eventDate}** — ${e.description} *(${e.sourceCitation}, ${e.pageRef})*`).join('\n')
      : '1. `[VERIFICAR NO PROCESSO]` — Extrair datas complementares dos autos anexados.';

  const citMd =
    citations.length > 0
      ? citations
          .map(
            (c, i) =>
              `> **[${i + 1}] ${c.tribunal} — ${c.processNumber} (${c.title})**\n> ${c.ementa}\n> Fonte verificável: ${c.url}`
          )
          .join('\n\n')
      : '> `[VERIFICAR CITAÇÃO]` — Pesquise jurisprudência na barra lateral (Lupa) para inserir precedentes verificados.';

  return `# EXCELENTÍSSIMO(A) SENHOR(A) DOUTOR(A) JUIZ(A) DE DIREITO / DO TRABALHO — ${workspace.court.toUpperCase()}

**Processo nº:** ${workspace.caseNumber}  
**Partes:** ${workspace.clientName}  
**Objeto:** ${objective || 'Manifestação / Petição Fundamentada a partir de Análise Probatória'}

---

## I. SÍNTESE FÁTICA EXTRAÍDA DOS AUTOS (${sourceDocument.title})

Com base nos elementos probatórios extraídos via OCR e na linha do tempo processual consolidada, restam demonstrados os seguintes marcos cronológicos:

${chronMd}

## II. FUNDAMENTAÇÃO JURÍDICA E JURISPRUDÊNCIA VERIFICADA

A pretensão encontra amparo no conjunto probatório acostado e na orientação jurisprudencial aplicável à espécie:

${citMd}

## III. CONCLUSÃO E REQUERIMENTOS

Diante do exposto, requer-se a Vossa Excelência:

1. A juntada e apreciação dos documentos e fatos acima discriminados, observada a distribuição legal do ônus da prova;
2. A intimação da parte contrária para ciência e manifestação no prazo legal;
3. O acolhimento integral dos pedidos formulados conforme o teor probatório dos autos \`[VERIFICAR PEDIDOS ESPECÍFICOS NA INICIAL]\`.

Nestes termos,  
Pede deferimento.

---
*Gerado por **Ted JUS** • Skill aplicada: \`/brief-section-drafter\` + \`/chronology\` + \`/grounded-citations\`*
`;
}
