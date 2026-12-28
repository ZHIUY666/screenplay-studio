import { useState } from 'react';
import type { Screenplay } from '@core/model/screenplay';
import { countScreenplayWords } from '@core/model/word-count';
import { computeSceneRanges } from '@core/editor-text/scene-ranges';
import { DAILY_GOAL_MAX, DAILY_GOAL_MIN, normalizeDailyGoal } from '@core/stats/daily-writing';
import { Button } from '@renderer/ui/button';

/** 写作统计浮层回调：保存目标由壳层归一化并持久化。 */
export interface WritingStatsPanelProps {
  /** 当前剧本；未打开为 null。 */
  readonly screenplay: Screenplay | null;
  /** 分页页数；计算失败 / 无文档为 null（展示 —）。 */
  readonly pages: number | null;
  /** 今日净增字数。 */
  readonly todayWords: number;
  /** 当前每日目标（已归一化）。 */
  readonly goal: number;
  readonly onSaveGoal: (goal: number) => void;
  readonly onClose: () => void;
}

const GOAL_ERROR_TEXT = `目标需为 ${DAILY_GOAL_MIN}–${DAILY_GOAL_MAX} 之间的整数`;

/**
 * 写作统计面板：非模态浮层，展示总字数 / 场数 / 页数 / 元素数 / 今日字数与目标进度，
 * 并可编辑每日目标。开关不标脏、不触发保存。
 */
export function WritingStatsPanel({
  screenplay,
  pages,
  todayWords,
  goal,
  onSaveGoal,
  onClose,
}: WritingStatsPanelProps) {
  const [goalInput, setGoalInput] = useState(String(goal));
  const [goalError, setGoalError] = useState<string | null>(null);

  const elements = screenplay?.elements ?? [];
  const totalWords = screenplay === null ? 0 : countScreenplayWords(screenplay);
  const scenes = computeSceneRanges(elements);
  const elementCount = elements.length;
  const progress = goal > 0 ? Math.min(100, Math.round((todayWords / goal) * 100)) : 0;

  const handleSaveGoal = () => {
    const parsed = Number(goalInput.trim());
    const normalized = normalizeDailyGoal(parsed);
    if (!Number.isInteger(parsed) || parsed < DAILY_GOAL_MIN || parsed > DAILY_GOAL_MAX) {
      setGoalError(GOAL_ERROR_TEXT);
      return;
    }
    setGoalError(null);
    setGoalInput(String(normalized));
    onSaveGoal(normalized);
  };

  return (
    <aside className="ws-stats-panel" data-testid="writing-stats-panel" aria-label="写作统计">
      <div className="ws-stats-header">
        <span className="ws-stats-title">写作统计</span>
        <button
          type="button"
          data-testid="writing-stats-close-button"
          className="ws-stats-close"
          aria-label="关闭写作统计"
          onClick={onClose}
        >
          ×
        </button>
      </div>

      {screenplay === null ? (
        <p className="ws-stats-empty" data-testid="writing-stats-empty">
          打开剧本后查看写作统计
        </p>
      ) : (
        <div className="ws-stats-body">
          <div className="ws-stats-grid">
            <div className="ws-stats-cell">
              <span className="ws-stats-cell-label">总字数</span>
              <span className="ws-stats-cell-value" data-testid="writing-stats-total-words">
                {totalWords}
              </span>
            </div>
            <div className="ws-stats-cell">
              <span className="ws-stats-cell-label">场景</span>
              <span className="ws-stats-cell-value" data-testid="writing-stats-scenes">
                {scenes.length}
              </span>
            </div>
            <div className="ws-stats-cell">
              <span className="ws-stats-cell-label">页数</span>
              <span className="ws-stats-cell-value" data-testid="writing-stats-pages">
                {pages === null ? '—' : pages}
              </span>
            </div>
            <div className="ws-stats-cell">
              <span className="ws-stats-cell-label">元素</span>
              <span className="ws-stats-cell-value" data-testid="writing-stats-elements">
                {elementCount}
              </span>
            </div>
          </div>

          <div className="ws-stats-goal">
            <div className="ws-stats-goal-row">
              <span className="ws-stats-cell-label">今日字数</span>
              <span className="ws-stats-cell-value" data-testid="writing-stats-today-words">
                {todayWords}
              </span>
            </div>
            <div
              className="ws-stats-progress"
              role="progressbar"
              data-testid="writing-stats-goal-progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progress}
            >
              <div className="ws-stats-progress-bar" style={{ width: `${progress}%` }} />
            </div>
            <div className="ws-stats-goal-edit">
              <input
                data-testid="writing-stats-goal-input"
                className="ws-stats-goal-input"
                type="number"
                min={DAILY_GOAL_MIN}
                max={DAILY_GOAL_MAX}
                value={goalInput}
                onChange={(event) => setGoalInput(event.target.value)}
                aria-label="每日目标字数"
              />
              <Button testId="writing-stats-goal-save-button" size="sm" onClick={handleSaveGoal}>
                保存目标
              </Button>
            </div>
            {goalError !== null ? (
              <p className="ws-stats-goal-error" data-testid="writing-stats-goal-error">
                {goalError}
              </p>
            ) : null}
          </div>

          <div className="ws-stats-scene-list" data-testid="writing-stats-scene-list">
            {scenes.length === 0 ? (
              <p className="ws-stats-scenes-empty" data-testid="writing-stats-scenes-empty">
                还没有场景标题
              </p>
            ) : (
              scenes.map((scene) => (
                <div
                  key={scene.headingIndex}
                  className="ws-stats-scene-item"
                  data-testid="writing-stats-scene-item"
                >
                  <span className="ws-stats-scene-title">
                    {`${scene.displayNumber}. ${scene.title || '未命名场景'}`}
                  </span>
                  <span className="ws-stats-scene-words">{scene.wordCount} 字</span>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </aside>
  );
}
