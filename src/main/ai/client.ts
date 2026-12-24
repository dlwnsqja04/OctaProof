import { PROVIDERS, type ProviderId } from '../../shared/providers.ts';
import { say } from '../../shared/lang.ts';

export interface TextBlock { type: 'text'; text: string }
export interface ToolUse { type: 'tool_use'; id: string; name: string; input: Record<string, unknown> }
export interface ToolResult { type: 'tool_result'; tool_use_id: string; content: string; is_error?: boolean }
/** JPEG(base64). PDF의 그래프와 표를 보여줄 때 쓴다. */
export interface ImageBlock { type: 'image'; data: string }
export type Block = TextBlock | ImageBlock | ToolUse | ToolResult;
/** raw는 회사별 원본 응답이다. 추론 기록과 서명이 들어 있어 다음 요청에 그대로 돌려보내야 한다. */
export interface Message { role: 'user' | 'assistant'; content: Block[]; raw?: unknown }
export interface Tool { name: string; description: string; input_schema: object }
export interface Reply { content: Block[]; raw: unknown; stop: 'done' | 'truncated' | 'refused'; inputTokens: number; outputTokens: number;
  /** 입력 중 앞 요청과 같아 할인된 토큰 */
  cachedTokens?: number }

export interface AiClient {
  readonly provider: ProviderId;
  readonly model: string;
  send(system: string, messages: Message[], tools: Tool[], signal: AbortSignal): Promise<Reply>;
  models(signal: AbortSignal): Promise<string[]>;
}

export class AiError extends Error {
  /** fatal이면 다른 에이전트도 실패하므로 AI 평가 전체를 멈춘다. */
  constructor(message: string, readonly fatal: boolean) { super(message); this.name = 'AiError'; }
}

export interface ClientOptions { apiKey: string; model: string; baseUrl?: string; request?: typeof fetch; retryDelay?: number }

const MAX_RETRIES = 4;
export const MAX_OUTPUT_TOKENS = 32_000;

/** 세 회사가 함께 쓰는 요청, 재시도, 오류 안내 */
export class Http {
  constructor(private readonly provider: ProviderId, private readonly baseUrl: string, private readonly headers: Record<string, string>, private readonly options: ClientOptions) {}

  async json<T>(path: string, signal: AbortSignal, body?: object): Promise<T> {
    const { request = fetch, retryDelay = 2000 } = this.options;
    for (let attempt = 0; ; attempt++) {
      let response: Response | undefined;
      let text = '';
      let cause: unknown;
      try {
        response = await request(this.baseUrl + path, {
          method: body ? 'POST' : 'GET', body: body && JSON.stringify(body), signal: AbortSignal.any([signal, AbortSignal.timeout(300_000)]),
          headers: { 'content-type': 'application/json', ...this.headers },
        });
        text = await response.text();
        if (response.ok) return JSON.parse(text) as T;
      } catch (error) { signal.throwIfAborted(); cause = error; response = undefined; }
      const failure = response ? describe(this.provider, response.status, text) : new AiError(say`${PROVIDERS[this.provider].company} 서버에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요. (${(cause as Error)?.message ?? say('원인 불명')})`, true);
      const retryable = !response || (response.status === 429 && !NO_QUOTA.test(text)) || response.status >= 500;
      if (!retryable || attempt >= MAX_RETRIES) throw failure;
      const wait = Number(response?.headers.get('retry-after')) * 1000 || retryDelay * 2 ** attempt;
      await pause(Math.min(wait, 60_000), signal);
    }
  }
}

/** 기다려도 풀리지 않는 한도: 결제 문제이거나 무료 키에 할당량이 없는 모델 */
const NO_QUOTA = /insufficient_quota|billing_hard_limit|credit balance|limit:\s*0\b/i;

function describe(provider: ProviderId, status: number, body: string): AiError {
  const { company } = PROVIDERS[provider];
  let detail = '';
  try { detail = (JSON.parse(body) as { error?: { message?: string } }).error?.message ?? ''; } catch { /* 오류 본문이 JSON이 아니면 상태 코드만 보여준다. */ }
  if (status === 401 || /api key not valid|invalid.{0,10}api key|api_key_invalid/i.test(body)) return new AiError(say`${company} API 키가 올바르지 않습니다. 설정에서 다시 입력해 주세요.`, true);
  if (provider === 'gemini' && status === 429 && NO_QUOTA.test(body)) return new AiError(say('무료 키로는 이 모델을 쓸 수 없습니다. 설정에서 Gemini 4 Hydrogen을 고르거나 Google AI Studio에서 결제를 연결해 주세요.'), true);
  if (status === 402 || NO_QUOTA.test(body)) return new AiError(say`${company} API 사용 금액이 부족합니다. ${PROVIDERS[provider].keyPage}에서 결제 상태를 확인해 주세요.`, true);
  if (status === 403) return new AiError(say`이 ${company} API 키로는 선택한 모델을 쓸 수 없습니다.${detail ? ` (${detail.slice(0, 200)})` : ''}`, true);
  if (status === 404) return new AiError(say('선택한 모델을 찾을 수 없습니다. 설정에서 다른 모델을 골라 주세요.'), true);
  if (status === 429) return new AiError(say`${company} 사용 한도에 도달했습니다. 잠시 후 다시 검사해 주세요.`, true);
  return new AiError(say`${company} 요청이 실패했습니다. (${status}${detail ? `: ${detail.slice(0, 300)}` : ''})`, status >= 500);
}

export function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const stop = () => { clearTimeout(timer); reject(signal.reason); };
    const timer = setTimeout(() => { signal.removeEventListener('abort', stop); resolve(); }, ms);
    signal.addEventListener('abort', stop, { once: true });
  });
}

/** 추천 모델을 앞에 두고 나머지는 이름 역순(최신이 위)으로 정렬한다. */
export function sortModels(provider: ProviderId, models: string[]): string[] {
  const order = PROVIDERS[provider].recommended.map((m) => m.id);
  const rest = models.filter((m) => !order.includes(m)).sort((a, b) => b.localeCompare(a, 'en', { numeric: true }));
  return [...order.filter((m) => models.includes(m)), ...new Set(rest)];
}
