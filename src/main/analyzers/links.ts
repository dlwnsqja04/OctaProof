import type { CodeFile } from '../intake.ts';

export interface Link { name: string; defined: { file: string; line: number; text: string }; uses: { file: string; line: number; text: string }[] }

/** 언어마다 다른 정의 모양. 이름은 첫 번째로 잡힌 묶음이다. */
const DEFINITIONS = [
  /^\s*(?:async\s+)?def\s+(\w+)\s*\(/, /^\s*class\s+(\w+)/, /^([A-Za-z_]\w*)\s*(?::[^=]+)?=(?!=)/,
  /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\*?\s+(\w+)/, /^\s*(?:export\s+)?(?:const|let|var)\s+(\w+)\s*[:=]/, /^\s*(?:export\s+)?(?:abstract\s+)?(?:class|interface|enum|type)\s+(\w+)/,
  /^\s*(?:(?:public|protected|internal|static|final|async|override|open|suspend|virtual|readonly|get)\s+)+(?:[\w<>[\],.?]+\s+)?(\w+)\s*[(=]/, /^\s*(?:async\s+)?(\w+)\s*\([^;]*\)\s*(?::\s*[^={]+)?\{\s*$/,
  /^\s*(?:pub\s+)?(?:async\s+)?fn\s+(\w+)/, /^func\s+(?:\([^)]*\)\s*)?(\w+)/, /^\s*(?:suspend\s+)?fun\s+(?:<[^>]+>\s*)?(?:\w+\.)?(\w+)/, /^#define\s+(\w+)/, /^(?!return\b|else\b)[\w*&:<>]+[\s*&]+(\w+)\s*\([^;]*\)\s*\{?\s*$/,
];
const COMMON = new Set('number string boolean object any unknown void never undefined null symbol bigint int str float bool dict tuple bytes Promise Array Record Map Set Date Error String Integer Long List if for while switch catch return main init constructor self this value data item items name type index result error key id list map get set add run test props state path text file files args kwargs options config logger log app describe expect setup teardown __init__ __str__ __repr__ toString equals hashCode'.split(' '));
const COMMENT = /^\s*(\/\/|#(?!define)|\*|\/\*|<!--|import\b|from\b|using\b|package\b|#include\b)/;
const MAX_USES = 6;

/** 여러 파일이 함께 쓰는 함수와 상수마다 정의한 곳과 쓰는 곳을 짝지은 지도 */
export function findLinks(files: CodeFile[]): Link[] {
  const defined = new Map<string, Link['defined'][]>();
  for (const file of files) file.lines.forEach((text, index) => {
    if (text.length > 400 || COMMENT.test(text)) return;
    for (const pattern of DEFINITIONS) {
      const name = pattern.exec(text)?.[1];
      if (!name || name.length < 3 || COMMON.has(name)) continue;
      const places = defined.get(name) ?? defined.set(name, []).get(name)!;
      places.push({ file: file.path, line: index + 1, text: text.trim().slice(0, 160) });
      break;
    }
  });
  // 여러 파일에서 따로 정의한 이름은 서로 다른 것일 가능성이 크다.
  const single = new Map([...defined].flatMap(([name, places]) => new Set(places.map((p) => p.file)).size === 1 ? [[name, places[0]] as const] : []));
  const uses = new Map<string, Link['uses']>();
  for (const file of files) file.lines.forEach((text, index) => {
    if (text.length > 400 || COMMENT.test(text)) return;
    for (const name of new Set(text.match(/[A-Za-z_]\w*/g))) {
      const place = single.get(name);
      if (!place || place.file === file.path) continue;
      const found = uses.get(name) ?? uses.set(name, []).get(name)!;
      if (found.length < MAX_USES) found.push({ file: file.path, line: index + 1, text: text.trim().slice(0, 160) });
    }
  });
  return [...uses].map(([name, places]) => ({ name, defined: single.get(name)!, uses: places }))
    .sort((a, b) => a.defined.file.localeCompare(b.defined.file) || a.defined.line - b.defined.line);
}

export const describeLinks = (links: Link[]) => links.map((l) => `${l.name}\n  정의 ${l.defined.file}:${l.defined.line}  ${l.defined.text}\n${l.uses.map((u) => `  사용 ${u.file}:${u.line}  ${u.text}`).join('\n')}`).join('\n');
