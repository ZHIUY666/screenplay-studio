import { describe, expect, it } from 'vitest';
import { validateScreenplayInvariants } from '@core/model/invariants';
import { history, undo } from 'prosemirror-history';
import type { EditorState, Plugin } from 'prosemirror-state';
import { DecorationSet, type Decoration } from 'prosemirror-view';
import { docToScreenplay } from '@renderer/features/script-editor/editor/mapping';
import { editorSchema } from '@renderer/features/script-editor/editor/schema';
import { elementIntegrityPlugin } from '@renderer/features/script-editor/editor/plugins';
import {
  sceneNumberAutoFillPlugin,
  sceneNumberDecorationsPlugin,
} from '@renderer/features/script-editor/editor/scene-number';
import { convertBlockAt } from '@renderer/features/script-editor/commands/convert-kind';
import { renumberScenes } from '@renderer/features/script-editor/commands/renumber-scenes';
import {
  applyCommand,
  makeElement,
  stateWithPlugins,
} from './helpers';

const base = { id: 'doc-1', meta: { title: '测试剧本' }, schemaVersion: 1 as const };

const plugins = [history(), elementIntegrityPlugin, sceneNumberAutoFillPlugin, sceneNumberDecorationsPlugin];

function numberAt(state: EditorState, index: number): string | null {
  return state.doc.child(index).attrs.number as string | null;
}

/** 在文档头部插入一个字符，产生一次 docChanged 事务并触发自动补齐。 */
function editOnce(state: EditorState): EditorState {
  const tr = state.tr;
  tr.insertText('甲', Math.min(1, state.doc.content.size));
  return state.apply(tr);
}

function sceneNumbers(state: EditorState): Array<string | null> {
  const out: Array<string | null> = [];
  for (let i = 0; i < state.doc.childCount; i += 1) {
    const node = state.doc.child(i);
    if (node.type.name === 'sceneHeading') out.push(node.attrs.number as string | null);
  }
  return out;
}

describe('sceneNumberAutoFillPlugin 自动补齐', () => {
  it('保留手写非空编号（含 12A、重复值、跳号），空号/null 按出现顺序补齐', () => {
    const state = stateWithPlugins(
      [
        makeElement('h1', 'sceneHeading', '第一场', '3'),
        makeElement('a1', 'action', '动作'),
        makeElement('h2', 'sceneHeading', '第二场'),
        makeElement('h3', 'sceneHeading', '第三场', '12A'),
        makeElement('a2', 'action', '动作'),
      ],
      plugins,
    );
    const next = editOnce(state);
    expect(sceneNumbers(next)).toEqual(['3', '2', '12A']);
    const model = docToScreenplay(next.doc, base);
    const byId = new Map(model.elements.map((el) => [el.id, el]));
    const num = (id: string): string | undefined =>
      (byId.get(id) as { number?: string } | undefined)?.number;
    expect(num('h2')).toBe('2');
    expect(num('h1')).toBe('3');
    expect(num('h3')).toBe('12A');
    expect(validateScreenplayInvariants(model)).toEqual([]);
  });

  it('初始状态（无事务）不改动文档、不产生补齐', () => {
    const state = stateWithPlugins(
      [makeElement('h1', 'sceneHeading', '第一场'), makeElement('a1', 'action', '动作')],
      plugins,
    );
    expect(numberAt(state, 0)).toBeNull();
  });

  it('非场景标题不携带 number；转回场景标题后自动获得顺序号', () => {
    const state = stateWithPlugins(
      [makeElement('h1', 'sceneHeading', '场'), makeElement('a1', 'action', '动作')],
      plugins,
    );
    const toAction = applyCommand(state, (s, d) => convertBlockAt(s, d, 0, 'action'));
    expect(numberAt(toAction.next, 0)).toBeNull();
    expect(sceneNumbers(toAction.next)).toEqual([]);

    const toHeading = applyCommand(toAction.next, (s, d) =>
      convertBlockAt(s, d, 0, 'sceneHeading'),
    );
    expect(sceneNumbers(toHeading.next)).toEqual(['1']);
    const model = docToScreenplay(toHeading.next.doc, base);
    expect(validateScreenplayInvariants(model)).toEqual([]);
  });

  it('撤销编辑后无残留空 number，不变量通过且可继续编辑', () => {
    const state = stateWithPlugins(
      [
        makeElement('h1', 'sceneHeading', '第一场'),
        makeElement('a1', 'action', '动作'),
      ],
      plugins,
    );
    const edited = editOnce(state);
    expect(sceneNumbers(edited)).toEqual(['1']);

    const undone = applyCommand(edited, (s, d) => undo(s, d));
    expect(sceneNumbers(undone.next).every((n) => n !== null)).toBe(true);
    const model = docToScreenplay(undone.next.doc, base);
    expect(validateScreenplayInvariants(model)).toEqual([]);
  });

  it('与完整性插件共存：合成无 id 块后编号仍合法', () => {
    const bare = stateWithPlugins([], plugins);
    const node = editorSchema.nodes.action!.create({}, [editorSchema.text('一')]);
    const next = bare.apply(bare.tr.insert(0, node));
    expect(next.doc.child(0).attrs.id).toMatch(/^action_[0-9a-f]+$/);
    expect(validateScreenplayInvariants(docToScreenplay(next.doc, base))).toEqual([]);
  });
});

