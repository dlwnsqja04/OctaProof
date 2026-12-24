import type { CodeFile } from '../intake.ts';

interface Place { file: string; line: number; text: string }
/** 다른 객체에 담아 둔 객체의 속을 고치는 곳과, 그 객체를 복사하지 않고 담았을 수 있는 곳 */
export interface SharedObject { name: string; changed: Place; stored: Place[] }

const COMMENT = /^\s*(\/\/|#|\*|\/\*|import\b|from\b|export\s+\{|package\b|using\b)/;
/** a.칸.값 = 1, a.칸.값 -= 1, a.칸[열쇠] = 1 */
const ASSIGN = /[\w\])]\??\.(\w+)[?!]?(?:\.\w+|\[[^\]]+\])\s*(?:=(?![=>])|(?:[-+*/%]|\*\*|\/\/|\|\||&&|\?\?)=|\+\+|--)/g;
/** a.칸.push(1) */
const CALL = /[\w\])]\??\.(\w+)[?!]?\.(?:push|pop|shift|unshift|splice|sort|reverse|append|extend|insert|remove|clear|update|add|discard|delete|set)\(/g;
const PRIMITIVES = 'string|number|boolean|bigint|any|unknown|null|undefined|true|false|None|True|False|self|this|int|str|float|bool|dict|list|set';
const MAX_ITEMS = 12;
const MAX_STORED = 4;

/** 글자로 찾은 것이라 확정이 아니다. 에이전트가 하나씩 열어 확인할 목록으로만 쓴다. */
export function findSharedObjects(files: Pick<CodeFile, 'path' | 'lines'>[]): SharedObject[] {
  const changes = new Map<string, Place>();
  for (const file of files) file.lines.forEach((text, index) => {
    if (text.length > 400 || COMMENT.test(text)) return;
    for (const pattern of [ASSIGN, CALL]) for (const match of text.matchAll(pattern)) if (!changes.has(match[1])) changes.set(match[1], { file: file.path, line: index + 1, text: text.trim().slice(0, 160) });
  });
  return [...changes].flatMap(([name, changed]) => {
    // 받은 이름 그대로 담는 모양만 찾는다. 함수를 부르거나 { ...x }로 펼치면 새 객체일 가능성이 크다.
    const bare = `(?!(?:${PRIMITIVES})\\b)[a-z_]\\w*`;
    const store = new RegExp(`(?:^|[^\\w.])['"]?${name}['"]?\\s*:\\s*${bare}\\s*(?:[,;})]|$)|\\.${name}\\s*=\\s*${bare}\\s*(?:[,;})]|$)|[(,]\\s*${name}\\s*=\\s*${bare}\\s*[,)]|(?:^\\s*|[{,]\\s*)${name}\\s*(?:,|\\}|$)`);
    const stored = files.flatMap((file) => file.lines.flatMap((text, index) => text.length <= 400 && !COMMENT.test(text) && store.test(text) ? [{ file: file.path, line: index + 1, text: text.trim().slice(0, 160) }] : []));
    return stored.length ? [{ name, changed, stored: stored.slice(0, MAX_STORED) }] : [];
  }).slice(0, MAX_ITEMS);
}

/** 도구가 찾은 객체 공유 지점을 짚은 지적인지. 코드에서 확인한 것이라 문서의 근거가 따로 없어도 된다. */
export function aboutShared(shared: SharedObject[], places: { file: string; line?: number }[], text: string): boolean {
  if (!/공유|복사|참조|같은 객체|원본|함께 (쓰|바뀌|줄)|서로/.test(text)) return false;
  return shared.some((s) => [s.changed, ...s.stored].some((p) => places.some((w) => w.file === p.file && w.line !== undefined && Math.abs(w.line - p.line) <= 2)));
}

/** 에이전트가 하나씩 답해야 하는 질문 */
export const askShared = ({ name, changed, stored }: SharedObject) => `${changed.file}:${changed.line} \`${changed.text}\`는 담아 둔 ${name}의 속을 고칩니다. 그 객체를 밖에서 받아 복사하지 않고 담은 곳이 있습니까? 담는 곳으로 보이는 줄: ${stored.map((s) => `${s.file}:${s.line} \`${s.text}\``).join(', ')}. 부르는 쪽이 같은 객체를 두 번 넘기면 한쪽을 고칠 때 다른 쪽도 바뀝니다. 복사해서 담거나 안에서 새로 만든 객체면 해당하지 않습니다.`;
