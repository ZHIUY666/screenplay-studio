import { useState } from 'react';
import {
  CAMERA_MOVES,
  CAMERA_MOVE_LABELS,
  SHOT_SIZES,
  SHOT_SIZE_LABELS,
  STORYBOARD_LIMITS,
  sceneScriptLines,
  shotSceneStatus,
  type CameraMove,
  type ShotSize,
  type StoryboardShot,
} from '@core/storyboard';
import { ELEMENT_KIND_LABELS, type ElementKind } from '@core/model/element';
import type { Screenplay } from '@core/model/screenplay';
import { Button } from '@renderer/ui/button';

const EXCERPT_MAX_LINES = 40;

export interface InspectorScene {
  readonly id: string;
  readonly ordinal: number;
  readonly displayNumber: string;
  readonly heading: string;
}

export interface ShotInspectorProps {
  readonly shot: StoryboardShot | null;
  readonly scenes: readonly InspectorScene[];
  readonly screenplay: Screenplay;
  readonly onJumpToScript?: ((sceneId: string) => void) | undefined;
  readonly dataUrl: string | null;
  readonly missingAsset: boolean;
  readonly canMoveUp: boolean;
  readonly canMoveDown: boolean;
  readonly onPatch: (shotId: string, patch: Partial<Omit<StoryboardShot, 'id'>>) => void;
  readonly onChangeScene: (target: {
    readonly sceneRef: string | null;
    readonly sceneTitle: string;
    readonly sceneOrdinal: number;
  }) => void;
  readonly onMoveUp: () => void;
  readonly onMoveDown: () => void;
  readonly onDuplicate: () => void;
  readonly onDelete: () => void;
  readonly onClose: () => void;
  readonly onPickImage: () => void;
  readonly onRemoveImage: () => void;
}

const DURATION_MIN = 0;
const DURATION_MAX = STORYBOARD_LIMITS.durationMaxSec;

function clampDuration(value: number): number {
  if (Number.isNaN(value)) return 0;
  if (value < DURATION_MIN) return DURATION_MIN;
  if (value > DURATION_MAX) return DURATION_MAX;
  return value;
}

