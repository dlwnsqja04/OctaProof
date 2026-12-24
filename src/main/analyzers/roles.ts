import type { CodeFile } from '../intake.ts';

type Source = Pick<CodeFile, 'path' | 'lines'>;
interface Place { file: string; line: number; text: string }
/** 같은 종류의 값을 순서로만 구분해 받는 함수와, 그 함수를 부르는 곳 */
export interface RoleCall { name: string; roles: string[]; type: string; defined: Place; calls: Place[] }
/** 늘 함께 바뀌던 짝 가운데 하나만 고치는 메서드 */
export interface LoneChange { method: Place; changed: string; sibling: string }

const COMMENT = /^\s*(\/\/|#(?!\w+\s*:)|\*|\/\*|import\b|from\b|package\b|using\b)/;
const FUNCTION = /^\s*(?:export\s+)?(?:default\s+)?(?:public\s+|private\s+|protected\s+|internal\s+|static\s+|final\s+|override\s+|pub\s+|suspend\s+)*(?:async\s+)?(?:function\*?|def|func|fun|fn)\s+(\w+)\s*(?:<[^>]*>)?\s*\(/;
const MAX_ITEMS = 8;
const MAX_CALLS = 6;
const place = (file: Source, index: number): Place => ({ file: file.path, line: index + 1, text: file.lines[index].trim().slice(0, 160) });

/** 여는 괄호 바로 뒤부터 짝이 맞는 닫는 괄호까지를 쉼표로 나눈다. 한 줄에서 끝나지 않으면 null */
function split(text: string, start: number): string[] | null {
  const parts: string[] = [];
  let depth = 0;
  let from = start;
  for (let i = start; i < text.length; i += 1) {
    if ('([{'.includes(text[i])) depth += 1;
    else if (')]}'.includes(text[i])) {
      if (depth === 0) return [...parts, text.slice(from, i)].map((p) => p.trim()).filter(Boolean);
      depth -= 1;
    } else if (text[i] === ',' && depth === 0) { parts.push(text.slice(from, i)); from = i + 1; }
  }
  return null;
}

export function findRoles(files: Source[]): RoleCall[] {
  const defined = new Map<string, { roles: string[]; type: string; at: Place }[]>();
  for (const file of files) file.lines.forEach((text, index) => {
    const match = text.length <= 400 ? FUNCTION.exec(text) : null;
    if (!match) return;
    // 이름: 종류 모양으로 적힌 것만 본다. 종류가 없으면 같은 종류인지 알 수 없다.
    const typed = (split(text, match[0].length) ?? []).map((p) => /^(\w+)\??\s*:\s*([^=]+)/.exec(p)).map((m) => m && { name: m[1], type: m[2].trim() });
    const pair = typed.findIndex((p, i) => p && typed[i + 1] && p.type === typed[i + 1]!.type);
    const list = defined.get(match[1]) ?? defined.set(match[1], []).get(match[1])!;
    list.push({ roles: pair < 0 ? [] : [typed[pair]!.name, typed[pair + 1]!.name], type: pair < 0 ? '' : typed[pair]!.type, at: place(file, index) });
  });
  return [...defined].flatMap(([name, all]) => {
    if (all.length !== 1 || !all[0].roles.length) return [];
    const call = new RegExp(`(?<![\\w])${name}\\(`);
    const calls = files.flatMap((file) => file.lines.flatMap((text, index) => {
      const at = place(file, index);
      return text.length > 400 || COMMENT.test(text) || !call.test(text) || (at.file === all[0].at.file && at.line === all[0].at.line) ? [] : [at];
    }));
    return calls.length >= 2 ? [{ name, roles: all[0].roles, type: all[0].type, defined: all[0].at, calls: calls.slice(0, MAX_CALLS) }] : [];
  }).slice(0, MAX_ITEMS);
}

const FIELD = [
  /^\s+(?:(?:private|public|protected|readonly|static|final|declare)\s+)*(#?\w+)\s*:\s*([^=;]+?)\s*(?:=|;)/,
  /^\s+self\.(\w+)\s*:\s*([^=]+?)\s*=/,
  /^\s+(?:(?:private|public|protected|static|final|readonly)\s+)+([\w<>[\],. ?]+?)\s+(\w+)\s*(?:=|;)/,
];
const PLAIN = /^(number|string|boolean|bigint|int|float|bool|str|double|long|char|String|Integer|Long|Double|Boolean|Date|Decimal|LocalDate|Instant|datetime|date)\b[^[<]*$/;
const CHANGE = 'push|pop|shift|unshift|splice|append|extend|insert|remove|clear|add|discard|delete|set|put|sort|reverse';
const indentOf = (text: string) => /^\s*/.exec(text)![0].length;

export function findLoneChanges(files: Source[]): LoneChange[] {
  const found: LoneChange[] = [];
  for (const { path, lines } of files) lines.forEach((header, start) => {
    if (!/^\s*(?:export\s+)?(?:default\s+)?(?:(?:public|private|abstract|final|static|open|data)\s+)*class\s+\w+/.test(header)) return;
    const base = indentOf(header);
    let end = start + 1;
    while (end < lines.length && (!lines[end].trim() || indentOf(lines[end]) > base)) end += 1;
    const inner = Math.min(...lines.slice(start + 1, end).filter((l) => l.trim()).map(indentOf));
    // 클래스 바로 아래 줄에서 시작하는 덩어리 하나가 메서드 하나다.
    const heads = lines.slice(start + 1, end).flatMap((l, i) => l.trim() && indentOf(l) === inner && /\(/.test(l) && !/^\s*[@})]/.test(l) && !COMMENT.test(l) && !/=\s*(new\b|\[|\{)/.test(l) ? [start + 1 + i] : []);
    const methods = heads.map((at, i) => ({ at, body: lines.slice(at, heads[i + 1] ?? end).filter((l) => !COMMENT.test(l)).join('\n') }));
    const types = new Map<string, string[]>();
    for (const line of lines.slice(start + 1, end)) for (const [n, pattern] of FIELD.entries()) {
      const match = pattern.exec(line);
      if (!match || (n < 2 && n === 0 && indentOf(line) !== inner)) continue;
      const [name, type] = n === 2 ? [match[2], match[1]] : [match[1], match[2]];
      if (!PLAIN.test(type)) types.set(type, [...new Set([...(types.get(type) ?? []), name])]);
      break;
    }
    const uses = (body: string, name: string) => new RegExp(`(?<![\\w])${name}\\b`).test(body);
    const changes = (body: string, name: string) => new RegExp(`(?<![\\w])${name}\\s*(?:=(?![=>])|\\.(?:${CHANGE})\\(|\\[[^\\]]*\\]\\s*=(?!=))`).test(body);
    for (const names of types.values()) for (const changed of names) for (const sibling of names) {
      if (changed === sibling) continue;
      const rest = methods.filter((m) => !/^\s*(constructor|def __init__|init)\b/.test(m.body));
      // 다른 메서드가 둘을 함께 다룬 적이 있어야 짝으로 본다.
      if (!rest.some((m) => uses(m.body, changed) && uses(m.body, sibling))) continue;
      for (const m of rest) if (changes(m.body, changed) && !uses(m.body, sibling)) found.push({ method: { file: path, line: m.at + 1, text: lines[m.at].trim().slice(0, 160) }, changed, sibling });
    }
  });
  return found.slice(0, MAX_ITEMS);
}

const show = (p: Place) => `${p.file}:${p.line} \`${p.text}\``;
/** 에이전트가 하나씩 답해야 하는 질문 */
export const askRoles = ({ name, roles, type, defined, calls }: RoleCall) => `${defined.file}:${defined.line} \`${name}\`은 같은 종류(${type})의 값 ${roles.join(', ')}을 순서로만 구분합니다. 부르는 곳마다 넘긴 값이 정말 그 역할인지, 이름이 아니라 언제 어디서 온 값인지로 확인합니다. 한 곳이라도 뒤바뀌었거나 다른 단계의 값을 넘기면 해당합니다. 자리가 바뀌면 값이 같을 때나 같은 자리일 때만 결과가 달라질 수 있으니 그런 값으로 계산합니다. 부르는 곳: ${calls.map(show).join(', ')}`;
export const askLone = ({ method, changed, sibling }: LoneChange) => `${show(method)}은 ${changed}만 고치고, 다른 메서드에서 함께 다루는 같은 종류의 ${sibling}은 건드리지 않습니다. 이 메서드가 불린 뒤 ${sibling}이 옛 상태에 맞춰진 채로 쓰이는 순서가 있으면 해당합니다.`;
