import type { Screenplay } from '@core/model/screenplay';
import { validateScreenplayInvariants } from '@core/model/invariants';
import { EditorState } from 'prosemirror-state';
import { describe, expect, it } from 'vitest';
import { docToScreenplay } from '@renderer/features/script-editor/editor/mapping';
import { elementIntegrityPlugin } from '@renderer/features/script-editor/editor/plugins';
import { editorSchema } from '@renderer/features/script-editor/editor/schema';

const base = { id: 'doc-1', meta: { title: '测试剧本' }, schemaVersion: 1 as const };

function emptyState(): EditorState {
  return EditorState.create({
    doc: editorSchema.nodes.doc!.create(null, []),
    plugins: [elementIntegrityPlugin],
  });
}

describe('elementIntegrityPlugin', () => {
  it('补全无 attrs 的合成块 id，转换后的领域模型通过不变量', () => {
    const state = emptyState();
    const node = editorSchema.nodes.action!.create({}, [editorSchema.text('甲')]);
    const next = state.apply(state.tr.insert(0, node));

    const block = next.doc.child(0);
    expect(block.type.name).toBe('action');
    expect(block.attrs.id).toMatch(/^action_[0-9a-f]+$/);

    const screenplay: Screenplay = docToScreenplay(next.doc, base);
    expect(screenplay.elements).toHaveLength(1);
    expect(validateScreenplayInvariants(screenplay)).toEqual([]);
  });

  it('修复重复 id、非场景块残留 number 与空场景编号', () => {
    const doc = editorSchema.nodes.doc!.create(null, [
      editorSchema.nodes.action!.create({ id: 'dup', number: null }, [editorSchema.text('一')]),
      editorSchema.nodes.action!.create({ id: 'dup', number: '3' }, [editorSchema.text('二')]),
      editorSchema.nodes.sceneHeading!.create(
        { id: 'h1', number: '' },
        [editorSchema.text('场')],
      ),
    ]);
    const state = EditorState.create({ doc, plugins: [elementIntegrityPlugin] });
    const next = state.apply(state.tr.insertText('!', 1));

    expect(next.doc.child(0).attrs.id).toBe('dup');
    expect(next.doc.child(1).attrs.id).toMatch(/^action_[0-9a-f]+$/);
    expect(next.doc.child(1).attrs.id).not.toBe('dup');
    expect(next.doc.child(1).attrs.number).toBeNull();
    expect(next.doc.child(2).attrs.number).toBeNull();

    const screenplay = docToScreenplay(next.doc, base);
    expect(validateScreenplayInvariants(screenplay)).toEqual([]);
  });

  it('schema 首块为 action，裸文本默认包裹不会变成 sceneHeading', () => {
    expect(Object.keys(editorSchema.nodes)[1]).toBe('action');
    expect(editorSchema.nodes.doc!.contentMatch.defaultType?.name).toBe('action');
  });

  it('合法文档不产生附加事务', () => {
    const doc = editorSchema.nodes.doc!.create(null, [
      editorSchema.nodes.action!.create({ id: 'a1', number: null }, [editorSchema.text('一')]),
      editorSchema.nodes.sceneHeading!.create({ id: 's1', number: '1' }, [
        editorSchema.text('场'),
      ]),
    ]);
    const state = EditorState.create({ doc, plugins: [elementIntegrityPlugin] });
    const tr = state.tr.setMeta('noop', true);
    const next = state.apply(tr);
    expect(next.doc.eq(doc)).toBe(true);
  });
});