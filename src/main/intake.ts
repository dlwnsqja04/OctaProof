import { createHash, randomUUID } from 'node:crypto';
import { lstat, readdir, readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { decode, DOC_EXTENSIONS, extractText } from './docs.ts';
import type { InputItem, ItemKind, Picked } from '../shared/types.ts';
import { locale, say } from '../shared/lang.ts';

export interface CodeFile { path: string; text: string; lines: string[] }
export interface CodeProject { root: string; files: CodeFile[]; assets: { path: string; size: number }[]; skipped: number;
  /** 폴더가 아니라 파일 하나만 넣음. 나머지 프로젝트가 어떤지 알 수 없다. */
  single?: boolean }

const IGNORED = new Set(['node_modules', '.git', 'dist', 'build', 'out', '.next', '.nuxt', 'coverage', 'vendor', 'target', 'venv', '.venv',
  '__pycache__', '.idea', '.vscode', '.gradle', 'Pods', '.cache', '.turbo', 'bin', 'obj', '.dart_tool', 'release']);
export const CODE_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.vue', '.svelte', '.py', '.java', '.kt', '.go', '.rs', '.rb',
  '.php', '.cs', '.c', '.h', '.cpp', '.hpp', '.swift', '.dart', '.sql', '.html', '.css', '.scss',
  '.ipynb', '.sh', '.ps1', '.cc', '.cxx', '.hh', '.ino', '.scala', '.lua', '.r', '.astro']);
/** 배포, 권한, 연결 정보처럼 코드만 봐서는 알 수 없는 문제가 들어 있는 설정 파일 */
const CONFIG_EXTENSIONS = new Set(['.yml', '.yaml', '.properties', '.ini', '.cfg', '.toml', '.rules']);
const CONFIG_NAMES = new Set(['package.json', 'package-lock.json', 'yarn.lock', 'pnpm-lock.yaml', 'requirements.txt', 'pyproject.toml', 'poetry.lock', 'uv.lock',
  'Pipfile', 'Pipfile.lock', 'pom.xml', 'build.gradle', 'build.gradle.kts', 'go.mod', 'go.sum', 'Cargo.toml', 'Cargo.lock', '.gitignore', 'Dockerfile', 'tsconfig.json',
  'Makefile', 'CMakeLists.txt', 'AndroidManifest.xml', 'web.xml', 'vercel.json', 'firebase.json', 'tauri.conf.json']);
const ASSET_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.mp4', '.svg']);
/** 이름에 lock이 들어간 코드(clock.py, block.ts)와 구분하려고 패키지 잠금 파일의 이름을 정확히 본다. */
const LOCKS = /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|go\.sum|[^/]+\.lock)$/;
const MAX_FILES = 3000;
const MAX_FILE_BYTES = 512 * 1024;
/** 노트북은 실행 결과 그림이 함께 저장돼 크다. 코드만 꺼내 쓴다. */
const MAX_NOTEBOOK_BYTES = 30 * 1024 * 1024;
/** 이보다 큰 설정 파일은 대부분 자료 파일이다. */
const MAX_CONFIG_BYTES = 100 * 1024;
const MAX_LOCK_BYTES = 20 * 1024 * 1024;

export const isEnvFile = (name: string) => /^\.env(\.|$)/.test(path.basename(name)) && !/example|sample|template/i.test(name);

export const isLockFile = (name: string) => LOCKS.test(name);

export const isConfig = (name: string) => CONFIG_EXTENSIONS.has(path.extname(name).toLowerCase()) && !LOCKS.test(name);

/** 주피터 노트북에서 실행 결과를 빼고 코드와 설명만 꺼낸다. */
export function notebookText(json: string): string {
  const { cells } = JSON.parse(json) as { cells?: { cell_type: string; source: string | string[] }[] };
  if (!Array.isArray(cells)) throw new Error(say('노트북 형식이 아닙니다.'));
  return cells.map((cell, i) => {
    const source = Array.isArray(cell.source) ? cell.source.join('') : String(cell.source ?? '');
    return `# %% [${i + 1}번째 셀 · ${cell.cell_type === 'code' ? '코드' : '설명'}]\n${cell.cell_type === 'code' ? source : source.replace(/^/gm, '# ')}`;
  }).join('\n\n');
}

const toText = (name: string, bytes: Buffer) => { const text = decode(bytes); return name.toLowerCase().endsWith('.ipynb') ? notebookText(text) : text; };

