import { useRef, useState, type ReactNode } from 'react';
import type {
  DragEvent,
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
} from 'react';
import {
  CAMERA_MOVES,
  CAMERA_MOVE_LABELS,
  SHOT_SIZES,
  SHOT_SIZE_LABELS,
  type StoryboardShot,
} from '@core/storyboard';
import { inlineFieldMaxLength, inlineFieldText, type InlineEditField } from './inline-edit';

/** 镜头行拖拽 / 放置反馈状态。 */
export type CardDragState = 'idle' | 'dragging' | 'drop-target';

export interface ShotCardProps {
  readonly shot: StoryboardShot;
  readonly selected: boolean;
  readonly multiSelected: boolean;
  /** 资产 dataUrl；null = 无图。 */
  readonly dataUrl: string | null;
  /** 图片资产在磁盘上缺失。 */
  readonly missingAsset: boolean;
  readonly dragState: CardDragState;
  readonly dropPosition: 'before' | 'after' | null;
  /** 本行之后是否渲染了两镜之间的朱砂横线（用于去掉原行底边框）。 */
  readonly gapAfter?: boolean;
  /** 当前正在内联编辑的字段；`null` 表示展示态。 */
  readonly editingField: InlineEditField | null;
  readonly onStartEdit: (field: InlineEditField) => void;
  readonly onCommitEdit: (field: InlineEditField, value: string) => void;
  readonly onCancelEdit: () => void;
  readonly onSelect: () => void;
  readonly onToggleMulti: () => void;
  readonly onContextMenu?: (event: ReactMouseEvent<HTMLTableRowElement>) => void;
  readonly onDragStart: (event: DragEvent<HTMLElement>) => void;
  readonly onDragOver: (event: DragEvent<HTMLElement>) => void;
  readonly onDrop: (event: DragEvent<HTMLElement>) => void;
  readonly onDragEnd: () => void;
}

function inlineInitialValue(shot: StoryboardShot, field: InlineEditField): string {
  if (field === 'shotSize') return shot.shotSize;
  if (field === 'cameraMove') return shot.cameraMove;
  return inlineFieldText(shot, field);
}

interface InlineEditorProps {
  readonly field: InlineEditField;
  readonly shot: StoryboardShot;
  readonly onCommit: (field: InlineEditField, value: string) => void;
  readonly onCancel: () => void;
}

/** 单个内联编辑控件：挂载即按镜头当前值初始化，提交 / 取消后由外层卸载。 */
function InlineEditor({ field, shot, onCommit, onCancel }: InlineEditorProps) {
  const [draft, setDraft] = useState(() => inlineInitialValue(shot, field));
  const canceledRef = useRef(false);

  const stopDrag = (event: DragEvent<HTMLElement>) => event.stopPropagation();
  const stopClick = (event: ReactMouseEvent) => event.stopPropagation();
  const commit = () => onCommit(field, draft);
  const cancel = () => {
    canceledRef.current = true;
    onCancel();
  };

  const multiLine = field === 'description' || field === 'dialogue' || field === 'note';
  const handleKeyDown = (event: ReactKeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      cancel();
      return;
    }
    if (event.key === 'Enter' && (multiLine ? event.metaKey || event.ctrlKey : true)) {
      event.preventDefault();
      event.stopPropagation();
      commit();
    }
  };
  const handleBlur = () => {
    if (!canceledRef.current) commit();
  };

  if (field === 'shotSize' || field === 'cameraMove') {
    const options = field === 'shotSize' ? SHOT_SIZES : CAMERA_MOVES;
    const labels: Readonly<Record<string, string>> =
      field === 'shotSize' ? SHOT_SIZE_LABELS : CAMERA_MOVE_LABELS;
    return (
      <select
        data-testid={`sb-inline-${field}`}
        value={draft}
        autoFocus
        draggable={false}
        onDragStart={stopDrag}
        onChange={(event) => onCommit(field, event.target.value)}
        onKeyDown={handleKeyDown}
        onClick={stopClick}
        onMouseDown={stopClick}
      >
        {options.map((option) => (
          <option key={option} value={option}>
            {labels[option]}
          </option>
        ))}
      </select>
    );
  }

  if (multiLine) {
    return (
      <textarea
        data-testid={`sb-inline-${field}`}
        value={draft}
        rows={2}
        maxLength={inlineFieldMaxLength(field)}
        autoFocus
        draggable={false}
        onDragStart={stopDrag}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={handleKeyDown}
        onBlur={handleBlur}
        onClick={stopClick}
        onMouseDown={stopClick}
      />
    );
  }

  return (
    <input
      data-testid={`sb-inline-${field}`}
      value={draft}
      maxLength={inlineFieldMaxLength(field)}
      autoFocus
      draggable={false}
      onDragStart={stopDrag}
      onChange={(event) => setDraft(event.target.value)}
      onKeyDown={handleKeyDown}
      onBlur={handleBlur}
      onClick={stopClick}
      onMouseDown={stopClick}
    />
  );
}

