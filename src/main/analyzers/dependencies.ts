import path from 'node:path';
import { makeFinding } from '../../shared/scoring.ts';
import type { Finding, Location } from '../../shared/types.ts';
import { isLockFile, type CodeFile, type CodeProject } from '../intake.ts';
import { say } from '../../shared/lang.ts';

export interface Package { ecosystem: 'npm' | 'PyPI'; name: string; version: string; file: string }
interface Manifest { dependencies?: Record<string, string>; devDependencies?: Record<string, string>; scripts?: Record<string, string>; workspaces?: unknown }

const MANIFESTS = /(^|\/)(package\.json|requirements\.txt|pyproject\.toml|Pipfile|pom\.xml|build\.gradle(\.kts)?|go\.mod|Cargo\.toml)$/;
const lineOf = (file: CodeFile, name: string) => { const i = file.lines.findIndex((l) => l.includes(`"${name}"`) || l.trim().toLowerCase().startsWith(name.toLowerCase())); return i < 0 ? undefined : i + 1; };
/** 코드에서 직접 불러오지 않아도 정상인 패키지. */
const IMPLICIT = /^(@types\/|eslint|prettier|typescript$|postcss|autoprefixer|tailwindcss|vite|webpack|babel|@babel|jest|vitest|nodemon|concurrently|husky|lint-staged|sass$|react-dom$|react-scripts$|ts-node|tsx$|cross-env|rimraf|electron|prisma$|@prisma|@vitejs|@electron|mysql2?$|pg$|sqlite3$|tslib$|reflect-metadata$|esbuild)/;

