import { say } from './lang.ts';

export type ProviderId = 'anthropic' | 'openai' | 'gemini';

export interface ProviderInfo {
  id: ProviderId; name: string; company: string; keyHint: string; keyPage: string; keyPattern: RegExp;
  /** 앞에 있을수록 먼저 고른다. 실제 목록은 등록한 키로 불러온다. */
  recommended: { id: string; note: string }[];
  notice: string;
}

export const PROVIDERS: Record<ProviderId, ProviderInfo> = {
  anthropic: {
    id: 'anthropic', name: 'Claude', company: 'Anthropic', get keyHint() { return say('sk-ant-로 시작하는 키'); }, keyPage: 'platform.claude.com', keyPattern: /^sk-ant-[\w-]{10,}$/,
    recommended: [{ id: 'claude-sonnet-5-6', get note() { return say('추천: 속도와 정확도의 균형'); } }, { id: 'claude-opus-5-6', get note() { return say('더 깊은 분석, 비용 높음'); } }, { id: 'claude-haiku-5-5', get note() { return say('빠르고 저렴함'); } }, { id: 'claude-fable-5-2', get note() { return say('가장 어려운 분석, 비용 가장 높음'); } }],
    get notice() { return say('API 요금은 Claude 구독과 별도입니다. Max, Ultra, Team 요금제는 매달 받는 API 크레딧을 Console 조직에 연결해 쓸 수 있습니다.'); },
  },
  openai: {
    id: 'openai', name: 'OpenAI (Codex)', company: 'OpenAI', get keyHint() { return say('sk-로 시작하는 키'); }, keyPage: 'platform.openai.com', keyPattern: /^sk-(?!ant-)[\w-]{16,}$/,
    recommended: [{ id: 'gpt-6.2-sol', get note() { return say('추천: Codex의 일상 코딩용 모델'); } }, { id: 'gpt-6.3-astra', get note() { return say('Codex의 최상위 모델, 비용 높음'); } }, { id: 'gpt-6-luna', get note() { return say('빠르고 저렴함'); } }],
    get notice() { return say('API 요금은 ChatGPT 구독과 별도입니다.'); },
  },
  gemini: {
    id: 'gemini', name: 'Gemini', company: 'Google', get keyHint() { return say('Google AI Studio에서 받은 키'); }, keyPage: 'aistudio.google.com', keyPattern: /^[\w.-]{20,}$/,
    recommended: [{ id: 'gemini-4-neon', get note() { return say('추천: 빠르고 정확함, 유료 키 필요'); } }, { id: 'gemini-4-carbon', get note() { return say('가장 깊은 분석, 유료 키 필요'); } }, { id: 'gemini-4-hydrogen', get note() { return say('무료 키로 사용 가능, 한도 작음'); } }],
    get notice() { return say('무료 키를 쓰면 넣은 내용이 Google 제품 개선에 쓰일 수 있습니다. 공개하면 안 되는 코드는 유료 키로 검사하세요.'); },
  },
};
export const PROVIDER_IDS = Object.keys(PROVIDERS) as ProviderId[];
export const isProvider = (value: unknown): value is ProviderId => typeof value === 'string' && value in PROVIDERS;
