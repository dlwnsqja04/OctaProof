import type { Report } from './types.ts';
import { language, locale, say } from './lang.ts';

/** 100만 토큰당 달러(입력, 할인된 입력, 출력). 요금을 확인한 모델만 적는다. 모르는 모델은 토큰 수만 보여 준다. */
export const PRICES: Record<string, readonly [number, number, number]> = { 'gpt-6-luna': [0.10, 0.01, 0.50], 'gpt-6-sol': [2, 0.2, 10] };

export interface Tokens { input: number; cached: number; output: number }
/** 비용을 바꾸는 선택 */
export interface CostOptions { probe: boolean; recheck: boolean }
/** 지난 검사에서 실제로 쓴 양 */
export interface UsageSample extends Tokens { size: number; options: CostOptions }
export interface Estimate { tokens: [number, number]; dollars?: [number, number]; /** 근거로 쓴 지난 검사 수 */ from: number }

export function costOf(model: string | undefined, { input, cached, output }: Tokens): number | undefined {
  const price = model ? PRICES[model] : undefined;
  return price && ((input - cached) * price[0] + cached * price[1] + output * price[2]) / 1e6;
}

/** 자료를 통째로 보내는 크기. 이보다 크면 나눠 읽으므로 예상이 덜 맞는다. */
const SMALL = 30_000;

/** 시험지 두 개를 gpt-6-luna로 검사한 양에 맞춘 기준. 코드가 들어 있을 때만 맞는다. */
function baseline(size: number, { probe, recheck }: CostOptions): Tokens {
  const input = (380_000 + size * 6) * (probe ? 1 : 0.45) * (recheck ? 1 : 0.85);
  const output = (100_000 + size * 1.1) * (probe ? 1 : 0.7) * (recheck ? 1 : 0.8);
  return { input, cached: input * (probe ? 0.62 : 0.25), output };
}
const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

/** 검사 전에 쓸 양을 예상한다. 근거가 없으면 숫자를 지어내지 않고 null을 돌려준다. */
export function estimate(model: string, size: number, hasCode: boolean, options: CostOptions, history: UsageSample[]): Estimate | null {
  if (!hasCode || !size) return null;
  const base = baseline(size, options);
  const recent = history.slice(0, 5).map((s) => { const b = baseline(s.size, s.options); return { input: s.input / b.input, output: s.output / b.output }; });
  const input = recent.length ? median(recent.map((r) => r.input)) : 1;
  const output = recent.length ? median(recent.map((r) => r.output)) : 1;
  const middle = { input: base.input * input, cached: base.cached * input, output: base.output * output };
  const [low, high] = size > SMALL ? [0.5, 2] : recent.length >= 3 ? [0.75, 1.3] : [0.65, 1.4];
  const dollars = costOf(model, middle);
  return { tokens: [(middle.input + middle.output) * low, (middle.input + middle.output) * high], ...(dollars !== undefined && { dollars: [dollars * low, dollars * high] as [number, number] }), from: recent.length };
}

const inThousands = (n: number) => n >= 950_000 ? `${(n / 1e6).toFixed(1)}M` : `${Math.max(1, Math.round(n / 1_000))}K`;
const inMan = (n: number) => language() === 'en' ? inThousands(n) : n >= 100_000 ? say`${Math.round(n / 10_000)}만` : say`${Math.max(1, Math.round(n / 1_000)) / 10}만`;
const money = (n: number) => n >= 1 ? n.toFixed(1) : n >= 0.01 ? n.toFixed(2) : n.toFixed(3);
export const estimateText = (e: Estimate) => say`${inMan(e.tokens[0])}~${inMan(e.tokens[1])} 토큰${e.dollars ? say` · ${money(e.dollars[0])}~${money(e.dollars[1])}달러` : ''}`;

/** 리포트에 적는 사용량. 토큰 수에 알려진 요금을 곱한 값이라 청구액과 조금 다를 수 있다. */
export function usageText({ ai }: Report): string {
  const dollars = costOf(ai.model, { input: ai.inputTokens, cached: ai.cachedTokens ?? 0, output: ai.outputTokens });
  return say`${ai.model}로 분석 · 입력 ${ai.inputTokens.toLocaleString(locale())}${ai.cachedTokens ? say`(할인 ${ai.cachedTokens.toLocaleString(locale())})` : ''} / 출력 ${ai.outputTokens.toLocaleString(locale())} 토큰${dollars === undefined ? '' : say` · 약 ${dollars.toFixed(3)}달러`}`;
}
/** 단계마다 쓴 양. 많이 쓴 순서 */
export function stageRows({ ai }: Report): { name: string; tokens: string; share: string }[] {
  const weight = (s: Tokens) => costOf(ai.model, s) ?? s.input + s.output;
  const total = (ai.stages ?? []).reduce((n, s) => n + weight(s), 0);
  return [...ai.stages ?? []].sort((a, b) => weight(b) - weight(a)).map((s) => ({ name: s.name, tokens: say`입력 ${s.input.toLocaleString(locale())} / 출력 ${s.output.toLocaleString(locale())}`, share: `${Math.round(weight(s) / (total || 1) * 100)}%` }));
}
