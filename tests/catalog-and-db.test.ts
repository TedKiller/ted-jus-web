import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { AgentOrchestrator } from '../electron/main/agentOrchestrator';
import { buildSkillExecutionPrompt, buildVirtualFolderCrossPrompt, getAgentById, getSkillById, loadCatalog } from '../electron/main/catalogService';
import { DatabaseService } from '../electron/main/database';
import { extractMultiFormatBuffer } from '../electron/main/documentService';
import {
  checkOmniRouteHealth,
  extractVisionImagesFromDataUrls,
  isOllamaVisionModel,
  normalizeOmniRouteUrl,
  pickPreferredLocalModel,
  runLlmCompletion,
  validateVisionImages,
} from '../electron/main/llmService';
import {
  analyzeDocumentPlaybookDeterministic,
  extractChronologyDeterministic,
} from '../electron/main/pipelineService';
import { buildProcessFolios, paginateDocumentForSaj } from '../src/utils/sajPagination';

describe('Ted JUS — Catálogo, SQLite e Pipeline Jurídico', () => {
  it('empacota exatamente 150 skills jurídicas + 8 complementares = 158 skills, 10 subagentes e 12 perfis', () => {
    const catalog = loadCatalog();
    expect(catalog.counts.coreLegalSkills).toBe(150);
    expect(catalog.counts.complementarySkills).toBe(8);
    expect(catalog.counts.totalSkills).toBe(158);
    expect(catalog.counts.totalAgents).toBe(10);
    expect(catalog.counts.totalProfiles).toBe(12);

    const byArea = new Map<string, number>();
    for (const s of catalog.skills) {
      byArea.set(s.area, (byArea.get(s.area) || 0) + 1);
    }
    expect(byArea.get('commercial-legal')).toBe(12);
    expect(byArea.get('litigation-legal')).toBe(19);
    expect(byArea.get('employment-legal')).toBe(20);
    expect(byArea.get('corporate-legal')).toBe(13);
    expect(byArea.get('ip-legal')).toBe(12);
    expect(byArea.get('privacy-legal')).toBe(9);
    expect(byArea.get('ai-governance-legal')).toBe(10);
    expect(byArea.get('regulatory-legal')).toBe(9);
    expect(byArea.get('product-legal')).toBe(7);
    expect(byArea.get('legal-clinic')).toBe(16);
    expect(byArea.get('law-student')).toBe(13);
    expect(byArea.get('legal-builder-hub')).toBe(10);
    expect(byArea.get('complementary-plugins')).toBe(8);
  });

  it('localiza skills específicas, subagentes e monta prompt contextualizado', () => {
    const skill = getSkillById('brief-section-drafter');
    const agent = getAgentById('docket-watcher');
    expect(skill?.id).toBe('brief-section-drafter');
    expect(agent?.id).toBe('docket-watcher');

    const prompt = buildSkillExecutionPrompt({
      skill,
      agent,
      activeDocTitle: 'Ata.pdf',
      activeDocExcerpt: 'Audiência em 31/07/2013.',
      userPrompt: 'Redigir síntese fática',
    });
    expect(prompt).toContain('/brief-section-drafter');
    expect(prompt).toContain('@docket-watcher');
    expect(prompt).toContain('Audiência em 31/07/2013.');

    const litigationPrompt = buildSkillExecutionPrompt({
      workspace: {
        id: 'ws-test',
        name: 'Ação de Cobrança',
        area: 'litigation-legal',
        clientName: 'Empresa Autora Ltda',
        caseNumber: '0001234-56.2026.8.12.0001',
        court: '1ª Vara Cível',
        description: 'Análise de petição inicial e provas',
        status: 'active',
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      },
      activeDocTitle: 'Peticao_Inicial.pdf',
      activeDocExcerpt: 'Contrato inadimplido.',
      userPrompt: 'faça análise da petição que está em anexo juntamente com as provas',
    });
    expect(litigationPrompt).not.toContain('[PLACEHOLDER');
    expect(litigationPrompt).not.toContain('This plugin needs setup before it can give you useful output');
    expect(litigationPrompt).not.toContain('STOP before doing substantive work');
    expect(litigationPrompt).not.toContain('cold-start-interview');
    expect(litigationPrompt).toContain('NUNCA interrompa ou recuse atendimento');
  });

  it('inicializa SQLite persistente, extrai cronologia, audita playbook e executa os 10 subagentes', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'advogado-test-'));
    const dbPath = path.join(tmpDir, 'test.sqlite');
    const db = new DatabaseService(dbPath);
    await db.init();

    const workspaces = db.listWorkspaces();
    expect(workspaces.length).toBeGreaterThanOrEqual(3);

    const newWs = db.createWorkspace({
      name: 'Caso Teste LGPD',
      area: 'privacy-legal',
      clientName: 'Empresa Teste',
      caseNumber: '2026-TEST',
      court: 'ANPD',
      description: 'Teste unitário',
      status: 'ATIVO',
    });
    expect(newWs.id).toBeTruthy();

    const sampleText =
      'Em 14/03/2025 o contrato previa limitação de responsabilidade a 1 mês e autorização para treinar modelos de IA com dados do cliente, com renovação automática e aviso prévio de 90 dias.';
    const findings = analyzeDocumentPlaybookDeterministic(sampleText);
    expect(findings.some((f) => f.level === 'RED')).toBe(true);
    expect(findings.some((f) => f.level === 'YELLOW')).toBe(true);

    const chron = extractChronologyDeterministic(sampleText, 'doc-1', 'Contrato.pdf');
    expect(chron[0]?.eventDate).toBe('2025-03-14');

    const orch = new AgentOrchestrator(db);
    const runs = await orch.runCycle('manual');
    expect(runs).toHaveLength(10);

    // Confirm database persistence to disk
    const dbReloaded = new DatabaseService(dbPath);
    await dbReloaded.init();
    expect(dbReloaded.listWorkspaces().some((w) => w.id === newWs.id)).toBe(true);

    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('valida imagens multimodais, detecta modelos Ollama Vision e expõe erros claros em vez de fetch failed silencioso', async () => {
    const samplePng = 'data:image/png;base64,' + 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const extracted = extractVisionImagesFromDataUrls([samplePng, 'invalid-url']);
    expect(extracted).toHaveLength(1);
    expect(extracted[0].mimeType).toBe('image/png');
    expect(validateVisionImages(extracted)).toHaveLength(1);

    expect(() =>
      validateVisionImages([{ mimeType: 'image/tiff', base64: 'AAAA'.repeat(10) }])
    ).toThrow(/Formato de imagem não suportado/);

    expect(isOllamaVisionModel('llama3.2-vision:latest')).toBe(true);
    expect(isOllamaVisionModel('qwen2.5vl:7b')).toBe(true);
    expect(isOllamaVisionModel('qwen3.5:4b')).toBe(true);
    expect(isOllamaVisionModel('gemma4:12b')).toBe(true);
    expect(isOllamaVisionModel('custom-model', ['completion', 'vision'])).toBe(true);
    expect(isOllamaVisionModel('llama3.3')).toBe(false);
    expect(pickPreferredLocalModel(['gemma4:12b', 'qwen3.5:4b'])).toBe('qwen3.5:4b');

    // Provedor na nuvem sem chave deve lançar erro explícito de configuração (sem mock silencioso)
    await expect(
      runLlmCompletion({
        settings: {
          activeProvider: 'openai',
          activeModel: 'gpt-4o',
          openaiApiKey: '',
          geminiApiKey: '',
          anthropicApiKey: '',
          ollamaBaseUrl: 'http://127.0.0.1:11434',
          ollamaModel: 'llama3.2-vision',
          tavilyApiKey: '',
          userName: 'Teste',
          firmName: 'Escritório',
          oabNumber: 'OAB/SP 1',
          voiceAutoSpeak: false,
          backgroundAgentsEnabled: false,
          agentIntervalSeconds: 180,
        },
        systemPrompt: 'Teste',
        history: [],
        userMessage: 'Analisar imagem',
        images: extracted,
      })
    ).rejects.toThrow(/Chave de API da OpenAI não configurada/);

    // Ollama inacessível deve expor mensagem clara com causa e orientação (nunca "fetch failed" genérico)
    await expect(
      runLlmCompletion({
        settings: {
          activeProvider: 'ollama',
          activeModel: 'llama3.2-vision',
          openaiApiKey: '',
          geminiApiKey: '',
          anthropicApiKey: '',
          ollamaBaseUrl: 'http://127.0.0.1:59999',
          ollamaModel: 'llama3.2-vision',
          tavilyApiKey: '',
          userName: 'Teste',
          firmName: 'Escritório',
          oabNumber: 'OAB/SP 1',
          voiceAutoSpeak: false,
          backgroundAgentsEnabled: false,
          agentIntervalSeconds: 180,
        },
        systemPrompt: 'Teste',
        history: [],
        userMessage: 'Analisar imagem',
        images: extracted,
      })
    ).rejects.toThrow(/ECONNREFUSED|Conexão recusada|Ollama/i);

    // Google Cloud Vertex AI sem credenciais deve orientar sobre Service Account JSON e Créditos GCP
    await expect(
      runLlmCompletion({
        settings: {
          activeProvider: 'vertex',
          activeModel: 'gemini-2.5-pro',
          openaiApiKey: '',
          geminiApiKey: '',
          vertexProjectId: '',
          vertexLocation: 'us-central1',
          vertexServiceAccountJson: '',
          anthropicApiKey: '',
          ollamaBaseUrl: 'http://127.0.0.1:11434',
          ollamaModel: 'qwen3.5:4b',
          tavilyApiKey: '',
          userName: 'Teste',
          firmName: 'Escritório',
          oabNumber: 'OAB/SP 1',
          voiceAutoSpeak: false,
          backgroundAgentsEnabled: false,
          agentIntervalSeconds: 180,
        },
        systemPrompt: 'Teste',
        history: [],
        userMessage: 'Analisar petição',
      })
    ).rejects.toThrow(/Vertex AI não configuradas|Créditos GCP/i);

    // Persistência segura das credenciais Vertex AI no SQLite
    const tmpVertexDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tedjus-vertex-'));
    const vDb = new DatabaseService(path.join(tmpVertexDir, 'v.sqlite'));
    await vDb.init();
    const saved = vDb.saveSettings({
      ...vDb.getSettings(),
      activeProvider: 'vertex',
      activeModel: 'gemini-2.5-pro',
      vertexProjectId: 'meu-projeto-gcp',
      vertexLocation: 'us-central1',
      vertexServiceAccountJson: '{"project_id":"meu-projeto-gcp","client_email":"sa@test.iam.gserviceaccount.com","private_key":"k"}',
    });
    expect(saved.activeProvider).toBe('vertex');
    expect(saved.vertexProjectId).toBe('meu-projeto-gcp');
    expect(saved.vertexServiceAccountJson).toContain('client_email');
    const reloaded = new DatabaseService(path.join(tmpVertexDir, 'v.sqlite'));
    await reloaded.init();
    expect(reloaded.getSettings().vertexProjectId).toBe('meu-projeto-gcp');
    expect(reloaded.getSettings().vertexServiceAccountJson).toContain('meu-projeto-gcp');
    fs.rmSync(tmpVertexDir, { recursive: true, force: true });
  });

  it('pagina peças longas e anexa folhas sequenciais estilo Pasta Digital SAJ (Fl. X / PG1..PGn)', () => {
    const longParagraph = 'Fato jurídico relevante detalhado nos autos digitais com pedido expresso. '.repeat(45);
    const doc1 = {
      id: 'doc-1',
      workspaceId: 'ws-1',
      title: '00_Peticao_Inicial.docx',
      docType: 'petition' as const,
      filePath: '',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      contentMarkdown: `${longParagraph}\n\n${longParagraph}\n\n${longParagraph}`,
      ocrText: '',
      pageCount: 1,
      thumbnails: [],
      riskAnalysis: [],
      createdAt: '2026-11-23T00:00:00Z',
      updatedAt: '2026-11-23T00:00:00Z',
    };
    const doc2 = {
      ...doc1,
      id: 'doc-2',
      title: 'Procuracao.pdf',
      docType: 'evidence' as const,
      contentMarkdown: 'Poderes ad judicia et extra.',
      thumbnails: ['data:image/png;base64,AAAA'],
    };

    const pages1 = paginateDocumentForSaj(doc1, 1);
    expect(pages1.length).toBeGreaterThanOrEqual(3);
    expect(pages1[0]?.shortCode).toBe('PG1');
    expect(pages1[0]?.folioNumber).toBe(1);
    expect(pages1[1]?.shortCode).toBe('PG2');
    expect(pages1[1]?.folioNumber).toBe(2);

    const processTree = buildProcessFolios([doc1, doc2]);
    expect(processTree.docStartFolio.get('doc-1')).toBe(1);
    expect(processTree.docStartFolio.get('doc-2')).toBe(pages1.length + 1);
    expect(processTree.folios.at(-1)?.docId).toBe('doc-2');
    expect(processTree.folios.at(-1)?.label).toContain('Procuracao.pdf');
  });

  it('normaliza URL do OmniRoute, verifica saúde, persiste chave criptografada e roteia inferência via OpenAI-compatible gateway', async () => {
    expect(normalizeOmniRouteUrl('http://localhost:20128/home')).toEqual({
      origin: 'http://localhost:20128',
      dashboardUrl: 'http://localhost:20128/home',
    });
    expect(normalizeOmniRouteUrl('127.0.0.1:20128/v1')).toEqual({
      origin: 'http://127.0.0.1:20128',
      dashboardUrl: 'http://127.0.0.1:20128/home',
    });

    const tmpOmniDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tedjus-omni-'));
    const oDb = new DatabaseService(path.join(tmpOmniDir, 'omni.sqlite'));
    await oDb.init();
    const savedOmni = oDb.saveSettings({
      ...oDb.getSettings(),
      activeProvider: 'omniroute',
      activeModel: 'auto',
      omnirouteBaseUrl: 'http://localhost:20128/home',
      omnirouteApiKey: 'sk-omni-test-1234',
      omnirouteModel: 'auto',
      omnirouteTimeoutMs: 90000,
    });
    expect(savedOmni.activeProvider).toBe('omniroute');
    expect(savedOmni.omnirouteBaseUrl).toBe('http://localhost:20128/home');
    expect(savedOmni.omnirouteApiKey).toBe('sk-omni-test-1234');
    fs.rmSync(tmpOmniDir, { recursive: true, force: true });

    // Verifica offline claro quando porta não está escutando
    const downStatus = await checkOmniRouteHealth('http://127.0.0.1:59997/home', '');
    expect(downStatus.online).toBe(false);
    expect(downStatus.message).toMatch(/ECONNREFUSED|OmniRoute|Conexão recusada/i);

    // Servidor HTTP mock simulando OmniRoute (/api/health, /v1/models, /v1/chat/completions)
    let seenAuth = '';
    const srv = http.createServer((req, res) => {
      if (req.url === '/api/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'ok' }));
        return;
      }
      if (req.url === '/v1/models') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ data: [{ id: 'auto' }, { id: 'gemini-2.5-pro' }] }));
        return;
      }
      if (req.url === '/v1/chat/completions' && req.method === 'POST') {
        seenAuth = req.headers.authorization || '';
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'Parecer jurídico via OmniRoute.' } }] })}\n\n`);
        res.write('data: [DONE]\n\n');
        res.end();
        return;
      }
      res.writeHead(404).end();
    });

    await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', resolve));
    const addr = srv.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    try {
      const okHealth = await checkOmniRouteHealth(`http://127.0.0.1:${port}/home`, 'sk-omni-mock');
      expect(okHealth.online).toBe(true);
      expect(okHealth.authenticated).toBe(true);
      expect(okHealth.models).toEqual(['auto', 'gemini-2.5-pro']);

      const llmRes = await runLlmCompletion({
        settings: {
          activeProvider: 'omniroute',
          activeModel: 'auto',
          omnirouteBaseUrl: `http://127.0.0.1:${port}/home`,
          omnirouteApiKey: 'sk-omni-mock',
          omnirouteModel: 'auto',
          omnirouteTimeoutMs: 15000,
          openaiApiKey: '',
          geminiApiKey: '',
          anthropicApiKey: '',
          ollamaBaseUrl: 'http://127.0.0.1:11434',
          ollamaModel: 'qwen3.5:4b',
          tavilyApiKey: '',
          userName: 'Teste',
          firmName: 'Escritório',
          oabNumber: 'OAB/SP 1',
          voiceAutoSpeak: false,
          backgroundAgentsEnabled: false,
          agentIntervalSeconds: 180,
        },
        systemPrompt: 'Teste OmniRoute',
        history: [],
        userMessage: 'Analisar peça',
      });
      expect(seenAuth).toBe('Bearer sk-omni-mock');
      expect(llmRes.provider).toBe('omniroute');
      expect(llmRes.text).toContain('Parecer jurídico via OmniRoute.');

      // Simula keepalive + erro SSE no "auto" seguido de fallback bem-sucedido para codex/gpt-6-luna
      let calls = 0;
      const fallbackSrv = http.createServer((req, res) => {
        if (req.url === '/v1/chat/completions' && req.method === 'POST') {
          let rawBody = '';
          req.on('data', (c) => (rawBody += c));
          req.on('end', () => {
            calls += 1;
            const body = JSON.parse(rawBody || '{}') as { model?: string };
            if (body.model === 'auto' || calls === 1) {
              res.writeHead(200, { 'Content-Type': 'text/event-stream' });
              res.write('data: {"id":"chatcmpl-keepalive","model":"keepalive","choices":[]}\n\n');
              res.write('data: {"error":{"message":"[400]: The requested model is not supported.","type":"invalid_request_error","code":"model_not_supported"}}\n\n');
              res.end();
              return;
            }
            res.writeHead(200, { 'Content-Type': 'text/event-stream' });
            res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: `Analisado via fallback (${body.model}).` } }] })}\n\n`);
            res.write('data: [DONE]\n\n');
            res.end();
          });
          return;
        }
        res.writeHead(404).end();
      });
      await new Promise<void>((resolve) => fallbackSrv.listen(0, '127.0.0.1', resolve));
      const fAddr = fallbackSrv.address();
      const fPort = typeof fAddr === 'object' && fAddr ? fAddr.port : 0;
      try {
        const recovered = await runLlmCompletion({
          settings: {
            activeProvider: 'omniroute',
            activeModel: 'auto',
            omnirouteBaseUrl: `http://127.0.0.1:${fPort}/home`,
            omnirouteApiKey: '',
            omnirouteModel: 'auto',
            omnirouteTimeoutMs: 15000,
            openaiApiKey: '',
            geminiApiKey: '',
            anthropicApiKey: '',
            ollamaBaseUrl: 'http://127.0.0.1:11434',
            ollamaModel: 'qwen3.5:4b',
            tavilyApiKey: '',
            userName: 'Teste',
            firmName: 'Escritório',
            oabNumber: 'OAB/SP 1',
            voiceAutoSpeak: false,
            backgroundAgentsEnabled: false,
            agentIntervalSeconds: 180,
          },
          systemPrompt: 'Teste fallback OmniRoute',
          history: [
            {
              id: 'm1',
              workspaceId: 'ws1',
              role: 'assistant',
              content: '**Erro na execução do motor de IA:** falha anterior',
              engineProvider: 'omniroute',
              engineModel: 'auto',
              citations: [],
              createdAt: '2026-11-24T00:00:00Z',
            },
          ],
          userMessage: 'Analise a petição com anexo',
          images: [
            {
              mimeType: 'image/png',
              base64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
            },
          ],
        });
        expect(calls).toBeGreaterThanOrEqual(2);
        expect(recovered.provider).toBe('omniroute');
        expect(recovered.text).toContain('Analisado via fallback');
      } finally {
        fallbackSrv.close();
      }
    } finally {
      srv.close();
    }
  });

  it('extrai planilhas (.csv/.xlsx), .rtf e rejeita PDF corrompido/protegido com erro claro', async () => {
    const csvRes = await extractMultiFormatBuffer({
      fileName: 'calculo_horas.csv',
      ext: 'csv',
      buffer: Buffer.from('Rubrica;Valor\nHoras Extras;15400.50\nFGTS;1232.04', 'utf-8'),
    });
    expect(csvRes.folderCategory).toBe('planilhas');
    expect(csvRes.sheetNames).toEqual(['CSV']);
    expect(csvRes.textContent).toContain('| Rubrica | Valor |');
    expect(csvRes.textContent).toContain('Horas Extras');

    const wb = new ExcelJS.Workbook();
    const s1 = wb.addWorksheet('Cálculos');
    s1.addRow(['Parcela', 'Total']);
    s1.addRow(['Adicional Noturno', 3200]);
    const s2 = wb.addWorksheet('Reflexos');
    s2.addRow(['Verba', 'Valor']);
    s2.addRow(['13º Salário', 850]);
    const xlsxBuf = Buffer.from((await wb.xlsx.writeBuffer()) as ArrayBuffer);

    const xlsxRes = await extractMultiFormatBuffer({
      fileName: 'liquidacao.xlsx',
      ext: 'xlsx',
      buffer: xlsxBuf,
    });
    expect(xlsxRes.folderCategory).toBe('planilhas');
    expect(xlsxRes.sheetNames).toEqual(['Cálculos', 'Reflexos']);
    expect(xlsxRes.pageCount).toBe(2);
    expect(xlsxRes.textContent).toContain('Adicional Noturno');
    expect(xlsxRes.textContent).toContain('13º Salário');

    const rtfRes = await extractMultiFormatBuffer({
      fileName: 'termo.rtf',
      ext: 'rtf',
      buffer: Buffer.from('{\\rtf1\\ansi Termo de audiencia trabalhista firmado entre as partes.}', 'latin1'),
    });
    expect(rtfRes.textContent).toContain('Termo de audiencia trabalhista');

    await expect(
      extractMultiFormatBuffer({ fileName: 'vazio.pdf', ext: 'pdf', buffer: Buffer.alloc(0) })
    ).rejects.toThrow(/vazio/i);

    await expect(
      extractMultiFormatBuffer({ fileName: 'corrompido.pdf', ext: 'pdf', buffer: Buffer.from('NOT_A_PDF', 'utf-8') })
    ).rejects.toThrow(/corrompido/i);

    await expect(
      extractMultiFormatBuffer({ fileName: 'sigilo.pdf', ext: 'pdf', buffer: Buffer.from('%PDF-1.7\n1 0 obj << /Encrypt 2 0 R >>', 'latin1') })
    ).rejects.toThrow(/protegido por senha/i);
  });

  it('buildVirtualFolderCrossPrompt inclui metadados da Pasta Virtual, matriz probatória e regra de citação [Fonte: ...]', () => {
    const prompt = buildVirtualFolderCrossPrompt({
      analysisType: 'petition-cross-check',
      userPrompt: 'Cruzar inicial com cálculos.',
      selectedDocs: [
        {
          id: 'doc-1',
          workspaceId: 'ws-1',
          title: 'Petição Inicial.docx',
          filePath: 'virtual://peticao',
          mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          docType: 'petition',
          contentMarkdown: 'Alega horas extras não pagas no importe de R$ 15.400,50.',
          ocrText: '',
          pageCount: 4,
          thumbnails: [],
          riskAnalysis: [],
          folderCategory: 'peticoes',
          processingStatus: 'READY',
          fileExt: 'docx',
          createdAt: '2026-11-25T10:00:00Z',
          updatedAt: '2026-11-25T10:00:00Z',
        },
        {
          id: 'doc-2',
          workspaceId: 'ws-1',
          title: 'Planilha_Calculos.xlsx',
          filePath: 'virtual://calc',
          mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          docType: 'evidence',
          contentMarkdown: '| Rubrica | Valor |\n| --- | --- |\n| Horas Extras | 15400.50 |',
          ocrText: '',
          pageCount: 2,
          thumbnails: [],
          riskAnalysis: [],
          folderCategory: 'planilhas',
          processingStatus: 'READY',
          fileExt: 'xlsx',
          sheetNames: ['Resumo', 'Apuração'],
          createdAt: '2026-11-25T10:01:00Z',
          updatedAt: '2026-11-25T10:01:00Z',
        },
      ],
    });
    expect(prompt).toContain('Matriz de Corroboração Probatória');
    expect(prompt).toContain('[Fonte: nome_do_arquivo.ext | Página/Aba/Trecho: ...]');
    expect(prompt).toContain('Planilha_Calculos.xlsx');
    expect(prompt).toContain('ABAS: Resumo, Apuração');
  });

  it('DatabaseService persiste folderCategory, processingStatus, fileExt e renameDocument', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tedjus_vdr_'));
    const dbFile = path.join(tmpDir, 'vdr.sqlite');
    const db = new DatabaseService(dbFile);
    await db.init();
    try {
      const ws = db.createWorkspace({
        name: 'Caso VDR',
        area: 'employment-legal',
        clientName: 'Cliente VDR',
        caseNumber: '0009999-11.2026.5.02.0001',
        court: 'TRT-2',
        description: 'Teste de Pasta Virtual',
        status: 'ATIVO',
      });
      const doc = db.upsertDocument({
        workspaceId: ws.id,
        title: 'planilha_inicial.xlsx',
        filePath: 'virtual://planilha',
        mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        docType: 'evidence',
        contentMarkdown: '| Verba | Valor |\n| --- | --- |\n| Saldo | 1000 |',
        ocrText: '',
        pageCount: 1,
        thumbnails: [],
        riskAnalysis: [],
        folderCategory: 'planilhas',
        processingStatus: 'READY',
        fileExt: 'xlsx',
        fileSizeBytes: 2048,
        sheetNames: ['Aba 1'],
      });
      expect(doc.folderCategory).toBe('planilhas');
      expect(doc.processingStatus).toBe('READY');
      expect(doc.sheetNames).toEqual(['Aba 1']);

      const renamed = db.renameDocument(doc.id, 'Planilha Auditada.xlsx', 'provas');
      expect(renamed?.title).toBe('Planilha Auditada.xlsx');
      expect(renamed?.folderCategory).toBe('provas');

      const loaded = db.listDocuments(ws.id).find((d) => d.id === doc.id);
      expect(loaded?.title).toBe('Planilha Auditada.xlsx');
      expect(loaded?.folderCategory).toBe('provas');
      expect(loaded?.fileExt).toBe('xlsx');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
