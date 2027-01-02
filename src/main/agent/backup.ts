import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * 豆包 CLI 修改模式执行前的安全快照。
 *
 * 快照位置：`<userDataDir>/doubao-cli-backups/<projectId>/<timestamp>/`。
 * 仅复制项目内 `project.json`、`scripts/` 与 `storyboards/` 下的
 * `.screenplay` / `.storyboard` / `.json` / `.csv` 文件；
 * 跳过 `.backup` / `.trash` / `.git` / `node_modules` 与符号链接，
 * 限制文件数与总大小；失败抛错，由运行时中止本次 modify 执行。
 */

export interface DoubaoBackupResult {
  readonly snapshotName: string;
}

export interface BackupFs {
  readonly existsSync: (p: string) => boolean;
  readonly mkdirSync: (p: string, options: { readonly recursive: boolean }) => void;
  readonly copyFileSync: (src: string, dest: string) => void;
  readonly readdirSync: (dir: string) => readonly string[];
  readonly statSync: (p: string) => {
    readonly isFile: () => boolean;
    readonly isDirectory: () => boolean;
    readonly isSymbolicLink: () => boolean;
    readonly size: number;
  };
}

const BACKUP_EXTENSIONS = ['.screenplay', '.storyboard', '.json', '.csv'];
const SKIP_DIR_NAMES = new Set(['.backup', '.trash', '.git', 'node_modules']);
const DEFAULT_MAX_FILES = 2000;
const DEFAULT_MAX_BYTES = 50 * 1024 * 1024;

export interface DoubaoBackupFactoryOptions {
  readonly userDataDir: string;
  readonly now?: () => number;
  readonly fs?: BackupFs;
  readonly maxFiles?: number;
  readonly maxBytes?: number;
}

function isValidProjectId(projectId: string): boolean {
  return projectId !== '' && !projectId.includes('\\') && !projectId.includes('/') && projectId !== '..' && projectId !== '.';
}

/** 创建可注入文件系统的备份函数；测试可注入 fake fs / 时钟。 */
export function createDoubaoCliBackup(options: DoubaoBackupFactoryOptions): {
  readonly backup: (projectId: string, dir: string) => Promise<DoubaoBackupResult | null>;
} {
  const fs: BackupFs = options.fs ?? { existsSync, mkdirSync, copyFileSync, readdirSync, statSync };
  const now = options.now ?? (() => Date.now());
  const maxFiles = options.maxFiles ?? DEFAULT_MAX_FILES;
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;

  async function backup(projectId: string, dir: string): Promise<DoubaoBackupResult | null> {
    if (!isValidProjectId(projectId)) return null;
    const stamp = new Date(now()).toISOString().replace(/[:.]/g, '-');
    const snapshotDir = resolve(options.userDataDir, 'doubao-cli-backups', projectId, stamp);
    fs.mkdirSync(snapshotDir, { recursive: true });

    let copiedFiles = 0;
    let copiedBytes = 0;
    const copyFile = (src: string, dest: string): void => {
      const stat = fs.statSync(src);
      if (stat.isSymbolicLink() || !stat.isFile()) return;
      const size = stat.size;
      if (copiedFiles >= maxFiles || copiedBytes + size > maxBytes) {
        throw new Error('快照超出文件数或体积上限，已中止本次修改任务。');
      }
      fs.mkdirSync(resolve(dest, '..'), { recursive: true });
      fs.copyFileSync(src, dest);
      copiedFiles += 1;
      copiedBytes += size;
    };

    const projectJson = resolve(dir, 'project.json');
    if (fs.existsSync(projectJson)) copyFile(projectJson, resolve(snapshotDir, 'project.json'));

    for (const subtree of ['scripts', 'storyboards']) {
      walkDir(resolve(dir, subtree), resolve(snapshotDir, subtree), copyFile, fs);
    }

    if (copiedFiles === 0) return null;
    return { snapshotName: stamp };
  }

  return { backup };
}

function walkDir(
  sourceDir: string,
  destDir: string,
  copyFile: (src: string, dest: string) => void,
  fs: BackupFs,
): void {
  if (!fs.existsSync(sourceDir)) return;
  const entries = fs.readdirSync(sourceDir);
  for (const entry of entries) {
    if (SKIP_DIR_NAMES.has(entry)) continue;
    const src = resolve(sourceDir, entry);
    const stat = fs.statSync(src);
    if (stat.isSymbolicLink()) continue;
    if (stat.isDirectory()) {
      walkDir(src, resolve(destDir, entry), copyFile, fs);
      continue;
    }
    const lower = entry.toLowerCase();
    if (!BACKUP_EXTENSIONS.some((ext) => lower.endsWith(ext))) continue;
    copyFile(src, resolve(destDir, entry));
  }
}
