import type { ElementKind } from '@core/model/element';

/** 批量工具条回调：组件只发事件，事务由编辑器层构造。 */
export interface BatchToolbarProps {
  /** 已选顶层块数量。 */
  readonly count: number;
  readonly readOnly: boolean;
  /** 首块是否可上移（位于首块时禁用）。 */
  readonly canMoveUp: boolean;
  /** 末块是否可下移（位于末块时禁用）。 */
  readonly canMoveDown: boolean;
  readonly onMoveUp: () => void;
  readonly onMoveDown: () => void;
  readonly onDelete: () => void;
  readonly onConvert: (kind: ElementKind) => void;
  readonly onClear: () => void;
}

const CONVERT_OPTIONS: ReadonlyArray<{ readonly kind: ElementKind; readonly label: string }> = [
  { kind: 'sceneHeading', label: '场景' },
  { kind: 'action', label: '动作' },
  { kind: 'character', label: '角色' },
  { kind: 'parenthetical', label: '括注' },
  { kind: 'dialogue', label: '对白' },
  { kind: 'transition', label: '转场' },
];

/**
 * 多选批量工具条：悬浮于编辑区上方；只读时禁用操作按钮。
 * 按钮 testid 按 `batch-convert-<kind>` 约定，供 E2E 定位。
 */
export function BatchToolbar({
  count,
  readOnly,
  canMoveUp,
  canMoveDown,
  onMoveUp,
  onMoveDown,
  onDelete,
  onConvert,
  onClear,
}: BatchToolbarProps) {
  return (
    <div
      className="sp-batch-toolbar"
      data-testid="batch-toolbar"
      role="toolbar"
      aria-label="批量操作"
    >
      <span data-testid="batch-count-label" className="sp-batch-count">
        {`已选 ${count} 个元素块`}
      </span>
      <span className="sp-batch-hint" aria-hidden="true">
        Delete 删除所选
      </span>
      <button
        type="button"
        data-testid="batch-move-up-button"
        className="sp-batch-btn"
        disabled={readOnly || !canMoveUp}
        onClick={onMoveUp}
      >
        上移
      </button>
      <button
        type="button"
        data-testid="batch-move-down-button"
        className="sp-batch-btn"
        disabled={readOnly || !canMoveDown}
        onClick={onMoveDown}
      >
        下移
      </button>
      {CONVERT_OPTIONS.map((option) => (
        <button
          key={option.kind}
          type="button"
          data-testid={`batch-convert-${option.kind}`}
          className="sp-batch-btn"
          disabled={readOnly}
          onClick={() => onConvert(option.kind)}
        >
          {option.label}
        </button>
      ))}
      <button
        type="button"
        data-testid="batch-delete-button"
        className="sp-batch-btn sp-batch-danger"
        disabled={readOnly}
        title="删除所选（Delete）"
        onClick={onDelete}
      >
        删除
      </button>
      <button
        type="button"
        data-testid="batch-clear-button"
        className="sp-batch-btn"
        onClick={onClear}
      >
        取消选择
      </button>
    </div>
  );
}
