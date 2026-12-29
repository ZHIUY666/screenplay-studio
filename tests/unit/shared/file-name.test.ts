import { describe, expect, it } from 'vitest';
import {
  isManualStoryboardVersionFileName,
  isManualVersionFileName,
  isSafeBackupFileName,
  isSafeManualVersionMetaFileName,
  isSafeOpaqueId,
  isSafeScriptFileName,
  isStoryboardVersionFileName,
  slugifyScriptBaseName,
  uniqueScriptFileName,
} from '@shared/file-name';

describe('isSafeScriptFileName', () => {
  it('接受合法文件名（含中文与空格）', () => {
    expect(isSafeScriptFileName('夜班.screenplay')).toBe(true);
    expect(isSafeScriptFileName('a b.screenplay')).toBe(true);
    expect(isSafeScriptFileName('你好 世界.screenplay')).toBe(true);
  });

  it('拒绝路径穿越', () => {
    expect(isSafeScriptFileName('../x.screenplay')).toBe(false);
  });

  it('拒绝子目录路径', () => {
    expect(isSafeScriptFileName('a/b.screenplay')).toBe(false);
  });

  it('拒绝隐藏文件', () => {
    expect(isSafeScriptFileName('.hidden.screenplay')).toBe(false);
  });

  it('拒绝无扩展名', () => {
    expect(isSafeScriptFileName('夜班')).toBe(false);
    expect(isSafeScriptFileName('夜班.txt')).toBe(false);
  });

  it('拒绝空白主体', () => {
    expect(isSafeScriptFileName(' .screenplay')).toBe(false);
    expect(isSafeScriptFileName('')).toBe(false);
  });
});

describe('isSafeBackupFileName', () => {
  it('接受时间戳文件名', () => {
    expect(isSafeBackupFileName('20261226_103012.screenplay')).toBe(true);
  });

  it('拒绝路径与隐藏文件', () => {
    expect(isSafeBackupFileName('../x.screenplay')).toBe(false);
    expect(isSafeBackupFileName('.hidden.screenplay')).toBe(false);
  });
});

describe('isManualVersionFileName / isSafeManualVersionMetaFileName', () => {
  it('接受手动版本快照名与 sidecar 名', () => {
    expect(isManualVersionFileName('v-20260101T103012-000Z.screenplay')).toBe(true);
    expect(isSafeManualVersionMetaFileName('v-20260101T103012-000Z.screenplay.meta.json')).toBe(
      true,
    );
  });

  it('拒绝自动备份名、穿越名、隐藏文件与非 sidecar 后缀', () => {
    expect(isManualVersionFileName('20260101T103012-000Z.screenplay')).toBe(false);
    expect(isManualVersionFileName('../v-x.screenplay')).toBe(false);
    expect(isSafeManualVersionMetaFileName('v-x.screenplay.json')).toBe(false);
    expect(isSafeManualVersionMetaFileName('v-x.meta.json')).toBe(false);
  });
});

describe('isStoryboardVersionFileName / isManualStoryboardVersionFileName', () => {
  it('接受自动快照、历史安全备份与手动版本名', () => {
    expect(isStoryboardVersionFileName('autosave.storyboard')).toBe(true);
    expect(isStoryboardVersionFileName('storyboard-v-20260101-103012-000.storyboard')).toBe(true);
    expect(isStoryboardVersionFileName('sb-v-2026-01-01T10-30-12-000Z.storyboard')).toBe(true);
    expect(isStoryboardVersionFileName('sb-v-2026-01-01T10-30-12-000Z-1.storyboard')).toBe(true);
  });

  it('拒绝穿越、隐藏文件、任意 .storyboard、meta 与非法扩展名', () => {
    expect(isStoryboardVersionFileName('../autosave.storyboard')).toBe(false);
    expect(isStoryboardVersionFileName('a/autosave.storyboard')).toBe(false);
    expect(isStoryboardVersionFileName('.hidden.storyboard')).toBe(false);
    expect(isStoryboardVersionFileName('random.storyboard')).toBe(false);
    expect(isStoryboardVersionFileName('sp_01.storyboard')).toBe(false);
    expect(isStoryboardVersionFileName('sb-v-x.storyboard.meta.json')).toBe(false);
    expect(isStoryboardVersionFileName('autosave.storyboard.meta.json')).toBe(false);
    expect(isStoryboardVersionFileName('')).toBe(false);
  });

  it('手动分镜版本仅匹配 sb-v-* 前缀', () => {
    expect(isManualStoryboardVersionFileName('sb-v-2026-01-01T10-30-12-000Z.storyboard')).toBe(
      true,
    );
    expect(isManualStoryboardVersionFileName('autosave.storyboard')).toBe(false);
    expect(isManualStoryboardVersionFileName('storyboard-v-20260101-103012-000.storyboard')).toBe(
      false,
    );
    expect(isManualStoryboardVersionFileName('sb-v-../x.storyboard')).toBe(false);
  });
});

describe('isSafeOpaqueId', () => {
  it('接受字母数字下划线与短横线', () => {
    expect(isSafeOpaqueId('sp_01J9Z3K2Q7')).toBe(true);
    expect(isSafeOpaqueId('a-b_C')).toBe(true);
  });

  it('拒绝空串、过长与非法字符', () => {
    expect(isSafeOpaqueId('')).toBe(false);
    expect(isSafeOpaqueId('a b')).toBe(false);
    expect(isSafeOpaqueId('a/b')).toBe(false);
  });
});

describe('slugifyScriptBaseName', () => {
  it('把标题转为安全主体，空结果回退 untitled', () => {
    expect(slugifyScriptBaseName('abc 123')).toBe('abc-123');
    expect(slugifyScriptBaseName('a/b')).toBe('ab');
    expect(slugifyScriptBaseName('   ')).toBe('untitled');
  });
});

describe('uniqueScriptFileName', () => {
  it('无重名时生成基础文件名', () => {
    expect(uniqueScriptFileName('夜班剧场', [])).toBe('夜班剧场.screenplay');
  });

  it('基础名已存在时追加 -2', () => {
    expect(uniqueScriptFileName('夜班剧场', ['夜班剧场.screenplay'])).toBe('夜班剧场-2.screenplay');
  });

  it('-2 也被占用时继续递增到 -3', () => {
    expect(uniqueScriptFileName('夜班剧场', ['夜班剧场.screenplay', '夜班剧场-2.screenplay'])).toBe(
      '夜班剧场-3.screenplay',
    );
  });

  it('只按完整文件名比对，不影响其它剧本', () => {
    expect(uniqueScriptFileName('夜班剧场', ['另一部.screenplay'])).toBe('夜班剧场.screenplay');
  });

  it('空白标题回退 untitled 并重名递增', () => {
    expect(uniqueScriptFileName('   ', ['untitled.screenplay'])).toBe('untitled-2.screenplay');
  });
});
