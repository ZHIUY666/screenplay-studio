import { describe, expect, it } from 'vitest';
import {
  isManualVersionFileName,
  isSafeBackupFileName,
  isSafeManualVersionMetaFileName,
  isSafeOpaqueId,
  isSafeScriptFileName,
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