/** 镜头表格行：复选框 / 拖拽手柄 / 镜号 / 缩略图 / 镜名 / 景别 / 运镜 / 时长 / 画面 / 台词 / 备注。 */
export function ShotCard({
  shot,
  selected,
  multiSelected,
  dataUrl,
  missingAsset,
  dragState,
  dropPosition,
  gapAfter = false,
  editingField,
  onStartEdit,
  onCommitEdit,
  onCancelEdit,
  onSelect,
  onToggleMulti,
  onContextMenu,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
}: ShotCardProps) {
  const editor = (field: InlineEditField) => (
    <InlineEditor field={field} shot={shot} onCommit={onCommitEdit} onCancel={onCancelEdit} />
  );

  const cell = (field: InlineEditField, cellClass: string, display: ReactNode) => (
    <td
      className={cellClass}
      data-testid={`sb-cell-${field}`}
      onDoubleClick={() => onStartEdit(field)}
    >
      {editingField === field ? editor(field) : display}
    </td>
  );

  const classes = ['sb-shot-card'];
  if (dragState === 'dragging') classes.push('is-dragging');
  if (dragState === 'drop-target') classes.push('is-drop-target');

  const thumb =
    dataUrl !== null ? (
      <img data-testid="sb-shot-image" alt="镜头图片" src={dataUrl} />
    ) : missingAsset ? (
      <span className="sb-shot-thumb-missing">图片文件缺失</span>
    ) : (
      <span className="sb-shot-thumb-empty">无图片</span>
    );

  return (
    <tr
      className={classes.join(' ')}
      data-testid="sb-shot-card"
      data-shot-id={shot.id}
      data-selected={selected ? 'true' : 'false'}
      data-multi-selected={multiSelected ? 'true' : 'false'}
      data-gap-after={gapAfter ? 'true' : undefined}
      draggable
      data-drop-position={dragState === 'drop-target' ? (dropPosition ?? undefined) : undefined}
      onClick={onSelect}
      onKeyDown={(event) => {
        if (editingField !== null) return;
        if (event.key === 'Enter') {
          event.preventDefault();
          onSelect();
          onStartEdit('shotNo');
        }
      }}
      onContextMenu={onContextMenu}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onDragEnd={onDragEnd}
    >
      <td className="sb-col-check">
        <input
          type="checkbox"
          data-testid="sb-shot-select-checkbox"
          aria-label={`选择镜头 ${shot.shotNo || shot.id}`}
          checked={multiSelected}
          onClick={(event) => event.stopPropagation()}
          onChange={onToggleMulti}
        />
      </td>
      <td className="sb-col-handle">
        <span className="sb-shot-drag-handle" data-testid="sb-shot-drag-handle" aria-hidden="true">
          ⋮⋮
        </span>
      </td>
      {cell(
        'shotNo',
        'sb-col-no',
        <span className="sb-shot-no" data-testid="sb-shot-no">
          {shot.shotNo}
        </span>,
      )}
      <td className="sb-col-thumb">
        <span className="sb-shot-thumb">{thumb}</span>
      </td>
      {cell(
        'title',
        'sb-col-title',
        <span className="sb-shot-title" data-testid="sb-shot-title">
          {shot.title === '' ? '未命名镜头' : shot.title}
        </span>,
      )}
      {cell(
        'shotSize',
        'sb-col-size',
        <span data-testid="sb-shot-size">{SHOT_SIZE_LABELS[shot.shotSize]}</span>,
      )}
      {cell(
        'cameraMove',
        'sb-col-move',
        <span data-testid="sb-shot-move">{CAMERA_MOVE_LABELS[shot.cameraMove]}</span>,
      )}
      {cell(
        'durationSec',
        'sb-col-duration',
        <span data-testid="sb-shot-duration">{`${shot.durationSec} 秒`}</span>,
      )}
      {cell(
        'description',
        'sb-col-desc',
        <p className="sb-shot-desc" data-testid="sb-shot-desc">
          {shot.description === '' ? '—' : shot.description}
        </p>,
      )}
      {cell(
        'dialogue',
        'sb-col-dialogue',
        <span className="sb-shot-dialogue" data-testid="sb-shot-dialogue">
          {shot.dialogue === '' ? '—' : shot.dialogue}
        </span>,
      )}
      {cell(
        'note',
        'sb-col-note',
        <span className="sb-shot-note" data-testid="sb-shot-note">
          {shot.note === '' ? '—' : shot.note}
        </span>,
      )}
    </tr>
  );
}
