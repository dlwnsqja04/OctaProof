import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { flipFuses, FuseV1Options, FuseVersion } from '@electron/fuses';
import { packager } from '@electron/packager';

const [platform, arch] = process.argv.slice(2);
const testBuild = process.argv.includes('--test-build');
if (!['darwin', 'win32', 'linux'].includes(platform) || !['arm64', 'x64'].includes(arch)) throw new Error('사용법: node scripts/package.mjs <darwin|win32> <arm64|x64>');

const root = path.resolve(import.meta.dirname, '..');
const keep = /^\/(dist|skills|node_modules|package\.json)(\/|$)/;
const [output] = await packager({
  dir: root, out: path.join(root, 'release'), overwrite: true, platform, arch, name: 'OctaProof', asar: true, prune: true, quiet: true,
  icon: path.join(root, 'assets', 'icon'), appBundleId: 'com.junbeom.octaproof', appCategoryType: 'public.app-category.developer-tools', appCopyright: '준범',
  // @napi-rs/canvas는 그림 렌더링용 선택 패키지라 글자 추출에는 필요 없다.
  ignore: (file) => file !== '' && (!keep.test(file) || /^\/node_modules\/(@napi-rs|\.)/.test(file) || /\.map$/.test(file)),
  extendInfo: { LSMinimumSystemVersion: '12.0', CFBundleDisplayName: 'OctaProof', NSDocumentsFolderUsageDescription: '검사할 파일을 읽습니다.', NSDesktopFolderUsageDescription: '검사할 파일을 읽습니다.', NSDownloadsFolderUsageDescription: '검사할 파일을 읽습니다.' },
});

const application = platform === 'darwin' ? path.join(output, 'OctaProof.app') : output;
const executable = platform === 'darwin' ? application : path.join(output, platform === 'win32' ? 'OctaProof.exe' : 'OctaProof');
if (!testBuild) {
  // 배포한 앱을 일반 Node.js처럼 실행하거나 디버거를 붙이는 통로를 막는다.
  await flipFuses(executable, { version: FuseVersion.V1, resetAdHocDarwinSignature: false, [FuseV1Options.RunAsNode]: false, [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false, [FuseV1Options.EnableNodeCliInspectArguments]: false, [FuseV1Options.OnlyLoadAppFromAsar]: true });
}
if (platform === 'darwin') {
  // 개발자 인증서가 없으므로 임시(ad-hoc) 서명한다. 애플 실리콘은 서명이 없는 앱을 실행하지 않는다.
  if (process.platform === 'darwin') execFileSync('codesign', ['--force', '--deep', '--sign', '-', application], { stdio: 'inherit' });
  else execFileSync('rcodesign', ['sign', application], { stdio: 'ignore' });
}
if (!testBuild) {
  const name = `OctaProof-${platform === 'darwin' ? 'mac' : 'windows'}-${arch}.zip`;
  const target = path.join(root, 'release', name);
  await mkdir(path.dirname(target), { recursive: true });
  if (existsSync(target)) await rm(target);
  if (process.platform === 'win32') execFileSync('powershell', ['-NoProfile', '-Command', `Compress-Archive -Path '${output}' -DestinationPath '${target}'`], { stdio: 'inherit' });
  else execFileSync('zip', ['-qry', target, platform === 'darwin' ? 'OctaProof.app' : path.basename(output)], { cwd: platform === 'darwin' ? output : path.dirname(output) });
  console.log(target);
} else console.log(output);
