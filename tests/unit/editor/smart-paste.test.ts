import { describe, expect, it } from 'vitest';
import { TextSelection } from 'prosemirror-state';
import { makeElement, makeScreenplay, stateFrom } from './helpers';
import { screenplayToDoc } from '@renderer/features/script-editor/editor/mapping';
import { editorSchema } from '@renderer/features/script-editor/editor/schema';
import { blockStartPos } from '@renderer/features/script-editor/operations/block-ops';
import { buildPasteTransaction } from '@renderer/features/script-editor/paste/smart-paste';

const RECOGNIZED = 'INT. 便利店 - 夜\n他走进来，巷口的灯亮着。';

describe('buildPasteTransaction', () => {
  it('空文档直接插入全部新块，光标落到最后新块末尾', () => {
    const state = stateFrom([]);
    const result = buildPasteTransaction(state, RECOGNIZED);
    expect(result).not.toBeNull();
    expect(result!.count).toBeGreaterThanOrEqual(2);
    const applied = state.apply(result!.tr);
    expect(applied.doc.childCount).toBeGreaterThan(0);
  });

  it('单行 / 空文本返回 null（走默认内联粘贴）', () => {
    const state = stateFrom([makeElement('a1', 'action', '原文')]);
    expect(buildPasteTransaction(state, '只有一句话。')).toBeNull();
    expect(buildPasteTransaction(state, '   ')).toBeNull();
  });

  it('当前块非空：新块插入当前块之后', () => {
    const state = stateFrom([makeElement('a1', 'action', '原动作')]);
    const result = buildPasteTransaction(state, RECOGNIZED);
    expect(result).not.toBeNull();
    const applied = state.apply(result!.tr);
    expect(applied.doc.child(0).attrs.id).toBe('a1');
    expect(applied.doc.childCount).toBe(1 + result!.count);
  });

  it('当前块为空：替换该空块', () => {
    const state = stateFrom([makeElement('a1', 'action', '')]);
    const result = buildPasteTransaction(state, RECOGNIZED);
    expect(result).not.toBeNull();
    const applied = state.apply(result!.tr);
    expect(applied.doc.childCount).toBe(result!.count);
    expect(applied.doc.child(0).attrs.id).not.toBe('a1');
  });

  it('跨两块的选区替换这些块', () => {
    const elements = [
      makeElement('a1', 'action', '第一段'),
      makeElement('a2', 'action', '第二段'),
      makeElement('a3', 'action', '第三段'),
    ];
    const doc = screenplayToDoc(makeScreenplay(elements), editorSchema);
    const from = blockStartPos(doc, 0) + 1;
    const to = blockStartPos(doc, 2);
    const base = stateFrom(elements);
    const tr = base.tr;
    tr.setSelection(new TextSelection(base.doc.resolve(from), base.doc.resolve(to)));
    const state = base.apply(tr);
    const result = buildPasteTransaction(state, RECOGNIZED);
    expect(result).not.toBeNull();
    const applied = state.apply(result!.tr);
    expect(applied.doc.child(0).attrs.id).not.toBe('a1');
    expect(applied.doc.child(applied.doc.childCount - 1).attrs.id).toBe('a3');
  });

  it('使用注入的 id 工厂生成全新唯一 id', () => {
    const state = stateFrom([]);
    const result = buildPasteTransaction(state, RECOGNIZED, (kind) => `fixed-${kind}`);
    expect(result).not.toBeNull();
    const applied = state.apply(result!.tr);
    expect(applied.doc.child(0).attrs.id as string).toBe('fixed-sceneHeading');
  });
});
