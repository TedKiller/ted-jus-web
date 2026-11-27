import crypto from 'node:crypto';
import type { JurisprudenceResult } from '../../src/types/legal';

export type TribunalFilter = 'TODOS' | 'STF' | 'STJ' | 'TST' | 'TRTs' | 'TJs' | 'PLANALTO' | 'USPTO';

const TRIBUNAL_QUERY_HINTS: Record<TribunalFilter, string> = {
  TODOS: '',
  STF: 'Supremo Tribunal Federal STF',
  STJ: 'Superior Tribunal de Justiça STJ',
  TST: 'Tribunal Superior do Trabalho TST',
  TRTs: 'Tribunal Regional do Trabalho TRT',
  TJs: 'Tribunal de Justiça TJ',
  PLANALTO: 'site:planalto.gov.br lei código',
  USPTO: 'USPTO patent claim',
};

export async function searchJurisprudence(
  query: string,
  tribunal: TribunalFilter = 'TODOS',
  tavilyApiKey?: string
): Promise<JurisprudenceResult[]> {
  const cleanQuery = query.trim();
  if (!cleanQuery) return [];

  const results: JurisprudenceResult[] = [];

  if (tavilyApiKey?.trim()) {
    const tavilyRes = await queryTavily(cleanQuery, tribunal, tavilyApiKey.trim());
    results.push(...tavilyRes);
  }

  const [lexmlRes, ddgRes] = await Promise.all([
    tribunal === 'USPTO' ? Promise.resolve([]) : queryLexmlSru(cleanQuery, tribunal),
    queryDuckDuckGoHtml(cleanQuery, tribunal),
  ]);

  results.push(...lexmlRes, ...ddgRes);

  const seenUrls = new Set<string>();
  const deduped: JurisprudenceResult[] = [];
  for (const r of results) {
    const key = r.url.toLowerCase();
    if (seenUrls.has(key)) continue;
    seenUrls.add(key);
    deduped.push(r);
  }

  if (deduped.length === 0) {
    return buildOfficialPortalLinks(cleanQuery, tribunal);
  }

  return deduped.slice(0, 15);
}

async function queryLexmlSru(query: string, tribunal: TribunalFilter): Promise<JurisprudenceResult[]> {
  try {
    const tribunalTerms: Record<TribunalFilter, string> = {
      TODOS: '',
      STF: ' AND autoridade="Supremo Tribunal Federal"',
      STJ: ' AND autoridade="Superior Tribunal de Justiça"',
      TST: ' AND autoridade="Tribunal Superior do Trabalho"',
      TRTs: ' AND autoridade="Tribunal Regional do Trabalho"',
      TJs: ' AND autoridade="Tribunal de Justiça"',
      PLANALTO: ' AND tipoDocumento="Legislação"',
      USPTO: '',
    };
    const cql = `"${query.replace(/"/g, '')}"${tribunalTerms[tribunal] || ''}`;
    const url = `https://www.lexml.gov.br/busca/SRU?operation=searchRetrieve&version=1.1&maximumRecords=8&query=${encodeURIComponent(cql)}`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'TedJUS/1.0' },
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) return [];
    const xml = await res.text();
    return parseLexmlXml(xml);
  } catch {
    return [];
  }
}

