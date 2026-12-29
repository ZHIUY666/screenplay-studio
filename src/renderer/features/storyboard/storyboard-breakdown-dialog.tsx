import { useState } from 'react';
import {
  CAMERA_MOVES,
  CAMERA_MOVE_LABELS,
  SHOT_SIZES,
  SHOT_SIZE_LABELS,
  STORYBOARD_LIMITS,
  type CameraMove,
  type ShotCandidate,
  type ShotSize,
} from '@core/storyboard';
import { Button } from '@renderer/ui/button';
import { Dialog } from '@renderer/ui/dialog';
import type { InspectorScene } from './shot-inspector';

interface CandidateDraft {
  readonly title: string;
  readonly shotSize: ShotSize;
  readonly cameraMove: CameraMove;
  readonly durationSec: number;
  readonly description: string;
  readonly dialogue: string;
}

function toDraft(candidate: ShotCandidate): CandidateDraft {
  return {
    title: candidate.title,
    shotSize: candidate.shotSize,
    cameraMove: candidate.cameraMove,
    durationSec: candidate.durationSec,
    description: candidate.description,
    dialogue: candidate.dialogue,
  };
}

export interface StoryboardBreakdownDialogProps {
  readonly scenes: readonly InspectorScene[];
  readonly sceneId: string | null;
  readonly candidates: readonly ShotCandidate[];
  readonly onSceneChange: (sceneId: string | null) => void;
  readonly onClose: () => void;
  readonly onConfirm: (checked: readonly ShotCandidate[]) => void;
}

/** 规则化拆镜对话框：场次选择 + 候选勾选 / 行内编辑；纯受控，不落盘。 */
export function StoryboardBreakdownDialog({
  scenes,
  sceneId,
  candidates,
  onSceneChange,
  onClose,
  onConfirm,
}: StoryboardBreakdownDialogProps) {
  const [checked, setChecked] = useState<ReadonlySet<number>>(
    () => new Set(candidates.map((_, index) => index)),
  );
  const [drafts, setDrafts] = useState<readonly CandidateDraft[]>(() => candidates.map(toDraft));

  const toggleChecked = (index: number) => {
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  };

  const patchDraft = (index: number, patch: Partial<CandidateDraft>) => {
    setDrafts((prev) => prev.map((draft, i) => (i === index ? { ...draft, ...patch } : draft)));
  };

  const confirm = () => {
    const picked = candidates
      .map((candidate, index) => ({ candidate, index, draft: drafts[index]! }))
      .filter((entry) => checked.has(entry.index))
      .map((entry) => ({
        ...entry.candidate,
        title: entry.draft.title,
        shotSize: entry.draft.shotSize,
        cameraMove: entry.draft.cameraMove,
        durationSec: entry.draft.durationSec,
        description: entry.draft.description,
        dialogue: entry.draft.dialogue,
      }));
    if (picked.length === 0) return;
    onConfirm(picked);
  };

  return (
    <Dialog
      testId="sb-breakdown-dialog"
      title="剧本拆镜"
      size="wide"
      onClose={onClose}
      footer={
        <>
          <Button testId="sb-breakdown-cancel-button" onClick={onClose}>
            取消
          </Button>
          <Button
            testId="sb-breakdown-confirm-button"
            kind="primary"
            disabled={checked.size === 0}
            onClick={confirm}
          >
            {`添加 ${checked.size} 个镜头`}
          </Button>
        </>
      }
    >
      <div className="sb-breakdown-body">
        <label className="sb-breakdown-scene">
          <span className="sb-breakdown-scene-label">场次</span>
          <select
            data-testid="sb-breakdown-scene-select"
            value={sceneId ?? ''}
            onChange={(event) => {
              const value = event.target.value;
              onSceneChange(value === '' ? null : value);
            }}
          >
            {scenes.map((scene) => (
              <option key={scene.id} value={scene.id}>
                {`${scene.displayNumber} · ${scene.heading === '' ? '（空场景）' : scene.heading}`}
              </option>
            ))}
          </select>
        </label>

        {candidates.length === 0 ? (
          <p className="sb-breakdown-empty" data-testid="sb-breakdown-empty">
            该场次没有可拆分的镜头候选
          </p>
        ) : (
          <ul className="sb-breakdown-list">
            {candidates.map((candidate, index) => {
              const draft = drafts[index]!;
              return (
                <li
                  key={`${candidate.sceneRef ?? 'unlinked'}-${index}`}
                  className="sb-breakdown-row"
                  data-testid="sb-breakdown-row"
                  data-index={index}
                >
                  <label className="sb-breakdown-check">
                    <input
                      type="checkbox"
                      data-testid="sb-breakdown-checkbox"
                      checked={checked.has(index)}
                      onChange={() => toggleChecked(index)}
                    />
                    <span className="sb-breakdown-shot-no">{candidate.shotNo}</span>
                  </label>
                  <div className="sb-breakdown-fields">
                    <input
                      data-testid="sb-breakdown-title"
                      value={draft.title}
                      maxLength={STORYBOARD_LIMITS.shotTitleMax}
                      placeholder="镜名"
                      onChange={(event) => patchDraft(index, { title: event.target.value })}
                    />
                    <select
                      data-testid="sb-breakdown-size"
                      value={draft.shotSize}
                      onChange={(event) =>
                        patchDraft(index, { shotSize: event.target.value as ShotSize })
                      }
                    >
                      {SHOT_SIZES.map((size) => (
                        <option key={size} value={size}>
                          {SHOT_SIZE_LABELS[size]}
                        </option>
                      ))}
                    </select>
                    <select
                      data-testid="sb-breakdown-move"
                      value={draft.cameraMove}
                      onChange={(event) =>
                        patchDraft(index, { cameraMove: event.target.value as CameraMove })
                      }
                    >
                      {CAMERA_MOVES.map((move) => (
                        <option key={move} value={move}>
                          {CAMERA_MOVE_LABELS[move]}
                        </option>
                      ))}
                    </select>
                    <input
                      data-testid="sb-breakdown-duration"
                      type="number"
                      min={0}
                      step={0.5}
                      value={draft.durationSec}
                      onChange={(event) => {
                        const parsed = Number.parseFloat(event.target.value);
                        patchDraft(index, {
                          durationSec: Number.isFinite(parsed) ? parsed : 0,
                        });
                      }}
                    />
                    <textarea
                      data-testid="sb-breakdown-description"
                      rows={2}
                      value={draft.description}
                      maxLength={STORYBOARD_LIMITS.textFieldMax}
                      placeholder="画面内容"
                      onChange={(event) => patchDraft(index, { description: event.target.value })}
                    />
                    <textarea
                      data-testid="sb-breakdown-dialogue"
                      rows={2}
                      value={draft.dialogue}
                      maxLength={STORYBOARD_LIMITS.textFieldMax}
                      placeholder="台词 / 声音"
                      onChange={(event) => patchDraft(index, { dialogue: event.target.value })}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Dialog>
  );
}
