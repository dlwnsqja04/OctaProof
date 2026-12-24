import { createHash, randomUUID } from 'node:crypto';
import { CRITERIA, KIND_NAME } from '../shared/criteria.ts';
import type { Tokens } from '../shared/cost.ts';
import { buildSection, dedupe, makeFinding } from '../shared/scoring.ts';
import type { Finding, InputItem, ItemKind, LogEntry, Mismatch, Progress, Removed, Report, ProbeRun, RunCommand, Section, StartRequest, Step, StepState, Strength, Trace } from '../shared/types.ts';
import { analyzeCode, redact, redactFile } from './analyzers/code.ts';
import { analyzeDependencies, checkVulnerabilities } from './analyzers/dependencies.ts';
import { describeLinks, findLinks } from './analyzers/links.ts';
import { askLone, askRoles, findLoneChanges, findRoles } from './analyzers/roles.ts';
import { askShared, findSharedObjects } from './analyzers/shared-objects.ts';
import { analyzeDocument, type Document } from './analyzers/document.ts';
import { readObserved, recheckTraces, runAgent, splitParts, verifyFindings, type AgentHooks, type AgentResult, type AgentTask, type Corpus, type ExtraTool, type PageImage, type Verdict } from './ai/agent.ts';
import { AiError, type AiClient } from './ai/client.ts';
import { groupRules } from './ai/rules.ts';
import { chooseKnowledge, type Knowledge, type Skill } from './ai/skills.ts';
import type { PageState, TestBrowser } from './browser.ts';
import { extractText } from './docs.ts';
import { sizeOf, isEnvFile, isLockFile, isSource, isTest, projectKey, readProject, type CodeProject } from './intake.ts';
import { openLab, type Lab } from './lab.ts';
import { localUrl, runCommand, ServerError, startServer, type Server } from './runner.ts';
import { language, say } from '../shared/lang.ts';

export interface Dependencies {
  client: AiClient | null; skills: Skill[]; userSkills: Skill[]; knowledge?: Knowledge[]; commands: RunCommand[]; previous?: Report;
  createBrowser(onView: (url: string, image: string) => void): TestBrowser;
  renderPages(file: string, pages: number[]): Promise<string[]>;
  emit(progress: Progress): void; signal: AbortSignal; request?: typeof fetch;
}

const PARALLEL_AGENTS = 3;
const MAX_LOG = 500;
/** 약 180만 자. 이보다 큰 프로젝트는 나머지 파일을 알려 주고 건너뛴다. */
const MAX_PARTS = 40;
/** 연결 지도가 크면 여러 명이 나눠 맡는다. */
const LINKS_PER_AGENT = 80;
const MAX_LINK_AGENTS = 4;
/** 검증 에이전트가 한 번에 확인하는 지적. 많으면 뒤쪽을 대충 보게 된다. */
const VERIFY_BATCH = 20;
/** 다른 에이전트를 돕는 역할. 항목 전체의 평가는 맡은 전문가의 글을 쓴다. */
/** 확인용 코드를 한 번에 맡길 계산 수 */
const PROBE_BATCH = 30;
const STAGE: Record<string, string> = { rules: '규칙 계산', probe: '실제 실행', second: '놓친 문제 탐색', runtime: '화면 테스트' };
const SUPPORT = new Set(['contracts', 'rules', 'second', 'probe']);
const MAX_SMOKE_PAGES = 8;
const MAX_IMAGE_PAGES = 12;

class Run {
  readonly started = Date.now();
  readonly progress: Progress;
  readonly notes: string[] = [];
  readonly stages = new Map<string, Tokens>();
  readonly usage = { input: 0, output: 0, cached: 0, discarded: 0 };
  constructor(private readonly deps: Dependencies, projectName: string, steps: Step[]) {
    this.progress = { runId: randomUUID(), projectName, title: say('검사를 준비하고 있습니다'), steps, log: [], startedAt: this.started, suspects: [], status: 'running' };
  }
  emit() { this.deps.emit({ ...this.progress, steps: this.progress.steps.map((s) => ({ ...s })), log: [...this.progress.log], suspects: [...this.progress.suspects] }); }
  log(text: string, tone: LogEntry['tone'] = 'normal') {
    if (this.progress.log.at(-1)?.text === text) return;
    this.progress.log.push({ at: Date.now() - this.started, text, tone });
    if (this.progress.log.length > MAX_LOG) this.progress.log.splice(0, 1);
    this.emit();
  }
  note(text: string) { if (!this.notes.includes(text)) this.notes.push(text); this.log(text, 'warn'); }
  step(key: string, state: StepState, detail: string, title?: string) { const step = this.progress.steps.find((s) => s.key === key)!; step.state = state; step.detail = detail; if (title) this.progress.title = title; this.emit(); }
  suspect(findings: Finding[]) { this.progress.suspects.push(...findings.map((f) => f.title)); this.emit(); }
  /** 단계 이름을 붙여 토큰을 어디에 썼는지 남긴다. */
  hooks(stage: string): AgentHooks { return { client: this.deps.client!, signal: this.deps.signal, log: (text) => this.log(text), usage: (input, output, cached = 0) => { const spent = this.stages.get(stage) ?? { input: 0, cached: 0, output: 0 }; this.stages.set(stage, { input: spent.input + input, cached: spent.cached + cached, output: spent.output + output }); this.usage.cached += cached; this.usage.input += input; this.usage.output += output; } }; }
}

interface CodePart { item: InputItem; project: CodeProject }
interface DocPart { item: InputItem; document: Document; pages?: number }