function sizeLimit(name: string): number {
  if (LOCKS.test(name)) return MAX_LOCK_BYTES;
  if (name.toLowerCase().endsWith('.ipynb')) return MAX_NOTEBOOK_BYTES;
  return isConfig(name) ? MAX_CONFIG_BYTES : MAX_FILE_BYTES;
}

export async function readProject(target: string): Promise<CodeProject> {
  const stat = await lstat(target);
  if (stat.isFile()) {
    let text: string;
    try { text = toText(target, await readFile(target)); } catch { throw new Error(say`"${path.basename(target)}"을(를) 읽지 못했습니다. 파일이 손상됐을 수 있습니다.`); }
    return { root: path.dirname(target), files: [{ path: path.basename(target), text, lines: text.split(/\r?\n/) }], assets: [], skipped: 0, single: true };
  }
  const root = await realpath(target);
  const project: CodeProject = { root, files: [], assets: [], skipped: 0 };
  const queue = [''];
  while (queue.length) {
    const directory = queue.shift()!;
    const entries = await readdir(path.join(root, directory), { withFileTypes: true }).catch(() => []);
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const relative = directory ? `${directory}/${entry.name}` : entry.name;
      // 심볼릭 링크는 따라가지 않는다. 선택한 폴더 밖의 파일을 읽지 않기 위해서다.
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) { if (!IGNORED.has(entry.name)) queue.push(relative); continue; }
      if (!entry.isFile()) continue;
      const extension = path.extname(entry.name).toLowerCase();
      const absolute = path.join(root, relative);
      if (ASSET_EXTENSIONS.has(extension)) { project.assets.push({ path: relative, size: (await lstat(absolute)).size }); continue; }
      if (isEnvFile(entry.name)) { project.files.push({ path: relative, text: '', lines: [] }); continue; }
      if (!CODE_EXTENSIONS.has(extension) && !CONFIG_NAMES.has(entry.name) && !CONFIG_EXTENSIONS.has(extension) && extension !== '.md') continue;
      const { size } = await lstat(absolute);
      if (project.files.length >= MAX_FILES || size > sizeLimit(relative)) { project.skipped++; continue; }
      const text = await readFile(absolute).then((bytes) => toText(relative, bytes)).catch(() => null);
      if (text === null || text.includes('\0')) { project.skipped++; continue; }
      project.files.push({ path: relative, text, lines: text.split(/\r?\n/) });
    }
  }
  return project;
}

/** 에이전트가 읽을 글자 수. 요금을 예상할 때 쓴다. */
export const sizeOf = ({ files }: CodeProject) => files.reduce((n, f) => n + (isEnvFile(f.path) || isLockFile(f.path) ? 0 : f.text.length), 0);
export async function measureItems(items: InputItem[]): Promise<number> {
  const sizes = await Promise.all(items.map(async (item) => item.text !== undefined ? item.text.length : item.kind === 'code' ? sizeOf(await readProject(item.path!)) : (await extractText(item.path!)).text.length));
  return sizes.reduce((a, b) => a + b, 0);
}

export const isSource = (file: CodeFile) => CODE_EXTENSIONS.has(path.extname(file.path).toLowerCase()) && !/\.min\.|\.d\.ts$|\.bundle\./.test(file.path);
export const isTest = (file: { path: string }) => /(^|\/)(tests?|__tests__|spec|e2e)\//i.test(file.path) || /(\.|_)(test|spec)\.\w+$|(^|\/)test_[^/]+\.py$|Tests?\.(java|kt|cs)$/.test(file.path);

const PLAN_NAME = /기획|요구사항|명세|제안|설계|spec|prd|proposal|requirement|(^|[^a-z])plan([^a-z]|$)/i;
const PLAN_BODY = /요구\s?사항|기능 명세|사용자 스토리|user stor|추진 (일정|배경)|제안 (배경|내용)|기대 효과|acceptance criteria|(functional|product) requirements/i;
const PAPER_NAME = /논문|paper|thesis/i;
const isPaper = (name: string, text: string) => (/\babstract\b|초\s?록/i.test(text) && /(^|\n)\s*(references|참고\s?문헌)/i.test(text)) || (PAPER_NAME.test(name) && /references|참고\s?문헌/i.test(text));
export const classifyDocument = (name: string, text: string): ItemKind => isPaper(name, text) ? 'paper' : PLAN_NAME.test(name) || PLAN_BODY.test(text.slice(0, 20000)) ? 'plan' : 'doc';