export function analyzeDependencies(project: CodeProject): { evaluated: boolean; findings: Finding[]; packages: Package[]; strengths: { title: string; where: string }[]; notes: string[] } {
  const manifests = project.files.filter((f) => MANIFESTS.test(f.path));
  const findings: Finding[] = [];
  const packages: Package[] = [];
  const notes: string[] = [];
  const strengths: { title: string; where: string }[] = [];
  const has = (directory: string, names: string[]) => {
    for (let dir = directory; ; dir = path.posix.dirname(dir)) {
      const lock = project.files.find((f) => names.includes(path.posix.relative(dir, f.path)));
      if (lock) return lock;
      if (dir === '.') return undefined;
    }
  };
  const missing: Location[] = [];
  const loose: Location[] = [];
  const unused: { name: string; where: Location }[] = [];
  for (const file of manifests) {
    const directory = path.posix.dirname(file.path);
    const base = path.posix.basename(file.path);
    if (base === 'package.json') {
      let manifest: Manifest;
      try { manifest = JSON.parse(file.text) as Manifest; } catch { notes.push(say`${file.path} 형식이 잘못되어 의존성을 읽지 못했습니다.`); continue; }
      const all = { ...manifest.dependencies, ...manifest.devDependencies };
      if (!Object.keys(all).length) continue;
      const lock = has(directory, ['package-lock.json', 'yarn.lock', 'pnpm-lock.yaml']);
      if (!lock) missing.push({ file: file.path });
      for (const [name, version] of Object.entries(all)) {
        if (typeof version !== 'string') continue;
        if (/^(\*|latest|next|x|>=?.*|)$/.test(version.trim())) loose.push({ file: file.path, line: lineOf(file, name) });
        const locked = lock ? lockedVersion(lock, name) : undefined;
        const exact = locked ?? /^\d+\.\d+\.\d+[\w.-]*$/.exec(version)?.[0];
        if (exact) packages.push({ ecosystem: 'npm', name, version: exact, file: file.path });
      }
      const scope = project.files.filter((f) => f !== file && (directory === '.' || f.path.startsWith(`${directory}/`)) && !isLockFile(f.path) && !f.path.endsWith('.md')).map((f) => f.text).join('\n') + JSON.stringify(manifest.scripts ?? {});
      for (const name of Object.keys(manifest.dependencies ?? {})) if (!IMPLICIT.test(name) && !scope.includes(name)) unused.push({ name, where: { file: file.path, line: lineOf(file, name) } });
    } else if (base === 'requirements.txt') {
      file.lines.forEach((raw, index) => {
        const line = raw.split('#')[0].trim();
        const match = /^([A-Za-z0-9_.-]+)(\[[^\]]*\])?\s*(==\s*([\w.]+))?/.exec(line);
        if (!match || line.startsWith('-') || /^(git\+|https?:)/.test(line)) return;
        if (match[4]) packages.push({ ecosystem: 'PyPI', name: match[1], version: match[4], file: file.path });
        else loose.push({ file: file.path, line: index + 1 });
      });
    } else if (base === 'pyproject.toml' && declaresPython(file.text) && !has(directory, ['poetry.lock', 'uv.lock', 'pdm.lock'])) missing.push({ file: file.path });
    else if (base === 'Pipfile' && !has(directory, ['Pipfile.lock'])) missing.push({ file: file.path });
    else if (base === 'go.mod' && /require/.test(file.text) && !has(directory, ['go.sum'])) missing.push({ file: file.path });
    else if (base === 'Cargo.toml' && /\[dependencies\]/.test(file.text) && !has(directory, ['Cargo.lock'])) missing.push({ file: file.path });
  }
  const undeclared = manifests.length || project.single ? [] : externalImports(project);
  if (undeclared.length) findings.push(makeFinding({ rule: 'no-manifest', criterion: 'dependencies', severity: 'critical', title: say('필요한 패키지 목록이 없음'), where: undeclared.slice(0, 8).map((u) => u.where), count: 1, how: 'tool', evidence: say`코드에서 쓰는 외부 패키지: ${undeclared.slice(0, 12).map((u) => u.name).join(', ')}`, why: say('다른 컴퓨터에서 무엇을 설치해야 하는지 알 수 없고, 알려진 취약점도 확인할 수 없습니다.'), fix: say('Python이면 requirements.txt나 pyproject.toml에, Node라면 package.json에 패키지와 버전을 적습니다.') }));
  if (missing.length) findings.push(makeFinding({ rule: 'no-lock', criterion: 'dependencies', severity: 'critical', title: say('잠금 파일이 없음'), where: missing, how: 'tool', why: say('설치할 때마다 다른 버전이 들어와 다른 컴퓨터에서 다르게 동작할 수 있습니다.'), fix: say('잠금 파일(package-lock.json 등)을 만들어 함께 보관합니다.') }));
  if (loose.length) findings.push(makeFinding({ rule: 'loose-version', criterion: 'dependencies', severity: 'major', title: say`버전을 정하지 않은 패키지 ${loose.length}개`, where: loose.slice(0, 8), count: loose.length, how: 'tool', why: say('새 버전이 나오면 예고 없이 동작이 바뀔 수 있습니다.'), fix: say('확인한 버전으로 고정합니다.') }));
  if (unused.length) findings.push(makeFinding({ rule: 'unused-package', criterion: 'dependencies', severity: unused.length >= 4 ? 'major' : 'minor', title: say`안 쓰는 것으로 보이는 패키지 ${unused.length}개`, where: unused.slice(0, 8).map((u) => u.where), count: unused.length, how: 'tool', evidence: unused.slice(0, 8).map((u) => u.name).join(', '), why: say('설치 시간과 보안 위험만 늘어납니다.'), fix: say('사용하지 않는지 확인한 뒤 제거합니다.') }));
  const locked = packages.length > 0 || project.files.some((f) => /(^|\/)(go\.sum|Cargo\.lock|poetry\.lock|uv\.lock|pdm\.lock|Pipfile\.lock)$/.test(f.path));
  if (manifests.length && locked && !missing.length && !loose.length) strengths.push({ title: say('패키지 버전이 고정되어 있음'), where: manifests[0].path });
  return { evaluated: manifests.length > 0 || undeclared.length > 0, findings, packages, strengths, notes };
}

