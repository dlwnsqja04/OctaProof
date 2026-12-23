import { build } from 'esbuild';
import { build as buildPage } from 'vite';
import { rm } from 'node:fs/promises';

await rm('dist', { recursive: true, force: true });
const common = { bundle: true, platform: 'node', format: 'cjs', target: 'node24', external: ['electron', 'pdfjs-dist', 'pdfjs-dist/*'], legalComments: 'none' };
await build({ ...common, entryPoints: ['src/main/index.ts'], outfile: 'dist/main/index.cjs' });
await build({ ...common, entryPoints: ['src/preload/index.ts'], outfile: 'dist/preload/index.cjs' });
await buildPage({ configFile: 'vite.config.mjs', logLevel: 'warn' });
console.log('빌드 완료');
