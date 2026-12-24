import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { unzipSync, strFromU8 } from 'fflate';
import { say } from '../shared/lang.ts';

export const DOC_EXTENSIONS = new Set(['.md', '.txt', '.pdf', '.docx', '.pptx', '.hwpx']);
const MAX_DOC_BYTES = 80 * 1024 * 1024;
const MAX_XML_BYTES = 60 * 1024 * 1024;

export async function extractText(file: string): Promise<{ text: string; pages?: number }> {
  const { size } = await stat(file);
  if (size > MAX_DOC_BYTES) throw new Error(say`"${path.basename(file)}"이(가) 너무 큽니다. 80MB 이하만 검사할 수 있습니다.`);
  const extension = path.extname(file).toLowerCase();
  const bytes = await readFile(file);
  if (extension === '.pdf') return readPdf(bytes, path.basename(file));
  if (extension === '.md' || extension === '.txt') return { text: decode(bytes) };
  return readOffice(bytes, extension, path.basename(file));
}

/** 오래된 한글 텍스트 파일(EUC-KR)과 윈도우에서 만든 UTF-16 파일도 읽는다. */
export function decode(bytes: Buffer): string {
  if ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff)) return new TextDecoder(bytes[0] === 0xff ? 'utf-16le' : 'utf-16be').decode(bytes);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return new TextDecoder('euc-kr').decode(bytes); }
}

async function readPdf(bytes: Buffer, name: string) {
  const require = createRequire(path.join(__dirname, 'index.cjs'));
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(require.resolve('pdfjs-dist/legacy/build/pdf.worker.mjs')).href;
  const base = path.dirname(require.resolve('pdfjs-dist/package.json'));
  try {
    const pdf = await pdfjs.getDocument({
      data: new Uint8Array(bytes), useSystemFonts: true, verbosity: 0,
      cMapUrl: `${path.join(base, 'cmaps')}${path.sep}`, cMapPacked: true, standardFontDataUrl: `${path.join(base, 'standard_fonts')}${path.sep}`,
    }).promise;
    const pages: string[] = [];
    for (let number = 1; number <= pdf.numPages; number++) {
      const content = await (await pdf.getPage(number)).getTextContent();
      pages.push(pageText(content.items.flatMap((item) => 'str' in item ? [{ text: item.str, x: item.transform[4] as number, y: item.transform[5] as number, end: item.hasEOL }] : [])));
    }
    return { text: pages.join('\f'), pages: pdf.numPages };
  } catch (error) {
    const reason = (error as Error).name === 'PasswordException' ? say('암호가 걸려 있습니다.') : say('파일이 손상됐을 수 있습니다.');
    throw new Error(say`"${name}" PDF를 읽지 못했습니다. ${reason}`);
  }
}

interface Piece { text: string; x: number; y: number; end: boolean }

/** 줄 간격이 평소보다 크게 벌어진 곳을 문단 경계(빈 줄)로 표시한다. */
function pageText(pieces: Piece[]): string {
  const lines: { text: string; y: number }[] = [];
  let current: { text: string; y: number } | null = null;
  for (const piece of pieces) {
    if (piece.text) current = current ? { text: current.text + piece.text, y: current.y } : { text: piece.text, y: piece.y };
    if (piece.end && current) { lines.push(current); current = null; }
  }
  if (current) lines.push(current);
  const gaps = lines.slice(1).map((line, i) => lines[i].y - line.y).filter((gap) => gap > 2).sort((a, b) => a - b);
  const usual = gaps[Math.floor(gaps.length / 2)] ?? 0;
  return lines.map((line, i) => (i === 0 ? '' : Math.abs(lines[i - 1].y - line.y) > usual * 1.2 && lines[i - 1].y > line.y ? '\n\n' : '\n') + line.text).join('');
}

const PARTS: Record<string, RegExp> = { '.docx': /^word\/document\.xml$/, '.pptx': /^ppt\/slides\/slide\d+\.xml$/, '.hwpx': /^Contents\/section\d+\.xml$/ };

function readOffice(bytes: Buffer, extension: string, name: string) {
  const pattern = PARTS[extension];
  if (!pattern) throw new Error(say`"${name}"은(는) 지원하지 않는 형식입니다.`);
  let parts: Record<string, Uint8Array>;
  let total = 0;
  try {
    parts = unzipSync(bytes, { filter: (entry) => pattern.test(entry.name) && (total += entry.originalSize) < MAX_XML_BYTES });
  } catch { throw new Error(say`"${name}"을(를) 열지 못했습니다. 파일이 손상됐거나 암호가 걸려 있을 수 있습니다.`); }
  const names = Object.keys(parts).sort((a, b) => Number(a.match(/\d+/)?.[0] ?? 0) - Number(b.match(/\d+/)?.[0] ?? 0));
  const text = names.map((key) => xmlText(strFromU8(parts[key]))).join('\f');
  return { text, pages: extension === '.pptx' ? names.length : undefined };
}

function xmlText(xml: string): string {
  return xml.replace(/<\/(w:p|a:p|hp:p)>/g, '\n').replace(/<(w:tab|w:br)\b[^>]*>/g, ' ').replace(/<[^>]+>/g, '')
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code))).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
}

export const pageOfLine = (text: string, line: number): number | undefined => {
  if (!text.includes('\f')) return undefined;
  let page = 1;
  let current = 1;
  for (const char of text) { if (current >= line) break; if (char === '\f') { page++; current++; } else if (char === '\n') current++; }
  return page;
};

/** 본문 위치를 사람이 찾기 쉬운 줄 번호와 쪽 번호로 바꾼다. */
export function positionOf(text: string, index: number): { line: number; page?: number } {
  const before = text.slice(0, index);
  return { line: before.split(/\n|\f/).length, page: text.includes('\f') ? before.split('\f').length : undefined };
}
