import { CRITERIA } from './criteria.ts';
import type { Change, CriterionResult, Finding, How, ItemKind, Location, Mismatch, Section, Severity, Trace } from './types.ts';
import { language, say } from './lang.ts';

export const POINTS: Record<Severity, number> = { critical: 20, major: 12, minor: 5 };
const MAX_REPEAT_POINTS = 5;

/** 감점은 심각도로만 정한다. AI가 점수를 직접 고르지 않으므로 기준이 흔들리지 않는다. */
export function pointsFor(severity: Severity, count: number): number {
  return POINTS[severity] + Math.min(MAX_REPEAT_POINTS, Math.max(0, count - 1));
}

export interface FindingInput {
  rule: string; criterion: string; severity: Severity; title: string; where: Location[];
  why: string; fix: string; how: How; evidence?: string; count?: number; bug?: boolean;
}

export function makeFinding(input: FindingInput): Finding {
  const count = input.count ?? input.where.length;
  const file = input.how === 'ai' ? (input.where[0]?.file ?? '') : '';
  const fingerprint = `${input.criterion}:${input.rule}:${file}`;
  return {
    id: `${fingerprint}:${input.where[0]?.line ?? 0}${input.how === 'ai' ? `:${input.title}` : ''}`, fingerprint, criterion: input.criterion, severity: input.severity,
    title: input.title, where: input.where, why: input.why, fix: input.fix, how: input.how, evidence: input.evidence, ...(input.bug ? { bug: true } : {}),
    points: pointsFor(input.severity, count),
  };
}

/** 이 수만큼은 그대로 감점하고, 그다음부터 조금씩 줄인다. */
export const FULL_COUNT = 3;
const DECAY = 0.75;

/** 큰 프로젝트는 찾는 문제도 많다. 개수만으로 0점이 되지 않도록 같은 항목의 네 번째 문제부터 덜 깎는다. */
function soften(sorted: Finding[]): Finding[] {
  return sorted.map((f, i) => i < FULL_COUNT ? f : { ...f, basePoints: f.points, points: Math.max(1, Math.round(f.points * DECAY ** (i - FULL_COUNT + 1))) });
}
const fullPoints = (f: Finding) => f.basePoints ?? f.points;

/** 기획서 없이 README 같은 문서와 비교했다면 '기획'이라고 부르지 않는다. */
export const planName = (section: Section): '기획' | '문서' => section.criteria.some((c) => c.key === 'alignment' && c.score !== null) ? '기획' : '문서';

/** 먼저 고칠 순서: 치명적 문제, 실제로 잘못 동작하는 문제, 나머지. 테스트와 패키지 목록이 없는 것은 버그보다 뒤에 둔다. */
/** 약속과 다른 것, 확인이 필요한 것, 같은 것 순서 */
/** 표의 값이 어떻게 나왔는지. 실행한 것과 AI가 계산한 것을 섞어 말하지 않는다. */
export const traceNote = (traces: Trace[], rechecked = true) => {
  const ran = traces.filter((t) => t.ran).length;
  const reckoned = !rechecked ? say('AI가 코드를 따라가며 한 번 계산한 결과입니다. 프로그램을 실행한 것은 아닙니다. 검증·최종 지적과 어긋나면 확인 필요로 표시합니다.') : say('AI가 코드를 따라가며 두 번 계산한 결과입니다. 프로그램을 실행한 것은 아닙니다. 두 번의 결과가 다르거나 검증·최종 지적과 어긋나면 확인 필요로 표시합니다.');
  if (!ran) return reckoned;
  return say`"실행함"은 AI가 쓴 확인용 코드로 프로젝트의 코드를 실제로 실행해 나온 값입니다.${ran < traces.length ? say` 나머지는 ${reckoned}` : ''}`;
};
export const orderTraces = (traces: Trace[]) => [...traces].sort((a, b) => rankTrace(a) - rankTrace(b));
const rankTrace = (t: Trace) => t.disputed ? 1 : t.matches ? 2 : 0;
export function traceSummary(traces: Trace[]): string {
  const disputed = traces.filter((t) => t.disputed).length;
  const ran = traces.filter((t) => t.ran).length;
  return say`${traces.length}건 중 ${traces.filter((t) => !t.matches && !t.disputed).length}건이 약속과 다름${disputed ? say`, ${disputed}건은 확인 필요` : ''}${ran ? say`, ${ran}건은 실제로 실행` : ''}`;
}

export function byUrgency(a: Finding, b: Finding): number {
  const rank = (f: Finding) => f.severity === 'critical' && (!/^tests:|^dependencies:no-/.test(f.fingerprint) || f.how === 'run') ? 0 : f.bug || f.how === 'run' ? 1 : 2;
  return rank(a) - rank(b) || fullPoints(b) - fullPoints(a);
}

