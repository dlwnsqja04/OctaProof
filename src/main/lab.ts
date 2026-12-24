import { say } from '../shared/lang.ts';
import { execFile, spawn } from 'node:child_process';
import { constants, existsSync } from 'node:fs';
import { cp, lstat, mkdir, mkdtemp, readdir, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import type { ProbeRun } from '../shared/types.ts';
import { redact } from './analyzers/code.ts';
import { isEnvFile, isSource, isTest, type CodeProject } from './intake.ts';
import { stopTree, userPath } from './runner.ts';

export type LabLanguage = ProbeRun['language'];
export interface Lab {
  languages: LabLanguage[];
  /** 임시 폴더 밖에 쓰지 못하게 막지 못한 언어 */
  unguarded: LabLanguage[];
  runs: ProbeRun[];
  /** 확인용 코드를 새 복사본에서 실행하고 에이전트가 읽을 글을 돌려준다. */
  run(language: string, code: string): Promise<{ output: string; ok: boolean }>;
  close(): Promise<void>;
}
/** 실행할 수 없는 이유를 사용자에게 그대로 보여 준다. */
export class LabError extends Error {}

const WINDOWS = process.platform === 'win32';
const RUN_TIMEOUT = 20_000;
const MAX_RUNS = 40;
const MAX_OUTPUT = 12_000;
const MAX_COPY_BYTES = 200 * 1024 * 1024;
const MAX_COPY_FILES = 20_000;
const MIN_NODE = [22, 15];
const EXTENSIONS: Record<LabLanguage, RegExp> = { python: /\.py$/, javascript: /\.(m|c)?(js|ts)$/ };
/** 실행에 필요 없거나 다시 만들 수 있는 폴더. node_modules는 크므로 복사하지 않고 잇는다. */
const SKIPPED = new Set(['node_modules', '.git', 'venv', '.venv', '__pycache__', '.idea', '.vscode', '.gradle', '.cache', '.turbo', '.next', '.nuxt', 'coverage', 'target', 'Pods', '.dart_tool', 'release']);
const PRIVATE_FILE = /\.(pem|key|p12|pfx|keystore|jks)$|^id_(rsa|ed25519|ecdsa)|^\.(npmrc|netrc|pypirc)$/i;

/** 확장자를 뺀 import와 "@/" 별칭을 번들러처럼 찾아 준다. */
const NODE_HOOK = `import { registerHooks } from 'node:module';
import { existsSync, statSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
const ENDS = ['', '.ts', '.mts', '.js', '.mjs', '.cjs', '.json', '/index.ts', '/index.js'];
const find = (base) => { for (const end of ENDS) if (existsSync(base + end) && statSync(base + end).isFile()) return base + end; const ts = base.replace(/\\.(m?)js$/, '.$1ts'); return ts !== base && existsSync(ts) ? ts : undefined; };
registerHooks({ resolve(name, context, next) {
  let base;
  if (/^\\.\\.?(\\/|$)/.test(name) && context.parentURL?.startsWith('file:')) base = path.resolve(path.dirname(fileURLToPath(context.parentURL)), name);
  else if (name.startsWith('@/')) base = [path.resolve('src', name.slice(2)), path.resolve(name.slice(2))].find(find);
  const file = base && find(base);
  return next(file ? pathToFileURL(file).href : name, context);
} });
`;

interface Runtime { command: string; args(script: string, allowed: string[]): string[]; script: string }
interface Options { runTimeout?: number; path?: string }

const versionOf = (command: string, args: string[], PATH: string) => new Promise<string>((resolve) => { execFile(command, args, { timeout: 10_000, env: { ...process.env, PATH }, windowsHide: true }, (error, stdout) => resolve(error ? '' : stdout.trim())); });

async function findRuntime(language: LabLanguage, projects: CodeProject[], PATH: string, hook: string): Promise<Runtime | string> {
  if (language === 'javascript') {
    const [version, command] = (await versionOf('node', ['-p', 'process.versions.node + "\\n" + process.execPath'], PATH)).split(/\r?\n/);
    if (!command) return say('Node.js가 설치되어 있지 않습니다.');
    const [major, minor] = version.split('.').map(Number);
    if (major < MIN_NODE[0] || (major === MIN_NODE[0] && minor < MIN_NODE[1])) return say`Node.js ${MIN_NODE.join('.')} 이상이 필요합니다. 지금은 ${version}입니다.`;
    const help = await versionOf(command, ['--help'], PATH);
    const typed = help.includes('--experimental-transform-types') ? ['--experimental-transform-types'] : [];
    return { command, script: '_octaproof_probe.mjs', args: (script, allowed) => ['--no-warnings', '--max-old-space-size=1024', ...typed, '--permission', '--allow-fs-read=*', ...allowed.map((a) => `--allow-fs-write=${a}`), '--import', hook, script] };
  }
  const own = projects.flatMap((p) => ['.venv', 'venv'].map((v) => path.join(p.root, v, WINDOWS ? 'Scripts/python.exe' : 'bin/python'))).find((f) => existsSync(f));
  const names = own ? [own] : WINDOWS ? ['python', 'py'] : ['python3', 'python'];
  for (const name of names) {
    // 맥의 /usr/bin/python3는 개발 도구가 없으면 설치 창을 띄운다.
    if (process.platform === 'darwin' && !own) {
      const found = PATH.split(':').map((d) => path.join(d, name)).find((f) => existsSync(f));
      if (!found || (found.startsWith('/usr/bin/') && !await versionOf('/usr/bin/xcode-select', ['-p'], PATH))) continue;
    }
    const command = await versionOf(name, ['-c', 'import sys; print(sys.executable if sys.version_info[0] == 3 else "")'], PATH);
    if (command) return { command: own ?? command, script: '_octaproof_probe.py', args: (script) => ['-B', script] };
  }
  return say('Python 3이 설치되어 있지 않습니다.');
}

/** 맥에서 인터넷과 임시 폴더 밖의 쓰기를 막고, 열쇠가 있는 폴더를 읽지 못하게 한다. */
export function macProfile(allowed: string[], home: string): string {
  const quote = (p: string) => JSON.stringify(p);
  const secret = ['.ssh', '.aws', '.gnupg', '.config/gcloud', 'Library/Keychains', 'Library/Application Support/OctaProof'].map((p) => `(subpath ${quote(path.join(home, p))})`);
  const files = ['.octaproof-test-key', '.netrc', '.npmrc', '.pypirc'].map((p) => `(literal ${quote(path.join(home, p))})`);
  return ['(version 1)', '(allow default)', '(deny network*)', '(deny file-write*)', `(allow file-write* ${allowed.map((p) => `(subpath ${quote(p)})`).join(' ')} (literal "/dev/null"))`, `(deny file-read* ${[...secret, ...files].join(' ')})`].join('\n');
}

async function copyProject(from: string, to: string): Promise<void> {
  let bytes = 0;
  let files = 0;
  await cp(from, to, { recursive: true, mode: constants.COPYFILE_FICLONE, filter: async (source) => {
    const name = path.basename(source);
    const stat = await lstat(source);
    // 링크를 따라가면 고른 폴더 밖의 파일까지 복사된다.
    if (stat.isSymbolicLink()) return false;
    if (stat.isDirectory()) return source === from || !SKIPPED.has(name);
    if (!stat.isFile() || isEnvFile(name) || PRIVATE_FILE.test(name)) return false;
    bytes += stat.size;
    if (++files > MAX_COPY_FILES || bytes > MAX_COPY_BYTES) throw new LabError(say('프로젝트가 커서 임시 복사본을 만들지 않았습니다.'));
    return true;
  } });
}

async function linkPackages(from: string, to: string): Promise<void> {
  const folders = ['', ...(await readdir(from, { withFileTypes: true })).filter((e) => e.isDirectory() && !SKIPPED.has(e.name)).map((e) => e.name)];
  for (const folder of folders) {
    const source = path.join(from, folder, 'node_modules');
    if (existsSync(source) && existsSync(path.join(to, folder))) await symlink(source, path.join(to, folder, 'node_modules'), 'junction');
  }
}

/** 실행할 준비를 한다. 원본은 읽기만 하고, 확인용 코드는 매번 새 임시 복사본에서 돈다. */
export async function openLab(parts: { name: string; project: CodeProject }[], signal: AbortSignal, options: Options = {}): Promise<Lab> {
  const projects = parts.map((p) => p.project);
  const sources = projects.flatMap((p) => p.files.filter((f) => isSource(f) && !isTest(f)));
  const wanted = (Object.keys(EXTENSIONS) as LabLanguage[]).filter((l) => sources.some((f) => EXTENSIONS[l].test(f.path)));
  if (!wanted.length) throw new LabError(say('실제 실행은 Python과 JavaScript·TypeScript 코드만 지원합니다.'));
  const stems = new Set(sources.map((f) => { const parsed = path.posix.parse(f.path); return ['index', '__init__', 'main'].includes(parsed.name) && parsed.dir ? path.posix.basename(parsed.dir) : parsed.name; }));

  const base = await realpath(await mkdtemp(path.join(tmpdir(), 'octaproof-lab-')));
  const close = () => rm(base, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined);
  try {
    const clean = path.join(base, 'clean');
    const home = path.join(base, 'home');
    const work = path.join(base, 'runs');
    const hook = path.join(base, 'hook.mjs');
    await Promise.all([mkdir(home), mkdir(work), mkdir(path.join(base, 'outside')), writeFile(hook, NODE_HOOK)]);
    await mkdir(clean);
    const folderOf = (part: { name: string }) => parts.length > 1 ? part.name : '';
    for (const part of parts) {
      const to = path.join(clean, folderOf(part));
      await mkdir(to, { recursive: true });
      if (part.project.single) await writeFile(path.join(to, part.project.files[0].path), part.project.files[0].text);
      else await copyProject(part.project.root, to);
    }
    const PATH = options.path ?? await userPath();
    const env: NodeJS.ProcessEnv = { PATH, HOME: home, USERPROFILE: home, TMPDIR: home, TEMP: home, TMP: home, LANG: 'en_US.UTF-8', PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1', PYTHONDONTWRITEBYTECODE: '1', NO_COLOR: '1', CI: '1', ...(WINDOWS && { SystemRoot: process.env.SystemRoot, PATHEXT: process.env.PATHEXT }) };
    const profile = path.join(base, 'guard.sb');
    await writeFile(profile, macProfile([work, home], homedir()));
    let sandbox = process.platform === 'darwin' && existsSync('/usr/bin/sandbox-exec');
    const runtimes = new Map<LabLanguage, Runtime>();
    const problems: string[] = [];

    let count = 0;
    const start = async (runtime: Runtime, code: string) => {
      const root = path.join(work, String(++count));
      await cp(clean, root, { recursive: true, mode: constants.COPYFILE_FICLONE });
      if (runtime.script.endsWith('.mjs')) for (const part of parts) if (!part.project.single) await linkPackages(part.project.root, path.join(root, folderOf(part)));
      const script = path.join(root, runtime.script);
      await writeFile(script, code);
      const args = runtime.args(script, [WINDOWS ? `${work}\\*` : `${work}/*`, WINDOWS ? `${home}\\*` : `${home}/*`]);
      const [command, list] = sandbox ? ['/usr/bin/sandbox-exec', ['-f', profile, runtime.command, ...args]] as const : [runtime.command, args] as const;
      const folders = [root, path.join(root, 'src')].filter((f) => existsSync(f));
      try { return await capture(command, list, root, { ...env, PYTHONPATH: folders.join(path.delimiter) }, signal, options.runTimeout ?? RUN_TIMEOUT); }
      finally { await rm(root, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined); }
    };

    /** 막혔는지 짐작하지 않고, 임시 폴더 밖에 직접 써 보게 해 확인한다. */
    const unguarded: LabLanguage[] = [];
    const check = async (language: LabLanguage, runtime: Runtime) => {
      const target = JSON.stringify(path.join(base, 'outside', language));
      return start(runtime, language === 'python' ? `try:\n    open(${target}, 'w').close(); print('ready open')\nexcept OSError:\n    print('ready closed')\n` : `import fs from 'node:fs';\ntry { fs.writeFileSync(${target}, ''); console.log('ready open'); } catch { console.log('ready closed'); }\n`);
    };
    for (const language of wanted) {
      const runtime = await findRuntime(language, projects, PATH, hook);
      if (typeof runtime === 'string') { problems.push(runtime); continue; }
      let result = await check(language, runtime);
      if (sandbox && !result.output.includes('ready')) { sandbox = false; result = await check(language, runtime); }
      if (!result.output.includes('ready')) { problems.push(say`확인용 코드를 시작하지 못했습니다. (${redact(result.output).slice(-300)})`); continue; }
      runtimes.set(language, runtime);
      if (result.output.includes('ready open')) unguarded.push(language);
    }
    if (!runtimes.size) throw new LabError(problems.join(' '));

    const runs: ProbeRun[] = [];
    let used = 0;
    return {
      languages: [...runtimes.keys()], unguarded, runs, close,
      async run(language, code) {
        const runtime = runtimes.get(language as LabLanguage);
        if (!runtime) return { ok: false, output: `language는 ${[...runtimes.keys()].join(', ')} 중 하나여야 합니다.` };
        if (![...stems].some((stem) => code.includes(stem))) return { ok: false, output: '실행하지 않았습니다. 프로젝트의 코드를 불러오지 않는 코드입니다. 규칙을 새로 구현하지 말고 프로젝트의 함수를 import해 부르세요.' };
        if (++used > MAX_RUNS) return { ok: false, output: '실행할 수 있는 횟수를 다 썼습니다. 지금까지의 결과로 제출하세요.' };
        const result = await start(runtime, code);
        // 임시 폴더의 긴 경로는 읽는 데 방해만 된다.
        const output = redact(result.output).replaceAll(/\S*octaproof-lab-[^\s/\\]+[/\\]runs[/\\]\d+[/\\]/g, '').trim();
        const note = result.timedOut ? say`\n[${(options.runTimeout ?? RUN_TIMEOUT) / 1000}초가 지나 멈췄습니다]` : result.code ? say`\n[종료 코드 ${result.code}]` : '';
        const shown = `${output.length > MAX_OUTPUT ? say`${output.slice(0, MAX_OUTPUT)}\n[뒤는 생략했습니다]` : output || say('[출력 없음]')}${note}`;
        runs.push({ language: language as LabLanguage, code: redact(code), output: shown });
        return { ok: true, output: shown };
      },
    };
  } catch (error) { await close(); throw error; }
}

function capture(command: string, args: readonly string[], cwd: string, env: NodeJS.ProcessEnv, signal: AbortSignal, timeout: number): Promise<{ code: number | null; output: string; timedOut: boolean }> {
  signal.throwIfAborted();
  const child = spawn(command, args, { cwd, env, detached: !WINDOWS, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  return new Promise((resolve, reject) => {
    let output = '';
    let timedOut = false;
    const read = (chunk: Buffer) => {
      if (output.length < MAX_OUTPUT * 4) output += chunk.toString();
      else stopTree(child);
    };
    child.stdout.on('data', read);
    child.stderr.on('data', read);
    const abort = () => stopTree(child);
    const timer = setTimeout(() => { timedOut = true; stopTree(child); }, timeout);
    signal.addEventListener('abort', abort, { once: true });
    const finish = () => { clearTimeout(timer); signal.removeEventListener('abort', abort); };
    child.once('error', (error) => { finish(); resolve({ code: 1, output: error.message, timedOut }); });
    child.once('close', (code) => { finish(); if (signal.aborted) reject(signal.reason); else resolve({ code, output, timedOut }); });
  });
}
