import path from 'node:path';
import { makeFinding, type FindingInput } from '../../shared/scoring.ts';
import type { Finding, Location } from '../../shared/types.ts';
import { reachedByTests } from './coverage.ts';
import { isConfig, isEnvFile, isLockFile, isSource, isTest, type CodeFile, type CodeProject } from '../intake.ts';
import { say } from '../../shared/lang.ts';

interface Rule extends Omit<FindingInput, 'where' | 'how' | 'evidence' | 'count'> { pattern: RegExp; files?: RegExp; skip?: RegExp }

export const SECRET_PATTERNS: RegExp[] = [
  /AKIA[0-9A-Z]{16}/g, /sk-[A-Za-z0-9_-]{20,}/g, /gh[pousr]_[A-Za-z0-9]{30,}/g, /AIza[0-9A-Za-z_-]{35}/g, /xox[baprs]-[0-9A-Za-z-]{10,}/g,
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  /(?<=(?:api[_-]?key|secret(?:[_-]?key)?|passwd|password|access[_-]?token|auth[_-]?token)["']?\s*[:=]\s*["'])[^"'\s$<>{}]{10,}(?=["'])/gi,
];
const PLACEHOLDER = /your|example|sample|placeholder|changeme|xxxx|dummy|test|<|비밀번호|입력/i;

/** AI에 보내거나 화면에 보여주기 전에 비밀 정보를 가린다. */
export const hiddenMark = () => say('[가린 비밀 정보]');
export const redact = (text: string) => SECRET_PATTERNS.reduce((value, pattern) => value.replace(pattern, hiddenMark()), text);

/** 설정 파일은 따옴표 없이 값을 적으므로 이름만 보고 값을 가린다. 환경 변수를 가리키는 값은 그대로 둔다. */
const CONFIG_SECRET = /^([ \t]*(?:-[ \t]*)?["']?[\w.-]*(?:password|passwd|pwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key)["']?[ \t]*[:=][ \t]*["']?)(?![$<{%]|!)([^\s"'#]{4,})/gim;
/** 파일 종류에 맞게 비밀 정보를 가린다. AI에 보내는 파일은 반드시 이 함수를 거친다. */
export const redactFile = (name: string, text: string) => redact(isConfig(name) ? text.replace(CONFIG_SECRET, `$1${hiddenMark()}`) : text);

const RULES: Rule[] = [
  { rule: 'sql-concat', criterion: 'security', severity: 'critical', title: 'SQL에 입력값을 그대로 이어 붙임',
    pattern: /\b(query|execute|raw|prepareStatement|createQuery|createNativeQuery)\s*\(\s*(`[^`]*\b(select|insert|update|delete)\b[^`]*\$\{|["'][^"']*\b(select|insert|update|delete)\b[^"']*["']\s*(\+|%)|f["'][^"']*\b(select|insert|update|delete)\b[^"']*\{)/i,
    why: '입력값에 SQL을 넣어 데이터를 훔치거나 지울 수 있습니다.', fix: '값을 자리 표시자(?, $1 등)로 따로 전달합니다.' },
  { rule: 'eval', criterion: 'security', severity: 'major', title: '문자열을 코드로 실행함', pattern: /(^|[^.\w])eval\s*\(|new Function\s*\(/, files: /\.(tsx?|jsx?|mjs|cjs|py|php|vue)$/,
    why: '외부 입력이 섞이면 임의의 코드가 실행될 수 있습니다.', fix: 'JSON.parse나 정해진 분기 처리로 바꿉니다.' },
  { rule: 'shell', criterion: 'security', severity: 'major', title: '셸 명령에 변수를 넣어 실행함', pattern: /\b(exec|execSync)\s*\(\s*(`[^`]*\$\{|["'][^"']*["']\s*\+)|shell\s*=\s*True|os\.system\s*\(\s*f?["'][^"']*(\{|["']\s*\+)/,
    why: '변수에 명령어가 섞이면 컴퓨터가 장악될 수 있습니다.', fix: '명령과 인자를 배열로 나눠 전달합니다.' },
  { rule: 'html-injection', criterion: 'security', severity: 'major', title: 'HTML을 검사 없이 화면에 넣음', pattern: /dangerouslySetInnerHTML|\.innerHTML\s*\+?=(?!\s*(["'`])\1)|v-html=|\|\s*safe\b/,
    why: '사용자가 쓴 내용에 스크립트가 있으면 그대로 실행됩니다.', fix: '글자로 넣거나 HTML 정화 라이브러리를 거칩니다.' },
  { rule: 'tls-off', criterion: 'security', severity: 'critical', title: '보안 연결 검증을 끔', pattern: /rejectUnauthorized\s*:\s*false|verify\s*=\s*False|NODE_TLS_REJECT_UNAUTHORIZED/,
    why: '중간에서 통신 내용을 가로챌 수 있습니다.', fix: '검증을 켜고 필요한 인증서를 등록합니다.' },
  { rule: 'weak-hash', criterion: 'security', severity: 'major', title: '비밀번호에 약한 해시를 사용함', pattern: /(md5|sha1|sha256)[^\n]{0,60}(password|passwd|pwd)|(password|passwd|pwd)[^\n]{0,60}(createHash|hashlib\.(md5|sha1|sha256)|getInstance\(["'](MD5|SHA-?1|SHA-256))/i,
    why: '유출됐을 때 원래 비밀번호를 빠르게 알아낼 수 있습니다.', fix: 'bcrypt, scrypt, Argon2 같은 비밀번호 전용 방식을 씁니다.' },
  { rule: 'cors-all', criterion: 'security', severity: 'minor', title: '모든 사이트의 요청을 허용함', pattern: /Access-Control-Allow-Origin["']?\s*[,:]\s*["']\*|origin\s*:\s*["']\*["']|allow_origins\s*=\s*\[\s*["']\*|@CrossOrigin\s*(\(\s*\)|\(\s*(origins\s*=\s*)?["']\*)/,
    why: '다른 사이트가 이 API를 마음대로 호출할 수 있습니다.', fix: '허용할 주소만 목록으로 지정합니다.' },
  { rule: 'debug-on', criterion: 'security', severity: 'minor', title: '디버그 모드가 켜져 있음', pattern: /^\s*DEBUG\s*=\s*True|\.run\([^)]*debug\s*=\s*True/,
    why: '오류 화면에서 내부 정보가 드러날 수 있습니다.', fix: '환경 변수로 배포 환경에서는 끕니다.' },
  { rule: 'empty-catch', criterion: 'stability', severity: 'major', title: '오류를 잡고 아무 처리도 하지 않음', pattern: /catch\s*(\([^)]*\))?\s*\{\s*\}|\.catch\(\s*\(\w*\)\s*=>\s*\{\s*\}\s*\)|except[^:\n]*:\s*pass\b/,
    why: '문제가 생겨도 원인을 알 수 없습니다.', fix: '사용자에게 알리거나 기록하고, 무시한다면 이유를 적습니다.' },
  { rule: 'bare-except', criterion: 'stability', severity: 'minor', title: '모든 오류를 한꺼번에 잡음', pattern: /^\s*except\s*:/, files: /\.py$/, why: '예상하지 못한 오류까지 숨깁니다.', fix: '처리할 오류 종류를 지정합니다.' },
  { rule: 'print-stack', criterion: 'stability', severity: 'minor', title: '오류를 출력만 하고 넘어감', pattern: /\.printStackTrace\s*\(/, why: '프로그램이 잘못된 상태로 계속 진행될 수 있습니다.', fix: '로그로 남기고 호출한 쪽에 오류를 전달합니다.' },
  { rule: 'type-escape', criterion: 'quality', severity: 'minor', title: '타입 검사를 우회함', pattern: /:\s*any\b|\bas any\b|@ts-ignore|@ts-nocheck/, files: /\.(ts|tsx|vue)$/, why: '실수를 미리 잡아주는 타입 검사가 동작하지 않습니다.', fix: '실제 타입을 정의하거나 unknown으로 받아 확인합니다.' },
  { rule: 'todo', criterion: 'quality', severity: 'minor', title: '끝내지 않은 작업 표시가 남아 있음', pattern: /(\/\/|#|\*)\s*(TODO|FIXME|HACK|XXX)\b/, why: '미완성인 부분이 잊힐 수 있습니다.', fix: '처리하거나 할 일 목록으로 옮깁니다.' },
  { rule: 'sync-io', criterion: 'performance', severity: 'minor', title: '요청 처리 중 동기 파일 작업을 할 수 있음', pattern: /\b(readFileSync|writeFileSync|execSync)\s*\(/, files: /(server|route|controller|api|service|handler)[^/]*\.(ts|js|mjs|cjs)$|\/(routes|controllers|api|services)\//i, why: '작업이 끝날 때까지 다른 요청이 모두 멈춥니다.', fix: '비동기 함수로 바꿉니다.' },
  { rule: 'select-star', criterion: 'performance', severity: 'minor', title: '필요 없는 열까지 모두 조회함', pattern: /["'`]\s*select\s+\*\s+from/i, why: '데이터가 커질수록 전송량과 메모리가 늘어납니다.', fix: '필요한 열만 지정합니다.' },
];

const COMMENT = /^\s*(\/\/|#(?!!)|\*|\/\*|<!--)/;
const MAX_LOCATIONS = 8;

function scanRules(files: CodeFile[]): Finding[] {
  return RULES.flatMap((rule) => {
    const where: Location[] = [];
    let evidence = '';
    let count = 0;
    for (const file of files) {
      if (rule.files && !rule.files.test(file.path)) continue;
      file.lines.forEach((line, index) => {
        if (line.length > 2000 || (rule.rule !== 'todo' && rule.rule !== 'type-escape' && COMMENT.test(line))) return;
        // 빈 catch나 except/pass는 두세 줄에 걸치므로 다음 줄까지 함께 본다.
        const target = rule.rule === 'empty-catch' ? file.lines.slice(index, index + 3).join('\n') : line;
        const match = rule.pattern.exec(target);
        if (!match || (rule.rule === 'empty-catch' && target.slice(0, match.index).includes('\n'))) return;
        count++;
        evidence ||= redact(line.trim()).slice(0, 200);
        if (where.length < MAX_LOCATIONS) where.push({ file: file.path, line: index + 1 });
      });
    }
    return count ? [makeFinding({ ...rule, title: say(rule.title), why: say(rule.why), fix: say(rule.fix), where, evidence, count, how: 'tool' })] : [];
  });
}

function secrets(project: CodeProject, sources: CodeFile[]): Finding[] {
  const found: Finding[] = [];
  const where: Location[] = [];
  for (const file of project.files) {
    if (isLockFile(file.path) || isTest(file) || /(^|[/._-])(example|sample)s?([/._-]|$)/i.test(file.path)) continue;
    for (const pattern of SECRET_PATTERNS) for (const match of file.text.matchAll(pattern)) {
      if (PLACEHOLDER.test(match[0])) continue;
      const line = file.text.slice(0, match.index).split('\n').length;
      if (!where.some((w) => w.file === file.path && w.line === line)) where.push({ file: file.path, line });
    }
    // 개발용 기본값과 구분하려고 글자와 숫자가 섞인 긴 값만 감점한다.
    if (isConfig(file.path)) for (const match of file.text.matchAll(CONFIG_SECRET)) {
      if (match[2].length < 12 || !/\d/.test(match[2]) || !/[a-z]/i.test(match[2]) || PLACEHOLDER.test(match[2])) continue;
      const line = file.text.slice(0, match.index).split('\n').length;
      if (!where.some((w) => w.file === file.path && w.line === line)) where.push({ file: file.path, line });
    }
  }
  if (where.length) found.push(makeFinding({ rule: 'secret', criterion: 'security', severity: 'critical', title: say('비밀 키나 비밀번호가 코드에 있음'), where: where.slice(0, MAX_LOCATIONS), count: where.length, how: 'tool',
    why: say('저장소가 공개되거나 공유되면 바로 악용될 수 있습니다.'), fix: say('키를 폐기해 새로 발급하고, 코드 밖의 환경 변수로 옮깁니다.') }));
  const env = project.files.filter((f) => isEnvFile(f.path));
  const ignore = project.files.filter((f) => path.basename(f.path) === '.gitignore').map((f) => f.text).join('\n');
  if (env.length && !/^\s*(\*\*\/|\/)?\.env/m.test(ignore) && sources.length) found.push(makeFinding({ rule: 'env-ignored', criterion: 'security', severity: 'major', title: say('.env 파일이 저장소에 올라갈 수 있음'), where: env.map((f) => ({ file: f.path })), how: 'tool',
    why: say('.gitignore에 없어서 비밀 정보가 함께 공유될 수 있습니다.'), fix: say('.gitignore에 .env를 추가합니다.') }));
  return found;
}

export interface FunctionInfo { file: string; name: string; line: number; length: number }

export function findFunctions(file: CodeFile): FunctionInfo[] {
  const result: FunctionInfo[] = [];
  if (file.path.endsWith('.py')) {
    file.lines.forEach((line, index) => {
      const match = /^(\s*)(?:async\s+)?def\s+(\w+)/.exec(line);
      if (!match) return;
      let end = index + 1;
      let last = index;
      for (; end < file.lines.length; end++) {
        const next = file.lines[end];
        if (!next.trim()) continue;
        if (next.search(/\S/) <= match[1].length && !/^\s*[)\]]/.test(next)) break;
        last = end;
      }
      result.push({ file: file.path, name: match[2], line: index + 1, length: last - index + 1 });
    });
    return result;
  }
  const header = /(?:function\s+(\w+)\s*[(<]|(?:const|let)\s+(\w+)\s*(?::[^=]+)?=\s*(?:async\s*)?(?:\([^)]*\)|\w+)\s*(?::[^=]+)?=>\s*\{|^\s*(?:(?:public|private|protected|static|async|override|final)\s+)+[\w<>[\],\s?]*?(\w+)\s*\([^;]*\)\s*(?::[^{]+)?(?:throws [\w, ]+)?\{|^\s*func\s+(?:\([^)]*\)\s*)?(\w+)\s*\()/;
  file.lines.forEach((line, index) => {
    if (COMMENT.test(line)) return;
    const match = header.exec(line);
    if (!match) return;
    let depth = 0;
    let opened = false;
    for (let end = index; end < file.lines.length; end++) {
      const clean = file.lines[end].replace(/(["'`])(?:\\.|(?!\1).)*\1/g, '').replace(/\/\/.*/, '');
      for (const char of clean) { if (char === '{') { depth++; opened = true; } else if (char === '}') depth--; }
      if (opened && depth <= 0) { result.push({ file: file.path, name: match.slice(1).find(Boolean) ?? say('이름 없음'), line: index + 1, length: end - index + 1 }); break; }
      if (!opened && end - index > 8) break;
    }
  });
  return result;
}

const LONG_FUNCTION = 80;
const LONG_COMPONENT = 200;
const LONG_FILE = 500;
const BLOCK = 8;

function quality(files: CodeFile[]): Finding[] {
  const code = files.filter((f) => !/\.(css|scss|html|sql)$/.test(f.path));
  const found: Finding[] = [];
  const add = (input: Omit<FindingInput, 'criterion' | 'how'>) => found.push(makeFinding({ ...input, criterion: 'quality', how: 'tool' }));
  const long = code.flatMap(findFunctions).filter((f) => f.length > (/\.(tsx|jsx)$/.test(f.file) && /^[A-Z]/.test(f.name) ? LONG_COMPONENT : LONG_FUNCTION)).sort((a, b) => b.length - a.length);
  if (long.length) add({ rule: 'long-function', severity: long[0].length > 200 ? 'major' : 'minor', title: say`너무 긴 함수 ${long.length}개`, where: long.slice(0, MAX_LOCATIONS), count: long.length, evidence: say`가장 긴 함수: ${long[0].name} (${long[0].length}줄)`, why: say('한 함수가 여러 일을 하면 이해하고 고치기 어렵습니다.'), fix: say('계산, 저장, 화면 처리처럼 역할별로 나눕니다.') });
  const big = code.filter((f) => f.lines.length > LONG_FILE).sort((a, b) => b.lines.length - a.lines.length);
  if (big.length) add({ rule: 'long-file', severity: big[0].lines.length > 1000 ? 'major' : 'minor', title: say`너무 긴 파일 ${big.length}개`, where: big.slice(0, MAX_LOCATIONS).map((f) => ({ file: f.path })), count: big.length, evidence: say`${big[0].path}: ${big[0].lines.length}줄`, why: say('관련 없는 코드가 한곳에 모여 있을 가능성이 큽니다.'), fix: say('기능별 파일로 나눕니다.') });
  const duplicates = findDuplicates(code);
  if (duplicates.length) add({ rule: 'duplicate', severity: duplicates.length >= 5 ? 'major' : 'minor', title: say`반복된 코드 ${duplicates.length}곳`, where: duplicates.slice(0, MAX_LOCATIONS), count: duplicates.length, why: say('한쪽만 고치면 동작이 서로 달라집니다.'), fix: say('공통 함수로 합칩니다.') });
  const deep = code.flatMap((file) => file.lines.flatMap((line, index) => {
    const indent = /^( +|\t+)\S/.exec(line)?.[1];
    return indent && /^\s*(if|for|while|switch|elif)\b/.test(line) && (indent[0] === '\t' ? indent.length : indent.length / indentUnit(file)) >= 6 && !/\.(tsx|jsx|vue)$/.test(file.path) ? [{ file: file.path, line: index + 1 }] : [];
  }));
  if (deep.length) add({ rule: 'deep-nesting', severity: 'minor', title: say('조건문과 반복문이 깊게 겹쳐 있음'), where: deep.slice(0, MAX_LOCATIONS), count: deep.length, why: say('실행 흐름을 따라가기 어렵습니다.'), fix: say('먼저 빠져나가는 조건을 쓰거나 함수로 나눕니다.') });
  return found;
}

function indentUnit(file: CodeFile): number {
  const sizes = file.lines.map((l) => /^( +)\S/.exec(l)?.[1].length ?? 0).filter((n) => n > 1);
  return sizes.length && Math.min(...sizes) >= 4 ? 4 : 2;
}

function findDuplicates(files: CodeFile[]): Location[] {
  const seen = new Map<string, { file: string; line: number }>();
  const result: Location[] = [];
  for (const file of files) {
    const lines = file.lines.map((text, index) => ({ text: text.trim(), line: index + 1 })).filter((l) => l.text.length > 3 && !COMMENT.test(l.text) && !/^(import|from|package|using|export \* |#include)\b/.test(l.text));
    for (let i = 0; i + BLOCK <= lines.length; i++) {
      const key = lines.slice(i, i + BLOCK).map((l) => l.text).join('\n');
      const here = { file: file.path, line: lines[i].line };
      const first = seen.get(key);
      if (first && (first.file !== here.file || here.line - first.line >= BLOCK)) { result.push(here); i += BLOCK - 1; } else if (!first) seen.set(key, here);
    }
  }
  return result;
}

function stability(files: CodeFile[]): Finding[] {
  const where: Location[] = [];
  for (const file of files) {
    if (!/\.(tsx?|jsx?|mjs|cjs|vue|svelte)$/.test(file.path) || /\bcatch\b|\.ok\b|onError|useQuery|useSWR/.test(file.text)) continue;
    file.lines.forEach((line, index) => { if (/\b(await\s+)?(fetch|axios(\.\w+)?)\s*\(/.test(line) && !COMMENT.test(line)) where.push({ file: file.path, line: index + 1 }); });
  }
  return where.length ? [makeFinding({ rule: 'network-error', criterion: 'stability', severity: 'major', title: say`네트워크 오류를 처리하지 않은 요청 ${where.length}개`, where: where.slice(0, MAX_LOCATIONS), count: where.length, how: 'tool', why: say('연결이 끊기거나 서버 오류가 나도 사용자가 이유를 알 수 없습니다.'), fix: say('요청 공통 함수에 응답 확인, 오류 안내, 재시도를 넣습니다.') })] : [];
}

function tests(project: CodeProject, sources: CodeFile[]): Finding[] {
  // 폴더 표시용 파일이나 공통 준비 파일은 테스트가 아니다.
  const testFiles = project.files.filter((f) => isSource(f) && isTest(f) && f.text.trim() && !/(^|\/)(__init__|conftest)\.py$/.test(f.path));
  const add = (input: Omit<FindingInput, 'criterion' | 'how'>) => makeFinding({ ...input, criterion: 'tests', how: 'tool' });
  if (!testFiles.length) {
    if (project.single) return [];
    return [add({ rule: 'no-tests', severity: 'critical', title: say('자동 테스트가 없음'), where: [], why: say('코드를 고칠 때마다 직접 다시 확인해야 하고, 기존 기능이 깨져도 알기 어렵습니다.'), fix: say('가장 중요한 기능부터 정상 상황과 실패 상황 테스트를 하나씩 추가합니다.') }),
      add({ rule: 'no-failure-tests', severity: 'critical', title: say('실패 상황을 확인하는 테스트가 없음'), where: [], why: say('잘못된 입력이나 권한 없는 요청에서 어떻게 되는지 보장할 수 없습니다.'), fix: say('빈 값, 잘못된 값, 권한 없는 사용자 상황을 테스트합니다.') })];
  }
  const found: Finding[] = [];
  const logic = sources.filter((f) => /\.(tsx?|jsx?|mjs|cjs|py|java|kt|go|rb|php|cs|dart|swift|vue)$/.test(f.path) && f.lines.length > 15);
  const reached = reachedByTests(testFiles, project.files.filter(isSource));
  const untested = logic.filter((f) => !reached.has(f.path));
  // 화면이나 주소로 확인하는 테스트는 코드를 불러오지 않으므로 이 방법으로 판단하지 않는다.
  const share = 1 - untested.length / Math.max(1, logic.length);
  if (reached.size && logic.length >= 5 && share < 0.5) {
    found.push(add({
      rule: 'few-tests', severity: share < 0.1 ? 'critical' : share < 0.3 ? 'major' : 'minor', title: say('테스트가 불러 쓰지 않는 코드가 많음'),
      where: untested.toSorted((x, y) => y.lines.length - x.lines.length).slice(0, MAX_LOCATIONS).map((f) => ({ file: f.path })),
      evidence: say`코드 파일 ${logic.length}개 중 테스트가 불러 쓰는 파일 ${logic.length - untested.length}개`,
      why: say('이 파일들은 기능이 깨져도 테스트가 알려 주지 못합니다.'), fix: say('돈, 권한, 데이터 저장을 다루는 코드부터 테스트를 추가합니다.'),
    }));
  }
  // 테스트 틀 없이 직접 만든 확인 함수(check, 예외 던지기)로 결과를 확인하는 테스트와, 테스트를 돕기만 하는 파일은 세지 않는다.
  const empty = testFiles.filter((f) => DEFINES_TESTS.test(f.text) && !CHECKS_RESULT.test(f.text));
  if (empty.length) found.push(add({ rule: 'no-assert', severity: 'major', title: say('결과를 확인하지 않는 테스트가 있음'), where: empty.slice(0, MAX_LOCATIONS).map((f) => ({ file: f.path })), count: empty.length, why: say('기능이 깨져도 항상 통과합니다.'), fix: say('기대하는 결과를 확인하는 코드를 넣습니다.') }));
  const skipped = testFiles.flatMap((f) => f.lines.flatMap((line, i) => /\b(it|test|describe)\.skip\(|\bx(it|describe)\(|@Disabled|@pytest\.mark\.skip/.test(line) ? [{ file: f.path, line: i + 1 }] : []));
  if (skipped.length) found.push(add({ rule: 'skipped-tests', severity: 'minor', title: say`건너뛰는 테스트 ${skipped.length}개`, where: skipped.slice(0, MAX_LOCATIONS), count: skipped.length, why: say('확인하지 않는 기능이 숨어 있습니다.'), fix: say('고쳐서 다시 켜거나 필요 없으면 지웁니다.') }));
  if (!testFiles.some((f) => /throw|error|invalid|fail|reject|wrong|unauthor|forbidden|40\d|refus|den(y|ied)|raises|assertFalse|toBe\(false\)|\bok["']?\s*[:=]\s*false|실패|잘못|오류|거절|거부|없/i.test(f.text))) found.push(add({ rule: 'no-failure-tests', severity: 'major', title: say('실패 상황을 확인하는 테스트가 없음'), where: [], why: say('잘못된 입력이나 권한 없는 요청에서 어떻게 되는지 보장할 수 없습니다.'), fix: say('빈 값, 잘못된 값, 권한 없는 사용자 상황을 테스트합니다.') }));
  return found;
}

const DB_FILE = /\b(sqlalchemy|psycopg\d?|asyncpg|pymongo|sqlite3?|django|peewee|mysql\d?|postgres\w*|prisma|mongoose|mongodb|sequelize|typeorm|knex|drizzle|supabase|firebase|firestore|jdbc|hibernate|jpa)\b|\bselect\s.+\sfrom\s|\binsert\s+into\s|\bdelete\s+from\s|\b(db|cursor|prisma)\.\w+|\.(query|execute|findMany|findUnique|findOne|find_one)\(/i;
const DB_CALL = /\b(?:await\s+)?[\w.]*(db|pool|client|prisma|repository|repo|model|cursor|session|connection)[\w.]*\.(query|execute|find\w*|get\w*|select|save|insert|update)\s*\(/i;
/** 이름만 model, session인 사전에서 값을 꺼내는 코드 */
const DICTIONARY_GET = /\b(?!db\b|cursor\b|prisma\b)\w+\.get\(\s*['"`]/i;
const queriesDatabase = (line: string) => DB_CALL.test(line.replace(new RegExp(DICTIONARY_GET, 'gi'), ''));

function performance(project: CodeProject, sources: CodeFile[]): Finding[] {
  const found: Finding[] = [];
  const loops: Location[] = [];
  for (const file of sources.filter((f) => DB_FILE.test(f.text))) file.lines.forEach((line, index) => {
    if (!/^\s*(for|while)\b.*[{:]\s*$|\.forEach\(\s*async/.test(line)) return;
    const indent = line.search(/\S/);
    for (let i = index + 1; i < Math.min(file.lines.length, index + 25); i++) {
      const next = file.lines[i];
      if (next.trim() && next.search(/\S/) <= indent) break;
      if (queriesDatabase(next)) { loops.push({ file: file.path, line: i + 1 }); break; }
    }
  });
  if (loops.length) found.push(makeFinding({ rule: 'query-in-loop', criterion: 'performance', severity: 'major', title: say('반복문 안에서 DB를 조회함'), where: loops.slice(0, MAX_LOCATIONS), count: loops.length, how: 'tool', why: say('데이터 수만큼 조회가 늘어 목록이 커질수록 느려집니다.'), fix: say('JOIN이나 IN 조건으로 한 번에 조회합니다.') }));
  const heavy = project.assets.filter((a) => a.size > 1024 * 1024 && !a.path.endsWith('.mp4')).sort((a, b) => b.size - a.size);
  if (heavy.length) found.push(makeFinding({ rule: 'large-image', criterion: 'performance', severity: 'minor', title: say`1MB가 넘는 이미지 ${heavy.length}개`, where: heavy.slice(0, MAX_LOCATIONS).map((a) => ({ file: a.path })), count: heavy.length, how: 'tool', evidence: `${heavy[0].path}: ${(heavy[0].size / 1048576).toFixed(1)}MB`, why: say('화면이 늦게 뜨고 데이터 사용량이 늘어납니다.'), fix: say('화면 크기에 맞게 줄이고 WebP 같은 형식으로 바꿉니다.') }));
  return found;
}

/** 결과가 틀리면 테스트를 실패시키는 코드 */
const CHECKS_RESULT = /\b(expect|assert\w*|should\w*|verify\w*|ensure\w*|fail\w*|check(Equals?|Eq|That|True|False|Result)?)\s*[.(!]|\bassert\b|\bshould(Be|Equal|Throw|Contain|Not|Have)\w*|\bXCT\w+\(|\brequire\.\w|\braises\(|\bt\.(Error|Fatal|Fail)|\bthrow\b|\braise\b|\bpanic!?\(|\bexit\(\s*[1-9]/i;
/** 테스트를 정의하는 코드. 없으면 테스트를 돕는 파일로 본다. */
const DEFINES_TESTS = /\b(it|test|describe|suite)\s*(\.\w+\s*)?\(|\bdef test|\bfunc Test|\bfunc test|\bfunction test|@Test\b|@ParameterizedTest\b|#\[(tokio::)?test\]|\[(Test|Fact|Theory|TestMethod)\]|\bTEST(_F|_P)?\s*\(|\bmain\s*\(/;

export function analyzeCode(project: CodeProject): { findings: Finding[]; strengths: { title: string; where: string }[] } {
  const sources = project.files.filter((f) => isSource(f) && !isTest(f));
  const findings = [...secrets(project, sources), ...scanRules(sources), ...quality(sources), ...stability(sources), ...tests(project, sources), ...performance(project, sources)];
  const strengths: { title: string; where: string }[] = [];
  const testCount = project.files.filter((f) => isSource(f) && isTest(f)).length;
  if (testCount) strengths.push({ title: say('자동 테스트를 갖추고 있음'), where: say`테스트 파일 ${testCount}개` });
  if (!findings.some((f) => f.criterion === 'security')) strengths.push({ title: say('대표적인 보안 위험 패턴이 없음'), where: say`코드 파일 ${sources.length}개 확인` });
  if (sources.length >= 10 && !findings.some((f) => /long|duplicate|deep/.test(f.fingerprint))) strengths.push({ title: say('함수와 파일 크기가 적당함'), where: say`코드 파일 ${sources.length}개 확인` });
  const readme = project.files.find((f) => /^readme\.md$/i.test(f.path) && f.text.length > 500);
  if (readme) strengths.push({ title: say('프로젝트 설명서가 있음'), where: readme.path });
  return { findings, strengths };
}
