import * as pdfjs from 'pdfjs-dist';
import * as worker from 'pdfjs-dist/build/pdf.worker.mjs';

// 이 숨은 화면은 한 번 쓰고 닫으므로 별도 작업자 없이 같은 화면에서 처리한다.
Object.assign(globalThis, { pdfjsWorker: worker });

const LONG_EDGE = 1600;

/** PDF 쪽을 JPEG(base64)로 그린다. 그래프와 표를 AI가 직접 보게 하기 위해서다. */
Object.assign(window, { async renderPdf(base64: string, pages: number[], assets: string): Promise<string[]> {
  const data = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  const pdf = await pdfjs.getDocument({ data, verbosity: 0, cMapUrl: `${assets}cmaps/`, cMapPacked: true, standardFontDataUrl: `${assets}standard_fonts/`, wasmUrl: `${assets}wasm/`, iccUrl: `${assets}iccs/` }).promise;
  const images: string[] = [];
  for (const number of pages) {
    const page = await pdf.getPage(number);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: LONG_EDGE / Math.max(base.width, base.height) });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    await page.render({ canvas, viewport, background: '#ffffff' }).promise;
    images.push(canvas.toDataURL('image/jpeg', 0.85).split(',')[1]);
    page.cleanup();
  }
  return images;
} });