const documentInfo = (text: string, pages?: number) => say`${pages ? say`${pages}쪽 · ` : ''}${text.replace(/\s/g, '').length.toLocaleString(locale())}자`;

export async function inspectMany(paths: string[]): Promise<Picked> {
  const results = await Promise.allSettled(paths.map(inspectPath));
  return {
    items: results.flatMap((r) => r.status === 'fulfilled' ? [r.value] : []),
    errors: results.flatMap((r) => r.status === 'rejected' ? [(r.reason as Error).message] : []),
  };
}

export async function inspectPath(target: string): Promise<InputItem> {
  const name = path.basename(target);
  const stat = await lstat(target).catch(() => { throw new Error(say`"${name}"을(를) 찾을 수 없습니다.`); });
  if (stat.isDirectory()) {
    if (path.resolve(target) === path.parse(path.resolve(target)).root) throw new Error(say('드라이브 전체는 검사할 수 없습니다. 프로젝트 폴더를 선택해 주세요.'));
    const project = await readProject(target);
    const count = project.files.filter(isSource).length;
    if (!count) throw new Error(say`"${name}" 폴더에서 코드 파일을 찾지 못했습니다. 문서는 파일로 넣어 주세요.`);
    return { id: randomUUID(), name, kind: 'code', path: target, info: say`${stack(project)} · 코드 파일 ${count}개` };
  }
  if (!stat.isFile()) throw new Error(say`"${name}"은(는) 읽을 수 없는 항목입니다.`);
  const extension = path.extname(name).toLowerCase();
  if (CODE_EXTENSIONS.has(extension)) return { id: randomUUID(), name, kind: 'code', path: target, info: say('코드 파일 1개') };
  if (extension === '.hwp') throw new Error(say`"${name}"은(는) 예전 한글 형식이라 읽을 수 없습니다. 한글에서 HWPX나 PDF로 저장해 넣어 주세요.`);
  if (extension === '.zip') throw new Error(say`"${name}"은(는) 압축 파일입니다. 압축을 푼 폴더를 넣어 주세요.`);
  if (!DOC_EXTENSIONS.has(extension)) throw new Error(say`"${name}"은(는) 지원하지 않는 형식입니다. 코드 폴더나 PDF, DOCX, PPTX, HWPX, MD, TXT를 넣어 주세요.`);
  const { text, pages } = await extractText(target);
  if (text.trim().length < 20) throw new Error(say`"${name}"에서 글자를 읽지 못했습니다. 스캔한 이미지 문서일 수 있습니다.`);
  return { id: randomUUID(), name, kind: classifyDocument(name, text), path: target, info: documentInfo(text, pages) };
}

export function inspectText(name: string, text: string): InputItem {
  const body = text.trim();
  if (body.length < 20) throw new Error(say('검사하려면 20자 이상 입력해 주세요.'));
  if (body.length > 500_000) throw new Error(say('붙여넣은 글이 너무 깁니다. 파일로 넣어 주세요.'));
  const title = name.trim() || say('붙여넣은 글');
  return { id: randomUUID(), name: title, kind: classifyDocument(title, body), text: body, info: documentInfo(body) };
}

function stack(project: CodeProject): string {
  const manifest = project.files.find((f) => f.path === 'package.json') ?? project.files.find((f) => f.path.endsWith('/package.json'));
  const found: string[] = [];
  if (manifest) {
    for (const [pattern, label] of [[/"next"/, 'Next.js'], [/"react"/, 'React'], [/"vue"/, 'Vue'], [/"express"/, 'Express'], [/"@nestjs\/core"/, 'NestJS'], [/"electron"/, 'Electron']] as const) if (pattern.test(manifest.text)) found.push(label);
    if (!found.length) found.push('Node.js');
  }
  if (project.files.some((f) => /pom\.xml|build\.gradle/.test(f.path))) found.push(project.files.some((f) => /springframework/.test(f.text.slice(0, 20000))) ? 'Spring' : 'Java');
  if (project.files.some((f) => f.path.endsWith('.py'))) found.push('Python');
  if (!found.length) found.push(path.extname(project.files.find(isSource)?.path ?? '').slice(1).toUpperCase() || say('코드'));
  return found.slice(0, 3).join(', ');
}

export const projectKey = (items: InputItem[]) => createHash('sha256').update(items.map((i) => i.path ?? `text:${i.name}`).sort().join('\n')).digest('hex').slice(0, 16);
