import { describe, expect, it } from 'vitest';
import { serializeScreenplay } from '@core/screenplay-format/serializer';
import type { ScriptElement } from '@core/model/element';
import type { Screenplay } from '@core/model/screenplay';

function makeDoc(
  elements: readonly ScriptElement[],
  meta: { title?: string; author?: string } = {},
): Screenplay {
  return {
    schemaVersion: 1,
    id: 'sp_serial',
    meta: {
      title: meta.title ?? '',
      ...(meta.author === undefined ? {} : { author: meta.author }),
    },
    elements,
  };
}

describe('serializeScreenplay 确定性写回', () => {
  it('头部固定顺序：版本、id、title、author', () => {
    const doc = makeDoc([], { title: '题', author: '甲' });
    expect(serializeScreenplay(doc)).toBe('%screenplay 1\n%id sp_serial\n%title 题\n%author 甲\n');
  });

  it('title 为空与 author 缺省时省略对应头部行', () => {
    const doc = makeDoc([], { author: '乙' });
    expect(serializeScreenplay(doc)).toBe('%screenplay 1\n%id sp_serial\n%author 乙\n');
  });

  it('元素之间恰有一个空行，末尾保留换行', () => {
    const elements: ScriptElement[] = [
      { kind: 'action', id: 'a1', text: '一' },
      { kind: 'action', id: 'a2', text: '二' },
    ];
    expect(serializeScreenplay(makeDoc(elements))).toBe(
      '%screenplay 1\n%id sp_serial\n\n@action{id=a1} 一\n\n@action{id=a2} 二\n',
    );
  });

  it('空元素不附带尾随空格', () => {
    const doc = makeDoc([{ kind: 'action', id: 'a1', text: '' }]);
    expect(serializeScreenplay(doc)).toBe('%screenplay 1\n%id sp_serial\n\n@action{id=a1}\n');
  });

  it('场景标题属性顺序 id 在前、number 紧随', () => {
    const doc = makeDoc([{ kind: 'sceneHeading', id: 'h1', text: 'INT. 场 - 夜', number: '1' }]);
    expect(serializeScreenplay(doc)).toContain('@scene{id=h1, number=1}');
  });

  it('含空格/特殊字符的属性值加引号并转义反斜杠与引号', () => {
    const doc = makeDoc([{ kind: 'sceneHeading', id: 'h1', text: '场', number: '1 "A"\\B' }]);
    expect(serializeScreenplay(doc)).toContain('number="1 \\"A\\"\\\\B"');
  });

  it('title / author 含空格或需引号字符时按属性值规则加引号并转义', () => {
    expect(serializeScreenplay(makeDoc([], { title: '第1集 前情轮回·天台篇' }))).toContain(
      '%title "第1集 前情轮回·天台篇"',
    );
    expect(serializeScreenplay(makeDoc([], { title: '他说"你好"', author: 'A\\ B' }))).toContain(
      '%title "他说\\"你好\\""\n%author "A\\\\ B"',
    );
    // 不含引号触发字符但含反斜杠：可裸写，解析原样保留。
    expect(serializeScreenplay(makeDoc([], { author: 'A\\B' }))).toContain('%author A\\B');
    // 不含需引号字符的标题/作者保持裸写（黄金样例形式不变）。
    expect(serializeScreenplay(makeDoc([], { title: '夜班', author: '林默' }))).toContain(
      '%title 夜班\n%author 林默',
    );
  });

  it('零元素剧本不在头部后追加空行', () => {
    expect(serializeScreenplay(makeDoc([]))).toBe('%screenplay 1\n%id sp_serial\n');
  });

  it('同一输入两次序列化结果一致', () => {
    const doc = makeDoc([{ kind: 'dialogue', id: 'd1', text: '台词\n第二行' }]);
    expect(serializeScreenplay(doc)).toBe(serializeScreenplay(doc));
  });
});