function parseLexmlXml(xml: string): JurisprudenceResult[] {
  const records = xml.split(/<srw:record>|<record>/i).slice(1);
  const parsed: JurisprudenceResult[] = [];
  for (const rec of records) {
    const title = extractXmlTag(rec, 'dc:title') || extractXmlTag(rec, 'title');
    const description = extractXmlTag(rec, 'dc:description') || extractXmlTag(rec, 'description');
    const date = extractXmlTag(rec, 'dc:date') || extractXmlTag(rec, 'date') || '';
    const urn = extractXmlTag(rec, 'urn') || extractXmlTag(rec, 'dc:identifier') || '';
    const autoridade = extractXmlTag(rec, 'autoridade') || extractXmlTag(rec, 'dc:creator') || 'LexML Brasil';
    if (!title && !description) continue;

    const url = urn.startsWith('http')
      ? urn
      : urn
      ? `https://www.lexml.gov.br/urn/${encodeURIComponent(urn)}`
      : `https://www.lexml.gov.br/busca/search?keyword=${encodeURIComponent(title || description)}`;

    const procMatch = (title + ' ' + description).match(/\b\d{7}-\d{2}\.\d{4}\.\d\.\d{2}\.\d{4}\b|\b(?:RE|ADI|ADPF|HC|RESP|AIRR|RR|Súmula)\s*[\d./-]+/i);

    parsed.push({
      id: `lex-${crypto.createHash('md5').update(url + title).digest('hex').slice(0, 10)}`,
      tribunal: detectTribunalLabel(autoridade + ' ' + title),
      processNumber: procMatch ? procMatch[0] : urn.slice(0, 42) || 'Acervo LexML',
      title: decodeHtmlEntities(title || 'Registro Oficial LexML').slice(0, 180),
      relator: decodeHtmlEntities(autoridade),
      date: date.slice(0, 10) || 'Atual',
      ementa: decodeHtmlEntities(description || title).slice(0, 600),
      url,
      sourceName: 'LexML Brasil (Senado / CNJ)',
      verified: true,
    });
  }
  return parsed;
}

async function queryDuckDuckGoHtml(query: string, tribunal: TribunalFilter): Promise<JurisprudenceResult[]> {
  try {
    const hint = TRIBUNAL_QUERY_HINTS[tribunal];
    const q = tribunal === 'USPTO' ? `${query} site:patents.google.com OR site:uspto.gov` : `${query} ${hint} jurisprudência ementa`.trim();
    const res = await fetch(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0 Safari/537.36',
      },
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) return [];
    const html = await res.text();
    const matches = [...html.matchAll(/<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?(?:<a[^>]+class="result__snippet"[^>]*>([\s\S]*?)<\/a>)?/gi)];
    const out: JurisprudenceResult[] = [];
    for (const m of matches.slice(0, 8)) {
      let rawUrl = m[1];
      const uddg = rawUrl.match(/uddg=([^&]+)/);
      if (uddg) rawUrl = decodeURIComponent(uddg[1]);
      const title = stripTags(m[2]);
      const snippet = stripTags(m[3] || '');
      if (!rawUrl.startsWith('http') || !title) continue;

      const procMatch = (title + ' ' + snippet).match(/\b\d{7}-\d{2}\.\d{4}\.\d\.\d{2}\.\d{4}\b|\b(?:RE|ADI|ADPF|HC|REsp|AgInt|AIRR|RR|TST|STF|STJ|Súmula)\s*[nº°]?\s*[\d./-]+/i);

      out.push({
        id: `web-${crypto.createHash('md5').update(rawUrl).digest('hex').slice(0, 10)}`,
        tribunal: detectTribunalLabel(title + ' ' + rawUrl),
        processNumber: procMatch ? procMatch[0] : 'Consulta Web',
        title: title.slice(0, 180),
        relator: extractHost(rawUrl),
        date: 'Web',
        ementa: snippet.slice(0, 500) || title,
        url: rawUrl,
        sourceName: extractHost(rawUrl),
        verified: rawUrl.includes('.jus.br') || rawUrl.includes('gov.br') || rawUrl.includes('uspto.gov'),
      });
    }
    return out;
  } catch {
    return [];
  }
}

