import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import initSqlJs, { Database as SqlJsDatabase } from 'sql.js';
import type {
  ChatMessage,
  ChronologyEvent,
  ClauseFinding,
  DocumentProcessingStatus,
  EngineSettings,
  JurisprudenceResult,
  LegalDocument,
  LlmProvider,
  SubagentRun,
  TelemetryLog,
  VirtualFolderCategory,
  Workspace,
} from '../../src/types/legal';

const DEFAULT_SETTINGS: EngineSettings = {
  activeProvider: 'offline',
  activeModel: 'ted-jus-local-engine',
  omnirouteBaseUrl: 'http://localhost:20128/home',
  omnirouteApiKey: '',
  omnirouteModel: 'auto',
  omnirouteTimeoutMs: 120000,
  openaiApiKey: '',
  geminiApiKey: '',
  vertexProjectId: '',
  vertexLocation: 'us-central1',
  vertexServiceAccountJson: '',
  anthropicApiKey: '',
  ollamaBaseUrl: 'http://127.0.0.1:11434',
  ollamaModel: 'llama3.3',
  tavilyApiKey: '',
  userName: 'Dr(a). Advogado',
  firmName: 'Advocacia & Consultoria Jurídica',
  oabNumber: 'OAB/SP 000.000',
  voiceAutoSpeak: false,
  backgroundAgentsEnabled: true,
  agentIntervalSeconds: 180,
};

export interface SecretProtector {
  encrypt(plain: string): string;
  decrypt(encoded: string): string;
}

const noopProtector: SecretProtector = {
  encrypt: (s) => s,
  decrypt: (s) => s,
};

export class DatabaseService {
  private db!: SqlJsDatabase;
  private dbPath: string;
  private protector: SecretProtector;

  constructor(dbPath: string, protector: SecretProtector = noopProtector) {
    this.dbPath = dbPath;
    this.protector = protector;
  }

  async init(wasmPath?: string): Promise<void> {
    const resolvedWasm = this.findWasmPath(wasmPath);
    const SQL = await initSqlJs({
      locateFile: () => resolvedWasm,
    });

    if (fs.existsSync(this.dbPath)) {
      const fileBuffer = fs.readFileSync(this.dbPath);
      this.db = new SQL.Database(fileBuffer);
    } else {
      fs.mkdirSync(path.dirname(this.dbPath), { recursive: true });
      this.db = new SQL.Database();
    }

    this.createSchema();
    this.seedIfEmpty();
    this.persist();
  }

