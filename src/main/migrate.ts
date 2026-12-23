import { cp, readdir, stat } from 'node:fs/promises';
import path from 'node:path';

/** 이름을 바꾸기 전(QA Agent)의 리포트와 내 스킬을 처음 한 번 복사한다. 원본은 지우지 않는다. */
export async function migrateOldData(oldDirectory: string, newDirectory: string): Promise<void> {
  for (const name of ['reports', 'skills']) {
    const source = path.join(oldDirectory, name);
    const target = path.join(newDirectory, name);
    const exists = await stat(source).then((s) => s.isDirectory(), () => false);
    if (!exists || (await readdir(target).catch(() => [])).length) continue;
    await cp(source, target, { recursive: true, force: false });
  }
}
