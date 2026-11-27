import fs from 'node:fs';
import path from 'node:path';
import { BrowserWindow } from 'electron';
import mammoth from 'mammoth';
import {
  AlignmentType,
  Document,
  Footer,
  Header,
  HeadingLevel,
  Packer,
  PageNumber,
  Paragraph,
  TextRun,
} from 'docx';
import ExcelJS from 'exceljs';
import PptxGenJS from 'pptxgenjs';
import { marked } from 'marked';
import type { ChronologyEvent, ClauseFinding, VirtualFolderCategory, Workspace } from '../../src/types/legal';

export interface MultiFormatExtractionResult {
  textContent: string;
  sheetNames: string[];
  pageCount: number;
  mimeType: string;
  folderCategory: VirtualFolderCategory;
}

const MIME_BY_EXT: Record<string, string> = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  csv: 'text/csv',
  txt: 'text/plain',
  rtf: 'application/rtf',
  md: 'text/markdown',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
};

export function inferFolderCategoryFromFile(
  fileName: string,
  ext: string,
  textSample = ''
): VirtualFolderCategory {
  const cleanExt = ext.toLowerCase().replace('.', '');
  if (['png', 'jpg', 'jpeg', 'webp'].includes(cleanExt)) return 'imagens';
  if (['xls', 'xlsx', 'csv'].includes(cleanExt)) return 'planilhas';
  const hay = `${fileName} ${textSample.slice(0, 500)}`.toLowerCase();
  if (/peti[çc][ãa]o|inicial|contesta[çc][ãa]o|impugna[çc][ãa]o|recurso|agravo|apela[çc][ãa]o|r[ée]plica/.test(hay)) {
    return 'peticoes';
  }
  if (/processo|autos|ata\s+de\s+audi|senten[çc]a|despacho|decis[ãa]o|ac[óo]rd[ãa]o|mandado/.test(hay)) {
    return 'processos';
  }
  return 'provas';
}

export async function readDocxAsMarkdown(filePath: string): Promise<string> {
  const buf = fs.readFileSync(filePath);
  const extracted = await extractMultiFormatBuffer({ fileName: path.basename(filePath), ext: 'docx', buffer: buf });
  return extracted.textContent;
}

