import { describe, expect, it } from 'vitest';
import { docToScreenplay, screenplayToDoc } from '@renderer/features/script-editor/editor/mapping';
import { makeElement, makeScreenplay } from './helpers';

const base = { id: 'doc-1', meta: { title: '测试剧本' }, schemaVersion: 1 as const };

describe('mapping 往返', () => {
  it('空文档往返为空元素流', () => {
    const doc = screenplayToDoc(makeScreenplay([]));
    const out = docToScreenplay(doc, base);
    expect(out.elements).toEqual([]);
    expect(out.id).toBe(base.id);
    expect(out.meta).toEqual(base.meta);
  });

  it('六类元素、空元素、软换行、连续换行、特殊字符与编号往返保持', () => {
    const elements = [
      makeElement('a1', 'sceneHeading', 'INT. COFFEE SHOP - DAY', '1'),
      makeElement('a2', 'action', 'A man sits down.\nHe orders coffee.'),
      makeElement('a3', 'character', 'JOHN'),
      makeElement('a4', 'parenthetical', '(nodding)'),
      makeElement('a5', 'dialogue', 'Hello there.\nHow are you?'),
      makeElement('a6', 'transition', 'CUT TO:'),
      makeElement('a7', 'action', ''),
      makeElement('a8', 'action', 'Special @ % \\ emoji 😀 🎬'),
      makeElement('a9', 'dialogue', 'line one\n\nline three'),
      makeElement('a10', 'action', 'trailing break\n'),
      makeElement('a11', 'action', '\nleading break'),
    ];
    const doc = screenplayToDoc(makeScreenplay(elements));
    const out = docToScreenplay(doc, base);
    expect(out.elements).toEqual(elements);
  });

  it('sceneHeading 之外的 number 不写入领域模型', () => {
    const doc = screenplayToDoc(
      makeScreenplay([makeElement('a1', 'dialogue', 'hello', '3')]),
    );
    const out = docToScreenplay(doc, base);
    expect(out.elements[0]).toEqual({ kind: 'dialogue', id: 'a1', text: 'hello' });
  });

  it('不修改传入的 base', () => {
    const doc = screenplayToDoc(makeScreenplay([makeElement('a1', 'action', 'x')]));
    const frozen = Object.freeze({ ...base });
    const out = docToScreenplay(doc, frozen);
    expect(out.elements).toHaveLength(1);
  });
});
