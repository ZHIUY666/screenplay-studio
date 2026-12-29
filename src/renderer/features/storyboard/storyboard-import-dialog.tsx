import { useMemo, useState } from 'react';
import type {
  ImportSceneMatch,
  ParsedStoryboardImport,
  StoryboardImportDiagnostic,
} from '@core/storyboard';
import type { AppError } from '@shared/errors';
import { SHORT_TRACE_ID_LENGTH } from '@shared/constants';
import { Button } from '@renderer/ui/button';
import { Dialog } from '@renderer/ui/dialog';
import type { InspectorScene } from './shot-inspector';

export type ImportMode = 'append' | 'replace';

export interface StoryboardImportDialogProps {
  readonly fileName: string;
  readonly format: 'storyboard' | 'csv' | 'xlsx';
  /** 解析成功后的草稿；解析失败时为 null。 */
  readonly parsed: ParsedStoryboardImport | null;
  /** 解析失败诊断；非空时展示错误列表。 */
  readonly parseDiagnostics: readonly StoryboardImportDiagnostic[] | null;
  readonly matches: readonly ImportSceneMatch[];
  readonly scenes: readonly InspectorScene[];
  readonly busy: boolean;
  readonly error: AppError | null;
  readonly onClose: () => void;
  readonly onConfirm: (input: {
    readonly mode: ImportMode;
    readonly sceneChoices: Readonly<Record<string, string | null>>;
  }) => void;
}

function shortTraceId(traceId: string): string {
  return traceId.slice(-SHORT_TRACE_ID_LENGTH);
}

