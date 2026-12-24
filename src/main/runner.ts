import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import type { InputItem, RunCommand } from '../shared/types.ts';
import { isTest, readProject, type CodeProject } from './intake.ts';
import { say } from '../shared/lang.ts';

const WINDOWS = process.platform === 'win32';
const MAX_OUTPUT = 200_000;
const LOCAL_URL = /https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0):\d+[^\s"'<>]*/;
// eslint-disable-next-line no-control-regex
const ANSI = /\x1b\[[0-9;?]*[A-Za-z]/g;

/** 프로젝트가 스스로 정해 둔 명령만 찾는다. 앱이 새 명령을 만들거나 패키지를 설치하지는 않는다. */
export async function detectCommands(items: InputItem[]): Promise<RunCommand[]> {
  const commands: RunCommand[] = [];
  for (const item of items) {
    if (item.kind !== 'code' || !item.path) continue;
    const project = await readProject(item.path).catch(() => null);
    if (!project) continue;
    const manifests = project.files.filter((f) => /(^|\/)package\.json$/.test(f.path)).slice(0, 4);
    for (const file of manifests) {
      let scripts: Record<string, string> = {};
      try { scripts = (JSON.parse(file.text) as { scripts?: Record<string, string> }).scripts ?? {}; } catch { continue; }
      const directory = path.posix.dirname(file.path);
      const cwd = path.join(project.root, directory);
      const manager = existsSync(path.join(cwd, 'pnpm-lock.yaml')) ? 'pnpm' : existsSync(path.join(cwd, 'yarn.lock')) ? 'yarn' : 'npm';
      const blocked = existsSync(path.join(cwd, 'node_modules')) || existsSync(path.join(project.root, 'node_modules')) ? undefined : say`${manager} install을 먼저 해야 합니다.`;
      const label = directory === '.' ? '' : ` (${directory})`;
      const add = (role: RunCommand['role'], name: string, title: string) => commands.push({ id: `${item.name}:${directory}:${role}`, itemId: item.id, role, label: title + label, command: `${manager} run ${name}`, cwd, blocked });
      if (scripts.test && !/no test specified/.test(scripts.test)) add('test', 'test', say('테스트 실행'));
      const check = ['typecheck', 'type-check', 'build'].find((n) => scripts[n]);
      if (check) add('build', check, check === 'build' ? say('빌드 확인') : say('타입 검사'));
      const serve = ['dev', 'start', 'serve'].find((n) => scripts[n] && !/electron|expo|react-native/.test(scripts[n]));
      if (serve) add('serve', serve, say('프로그램을 켜고 화면 테스트'));
    }
    const test = manifests.length ? undefined : testCommand(project);
    if (test) commands.push({ id: `${item.name}:.:test`, itemId: item.id, role: 'test', label: say('테스트 실행'), command: test, cwd: project.root });
  }
  return commands;
}

/** package.json이 없는 프로젝트에서 그 언어의 표준 테스트 명령을 고른다. */
function testCommand({ files }: CodeProject): string | undefined {
  const has = (name: string) => files.some((f) => f.path === name);
  const python = files.filter((f) => f.path.endsWith('.py') && isTest(f));
  if (python.length) {
    const run = WINDOWS ? 'python' : 'python3';
    const usesPytest = python.some((f) => /\bimport pytest\b|^def test_|^async def test_/m.test(f.text)) || has('pytest.ini') || files.some((f) => f.path === 'conftest.py' || f.path.endsWith('/conftest.py'));
    if (usesPytest || !python.some((f) => /\bunittest\b/.test(f.text))) return `${run} -m pytest -q`;
    const folder = /^(tests?)\//.exec(python.find((f) => /^tests?\//.test(f.path))?.path ?? '')?.[1];
    return `${run} -m unittest discover${folder ? ` -s ${folder}${has(`${folder}/__init__.py`) ? ' -t .' : ''}` : ''}`;
  }
  if (has('go.mod') && files.some((f) => f.path.endsWith('_test.go'))) return 'go test ./...';
  if (has('Cargo.toml') && files.some((f) => f.path.endsWith('.rs') && /#\[test\]/.test(f.text))) return 'cargo test';
  return undefined;
}

let shellPath: Promise<string> | undefined;
/** 맥에서 Finder로 연 앱은 터미널의 PATH를 물려받지 못하므로 셸에서 읽어 온다. */
export function userPath(): Promise<string> {
  if (WINDOWS) return Promise.resolve(process.env.PATH ?? '');
  return shellPath ??= new Promise((resolve) => {
    const fallback = [process.env.PATH, '/opt/homebrew/bin', '/usr/local/bin'].filter(Boolean).join(':');
    execFile(process.env.SHELL || '/bin/zsh', ['-ilc', 'printf "__QA__%s__QA__" "$PATH"'], { timeout: 8000 }, (_, stdout) => resolve(/__QA__(.+)__QA__/.exec(stdout ?? '')?.[1] ?? fallback));
  });
}

async function launch(command: RunCommand): Promise<ChildProcess> {
  const env = { ...process.env, PATH: await userPath(), CI: '1', BROWSER: 'none', FORCE_COLOR: '0' } as NodeJS.ProcessEnv;
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.NODE_OPTIONS;
  return spawn(command.command, { cwd: command.cwd, env, shell: true, detached: !WINDOWS, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
}

export function stopTree(child: ChildProcess): void {
  if (!child.pid || child.exitCode !== null) return;
  if (WINDOWS) { execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], () => undefined); return; }
  const kill = (signal: NodeJS.Signals) => { try { process.kill(-child.pid!, signal); } catch { /* 이미 끝난 프로세스 */ } };
  kill('SIGTERM');
  setTimeout(() => { if (child.exitCode === null) kill('SIGKILL'); }, 3000).unref();
}

export interface CommandResult { code: number | null; output: string; timedOut: boolean }

export async function runCommand(command: RunCommand, signal: AbortSignal, timeout = 300_000): Promise<CommandResult> {
  signal.throwIfAborted();
  const child = await launch(command);
  return new Promise((resolve, reject) => {
    let output = '';
    let timedOut = false;
    const read = (chunk: Buffer) => { output = (output + chunk.toString()).slice(-MAX_OUTPUT); };
    child.stdout!.on('data', read);
    child.stderr!.on('data', read);
    const abort = () => stopTree(child);
    const timer = setTimeout(() => { timedOut = true; stopTree(child); }, timeout);
    signal.addEventListener('abort', abort, { once: true });
    const finish = () => { clearTimeout(timer); signal.removeEventListener('abort', abort); };
    child.once('error', (error) => { finish(); reject(error); });
    child.once('close', (code) => { finish(); if (signal.aborted) reject(signal.reason); else resolve({ code, output: output.replace(ANSI, ''), timedOut }); });
  });
}

export interface Server { url: string; output(): string; stop(): void }

export async function startServer(command: RunCommand, signal: AbortSignal, timeout = 60_000): Promise<Server> {
  signal.throwIfAborted();
  const child = await launch(command);
  let output = '';
  return new Promise((resolve, reject) => {
    let settled = false;
    const settle = (action: () => void) => { if (settled) return; settled = true; clearTimeout(timer); action(); };
    const fail = (message: string) => settle(() => { stopTree(child); reject(new ServerError(message, output.replace(ANSI, '').slice(-3000))); });
    const timer = setTimeout(() => fail(say('1분 안에 접속 주소가 나오지 않았습니다.')), timeout);
    const read = (chunk: Buffer) => {
      output = (output + chunk.toString()).slice(-MAX_OUTPUT);
      const plain = output.replace(ANSI, '');
      const url = LOCAL_URL.exec(plain)?.[0] ?? portUrl(plain);
      if (url) settle(() => resolve({ url: url.replace('0.0.0.0', 'localhost'), output: () => output.replace(ANSI, ''), stop: () => stopTree(child) }));
    };
    child.stdout!.on('data', read);
    child.stderr!.on('data', read);
    child.once('error', (error) => fail(error.message));
    child.once('close', (code) => fail(say`프로그램이 바로 종료됐습니다. (종료 코드 ${code})`));
    signal.addEventListener('abort', () => { stopTree(child); settle(() => reject(signal.reason)); }, { once: true });
  });
}

const portUrl = (output: string) => { const port = /(?:port|포트)\D{0,12}(\d{4,5})\b/i.exec(output)?.[1]; return port ? `http://localhost:${port}` : undefined; };

export class ServerError extends Error { constructor(message: string, readonly output: string) { super(message); } }

export function localUrl(value: string): string | null {
  if (!value.trim()) return null;
  let url: URL;
  try { url = new URL(/^https?:\/\//.test(value.trim()) ? value.trim() : `http://${value.trim()}`); } catch { throw new Error(say('실행 중인 주소를 다시 확인해 주세요. 예: http://localhost:3000')); }
  if (!isLocal(url.href)) throw new Error(say('내 컴퓨터에서 실행 중인 주소(localhost)만 테스트할 수 있습니다.'));
  return url.href;
}
export function isLocal(value: string): boolean {
  try { const url = new URL(value); return /^https?:$/.test(url.protocol) && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname); } catch { return false; }
}