describe('renumberScenes 命令', () => {
  it('按出现顺序覆盖手写编号为 1..N，整次重排一步撤销', () => {
    const state = stateWithPlugins(
      [
        makeElement('h1', 'sceneHeading', 'A', 'x'),
        makeElement('a1', 'action', '动作'),
        makeElement('h2', 'sceneHeading', 'B'),
        makeElement('h3', 'sceneHeading', 'C', '20'),
      ],
      plugins,
    );
    const res = applyCommand(state, (s, d) => renumberScenes(s, d));
    expect(res.ok).toBe(true);
    expect(sceneNumbers(res.next)).toEqual(['1', '2', '3']);

    const undone = applyCommand(res.next, (s, d) => undo(s, d));
    // 撤销恢复重排前的持久 number；空号由自动补齐回落顺序号。
    expect(numberAt(undone.next, 0)).toBe('x');
    expect(numberAt(undone.next, 3)).toBe('20');
    const model = docToScreenplay(undone.next.doc, base);
    expect(validateScreenplayInvariants(model)).toEqual([]);
  });

  it('无场景标题时返回 false，不产生事务', () => {
    const state = stateWithPlugins([makeElement('a1', 'action', '动作')], plugins);
    let dispatched = false;
    const ok = renumberScenes(state, () => {
      dispatched = true;
    });
    expect(ok).toBe(false);
    expect(dispatched).toBe(false);
  });
});

describe('sceneNumberDecorationsPlugin 悬挂编号', () => {
  function decoSet(state: EditorState, plugin: Plugin): DecorationSet {
    const props = plugin.props as { decorations?: (state: EditorState) => DecorationSet };
    return props.decorations?.(state) ?? DecorationSet.empty;
  }

  function decoAttrs(deco: Decoration): Record<string, unknown> {
    return (deco as unknown as { type: { attrs?: Record<string, unknown> } }).type.attrs ?? {};
  }

  it('场景标题带 data-scene-number：优先手写值，空号回落顺序号；非标题无属性', () => {
    const state = stateWithPlugins(
      [
        makeElement('h1', 'sceneHeading', 'A', '3'),
        makeElement('a1', 'action', '动作'),
        makeElement('h2', 'sceneHeading', 'B'),
      ],
      plugins,
    );
    const set = decoSet(state, sceneNumberDecorationsPlugin);
    const decos = set.find(0, state.doc.content.size);
    const byNode = new Map<string, string>();
    for (const deco of decos) {
      const number = decoAttrs(deco)['data-scene-number'] as string | undefined;
      if (number !== undefined) {
        const node = state.doc.nodeAt(deco.from);
        byNode.set(node?.attrs.id as string, number);
      }
    }
    expect(byNode.get('h1')).toBe('3');
    expect(byNode.get('h2')).toBe('2');
    expect(byNode.has('a1')).toBe(false);
  });
});
