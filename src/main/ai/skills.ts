import { mkdir, readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { language, say } from '../../shared/lang.ts';

export interface Skill { file: string; name: string; agent: string; criteria: string; body: string }

/** 언어나 분야에서 자주 나는 문제. 검사할 자료에 해당할 때만 에이전트에게 준다. */
export interface Knowledge { name: string; agents: string[]; kinds: string[]; extensions: string[]; match?: RegExp; body: string }

const MAX_SKILL_CHARS = 30_000;

function parseFile(text: string) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(text);
  const meta = Object.fromEntries((match?.[1] ?? '').split(/\r?\n/).map((line) => { const at = line.indexOf(':'); return [line.slice(0, at).trim(), line.slice(at + 1).trim()]; }));
  return { meta: meta as Record<string, string | undefined>, body: (match?.[2] ?? text).trim() };
}

export function parseSkill(file: string, text: string): Skill {
  const { meta, body } = parseFile(text);
  if (!meta.agent || !body) throw new Error(say`${path.basename(file)}: 맨 위 --- 사이에 agent 항목과 본문이 필요합니다.`);
  return { file, name: meta.name || path.basename(file, '.md'), agent: meta.agent, criteria: meta.criteria ?? '', body: body.slice(0, MAX_SKILL_CHARS) };
}

export async function loadSkills(directory: string): Promise<{ skills: Skill[]; errors: string[] }> {
  const skills: Skill[] = [];
  const errors: string[] = [];
  const files = (await readdir(directory).catch(() => [])).filter((f) => f.endsWith('.md') && f !== 'README.md').sort();
  for (const file of files) {
    try { skills.push(parseSkill(file, await readFile(path.join(directory, file), 'utf8'))); } catch (error) { errors.push((error as Error).message); }
  }
  return { skills, errors };
}

const list = (value?: string) => (value ?? '').split(',').map((v) => v.trim()).filter(Boolean);

export function parseKnowledge(file: string, text: string): Knowledge {
  const { meta, body } = parseFile(text);
  if (!meta.agents || !body || !(meta.extensions || meta.match)) throw new Error(say`${path.basename(file)}: agents와 본문, 그리고 extensions나 match가 필요합니다.`);
  const pattern = meta.match?.replace(/^\(\?i\)/, '');
  return { name: meta.name || path.basename(file, '.md'), agents: list(meta.agents), kinds: meta.kinds ? list(meta.kinds) : ['code'], extensions: list(meta.extensions),
    match: pattern ? new RegExp(pattern, pattern === meta.match ? 'm' : 'mi') : undefined, body };
}

export async function loadKnowledge(directory: string): Promise<Knowledge[]> {
  const files = (await readdir(directory)).filter((f) => f.endsWith('.md')).sort();
  return Promise.all(files.map(async (file) => parseKnowledge(file, await readFile(path.join(directory, file), 'utf8'))));
}

/** 자료의 확장자와 내용을 보고 해당하는 지식을 고른다. */
export function chooseKnowledge(all: Knowledge[], files: { kind: string; name: string; text: string }[]): Knowledge[] {
  return all.filter((k) => files.some((f) => k.kinds.includes(f.kind) && (!k.extensions.length || k.extensions.some((e) => f.name.toLowerCase().endsWith(e))) && (!k.match || k.match.test(f.text))));
}

export const SKILL_GUIDE = `# 내 스킬 추가하기

이 폴더에 .md 파일을 넣으면 해당 전문 에이전트가 기본 지침에 더해 이 내용도 따릅니다.
다음 검사부터 바로 적용됩니다. 이 README.md는 읽지 않습니다.

---
name: 우리 팀 보안 규칙
agent: security
---

- 모든 API는 requireLogin을 거쳐야 합니다. 없으면 critical로 보고합니다.

위처럼 작성합니다. agent에 쓸 수 있는 값:
security(보안), stability(안정성·기능), rules(규칙 계산), probe(실행 확인), contracts(파일 사이의 연결), second(놓친 문제 탐색), quality(코드 구조), performance(성능), tests(테스트),
alignment(기획 대조), plan(기획 검토), plan_spec(요구사항), paper(논문 실험), paper_review(논문 구성), doc(글 검토), runtime(실행 테스트), verify(검증)
`;

const SKILL_GUIDE_EN = `# Add your own skills

Put .md files in this folder and the matching specialist agent will follow them on top of its built-in instructions.
They apply from the next review. This README.md is not read.

---
name: Our team's security rules
agent: security
---

- Every API must go through requireLogin. If one does not, report it as critical.

Write each file like the example above. Values you can use for agent:
security, stability (stability and features), rules (rule calculation), probe (running code to check), contracts (links between files), second (looking for missed problems), quality (code structure), performance, tests,
alignment (comparing with the plan), plan (plan review), plan_spec (requirements), paper (paper experiments), paper_review (paper structure), doc (text review), runtime (testing the running program), verify (verification)
`;

export async function ensureUserSkillFolder(directory: string): Promise<void> {
  await mkdir(directory, { recursive: true });
  const { writeFile } = await import('node:fs/promises');
  await writeFile(path.join(directory, 'README.md'), language() === 'en' ? SKILL_GUIDE_EN : SKILL_GUIDE, { flag: 'wx' }).catch((error: NodeJS.ErrnoException) => { if (error.code !== 'EEXIST') throw error; });
}
