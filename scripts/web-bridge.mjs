import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mammoth from 'mammoth';
import ExcelJS from 'exceljs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const PORT = 20129;
const ALLOWED_ORIGINS = new Set([
  'http://localhost:20128',
  'http://127.0.0.1:20128',
  'http://localhost:11434',
  'http://127.0.0.1:11434',
]);

function setCorsHeaders(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', '*');
  res.setHeader('Access-Control-Expose-Headers', '*');
}

function readRequestBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  setCorsHeaders(res);

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const parsedReqUrl = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);

  if (parsedReqUrl.pathname === '/bridge-health') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: true, port: PORT, service: 'ted-jus-web-bridge' }));
    return;
  }

  if (parsedReqUrl.pathname === '/extract' && req.method === 'POST') {
    try {
      const rawBody = await readRequestBody(req);
      const { fileName, base64 } = JSON.parse(rawBody.toString('utf-8'));
      const buf = Buffer.from(String(base64 || ''), 'base64');
      if (!fileName || buf.length === 0) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'Arquivo vazio ou inválido.' }));
        return;
      }
      const ext = path.extname(fileName).toLowerCase().replace('.', '');
      if (ext === 'docx' || ext === 'doc') {
        const htmlRes = await mammoth.convertToHtml({ buffer: buf });
        let md = htmlRes.value || (await mammoth.extractRawText({ buffer: buf })).value || '';
        md = md
          .replace(/<table[^>]*>([\s\S]*?)<\/table>/gi, (_m, t) => {
            const rows = [...t.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((tr) =>
              [...tr[1].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((c) => c[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim())
            ).filter((r) => r.length > 0);
            if (!rows.length) return '';
            const cols = Math.max(...rows.map((r) => r.length));
            const padded = rows.map((r) => `| ${[...r, ...Array(cols - r.length).fill('')].join(' | ')} |`);
            return `\n\n${padded[0]}\n| ${Array(cols).fill('---').join(' | ')} |\n${padded.slice(1).join('\n')}\n\n`;
          })
          .replace(/<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/gi, '\n\n## $1\n\n')
          .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, '\n- $1')
          .replace(/<\/p>/gi, '\n\n')
          .replace(/<[^>]+>/g, '')
          .replace(/&nbsp;/g, ' ')
          .replace(/\n{3,}/g, '\n\n')
          .trim();
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ textContent: `--- [Arquivo: ${fileName} | Documento Word Extraído] ---\n\n${md}`, sheetNames: [] }));
        return;
      }
      if (ext === 'xlsx' || ext === 'xls') {
        const wb = new ExcelJS.Workbook();
        await wb.xlsx.load(buf);
        const sections = [];
        const sheetNames = [];
        for (const sheet of wb.worksheets) {
          sheetNames.push(sheet.name);
          const rows = [];
          sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
            if (rowNumber > 250) return;
            const cells = [];
            const maxCol = Math.min(20, Math.max(row.cellCount, sheet.columnCount || 1));
            for (let c = 1; c <= maxCol; c++) {
              const val = row.getCell(c).text ?? String(row.getCell(c).value ?? '');
              cells.push(String(val).replace(/\r?\n/g, ' ').replace(/\|/g, '\\|').trim());
            }
            if (cells.some(Boolean)) rows.push(cells);
          });
          if (!rows.length) continue;
          const cols = Math.max(1, ...rows.map((r) => r.length));
          const mdRows = rows.map((r) => `| ${[...r, ...Array(cols - r.length).fill('')].join(' | ')} |`);
          sections.push(`### [Arquivo: ${fileName} | Aba: "${sheet.name}" (Linhas: ${rows.length}, Colunas: ${cols})]\n\n${mdRows[0]}\n| ${Array(cols).fill('---').join(' | ')} |\n${mdRows.slice(1).join('\n')}`);
        }
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ textContent: sections.join('\n\n---\n\n'), sheetNames }));
        return;
      }
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: `Extensão .${ext} não requer ponte /extract.` }));
    } catch (err) {
      res.writeHead(422, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
    }
    return;
  }

  if (parsedReqUrl.pathname === '/' || parsedReqUrl.pathname === '/index.html') {
    const indexPath = path.join(ROOT_DIR, 'index.html');
    if (fs.existsSync(indexPath)) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      fs.createReadStream(indexPath).pipe(res);
      return;
    }
  }

  if (parsedReqUrl.pathname === '/extract' && req.method === 'POST') {
    try {
      const bodyRaw = (await readRequestBody(req)).toString('utf-8');
      const { fileName = 'documento', base64 = '' } = JSON.parse(bodyRaw || '{}');
      const ext = path.extname(fileName).toLowerCase().replace('.', '');
      const buf = Buffer.from(base64, 'base64');
      if (!buf.length) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: `O arquivo "${fileName}" está vazio (0 bytes).` }));
        return;
      }
      if (ext === 'docx') {
        const htmlRes = await mammoth.convertToHtml({ buffer: buf });
        const rawRes = await mammoth.extractRawText({ buffer: buf });
        const text = (htmlRes.value || '')
          .replace(/<table[^>]*>([\s\S]*?)<\/table>/gi, (_, tbl) => {
            const rows = [...tbl.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)]
              .map((tr) => [...tr[1].matchAll(/<(?:th|td)[^>]*>([\s\S]*?)<\/(?:th|td)>/gi)].map((c) => c[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()))
              .filter((r) => r.length > 0);
            if (!rows.length) return '';
            const cols = Math.max(...rows.map((r) => r.length));
            const norm = rows.map((r) => [...r, ...Array(Math.max(0, cols - r.length)).fill('')]);
            return `\n| ${norm[0].join(' | ')} |\n| ${norm[0].map(() => '---').join(' | ')} |\n${norm.slice(1).map((r) => `| ${r.join(' | ')} |`).join('\n')}\n`;
          })
          .replace(/<h1[^>]*>([\s\S]*?)<\/h1>/gi, '\n# $1\n')
          .replace(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, '\n## $1\n')
          .replace(/<h([3-6])[^>]*>([\s\S]*?)<\/h\1>/gi, '\n### $2\n')
          .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, '\n- $1')
          .replace(/<\/p>|<br\s*\/?>/gi, '\n')
          .replace(/<[^>]+>/g, '')
          .replace(/\n{3,}/g, '\n\n')
          .trim() || rawRes.value.trim();
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: true, textContent: text, sheetNames: [], pageCount: Math.max(1, Math.ceil(text.length / 2200)) }));
        return;
      }
      if (ext === 'xlsx') {
        const wb = new ExcelJS.Workbook();
        await wb.xlsx.load(buf);
        const sheetNames = [];
        const sections = [];
        for (const sheet of wb.worksheets) {
          sheetNames.push(sheet.name);
          const rows = [];
          sheet.eachRow({ includeEmpty: false }, (row) => {
            if (rows.length >= 250) return;
            const vals = [];
            for (let c = 1; c <= Math.max(1, row.cellCount); c++) {
              const v = row.getCell(c).value;
              const str = v && typeof v === 'object' ? ('result' in v && v.result !== undefined ? String(v.result) : v instanceof Date ? v.toISOString().slice(0, 10) : JSON.stringify(v)) : String(v ?? '');
              vals.push(str.replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim());
            }
            if (vals.some(Boolean)) rows.push(vals);
          });
          if (!rows.length) {
            sections.push(`### [Arquivo: ${fileName} | Aba: "${sheet.name}"]\n*(Sem registros)*`);
          } else {
            const width = Math.max(...rows.map((r) => r.length));
            const norm = rows.map((r) => [...r, ...Array(Math.max(0, width - r.length)).fill('')]);
            sections.push(`### [Arquivo: ${fileName} | Aba: "${sheet.name}" (${sheet.rowCount} linhas)]\n\n| ${norm[0].join(' | ')} |\n| ${norm[0].map(() => '---').join(' | ')} |\n${norm.slice(1).map((r) => `| ${r.join(' | ')} |`).join('\n')}`);
          }
        }
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: true, textContent: sections.join('\n\n---\n\n'), sheetNames, pageCount: sheetNames.length || 1 }));
        return;
      }
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: `Formato .${ext} tratado localmente no navegador.` }));
    } catch (err) {
      res.writeHead(422, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: `Erro ao extrair arquivo: ${err instanceof Error ? err.message : String(err)}` }));
    }
    return;
  }

  if (parsedReqUrl.pathname === '/proxy') {
    const targetRaw = parsedReqUrl.searchParams.get('url') || '';
    let targetUrl;
    try {
      targetUrl = new URL(targetRaw);
    } catch {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Parâmetro url inválido.' }));
      return;
    }

    if (!ALLOWED_ORIGINS.has(targetUrl.origin)) {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: `Origem local não autorizada na ponte: ${targetUrl.origin}` }));
      return;
    }

    try {
      const headers = {};
      if (req.headers['content-type']) headers['content-type'] = req.headers['content-type'];
      if (req.headers['authorization']) headers['authorization'] = req.headers['authorization'];
      if (req.headers['accept']) headers['accept'] = req.headers['accept'];

      const method = req.method || 'GET';
      const hasBody = !['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase());
      const body = hasBody ? await readRequestBody(req) : undefined;

      const upstream = await fetch(targetUrl.toString(), {
        method,
        headers,
        body: body && body.length > 0 ? body : undefined,
      });

      const outHeaders = {
        'Content-Type': upstream.headers.get('content-type') || 'application/json; charset=utf-8',
        'Cache-Control': 'no-cache',
      };
      res.writeHead(upstream.status, outHeaders);

      if (!upstream.body) {
        res.end();
        return;
      }

      const reader = upstream.body.getReader();
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        res.write(Buffer.from(value));
      }
      res.end();
    } catch (err) {
      if (!res.headersSent) {
        res.writeHead(502, { 'Content-Type': 'application/json' });
      }
      res.end(
        JSON.stringify({
          error: `Falha ao alcançar ${targetUrl.origin}: ${err instanceof Error ? err.message : String(err)}`,
        })
      );
    }
    return;
  }

  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: 'Rota não encontrada.' }));
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[Ted JUS Web Bridge] Ponte CORS + SSE ativa em http://127.0.0.1:${PORT} (OmniRoute :20128 / Ollama :11434)`);
});
