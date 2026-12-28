import type { KeyboardEvent } from 'react';

/** 查找替换浮层的展示回调；状态由编辑器插件持有，组件只负责展示与事件回调。 */
export interface FindReplaceBarProps {
  readonly query: string;
  readonly replacement: string;
  readonly caseSensitive: boolean;
  /** 当前活动匹配序号（0 起）。 */
  readonly activeIndex: number;
  readonly total: number;
  readonly readOnly: boolean;
  readonly onQueryChange: (query: string) => void;
  readonly onReplacementChange: (replacement: string) => void;
  readonly onToggleCase: () => void;
  readonly onPrev: () => void;
  readonly onNext: () => void;
  readonly onReplaceOne: () => void;
  readonly onReplaceAll: () => void;
  readonly onClose: () => void;
}

/**
 * 查找替换浮层：绝对定位在编辑区右上角，不挤压稿纸。
 * Enter 下一个 / Shift+Enter 上一个；Esc 关闭并恢复编辑器焦点。
 */
export function FindReplaceBar({
  query,
  replacement,
  caseSensitive,
  activeIndex,
  total,
  readOnly,
  onQueryChange,
  onReplacementChange,
  onToggleCase,
  onPrev,
  onNext,
  onReplaceOne,
  onReplaceAll,
  onClose,
}: FindReplaceBarProps) {
  const countLabel = total > 0 ? `${Math.min(activeIndex, total - 1) + 1} / ${total}` : '0 / 0';

  const handleFindKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      if (event.shiftKey) onPrev();
      else onNext();
    }
  };

  const handleReplaceKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      onReplaceOne();
    }
  };

  return (
    <div
      className="sp-find-bar"
      role="search"
      aria-label="查找与替换"
      data-testid="find-replace-bar"
    >
      <div className="sp-find-row">
        <input
          data-testid="find-input"
          className="sp-find-input"
          value={query}
          placeholder="查找"
          autoFocus
          onChange={(event) => onQueryChange(event.target.value)}
          onKeyDown={handleFindKeyDown}
        />
        <span data-testid="find-count" className="sp-find-count" aria-live="polite">
          {countLabel}
        </span>
        <button
          type="button"
          data-testid="find-prev-button"
          className="sp-find-btn"
          aria-label="上一个"
          disabled={total === 0}
          onClick={onPrev}
        >
          ‹
        </button>
        <button
          type="button"
          data-testid="find-next-button"
          className="sp-find-btn"
          aria-label="下一个"
          disabled={total === 0}
          onClick={onNext}
        >
          ›
        </button>
        <button
          type="button"
          data-testid="find-case-toggle"
          className="sp-find-btn"
          aria-pressed={caseSensitive}
          aria-label="区分大小写"
          onClick={onToggleCase}
        >
          Aa
        </button>
        <button
          type="button"
          data-testid="find-close-button"
          className="sp-find-btn"
          aria-label="关闭查找替换"
          onClick={onClose}
        >
          ×
        </button>
      </div>
      <div className="sp-find-row">
        <input
          data-testid="find-replace-input"
          className="sp-find-input"
          value={replacement}
          placeholder="替换为"
          disabled={readOnly}
          onChange={(event) => onReplacementChange(event.target.value)}
          onKeyDown={handleReplaceKeyDown}
        />
        <button
          type="button"
          data-testid="find-replace-one-button"
          className="sp-find-btn sp-find-replace-btn"
          disabled={readOnly || total === 0}
          onClick={onReplaceOne}
        >
          替换
        </button>
        <button
          type="button"
          data-testid="find-replace-all-button"
          className="sp-find-btn sp-find-replace-btn"
          disabled={readOnly || total === 0}
          onClick={onReplaceAll}
        >
          全部替换
        </button>
      </div>
      {query !== '' && total === 0 ? (
        <div data-testid="find-empty-hint" className="sp-find-empty-hint">
          未找到匹配内容
        </div>
      ) : null}
    </div>
  );
}
