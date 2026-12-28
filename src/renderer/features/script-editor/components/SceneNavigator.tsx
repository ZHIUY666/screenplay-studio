import { useState, type DragEvent, type MouseEvent } from 'react';
import type { Screenplay } from '@core/model/screenplay';
import { computeSceneRanges } from '@core/editor-text/scene-ranges';
import type { SceneDropPosition } from '../scene-nav/scene-ops';

/** 拖拽数据传输类型标识（HTML5 DnD）。 */
const DND_MIME = 'application/x-screenplay-scene-index';

export interface SceneNavigatorProps {
  readonly screenplay: Screenplay | null;
  /** 当前选区所在元素 id；用于当前场高亮。 */
  readonly activeElementId: string | null;
  readonly readOnly?: boolean;
  readonly onJump: (elementId: string) => void;
  readonly onMoveUp: (startIndex: number) => void;
  readonly onMoveDown: (startIndex: number) => void;
  readonly onDuplicate: (startIndex: number) => void;
  readonly onDelete: (startIndex: number) => void;
  readonly onReorder: (
    fromStartIndex: number,
    targetStartIndex: number,
    position: SceneDropPosition,
  ) => void;
  readonly onClose: () => void;
}

interface DropTarget {
  readonly index: number;
  readonly position: SceneDropPosition;
}

/**
 * 场景导航 / 大纲面板：按文档顺序列出场景标题，支持定位、整场上移 / 下移 / 复制 / 删除与拖拽排序。
 * 纯展示 + 回调；场景范围与字数由 `computeSceneRanges` 从模型派生。
 */
export function SceneNavigator({
  screenplay,
  activeElementId,
  readOnly = false,
  onJump,
  onMoveUp,
  onMoveDown,
  onDuplicate,
  onDelete,
  onReorder,
  onClose,
}: SceneNavigatorProps) {
  const elements = screenplay?.elements ?? [];
  const ranges = computeSceneRanges(elements);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);

  const activeHeadingIndex = ranges.find(
    (range) => elements[range.headingIndex]?.id === activeElementId,
  )?.headingIndex;

  const handleDragStart = (event: DragEvent<HTMLElement>, index: number) => {
    if (readOnly) {
      event.preventDefault();
      return;
    }
    event.dataTransfer.setData(DND_MIME, String(index));
    event.dataTransfer.effectAllowed = 'move';
    setDragIndex(index);
    setDropTarget(null);
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>, index: number) => {
    if (dragIndex === null) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    const rect = event.currentTarget.getBoundingClientRect();
    const position: SceneDropPosition =
      event.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
    setDropTarget({ index, position });
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>, index: number) => {
    event.preventDefault();
    if (dragIndex !== null && dragIndex !== index) {
      const position =
        event.clientY <
        event.currentTarget.getBoundingClientRect().top +
          event.currentTarget.getBoundingClientRect().height / 2
          ? 'before'
          : 'after';
      onReorder(dragIndex, index, position);
    }
    setDragIndex(null);
    setDropTarget(null);
  };

  const handleDragEnd = () => {
    setDragIndex(null);
    setDropTarget(null);
  };

  const stop = (handler: () => void) => (event: MouseEvent) => {
    event.stopPropagation();
    handler();
  };

  const emptyNoDocument = elements.length === 0;

  return (
    <aside className="ws-scene-nav" data-testid="scene-nav-panel" aria-label="场景导航">
      <div className="scene-nav-header">
        <span className="scene-nav-title">场景导航</span>
        <span data-testid="scene-nav-count" className="scene-nav-count">
          {ranges.length} 场
        </span>
        <button
          type="button"
          data-testid="scene-nav-close-button"
          className="scene-nav-close"
          aria-label="关闭场景导航"
          onClick={onClose}
        >
          ×
        </button>
      </div>

      {emptyNoDocument ? (
        <div data-testid="scene-nav-empty" className="scene-nav-empty">
          打开剧本后显示场景
        </div>
      ) : ranges.length === 0 ? (
        <div data-testid="scene-nav-empty" className="scene-nav-empty">
          还没有场景标题。把元素转换为「场景标题」后会在这里列出。
        </div>
      ) : (
        <div data-testid="scene-nav-list" className="scene-nav-list">
          {ranges.map((range, ordinal) => {
            const heading = elements[range.headingIndex]!;
            const isActive = range.headingIndex === activeHeadingIndex;
            const isFirst = ordinal === 0;
            const isLast = ordinal === ranges.length - 1;
            const title = range.title.trim() === '' ? '（空场景）' : range.title;
            const rowClasses = ['scene-nav-row'];
            if (dragIndex === range.headingIndex) rowClasses.push('is-dragging');
            if (dropTarget?.index === range.headingIndex) {
              rowClasses.push('is-drop-target');
            }
            return (
              <div
                key={heading.id}
                className={rowClasses.join(' ')}
                data-testid="scene-nav-row"
                draggable={!readOnly}
                data-scene-index={range.headingIndex}
                data-scene-number={range.displayNumber}
                data-active={isActive ? 'true' : 'false'}
                data-drop-position={
                  dropTarget?.index === range.headingIndex ? dropTarget.position : undefined
                }
                onDragStart={(event) => handleDragStart(event, range.headingIndex)}
                onDragOver={(event) => handleDragOver(event, range.headingIndex)}
                onDrop={(event) => handleDrop(event, range.headingIndex)}
                onDragEnd={handleDragEnd}
              >
                <button
                  type="button"
                  data-testid="scene-nav-item"
                  className="scene-nav-item"
                  aria-current={isActive ? 'true' : 'false'}
                  onClick={() => onJump(heading.id)}
                >
                  <span className="scene-nav-num">{range.displayNumber}</span>
                  <span className="scene-nav-title">{title}</span>
                  <span className="scene-nav-words">{range.wordCount} 字</span>
                </button>
                <span className="scene-nav-actions">
                  <button
                    type="button"
                    data-testid="scene-item-move-up"
                    className="scene-nav-action"
                    aria-label="上移该场"
                    disabled={readOnly || isFirst}
                    onClick={stop(() => onMoveUp(range.headingIndex))}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    data-testid="scene-item-move-down"
                    className="scene-nav-action"
                    aria-label="下移该场"
                    disabled={readOnly || isLast}
                    onClick={stop(() => onMoveDown(range.headingIndex))}
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    data-testid="scene-item-duplicate"
                    className="scene-nav-action"
                    aria-label="复制该场"
                    disabled={readOnly}
                    onClick={stop(() => onDuplicate(range.headingIndex))}
                  >
                    ⧉
                  </button>
                  <button
                    type="button"
                    data-testid="scene-item-delete"
                    className="scene-nav-action"
                    aria-label="删除该场"
                    disabled={readOnly}
                    onClick={stop(() => onDelete(range.headingIndex))}
                  >
                    ✕
                  </button>
                  <button
                    type="button"
                    data-testid="scene-nav-drag-handle"
                    className="scene-nav-action scene-nav-drag-handle"
                    aria-label="拖拽调整场序"
                    draggable={!readOnly}
                    onDragStart={(event) => handleDragStart(event, range.headingIndex)}
                  >
                    ≡
                  </button>
                </span>
              </div>
            );
          })}
        </div>
      )}
    </aside>
  );
}
