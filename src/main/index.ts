import { app, BrowserWindow, dialog, ipcMain, Menu, safeStorage, shell, type IpcMainInvokeEvent } from 'electron';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { InputItem, Progress, StartRequest, Report } from '../shared/types.ts';
import { isProvider } from '../shared/providers.ts';
import { createClient } from './ai/index.ts';
import { ensureUserSkillFolder, loadKnowledge, loadSkills } from './ai/skills.ts';
import { createBrowser } from './browser.ts';
import { toHtml, toMarkdown } from './export.ts';
import { inspectMany, inspectPath, inspectText, projectKey, measureItems } from './intake.ts';
import { migrateOldData } from './migrate.ts';
import { renderPdfPages } from './pdf-images.ts';
import { inspectAll } from './orchestrator.ts';
import { detectCommands } from './runner.ts';
import { SettingsStore } from './settings.ts';
import { ReportStore } from './store.ts';
import { inLanguage, isLanguage, say } from '../shared/lang.ts';

// 개발과 자동 테스트에서만 데이터 위치와 AI 주소를 바꿀 수 있다. 배포한 앱에서는 무시한다.
const testing = !app.isPackaged;
if (testing && process.env.OCTAPROOF_DATA) app.setPath('userData', process.env.OCTAPROOF_DATA);
const baseUrl = testing ? process.env.OCTAPROOF_API_BASE : undefined;

const ROOT = path.join(__dirname, '..', '..');
const PAGE = path.join(ROOT, 'dist', 'renderer', 'index.html');
const PAGE_URL = pathToFileURL(PAGE).href;
let window: BrowserWindow | null = null;
let current: { progress: Progress; controller: AbortController } | null = null;
let starting = false;

const data = (name: string) => path.join(app.getPath('userData'), name);
const settings = new SettingsStore(data('settings.json'));
const reports = new ReportStore(data('reports'));
const userSkills = data('skills');

if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => { if (window?.isMinimized()) window.restore(); window?.focus(); });

function createWindow() {
  window = new BrowserWindow({
    width: 1280, height: 860, minWidth: 760, minHeight: 600, title: 'OctaProof', backgroundColor: '#ffffff', show: false,
    webPreferences: { preload: path.join(__dirname, '..', 'preload', 'index.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false },
  });
  window.once('ready-to-show', () => window?.show());
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event) => { if (event.url !== PAGE_URL) event.preventDefault(); });
  window.on('closed', () => { window = null; });
  void window.loadFile(PAGE);
}

function handle<Args extends unknown[], Result>(channel: string, action: (...args: Args) => Promise<Result> | Result) {
  ipcMain.handle(channel, async (event: IpcMainInvokeEvent, ...args: unknown[]) => {
    if (event.senderFrame?.url.split('#')[0] !== PAGE_URL) throw new Error(say('허용되지 않은 요청입니다.'));
    try { return { ok: true, value: await action(...args as Args) }; } catch (error) { return { ok: false, message: (error as Error).message }; }
  });
}

const isText = (value: unknown, limit: number): value is string => typeof value === 'string' && value.length <= limit;

/** 화면에서 받은 항목은 그대로 믿지 않고 파일을 다시 읽어 확인한다. 사용자가 바꾼 분류만 반영한다. */
async function validateItems(items: unknown): Promise<InputItem[]> {
  if (!Array.isArray(items) || !items.length || items.length > 30) throw new Error(say('검사할 파일을 1개에서 30개까지 넣어 주세요.'));
  return Promise.all((items as InputItem[]).map(async (item) => {
    const fresh = isText(item.path, 4096) ? await inspectPath(item.path) : inspectText(String(item.name ?? '').slice(0, 200), String(item.text ?? ''));
    return { ...fresh, id: String(item.id), kind: fresh.kind !== 'code' && ['plan', 'paper', 'doc'].includes(item.kind) ? item.kind : fresh.kind };
  }));
}