export function stripRtfToPlainText(rtfRaw: string): string {
  return rtfRaw
    .replace(/\{\\(?:fonttbl|colortbl|stylesheet|info|pict|object)[\s\S]*?\}/gi, '')
    .replace(/\\'([0-9a-fA-F]{2})/g, (_, hex) => Buffer.from([parseInt(hex, 16)]).toString('latin1'))
    .replace(/\\(?:par|line)\b/g, '\n')
    .replace(/\\tab\b/g, '\t')
    .replace(/\\[a-z]+-?\d* ?/gi, '')
    .replace(/[{}]/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function htmlToStructuredMarkdown(html: string, fileName: string): string {
  const tables: string[] = [];
  let work = html.replace(/<table[^>]*>([\s\S]*?)<\/table>/gi, (_, tableInner: string) => {
    const rows = [...tableInner.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((tr) =>
      [...tr[1].matchAll(/<(?:th|td)[^>]*>([\s\S]*?)<\/(?:th|td)>/gi)].map((cell) =>
        decodeHtmlEntities(cell[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()).replace(/\|/g, '\\|')
      )
    ).filter((r) => r.length > 0);
    if (rows.length === 0) return '';
    const colCount = Math.max(...rows.map((r) => r.length));
    const norm = rows.map((r) => [...r, ...Array(Math.max(0, colCount - r.length)).fill('')]);
    const header = norm[0];
    const body = norm.slice(1);
    const mdTable = [
      `\n**[Arquivo: ${fileName} | Tabela Estruturada ${tables.length + 1}]**`,
      `| ${header.join(' | ')} |`,
      `| ${header.map(() => '---').join(' | ')} |`,
      ...body.map((r) => `| ${r.join(' | ')} |`),
      '',
    ].join('\n');
    const tok = `%%TABLE_TOK_${tables.length}%%`;
    tables.push(mdTable);
    return tok;
  });

  work = work
    .replace(/<h1[^>]*>([\s\S]*?)<\/h1>/gi, '\n# $1\n')
    .replace(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, '\n## $1\n')
    .replace(/<h([3-6])[^>]*>([\s\S]*?)<\/h\1>/gi, '\n### $2\n')
    .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, '\n- $1')
    .replace(/<\/(?:p|div|ul|ol)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<(?:strong|b)[^>]*>([\s\S]*?)<\/(?:strong|b)>/gi, '**$1**')
    .replace(/<(?:em|i)[^>]*>([\s\S]*?)<\/(?:em|i)>/gi, '*$1*')
    .replace(/<[^>]+>/g, '');

  work = decodeHtmlEntities(work);
  tables.forEach((tb, idx) => {
    work = work.replace(`%%TABLE_TOK_${idx}%%`, tb);
  });
  return work.replace(/\n{3,}/g, '\n\n').trim();
}

export function parseCsvToMarkdown(csvText: string, fileName: string, sheetLabel = 'Dados'): string {
  const lines = csvText.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) {
    throw new Error(`A planilha "${fileName}" não contém linhas preenchidas.`);
  }
  const firstLine = lines[0];
  const sep =
    (firstLine.match(/;/g)?.length || 0) >= (firstLine.match(/,/g)?.length || 0) && firstLine.includes(';')
      ? ';'
      : firstLine.includes('\t')
        ? '\t'
        : ',';

  const parseLine = (line: string): string[] => {
    const out: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === sep && !inQuotes) {
        out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };

  const rows = lines.slice(0, 250).map(parseLine);
  const colCount = Math.max(...rows.map((r) => r.length));
  const norm = rows.map((r) =>
    [...r, ...Array(Math.max(0, colCount - r.length)).fill('')].map((c) => c.replace(/\|/g, '\\|'))
  );
  const header = norm[0];
  const body = norm.slice(1);
  return [
    `### [Arquivo: ${fileName} | Aba: "${sheetLabel}" (${lines.length} linhas)]`,
    '',
    `| ${header.join(' | ')} |`,
    `| ${header.map(() => '---').join(' | ')} |`,
    ...body.map((r) => `| ${r.join(' | ')} |`),
    lines.length > 250 ? `\n*Nota: exibidas as primeiras 250 de ${lines.length} linhas.*` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

function formatExcelCellValue(val: ExcelJS.CellValue): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'object') {
    if ('result' in val && val.result !== undefined) {
      const f = 'formula' in val && val.formula ? ` [=${val.formula}]` : '';
      return `${String(val.result)}${f}`;
    }
    if ('richText' in val && Array.isArray(val.richText)) {
      return val.richText.map((r) => r.text).join('');
    }
    if (val instanceof Date) {
      return val.toISOString().slice(0, 10);
    }
    if ('text' in val && typeof val.text === 'string') return val.text;
    return JSON.stringify(val);
  }
  return String(val);
}

export async function extractMultiFormatBuffer(params: {
  fileName: string;
  ext: string;
  buffer: Buffer;
}): Promise<MultiFormatExtractionResult> {
  const { fileName, buffer } = params;
  const ext = params.ext.toLowerCase().replace('.', '');
  const mimeType = MIME_BY_EXT[ext] || 'application/octet-stream';

  if (!buffer || buffer.length === 0) {
    throw new Error(`O arquivo "${fileName}" está vazio (0 bytes) e não pode ser processado.`);
  }

  if (ext === 'pdf') {
    const head = buffer.subarray(0, Math.min(1024, buffer.length)).toString('latin1');
    if (!head.includes('%PDF')) {
      throw new Error(`O PDF "${fileName}" parece estar corrompido (cabeçalho %PDF não encontrado).`);
    }
    const rawLatin = buffer.subarray(0, Math.min(256 * 1024, buffer.length)).toString('latin1');
    if (/\/Encrypt\b/.test(rawLatin)) {
      throw new Error(`O PDF "${fileName}" está protegido por senha/criptografia. Remova a senha antes de anexá-lo.`);
    }
    return {
      textContent: '',
      sheetNames: [],
      pageCount: 1,
      mimeType,
      folderCategory: inferFolderCategoryFromFile(fileName, ext),
    };
  }

  if (['png', 'jpg', 'jpeg', 'webp'].includes(ext)) {
    return {
      textContent: '',
      sheetNames: [],
      pageCount: 1,
      mimeType,
      folderCategory: 'imagens',
    };
  }

  if (ext === 'txt' || ext === 'md') {
    const textContent = buffer.toString('utf-8').trim();
    if (!textContent) throw new Error(`O arquivo de texto "${fileName}" está vazio.`);
    return {
      textContent,
      sheetNames: [],
      pageCount: 1,
      mimeType,
      folderCategory: inferFolderCategoryFromFile(fileName, ext, textContent),
    };
  }

  if (ext === 'rtf') {
    const raw = buffer.toString('latin1');
    if (!raw.trimStart().startsWith('{\\rtf')) {
      throw new Error(`O arquivo RTF "${fileName}" possui estrutura inválida ou corrompida.`);
    }
    const textContent = stripRtfToPlainText(raw);
    if (!textContent) throw new Error(`Nenhum texto legível encontrado em "${fileName}".`);
    return {
      textContent,
      sheetNames: [],
      pageCount: 1,
      mimeType,
      folderCategory: inferFolderCategoryFromFile(fileName, ext, textContent),
    };
  }

  if (ext === 'docx') {
    if (buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
      throw new Error(`O arquivo DOCX "${fileName}" está corrompido ou protegido por senha (não é um pacote OOXML válido).`);
    }
    try {
      const htmlRes = await mammoth.convertToHtml({ buffer });
      let md = htmlToStructuredMarkdown(htmlRes.value || '', fileName);
      if (!md) {
        const rawRes = await mammoth.extractRawText({ buffer });
        md = (rawRes.value || '').trim();
      }
      if (!md) throw new Error(`O documento Word "${fileName}" não possui conteúdo textual legível.`);
      return {
        textContent: md,
        sheetNames: [],
        pageCount: Math.max(1, Math.ceil(md.length / 2200)),
        mimeType,
        folderCategory: inferFolderCategoryFromFile(fileName, ext, md),
      };
    } catch (err) {
      throw new Error(
        `Falha ao extrair "${fileName}" (DOCX pode estar criptografado ou corrompido): ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  if (ext === 'doc') {
    const rawUtf8 = buffer.toString('utf-8');
    if (rawUtf8.trimStart().startsWith('{\\rtf')) {
      const textContent = stripRtfToPlainText(rawUtf8);
      return {
        textContent,
        sheetNames: [],
        pageCount: 1,
        mimeType,
        folderCategory: inferFolderCategoryFromFile(fileName, ext, textContent),
      };
    }
    // Extract readable Latin1/UTF-16 strings from legacy binary .doc (OLE2)
    const cleanAscii = buffer
      .toString('latin1')
      .replace(/[^\x20-\x7E\xC0-\xFF\r\n]/g, ' ')
      .replace(/ {3,}/g, '\n')
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.length >= 6 && /[a-zA-ZÀ-ÿ]{3,}/.test(l))
      .join('\n');
    if (cleanAscii.length < 20) {
      throw new Error(`O arquivo .doc legado "${fileName}" está vazio, protegido por senha ou em formato binário não legível. Salve-o como .docx ou .pdf.`);
    }
    return {
      textContent: cleanAscii,
      sheetNames: [],
      pageCount: Math.max(1, Math.ceil(cleanAscii.length / 2200)),
      mimeType,
      folderCategory: inferFolderCategoryFromFile(fileName, ext, cleanAscii),
    };
  }

  if (ext === 'csv') {
    const csvText = buffer.toString('utf-8');
    const md = parseCsvToMarkdown(csvText, fileName, 'CSV');
    return {
      textContent: md,
      sheetNames: ['CSV'],
      pageCount: 1,
      mimeType,
      folderCategory: 'planilhas',
    };
  }

  if (ext === 'xlsx') {
    if (buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
      throw new Error(`A planilha XLSX "${fileName}" está corrompida ou protegida por senha.`);
    }
    try {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(buffer as never);
      const sheetNames: string[] = [];
      const sections: string[] = [];

      for (const sheet of wb.worksheets) {
        sheetNames.push(sheet.name);
        const rows: string[][] = [];
        sheet.eachRow({ includeEmpty: false }, (row) => {
          if (rows.length >= 250) return;
          const vals: string[] = [];
          const colCount = Math.max(1, row.cellCount);
          for (let c = 1; c <= colCount; c++) {
            vals.push(formatExcelCellValue(row.getCell(c).value).replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim());
          }
          if (vals.some(Boolean)) rows.push(vals);
        });

        if (rows.length === 0) {
          sections.push(`### [Arquivo: ${fileName} | Aba: "${sheet.name}"]\n*(Aba sem registros preenchidos)*`);
          continue;
        }
        const width = Math.max(...rows.map((r) => r.length));
        const norm = rows.map((r) => [...r, ...Array(Math.max(0, width - r.length)).fill('')]);
        const header = norm[0];
        const body = norm.slice(1);
        sections.push(
          [
            `### [Arquivo: ${fileName} | Aba: "${sheet.name}" (${sheet.rowCount} linhas × ${width} colunas)]`,
            '',
            `| ${header.join(' | ')} |`,
            `| ${header.map(() => '---').join(' | ')} |`,
            ...body.map((r) => `| ${r.join(' | ')} |`),
            sheet.rowCount > 250 ? `\n*Nota: exibidas as primeiras 250 de ${sheet.rowCount} linhas desta aba.*` : '',
          ]
            .filter(Boolean)
            .join('\n')
        );
      }

      if (sections.length === 0) {
        throw new Error(`A planilha "${fileName}" não possui abas visíveis com dados.`);
      }

      return {
        textContent: sections.join('\n\n---\n\n'),
        sheetNames,
        pageCount: sheetNames.length,
        mimeType,
        folderCategory: 'planilhas',
      };
    } catch (err) {
      throw new Error(
        `Falha ao processar planilha "${fileName}": ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  if (ext === 'xls') {
    const rawStr = buffer.toString('utf-8');
    if (rawStr.includes('<?xml') || rawStr.includes('<Workbook')) {
      const cells = [...rawStr.matchAll(/<Data[^>]*>([\s\S]*?)<\/Data>/gi)].map((m) => decodeHtmlEntities(m[1]));
      const textContent = `### [Arquivo: ${fileName} | Aba: "Planilha XML"]\n\n${cells.join(' | ')}`;
      return { textContent, sheetNames: ['Planilha XML'], pageCount: 1, mimeType, folderCategory: 'planilhas' };
    }
    if (rawStr.includes(',') || rawStr.includes(';')) {
      const md = parseCsvToMarkdown(rawStr, fileName, 'XLS Texto');
      return { textContent: md, sheetNames: ['XLS Texto'], pageCount: 1, mimeType, folderCategory: 'planilhas' };
    }
    throw new Error(`O arquivo .xls binário legado "${fileName}" não pôde ser lido diretamente ou está protegido. Converta para .xlsx ou .csv.`);
  }

  throw new Error(`Formato não suportado (.${ext}). Utilize PDF, DOC/DOCX, XLS/XLSX/CSV, JPG/PNG/WEBP ou TXT/RTF/MD.`);
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

export async function exportMarkdownToDocx(params: {
  outPath: string;
  title: string;
  markdown: string;
  workspace?: Workspace;
  firmName?: string;
  oabNumber?: string;
}): Promise<string> {
  const lines = params.markdown.split(/\r?\n/);
  const children: Paragraph[] = [];

  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    if (!line.trim()) {
      children.push(new Paragraph({ text: '' }));
      continue;
    }

    if (line.startsWith('# ')) {
      children.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_1,
          alignment: AlignmentType.CENTER,
          spacing: { before: 200, after: 180 },
          children: [new TextRun({ text: stripMd(line.slice(2)), bold: true, size: 26, font: 'Times New Roman' })],
        })
      );
    } else if (line.startsWith('## ')) {
      children.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_2,
          spacing: { before: 220, after: 120 },
          children: [new TextRun({ text: stripMd(line.slice(3)), bold: true, size: 24, font: 'Times New Roman' })],
        })
      );
    } else if (line.startsWith('### ')) {
      children.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_3,
          spacing: { before: 160, after: 80 },
          children: [new TextRun({ text: stripMd(line.slice(4)), bold: true, size: 22, font: 'Times New Roman' })],
        })
      );
    } else if (/^[-*]\s+/.test(line)) {
      children.push(
        new Paragraph({
          bullet: { level: 0 },
          spacing: { after: 80, line: 340 },
          children: parseInlineRuns(line.replace(/^[-*]\s+/, '')),
        })
      );
    } else {
      children.push(
        new Paragraph({
          alignment: AlignmentType.JUSTIFIED,
          spacing: { after: 140, line: 360 },
          indent: { firstLine: 720 },
          children: parseInlineRuns(line),
        })
      );
    }
  }

  const doc = new Document({
    sections: [
      {
        properties: {
          page: {
            margin: { top: 1700, right: 1134, bottom: 1134, left: 1700 }, // 3cm top/left, 2cm right/bottom (Forensic ABNT)
          },
        },
        headers: {
          default: new Header({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  new TextRun({
                    text: `${params.firmName || 'Ted JUS'} • ${params.workspace?.caseNumber || params.title}`,
                    size: 16,
                    color: '666666',
                    font: 'Times New Roman',
                  }),
                ],
              }),
            ],
          }),
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [
                  new TextRun({ text: `${params.oabNumber || ''}   |   Página `, size: 16, color: '666666', font: 'Times New Roman' }),
                  new TextRun({ children: [PageNumber.CURRENT], size: 16, color: '666666', font: 'Times New Roman' }),
                  new TextRun({ text: ' de ', size: 16, color: '666666', font: 'Times New Roman' }),
                  new TextRun({ children: [PageNumber.TOTAL_PAGES], size: 16, color: '666666', font: 'Times New Roman' }),
                ],
              }),
            ],
          }),
        },
        children,
      },
    ],
  });

  const buf = await Packer.toBuffer(doc);
  fs.writeFileSync(params.outPath, buf);
  return params.outPath;
}

