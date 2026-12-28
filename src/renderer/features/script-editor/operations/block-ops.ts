import type { ElementKind } from '@core/model/element';
import { closeHistory } from 'prosemirror-history';
import type { Node as PMNode } from 'prosemirror-model';
import { TextSelection, type EditorState, type Transaction } from 'prosemirror-state';
import { createElementId } from '../editor/ids';

/** 收集文档内全部已有元素 id。 */
export function collectDocElementIds(doc: PMNode): Set<string> {
  const ids = new Set<string>();
  doc.forEach((node) => {
    const id = node.attrs.id;
    if (typeof id === 'string' && id !== '') ids.add(id);
  });
  return ids;
}

/**
 * 构造避让现有 id 的新 id 工厂；`createId` 可注入便于测试固定 id。
 * 同一工厂内分配的 id 互不重复。
 */
export function createUniqueElementIdFactory(
  doc: PMNode,
  createId: (kind: ElementKind) => string = createElementId,
): (kind: ElementKind) => string {
  const taken = collectDocElementIds(doc);
  return (kind: ElementKind) => {
    let id = createId(kind);
    let suffix = 0;
    while (taken.has(id)) {
      suffix += 1;
      id = `${createId(kind)}_${suffix}`;
    }
    taken.add(id);
    return id;
  };
}

/** 第 `index` 个顶层块前的文档位置（0 起算）。 */
export function blockStartPos(doc: PMNode, index: number): number {
  let pos = 0;
  for (let i = 0; i < index; i += 1) pos += doc.child(i).nodeSize;
  return pos;
}

/**
 * 按 `order`（原块索引的新顺序）重排全部顶层块；单事务、`closeHistory` 独立成步。
 * 顺序未变化 / 长度不符 / 非合法排列 → 返回 null。
 */
export function reorderTopLevelBlocks(
  state: EditorState,
  order: readonly number[],
): Transaction | null {
  const { doc } = state;
  if (order.length !== doc.childCount) return null;
  const sameOrder = order.every((value, index) => value === index);
  if (sameOrder) return null;
  const seen = new Set(order);
  if (seen.size !== doc.childCount) return null;

  const tr = state.tr;
  const nodes = order.map((source) => doc.child(source));
  tr.replaceWith(0, doc.content.size, nodes);
  closeHistory(tr);
  return tr;
}

/**
 * 克隆块并分配全新唯一 id；保留正文内容与软换行。
 * `override.number` 显式覆盖场号（复制场景时置 null 由自动补号填充）；缺省沿用原节点 number。
 */
export function cloneBlockWithFreshIds(
  node: PMNode,
  nextId: (kind: ElementKind) => string,
  override?: { readonly number?: string | null },
): PMNode {
  const kind = node.type.name as ElementKind;
  const number =
    override !== undefined && 'number' in override
      ? override.number
      : (node.attrs.number as string | null);
  return node.type.create({ id: nextId(kind), number }, node.content);
}

/** 在指定块内构造文本选区并写入事务；`textOffset` 为块内文本偏移（越界回落块首）。 */
export function buildTextSelectionInBlock(tr: Transaction, blockPos: number, textOffset = 0): void {
  const offset = Math.max(0, textOffset);
  const resolved = tr.doc.resolve(blockPos + 1 + offset);
  tr.setSelection(TextSelection.near(resolved));
}
