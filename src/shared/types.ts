import type { CostOptions, Tokens, UsageSample } from './cost.ts';
import type { Language } from './lang.ts';
import type { ProviderId } from './providers.ts';

export type ItemKind = 'code' | 'plan' | 'paper' | 'doc';
export type Severity = 'critical' | 'major' | 'minor';
/** 근거의 출처: 실행으로 확인 / 도구로 측정 / AI 판단 */
export type How = 'run' | 'tool' | 'ai';

export interface InputItem {
  id: string;
  name: string;
  kind: ItemKind;
  /** 파일이나 폴더의 절대 경로. 붙여넣은 글이면 없음 */
  path?: string;
  text?: string;
  info: string;
}

/** 여러 개를 넣었을 때 읽지 못한 것만 따로 알려 준다. */
export interface Picked { items: InputItem[]; errors: string[] }

export type CommandRole = 'test' | 'build' | 'serve';
export interface RunCommand { id: string; itemId: string; role: CommandRole; label: string; command: string; cwd: string; blocked?: string }

export interface Location { file: string; line?: number; /** PDF처럼 쪽이 있는 문서 */ page?: number }

export interface Finding {
  id: string;
  /** 재검사 때 같은 문제인지 비교하는 값 */
  fingerprint: string;
  criterion: string;
  severity: Severity;
  title: string;
  where: Location[];
  evidence?: string;
  why: string;
  fix: string;
  how: How;
  points: number;
  /** 같은 항목에 문제가 많아 줄이기 전의 감점 */
  basePoints?: number;
  /** 코드가 실제로 잘못 동작하는 문제 */
  bug?: boolean;
}

export interface Change { title: string; points: number; /** 같은 문제의 감점만 달라짐 */ partial?: boolean }
export interface Strength { title: string; where: string }
export interface Removed { title: string; reason: string;
  /** 틀려서가 아니라 남긴 다른 지적과 겹쳐서 뺐다 */
  duplicate?: boolean }

export interface CriterionResult {
  key: string;
  name: string;
  checks: string;
  /** null이면 평가할 근거가 없음 */
  score: number | null;
  previous: number | null;
  /** full: AI 또는 실행까지 확인, basic: 규칙 검사만 */
  basis: 'full' | 'basic' | 'none';
  reason?: string;
  opinion: string;
  findings: Finding[];
  improved: Change[];
  worsened: Change[];
}

/** 규칙을 실제 값으로 계산해 본 기록 */
export interface Trace { rule: string; input: string; expected: string; actual: string; matches: boolean; finding?: string;
  /** 다시 계산했더니 판정이 달랐다. 사람이 확인해야 한다. */
  disputed?: boolean;
  /** 다시 계산해 나온 결과 */
  recheck?: string;
  /** 계산은 같았지만 검증이나 최종 지적과 어긋나는 이유 */
  doubt?: string;
  /** 프로젝트의 코드를 실제로 실행해 나온 결과 */
  ran?: boolean }

/** 규칙을 확인하려고 AI가 써서 실행한 코드와 그 출력 */
export interface ProbeRun { language: 'python' | 'javascript'; code: string; output: string }

export interface Mismatch { plan: string; planWhere: string; code: string; codeWhere: string; actual?: string }

export interface Section {
  kind: ItemKind;
  title: string;
  score: number | null;
  previous: number | null;
  headline: string;
  balance: string;
  criteria: CriterionResult[];
  strengths: Strength[];
  mismatches: Mismatch[];
  /** 핵심 항목이 낮아 종합 점수를 제한했을 때의 설명 */
  limited?: string;
  traces?: Trace[];
}

export interface LogEntry { at: number; text: string; tone?: 'warn' | 'normal' }