function register() {
  handle('pick', async (kind: 'any' | 'folder' | 'files') => {
    const both = kind === 'any' && process.platform === 'darwin';
    // 지원하지 않는 파일도 고를 수 있게 두고 이유를 알려 준다. 회색으로 막으면 왜 안 되는지 알 수 없다.
    const { filePaths } = await dialog.showOpenDialog(window!, { message: both ? say('검사할 파일이나 폴더를 고르세요') : undefined, properties: [...(both || kind !== 'folder' ? ['openFile' as const] : []), ...(both || kind === 'folder' ? ['openDirectory' as const] : []), 'multiSelections'] });
    return inspectMany(filePaths);
  });
  handle('inspect', (paths: string[]) => { if (!Array.isArray(paths) || paths.length > 30 || !paths.every((p) => isText(p, 4096))) throw new Error(say('한 번에 30개까지 넣을 수 있습니다.')); return inspectMany(paths); });
  handle('inspect-text', (name: string, text: string) => inspectText(name, text));
  handle('commands', async (items: InputItem[]) => detectCommands(await validateItems(items)));
  handle('measure', async (items: InputItem[]) => {
    const { provider, providers } = await settings.view();
    const { model } = providers[provider];
    const past = (await reports.all()).filter((r) => r.ai.model === model && r.ai.size && r.ai.options);
    return { size: await measureItems(await validateItems(items)), history: past.slice(0, 5).map(({ ai }) => ({ size: ai.size!, options: ai.options!, input: ai.inputTokens, cached: ai.cachedTokens ?? 0, output: ai.outputTokens })) };
  });
  handle('start', start);
  handle('cancel', () => { current?.controller.abort(new Error(say('사용자가 검사를 중지했습니다.'))); });
  handle('current', () => current?.progress ?? null);
  handle('reports', () => reports.list());
  handle('report', (id: string) => reports.get(id));
  handle('remove-report', (id: string) => reports.remove(id));
  handle('export', exportReport);
  handle('settings', () => settings.view());
  handle('set-language', (next: unknown) => {
    if (!isLanguage(next)) throw new Error(say('지원하지 않는 언어입니다.'));
    // 검사 도중에 바꾸면 한 리포트에 두 언어가 섞인다.
    if (starting || current?.progress.status === 'running') throw new Error(say('검사가 끝난 뒤에 언어를 바꿔 주세요.'));
    return settings.setLanguage(next);
  });
  handle('save-settings', (change: { provider?: unknown; apiKey?: string; model?: string }) => settings.update({ provider: isProvider(change?.provider) ? change.provider : undefined, apiKey: isText(change?.apiKey, 500) ? change.apiKey : undefined, model: isText(change?.model, 100) ? change.model : undefined }));
  handle('test-key', async () => {
    const { provider, providers } = await settings.view();
    const apiKey = await settings.apiKey(provider);
    if (!apiKey) return { ok: false, message: say('저장된 API 키가 없습니다.'), settings: await settings.view() };
    const options = { apiKey, baseUrl, retryDelay: 1000 };
    try {
      const models = await createClient(provider, { ...options, model: providers[provider].model }).models(AbortSignal.timeout(30_000));
      if (!models.length) throw new Error(say('이 키로 쓸 수 있는 분석 모델이 없습니다.'));
      const { model } = (await settings.update({ provider, models })).providers[provider];
      // 목록에 있어도 결제나 등급 때문에 막힐 수 있어 짧은 요청을 실제로 보내 본다.
      await createClient(provider, { ...options, model }).send('한 단어로만 답하세요.', [{ role: 'user', content: [{ type: 'text', text: '연결 확인' }] }], [], AbortSignal.timeout(60_000));
      return { ok: true, message: say`연결됐습니다. ${model}로 분석할 수 있습니다.`, settings: await settings.view() };
    } catch (error) { return { ok: false, message: (error as Error).message, settings: await settings.view() }; }
  });
  handle('skills', async () => { await ensureUserSkillFolder(userSkills); const [built, user, knowledge] = await Promise.all([loadSkills(path.join(ROOT, 'skills')), loadSkills(userSkills), loadKnowledge(path.join(ROOT, 'skills', 'knowledge'))]); return { built: built.skills.map((s) => say(s.name)), knowledge: knowledge.map((k) => say(k.name)), user: user.skills.map((s) => `${s.name} → ${s.agent}`), errors: user.errors }; });
  handle('open-skills', async () => { await ensureUserSkillFolder(userSkills); const failed = await shell.openPath(userSkills); if (failed) throw new Error(failed); });
}