const HOW_ORDER: How[] = ['run', 'tool', 'ai'];

const near = (a: Finding, b: Finding) => a.where.some((x) => x.line !== undefined && b.where.some((y) => x.file === y.file && y.line !== undefined && Math.abs(x.line! - y.line) <= 2));
const isCodeCriterion = (key: string) => CRITERIA.code.some((c) => c.key === key);

/**
 * 도구가 이미 감점한 코드 문제를 AI가 같은 항목으로 또 지적하면 한 번만 감점한다.
 * 문서는 한 줄이 문단 하나라서 위치가 가까워도 다른 문제일 수 있다. AI 지적끼리 겹치는지는 검증 에이전트가 내용을 보고 판단한다.
 */
export function dedupe(findings: Finding[]): Finding[] {
  const kept: Finding[] = [];
  const sorted = [...findings].sort((a, b) => HOW_ORDER.indexOf(a.how) - HOW_ORDER.indexOf(b.how) || b.points - a.points);
  for (const finding of sorted) {
    const duplicated = kept.some((other) => other.id === finding.id || (finding.how === 'ai' && other.how !== 'ai'
      && finding.criterion === other.criterion && isCodeCriterion(finding.criterion) && near(finding, other)));
    if (!duplicated) kept.push(finding);
  }
  return kept;
}

function hasFinalConsonant(word: string): boolean {
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  return code >= 0 && code <= 11171 && code % 28 !== 0;
}
/** 문장 안에 넣을 항목 이름. 영어는 문장 가운데서 소문자로 쓴다. */
const inSentence = (name: string) => language() === 'en' ? name.toLowerCase() : name;
/** 영어에는 조사가 없으므로 낱말만 돌려준다. */
export const josa = (word: string, withFinal: string, without: string) => language() === 'en' ? inSentence(word) : word + (hasFinalConsonant(word) ? withFinal : without);

const average = (values: number[]) => values.length ? Math.round(values.reduce((a, b) => a + b, 0) / values.length) : null;

/** 이 항목이 낮으면 나머지가 좋아도 결과물을 쓰기 어렵다. */
const CORE: Record<ItemKind, string[]> = { code: ['function', 'stability', 'security'], plan: ['goal', 'completeness', 'consistency'], paper: ['evaluation', 'results', 'reproducibility'], doc: ['source', 'reasoning'] };
/** 종합 점수는 가장 낮은 핵심 항목보다 이만큼까지만 높을 수 있다. */
const CORE_MARGIN = 25;

export interface SectionInput {
  kind: ItemKind; title: string; findings: Finding[];
  basis: Record<string, 'full' | 'basic' | 'none'>;
  reasons?: Record<string, string>;
  opinions?: Record<string, string>;
  strengths: { title: string; where: string }[];
  mismatches: Mismatch[];
  traces?: Trace[];
  previous?: Section;
}

function total(kind: ItemKind, criteria: Pick<CriterionResult, 'key' | 'name' | 'score'>[]): { score: number | null; limited?: string } {
  const mean = average(criteria.flatMap((c) => c.score ?? []));
  const [lowest] = criteria.filter((c) => c.score !== null && CORE[kind].includes(c.key)).sort((a, b) => a.score! - b.score!);
  if (mean === null || !lowest || mean <= lowest.score! + CORE_MARGIN) return { score: mean };
  const score = lowest.score! + CORE_MARGIN;
  return { score, limited: say`평균은 ${mean}점이지만 핵심 항목인 ${josa(lowest.name, '이', '가')} ${lowest.score}점이라 ${score}점까지만 줍니다.` };
}

