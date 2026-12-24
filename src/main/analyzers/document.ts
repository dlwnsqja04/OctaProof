import { makeFinding, type FindingInput } from '../../shared/scoring.ts';
import type { Finding, ItemKind, Location } from '../../shared/types.ts';
import { positionOf } from '../docs.ts';
import { say } from '../../shared/lang.ts';

export interface Document { name: string; text: string }

const MAX_KOREAN_SENTENCE = 130;
/** 논문은 기술 용어와 인용 번호 때문에 문장이 길어지므로 여유를 둔다. */
const MAX_PAPER_SENTENCE = 160;
const MAX_ENGLISH_WORDS = 45;

/** 문장 단위로 나눈다. PDF는 줄 끝마다 끊겨 있으므로 문단 안의 줄을 먼저 잇는다. */
function longSentences(text: string, koreanLimit: number): { text: string; index: number }[] {
  const body = text.split(/\n\s*(REFERENCES|References|참고\s?문헌)\s*\n/)[0];
  const paged = text.includes('\f');
  const result: { text: string; index: number }[] = [];
  for (const block of body.matchAll(paged ? /[^\n\f](?:[^\n\f]|\n(?!\n))*/g : /[^\n]+/g)) {
    for (const sentence of block[0].matchAll(/[^.!?]+(?:[.!?](?!\s|$)[^.!?]*)*[.!?]*/g)) {
      const value = sentence[0].replace(/\s+/g, ' ').trim();
      const korean = (value.match(/[가-힣]/g) ?? []).length > value.length * 0.2;
      if (korean ? value.length > koreanLimit : value.split(' ').length > MAX_ENGLISH_WORDS) result.push({ text: value, index: block.index + sentence.index });
    }
  }
  return result;
}