/** 导入预览 / 场次匹配 / 追加替换确认对话框；纯受控，不直接调用用例。 */
export function StoryboardImportDialog({
  fileName,
  format,
  parsed,
  parseDiagnostics,
  matches,
  scenes,
  busy,
  error,
  onClose,
  onConfirm,
}: StoryboardImportDialogProps) {
  const [mode, setMode] = useState<ImportMode>('append');
  const [choices, setChoices] = useState<Readonly<Record<string, string | null>>>(() =>
    Object.fromEntries(matches.map((match) => [match.sceneKey, match.matchedSceneId])),
  );

  const isParseError = parseDiagnostics !== null;

  const resolvedChoice = (match: ImportSceneMatch): string | null =>
    choices[match.sceneKey] ?? match.matchedSceneId;

  const stats = useMemo(() => {
    let matched = 0;
    let unmatched = 0;
    for (const match of matches) {
      if (resolvedChoice(match) !== null) matched += match.shotCount;
      else unmatched += match.shotCount;
    }
    return { matched, unmatched };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [matches, choices]);

  const totalShots = parsed?.drafts.length ?? 0;
  const sceneCount = matches.length;

  const handleSelect = (sceneKey: string, raw: string) => {
    setChoices((prev) => ({ ...prev, [sceneKey]: raw === '' ? null : raw }));
  };

  const handleConfirm = () => {
    if (busy) return;
    onConfirm({ mode, sceneChoices: choices });
  };

  const formatLabel =
    format === 'storyboard' ? '原生 .storyboard' : format === 'xlsx' ? 'Excel' : 'CSV';

  return (
    <Dialog
      testId="sb-import-dialog"
      title="导入分镜"
      size="wide"
      onClose={() => {
        if (!busy) onClose();
      }}
      footer={
        isParseError ? (
          <Button testId="sb-import-cancel-button" onClick={onClose}>
            关闭
          </Button>
        ) : (
          <>
            <Button testId="sb-import-cancel-button" disabled={busy} onClick={onClose}>
              取消
            </Button>
            <Button
              testId="sb-import-confirm-button"
              kind="primary"
              disabled={busy}
              onClick={handleConfirm}
            >
              {busy ? '导入中…' : '开始导入'}
            </Button>
          </>
        )
      }
    >
      {isParseError ? (
        <div className="sb-import-errors-pane">
          <h3 className="sb-import-errors-title" data-testid="sb-import-errors-title">
            文件无法导入，请修正以下问题
          </h3>
          <ul className="sb-import-errors" data-testid="sb-import-errors">
            {parseDiagnostics.map((diagnostic, index) => (
              <li key={`${diagnostic.code}-${diagnostic.row ?? 'doc'}-${index}`}>
                {diagnostic.row !== null ? `第 ${diagnostic.row} 行：` : ''}
                {diagnostic.message}
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <div className="sb-import-body">
          <div className="sb-import-meta">
            <span className="sb-import-file-name" data-testid="sb-import-file-name">
              {fileName}
            </span>
            <span className="sb-import-format-tag">{formatLabel}</span>
            <span className="sb-import-summary" data-testid="sb-import-summary">
              {`共 ${totalShots} 个镜头，来自 ${sceneCount} 个场次`}
            </span>
          </div>

          <ul className="sb-import-match-list" data-testid="sb-import-match-list">
            {matches.map((match) => {
              const resolved = resolvedChoice(match);
              const ordinalLabel = match.sceneOrdinal > 0 ? String(match.sceneOrdinal) : '—';
              const titleLabel = match.sceneTitle === '' ? '—' : match.sceneTitle;
              return (
                <li
                  key={match.sceneKey}
                  className="sb-import-match-row"
                  data-testid="sb-import-match-row"
                  data-source-key={match.sceneKey}
                >
                  <div className="sb-import-match-source">
                    <span className="sb-import-match-source-title">
                      {`${ordinalLabel} · ${titleLabel}`}
                    </span>
                    <span className="sb-import-match-count">{`${match.shotCount} 镜`}</span>
                  </div>
                  <select
                    data-testid="sb-import-match-select"
                    value={resolved ?? ''}
                    onChange={(event) => handleSelect(match.sceneKey, event.target.value)}
                  >
                    <option value="">未关联（保留原场次信息）</option>
                    {scenes.map((scene) => (
                      <option key={scene.id} value={scene.id}>
                        {`${scene.displayNumber} · ${scene.heading === '' ? '（空场景）' : scene.heading}`}
                      </option>
                    ))}
                  </select>
                </li>
              );
            })}
          </ul>

          <p className="sb-import-match-summary" data-testid="sb-import-match-summary">
            {`已匹配 ${stats.matched} 镜 / 未匹配 ${stats.unmatched} 镜`}
          </p>

          {parsed !== null && parsed.diagnostics.length > 0 ? (
            <ul className="sb-import-warnings" data-testid="sb-import-warnings">
              {parsed.diagnostics.map((warning, index) => (
                <li key={`${warning.code}-${warning.row ?? 'doc'}-${index}`}>{warning.message}</li>
              ))}
            </ul>
          ) : null}

          <fieldset className="sb-import-mode">
            <legend>导入方式</legend>
            <label className="sb-import-mode-option">
              <input
                type="radio"
                name="sb-import-mode"
                value="append"
                data-testid="sb-import-mode-append"
                checked={mode === 'append'}
                onChange={() => setMode('append')}
              />
              <span>
                <span className="sb-import-mode-title">追加到现有分镜</span>
                <span className="sb-import-mode-desc">
                  保留现有镜头，把导入镜头追加到各场次末尾。
                </span>
              </span>
            </label>
            <label className="sb-import-mode-option">
              <input
                type="radio"
                name="sb-import-mode"
                value="replace"
                data-testid="sb-import-mode-replace"
                checked={mode === 'replace'}
                onChange={() => setMode('replace')}
              />
              <span>
                <span className="sb-import-mode-title">替换现有分镜</span>
                <span className="sb-import-mode-desc">用导入内容替换现有全部分镜。</span>
              </span>
            </label>
            {mode === 'replace' ? (
              <p className="sb-import-replace-warning" data-testid="sb-import-replace-warning">
                替换前会自动备份当前分镜到
                .backup/&lt;剧本&gt;/storyboards/，原内容可随时从磁盘备份恢复。
              </p>
            ) : null}
          </fieldset>

          {error !== null ? (
            <div className="sb-import-error" data-testid="sb-import-error" role="alert">
              {error.message}
              <span className="sb-import-error-meta">编号 {shortTraceId(error.traceId)}</span>
            </div>
          ) : null}
        </div>
      )}
    </Dialog>
  );
}