export function buildSection(input: SectionInput): Section {
  const findings = dedupe(input.findings);
  const criteria: CriterionResult[] = CRITERIA[input.kind].map((criterion) => {
    const own = soften(findings.filter((f) => f.criterion === criterion.key).sort((a, b) => b.points - a.points));
    const basis = own.length && (input.basis[criterion.key] ?? 'none') === 'none' ? 'basic' : input.basis[criterion.key] ?? 'none';
    const score = basis === 'none' ? null : Math.max(0, 100 - own.reduce((sum, f) => sum + f.points, 0));
    const before = input.previous?.criteria.find((c) => c.key === criterion.key);
    const comparable = before && before.score !== null && score !== null;
    const improved: Change[] = [];
    const worsened: Change[] = [];
    if (comparable) {
      for (const old of before.findings) {
        const now = own.find((f) => f.fingerprint === old.fingerprint);
        if (!now) improved.push({ title: old.title, points: old.points });
        else if (fullPoints(now) < fullPoints(old)) improved.push({ title: now.title, points: fullPoints(old) - fullPoints(now), partial: true });
      }
      for (const now of own) {
        const old = before.findings.find((f) => f.fingerprint === now.fingerprint);
        if (!old) worsened.push({ title: now.title, points: now.points });
        else if (fullPoints(now) > fullPoints(old)) worsened.push({ title: now.title, points: fullPoints(now) - fullPoints(old), partial: true });
      }
    }
    return {
      ...criterion, score, previous: comparable ? before.score : null, basis, findings: own, improved, worsened,
      reason: basis === 'none' ? input.reasons?.[criterion.key] ?? say('평가할 근거가 없습니다.') : undefined,
      opinion: input.opinions?.[criterion.key] || defaultOpinion(score, own, basis),
    };
  });
  const scored = criteria.filter((c) => c.score !== null);
  const { score, limited } = total(input.kind, criteria);
  // 글자까지 똑같은 것을 거른다. 말만 바꾼 중복은 검증 에이전트가 이미 뺐다.
  const strengths = input.strengths.filter((s, i, all) => all.findIndex((o) => o.title === s.title && o.where === s.where) === i).slice(0, 5);
  return {
    kind: input.kind, title: input.title, score, criteria, strengths, mismatches: input.mismatches,
    limited, ...(input.traces?.length ? { traces: input.traces } : {}),
    // 예전 버전의 리포트도 지금과 같은 방법으로 계산해 비교한다.
    previous: input.previous ? total(input.kind, input.previous.criteria).score : null, headline: headline(scored, findings), balance: balance(scored),
  };
}

function defaultOpinion(score: number | null, findings: Finding[], basis: string): string {
  if (score === null) return say('이번 검사에서는 평가하지 않았습니다.');
  const limit = basis === 'basic' ? say(' 규칙으로 찾을 수 있는 문제만 확인한 결과입니다.') : '';
  if (!findings.length) return say`감점할 문제를 찾지 못했습니다.${limit}`;
  const count = findings.length > 1 ? say`문제 ${findings.length}건을 찾았습니다. ` : '';
  return say`${count}가장 크게 감점된 문제는 "${findings[0].title}"입니다.${limit}`;
}

function headline(scored: CriterionResult[], findings: Finding[]): string {
  if (!scored.length) return say('평가할 수 있는 항목이 없습니다');
  const sorted = [...scored].sort((a, b) => b.score! - a.score!);
  const weak = sorted.filter((c) => c.score! < 70).reverse().slice(0, 2).map((c) => c.name);
  const top = sorted[0];
  const critical = findings.filter((f) => f.severity === 'critical');
  if (!weak.length && critical.length) return say`기본은 갖췄지만, 꼭 고쳐야 할 문제가 ${critical.length}건 있습니다`;
  const bugs = findings.filter((f) => f.bug);
  if (!weak.length && bugs.length) return say`기본은 갖췄지만, 실제로 잘못 동작하는 문제가 ${bugs.length}건 있습니다`;
  if (!weak.length && findings.filter((f) => f.severity === 'major').length >= 2) return say('기본은 갖췄지만, 보완할 점이 있습니다');
  if (!weak.length) return top.score! >= 90 && sorted.at(-1)!.score! >= 85 ? say('전반적으로 탄탄합니다') : say('큰 문제 없이 고르게 갖춰졌습니다');
  const last = weak.length === 2 ? say`${josa(weak[0], '과', '와')} ${weak[1]}` : weak[0];
  if (top.score! < 70) return say`${josa(last, '이', '가')} 특히 부족합니다`;
  return say`${josa(top.name, '은', '는')} 탄탄하지만, ${josa(last, '이', '가')} 부족합니다`;
}

function balance(scored: CriterionResult[]): string {
  if (scored.length < 3) return say('평가한 항목이 적어 균형은 판단하지 않았습니다.');
  const sorted = [...scored].sort((a, b) => b.score! - a.score!);
  const gap = sorted[0].score! - sorted.at(-1)!.score!;
  if (gap >= 40) return say`${inSentence(sorted[0].name)} 쪽으로 치우쳐 있습니다. ${josa(sorted.at(-1)!.name, '과', '와')} ${gap}점 차이가 납니다.`;
  if (gap >= 20) return say`약간 치우쳐 있습니다. 가장 낮은 항목은 ${inSentence(sorted.at(-1)!.name)}입니다.`;
  return say('항목 사이의 균형이 잘 잡혀 있습니다.');
}