export interface Report {
  id: string;
  projectKey: string;
  projectName: string;
  round: number;
  createdAt: string;
  /** 글을 쓴 언어. 1.6.0 이전의 리포트에는 없고 모두 한국어다. */
  language?: Language;
  durationMs: number;
  summary: string;
  items: InputItem[];
  focus: string;
  sections: Section[];
  log: LogEntry[];
  notes: string[];
  /** 검증에서 뺀 지적과 이유 */
  removed?: Removed[];
  /** 규칙을 확인하려고 실행한 코드 */
  probes?: ProbeRun[];
  /** 넣은 자료의 내용이 같은지 비교하는 값 */
  contentKey?: string;
  /** 지난 검사와 자료가 같으면 true, 달라졌으면 false, 모르면 없음 */
  sameContent?: boolean;
  ai: { used: boolean; model?: string; cachedTokens?: number; inputTokens: number; outputTokens: number; discarded: number;
    /** 단계마다 쓴 토큰 */
    stages?: (Tokens & { name: string })[];
    /** 다음 검사의 요금을 예상할 때 쓰는 자료 크기와 고른 것 */
    size?: number; options?: CostOptions;
    /** 검사 전에 보여 준 예상 */
    estimate?: string };
}

export interface ReportSummary { id: string; projectName: string; round: number; createdAt: string; score: number | null }

export type StepState = 'wait' | 'now' | 'done' | 'skip' | 'fail';
export interface Step { key: string; name: string; state: StepState; detail: string }

export interface Progress {
  runId: string;
  projectName: string;
  title: string;
  steps: Step[];
  log: LogEntry[];
  startedAt: number;
  browser?: { url: string; image: string };
  suspects: string[];
  status: 'running' | 'done' | 'failed' | 'cancelled';
  reportId?: string;
  error?: string;
}

export interface StartRequest {
  /** 다시 검사할 때 비교할 리포트. 새 검사면 없다. */
  previousId?: string;
  items: InputItem[];
  focus: string;
  useAi: boolean;
  checkDependencies: boolean;
  /** AI가 쓴 확인용 코드를 임시 복사본에서 실행해도 된다고 사용자가 고름 */
  probe?: boolean;
  /** 규칙을 AI가 한 번 더 계산해 확인한다. 없으면 켠 것으로 본다. */
  recheck?: boolean;
  /** 검사 전에 화면에 보여 준 예상 사용량 */
  estimate?: string;
  commandIds: string[];
  localUrl: string;
}

export interface ProviderSettings { hasKey: boolean; keySaved: boolean; model: string; models: string[] }
export interface Settings { language: Language; provider: ProviderId; providers: Record<ProviderId, ProviderSettings> }

export interface Api {
  /** 맥은 파일과 폴더를 한 창에서 고를 수 있고, 윈도우는 창이 나뉜다. */
  readonly pickTogether: boolean;
  pick(kind: 'any' | 'folder' | 'files'): Promise<Picked>;
  inspect(paths: string[]): Promise<Picked>;
  inspectText(name: string, text: string): Promise<InputItem>;
  pathOf(file: File): string;
  commands(items: InputItem[]): Promise<RunCommand[]>;
  /** 요금을 예상할 자료의 크기와 같은 모델로 한 지난 검사의 사용량 */
  measure(items: InputItem[]): Promise<{ size: number; history: UsageSample[] }>;
  start(request: StartRequest): Promise<string>;
  cancel(): Promise<void>;
  current(): Promise<Progress | null>;
  onProgress(listener: (progress: Progress) => void): () => void;
  reports(): Promise<ReportSummary[]>;
  report(id: string): Promise<Report>;
  removeReport(id: string): Promise<void>;
  exportReport(id: string, format: 'pdf' | 'md'): Promise<string | null>;
  settings(): Promise<Settings>;
  saveSettings(change: { provider: ProviderId; apiKey?: string; model?: string }): Promise<Settings>;
  setLanguage(language: Language): Promise<Settings>;
  testKey(): Promise<{ ok: boolean; message: string; settings: Settings }>;
  skills(): Promise<{ built: string[]; knowledge: string[]; user: string[]; errors: string[] }>;
  openSkills(): Promise<void>;
}
