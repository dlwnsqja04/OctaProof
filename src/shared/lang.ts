import { EN } from './en.ts';

export type Language = 'ko' | 'en';
export const isLanguage = (value: unknown): value is Language => value === 'ko' || value === 'en';

let current: Language = 'ko';
export const language = () => current;
export const setLanguage = (next: Language) => { current = next; };
export const locale = () => current === 'en' ? 'en-US' : 'ko-KR';

/** 다른 언어로 쓴 리포트를 내보낼 때처럼 잠깐만 언어를 바꾼다. 기다리는 작업이 섞이면 안 되므로 동기 함수만 받는다. */
export function inLanguage<T>(next: Language, work: () => T): T {
  const before = current;
  current = next;
  try { return work(); } finally { current = before; }
}

/** 번역 사전에서 찾는 이름. 값이 들어가는 자리는 {0}, {1}로 적는다. */
export const keyOf = (parts: readonly string[]) => parts.reduce((key, part, i) => `${key}{${i - 1}}${part}`);
/** {0:file|files}처럼 적힌 자리에는 수에 맞는 낱말을 붙인다. */
const fill = (text: string, values: readonly unknown[]) => text.replace(/\{(\d+)(?::([^|}]+)\|([^}]+))?\}/g, (_, i: string, one?: string, many?: string) => `${values[Number(i)]}${one ? ` ${Number(values[Number(i)]) === 1 ? one : many}` : ''}`);

/**
 * 화면과 리포트에 보이는 문구. 코드에는 한국어를 적고, 영어는 en.ts에서 찾는다.
 * 문구가 언어를 바꾼 뒤에도 맞도록 파일을 읽을 때가 아니라 쓸 때 부른다.
 */
export function say(text: TemplateStringsArray | string, ...values: unknown[]): string {
  const key = typeof text === 'string' ? text : keyOf(text);
  const shown = (current === 'en' ? EN[key] : undefined) ?? key;
  return typeof text === 'string' ? shown : fill(shown, values);
}

/** 읽을 때마다 지금 언어로 바꿔 주는 이름표 */
export function labels<K extends string>(names: Record<K, string>): Readonly<Record<K, string>> {
  const result = {} as Record<K, string>;
  for (const key of Object.keys(names) as K[]) Object.defineProperty(result, key, { enumerable: true, get: () => say(names[key]) });
  return result;
}