/** 右侧镜头编辑面板：全部字段受控，改动经 onPatch 进入自动保存。 */
export function ShotInspector({
  shot,
  scenes,
  screenplay,
  onJumpToScript,
  dataUrl,
  missingAsset,
  canMoveUp,
  canMoveDown,
  onPatch,
  onChangeScene,
  onMoveUp,
  onMoveDown,
  onDuplicate,
  onDelete,
  onClose,
  onPickImage,
  onRemoveImage,
}: ShotInspectorProps) {
  const [durationDraft, setDurationDraft] = useState<string>(() =>
    shot === null ? '' : String(shot.durationSec),
  );

  if (shot === null) {
    return (
      <aside className="sb-inspector" data-testid="sb-inspector" aria-label="镜头编辑">
        <p className="sb-inspector-empty" data-testid="sb-inspector-empty">
          选择一行镜头开始编辑
        </p>
      </aside>
    );
  }

  const patch = (p: Partial<Omit<StoryboardShot, 'id'>>) => onPatch(shot.id, p);

  const status = shotSceneStatus(screenplay, shot);
  const excerpt = sceneScriptLines(screenplay, shot.sceneRef);
  const visibleLines = excerpt.slice(0, EXCERPT_MAX_LINES);
  const omittedLineCount = excerpt.length - visibleLines.length;
  const jumpEnabled = status === 'linked' && shot.sceneRef !== null;
  const jumpTitle =
    status === 'linked'
      ? '在剧本中定位到该场次'
      : status === 'missing'
        ? '关联的剧本场次已缺失，无法定位'
        : '该镜头未关联剧本场次';

  const commitDuration = (raw: string) => {
    const parsed = Number.parseFloat(raw);
    if (Number.isFinite(parsed)) {
      patch({ durationSec: clampDuration(parsed) });
    }
  };

  const sceneOptions = scenes.map((scene) => ({
    value: scene.id,
    label: `${scene.displayNumber} · ${scene.heading === '' ? '（空场景）' : scene.heading}`,
  }));

  return (
    <aside className="sb-inspector" data-testid="sb-inspector" aria-label="镜头编辑">
      <header className="sb-inspector-heading-row">
        <h3 className="sb-inspector-heading" data-testid="sb-inspector-heading">
          {`镜头 ${shot.shotNo || shot.id}`}
        </h3>
        <button
          type="button"
          data-testid="sb-inspector-close-button"
          className="sb-inspector-close"
          aria-label="关闭编辑面板"
          onClick={onClose}
        >
          ×
        </button>
      </header>

      <details className="sb-script-excerpt" data-testid="sb-script-excerpt" open>
        <summary className="sb-script-excerpt-summary">剧本原文</summary>
        {excerpt.length === 0 ? (
          <p className="sb-script-excerpt-empty" data-testid="sb-script-excerpt-empty">
            该镜头未关联剧本场次
          </p>
        ) : (
          <>
            <ul className="sb-script-excerpt-list">
              {visibleLines.map((line, index) => (
                <li
                  key={`${line.kind}-${index}`}
                  className="sb-script-excerpt-line"
                  data-testid="sb-script-line"
                  data-kind={line.kind satisfies ElementKind}
                >
                  <span className="sb-script-excerpt-kind">{ELEMENT_KIND_LABELS[line.kind]}</span>
                  <span className="sb-script-excerpt-text">{line.text}</span>
                </li>
              ))}
            </ul>
            {omittedLineCount > 0 ? (
              <p className="sb-script-excerpt-omitted" data-testid="sb-script-excerpt-omitted">
                {`还有 ${omittedLineCount} 行未显示`}
              </p>
            ) : null}
          </>
        )}
        <Button
          testId="sb-script-jump-button"
          size="sm"
          disabled={!jumpEnabled}
          title={jumpTitle}
          onClick={() => {
            if (jumpEnabled && shot.sceneRef !== null) onJumpToScript?.(shot.sceneRef);
          }}
        >
          定位到剧本
        </Button>
      </details>

      <label className="sb-field">
        <span className="sb-field-label">镜名</span>
        <input
          data-testid="sb-field-title"
          value={shot.title}
          maxLength={STORYBOARD_LIMITS.shotTitleMax}
          onChange={(event) => patch({ title: event.target.value })}
          placeholder="未命名镜头"
        />
      </label>

      <label className="sb-field">
        <span className="sb-field-label">场次</span>
        <select
          data-testid="sb-field-scene"
          value={shot.sceneRef ?? ''}
          onChange={(event) => {
            const value = event.target.value;
            if (value === '') {
              onChangeScene({ sceneRef: null, sceneTitle: '', sceneOrdinal: 0 });
              return;
            }
            const scene = scenes.find((item) => item.id === value);
            if (scene !== undefined) {
              onChangeScene({
                sceneRef: scene.id,
                sceneTitle: scene.heading,
                sceneOrdinal: scene.ordinal,
              });
            }
          }}
        >
          <option value="">未关联</option>
          {sceneOptions.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>

      <div className="sb-field-row">
        <label className="sb-field">
          <span className="sb-field-label">镜号</span>
          <input
            data-testid="sb-field-shot-no"
            value={shot.shotNo}
            maxLength={STORYBOARD_LIMITS.shotNoMax}
            onChange={(event) => patch({ shotNo: event.target.value })}
          />
        </label>
        <label className="sb-field">
          <span className="sb-field-label">时长（秒）</span>
          <input
            data-testid="sb-field-duration"
            type="number"
            min={DURATION_MIN}
            max={DURATION_MAX}
            step={0.5}
            value={durationDraft}
            onChange={(event) => {
              setDurationDraft(event.target.value);
              const parsed = Number.parseFloat(event.target.value);
              if (Number.isFinite(parsed)) patch({ durationSec: clampDuration(parsed) });
            }}
            onBlur={(event) => {
              commitDuration(event.target.value);
              setDurationDraft(String(clampDuration(shot.durationSec)));
            }}
          />
        </label>
      </div>

      <label className="sb-field">
        <span className="sb-field-label">景别</span>
        <select
          data-testid="sb-field-size"
          value={shot.shotSize}
          onChange={(event) => patch({ shotSize: event.target.value as ShotSize })}
        >
          {SHOT_SIZES.map((size) => (
            <option key={size} value={size}>
              {SHOT_SIZE_LABELS[size]}
            </option>
          ))}
        </select>
      </label>

      <label className="sb-field">
        <span className="sb-field-label">运镜</span>
        <select
          data-testid="sb-field-move"
          value={shot.cameraMove}
          onChange={(event) => patch({ cameraMove: event.target.value as CameraMove })}
        >
          {CAMERA_MOVES.map((move) => (
            <option key={move} value={move}>
              {CAMERA_MOVE_LABELS[move]}
            </option>
          ))}
        </select>
      </label>

      <label className="sb-field">
        <span className="sb-field-label">画面内容</span>
        <textarea
          data-testid="sb-field-description"
          rows={3}
          value={shot.description}
          maxLength={STORYBOARD_LIMITS.textFieldMax}
          onChange={(event) => patch({ description: event.target.value })}
        />
      </label>

      <label className="sb-field">
        <span className="sb-field-label">台词 / 声音</span>
        <textarea
          data-testid="sb-field-dialogue"
          rows={2}
          value={shot.dialogue}
          maxLength={STORYBOARD_LIMITS.textFieldMax}
          onChange={(event) => patch({ dialogue: event.target.value })}
        />
      </label>

      <label className="sb-field">
        <span className="sb-field-label">备注</span>
        <textarea
          data-testid="sb-field-note"
          rows={2}
          value={shot.note}
          maxLength={STORYBOARD_LIMITS.textFieldMax}
          onChange={(event) => patch({ note: event.target.value })}
        />
      </label>

      <div className="sb-image-area">
        <div className="sb-image-preview" data-testid="sb-image-preview">
          {dataUrl !== null ? (
            <img alt="镜头图片" src={dataUrl} />
          ) : missingAsset ? (
            <span className="sb-image-missing" data-testid="sb-image-missing">
              图片文件缺失
            </span>
          ) : (
            <span className="sb-image-empty">无图片</span>
          )}
        </div>
        <div className="sb-image-actions">
          <Button testId="sb-image-pick-button" size="sm" onClick={onPickImage}>
            选择图片…
          </Button>
          {shot.image !== null ? (
            <Button testId="sb-image-remove-button" size="sm" kind="danger" onClick={onRemoveImage}>
              移除图片
            </Button>
          ) : null}
        </div>
      </div>

      <div className="sb-inspector-actions">
        <Button testId="sb-shot-move-up-button" size="sm" disabled={!canMoveUp} onClick={onMoveUp}>
          上移
        </Button>
        <Button
          testId="sb-shot-move-down-button"
          size="sm"
          disabled={!canMoveDown}
          onClick={onMoveDown}
        >
          下移
        </Button>
        <Button testId="sb-shot-duplicate-button" size="sm" onClick={onDuplicate}>
          复制镜头
        </Button>
        <Button
          testId="sb-shot-delete-button"
          size="sm"
          kind="danger"
          title="删除镜头（Delete）"
          onClick={onDelete}
        >
          删除镜头
        </Button>
      </div>
    </aside>
  );
}