const VAGUE = /적절(히|한|하게)|충분(히|한)|빠르게|신속(히|하게)|쉽게|편리하게|효율적(으로|인)|최대한|가급적|원활(히|하게|한)|직관적(으로|인)|사용자 친화적|\b(as appropriate|as needed|if possible|user[- ]friendly|intuitive(ly)?|quickly|easily|efficiently|sufficient(ly)?|appropriate(ly)?)\b/gi;
const UNDECIDED = /\bTBD\b|\bTODO\b|미정|추후 (결정|논의|협의|정의)|검토 ?중|\?\?\?|작성 예정|lorem ipsum|\bto be (decided|determined|defined)\b|\bundecided\b/gi;
const ABSOLUTE = /무조건|절대(로)?\s|100% (보장|확실)|누구나 (다 )?아는|당연히|의심의 여지|완벽(하게|한)|최고의|유일(한|하게)|틀림없이|\b(without (a |any )?doubt|undoubtedly|100% guaranteed|everyone knows|absolutely|the best in the world)\b/gi;
const SOURCE = /https?:\/\/|출처|참고\s?(문헌|자료)|\[\d+\]|doi\.org|에 따르면|통계청|보고서에|\baccording to\b|(^|\n)[#\s]*(sources?|references|bibliography)\b/i;
const STATISTIC = /\d[\d,.]*\s?(%|퍼센트|배|억|조|만\s?명|percent\b|times\b|million\b|billion\b)/gi;

export function analyzeDocument(document: Document, kind: Exclude<ItemKind, 'code'>): { findings: Finding[]; basis: Record<string, 'basic'>; strengths: { title: string; where: string }[] } {
  const { text, name } = document;
  const findings: Finding[] = [];
  const strengths: { title: string; where: string }[] = [];
  const basis: Record<string, 'basic'> = {};
  const spot = (index: number) => ({ file: name, ...positionOf(text, index) });
  const scan = (pattern: RegExp) => [...text.matchAll(pattern)].map((m) => ({ word: m[0].trim(), ...spot(m.index) }));
  const at = (hits: Location[]) => hits.slice(0, 8).map(({ file, line, page }) => ({ file, line, page }));
  const words = (hits: { word: string }[]) => [...new Set(hits.map((h) => h.word))].slice(0, 6).join(', ');
  const add = (input: Omit<FindingInput, 'how'>) => findings.push(makeFinding({ ...input, how: 'tool' }));
  const paged = text.includes('\f');
  const sentenceCount = Math.max(1, (text.match(/[.!?](\s|$)/g) ?? []).length);
  const expression = kind === 'paper' ? { objectivity: 'writing', clarity: 'writing' } : { objectivity: 'objectivity', clarity: 'clarity' };
  const headings = text.split('\n').filter((l) => /^\s*(#{1,4}\s|\d+(\.\d+)*[.)]\s?\S|[IVX]+\.\s|제\s?\d+\s?[장절]|[가-하]\.\s|[□■◆○●])/.test(l) && l.trim().length < 80);
  const statistics = scan(STATISTIC);

  if (kind === 'plan') {
    basis.completeness = basis.verifiable = basis.evidence = 'basic';
    const undecided = scan(UNDECIDED);
    if (undecided.length) add({ rule: 'undecided', criterion: 'completeness', severity: undecided.length >= 4 ? 'critical' : 'major', title: say`정해지지 않은 내용 ${undecided.length}곳`, where: at(undecided), count: undecided.length, evidence: words(undecided), why: say('개발하면서 사람마다 다르게 해석할 수 있습니다.'), fix: say('결정하거나 담당자와 결정 기한을 적습니다.') });
    if (!/예외|오류|실패|에러|error|취소|중단|fail|exception|cancel|invalid|timeout/i.test(text)) add({ rule: 'no-exception', criterion: 'completeness', severity: 'major', title: say('예외 상황에 대한 내용이 없음'), where: [], why: say('실패했을 때의 동작을 개발자가 임의로 정하게 됩니다.'), fix: say('기능마다 실패, 취소, 빈 데이터일 때의 동작을 적습니다.') });
    const vague = scan(VAGUE);
    if (vague.length) add({ rule: 'vague', criterion: 'verifiable', severity: vague.length >= 5 ? 'major' : 'minor', title: say`기준이 모호한 표현 ${vague.length}곳`, where: at(vague), count: vague.length, evidence: words(vague), why: say('다 만들었는지 확인할 기준이 없습니다.'), fix: say('"2초 이내"처럼 숫자나 관찰할 수 있는 결과로 바꿉니다.') });
    if (!/\d+\s?(초|분|시간|일|주|개월|자|개|건|명|회|%|MB|원|ms|px)|\d[\d,.]*\s?(seconds?|minutes?|hours?|days?|weeks?|months?|users?|people|items?|characters?|percent|times|USD|GB|KB)\b|\$\s?\d/i.test(text)) add({ rule: 'no-numbers', criterion: 'verifiable', severity: 'major', title: say('측정할 수 있는 수치가 없음'), where: [], why: say('목표를 달성했는지 판단할 수 없습니다.'), fix: say('응답 시간, 사용자 수, 기한 같은 기준을 숫자로 적습니다.') });
    if (statistics.length >= 2 && !SOURCE.test(text)) add({ rule: 'no-source', criterion: 'evidence', severity: 'major', title: say('수치의 출처가 없음'), where: at(statistics), count: statistics.length, evidence: words(statistics), why: say('근거를 확인할 수 없어 설득력이 떨어집니다.'), fix: say('수치 옆에 출처와 조사 시점을 적습니다.') });
  } else {
    if (kind === 'paper') basis.writing = 'basic';
    else basis.source = basis.objectivity = basis.structure = basis.clarity = 'basic';
    if (kind === 'doc' && !SOURCE.test(text)) add({ rule: 'no-source', criterion: 'source', severity: statistics.length ? 'critical' : 'minor', title: statistics.length ? say('수치를 쓰면서 출처를 밝히지 않음') : say('출처나 참고 자료 표시가 없음'), where: at(statistics), count: 1, evidence: words(statistics), why: say('읽는 사람이 내용을 확인할 방법이 없습니다.'), fix: say('주장과 수치마다 출처를 적습니다.') });
    const absolute = scan(ABSOLUTE);
    if (absolute.length) add({ rule: 'absolute', criterion: expression.objectivity, severity: absolute.length >= 4 ? 'major' : 'minor', title: say`단정하거나 과장한 표현 ${absolute.length}곳`, where: at(absolute), count: absolute.length, evidence: words(absolute), why: say('예외가 하나만 있어도 글 전체의 신뢰가 떨어집니다.'), fix: say('근거를 붙이거나 조건을 함께 적습니다.') });
    if (kind === 'doc' && text.length > 2500 && headings.length < 2) add({ rule: 'no-headings', criterion: 'structure', severity: 'major', title: say('긴 글인데 소제목이 거의 없음'), where: [], why: say('필요한 내용을 찾기 어렵습니다.'), fix: say('주제가 바뀌는 곳마다 내용을 요약한 소제목을 넣습니다.') });
    // PDF는 원래 문단을 정확히 되살릴 수 없으므로 길이를 재지 않는다.
    const longParagraph = paged || kind === 'paper' ? [] : text.split(/\n\s*\n/).filter((p) => p.replace(/\s/g, '').length > (/[가-힣]/.test(p) ? 700 : 1200));
    if (longParagraph.length) add({ rule: 'long-paragraph', criterion: 'structure', severity: 'minor', title: say`지나치게 긴 문단 ${longParagraph.length}개`, where: longParagraph.slice(0, 5).map((p) => spot(text.indexOf(p))), why: say('핵심이 묻힙니다.'), fix: say('한 문단에 한 가지 내용만 담습니다.') });
    const long = longSentences(text, kind === 'paper' ? MAX_PAPER_SENTENCE : MAX_KOREAN_SENTENCE);
    if (long.length) add({ rule: 'long-sentence', criterion: expression.clarity, severity: long.length > sentenceCount * 0.15 ? 'major' : 'minor', title: say`너무 긴 문장 ${long.length}개`, where: long.slice(0, 8).map((s) => spot(s.index)), count: long.length, evidence: long[0].text.slice(0, 300), why: say('한 번에 이해하기 어렵습니다.'), fix: say('한 문장에 한 가지 내용만 담아 나눕니다.') });
  }
  if (headings.length >= 3) strengths.push({ title: say('제목 구조가 잡혀 있음'), where: say`${name} · 제목 ${headings.length}개` });
  if (SOURCE.test(text)) strengths.push({ title: say('출처나 참고 자료를 밝힘'), where: name });
  return { findings, basis, strengths };
}
