import { cp, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * 便携版打包：把已构建的 dist 与 Electron 运行时组装成免安装目录。
 * 前置：npm run build；用法：npm run pack:win。
 * 产物：release/纸游的工作站-win32-x64/纸游的工作站.exe（双击即用，数据仍在用户目录）。
 */

const root = path.resolve(import.meta.dirname, '..');
const productName = '纸游的工作站';
const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));

async function assertFile(file, hint) {
  try {
    await stat(file);
  } catch {
    throw new Error(`缺少构建产物 ${path.relative(root, file)}；请先执行 npm run build（${hint}）`);
  }
}

const distDir = path.join(root, 'dist');
await assertFile(path.join(distDir, 'main', 'main.cjs'), '主进程');
await assertFile(path.join(distDir, 'preload', 'preload.cjs'), 'preload');
await assertFile(path.join(distDir, 'renderer', 'index.html'), 'renderer');
await assertFile(path.join(distDir, 'mcp', 'server.cjs'), 'MCP');

const electronDir = path.join(root, 'node_modules', 'electron', 'dist');
const sourceExeName = process.platform === 'win32' ? 'electron.exe' : 'electron';
const sourceExe = path.join(electronDir, sourceExeName);
try {
  await stat(sourceExe);
} catch {
  throw new Error('未找到 Electron 运行时（node_modules/electron/dist）；请先执行 npm install 或 node node_modules/electron/install.js');
}

const releaseRoot = path.join(root, 'release');
const outDir = path.join(releaseRoot, `${productName}-${process.platform}-${process.arch}`);
const exeName = process.platform === 'win32' ? `${productName}.exe` : productName;

await rm(outDir, { recursive: true, force: true });
await mkdir(releaseRoot, { recursive: true });
await cp(electronDir, outDir, { recursive: true });
await rm(path.join(outDir, 'resources', 'default_app.asar'), { force: true });
await rm(path.join(outDir, 'debug.log'), { force: true });
await rename(path.join(outDir, sourceExeName), path.join(outDir, exeName));

const appDir = path.join(outDir, 'resources', 'app');
await mkdir(appDir, { recursive: true });
await cp(distDir, path.join(appDir, 'dist'), { recursive: true });
await writeFile(
  path.join(appDir, 'package.json'),
  `${JSON.stringify(
    {
      name: pkg.name,
      version: pkg.version,
      description: pkg.description,
      private: true,
      main: 'dist/main/main.cjs',
    },
    null,
    2,
  )}\n`,
  'utf8',
);

await writeFile(
  path.join(outDir, '启动说明.txt'),
  [
    '纸游的工作站（screenplay-studio）便携版',
    '',
    '启动方式：双击本目录下的「纸游的工作站.exe」。',
    '',
    '说明：',
    '- 免安装；可整体复制本目录到其他位置或 U 盘使用。',
    '- 项目文件保存在你选择的项目文件夹中（project.json + scripts/*.screenplay）。',
    '- 日志与设置保存在系统用户数据目录（%APPDATA%/screenplay-studio）。',
    '',
  ].join('\r\n'),
  'utf8',
);

console.log(`[pack] 便携版已生成：${path.relative(root, path.join(outDir, exeName))}`);
console.log(`[pack] 目录：${path.relative(root, outDir)}`);