export async function exportMarkdownToPdf(params: {
  outPath: string;
  title: string;
  markdown: string;
  workspace?: Workspace;
  firmName?: string;
  oabNumber?: string;
}): Promise<string> {
  const htmlBody = await marked.parse(params.markdown);
  const fullHtml = `<!doctype html>
  <html lang="pt-BR">
  <head>
    <meta charset="utf-8" />
    <style>
      @page { size: A4; margin: 3cm 2cm 2cm 3cm; }
      body { font-family: "Times New Roman", Georgia, serif; font-size: 12pt; line-height: 1.5; color: #111827; }
      h1 { font-size: 13pt; text-align: center; text-transform: uppercase; margin-bottom: 18px; }
      h2 { font-size: 12pt; text-transform: uppercase; margin-top: 22px; border-bottom: 1px solid #d1d5db; padding-bottom: 4px; }
      h3 { font-size: 11.5pt; margin-top: 14px; }
      p { text-align: justify; text-indent: 1.25cm; margin: 0 0 10px 0; }
      blockquote { border-left: 3px solid #374151; padding-left: 12px; margin: 12px 24px; font-size: 10.5pt; font-style: italic; color: #374151; }
      table { width: 100%; border-collapse: collapse; margin: 14px 0; font-size: 10.5pt; }
      th, td { border: 1px solid #9ca3af; padding: 6px 8px; text-align: left; }
      .meta-header { font-size: 9pt; color: #6b7280; text-align: right; margin-bottom: 16px; border-bottom: 1px solid #e5e7eb; padding-bottom: 6px; }
      .meta-footer { margin-top: 36px; font-size: 10.5pt; text-align: center; }
    </style>
  </head>
  <body>
    <div class="meta-header">${escapeHtml(params.firmName || 'Ted JUS')} — ${escapeHtml(params.workspace?.caseNumber || params.title)}</div>
    ${htmlBody}
    <div class="meta-footer">
      <p style="text-indent:0;text-align:center;">___________________________________________<br/><strong>${escapeHtml(params.firmName || 'Advogado Responsável')}</strong><br/>${escapeHtml(params.oabNumber || '')}</p>
    </div>
  </body>
  </html>`;

  const win = new BrowserWindow({
    show: false,
    webPreferences: { offscreen: true },
  });
  try {
    await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(fullHtml)}`);
    const pdfBuffer = await win.webContents.printToPDF({
      pageSize: 'A4',
      printBackground: true,
    });
    fs.writeFileSync(params.outPath, pdfBuffer);
    return params.outPath;
  } finally {
    win.destroy();
  }
}

export async function exportAnalysisToXlsx(params: {
  outPath: string;
  workspace: Workspace;
  findings: ClauseFinding[];
  chronology: ChronologyEvent[];
}): Promise<string> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Ted JUS';

  const wsRisks = wb.addWorksheet('Analise Playbook');
  wsRisks.columns = [
    { header: 'Nível', key: 'level', width: 12 },
    { header: 'Cláusula / Ponto', key: 'clauseTitle', width: 32 },
    { header: 'Seção', key: 'sectionRef', width: 22 },
    { header: 'Trecho', key: 'excerpt', width: 42 },
    { header: 'Fundamentação', key: 'rationale', width: 42 },
    { header: 'Sugestão Redline', key: 'suggestedRedline', width: 45 },
  ];
  params.findings.forEach((f) => wsRisks.addRow(f));
  wsRisks.getRow(1).font = { bold: true };

  const wsChron = wb.addWorksheet('Cronologia Fatos');
  wsChron.columns = [
    { header: 'Data', key: 'eventDate', width: 14 },
    { header: 'Relevância', key: 'significance', width: 14 },
    { header: 'Evento', key: 'title', width: 32 },
    { header: 'Descrição', key: 'description', width: 48 },
    { header: 'Fonte / Prova', key: 'sourceCitation', width: 28 },
    { header: 'Página', key: 'pageRef', width: 10 },
  ];
  params.chronology.forEach((c) => wsChron.addRow(c));
  wsChron.getRow(1).font = { bold: true };

  await wb.xlsx.writeFile(params.outPath);
  return params.outPath;
}

export async function exportExecutiveDeckPptx(params: {
  outPath: string;
  workspace: Workspace;
  findings: ClauseFinding[];
  chronology: ChronologyEvent[];
}): Promise<string> {
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_WIDE';

  const slide1 = pptx.addSlide();
  slide1.background = { color: '0A0B0D' };
  slide1.addText(params.workspace.name, { x: 0.8, y: 1.6, w: 11.5, fontSize: 28, bold: true, color: '00E5FF' });
  slide1.addText(`${params.workspace.clientName} • ${params.workspace.caseNumber}`, { x: 0.8, y: 2.5, w: 11.5, fontSize: 16, color: 'E6EDF3' });
  slide1.addText(params.workspace.description, { x: 0.8, y: 3.3, w: 11.5, fontSize: 13, color: '9CA3AF' });

  const slide2 = pptx.addSlide();
  slide2.background = { color: '0A0B0D' };
  slide2.addText('Matriz de Riscos & Playbook (Green / Yellow / Red)', { x: 0.6, y: 0.4, w: 12, fontSize: 20, bold: true, color: 'D4FF00' });
  const rows = [
    ['Nível', 'Cláusula', 'Fundamentação', 'Ação Recomendada'],
    ...params.findings.slice(0, 8).map((f) => [f.level, f.clauseTitle, f.rationale, f.suggestedRedline]),
  ];
  slide2.addTable(rows as never, {
    x: 0.6,
    y: 1.2,
    w: 12.1,
    fontSize: 10,
    color: 'E6EDF3',
    fill: { color: '121418' },
    border: { pt: 1, color: '22262E' },
  });

  await pptx.writeFile({ fileName: params.outPath });
  return params.outPath;
}

function parseInlineRuns(text: string): TextRun[] {
  const segments = text.split(/(\*\*[^*]+\*\*)/g);
  return segments
    .filter(Boolean)
    .map((seg) => {
      if (seg.startsWith('**') && seg.endsWith('**')) {
        return new TextRun({ text: seg.slice(2, -2), bold: true, size: 24, font: 'Times New Roman' });
      }
      return new TextRun({ text: seg.replace(/`/g, ''), size: 24, font: 'Times New Roman' });
    });
}

function stripMd(s: string): string {
  return s.replace(/\*\*/g, '').replace(/`/g, '').trim();
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