/** pyproject.toml에 파이썬 자체 말고 설치할 패키지가 하나라도 적혀 있는지 */
function declaresPython(text: string): boolean {
  if (/^\s*dependencies\s*=\s*\[(?:\s|#.*)*["']/m.test(text)) return true;
  return text.split(/^(?=\s*\[)/m).some((section) => /^\s*\[(?:tool\.poetry(?:\.group\.[\w-]+)?\.dependencies)\]/.test(section)
    && section.split('\n').slice(1).some((line) => /^\s*(?!python\s*=)["\w.-]+\s*=/.test(line)));
}

const PYTHON_STANDARD = new Set('__future__ abc argparse array ast asyncio atexit base64 bisect builtins calendar cmath codecs collections concurrent configparser contextlib copy csv ctypes curses dataclasses datetime decimal difflib dis email enum errno faulthandler fnmatch fractions ftplib functools gc getopt getpass gettext glob graphlib grp gzip hashlib heapq hmac html http imaplib importlib inspect io ipaddress itertools json keyword linecache locale logging lzma mailbox marshal math mimetypes mmap msvcrt multiprocessing netrc numbers operator optparse os pathlib pdb pickle pkgutil platform plistlib poplib posixpath pprint profile pstats pty pwd py_compile queue quopri random re readline reprlib resource runpy sched secrets select selectors shelve shlex shutil signal site smtplib socket socketserver sqlite3 ssl stat statistics string struct subprocess symtable sys sysconfig syslog tarfile tempfile termios textwrap threading time timeit tkinter token tokenize tomllib trace traceback tracemalloc tty turtle types typing unicodedata unittest urllib uuid venv warnings wave weakref webbrowser winreg winsound wsgiref xml xmlrpc zipapp zipfile zipimport zlib zoneinfo'.split(' '));

/** 표준 라이브러리도 프로젝트 안의 모듈도 아닌 파이썬 패키지 */
function externalImports(project: CodeProject): { name: string; where: Location }[] {
  const python = project.files.filter((f) => f.path.endsWith('.py'));
  const local = new Set(python.flatMap((f) => f.path.replace(/\.py$/, '').split('/')));
  const found = new Map<string, Location>();
  for (const file of python) file.lines.forEach((line, index) => {
    const name = /^\s*(?:import|from)\s+([A-Za-z_]\w*)(?=[\w.]*(?:\s+import\b|\s+as\b|\s*,|\s*(?:#.*)?$))/.exec(line)?.[1];
    if (name && !PYTHON_STANDARD.has(name) && !local.has(name) && !found.has(name)) found.set(name, { file: file.path, line: index + 1 });
  });
  return [...found].map(([name, where]) => ({ name, where }));
}

function lockedVersion(lock: CodeFile, name: string): string | undefined {
  const escaped = name.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
  if (lock.path.endsWith('package-lock.json')) return new RegExp(`"node_modules/${escaped}": \\{\\s*"version": "([^"]+)"`).exec(lock.text)?.[1];
  if (lock.path.endsWith('yarn.lock')) return new RegExp(`^"?${escaped}@[^\\n]*:\\n\\s+version:? "?([^"\\n]+)`, 'm').exec(lock.text)?.[1];
  return new RegExp(`^\\s+'?${escaped}'?:\\n\\s+specifier:[^\\n]*\\n\\s+version: ([\\d.]+)`, 'm').exec(lock.text)?.[1];
}

/** 패키지 이름과 버전만 공개 취약점 데이터베이스(OSV.dev)에 보내 확인한다. */
export async function checkVulnerabilities(packages: Package[], signal: AbortSignal, request: typeof fetch = fetch): Promise<Finding[]> {
  const unique = [...new Map(packages.map((p) => [`${p.name}@${p.version}`, p])).values()].slice(0, 500);
  if (!unique.length) return [];
  const response = await request('https://api.osv.dev/v1/querybatch', {
    method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]),
    body: JSON.stringify({ queries: unique.map((p) => ({ package: { name: p.name, ecosystem: p.ecosystem }, version: p.version })) }),
  });
  if (!response.ok) throw new Error(say`취약점 데이터베이스 응답 오류(${response.status})`);
  const { results } = await response.json() as { results: { vulns?: { id: string }[] }[] };
  const vulnerable = unique.filter((_, i) => results[i]?.vulns?.length);
  if (!vulnerable.length) return [];
  return [makeFinding({ rule: 'vulnerable', criterion: 'dependencies', severity: vulnerable.length >= 3 ? 'critical' : 'major', title: say`취약점이 알려진 패키지 ${vulnerable.length}개`, where: vulnerable.slice(0, 8).map((p) => ({ file: p.file })), count: vulnerable.length, how: 'tool',
    evidence: vulnerable.slice(0, 6).map((p) => `${p.name} ${p.version} (${results[unique.indexOf(p)].vulns![0].id})`).join(', '), why: say('공개된 취약점이라 공격 방법이 알려져 있을 수 있습니다.'), fix: say('취약점이 해결된 버전으로 올리고 동작을 다시 확인합니다.') })];
}
