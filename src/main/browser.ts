import { say } from '../shared/lang.ts';
import { BrowserWindow, session } from 'electron';
import { randomUUID } from 'node:crypto';
import { isLocal } from './runner.ts';

export interface PageState { url: string; title: string; text: string; elements: string[]; links: string[] }
export interface PageProblem { kind: 'error' | 'request'; message: string; url: string; status?: number }
export interface TestBrowser {
  problems: PageProblem[];
  open(url: string): Promise<PageState>;
  click(index: number): Promise<PageState>;
  type(index: number, value: string): Promise<PageState>;
  close(): void;
}

const MAX_TEXT = 8000;
const SETTLE = 700;

/** 화면에 보이는 조작 가능한 요소에 번호를 붙인다. */
const SNAPSHOT = `(() => {
  const visible = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
  document.querySelectorAll('[data-qa-index]').forEach((e) => e.removeAttribute('data-qa-index'));
  const elements = [...document.querySelectorAll('a[href],button,input:not([type=hidden]),select,textarea,[role=button],[onclick]')].filter(visible).slice(0, 120);
  return {
    url: location.href, title: document.title, text: (document.body?.innerText ?? '').slice(0, ${MAX_TEXT}),
    links: [...document.querySelectorAll('a[href]')].map((a) => a.href).slice(0, 200),
    elements: elements.map((e, i) => { e.setAttribute('data-qa-index', i); const label = e.getAttribute('aria-label') || e.labels?.[0]?.innerText || e.placeholder || e.name || e.innerText || ''; const value = 'value' in e && e.value && e.type !== 'password' ? ' 값=' + e.value : ''; return i + '. <' + e.tagName.toLowerCase() + (e.type ? ' ' + e.type : '') + '> ' + label.trim().slice(0, 80) + value + (e.disabled ? ' (비활성)' : ''); }),
  };
})()`;

export function createBrowser(onView: (url: string, image: string) => void): TestBrowser {
  // 검사마다 새 세션을 써서 이전 로그인이나 쿠키가 섞이지 않게 한다.
  const isolated = session.fromPartition(`qa-${randomUUID()}`);
  const problems: PageProblem[] = [];
  isolated.setPermissionRequestHandler((_, __, callback) => callback(false));
  isolated.on('will-download', (event) => event.preventDefault());
  const window = new BrowserWindow({ show: false, width: 1100, height: 760, webPreferences: { session: isolated, sandbox: true, contextIsolation: true, nodeIntegration: false, offscreen: true, disableDialogs: true, spellcheck: false, backgroundThrottling: false } });
  const { webContents } = window;
  let image = '';
  webContents.on('paint', (_, __, frame) => { if (!frame.isEmpty()) image = frame.toJPEG(70).toString('base64'); });
  webContents.setWindowOpenHandler(({ url }) => { if (isLocal(url)) void webContents.loadURL(url).catch(() => undefined); return { action: 'deny' }; });
  const guard = (event: { preventDefault(): void }, url: string) => { if (!isLocal(url)) event.preventDefault(); };
  webContents.on('will-navigate', (event) => guard(event, event.url));
  webContents.on('will-redirect', (event) => guard(event, event.url));
  webContents.on('console-message', (event) => { if (event.level === 'error') problems.push({ kind: 'error', message: event.message.slice(0, 500), url: webContents.getURL() }); });
  isolated.webRequest.onCompleted((details) => { if (details.statusCode >= 400 && isLocal(details.url) && !/favicon|\.map$/.test(details.url)) problems.push({ kind: 'request', message: `${details.method} ${details.url} → ${details.statusCode}`, url: webContents.isDestroyed() ? '' : webContents.getURL(), status: details.statusCode }); });

  const snapshot = async (): Promise<PageState> => {
    await new Promise((resolve) => setTimeout(resolve, SETTLE));
    for (let i = 0; i < 50 && webContents.isLoading(); i++) await new Promise((resolve) => setTimeout(resolve, 100));
    const state = await webContents.executeJavaScript(SNAPSHOT) as PageState;
    webContents.invalidate();
    await new Promise((resolve) => setTimeout(resolve, 150));
    if (image) onView(state.url, `data:image/jpeg;base64,${image}`);
    return state;
  };
  const act = async (index: number, action: string) => {
    const ok = await webContents.executeJavaScript(`(() => { const e = document.querySelector('[data-qa-index="${Math.trunc(index)}"]'); if (!e) return false; e.scrollIntoView({ block: 'center' }); ${action}; return true; })()`, true);
    if (!ok) throw new Error(say`${index}번 요소가 화면에 없습니다. 최신 목록의 번호를 쓰세요.`);
    return snapshot();
  };
  return {
    problems,
    async open(url) {
      if (!isLocal(url)) throw new Error(say('내 컴퓨터에서 실행 중인 주소만 열 수 있습니다.'));
      try { await webContents.loadURL(url); } catch (error) { if (!/ERR_ABORTED/.test((error as Error).message)) throw new Error(say`${url} 화면을 열지 못했습니다. (${(error as Error).message})`); }
      return snapshot();
    },
    click: (index) => act(index, 'e.click()'),
    type: (index, value) => act(index, `const v = ${JSON.stringify(value.slice(0, 2000))}; if (e.tagName === 'SELECT') { const o = [...e.options].find((o) => o.value === v || o.text.trim() === v); if (o) e.value = o.value; } else { const p = e.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; e.focus(); Object.getOwnPropertyDescriptor(p, 'value').set.call(e, v); } e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); e.blur()`),
    close() { if (!window.isDestroyed()) window.destroy(); void isolated.clearStorageData().catch(() => undefined); },
  };
}