async function queryTavily(query: string, tribunal: TribunalFilter, apiKey: string): Promise<JurisprudenceResult[]> {
  try {
    const hint = TRIBUNAL_QUERY_HINTS[tribunal];
    const res = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        api_key: apiKey,
        query: `${query} ${hint} jurisprudência`,
        max_results: 6,
        search_depth: 'advanced',
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      results?: Array<{ title: string; url: string; content: string }>;
    };
    return (data.results || []).map((r) => ({
      id: `tav-${crypto.createHash('md5').update(r.url).digest('hex').slice(0, 10)}`,
      tribunal: detectTribunalLabel(r.title + ' ' + r.url),
      processNumber: 'Pesquisa Verificada',
      title: r.title.slice(0, 180),
      relator: extractHost(r.url),
      date: 'Atual',
      ementa: r.content.slice(0, 550),
      url: r.url,
      sourceName: `Tavily (${extractHost(r.url)})`,
      verified: true,
    }));
  } catch {
    return [];
  }
}

function buildOfficialPortalLinks(query: string, tribunal: TribunalFilter): JurisprudenceResult[] {
  const q = encodeURIComponent(query);
  const portals: Array<{ tribunal: string; title: string; url: string; desc: string }> = [
    {
      tribunal: 'STF',
      title: `Pesquisar "${query}" na Jurisprudência do STF`,
      url: `https://jurisprudencia.stf.jus.br/pages/search?base=acordaos&pesquisa_inteiro_teor=false&sinonimo=true&plural=true&radicais=false&buscaExata=true&page=1&pageSize=10&queryString=${q}`,
      desc: 'Portal oficial de pesquisa de acórdãos, repercussão geral e súmulas vinculantes do Supremo Tribunal Federal.',
    },
    {
      tribunal: 'STJ',
      title: `Pesquisar "${query}" na Jurisprudência do STJ`,
      url: `https://scon.stj.jus.br/SCON/pesquisar.jsp?livre=${q}`,
      desc: 'Pesquisa direta de acórdãos, recursos repetitivos e súmulas do Superior Tribunal de Justiça.',
    },
    {
      tribunal: 'TST',
      title: `Pesquisar "${query}" na Jurisprudência do TST`,
      url: `https://jurisprudencia.tst.jus.br/?query=${q}`,
      desc: 'Consulta oficial de acórdãos, OJs e súmulas do Tribunal Superior do Trabalho.',
    },
    {
      tribunal: 'LexML',
      title: `Pesquisar "${query}" no Portal LexML Brasil`,
      url: `https://www.lexml.gov.br/busca/search?keyword=${q}`,
      desc: 'Rede de informação legislativa e jurídica do Senado Federal, STF, STJ, TST e Tribunais Regionais.',
    },
  ];
  const filtered = tribunal === 'TODOS' ? portals : portals.filter((p) => p.tribunal === tribunal || p.tribunal === 'LexML');
  return filtered.map((p, idx) => ({
    id: `portal-${idx}-${p.tribunal}`,
    tribunal: p.tribunal,
    processNumber: 'Portal Oficial',
    title: p.title,
    relator: 'Acesso Direto',
    date: 'Tempo Real',
    ementa: p.desc,
    url: p.url,
    sourceName: `${p.tribunal} Oficial`,
    verified: true,
  }));
}

function extractXmlTag(xml: string, tag: string): string {
  const m = xml.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'i'));
  return m ? m[1].trim() : '';
}

function stripTags(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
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

function extractHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return 'web';
  }
}

function detectTribunalLabel(text: string): string {
  const upper = text.toUpperCase();
  if (upper.includes('STF') || upper.includes('SUPREMO')) return 'STF';
  if (upper.includes('STJ') || upper.includes('SUPERIOR TRIBUNAL DE JUSTI')) return 'STJ';
  if (upper.includes('TST') || upper.includes('SUPERIOR DO TRABALHO')) return 'TST';
  if (upper.includes('TRT')) return 'TRT';
  if (upper.includes('PLANALTO')) return 'Legislação';
  if (upper.includes('USPTO') || upper.includes('PATENT')) return 'USPTO';
  if (upper.includes('TJ')) return 'TJ';
  return 'Jurisprudência';
}