async function start(request: StartRequest): Promise<string> {
  if (starting || current?.progress.status === 'running') throw new Error(say('이미 검사가 진행 중입니다.'));
  starting = true;
  try {
    const items = await validateItems(request.items);
    const available = await detectCommands(items);
    const allowed = new Set(Array.isArray(request.commandIds) ? request.commandIds : []);
    const { provider, providers } = await settings.view();
    const apiKey = request.useAi ? await settings.apiKey(provider) : '';
    if (request.useAi && !apiKey) throw new Error(say('AI 분석을 쓰려면 설정에서 API 키를 먼저 입력해 주세요.'));
    const { model } = providers[provider];
    const [knowledge, built, user, previous] = await Promise.all([loadKnowledge(path.join(ROOT, 'skills', 'knowledge')), loadSkills(path.join(ROOT, 'skills')), loadSkills(userSkills), previousReport(request.previousId, items)]);
    const controller = new AbortController();
    const clean: StartRequest = { items, focus: String(request.focus ?? '').slice(0, 5000), useAi: Boolean(apiKey), checkDependencies: Boolean(request.checkDependencies), probe: Boolean(apiKey) && request.probe === true, recheck: request.recheck !== false, estimate: typeof request.estimate === 'string' ? request.estimate.slice(0, 100) : undefined, commandIds: [...allowed], localUrl: String(request.localUrl ?? '').slice(0, 500) };
    return await new Promise<string>((resolve, reject) => {
      let last: Progress | undefined;
      const publish = (progress: Progress) => { current = { progress, controller }; window?.webContents.send('progress', progress); resolve(progress.runId); };
      const show = throttle(publish);
      // 화면 갱신을 건너뛰더라도 마지막 상태는 기억해야 끝난 뒤 제목과 기록이 맞는다.
      const emit = (progress: Progress) => { last = progress; show(progress); };
      inspectAll(clean, { client: apiKey ? createClient(provider, { apiKey, model, baseUrl }) : null, skills: built.skills, userSkills: user.skills, knowledge, previous, commands: available.filter((c) => allowed.has(c.id)), createBrowser, renderPages: (file, pages) => renderPdfPages(file, pages, ROOT), emit, signal: controller.signal })
        .then(async (report) => { await reports.save(report); publish({ ...last!, status: 'done', reportId: report.id }); })
        .catch((error: Error) => { if (!last) { reject(error); return; } publish({ ...last, status: controller.signal.aborted ? 'cancelled' : 'failed', error: error.message, title: controller.signal.aborted ? say('검사를 중지했습니다') : say('검사를 끝내지 못했습니다') }); });
    });
  } finally { starting = false; }
}

/** 다시 검사로 고른 리포트. 그 사이에 넣은 자료가 달라졌으면 비교하지 않는다. */
async function previousReport(id: string | undefined, items: InputItem[]): Promise<Report | undefined> {
  if (typeof id !== 'string') return undefined;
  const report = await reports.get(id).catch(() => undefined);
  return report?.projectKey === projectKey(items) ? report : undefined;
}

/** 화면 갱신을 초당 10번 안쪽으로 줄인다. */
function throttle(publish: (progress: Progress) => void) {
  let waiting: Progress | null = null;
  let timer: NodeJS.Timeout | null = null;
  return (progress: Progress) => {
    if (timer) { waiting = progress; return; }
    publish(progress);
    timer = setTimeout(() => { timer = null; if (waiting && current?.progress.status === 'running') publish(waiting); waiting = null; }, 100);
  };
}

async function exportReport(id: string, format: 'pdf' | 'md'): Promise<string | null> {
  const report = await reports.get(id);
  // 리포트의 글은 검사할 때의 언어로 저장돼 있으므로 제목과 표도 그 언어로 맞춘다.
  const written = report.language ?? 'ko';
  const extension = format === 'pdf' ? 'pdf' : 'md';
  const defaultPath = say`${report.projectName.replace(/[\\/:*?"<>|]/g, '_')}_QA리포트_${report.round}차.${extension}`;
  const target = testing && process.env.OCTAPROOF_EXPORT ? path.join(process.env.OCTAPROOF_EXPORT, defaultPath)
    : (await dialog.showSaveDialog(window!, { defaultPath, filters: [{ name: format === 'pdf' ? 'PDF' : 'Markdown', extensions: [extension] }] })).filePath;
  if (!target) return null;
  await writeFile(target, format === 'pdf' ? await renderPdf(inLanguage(written, () => toHtml(report))) : inLanguage(written, () => toMarkdown(report)));
  return target;
}

async function renderPdf(html: string): Promise<Buffer> {
  const directory = await mkdtemp(path.join(tmpdir(), 'octaproof-'));
  const page = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false } });
  try {
    const file = path.join(directory, 'report.html');
    await writeFile(file, html);
    await page.loadFile(file);
    return await page.webContents.printToPDF({ pageSize: 'A4', printBackground: true, margins: { top: 0.7, bottom: 0.7, left: 0.7, right: 0.7 } });
  } finally { page.destroy(); await rm(directory, { recursive: true, force: true }); }
}

void app.whenReady().then(async () => {
  if (process.platform === 'linux') safeStorage.setUsePlainTextEncryption(true);
  Menu.setApplicationMenu(process.platform === 'darwin' ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'fileMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]) : null);
  if (app.isPackaged) await migrateOldData(path.join(app.getPath('appData'), 'QA Agent'), app.getPath('userData')).catch((error: Error) => console.error(say('이전 데이터를 옮기지 못했습니다.'), error.message));
  register();
  await settings.applyLanguage(app.getLocale());
  createWindow();
  app.on('activate', () => { if (!window) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('before-quit', () => { current?.controller.abort(new Error(say('앱을 종료했습니다.'))); });
