import type { LegalDocument } from '../types/legal';

export interface SajFolioPage {
  id: string;
  docId: string;
  docTitle: string;
  pageNumber: number;
  folioNumber: number;
  shortCode: string;
  label: string;
  contentMarkdown: string;
  previewLines: string[];
  thumbnailUrl?: string;
}

const CHARS_PER_SAJ_PAGE = 2200;

function extractPreviewLines(text: string): string[] {
  return text
    .replace(/^[#>*`\-]+\s*/gm, '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 14);
}

/**
 * Pagina um documento jurídico (PDF com thumbnails ou DOCX/MD textual)
 * no formato sequencial de folhas digitais estilo SAJ (Fl. X / PG1, PG2, ...).
 */
export function paginateDocumentForSaj(doc: LegalDocument, startFolio = 1): SajFolioPage[] {
  const raw = (doc.contentMarkdown || doc.ocrText || '').trim();
  const thumbnails = Array.isArray(doc.thumbnails) ? doc.thumbnails : [];

  // Caso haja marcadores explícitos de quebra de página (--- Página X --- ou \f), respeita-os
  const explicitChunks = raw
    ? raw.split(/\f|\n-{3,}\s*P[aá]gina\s+\d+[^\n]*\n/i).map((c) => c.trim()).filter(Boolean)
    : [];

  let textChunks: string[] = [];
  if (explicitChunks.length > 1) {
    textChunks = explicitChunks;
  } else if (raw.length > CHARS_PER_SAJ_PAGE) {
    const paragraphs = raw.split(/\n{2,}/);
    let current = '';
    for (const p of paragraphs) {
      const candidate = current ? `${current}\n\n${p}` : p;
      if (current && candidate.length > CHARS_PER_SAJ_PAGE) {
        textChunks.push(current.trim());
        current = p;
      } else if (!current && p.length > CHARS_PER_SAJ_PAGE) {
        for (let i = 0; i < p.length; i += CHARS_PER_SAJ_PAGE) {
          textChunks.push(p.slice(i, i + CHARS_PER_SAJ_PAGE).trim());
        }
        current = '';
      } else {
        current = candidate;
      }
    }
    if (current.trim()) textChunks.push(current.trim());
  } else if (raw) {
    textChunks = [raw];
  }

  const totalPages = Math.max(1, thumbnails.length, textChunks.length);
  const pages: SajFolioPage[] = [];

  for (let i = 0; i < totalPages; i++) {
    const pageNumber = i + 1;
    const folioNumber = startFolio + i;
    const content = textChunks[i] || (thumbnails[i] ? `[Página ${pageNumber} digitalizada — ${doc.title}]` : '');
    pages.push({
      id: `${doc.id}:pg:${pageNumber}`,
      docId: doc.id,
      docTitle: doc.title,
      pageNumber,
      folioNumber,
      shortCode: `PG${pageNumber}`,
      label: `Fl. ${folioNumber} - ${doc.title}`,
      contentMarkdown: content,
      previewLines: extractPreviewLines(content),
      thumbnailUrl: thumbnails[i],
    });
  }

  return pages;
}

/**
 * Constrói a sequência contínua de folhas digitais (Fl. 1, Fl. 2, ...) de todo o processo.
 */
export function buildProcessFolios(documents: LegalDocument[]): {
  folios: SajFolioPage[];
  docStartFolio: Map<string, number>;
  docPageCount: Map<string, number>;
} {
  const folios: SajFolioPage[] = [];
  const docStartFolio = new Map<string, number>();
  const docPageCount = new Map<string, number>();

  let nextFolio = 1;
  for (const doc of documents) {
    docStartFolio.set(doc.id, nextFolio);
    const pages = paginateDocumentForSaj(doc, nextFolio);
    folios.push(...pages);
    docPageCount.set(doc.id, pages.length);
    nextFolio += pages.length;
  }

  return { folios, docStartFolio, docPageCount };
}
