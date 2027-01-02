import { describe, expect, it } from 'vitest';
import { createDoubaoCliBackup, type BackupFs } from '../../../src/main/agent/backup';

function makeFakeFs(): { fs: BackupFs; copied: string[]; madeDirs: string[] } {
  const copied: string[] = [];
  const madeDirs: string[] = [];
  const dirEntries: Record<string, string[]> = {
    '/proj': ['project.json', 'scripts', 'storyboards'],
    '/proj/scripts': ['main.screenplay', 'node_modules'],
    '/proj/scripts/node_modules': ['evil.js'],
    '/proj/storyboards': ['main.storyboard', '.backup'],
    '/proj/storyboards/.backup': ['old.storyboard'],
  };
  const sizes: Record<string, number> = {
    '/proj/project.json': 10,
    '/proj/scripts/main.screenplay': 20,
    '/proj/scripts/node_modules/evil.js': 999,
    '/proj/storyboards/main.storyboard': 30,
    '/proj/storyboards/.backup/old.storyboard': 999,
  };
  const norm = (p: string): string => p.replace(/^[A-Za-z]:/, '').replace(/\\/g, '/');
  const fs: BackupFs = {
    existsSync: (p) => {
      const n = norm(p);
      return dirEntries[n] !== undefined || sizes[n] !== undefined;
    },
    mkdirSync: (p) => madeDirs.push(p),
    copyFileSync: (src) => copied.push(norm(src)),
    readdirSync: (p) => dirEntries[norm(p)] ?? [],
    statSync: (p) => {
      const n = norm(p);
      return {
        isFile: () => sizes[n] !== undefined,
        isDirectory: () => dirEntries[n] !== undefined,
        isSymbolicLink: () => false,
        size: sizes[n] ?? 0,
      };
    },
  };
  return { fs, copied, madeDirs };
}

describe('doubao-cli 修改前快照', () => {
  it('复制 project.json / scripts / storyboards 下的受支持文件，跳过 node_modules 与 .backup', async () => {
  const { fs, copied } = makeFakeFs();
  const backup = createDoubaoCliBackup({ userDataDir: '/user', fs, now: () => 1_700_000_000_000 }).backup;
  const result = await backup('prj_x', '/proj');
  expect(result?.snapshotName).toBeTruthy();
  expect(copied).toContain('/proj/project.json');
  expect(copied).toContain('/proj/scripts/main.screenplay');
  expect(copied).toContain('/proj/storyboards/main.storyboard');
  expect(copied).not.toContain('/proj/scripts/node_modules/evil.js');
  expect(copied).not.toContain('/proj/storyboards/.backup/old.storyboard');
});

  it('非法 projectId 返回 null，不创建快照', async () => {
    const { fs, copied, madeDirs } = makeFakeFs();
    const backup = createDoubaoCliBackup({ userDataDir: '/user', fs }).backup;
    const result = await backup('../escape', '/proj');
    expect(result).toBeNull();
    expect(copied).toHaveLength(0);
    expect(madeDirs).toHaveLength(0);
  });
});
