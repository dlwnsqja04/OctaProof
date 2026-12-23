import { readFileSync } from 'node:fs';
import path from 'node:path';
import react from '@vitejs/plugin-react';
const page = (name) => path.resolve(import.meta.dirname, 'src/renderer', name);
const { version } = JSON.parse(readFileSync(path.resolve(import.meta.dirname, 'package.json'), 'utf8'));
export default { define: { __APP_VERSION__: JSON.stringify(version) }, root: 'src/renderer', base: './', plugins: [react()], build: { outDir: '../../dist/renderer', emptyOutDir: true, chunkSizeWarningLimit: 4000, target: 'esnext', rollupOptions: { input: { index: page('index.html'), pdf: page('pdf.html') } } } };
