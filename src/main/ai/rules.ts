import { inlineCorpus, type Corpus } from './agent.ts';
import { isTest } from '../intake.ts';

export interface RuleGroup { files: string[]; rules: string[]; /** 규칙이 적힌 폴더의 자료 전문. 크면 없음 */ part?: string }

/** 한 명이 맡는 규칙. 많으면 뒤쪽 규칙을 대충 계산한다. */
const RULES_PER_AGENT = 20;
const MAX_GROUPS = 9;
/** 목록이 이보다 적은 문서는 줄글에 약속을 적은 것으로 보고 문장마다 나눈다. */
const FEW_RULES = 5;
const NOT_RULES = /(^|\/)(changelog|contributing|license|security|code_of_conduct|history|todo)[^/]*\.md$/i;

/** 자정을 넘는 시간 구간. 자정 전에 시작하는 값만 계산하고 넘어가는 일이 잦아 따로 묻는다. */
function casesOf(rule: string): string[] {
  const span = /(\d{1,2})(?::\d{2}|시)[^\d]{0,12}?(?:부터|에서|~|-|–|to)\s*(다음\s*날|익일)?\s*(?:오전|새벽|아침)?\s*(\d{1,2})(?::\d{2}|시)/.exec(rule);
  if (!span || !(span[2] || Number(span[1]) > Number(span[3]))) return [];
  return [`${rule} → 자정이 지난 새벽에 시작해 ${span[3]}시 전에 끝나는 값`, `${rule} → ${span[1]}시 전에 시작해 다음 날 ${span[3]}시 뒤에 끝나는 값`];
}

/** 문서의 목록에서 규칙이 될 만한 문장을 뽑는다. 코드 블록과 링크만 있는 줄은 뺀다. */
export function rulesIn(text: string): string[] {
  let fenced = false;
  return text.split(/\r?\n/).flatMap((line) => {
    if (/^\s*(```|~~~)/.test(line)) { fenced = !fenced; return []; }
    const rule = fenced ? undefined : /^\s*(?:[-*+]|\d+[.)])\s+(.+)$/.exec(line)?.[1].trim();
    if (!rule || rule.length < 12 || /^!?\[[^\]]*\]\([^)]*\)$/.test(rule)) return [];
    return [rule.slice(0, 400), ...casesOf(rule.slice(0, 200))];
  });
}

const sentences = (text: string) => text.replace(/\s+/g, ' ').split(/(?<=[.!?。])\s+/).map((s) => s.trim()).filter((s) => s.length >= 12);

/** 줄글로 쓴 문서에서 문장을 뽑는다. 제목, 표, 코드 블록은 뺀다. */
export function proseIn(text: string): string[] {
  return text.replace(/^\s*(```|~~~)[\s\S]*?^\s*\1/gm, '').split(/\r?\n\s*\r?\n/).filter((p) => !/^\s*(#|\||[-*+]\s|\d+[.)]\s|<|!?\[)/.test(p)).flatMap(sentences).flatMap((s) => [s.slice(0, 400), ...casesOf(s.slice(0, 200))]);
}

/** 코드의 문서 주석(JSDoc, docstring)이 약속한 것 */
export function commentsIn(name: string, text: string): string[] {
  const blocks = /\.pyi?$/i.test(name) ? [...text.matchAll(/^\s*[rR]?("""|''')([\s\S]*?)\1/gm)].map((m) => m[2]) : [...text.matchAll(/\/\*\*([\s\S]*?)\*\//g)].map((m) => m[1].replace(/^\s*\*/gm, ''));
  return blocks.flatMap((block) => sentences(block.replace(/\s@\w+[\s\S]*$/, ''))).map((s) => `(${name}의 주석) ${s.slice(0, 300)}`);
}

/** 규칙을 문서별로 묶어 나눈다. 폴더마다 README가 있는 저장소에서는 그 폴더의 코드만 함께 준다. */
export function groupRules(corpus: Corpus): { groups: RuleGroup[]; left: number } {
  const written = [...corpus].filter(([name]) => name.toLowerCase().endsWith('.md') && !NOT_RULES.test(name))
    .map(([name, text]) => { const listed = rulesIn(text); return { name, rules: listed.length < FEW_RULES ? [...listed, ...proseIn(text)] : listed }; }).filter((d) => d.rules.length)
    .sort((a, b) => Number(/readme/i.test(b.name)) - Number(/readme/i.test(a.name)));
  // 주석의 약속은 맨 위 폴더별로 모아 문서 뒤에 둔다. 많아서 다 못 보면 문서의 규칙이 먼저다.
  const comments = new Map<string, string[]>();
  for (const [name, text] of corpus) if (!isTest({ path: name })) for (const rule of commentsIn(name, text)) { const top = `${name.includes('/') ? name.slice(0, name.indexOf('/') + 1) : ''}주석`; comments.set(top, [...comments.get(top) ?? [], rule]); }
  const documents = [...written, ...[...comments].map(([name, rules]) => ({ name, rules }))];
  const whole = inlineCorpus(corpus) !== null;
  const groups = documents.flatMap(({ name, rules }): RuleGroup[] => {
    const folder = name.includes('/') ? name.slice(0, name.lastIndexOf('/') + 1) : '';
    const part = whole || !folder ? undefined : inlineCorpus(new Map([...corpus].filter(([file]) => file.startsWith(folder)))) ?? undefined;
    const count = Math.ceil(rules.length / RULES_PER_AGENT);
    const size = Math.ceil(rules.length / count);
    return Array.from({ length: count }, (_, i) => ({ files: [name], rules: rules.slice(i * size, (i + 1) * size), part }));
  });
  // 짧은 문서끼리는 한 명에게 모은다.
  const merged: RuleGroup[] = [];
  for (const group of groups) {
    const last = merged.at(-1);
    if (last && !last.part && !group.part && last.rules.length + group.rules.length <= RULES_PER_AGENT) { last.files.push(...group.files.filter((f) => !last.files.includes(f))); last.rules.push(...group.rules); } else merged.push(group);
  }
  return { groups: merged.slice(0, MAX_GROUPS), left: merged.slice(MAX_GROUPS).reduce((n, g) => n + g.rules.length, 0) };
}
