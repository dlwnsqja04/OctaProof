import { BrowserWindow, session } from 'electron';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { say } from '../shared/lang.ts';

const MAX_BYTES = 40 * 1024 * 1024;
const TIMEOUT = 60_000;

/** 외부와 연결이 끊긴 숨은 화면에서 PDF 쪽을 그림으로 바꾼다. */
export async function renderPdfPages(file: string, pages: number[], root: string): Promise<string[]> {
  const bytes = await readFile(file);
  if (bytes.length > MAX_BYTES) throw new Error(say('PDF가 커서 그림은 분석하지 않았습니다.'));
  const isolated = session.fromPartition('pdf-render');
  isolated.webRequest.onBeforeRequest((details, callback) => callback({ cancel: !/^(file|data|blob|devtools):/.test(details.url) }));
  const window = new BrowserWindow({ show: false, webPreferences: { session: isolated, sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false } });
  let timer: NodeJS.Timeout | undefined;
  try {
    await window.loadFile(path.join(root, 'dist', 'renderer', 'pdf.html'));
    const assets = `${pathToFileURL(path.join(root, 'node_modules', 'pdfjs-dist')).href}/`;
    const work = window.webContents.executeJavaScript(`window.renderPdf(${JSON.stringify(bytes.toString('base64'))}, ${JSON.stringify(pages)}, ${JSON.stringify(assets)})`) as Promise<string[]>;
    return await Promise.race([work, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(say('PDF 그림 변환 시간이 초과됐습니다.'))), TIMEOUT); })]);
  } finally { clearTimeout(timer); window.destroy(); }
}
