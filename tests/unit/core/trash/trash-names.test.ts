import { describe, expect, it } from 'vitest';
import { parseProjectTrashName, parseScriptTrashName } from '@core/trash/trash-names';

describe('parseScriptTrashName', () => {
  it('解析正常条目名：stamp 按 base36 解码为删除时间', () => {
    const deletedAtMs = 1_700_000_000_000;
    const stamp = deletedAtMs.toString(36);
    const result = parseScriptTrashName(`${stamp}__夜班.screenplay`);
    expect(result).toEqual({ originalFileName: '夜班.screenplay', deletedAtMs });
  });

  it('解析带计数器的条目名', () => {
    const deletedAtMs = 1_700_000_000_000;
    const stamp = deletedAtMs.toString(36);
    const result = parseScriptTrashName(`${stamp}-3__night-shift.screenplay`);
    expect(result).toEqual({ originalFileName: 'night-shift.screenplay', deletedAtMs });
  });

  it('原文件名含多个 __ 时以第一个 __ 切分', () => {
    const result = parseScriptTrashName('abc123__foo__bar.screenplay');
    expect(result?.originalFileName).toBe('foo__bar.screenplay');
  });

  it('stamp 无法解码为正有限时间戳时回退 null（调用方回退 mtimeMs）', () => {
    const result = parseScriptTrashName('0__x.screenplay');
    expect(result).toEqual({ originalFileName: 'x.screenplay', deletedAtMs: null });
  });

  it.each([
    'abc!__x.screenplay', // 非法前缀字符
    '-1__x.screenplay', // 前缀以连字符开头
    'abc-x__x.screenplay', // 计数器非纯数字
    '__x.screenplay', // 缺前缀
    'abc__', // 缺原文件名
    'abc__x.txt', // 非 .screenplay
    'abc__../x.screenplay', // 路径穿越
    'abc__a/b.screenplay', // 子目录路径
    'abc__\\x.screenplay', // 反斜杠穿越
    '.abc__x.screenplay', // 隐藏文件
    'abc__x..screenplay', // 含 ..
  ])('拒绝非法条目名：%s', (trashName) => {
    expect(parseScriptTrashName(trashName)).toBeNull();
  });
});

describe('parseProjectTrashName', () => {
  it('解析普通目录名：末尾 stamp 按 base36 解码', () => {
    const deletedAtMs = 1_700_000_000_000;
    const stamp = deletedAtMs.toString(36);
    const result = parseProjectTrashName(`my-project-${stamp}`);
    expect(result).toEqual({ folderName: 'my-project', deletedAtMs });
  });

  it('解析带计数器的目录名', () => {
    const deletedAtMs = 1_700_000_000_000;
    const stamp = deletedAtMs.toString(36);
    const result = parseProjectTrashName(`my-project-${stamp}-2`);
    expect(result).toEqual({ folderName: 'my-project', deletedAtMs });
  });

  it('文件夹名含连字符时保留全部前缀段', () => {
    const result = parseProjectTrashName('my-cool-project-lxsr6x6q');
    expect(result?.folderName).toBe('my-cool-project');
  });

  it('stamp 无法解码时 deletedAtMs 为 null', () => {
    const result = parseProjectTrashName('my-0');
    expect(result).toEqual({ folderName: 'my', deletedAtMs: null });
  });

  it.each(['12345', 'abc', '../escape', 'a/b', '.hidden-x'])(
    '无法归属的目录名返回 null：%s',
    (trashName) => {
      expect(parseProjectTrashName(trashName)).toBeNull();
    },
  );
});
