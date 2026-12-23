import path from 'node:path';
import type { CodeFile } from '../intake.ts';

const SCRIPT = /\.(tsx?|jsx?|mjs|cjs|vue|svelte)$/;
const stem = (file: string) => file.replace(/\.[^./]+$/, '');

/** 이 파일이 불러 쓰는 프로젝트 안의 파일 */
function importsOf(file: CodeFile, files: CodeFile[], byStem: Map<string, CodeFile[]>): CodeFile[] {
  const folder = path.posix.dirname(file.path);
  const endingWith = (target: string) => files.filter((f) => stem(f.path) === target || stem(f.path).endsWith(`/${target}`));
  if (SCRIPT.test(file.path)) {
    return [...file.text.matchAll(/(?:\bfrom|\bimport|\brequire)\s*\(?\s*['"]((?:\.{1,2}|[@~])\/[^'"]+)['"]/g)].flatMap(([, target]) => {
      const names = (base: string) => [base, stem(base), `${base}/index`];
      if (!target.startsWith('.')) return names(target.slice(2)).flatMap(endingWith);
      return names(path.posix.join(folder, target)).flatMap((name) => byStem.get(name) ?? []);
    });
  }
  if (file.path.endsWith('.py')) {
    return [...file.text.matchAll(/^[ \t]*(?:from[ \t]+(\.*)([\w.]*)[ \t]+import[ \t]+(\([^)]*\)|[^\n#]+)|import[ \t]+([\w., \t]+))/gm)].flatMap(([, dots, module, names, plain]) => {
      if (plain) return plain.split(',').flatMap((name) => endingWith(name.trim().split(/\s+/)[0].replaceAll('.', '/')));
      const base = module.replaceAll('.', '/');
      const children = names.replace(/[()]/g, '').split(',').map((name) => name.trim().split(/\s+/)[0]).filter(Boolean);
      const targets = [base, ...children.map((name) => (base ? `${base}/${name}` : name))].filter(Boolean);
      if (!dots) return targets.flatMap(endingWith);
      const from = path.posix.join(folder, ...Array<string>(dots.length - 1).fill('..'));
      return targets.flatMap((target) => byStem.get(path.posix.join(from, target)) ?? []);
    });
  }
  // 나머지 언어는 파일 이름과 같은 타입 이름이 나오는지로 판단한다.
  const words = new Set(file.text.match(/[A-Za-z_]\w*/g));
  return files.filter((f) => path.extname(f.path) === path.extname(file.path)
    && (words.has(path.posix.basename(stem(f.path))) || (file.path.endsWith('.go') && path.posix.dirname(f.path) === folder)));
}

/** 테스트가 직접 또는 거쳐서 불러 쓰는 파일의 경로 */
export function reachedByTests(testFiles: CodeFile[], files: CodeFile[]): Set<string> {
  const byStem = new Map<string, CodeFile[]>();
  for (const file of files) byStem.set(stem(file.path), [...(byStem.get(stem(file.path)) ?? []), file]);
  const reached = new Set(testFiles.map((f) => f.path));
  const queue = [...testFiles];
  for (let file = queue.pop(); file; file = queue.pop()) {
    for (const next of importsOf(file, files, byStem)) {
      if (reached.has(next.path)) continue;
      reached.add(next.path);
      queue.push(next);
    }
  }
  for (const file of testFiles) reached.delete(file.path);
  return reached;
}
