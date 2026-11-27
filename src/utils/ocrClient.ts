import * as pdfjsLib from 'pdfjs-dist';
import pdfjsWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { createWorker } from 'tesseract.js';
import type { VirtualFolderCategory } from '../types/legal';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorker;

export interface OcrExtractedDocument {
  text: string;
  pageCount: number;
  thumbnails: string[];
  usedOcr: boolean;
  folderCategory?: VirtualFolderCategory;
  sheetNames?: string[];
  ocrConfidence?: number;
  imageWidth?: number;
  imageHeight?: number;
  mimeType?: string;
  sizeBytes?: number;
}

const SUPPORTED_IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'webp']);
const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;

export function inferFolderCategory(fileName: string, ext: string, textSample = ''): VirtualFolderCategory {
  const cleanExt = ext.toLowerCase().replace('.', '');
  if (SUPPORTED_IMAGE_EXTS.has(cleanExt)) return 'imagens';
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

function stripRtfBrowser(raw: string): string {
  return raw
    .replace(/\{\\(?:fonttbl|colortbl|stylesheet|info|pict|object)[\s\S]*?\}/gi, '')
    .replace(/\\'([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\(?:par|line)\b/g, '\n')
    .replace(/\\tab\b/g, '\t')
    .replace(/\\[a-z]+-?\d* ?/gi, '')
    .replace(/[{}]/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function csvToMarkdownClient(csvText: string, fileName: string): string {
  const lines = csvText.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) throw new Error(`A planilha "${fileName}" está vazia.`);
  const sep = (lines[0].match(/;/g)?.length || 0) >= (lines[0].match(/,/g)?.length || 0) && lines[0].includes(';') ? ';' : lines[0].includes('\t') ? '\t' : ',';
  const rows = lines.slice(0, 250).map((ln) => ln.split(sep).map((c) => c.trim().replace(/^"|"$/g, '').replace(/\|/g, '\\|')));
  const cols = Math.max(...rows.map((r) => r.length));
  const norm = rows.map((r) => [...r, ...Array(Math.max(0, cols - r.length)).fill('')]);
  const header = norm[0];
  return [
    `### [Arquivo: ${fileName} | Aba: "CSV" (${lines.length} linhas)]`,
    '',
    `| ${header.join(' | ')} |`,
    `| ${header.map(() => '---').join(' | ')} |`,
    ...norm.slice(1).map((r) => `| ${r.join(' | ')} |`),
  ].join('\n');
}

function base64ToUint8Array(base64: string): Uint8Array {
  const clean = base64.replace(/\s+/g, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function loadImageElement(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Não foi possível decodificar a imagem. Arquivo possivelmente corrompido ou formato incompatível.'));
    img.src = dataUrl;
  });
}

function normalizeImageForVision(img: HTMLImageElement, maxDim = 1600): string {
  const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return img.src;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  return canvas.toDataURL('image/jpeg', 0.92);
}

function preprocessImageForOcr(img: HTMLImageElement): string {
  // Upscale low-resolution photos/scans to improve Tesseract recognition accuracy
  const targetMinWidth = 1400;
  const scale =
    img.naturalWidth < targetMinWidth
      ? Math.min(2.5, targetMinWidth / Math.max(1, img.naturalWidth))
      : Math.min(1, 2400 / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return img.src;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);

  // Luminance grayscale + contrast stretch (1.35x) for crisp judicial document text
  const frame = ctx.getImageData(0, 0, w, h);
  const data = frame.data;
  const contrast = 1.35;
  for (let i = 0; i < data.length; i += 4) {
    const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    const adj = Math.max(0, Math.min(255, (lum - 128) * contrast + 128));
    data[i] = adj;
    data[i + 1] = adj;
    data[i + 2] = adj;
  }
  ctx.putImageData(frame, 0, 0);
  return canvas.toDataURL('image/png');
}

export async function processAttachmentClient(params: {
  ext: string;
  fileName?: string;
  base64: string;
  textContent: string;
  sheetNames?: string[];
  onProgress?: (msg: string) => void;
}): Promise<OcrExtractedDocument> {
  const ext = params.ext.toLowerCase().replace('.', '');
  const fileName = params.fileName || `documento.${ext}`;
  const approxBytes = params.base64 ? Math.floor((params.base64.length * 3) / 4) : params.textContent.length;

  if (ext === 'md' || ext === 'txt' || ext === 'rtf' || ext === 'doc' || ext === 'docx' || ext === 'xls' || ext === 'xlsx' || ext === 'csv') {
    let resolvedText = (params.textContent || '').trim();
    if (!resolvedText && params.base64) {
      const rawBytes = base64ToUint8Array(params.base64);
      const decoded = new TextDecoder('utf-8').decode(rawBytes);
      if (ext === 'rtf') {
        if (!decoded.trimStart().startsWith('{\\rtf')) {
          throw new Error(`O arquivo RTF "${fileName}" está corrompido ou inválido.`);
        }
        resolvedText = stripRtfBrowser(decoded);
      } else if (ext === 'csv') {
        resolvedText = csvToMarkdownClient(decoded, fileName);
      } else if (ext === 'txt' || ext === 'md') {
        resolvedText = decoded.trim();
      }
    }
    if (!resolvedText) {
      throw new Error(`Não foi possível extrair texto de "${fileName}" (.${ext}). Verifique se o arquivo está vazio, protegido por senha ou corrompido.`);
    }
    return {
      text: resolvedText,
      pageCount: Math.max(1, params.sheetNames?.length || Math.ceil(resolvedText.length / 2200)),
      thumbnails: [],
      usedOcr: false,
      folderCategory: inferFolderCategory(fileName, ext, resolvedText),
      sheetNames: params.sheetNames || [],
      sizeBytes: approxBytes,
    };
  }

  if (!params.base64 || params.base64.trim().length < 16) {
    throw new Error(`O arquivo anexado "${fileName}" (.${ext}) está vazio ou não pôde ser lido do disco.`);
  }

  if (approxBytes > MAX_ATTACHMENT_BYTES) {
    throw new Error(`O anexo "${fileName}" (.${ext}) excede o limite máximo de 25 MB.`);
  }

  if (SUPPORTED_IMAGE_EXTS.has(ext)) {
    const mimeType = ext === 'jpg' ? 'image/jpeg' : `image/${ext}`;
    const rawDataUrl = `data:${mimeType};base64,${params.base64}`;
    params.onProgress?.(`Validando resolução e canais da imagem "${fileName}"...`);

    const img = await loadImageElement(rawDataUrl);
    if (img.naturalWidth < 16 || img.naturalHeight < 16) {
      throw new Error(`Imagem "${fileName}" muito pequena (${img.naturalWidth}x${img.naturalHeight}px) para análise jurídica.`);
    }

    const visionDataUrl = normalizeImageForVision(img, 1600);
    const ocrPreprocessedUrl = preprocessImageForOcr(img);

    params.onProgress?.(`Executando OCR local (${img.naturalWidth}x${img.naturalHeight}px)...`);
    const { text: ocrText, avgConfidence } = await runTesseractOnImages([ocrPreprocessedUrl], fileName, params.onProgress);

    return {
      text: ocrText || `[OCR concluído em "${fileName}", porém nenhum texto legível foi detectado — utilize Análise Visual Multimodal por IA]`,
      pageCount: 1,
      thumbnails: [visionDataUrl],
      usedOcr: true,
      folderCategory: 'imagens',
      ocrConfidence: avgConfidence,
      imageWidth: img.naturalWidth,
      imageHeight: img.naturalHeight,
      mimeType,
      sizeBytes: approxBytes,
    };
  }

  if (ext === 'pdf') {
    params.onProgress?.(`Validando e extraindo páginas de "${fileName}"...`);
    const bytes = base64ToUint8Array(params.base64);
    let pdf;
    try {
      pdf = await pdfjsLib.getDocument({ data: bytes }).promise;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/password/i.test(msg)) {
        throw new Error(`O PDF "${fileName}" está protegido por senha. Remova a senha antes de enviar.`);
      }
      throw new Error(`PDF "${fileName}" corrompido ou ilegível: ${msg}`);
    }
    const totalPages = pdf.numPages;
    const thumbnails: string[] = [];
    const hiResCanvases: string[] = [];
    let digitalText = '';

    const pagesToRender = Math.min(totalPages, 8);
    for (let i = 1; i <= pagesToRender; i++) {
      const page = await pdf.getPage(i);
      const tc = await page.getTextContent();
      const pageStr = tc.items
        .map((item) => ('str' in item ? item.str : ''))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (pageStr) {
        digitalText += `\n\n--- [Arquivo: ${fileName} | Página ${i}] ---\n${pageStr}`;
      }

      const thumbVp = page.getViewport({ scale: 1.35 });
      const thumbCanvas = document.createElement('canvas');
      thumbCanvas.width = thumbVp.width;
      thumbCanvas.height = thumbVp.height;
      const thumbCtx = thumbCanvas.getContext('2d');
      if (thumbCtx) {
        await page.render({ canvasContext: thumbCtx, viewport: thumbVp }).promise;
        thumbnails.push(thumbCanvas.toDataURL('image/jpeg', 0.88));
      }

      if (pageStr.length < 40) {
        const hiVp = page.getViewport({ scale: 1.8 });
        const hiCanvas = document.createElement('canvas');
        hiCanvas.width = hiVp.width;
        hiCanvas.height = hiVp.height;
        const hiCtx = hiCanvas.getContext('2d');
        if (hiCtx) {
          await page.render({ canvasContext: hiCtx, viewport: hiVp }).promise;
          hiResCanvases.push(hiCanvas.toDataURL('image/png'));
        }
      }
    }

    if (digitalText.trim().length >= 80 && hiResCanvases.length === 0) {
      return {
        text: digitalText.trim(),
        pageCount: totalPages,
        thumbnails,
        usedOcr: false,
        folderCategory: inferFolderCategory(fileName, ext, digitalText),
        mimeType: 'application/pdf',
        sizeBytes: approxBytes,
      };
    }

    params.onProgress?.(`PDF escaneado em "${fileName}" — executando OCR local em ${hiResCanvases.length || thumbnails.length} página(s)...`);
    const { text: ocrText, avgConfidence } = await runTesseractOnImages(
      hiResCanvases.length ? hiResCanvases : thumbnails,
      fileName,
      params.onProgress
    );
    const combined = [digitalText.trim(), ocrText.trim()].filter(Boolean).join('\n\n');
    return {
      text: combined || `[OCR de "${fileName}" não detectou texto legível — utilize Análise Visual Multimodal por IA]`,
      pageCount: totalPages,
      thumbnails,
      usedOcr: true,
      folderCategory: inferFolderCategory(fileName, ext, combined),
      ocrConfidence: avgConfidence,
      mimeType: 'application/pdf',
      sizeBytes: approxBytes,
    };
  }

  throw new Error(`Formato não suportado (.${ext}). Utilize PDF, DOC, DOCX, XLS, XLSX, CSV, JPG, JPEG, PNG, WEBP, TXT, RTF ou MD.`);
}

async function runTesseractOnImages(
  images: string[],
  fileName: string,
  onProgress?: (msg: string) => void
): Promise<{ text: string; avgConfidence: number }> {
  if (images.length === 0) return { text: '', avgConfidence: 0 };

  let localBaseUrl = '';
  try {
    localBaseUrl = (await window.tedJusAPI?.ocr?.getBaseUrl?.()) || '';
  } catch {
    localBaseUrl = '';
  }

  const workerOptions = localBaseUrl
    ? {
        workerPath: `${localBaseUrl}/worker.min.js`,
        corePath: localBaseUrl,
        langPath: localBaseUrl,
        workerBlobURL: true,
      }
    : {};

  const worker = await createWorker('por+eng', 1, workerOptions);
  const pages: string[] = [];
  let confSum = 0;

  try {
    for (let i = 0; i < images.length; i++) {
      onProgress?.(`OCR "${fileName}" — página ${i + 1} de ${images.length}...`);
      const res = await worker.recognize(images[i]);
      confSum += res.data.confidence || 0;
      const clean = res.data.text.trim();
      if (clean) {
        pages.push(`--- [Arquivo: ${fileName} | Página ${i + 1} (OCR • ${Math.round(res.data.confidence || 0)}% conf.)] ---\n${clean}`);
      }
    }
  } finally {
    await worker.terminate();
  }

  return {
    text: pages.join('\n\n'),
    avgConfidence: images.length ? Math.round(confSum / images.length) : 0,
  };
}