  private findWasmPath(explicitPath?: string): string {
    if (explicitPath && fs.existsSync(explicitPath)) return explicitPath;
    const resPath = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath;
    const candidates = [
      path.join(process.cwd(), 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm'),
      path.join(__dirname, '..', '..', '..', 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm'),
      resPath ? path.join(resPath, 'sql-wasm.wasm') : '',
    ].filter(Boolean);
    for (const c of candidates) {
      if (fs.existsSync(c)) return c;
    }
    return candidates[0];
  }

  private createSchema(): void {
    this.db.run(`
      CREATE TABLE IF NOT EXISTS workspaces (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        area TEXT NOT NULL,
        client_name TEXT NOT NULL,
        case_number TEXT NOT NULL,
        court TEXT NOT NULL,
        description TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'ATIVO',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS documents (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        title TEXT NOT NULL,
        doc_type TEXT NOT NULL,
        folder_category TEXT NOT NULL DEFAULT 'provas',
        processing_status TEXT NOT NULL DEFAULT 'READY',
        processing_error TEXT NOT NULL DEFAULT '',
        file_size_bytes INTEGER NOT NULL DEFAULT 0,
        file_ext TEXT NOT NULL DEFAULT 'md',
        sheet_names_json TEXT NOT NULL DEFAULT '[]',
        file_path TEXT NOT NULL DEFAULT '',
        mime_type TEXT NOT NULL DEFAULT 'text/markdown',
        content_markdown TEXT NOT NULL DEFAULT '',
        ocr_text TEXT NOT NULL DEFAULT '',
        page_count INTEGER NOT NULL DEFAULT 1,
        thumbnails_json TEXT NOT NULL DEFAULT '[]',
        risk_analysis_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS chronology_events (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        document_id TEXT,
        event_date TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL,
        significance TEXT NOT NULL DEFAULT 'MEDIUM',
        source_citation TEXT NOT NULL DEFAULT '',
        page_ref TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS playbook_profiles (
        area TEXT PRIMARY KEY,
        custom_markdown TEXT NOT NULL,
        customized_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS chat_messages (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        engine_provider TEXT NOT NULL,
        engine_model TEXT NOT NULL,
        invoked_skill TEXT,
        invoked_agent TEXT,
        citations_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS subagent_runs (
        id TEXT PRIMARY KEY,
        agent_id TEXT NOT NULL,
        workspace_id TEXT,
        status TEXT NOT NULL,
        trigger_source TEXT NOT NULL,
        summary TEXT NOT NULL,
        alerts_json TEXT NOT NULL DEFAULT '[]',
        started_at TEXT NOT NULL,
        finished_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS telemetry_logs (
        id TEXT PRIMARY KEY,
        level TEXT NOT NULL,
        category TEXT NOT NULL,
        source TEXT NOT NULL,
        message TEXT NOT NULL,
        metric_value REAL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS jurisprudence_citations (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        tribunal TEXT NOT NULL,
        process_number TEXT NOT NULL,
        title TEXT NOT NULL,
        relator TEXT NOT NULL,
        date TEXT NOT NULL,
        ementa TEXT NOT NULL,
        url TEXT NOT NULL,
        source_name TEXT NOT NULL,
        verified INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);

    const alterColumns = [
      "ALTER TABLE documents ADD COLUMN folder_category TEXT NOT NULL DEFAULT 'provas'",
      "ALTER TABLE documents ADD COLUMN processing_status TEXT NOT NULL DEFAULT 'READY'",
      "ALTER TABLE documents ADD COLUMN processing_error TEXT NOT NULL DEFAULT ''",
      'ALTER TABLE documents ADD COLUMN file_size_bytes INTEGER NOT NULL DEFAULT 0',
      "ALTER TABLE documents ADD COLUMN file_ext TEXT NOT NULL DEFAULT 'md'",
      "ALTER TABLE documents ADD COLUMN sheet_names_json TEXT NOT NULL DEFAULT '[]'",
    ];
    for (const ddl of alterColumns) {
      try {
        this.db.run(ddl);
      } catch {
        // column already exists
      }
    }
  }

  private queryAll<T = Record<string, unknown>>(sql: string, params: unknown[] = []): T[] {
    const stmt = this.db.prepare(sql);
    stmt.bind(params as never[]);
    const rows: T[] = [];
    while (stmt.step()) {
      rows.push(stmt.getAsObject() as T);
    }
    stmt.free();
    return rows;
  }

  private runStmt(sql: string, params: unknown[] = []): void {
    const stmt = this.db.prepare(sql);
    stmt.run(params as never[]);
    stmt.free();
  }

  persist(): void {
    const data = this.db.export();
    const tmpPath = `${this.dbPath}.tmp`;
    fs.writeFileSync(tmpPath, Buffer.from(data));
    fs.renameSync(tmpPath, this.dbPath);
  }

  private seedIfEmpty(): void {
    const existing = this.queryAll<{ cnt: number }>('SELECT COUNT(*) as cnt FROM workspaces');
    if ((existing[0]?.cnt || 0) > 0) return;

    const now = new Date().toISOString();
    const ws1Id = 'ws-trabalhista-ipiau';
    const ws2Id = 'ws-comercial-saas-2026';
    const ws3Id = 'ws-ai-governance-lgpd';

    this.runStmt(
      `INSERT INTO workspaces (id, name, area, client_name, case_number, court, description, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        ws1Id,
        'Reclamação Trabalhista — Ipiaú/BA',
        'litigation-legal',
        'Claudis de Jesus Costa vs. Hotel Fazenda Y.J.E. Ltda.',
        '0001173-18.2013.5.05.0581',
        'Vara do Trabalho de Ipiaú — TRT 5ª Região',
        'Análise probatória de Ata de Audiência, horas extras, afastamento por acidente/atestado médico e impugnação de defesa oral.',
        'ATIVO',
        now,
        now,
      ]
    );

    this.runStmt(
      `INSERT INTO workspaces (id, name, area, client_name, case_number, court, description, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        ws2Id,
        'Revisão SaaS MSA + DPA Enterprise',
        'commercial-legal',
        'NovaTech Cloud S.A.',
        'CTR-2026-0418-MSA',
        'Consultivo Contratual — Playbook B2B',
        'Triagem de contrato SaaS e DPA contra o playbook comercial com classificação GREEN / YELLOW / RED e redlines.',
        'EM REVISÃO',
        now,
        now,
      ]
    );

    this.runStmt(
      `INSERT INTO workspaces (id, name, area, client_name, case_number, court, description, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        ws3Id,
        'Inventário IA & Adequação LGPD / EU AI Act',
        'ai-governance-legal',
        'Banco Horizonte Digital S.A.',
        'GOV-IA-2026-09',
        'Comitê de Privacidade & Governança de IA',
        'Mapeamento de sistemas de scoring de crédito sob EU AI Act (Alto Risco) e LGPD Art. 20 (revisão de decisões automatizadas).',
        'ATIVO',
        now,
        now,
      ]
    );

    const ataOcrSample = [
      'PODER JUDICIÁRIO - JUSTIÇA DO TRABALHO',
      'TRIBUNAL REGIONAL DO TRABALHO DA 5ª REGIÃO - VARA DO TRABALHO DE IPIAÚ',
      'ATA DE AUDIÊNCIA — PROCESSO: 0001173-18.2013.5.05.0581',
      'RECLAMANTE: Claudis de Jesus Costa | RECLAMADO: Hotel Fazenda Y.J.E. Ltda.',
      'Em 31 de julho de 2013, às 09h42min, aberta a audiência sob direção do Exmo. Juiz Firmo Ferreira Leal Neto.',
      'CONCILIAÇÃO REJEITADA. ALÇADA FIXADA EM R$ 2.000,00.',
      'DEFESA ORAL DO RECLAMADO: alegou início da prestação em 22/10/2012; trabalho em 03 dias por semana; pagamento das horas extras; entrega de atestado médico em 14/03/2013 por fratura no braço; novo atestado em 02/04/2013; recusa de assinatura de recibos; alegação de abandono/novo emprego após término do atestado.',
      'DESPACHO: Vista à Reclamante por 5 dias (CPC, art. 372) a contar de 19/08/2013. Audiência de INSTRUÇÃO designada para 01/10/2013 às 09h55min, sob pena de confissão (Súmula 74 do TST).',
    ].join('\n\n');

    const draftPetitionMd = `# EXCELENTÍSSIMO(A) SENHOR(A) DOUTOR(A) JUIZ(A) DA VARA DO TRABALHO DE IPIAÚ — BAHIA

**Processo nº 0001173-18.2013.5.05.0581**  
**Reclamante:** Claudis de Jesus Costa  
**Reclamado:** Hotel Fazenda Y.J.E. Ltda.

---

## MANIFESTAÇÃO SOBRE DEFESA ORAL E DOCUMENTOS (VISTA DE 5 DIAS)

**CLAUDIS DE JESUS COSTA**, já devidamente qualificada nos autos da Reclamação Trabalhista em epígrafe, vem, respeitosamente, à presença de Vossa Excelência, por seu advogado infra-assinado, apresentar **IMPUGNAÇÃO À DEFESA ORAL E DOCUMENTOS**, com fulcro no despacho proferido na Ata de Audiência de 31/07/2013, pelos fatos e fundamentos jurídicos a seguir expostos:

### I. SÍNTESE FÁTICA E PONTOS CONTROVERTIDOS (CRONOLOGIA)

1. Conforme consta da Ata de Audiência de 31/07/2013 (fl. 01), a Reclamada apresentou defesa oral **desacompanhada de advogado**, admitindo expressamente o vínculo de prestação de serviços desde **22/10/2012** e reconhecendo o afastamento médico decorrente de fratura no braço em **14/03/2013** e **02/04/2013**.
2. Todavia, a tese defensiva de pagamento integral das horas extras e de suposto abandono de emprego carece de lastro probatório idôneo, recaindo sobre a empregadora o ônus da prova quanto ao controle de jornada (art. 74, §2º da CLT e Súmula 338 do TST) e quanto à alegada extinção contratual por iniciativa obreira (Súmula 212 do TST).

### II. DO DIREITO E DA DISTRIBUIÇÃO DO ÔNUS PROBATÓRIO

Nos termos da **Súmula nº 212 do C. TST**, o ônus de provar o término do contrato de trabalho, quando negados a prestação de serviço e o despedimento, é do empregador, pois o princípio da continuidade da relação de emprego constitui presunção favorável ao empregado.

Ademais, no tocante aos recibos supostamente recusados e à alegada estabilidade acidentária/doença, requer a Reclamante a juntada integral dos cartões de ponto, holerites assinados e CAT/atestados mencionados, sob as penas do **art. 400 do CPC** \`[VERIFICAR ADEQUAÇÃO TEMPORAL AO CPC/73 ART. 359 vs. CPC/15 ART. 400]\`.

### III. REQUERIMENTOS FINAIS

Diante do exposto, requer a Vossa Excelência:
- O recebimento da presente impugnação tempestiva dentro do prazo de vista iniciado em 19/08/2013;
- A intimação do Reclamado para juntar comprovantes bancários de quitação e registros de ponto sob pena de confissão;
- O depoimento pessoal e oitiva das testemunhas na audiência de instrução designada para **01/10/2013 às 09h55min**.
`;

    this.runStmt(
      `INSERT INTO documents (id, workspace_id, title, doc_type, file_path, mime_type, content_markdown, ocr_text, page_count, thumbnails_json, risk_analysis_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        'doc-ata-0001173',
        ws1Id,
        'Ata de Audiência — 0001173-18.2013.5.05.0581',
        'transcript',
        'ata-audiencia-0001173.pdf',
        'application/pdf',
        ataOcrSample,
        ataOcrSample,
        1,
        '[]',
        JSON.stringify([
          {
            id: 'f-1',
            clauseTitle: 'Confissão / Admissão de Vínculo (22/10/2012)',
            sectionRef: 'Ata fl. 01 — Defesa Oral',
            level: 'GREEN',
            excerpt: 'reclamante começou a trabalhar no hotel no dia 22/10/2012',
            rationale: 'Fato incontroverso admitido pelo preposto/proprietário em audiência sem advogado.',
            playbookRule: 'Trabalhista — Ônus da Prova & Súmula 212 TST',
            suggestedRedline: 'Explorar como confissão real nos termos do art. 389 do CPC.',
          },
          {
            id: 'f-2',
            clauseTitle: 'Prazo Fatal — Vista à Reclamante (5 dias)',
            sectionRef: 'Ata fl. 01 — Despacho',
            level: 'YELLOW',
            excerpt: 'Vista ao(à) reclamante por 5 dias (CPC, art. 372), a contar de 19/08/2013.',
            rationale: 'Prazo peremptório para impugnação documental e requerimento de provas complementares.',
            playbookRule: 'Contencioso — Controle de Prazos Críticos',
            suggestedRedline: 'Protocolar manifestação antes de 23/08/2013 com pedido de exibição de recibos bancários.',
          },
          {
            id: 'f-3',
            clauseTitle: 'Cominação de Confissão (Súmula 74 TST)',
            sectionRef: 'Ata fl. 01 — Instrução 01/10/2013',
            level: 'RED',
            excerpt: 'deverão comparecer para depoimento pessoal, sob pena de confissão (Súmula 74 do col. TST)',
            rationale: 'Risco máximo de confissão ficta se a parte ausentar-se ou não apresentar testemunhas espontaneamente.',
            playbookRule: 'Litigation — Preparação de Depoimento (deposition-prep)',
            suggestedRedline: 'Notificar cliente por escrito com 15 dias de antecedência e preparar roteiro de perguntas.',
          },
        ] satisfies ClauseFinding[]),
        now,
        now,
      ]
    );

    this.runStmt(
      `INSERT INTO documents (id, workspace_id, title, doc_type, file_path, mime_type, content_markdown, ocr_text, page_count, thumbnails_json, risk_analysis_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        'doc-peticao-impugnacao',
        ws1Id,
        'Petição — Impugnação à Defesa Oral.md',
        'petition',
        'impugnacao-defesa-oral.md',
        'text/markdown',
        draftPetitionMd,
        '',
        1,
        '[]',
        '[]',
        now,
        now,
      ]
    );

    const saasContractMd = `# CONTRATO DE LICENÇA SAAS ENTERPRISE & ACORDO DE NÍVEL DE SERVIÇO

**Contratada:** NovaTech Cloud S.A. | **Contratante:** Grupo Industrial Atlântico Ltda.

## Cláusula 4 — Limitação de Responsabilidade (Cap de Indenização)
A responsabilidade total agregada da Contratada, decorrente deste Contrato, ficará limitada ao montante equivalente a **1 (um) mês de mensalidade** paga antes do evento danoso, incluindo violações de confidencialidade e proteção de dados pessoais (LGPD).

## Cláusula 7 — Propriedade Intelectual e Treinamento de Modelos de IA
A Contratante concede à Contratada licença irrevogável, mundial e perpétua para utilizar todos os **Dados de Entrada (Inputs) e Documentos Jurídicos carregados** para treinar, ajustar e aprimorar seus modelos proprietários de Inteligência Artificial.

## Cláusula 9 — Vigência e Renovação Automática
O contrato vige por 24 meses, com **renovação automática sucessiva** caso não haja notificação formal de rescisão com **90 dias de antecedência**.

## Cláusula 11 — Confidencialidade Mútua e Foro
As partes manterão sigilo por 5 anos após o término, eleito o Foro Central da Comarca de São Paulo/SP.`;

    this.runStmt(
      `INSERT INTO documents (id, workspace_id, title, doc_type, file_path, mime_type, content_markdown, ocr_text, page_count, thumbnails_json, risk_analysis_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        'doc-saas-msa-2026',
        ws2Id,
        'Minuta SaaS MSA Enterprise — NovaTech.md',
        'contract',
        'minuta-saas-msa.md',
        'text/markdown',
        saasContractMd,
        '',
        1,
        '[]',
        JSON.stringify([
          {
            id: 'c-1',
            clauseTitle: 'Limitação de Responsabilidade (1 mês + inclui LGPD)',
            sectionRef: 'Cláusula 4',
            level: 'RED',
            excerpt: 'limitada ao montante equivalente a 1 (um) mês de mensalidade... incluindo proteção de dados pessoais (LGPD).',
            rationale: 'Abaixo do piso do playbook (12 meses de ACV) e tenta limitar responsabilidade por vazamento de dados/LGPD e violação de IP.',
            playbookRule: 'Playbook Comercial §3.2 — Liability Cap & Super-Caps',
            suggestedRedline: 'Elevar o teto para 12x o valor mensal (ACV) e excluir expressamente dolo, violação de IP de terceiros, confidencialidade e incidentes LGPD (Super-Cap 2x ACV).',
          },
          {
            id: 'c-2',
            clauseTitle: 'Treinamento de IA sobre Dados Confidenciais do Cliente',
            sectionRef: 'Cláusula 7',
            level: 'RED',
            excerpt: 'licença irrevogável... para utilizar todos os Dados de Entrada para treinar modelos de IA.',
            rationale: 'Incompatível com sigilo profissional (EOAB) e política de Governança de IA (vendor-ai-review).',
            playbookRule: 'AI Governance & Commercial §5.1 — Zero Training on Customer Data',
            suggestedRedline: 'Substituir por vedação expressa de uso de Customer Data para treinamento de modelos fundamentais ou compartilhamento cross-tenant.',
          },
          {
            id: 'c-3',
            clauseTitle: 'Renovação Automática com Aviso de 90 dias',
            sectionRef: 'Cláusula 9',
            level: 'YELLOW',
            excerpt: 'renovação automática sucessiva caso não haja notificação com 90 dias de antecedência.',
            rationale: 'Janela de cancelamento superior ao padrão de 30 dias; exige cadastro no renewal-tracker.',
            playbookRule: 'Playbook Comercial §7.1 — Renewal Notice Window',
            suggestedRedline: 'Reduzir aviso prévio para 30 dias e exigir notificação prévia do fornecedor 60 dias antes da renovação.',
          },
          {
            id: 'c-4',
            clauseTitle: 'Confidencialidade Mútua (5 anos) e Foro SP',
            sectionRef: 'Cláusula 11',
            level: 'GREEN',
            excerpt: 'sigilo por 5 anos após o término, eleito o Foro Central da Comarca de São Paulo/SP.',
            rationale: 'Totalmente aderente às posições padrão do playbook corporativo.',
            playbookRule: 'Playbook Comercial §8.0 — Governing Law & Confidentiality',
            suggestedRedline: 'Aprovar sem ressalvas.',
          },
        ] satisfies ClauseFinding[]),
        now,
        now,
      ]
    );

    const events: Array<[string, string, string, string, string, string, 'HIGH' | 'MEDIUM' | 'LOW', string, string]> = [
      ['ev-1', ws1Id, 'doc-ata-0001173', '2012-10-22', 'Início da Relação de Trabalho (Admitido em Defesa)', 'Proprietário admitiu prestação de serviços a partir de 22/10/2012.', 'HIGH', 'Ata de Audiência 31/07/2013', 'p. 1'],
      ['ev-2', ws1Id, 'doc-ata-0001173', '2013-03-14', 'Primeiro Atestado Médico (Fratura no Braço)', 'Reclamado confirma envio de atestado médico relativo a fratura.', 'HIGH', 'Ata de Audiência 31/07/2013', 'p. 1'],
      ['ev-3', ws1Id, 'doc-ata-0001173', '2013-07-31', 'Audiência Inicial & Defesa Oral', 'Conciliação rejeitada; alçada R$ 2.000,00; juntada de defesa oral.', 'MEDIUM', 'Ata de Audiência 31/07/2013', 'p. 1'],
      ['ev-4', ws1Id, 'doc-ata-0001173', '2013-10-01', 'Audiência de Instrução Designada (09h55min)', 'Comparecimento pessoal das partes sob pena de confissão (Súmula 74 TST).', 'HIGH', 'Ata de Audiência 31/07/2013', 'p. 1'],
    ];

    for (const ev of events) {
      this.runStmt(
        `INSERT INTO chronology_events (id, workspace_id, document_id, event_date, title, description, significance, source_citation, page_ref, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [...ev, now]
      );
    }

    this.runStmt(
      `INSERT INTO jurisprudence_citations (id, workspace_id, tribunal, process_number, title, relator, date, ementa, url, source_name, verified, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        'cit-tst-212',
        ws1Id,
        'TST',
        'Súmula 212 / TST',
        'Despedimento. Ônus da prova — Princípio da Continuidade',
        'Tribunal Superior do Trabalho',
        '2003-11-21',
        'O ônus de provar o término do contrato de trabalho, quando negados a prestação de serviço e o despedimento, é do empregador, pois o princípio da continuidade da relação de emprego constitui presunção favorável ao empregado.',
        'https://www.tst.jus.br/sumulas',
        'TST — Súmulas Oficiais',
        1,
        now,
      ]
    );

    this.runStmt(
      `INSERT INTO telemetry_logs (id, level, category, source, message, metric_value, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ['tel-init-1', 'SUCCESS', 'SYSTEM', 'kernel', 'Ted JUS inicializado com 158 skills jurídicas e 10 subagentes.', 158, now]
    );
    this.runStmt(
      `INSERT INTO telemetry_logs (id, level, category, source, message, metric_value, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ['tel-init-2', 'ALERT', 'SUBAGENT', 'docket-watcher', 'Prazo crítico monitorado: Audiência de Instrução 0001173-18.2013.5.05.0581.', 95, now]
    );
    this.runStmt(
      `INSERT INTO telemetry_logs (id, level, category, source, message, metric_value, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ['tel-init-3', 'WARN', 'PLAYBOOK', 'playbook-monitor', '2 cláusulas RED detectadas na Minuta SaaS MSA Enterprise (Cap 1 mês e IA Training).', 78, now]
    );
  }

  // --- Workspaces ---
  listWorkspaces(): Workspace[] {
    return this.queryAll<Record<string, string>>('SELECT * FROM workspaces ORDER BY updated_at DESC').map((r) => ({
      id: r.id,
      name: r.name,
      area: r.area,
      clientName: r.client_name,
      caseNumber: r.case_number,
      court: r.court,
      description: r.description,
      status: r.status,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }));
  }

  createWorkspace(input: Omit<Workspace, 'id' | 'createdAt' | 'updatedAt'>): Workspace {
    const now = new Date().toISOString();
    const id = `ws-${crypto.randomUUID().slice(0, 8)}`;
    this.runStmt(
      `INSERT INTO workspaces (id, name, area, client_name, case_number, court, description, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, input.name, input.area, input.clientName, input.caseNumber, input.court, input.description, input.status || 'ATIVO', now, now]
    );
    this.addTelemetry('INFO', 'WORKSPACE', 'matter-workspace', `Workspace criado: ${input.name} (${input.area})`, 1);
    this.persist();
    return { id, ...input, status: input.status || 'ATIVO', createdAt: now, updatedAt: now };
  }

  deleteWorkspace(id: string): void {
    this.runStmt('DELETE FROM chronology_events WHERE workspace_id = ?', [id]);
    this.runStmt('DELETE FROM documents WHERE workspace_id = ?', [id]);
    this.runStmt('DELETE FROM chat_messages WHERE workspace_id = ?', [id]);
    this.runStmt('DELETE FROM jurisprudence_citations WHERE workspace_id = ?', [id]);
    this.runStmt('DELETE FROM workspaces WHERE id = ?', [id]);
    this.persist();
  }

  // --- Documents ---
  private inferDefaultFolderCategory(title: string, docType: string, mimeType: string): VirtualFolderCategory {
    const lower = `${title} ${mimeType}`.toLowerCase();
    if (mimeType.startsWith('image/') || /\.(png|jpe?g|webp)$/i.test(lower)) return 'imagens';
    if (/\.(xlsx?|csv)$/i.test(lower)) return 'planilhas';
    if (docType === 'petition' || /peti[çc][ãa]o|impugna[çc][ãa]o|contesta[çc][ãa]o|recurso/i.test(lower)) return 'peticoes';
    if (docType === 'transcript' || /processo|autos|ata\s+de\s+audi|senten[çc]a|despacho|ac[óo]rd[ãa]o/i.test(lower)) {
      return 'processos';
    }
    return 'provas';
  }

  listDocuments(workspaceId?: string): LegalDocument[] {
    const sql = workspaceId
      ? 'SELECT * FROM documents WHERE workspace_id = ? ORDER BY updated_at DESC'
      : 'SELECT * FROM documents ORDER BY updated_at DESC';
    const rows = this.queryAll<Record<string, unknown>>(sql, workspaceId ? [workspaceId] : []);
    return rows.map((r) => {
      const title = String(r.title);
      const docType = String(r.doc_type) as LegalDocument['docType'];
      const mimeType = String(r.mime_type || 'text/markdown');
      const rawCat = String(r.folder_category || '');
      const folderCategory: VirtualFolderCategory =
        rawCat && ['processos', 'peticoes', 'provas', 'planilhas', 'imagens'].includes(rawCat)
          ? (rawCat as VirtualFolderCategory)
          : this.inferDefaultFolderCategory(title, docType, mimeType);
      const extFromName = title.includes('.') ? title.split('.').pop()?.toLowerCase() || '' : '';
      return {
        id: String(r.id),
        workspaceId: String(r.workspace_id),
        title,
        docType,
        folderCategory,
        processingStatus: (String(r.processing_status || 'READY') as DocumentProcessingStatus) || 'READY',
        processingError: String(r.processing_error || '') || undefined,
        fileSizeBytes: Number(r.file_size_bytes || 0) || undefined,
        fileExt: String(r.file_ext || extFromName || 'md'),
        sheetNames: safeJsonParse<string[]>(String(r.sheet_names_json || '[]'), []),
        filePath: String(r.file_path || ''),
        mimeType,
        contentMarkdown: String(r.content_markdown || ''),
        ocrText: String(r.ocr_text || ''),
        pageCount: Number(r.page_count || 1),
        thumbnails: safeJsonParse<string[]>(String(r.thumbnails_json || '[]'), []),
        riskAnalysis: safeJsonParse<ClauseFinding[]>(String(r.risk_analysis_json || '[]'), []),
        createdAt: String(r.created_at),
        updatedAt: String(r.updated_at),
      };
    });
  }

  upsertDocument(doc: Partial<LegalDocument> & { workspaceId: string; title: string }): LegalDocument {
    const now = new Date().toISOString();
    const id = doc.id || `doc-${crypto.randomUUID().slice(0, 8)}`;
    const existing = this.queryAll<{ id: string; created_at: string }>('SELECT id, created_at FROM documents WHERE id = ?', [id]);
    const docType = doc.docType || 'petition';
    const mimeType = doc.mimeType || 'text/markdown';
    const extFromName = doc.title.includes('.') ? doc.title.split('.').pop()?.toLowerCase() || '' : '';
    const folderCategory = doc.folderCategory || this.inferDefaultFolderCategory(doc.title, docType, mimeType);
    const processingStatus: DocumentProcessingStatus = doc.processingStatus || 'READY';
    const fileSizeBytes = doc.fileSizeBytes ?? Buffer.byteLength(doc.contentMarkdown ?? doc.ocrText ?? '', 'utf-8');
    const fileExt = doc.fileExt || extFromName || 'md';
    const sheetNames = doc.sheetNames ?? [];

    const record: LegalDocument = {
      id,
      workspaceId: doc.workspaceId,
      title: doc.title,
      docType,
      folderCategory,
      processingStatus,
      processingError: doc.processingError,
      fileSizeBytes,
      fileExt,
      sheetNames,
      filePath: doc.filePath || '',
      mimeType,
      contentMarkdown: doc.contentMarkdown ?? '',
      ocrText: doc.ocrText ?? '',
      pageCount: doc.pageCount ?? 1,
      thumbnails: doc.thumbnails ?? [],
      riskAnalysis: doc.riskAnalysis ?? [],
      createdAt: existing[0]?.created_at || now,
      updatedAt: now,
    };

    if (existing.length > 0) {
      this.runStmt(
        `UPDATE documents SET title = ?, doc_type = ?, folder_category = ?, processing_status = ?, processing_error = ?, file_size_bytes = ?, file_ext = ?, sheet_names_json = ?, file_path = ?, mime_type = ?, content_markdown = ?, ocr_text = ?, page_count = ?, thumbnails_json = ?, risk_analysis_json = ?, updated_at = ? WHERE id = ?`,
        [
          record.title,
          record.docType,
          record.folderCategory,
          record.processingStatus,
          record.processingError || '',
          record.fileSizeBytes || 0,
          record.fileExt || 'md',
          JSON.stringify(record.sheetNames || []),
          record.filePath,
          record.mimeType,
          record.contentMarkdown,
          record.ocrText,
          record.pageCount,
          JSON.stringify(record.thumbnails),
          JSON.stringify(record.riskAnalysis),
          now,
          id,
        ]
      );
    } else {
      this.runStmt(
        `INSERT INTO documents (id, workspace_id, title, doc_type, folder_category, processing_status, processing_error, file_size_bytes, file_ext, sheet_names_json, file_path, mime_type, content_markdown, ocr_text, page_count, thumbnails_json, risk_analysis_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          record.id,
          record.workspaceId,
          record.title,
          record.docType,
          record.folderCategory,
          record.processingStatus,
          record.processingError || '',
          record.fileSizeBytes || 0,
          record.fileExt || 'md',
          JSON.stringify(record.sheetNames || []),
          record.filePath,
          record.mimeType,
          record.contentMarkdown,
          record.ocrText,
          record.pageCount,
          JSON.stringify(record.thumbnails),
          JSON.stringify(record.riskAnalysis),
          record.createdAt,
          record.updatedAt,
        ]
      );
    }

    this.runStmt('UPDATE workspaces SET updated_at = ? WHERE id = ?', [now, doc.workspaceId]);
    this.persist();
    return record;
  }

  renameDocument(id: string, title: string, folderCategory?: VirtualFolderCategory): LegalDocument | undefined {
    const target = this.listDocuments().find((d) => d.id === id);
    if (!target) return undefined;
    return this.upsertDocument({
      ...target,
      title: title.trim() || target.title,
      folderCategory: folderCategory || target.folderCategory,
    });
  }

  deleteDocument(id: string): void {
    this.runStmt('DELETE FROM documents WHERE id = ?', [id]);
    this.persist();
  }

  // --- Chronology ---
  listChronology(workspaceId: string): ChronologyEvent[] {
    return this.queryAll<Record<string, string>>(
      'SELECT * FROM chronology_events WHERE workspace_id = ? ORDER BY event_date ASC, created_at ASC',
      [workspaceId]
    ).map((r) => ({
      id: r.id,
      workspaceId: r.workspace_id,
      documentId: r.document_id || null,
      eventDate: r.event_date,
      title: r.title,
      description: r.description,
      significance: (r.significance as ChronologyEvent['significance']) || 'MEDIUM',
      sourceCitation: r.source_citation,
      pageRef: r.page_ref,
      createdAt: r.created_at,
    }));
  }

  replaceOrAddChronologyEvents(workspaceId: string, events: Array<Omit<ChronologyEvent, 'id' | 'createdAt'>>): ChronologyEvent[] {
    const now = new Date().toISOString();
    const created: ChronologyEvent[] = [];
    for (const ev of events) {
      const id = `ev-${crypto.randomUUID().slice(0, 8)}`;
      this.runStmt(
        `INSERT INTO chronology_events (id, workspace_id, document_id, event_date, title, description, significance, source_citation, page_ref, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, workspaceId, ev.documentId, ev.eventDate, ev.title, ev.description, ev.significance, ev.sourceCitation, ev.pageRef, now]
      );
      created.push({ id, ...ev, createdAt: now });
    }
    this.persist();
    return created;
  }

  // --- Profiles ---
  listCustomProfiles(): Record<string, { markdown: string; customizedAt: string }> {
    const rows = this.queryAll<{ area: string; custom_markdown: string; customized_at: string }>(
      'SELECT * FROM playbook_profiles'
    );
    const map: Record<string, { markdown: string; customizedAt: string }> = {};
    for (const r of rows) {
      map[r.area] = { markdown: r.custom_markdown, customizedAt: r.customized_at };
    }
    return map;
  }

  saveCustomProfile(area: string, markdown: string): void {
    const now = new Date().toISOString();
    this.runStmt(
      `INSERT INTO playbook_profiles (area, custom_markdown, customized_at) VALUES (?, ?, ?)
       ON CONFLICT(area) DO UPDATE SET custom_markdown = excluded.custom_markdown, customized_at = excluded.customized_at`,
      [area, markdown, now]
    );
    this.addTelemetry('SUCCESS', 'PLAYBOOK', area, `Perfil jurídico atualizado para ${area}.`, 1);
    this.persist();
  }

  // --- Chat ---
  listMessages(workspaceId: string): ChatMessage[] {
    return this.queryAll<Record<string, string>>(
      'SELECT * FROM chat_messages WHERE workspace_id = ? ORDER BY created_at ASC',
      [workspaceId]
    ).map((r) => ({
      id: r.id,
      workspaceId: r.workspace_id,
      role: r.role as ChatMessage['role'],
      content: r.content,
      engineProvider: (r.engine_provider as LlmProvider) || 'offline',
      engineModel: r.engine_model,
      invokedSkill: r.invoked_skill || undefined,
      invokedAgent: r.invoked_agent || undefined,
      citations: safeJsonParse<JurisprudenceResult[]>(r.citations_json || '[]', []),
      createdAt: r.created_at,
    }));
  }

  addMessage(msg: Omit<ChatMessage, 'id' | 'createdAt'>): ChatMessage {
    const now = new Date().toISOString();
    const id = `msg-${crypto.randomUUID().slice(0, 8)}`;
    this.runStmt(
      `INSERT INTO chat_messages (id, workspace_id, role, content, engine_provider, engine_model, invoked_skill, invoked_agent, citations_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        msg.workspaceId,
        msg.role,
        msg.content,
        msg.engineProvider,
        msg.engineModel,
        msg.invokedSkill || null,
        msg.invokedAgent || null,
        JSON.stringify(msg.citations || []),
        now,
      ]
    );
    this.persist();
    return { id, ...msg, createdAt: now };
  }

  clearMessages(workspaceId: string): void {
    this.runStmt('DELETE FROM chat_messages WHERE workspace_id = ?', [workspaceId]);
    this.persist();
  }

  // --- Subagents & Telemetry ---
  listSubagentRuns(limit = 40): SubagentRun[] {
    return this.queryAll<Record<string, string>>(
      'SELECT * FROM subagent_runs ORDER BY finished_at DESC LIMIT ?',
      [limit]
    ).map((r) => ({
      id: r.id,
      agentId: r.agent_id,
      workspaceId: r.workspace_id || null,
      status: r.status as SubagentRun['status'],
      triggerSource: r.trigger_source as SubagentRun['triggerSource'],
      summary: r.summary,
      alerts: safeJsonParse(r.alerts_json || '[]', []),
      startedAt: r.started_at,
      finishedAt: r.finished_at,
    }));
  }

  addSubagentRun(run: Omit<SubagentRun, 'id'>): SubagentRun {
    const id = `run-${crypto.randomUUID().slice(0, 8)}`;
    this.runStmt(
      `INSERT INTO subagent_runs (id, agent_id, workspace_id, status, trigger_source, summary, alerts_json, started_at, finished_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, run.agentId, run.workspaceId, run.status, run.triggerSource, run.summary, JSON.stringify(run.alerts), run.startedAt, run.finishedAt]
    );
    this.persist();
    return { id, ...run };
  }

  listTelemetry(limit = 60): TelemetryLog[] {
    return this.queryAll<Record<string, unknown>>(
      'SELECT * FROM telemetry_logs ORDER BY created_at DESC LIMIT ?',
      [limit]
    ).map((r) => ({
      id: String(r.id),
      level: String(r.level) as TelemetryLog['level'],
      category: String(r.category),
      source: String(r.source),
      message: String(r.message),
      metricValue: r.metric_value !== null && r.metric_value !== undefined ? Number(r.metric_value) : undefined,
      createdAt: String(r.created_at),
    }));
  }

  addTelemetry(level: TelemetryLog['level'], category: string, source: string, message: string, metricValue?: number): TelemetryLog {
    const now = new Date().toISOString();
    const id = `tel-${crypto.randomUUID().slice(0, 8)}`;
    this.runStmt(
      `INSERT INTO telemetry_logs (id, level, category, source, message, metric_value, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [id, level, category, source, message, metricValue ?? null, now]
    );
    this.persist();
    return { id, level, category, source, message, metricValue, createdAt: now };
  }

  // --- Jurisprudence Ledger ---
  listSavedCitations(workspaceId: string): JurisprudenceResult[] {
    return this.queryAll<Record<string, unknown>>(
      'SELECT * FROM jurisprudence_citations WHERE workspace_id = ? ORDER BY created_at DESC',
      [workspaceId]
    ).map((r) => ({
      id: String(r.id),
      tribunal: String(r.tribunal),
      processNumber: String(r.process_number),
      title: String(r.title),
      relator: String(r.relator),
      date: String(r.date),
      ementa: String(r.ementa),
      url: String(r.url),
      sourceName: String(r.source_name),
      verified: Boolean(r.verified),
    }));
  }

  saveCitation(workspaceId: string, cit: JurisprudenceResult): void {
    const now = new Date().toISOString();
    this.runStmt(
      `INSERT OR REPLACE INTO jurisprudence_citations (id, workspace_id, tribunal, process_number, title, relator, date, ementa, url, source_name, verified, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [cit.id, workspaceId, cit.tribunal, cit.processNumber, cit.title, cit.relator, cit.date, cit.ementa, cit.url, cit.sourceName, cit.verified ? 1 : 0, now]
    );
    this.persist();
  }

  // --- Settings ---
  getSettings(): EngineSettings {
    const rows = this.queryAll<{ key: string; value: string }>('SELECT key, value FROM settings');
    if (rows.length === 0) return { ...DEFAULT_SETTINGS };
    const map = new Map(rows.map((r) => [r.key, r.value]));
    const rawSettings = safeJsonParse<Partial<EngineSettings>>(map.get('engine_settings') || '{}', {});
    const secretKeys: Array<
      keyof Pick<
        EngineSettings,
        'openaiApiKey' | 'geminiApiKey' | 'anthropicApiKey' | 'tavilyApiKey' | 'vertexServiceAccountJson' | 'omnirouteApiKey'
      >
    > = [
      'openaiApiKey',
      'geminiApiKey',
      'anthropicApiKey',
      'tavilyApiKey',
      'vertexServiceAccountJson',
      'omnirouteApiKey',
    ];
    const merged: EngineSettings = { ...DEFAULT_SETTINGS, ...rawSettings };
    for (const sk of secretKeys) {
      const enc = map.get(`secret_${sk}`);
      if (enc) {
        merged[sk] = this.protector.decrypt(enc);
      }
    }
    return merged;
  }

  saveSettings(next: EngineSettings): EngineSettings {
    const now = new Date().toISOString();
    const {
      openaiApiKey,
      geminiApiKey,
      anthropicApiKey,
      tavilyApiKey,
      vertexServiceAccountJson,
      omnirouteApiKey,
      ...publicFields
    } = next;
    this.runStmt(
      `INSERT INTO settings (key, value, updated_at) VALUES ('engine_settings', ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      [JSON.stringify(publicFields), now]
    );

    const secrets: Record<string, string> = {
      openaiApiKey: openaiApiKey || '',
      geminiApiKey: geminiApiKey || '',
      anthropicApiKey: anthropicApiKey || '',
      tavilyApiKey: tavilyApiKey || '',
      vertexServiceAccountJson: vertexServiceAccountJson || '',
      omnirouteApiKey: omnirouteApiKey || '',
    };
    for (const [k, v] of Object.entries(secrets)) {
      this.runStmt(
        `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
        [`secret_${k}`, v ? this.protector.encrypt(v) : '', now]
      );
    }
    this.persist();
    return this.getSettings();
  }
}

function safeJsonParse<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}
