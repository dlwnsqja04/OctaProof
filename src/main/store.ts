import { mkdir, readdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Report, ReportSummary } from '../shared/types.ts';
import { say } from '../shared/lang.ts';

const ID = /^[0-9a-f-]{36}$/;

/** 리포트를 JSON 파일로 보관한다. 임시 파일에 쓴 뒤 이름을 바꿔 중간에 꺼져도 깨지지 않게 한다. */
export class ReportStore {
  constructor(private readonly directory: string) {}
  private file(id: string) { if (!ID.test(id)) throw new Error(say('잘못된 리포트 번호입니다.')); return path.join(this.directory, `${id}.json`); }

  async save(report: Report): Promise<void> {
    await mkdir(this.directory, { recursive: true });
    const target = this.file(report.id);
    await writeFile(`${target}.tmp`, JSON.stringify(report), { mode: 0o600 });
    await rename(`${target}.tmp`, target);
  }
  async get(id: string): Promise<Report> {
    try { return JSON.parse(await readFile(this.file(id), 'utf8')) as Report; } catch (error) {
      throw new Error((error as NodeJS.ErrnoException).code === 'ENOENT' ? say('리포트를 찾을 수 없습니다.') : say`리포트를 열지 못했습니다. ${(error as Error).message}`);
    }
  }
  async all(): Promise<Report[]> {
    const names = (await readdir(this.directory).catch(() => [])).filter((n) => n.endsWith('.json'));
    const loaded = await Promise.all(names.map((n) => this.get(n.slice(0, -5)).catch(() => null)));
    return loaded.filter((r): r is Report => r !== null).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  async list(): Promise<ReportSummary[]> { return (await this.all()).map((r) => ({ id: r.id, projectName: r.projectName, round: r.round, createdAt: r.createdAt, score: r.sections[0]?.score ?? null })); }
  async remove(id: string): Promise<void> { await unlink(this.file(id)); }
}