export async function inspectAll(request: StartRequest, deps: Dependencies): Promise<Report> {
  const { signal, client } = deps;
  const serveCommands = deps.commands.filter((c) => c.role === 'serve');
  const url = localUrl(request.localUrl);
  const hasDocs = request.items.some((i) => i.kind !== 'code');
  const hasCode = request.items.some((i) => i.kind === 'code');
  const willRun = hasCode && (deps.commands.length > 0 || url !== null);
  const wait = (key: string, name: string, active: boolean): Step => ({ key, name, state: active ? 'wait' : 'skip', detail: active ? say('대기 중') : say('해당 없음') });
  const name = (request.items.find((i) => i.kind === 'code') ?? request.items[0]).name.replace(/\.(pdf|docx|pptx|hwpx|md|txt)$/i, '');
  const run = new Run(deps, name, [wait('plan', say('검사 계획'), true), wait('docs', say('문서 검토'), hasDocs), wait('code', say('코드 검토'), hasCode), wait('run', say('실행 테스트'), willRun), wait('verify', say('결과 검증'), true)]);

  run.step('plan', 'now', say('파일 읽는 중'), say('넣은 파일을 읽고 있습니다'));
  const code: CodePart[] = [];
  const docs: DocPart[] = [];
  for (const item of request.items) {
    signal.throwIfAborted();
    if (item.kind === 'code' && item.path) {
      const project = await readProject(item.path);
      code.push({ item, project });
      run.log(say`${item.name}: 코드 파일 ${project.files.filter(isSource).length}개를 읽음`);
      if (project.files.some((f) => f.path.endsWith('.ipynb'))) run.note(say`${item.name}: 노트북은 실행 결과를 빼고 셀을 순서대로 이어 읽었습니다. 위치는 이어 붙인 글의 줄 번호입니다.`);
      if (project.skipped) run.note(say`${item.name}: 너무 크거나 읽을 수 없는 파일 ${project.skipped}개는 제외했습니다.`);
    } else {
      const read = item.text !== undefined ? { text: item.text, pages: undefined } : await extractText(item.path!);
      docs.push({ item, document: { name: item.name, text: read.text }, pages: read.pages });
      run.log(say`${item.name}: ${KIND_NAME[item.kind]}로 분류하고 내용을 읽음`);
    }
  }
  const plans = docs.filter((d) => d.item.kind === 'plan');
  run.step('plan', 'done', client ? say(`전문 에이전트로 정밀 검사`) : say('규칙 검사로 진행'));

  const findings: Record<ItemKind, Finding[]> = { code: [], plan: [], paper: [], doc: [] };
  const strengths: Record<ItemKind, Strength[]> = { code: [], plan: [], paper: [], doc: [] };
  const basis: Record<ItemKind, Record<string, 'full' | 'basic' | 'none'>> = { code: {}, plan: {}, paper: {}, doc: {} };
  const reasons: Record<ItemKind, Record<string, string>> = { code: {}, plan: {}, paper: {}, doc: {} };
  const opinions: Record<ItemKind, Record<string, string>> = { code: {}, plan: {}, paper: {}, doc: {} };
  const mismatches: Mismatch[] = [];

  if (hasDocs) {
    run.step('docs', 'now', say`문서 ${docs.length}개`, say('문서를 검토하고 있습니다'));
    for (const { item, document } of docs) {
      const kind = item.kind as Exclude<ItemKind, 'code'>;
      const result = analyzeDocument(document, kind);
      findings[kind].push(...result.findings);
      strengths[kind].push(...result.strengths);
      Object.assign(basis[kind], result.basis);
      run.log(say`${item.name}: 표현, 수치, 구조 규칙을 확인해 ${result.findings.length}건을 찾음`);
      run.suspect(result.findings);
    }
  }
  if (hasCode) {
    run.step('code', 'now', say('규칙 검사 중'), say('코드를 검토하고 있습니다'));
    for (const { item, project } of code) {
      const result = analyzeCode(project);
      findings.code.push(...result.findings);
      strengths.code.push(...result.strengths);
      for (const key of ['quality', 'stability', 'security', 'performance']) basis.code[key] = 'basic';
      if (canJudgeTests(project)) basis.code.tests = 'basic';
      run.log(say`${item.name}: 보안, 구조, 오류 처리, 테스트, 성능 규칙을 확인해 ${result.findings.length}건을 찾음`);
      const dependency = analyzeDependencies(project);
      dependency.notes.forEach((n) => run.note(n));
      if (dependency.evaluated) {
        basis.code.dependencies = 'basic';
        findings.code.push(...dependency.findings);
        strengths.code.push(...dependency.strengths);
        if (request.checkDependencies && dependency.packages.length) {
          run.log(say`패키지 ${dependency.packages.length}개의 알려진 취약점을 조회 중`);
          try {
            const vulnerable = await checkVulnerabilities(dependency.packages, signal, deps.request);
            findings.code.push(...vulnerable);
            basis.code.dependencies = 'full';
            run.log(vulnerable.length ? say`${vulnerable[0].title}를 찾음` : say('알려진 취약점이 없음'));
          } catch (error) { signal.throwIfAborted(); run.note(say`인터넷 연결 문제로 패키지 취약점을 조회하지 못했습니다. 이 항목은 감점하지 않았습니다. (${(error as Error).message})`); }
        }
      }
      run.suspect([...result.findings, ...dependency.findings]);
    }
    reasons.code.tests = say('파일 하나만 넣어서 프로젝트에 테스트가 있는지 알 수 없습니다. 프로젝트 폴더를 넣으면 평가합니다.');
    reasons.code.function = say('프로그램을 실행하거나 AI 분석을 켜면 평가할 수 있습니다.');
    reasons.code.alignment = plans.length ? say('AI 분석을 켜면 기획서와 코드를 대조합니다.') : say('기획서를 함께 넣으면 평가할 수 있습니다.');
    const onlyPython = code.every((c) => !c.project.single && c.project.files.filter(isSource).every((f) => f.path.endsWith('.py')));
    reasons.code.dependencies = onlyPython ? say('외부 패키지를 쓰지 않아 평가할 것이 없습니다.') : say('패키지 목록 파일(package.json, requirements.txt 등)이 없습니다.');
  }
  for (const kind of ['plan', 'paper', 'doc'] as const) for (const c of CRITERIA[kind]) reasons[kind][c.key] = say('AI 분석을 켜면 평가할 수 있습니다.');

  const corpus: Corpus = new Map();
  for (const { item, project } of code) for (const file of project.files) {
    if (isEnvFile(file.path) || isLockFile(file.path)) continue;
    corpus.set(code.length > 1 ? `${item.name}/${file.path}` : file.path, redactFile(file.path, file.text));
  }
  for (const { document } of docs) corpus.set(document.name, redact(document.text));

  const knowledge = chooseKnowledge(deps.knowledge ?? [], [
    ...code.flatMap(({ project }) => project.files.filter((f) => !isTest(f)).map((f) => ({ kind: 'code', name: f.path, text: f.text }))),
    ...docs.map(({ item, document }) => ({ kind: item.kind, name: document.name, text: document.text })),
  ]);
  if (client && knowledge.length) run.log(say`이 자료에 맞는 전문 지식을 준비함: ${knowledge.map((k) => say(k.name)).join(', ')}`);
  const contentKey = contentHash(code, docs);
  const removed: Removed[] = [];
  let traces: Trace[] = [];
  const probes: ProbeRun[] = [];
  // 실제 실행에 실패하면 암산이 유일한 근거가 되므로 껐더라도 다시 켠다.
  let rechecking = request.recheck !== false;
  const moved = new Map<Finding, Finding>();
  const aiStrengths = new Set<Strength>();
  let aiUsed = false;
  let aiStopped = false;
  const skillOf = (agent: string) => deps.skills.find((s) => s.agent === agent)!;
  const extraOf = (agent: string) => deps.userSkills.filter((s) => s.agent === agent);
  const collected: Finding[] = [];
  const previousAi = (kind: ItemKind, criteria: string[]) => deps.previous?.sections.find((s) => s.kind === kind)?.criteria.filter((c) => criteria.includes(c.key)).flatMap((c) => c.findings).filter((f) => f.how === 'ai').slice(0, 30);
  const focus = request.focus.trim() ? `\n\n사용자가 특히 봐 달라고 한 점: ${request.focus.trim().slice(0, 2000)}` : '';
  const absorb = (kind: ItemKind, criteria: string[], result: AgentResult, support: boolean) => {
    aiUsed = true;
    run.usage.discarded += result.discarded.length;
    removed.push(...result.discarded);
    collected.push(...result.findings);
    strengths[kind].unshift(...result.strengths);
    result.strengths.forEach((s) => aiStrengths.add(s));
    opinions[kind] = support ? { ...result.opinions, ...opinions[kind] } : { ...opinions[kind], ...result.opinions };
    traces.push(...result.traces);
    for (const [finding, original] of result.moved) moved.set(finding, original);
    mismatches.push(...result.mismatches);
    for (const key of criteria) {
      if (support && basis[kind][key]) continue;
      basis[kind][key] = 'full';
      if (!result.unsupported.includes(key)) continue;
      // 문제가 있다는 평가에 만점을 주지 않는다.
      basis[kind][key] = 'none';
      reasons[kind][key] = say('에이전트가 문제가 있다고 보았지만 원문에서 근거를 제시하지 못해 점수를 매기지 않았습니다.');
    }
    run.suspect(result.findings);
  };
  const execute = async (agent: string, kind: ItemKind, target: string, extra: Partial<AgentTask> = {}, area = ''): Promise<AgentResult | undefined> => {
    if (!client || aiStopped) return undefined;
    const skill = skillOf(agent);
    const criteria = (extra.criteria ?? skill.criteria.split(',').map((c) => c.trim())).filter((c) => CRITERIA[kind].some((x) => x.key === c));
    const label = area ? `${say(skill.name)}(${area})` : say(skill.name);
    run.log(say`${label}가 검토를 시작함`);
    try {
      const measured = findings[kind].filter((f) => criteria.includes(f.criterion)).map((f) => `- ${f.title}${f.where[0] ? ` (${f.where.slice(0, 4).map((w) => `${w.file}:${w.line ?? ''}`).join(', ')})` : ''}`).join('\n');
      const result = await runAgent({ skill, extraSkills: extraOf(agent), kind, corpus, previous: area ? undefined : previousAi(kind, criteria), known: findings[kind].map((f) => f.criterion), knowledge: knowledge.filter((k) => k.agents.includes(agent) && k.kinds.includes(kind)), traced: agent === 'rules', brief: Boolean(request.probe), ...extra, criteria,
        briefing: `${target}${focus}${measured ? `\n\n도구가 이미 찾아 감점한 문제입니다. 다시 보고하지 마세요.\n${measured}` : ''}` }, run.hooks(say(STAGE[agent] ?? '전문가 검토')));
      absorb(kind, criteria, area || agent === 'second' || agent === 'probe' ? partial(result) : result, SUPPORT.has(agent));
      run.log(say`${label}가 검토를 마침 (지적 ${result.findings.length}건)`);
      return result;
    } catch (error) {
      signal.throwIfAborted();
      const message = error instanceof AiError ? error.message : say`예상하지 못한 오류: ${(error as Error).message}`;
      if (error instanceof AiError && error.fatal) { if (!aiStopped) run.note(say`AI 분석을 멈췄습니다. ${message} 규칙 검사 결과만 표시합니다.`); aiStopped = true; } else run.note(say`${label}의 검토를 완료하지 못했습니다. ${message}`);
      return undefined;
    }
  };

  const images: PageImage[] = [];
  if (client) for (const { item, document, pages } of docs) {
    if (!pages || !item.path?.toLowerCase().endsWith('.pdf')) continue;
    // 비밀 정보가 있는 쪽은 그림에서 가릴 수 없으므로 보내지 않는다.
    const wanted = document.text.split('\f').flatMap((text, i) => redact(text) === text ? [i + 1] : []).slice(0, MAX_IMAGE_PAGES);
    try {
      const rendered = await deps.renderPages(item.path, wanted);
      images.push(...rendered.map((data, i) => ({ file: document.name, page: wanted[i], data })));
      run.log(say`${item.name}: 그래프와 표를 보도록 ${rendered.length}쪽을 그림으로 준비함`);
      if (pages > wanted.length) run.note(say`${item.name}: 그래프와 표는 ${pages}쪽 중 ${wanted.length}쪽만 확인했습니다.`);
    } catch (error) { signal.throwIfAborted(); run.note(say`${item.name}: 그래프와 표를 확인하지 못해 글자만 분석했습니다. (${(error as Error).message})`); }
  }
  const imagesOf = (parts: DocPart[]) => images.filter((i) => parts.some((p) => p.document.name === i.file));

  if (client) {
    const agents: (() => Promise<unknown>)[] = [];
    const names = (parts: DocPart[]) => parts.map((p) => p.document.name).join(', ');
    if (plans.length) for (const agent of ['plan', 'plan_spec']) agents.push(() => execute(agent, 'plan', `다음 기획 문서를 검토하세요: ${names(plans)}`, { images: imagesOf(plans) }));
    const papers = docs.filter((d) => d.item.kind === 'paper');
    if (papers.length) for (const agent of ['paper', 'paper_review']) agents.push(() => execute(agent, 'paper', `다음 논문을 심사하세요: ${names(papers)}`, { images: imagesOf(papers) }));
    const writings = docs.filter((d) => d.item.kind === 'doc');
    if (writings.length) agents.push(() => execute('doc', 'doc', `다음 글을 검토하세요: ${names(writings)}`, { images: imagesOf(writings) }));
    if (hasCode) {
      const target = `검사 대상 코드: ${code.map((c) => `${c.item.name} (${c.item.info})`).join(', ')}. 문서 파일(${names(docs) || '없음'})은 참고용입니다.`;
      if (plans.length) agents.push(() => execute('alignment', 'code', `${target}\n기획서: ${names(plans)}`));
      const productCode = new Set(code.flatMap((c) => c.project.files.filter((f) => isSource(f) && !isTest(f)).map((f) => code.length > 1 ? `${c.item.name}/${f.path}` : f.path)));
      const parts = splitParts(corpus, (name) => productCode.has(name));
      if (parts) {
        if (parts.length > MAX_PARTS) run.note(say`코드가 많아 기능 검토는 앞쪽 ${MAX_PARTS}구역(전체 ${parts.length}구역)만 했습니다. 폴더를 나눠 넣으면 모두 볼 수 있습니다.`);
        const chosen = parts.slice(0, MAX_PARTS);
        chosen.forEach((part, i) => agents.push(() => execute('stability', 'code', `${target}\n\n코드가 많아 ${chosen.length}구역으로 나눴고, 당신은 ${i + 1}번째 구역을 맡았습니다. 아래 코드를 첫 줄부터 끝 줄까지 빠짐없이 읽고, 함수마다 조건문과 값 처리가 맞는지 확인하세요. 다른 구역의 코드가 필요할 때만 도구로 찾아봅니다. 맡은 구역 밖의 문제는 보고하지 않습니다.`, { part, maxTurns: 14 }, say`${i + 1}/${chosen.length}구역`)));
      }
      for (const agent of ['security', ...(parts ? [] : ['stability']), 'quality', 'performance', ...(code.some((c) => canJudgeTests(c.project)) ? ['tests'] : [])]) agents.push(() => execute(agent, 'code', target));
      const { groups: ruleGroups, left } = groupRules(corpus);
      if (left) run.note(say`문서와 주석의 약속 중 ${left}개는 많아서 하나씩 계산하지 못했습니다. 폴더를 나눠 넣으면 모두 볼 수 있습니다.`);
      if (!ruleGroups.length) agents.push(() => execute('rules', 'code', target));
      ruleGroups.forEach((group, i) => agents.push(() => execute('rules', 'code', `${target}\n\n# 규칙 목록 (${group.files.join(', ')})\n당신이 맡은 규칙입니다. 한 줄에 약속이 여러 개면 나눠 계산합니다. 하나도 빠뜨리지 않습니다.\n${group.rules.map((rule, n) => `${n + 1}. ${rule}`).join('\n')}`, { rules: group.rules, part: group.part }, ruleGroups.length > 1 ? say`${i + 1}/${ruleGroups.length}묶음` : '')));
      if (productCode.size > 1) {
        const sources = code.flatMap((c) => c.project.files.filter((f) => isSource(f) && !isTest(f)).map((f) => ({ ...f, path: code.length > 1 ? `${c.item.name}/${f.path}` : f.path, lines: redactFile(f.path, f.text).split(/\r?\n/) })));
        const links = findLinks(sources);
        const suspicions = [...findSharedObjects(sources).map(askShared), ...findRoles(sources).map(askRoles), ...findLoneChanges(sources).map(askLone)];
        const groups = Array.from({ length: Math.max(1, Math.ceil(links.length / LINKS_PER_AGENT)) }, (_, i) => links.slice(i * LINKS_PER_AGENT, (i + 1) * LINKS_PER_AGENT));
        if (groups.length > MAX_LINK_AGENTS) run.note(say`파일 사이의 연결 ${links.length}개 중 ${MAX_LINK_AGENTS * LINKS_PER_AGENT}개를 확인했습니다. 폴더를 나눠 넣으면 모두 볼 수 있습니다.`);
        const chosen = groups.slice(0, MAX_LINK_AGENTS);
        chosen.forEach((group, i) => agents.push(() => execute('contracts', 'code', `${target}\n\n# 연결 지도${chosen.length > 1 ? ` (${chosen.length}묶음 중 ${i + 1}번째. 이 묶음만 맡습니다)` : ''}\n${describeLinks(group) || '찾은 연결이 없습니다. 직접 확인하세요.'}`, { suspicions: suspicions.filter((_, n) => n % chosen.length === i) }, chosen.length > 1 ? say`${i + 1}/${chosen.length}묶음` : '')));
      }
    }
    run.step(hasCode ? 'code' : 'docs', 'now', say`전문 에이전트 ${agents.length}명 검토 중`, say('전문 에이전트들이 검토하고 있습니다'));
    await pool(agents, PARALLEL_AGENTS);
    const recheck = async () => {
      if (aiStopped || !traces.length) return;
      run.log(say`규칙 계산 ${traces.length}건을 한 번 더 계산해 확인함`);
      try {
        traces = await recheckTraces(traces, corpus, skillOf('rules'), knowledge.filter((k) => k.agents.includes('rules') && k.kinds.includes('code')), run.hooks(say('규칙 재계산')));
        const disputed = traces.filter((t) => t.disputed).length;
        if (disputed) run.log(say`두 번의 계산이 다른 ${disputed}건은 확인이 필요하다고 표시함`, 'warn');
      } catch (error) { signal.throwIfAborted(); run.note(say`규칙 계산을 다시 확인하지 못했습니다. 계산 표는 한 번 계산한 결과입니다. ${(error as Error).message}`); }
    };
    if (rechecking) await recheck();
    if (hasCode && request.probe && !aiStopped && traces.length) {
      run.step('code', 'now', say('확인용 코드를 실행하는 중'), say('규칙을 실제로 실행해 확인하고 있습니다'));
      let lab: Lab | undefined;
      try {
        lab = await openLab(code.map((c) => ({ name: c.item.name, project: c.project })), signal);
        if (lab.unguarded.length) run.note(say`규칙을 실행할 때 원본 대신 임시 복사본을 썼지만, 이 컴퓨터에서는 ${lab.unguarded.map((l) => l === 'python' ? 'Python' : 'JavaScript').join(', ')} 코드가 다른 폴더에 쓰는 것까지 막지는 못했습니다.`);
        const planned = traces.length;
        const batches = Array.from({ length: Math.ceil(planned / PROBE_BATCH) }, (_, i) => i * PROBE_BATCH);
        let ran = 0;
        // 앞 묶음이 찾은 문제를 다시 보고하지 않도록 차례로 확인한다.
        for (const [batch, from] of batches.entries()) {
          const rowsOf = traces.slice(from, Math.min(from + PROBE_BATCH, planned));
          const found = [...findings.code, ...collected.filter((f) => CRITERIA.code.some((c) => c.key === f.criterion))];
          const observed = new Map<number, string>();
          const settle = rowsOf.map((t) => `규칙: ${t.rule} / 넣은 값: ${t.input} / 앞사람이 적은 약속: ${t.expected}`);
          const { languages, run: runCode } = lab;
          const tool: ExtraTool = { describe: say('확인용 코드를 실행함'), tool: { name: 'run_code', description: `확인용 코드를 프로젝트의 새 복사본에서 실행하고 출력을 돌려줍니다. 한 번에 20초까지이고 인터넷은 쓰지 않습니다. 현재 폴더는 프로젝트의 맨 위입니다. ${languages.includes('javascript') ? 'JavaScript는 ES 모듈로 실행하며 TypeScript 파일도 import할 수 있습니다. ' : ''}결과는 "#번호 값" 한 줄씩 출력합니다.`, input_schema: { type: 'object', required: ['language', 'code'], properties: { language: { type: 'string', enum: languages }, code: { type: 'string', description: '실행할 코드 전체' } } } },
            run: async (input) => { const { output } = await runCode(String(input.language ?? ''), String(input.code ?? '')); for (const [n, value] of readObserved(output)) observed.set(n, value); return output; } };
          const result = await execute('probe', 'code', `검사 대상 코드: ${code.map((c) => c.item.name).join(', ')}.\n\n# 이미 찾은 문제 ${found.length}건\n${found.slice(0, 120).map((f) => `- ${f.title}${f.where[0] ? ` (${f.where[0].file}:${f.where[0].line ?? ''})` : ''}`).join('\n') || '없음'}\n\n# 실행해 볼 계산 ${settle.length}개\n앞사람이 구한 실제 결과는 일부러 보여 주지 않습니다.\n${settle.map((s, i) => `${i + 1}. ${s}`).join('\n')}`,
            { tools: [tool], settle, observed, knownTitles: found.map((f) => f.title), maxTurns: 24 }, batches.length > 1 ? say`${batch + 1}/${batches.length}묶음` : '');
          for (const { index, actual, differs, title, expected } of result?.settled ?? []) {
            const { rule, input, expected: promised } = rowsOf[index];
            traces[from + index] = { rule, input, expected: expected || promised, actual, matches: !differs, ran: true, ...(differs && { finding: title }) };
            ran++;
          }
        }
        run.log(say`규칙 계산 ${planned}건 중 ${ran}건을 실제로 실행해 확인하고, ${traces.length - planned}건을 더 실행해 봄`);
        if (ran < planned) run.note(say`규칙 ${planned}건 중 ${planned - ran}건은 실행하지 못해 AI의 계산을 그대로 두었습니다.`);
      } catch (error) { signal.throwIfAborted(); run.note(say`규칙을 실제로 실행해 확인하지 못해 AI의 계산을 그대로 두었습니다. ${(error as Error).message}`); if (!rechecking) { rechecking = true; await recheck(); } }
      finally { probes.push(...lab?.runs ?? []); await lab?.close(); }
    }
    if (hasCode) {
      const known = [...findings.code, ...collected.filter((f) => CRITERIA.code.some((c) => c.key === f.criterion))];
      const seen = new Set(known.flatMap((f) => f.where.map((w) => w.file)));
      const unsure = traces.filter((t) => t.disputed && (t.matches || (!t.finding && !t.recheck)));
      const untouched = [...corpus.keys()].filter((name) => !seen.has(name) && !isTest({ path: name }) && !docs.some((d) => d.document.name === name));
      const settle = unsure.map((t) => `규칙: ${t.rule} / 넣은 값: ${t.input} / 약속: ${t.expected} / 앞사람의 계산: ${t.actual}${t.recheck ? ` / 다른 사람의 계산: ${t.recheck}` : ''}`);
      const result = await execute('second', 'code', `검사 대상 코드: ${code.map((c) => c.item.name).join(', ')}.\n\n# 이미 찾은 문제 ${known.length}건\n${known.slice(0, 120).map((f) => `- [${f.criterion}] ${f.title}${f.where[0] ? ` (${f.where[0].file}:${f.where[0].line ?? ''})` : ''}`).join('\n') || '없음'}\n\n# 아직 지적이 없는 파일\n${untouched.slice(0, 100).join('\n') || '없음'}${unsure.length ? `\n\n# 계산이 갈린 규칙\n한 사람은 약속과 같다고, 다른 사람은 다르다고 했거나, 값을 바꿔 넣으니 약속과 달라진 규칙입니다. 앞사람이 적은 약속과 계산은 둘 다 틀렸을 수 있으니, 약속한 결과를 문서의 규칙에서 먼저 직접 구하고 코드를 따라가 settled에 결론을 냅니다. 정말 다르면 이미 찾은 문제에서 고르거나 새로 지적합니다.\n${settle.map((t, i) => `${i + 1}. ${t}`).join('\n')}` : ''}`, { settle, knownTitles: known.map((f) => f.title) });
      // 세 번째 계산으로 결론이 난 줄은 확인 필요를 풀고 지적과 잇는다.
      for (const { index, actual, differs, title, expected } of result?.settled ?? []) {
        const { disputed: _, recheck: __, ...trace } = unsure[index];
        // 앞사람이 약속을 잘못 적었으면 바로잡은 약속으로 표를 고친다.
        if (expected) { traces[traces.indexOf(unsure[index])] = { ...trace, expected, actual, matches: !differs, ...(differs && { finding: title }) }; continue; }
        traces[traces.indexOf(unsure[index])] = differs ? { ...trace, matches: false, finding: title, actual: trace.matches ? actual : trace.actual }
          : trace.matches ? trace : { ...trace, disputed: true, recheck: actual };
      }
      if (result?.settled.length) run.log(say`계산이 갈린 ${unsure.length}건 중 ${result.settled.length}건의 결론을 냄 (약속과 다름 ${result.settled.filter((x) => x.differs).length}건)`);
    }
  }
  // 테스트 전문가가 "이 버그를 잡는 테스트가 없다"고 한 지적이 같은 곳의 버그 지적과 함께 기능 점수를 두 번 깎지 않게 테스트 항목으로 되돌린다.
  for (const [finding, original] of moved) {
    const index = collected.indexOf(finding);
    const [place] = finding.where;
    if (index >= 0 && collected.some((other) => other !== finding && !moved.has(other) && other.criterion === 'function' && other.where[0]?.file === place?.file && Math.abs((other.where[0]?.line ?? -99) - (place?.line ?? 99)) <= 3)) collected[index] = original;
  }
  if (hasDocs) run.step('docs', 'done', say`문서 ${docs.length}개 확인`);
  if (hasCode) run.step('code', 'done', say`파일 ${code.reduce((n, c) => n + c.project.files.filter(isSource).length, 0)}개 확인`);

  if (willRun) {
    run.step('run', 'now', say('실행 중'), say('프로그램을 직접 실행하고 있습니다'));
    const executed = await executeCommands(deps.commands.filter((c) => c.role !== 'serve'), code.some((c) => c.project.files.some((f) => isSource(f) && isTest(f))), run, signal);
    findings.code.push(...executed.findings);
    strengths.code.unshift(...executed.strengths);
    run.suspect(executed.findings);
    if (executed.ranTests) basis.code.tests = basis.code.tests === 'full' ? 'full' : 'basic';
    if (executed.ran) basis.code.function ??= 'basic';
    for (const target of [...(url ? [url] : []), ...serveCommands]) {
      const result = await testScreens(target, run, deps, async (state, tools, observations) => {
        if (!client || aiStopped) return;
        await execute('runtime', 'code', `실행 중인 프로그램을 테스트하세요. 첫 화면은 이미 열려 있습니다.\n<화면>\n${describePage(state)}\n</화면>${plans.length ? `\n기획서(read_file로 읽을 수 있음): ${plans.map((p) => p.document.name).join(', ')}` : ''}`, { tools, observations, maxTurns: 45 });
      });
      findings.code.push(...result.findings);
      strengths.code.unshift(...result.strengths);
      run.suspect(result.findings);
      if (result.ran) basis.code.function = basis.code.function === 'full' ? 'full' : 'basic';
    }
    run.step('run', 'done', executed.ran ? say`명령 ${executed.ran}개 실행` : say('화면 테스트 완료'));
  }
  run.progress.browser = undefined;

  run.step('verify', 'now', say('지적을 다시 확인하는 중'), say('찾은 문제가 맞는지 검증하고 있습니다'));
  const measured = Object.values(findings).flat();
  let verified = dedupe([...measured, ...collected]).filter((f) => collected.includes(f));
  const repeated = collected.filter((f) => !verified.includes(f));
  run.usage.discarded += repeated.length;
  removed.push(...repeated.map((f) => ({ title: f.title, reason: say('이미 감점한 문제와 겹칩니다.'), duplicate: true })));
  const observed = verified.filter((f) => f.how === 'run');
  const claims = verified.filter((f) => f.how === 'ai');
  const rules = measured.filter(canBeMistaken);
  if (client && !aiStopped && (claims.length || rules.length || aiStrengths.size > 1)) {
    run.log(claims.length + rules.length ? say`검증 에이전트가 지적 ${claims.length + rules.length}건을 다시 확인함` : say('검증 에이전트가 잘된 점을 다시 확인함'));
    try {
      const review = { rules, strengths: [...aiStrengths], opinions: Object.values(opinions).flatMap((o) => Object.entries(o).map(([criterion, text]) => ({ criterion, text }))) };
      // 겹치는 지적이 같은 묶음에 모이도록 위치 순서로 나눈다.
      const ordered = [...claims].sort((a, b) => (a.where[0]?.file ?? '').localeCompare(b.where[0]?.file ?? '') || (a.where[0]?.line ?? 0) - (b.where[0]?.line ?? 0));
      const batches = Array.from({ length: Math.max(1, Math.ceil(ordered.length / VERIFY_BATCH)) }, (_, i) => ordered.slice(i * VERIFY_BATCH, (i + 1) * VERIFY_BATCH));
      const verdict: Verdict = { kept: [], wrongRules: [], removed: [], strengths: review.strengths, opinions: {} };
      for (const [i, batch] of batches.entries()) {
        if (batches.length > 1) run.step('verify', 'now', say`${i + 1}/${batches.length}묶음 확인 중`);
        try {
          const part = await verifyFindings(batch, [...measured, ...observed, ...verdict.kept], corpus, skillOf('verify'), extraOf('verify'), run.hooks(say('검증')), { rules: [], strengths: [], opinions: [] }, imagesOf(docs.filter((d) => batch.some((c) => c.where[0]?.file === d.document.name))), [], traces);
          verdict.kept.push(...part.kept);
          verdict.removed.push(...part.removed);
        } catch (error) {
          signal.throwIfAborted();
          if (batches.length === 1) throw error;
          verdict.kept.push(...batch);
          run.note(say`AI 지적 ${batch.length}건의 재검증을 끝내지 못했습니다. ${(error as Error).message}`);
        }
      }
      // 평가 글과 잘된 점은 남은 지적이 모두 정해진 뒤에 한 번에 맞춰 본다.
      if (batches.length > 1 || claims.length) run.step('verify', 'now', say('평가 글과 잘된 점을 지적에 맞추는 중'));
      try {
        const final = await verifyFindings([], [...measured, ...observed, ...verdict.kept], corpus, skillOf('verify'), extraOf('verify'), run.hooks(say('검증')), review, [], verdict.removed, traces);
        // 같은 줄의 같은 원인을 두 항목에서 깎지 않는다.
        for (const [drop, keep] of final.merged ?? []) {
          const index = verdict.kept.indexOf(drop);
          if (index < 0 || !(verdict.kept.includes(keep) || observed.includes(keep))) continue;
          verdict.kept.splice(index, 1);
          verdict.removed.push({ title: drop.title, reason: say`"${keep.title}" 지적과 원인이 같아 함께 해결됩니다.`, duplicate: true });
        }
        // 약속과 같다고 계산했지만 남긴 지적과 어긋나는 줄은 사람이 확인하도록 표시한다.
        for (const [index, against] of final.doubts ?? []) traces[index] = { ...traces[index], disputed: true, doubt: say`"${against.title}" 지적과 어긋납니다.` };
        if (final.doubts?.length) run.log(say`규칙 계산 ${final.doubts.length}건이 남긴 지적과 어긋나 확인이 필요하다고 표시함`, 'warn');
        verdict.removed.push(...final.removed);
        Object.assign(verdict, { wrongRules: final.wrongRules, strengths: final.strengths, opinions: final.opinions });
      } catch (error) { signal.throwIfAborted(); run.note(say`잘된 점과 평가 글을 지적에 맞춰 보지 못했습니다. ${(error as Error).message}`); }
      const { kept, wrongRules } = verdict;
      for (const kind of Object.keys(findings) as ItemKind[]) findings[kind] = findings[kind].filter((f) => !wrongRules.includes(f));
      removed.push(...verdict.removed);
      for (const kind of Object.keys(strengths) as ItemKind[]) {
        strengths[kind] = strengths[kind].filter((s) => !aiStrengths.has(s) || verdict.strengths.includes(s));
        for (const key of Object.keys(opinions[kind])) opinions[kind][key] = verdict.opinions[key] ?? opinions[kind][key];
      }
      const dropped = claims.length - kept.length + wrongRules.length;
      run.usage.discarded += dropped;
      run.log(say`근거가 확실한 ${kept.length + rules.length - wrongRules.length}건을 남기고 ${dropped}건을 버림`);
      verified = [...observed, ...kept];
      for (const claim of claims) {
        const { criterion } = claim;
        const kind = kindOf(claim, request.items);
        if (verdict.opinions[criterion] || [...measured, ...verified].some((f) => f.criterion === criterion)) continue;
        opinions[kind][criterion] = say`에이전트의 지적 ${claims.filter((c) => c.criterion === criterion).length}건을 다시 확인한 결과, 다른 지적과 겹치거나 근거가 부족해 이 항목에서는 감점하지 않았습니다.`;
      }
    } catch (error) { signal.throwIfAborted(); run.note(say`AI 지적의 재검증을 끝내지 못했습니다. ${(error as Error).message}`); }
  }
  for (const finding of verified) findings[kindOf(finding, request.items)].push(finding);

  settleReasons(removed, Object.values(findings).flat());
  const sections: Section[] = (['code', 'plan', 'paper', 'doc'] as const).filter((kind) => request.items.some((i) => i.kind === kind)).map((kind) => buildSection({
    kind, title: KIND_NAME[kind], findings: findings[kind], basis: basis[kind], reasons: reasons[kind], opinions: opinions[kind], strengths: strengths[kind],
    mismatches: kind === 'code' ? mismatches : [], traces: kind === 'code' ? finalTraces(traces, findings.code, removed) : [], previous: deps.previous?.sections.find((s) => s.kind === kind),
  }));
  signal.throwIfAborted();
  run.step('verify', 'done', say('완료'), say('검사가 끝났습니다'));
  run.log(say('점수를 계산하고 리포트를 만듦'));
  return {
    id: run.progress.runId, projectKey: projectKey(request.items), projectName: name, round: (deps.previous?.round ?? 0) + 1, createdAt: new Date().toISOString(), language: language(), durationMs: Date.now() - run.started,
    summary: request.items.map((i) => `${i.name} (${i.info})`).join(' · '), items: request.items, focus: request.focus, sections, log: run.progress.log, notes: run.notes, removed, ...(probes.length && { probes }), contentKey,
    sameContent: deps.previous?.contentKey ? deps.previous.contentKey === contentKey : undefined,
    ai: { used: aiUsed, model: aiUsed ? client?.model : undefined, inputTokens: run.usage.input, outputTokens: run.usage.output, cachedTokens: run.usage.cached, discarded: run.usage.discarded,
      ...(aiUsed ? { stages: [...run.stages].map(([name, spent]) => ({ name, ...spent })), estimate: request.estimate } : {}),
      ...(aiUsed && !aiStopped && hasCode ? { size: code.reduce((n, c) => n + sizeOf(c.project), 0) + docs.reduce((n, d) => n + d.document.text.length, 0), options: { probe: Boolean(request.probe && probes.length), recheck: rechecking } } : {}) },
  };
}

/** 구역별 평가 글은 전체를 대표하지 않으므로 쓰지 않는다. 잘된 점도 구역마다 하나만 받는다. */
/**
 * 계산 표에 남길 줄을 고른다. 약속과 다르다고 계산한 줄은 그 지적이 다른 지적과 겹쳐서 빠졌어도 그대로 보여 준다(문제는 다른 제목으로 남아 있다).
 * 검증이 틀렸다고 뺀 지적의 계산은 숨기지 않고 확인 필요로 표시해, 계산과 검증이 엇갈린 곳을 사람이 볼 수 있게 한다.
 */
export function finalTraces(traces: Trace[], kept: Finding[], removed: Removed[]): Trace[] {
  return traces.flatMap((trace): Trace[] => {
    if (trace.matches || !trace.finding || kept.some((f) => f.title === trace.finding)) return [trace];
    const gone = removed.filter((r) => r.title === trace.finding);
    if (!gone.length) return [];
    if (trace.disputed || gone.some((r) => r.duplicate)) return [trace];
    return [{ ...trace, disputed: true, doubt: gone[0].reason }];
  });
}

/** 겹쳐서 뺀 이유가 이미 빠진 지적을 가리키면, 끝까지 따라가 최종으로 남은 지적의 제목으로 바꾼다. */
const DUPLICATE = /^(?:Same as )?"(.*)"(?: 지적과 |: )/;
export function settleReasons(removed: Removed[], kept: Finding[]): void {
  const target = (r: Removed) => r.duplicate ? DUPLICATE.exec(r.reason)?.[1] : undefined;
  const titles = new Set(kept.map((f) => f.title));
  for (const item of removed) {
    let title = target(item);
    const seen = new Set<string>();
    while (title && !titles.has(title) && !seen.has(title)) {
      seen.add(title);
      const next = removed.find((r) => r !== item && r.title === title && target(r) && target(r) !== title);
      title = next && target(next);
    }
    if (title && titles.has(title)) item.reason = item.reason.replace(DUPLICATE, () => say`"${title}" 지적과 `);
  }
}

const partial = (result: AgentResult): AgentResult => ({ ...result, strengths: result.strengths.slice(0, 1), opinions: {}, unsupported: [] });

const canJudgeTests = (project: CodeProject) => !project.single || project.files.some((f) => isSource(f) && isTest(f));

/** 글자 모양으로 찾은 코드 지적만 AI가 뒤집을 수 있다. 비밀 정보는 가려서 보내므로 AI가 확인할 수 없다. */
const canBeMistaken = (f: Finding) => f.how === 'tool' && f.where[0]?.line !== undefined && ['security', 'stability', 'quality', 'performance'].includes(f.criterion) && !f.fingerprint.startsWith('security:secret:');

function contentHash(code: CodePart[], docs: DocPart[]): string {
  const hash = createHash('sha256');
  for (const { project } of code) for (const file of project.files) hash.update(`${file.path}\0${file.text}\0`);
  for (const { document } of docs) hash.update(`${document.name}\0${document.text}\0`);
  return hash.digest('hex');
}

function kindOf(finding: Finding, items: InputItem[]): ItemKind {
  const kinds = [...new Set(items.map((i) => i.kind))];
  return kinds.find((kind) => CRITERIA[kind].some((c) => c.key === finding.criterion)) ?? kinds[0];
}

async function pool(jobs: (() => Promise<unknown>)[], size: number) {
  const queue = [...jobs];
  await Promise.all(Array.from({ length: Math.min(size, queue.length) }, async () => { for (let job = queue.shift(); job; job = queue.shift()) await job(); }));
}

const tail = (output: string) => redact(output.trim().split('\n').slice(-12).join('\n')).slice(-1200);

async function executeCommands(commands: RunCommand[], hasTests: boolean, run: Run, signal: AbortSignal) {
  const result = { findings: [] as Finding[], strengths: [] as Strength[], ran: 0, ranTests: false };
  for (const command of commands) {
    if (command.blocked) { run.note(say`"${command.command}"을 실행하지 못했습니다. ${command.blocked}`); continue; }
    run.log(say`${command.command} 실행 중`);
    try {
      const outcome = await runCommand(command, signal);
      // 도구가 설치되지 않은 것은 프로젝트의 결함이 아니다.
      if (outcome.code !== 0 && !outcome.timedOut && (outcome.code === 127 || outcome.code === 9009 || /No module named ['"]?pytest\b|command not found|is not recognized as/.test(outcome.output.slice(-2000)))) { run.note(say`"${command.command}"에 필요한 프로그램이 설치되어 있지 않아 실행하지 못했습니다. 감점하지 않았습니다.`); continue; }
      result.ran++;
      const test = command.role === 'test';
      if (test) result.ranTests = true;
      if (outcome.code === 0) { if (!test || hasTests) result.strengths.push({ title: test ? say('모든 자동 테스트가 통과함') : say`${command.label.replace(/ \(.*/, '')}를 통과함`, where: command.command }); run.log(say`${command.command} 통과`); continue; }
      result.findings.push(makeFinding({ rule: `command-${command.role}`, criterion: test ? 'tests' : 'function', severity: 'critical', title: outcome.timedOut ? say`${command.command}이(가) 5분 안에 끝나지 않음` : test ? say('자동 테스트가 실패함') : say('빌드나 타입 검사가 실패함'), where: [{ file: command.command }], how: 'run', evidence: tail(outcome.output),
        why: test ? say('이미 확인하기로 한 동작이 깨져 있습니다.') : say('배포할 프로그램을 만들 수 없거나 숨은 오류가 있습니다.'), fix: say('아래 출력에서 처음 나온 오류부터 고칩니다.') }));
      run.log(say`${command.command} 실패`, 'warn');
    } catch (error) { signal.throwIfAborted(); run.note(say`"${command.command}"을 실행하지 못했습니다. ${(error as Error).message}`); }
  }
  return result;
}

const describePage = (state: PageState) => `주소: ${state.url}\n제목: ${state.title}\n\n[글자]\n${state.text}\n\n[조작할 수 있는 요소]\n${state.elements.join('\n') || '없음'}`;

async function testScreens(target: string | RunCommand, run: Run, deps: Dependencies, explore: (state: PageState, tools: ExtraTool[], observations: string[]) => Promise<void>) {
  const result = { findings: [] as Finding[], strengths: [] as Strength[], ran: false };
  let server: Server | undefined;
  let browser: TestBrowser | undefined;
  const add = (input: Omit<Parameters<typeof makeFinding>[0], 'how'>) => result.findings.push(makeFinding({ ...input, how: 'run' }));
  try {
    let url = typeof target === 'string' ? target : '';
    if (typeof target !== 'string') {
      if (target.blocked) { run.note(say`"${target.command}"을 실행하지 못했습니다. ${target.blocked}`); return result; }
      run.log(say`${target.command} 실행 중`);
      server = await startServer(target, deps.signal);
      url = server.url;
      run.log(say`${url}에서 프로그램이 켜짐`);
    }
    browser = deps.createBrowser((address, image) => { run.progress.browser = { url: address, image }; run.emit(); });
    const first = await browser.open(url);
    result.ran = true;
    const observations = [describePage(first)];
    const visited = new Set<string>();
    const queue = [first.url, ...first.links.filter((link) => sameOrigin(link, first.url))].map((link) => link.split('#')[0]);
    const blank: string[] = [];
    for (const link of queue) {
      deps.signal.throwIfAborted();
      if (visited.size >= MAX_SMOKE_PAGES || visited.has(link) || /logout|signout|delete|remove|로그아웃/i.test(link)) continue;
      visited.add(link);
      run.log(say`${new URL(link).pathname} 화면을 확인함`);
      const state = visited.size === 1 ? first : await browser.open(link).catch((error: Error) => { observations.push(error.message); return null; });
      if (state && !state.text.trim() && !state.elements.length) blank.push(new URL(link).pathname);
    }
    const start = await browser.open(url);
    const tool = (name: string, description: string, properties: object, required: string[], describe: string, action: (input: Record<string, unknown>) => Promise<PageState>): ExtraTool => ({
      tool: { name, description, input_schema: { type: 'object', properties, required } }, describe,
      async run(input) { const before = browser!.problems.length; const state = await action(input); const fresh = browser!.problems.slice(before).map((p) => p.message); const text = redact(describePage(state) + (fresh.length ? `\n\n[새로 생긴 오류]\n${fresh.join('\n')}` : '')); observations.push(text); return text; },
    });
    const index = { type: 'integer', description: '조작할 요소의 번호' };
    await explore(start, [
      tool('browser_open', '실행 중인 프로그램의 다른 주소를 엽니다.', { url: { type: 'string' } }, ['url'], say('화면을 여는 중'), (i) => browser!.open(new URL(String(i.url), url).href)),
      tool('browser_click', '요소를 누르고 바뀐 화면을 돌려줍니다.', { index }, ['index'], say('버튼이나 링크를 누르는 중'), (i) => browser!.click(Number(i.index))),
      tool('browser_type', '입력칸을 비우고 글자를 넣거나 선택 상자의 값을 고릅니다.', { index, value: { type: 'string' } }, ['index', 'value'], say('값을 입력하는 중'), (i) => browser!.type(Number(i.index), String(i.value))),
    ], observations);
    const unique = (list: string[]) => [...new Set(list)];
    const crashes = unique(browser.problems.filter((p) => (p.status ?? 0) >= 500).map((p) => p.message));
    const missing = unique(browser.problems.filter((p) => p.status === 404).map((p) => p.message));
    const errors = unique(browser.problems.filter((p) => p.kind === 'error' && !/Failed to load resource|Content Security Policy|Electron Security/.test(p.message)).map((p) => p.message));
    const where = [{ file: say('실행 화면') }];
    if (blank.length) add({ rule: 'blank', criterion: 'function', severity: 'critical', title: say`빈 화면이 나오는 페이지 ${blank.length}개`, where: blank.map((file) => ({ file })), evidence: blank.join('\n'), why: say('사용자가 아무것도 할 수 없습니다.'), fix: say('브라우저 오류 기록을 보고 화면을 그리지 못하는 원인을 고칩니다.') });
    if (crashes.length) add({ rule: 'server-error', criterion: 'function', severity: 'critical', title: say`서버 오류가 나는 요청 ${crashes.length}개`, where, count: crashes.length, evidence: crashes.slice(0, 5).join('\n'), why: say('해당 기능이 동작하지 않습니다.'), fix: say('서버 기록에서 원인을 찾고 예외 상황을 처리합니다.') });
    if (missing.length) add({ rule: 'not-found', criterion: 'function', severity: 'minor', title: say`없는 주소로 보내는 요청 ${missing.length}개`, where, count: missing.length, evidence: missing.slice(0, 5).join('\n'), why: say('이미지가 빠지거나 링크가 동작하지 않습니다.'), fix: say('주소를 고치거나 필요 없는 요청을 지웁니다.') });
    if (errors.length) add({ rule: 'console-error', criterion: 'stability', severity: 'major', title: say`화면 오류 ${errors.length}종`, where, count: errors.length, evidence: errors.slice(0, 5).join('\n').slice(0, 1200), why: say('일부 기능이 멈추거나 잘못 표시될 수 있습니다.'), fix: say('오류 문구에 나온 파일과 줄부터 고칩니다.') });
    if (!result.findings.length) result.strengths.push({ title: say('실행한 화면에서 오류가 없음'), where: say`화면 ${visited.size}개 확인` });
  } catch (error) {
    deps.signal.throwIfAborted();
    if (error instanceof ServerError) {
      result.ran = true;
      add({ rule: 'not-started', criterion: 'function', severity: 'critical', title: say('프로그램이 켜지지 않음'), where: [{ file: (target as RunCommand).command }], evidence: tail(error.output) || error.message, why: error.message, fix: say('아래 출력의 오류를 해결합니다. 환경 변수나 DB가 필요하면 준비한 뒤 다시 검사합니다.') });
      run.log(say`프로그램이 켜지지 않음: ${error.message}`, 'warn');
    } else run.note(say`화면을 테스트하지 못했습니다. ${(error as Error).message}`);
  } finally { browser?.close(); server?.stop(); }
  return result;
}

function sameOrigin(link: string, base: string): boolean { try { return new URL(link).origin === new URL(base).origin; } catch { return false; } }
