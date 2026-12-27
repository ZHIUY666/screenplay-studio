import { useMemo, useState } from 'react';
import type { AppError } from '@shared/errors';
import type { BackupInfo } from '@shared/types';
import { MAX_VERSION_LABEL_LENGTH } from '@shared/constants';
import type { Screenplay } from '@core/model/screenplay';
import { countScreenplayWords } from '@core/model/word-count';
import { deriveScenes } from '@core/model/derive-scenes';
import { Button } from '@renderer/ui/button';
import { Dialog } from '@renderer/ui/dialog';
import { ErrorBanner } from '@renderer/ui/error-banner';
import './versions-dialog.css';

/** 预览加载状态：idle=未选中，loading=读取中，ready=已解析，error=读取失败。 */
export interface VersionPreviewState {
  readonly status: 'idle' | 'loading' | 'ready' | 'error';
  readonly versionFileName: string | null;
  readonly screenplay?: Screenplay;
  readonly error?: AppError | null;
}

export interface VersionsDialogProps {
  readonly versions: readonly BackupInfo[];
  /** 列表加载错误；null/undefined 表示无错误。 */
  readonly error?: AppError | null;
  readonly selectedFileName: string | null;
  readonly onSelect: (fileName: string) => void;
  readonly preview: VersionPreviewState;
  readonly labelInput: string;
  readonly onLabelInputChange: (value: string) => void;
  readonly creating?: boolean;
  /** 创建 / 恢复 / 删除失败后的对话框内错误。 */
  readonly actionError?: AppError | null;
  readonly restoring?: boolean;
  readonly deleting?: boolean;
  readonly onRestore: (fileName: string) => void;
  readonly onDelete: (fileName: string) => void;
  readonly onCreate: () => void;
  /** 无活动剧本 / 空 scriptId 时禁用保存版本。 */
  readonly canCreate?: boolean;
  readonly onClose: () => void;
}

/** 字节数转可读尺寸：小于 1 KB 按字节，否则按 KB（一位小数）。 */
function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

/** 手动版本标签缺省回退「手动版本」；唯一自动快照恒为「自动保存」。 */
function versionLabel(version: BackupInfo): string {
  return version.kind === 'manual' ? (version.label ?? '手动版本') : '自动保存';
}

function versionBadge(version: BackupInfo): string {
  return version.kind === 'manual' ? '手动' : '自动';
}

/** 版本管理对话框：左侧版本列表、右侧只读预览（自动快照与手动版本均可切换 / 删除）；业务调用由壳层用例执行。 */
export function VersionsDialog({
  versions,
  error,
  selectedFileName,
  onSelect,
  preview,
  labelInput,
  onLabelInputChange,
  creating,
  actionError,
  restoring,
  deleting,
  onRestore,
  onDelete,
  onCreate,
  canCreate,
  onClose,
}: VersionsDialogProps) {
  const [restoreConfirmFileName, setRestoreConfirmFileName] = useState<string | null>(null);
  const [deleteConfirmFileName, setDeleteConfirmFileName] = useState<string | null>(null);

  // 切换选中项时清除内联二次确认态，避免沿用到下一份版本上。
  const handleSelect = (fileName: string) => {
    setRestoreConfirmFileName(null);
    setDeleteConfirmFileName(null);
    onSelect(fileName);
  };

  const selected = useMemo(
    () => versions.find((version) => version.fileName === selectedFileName) ?? null,
    [versions, selectedFileName],
  );

  const previewReady = preview.status === 'ready' && preview.screenplay !== undefined;
  const readyScreenplay = previewReady ? preview.screenplay : undefined;
  const showReady = previewReady && selected !== null && readyScreenplay !== undefined;
  const readyVersion = showReady ? selected : null;

  const statsText =
    readyScreenplay === undefined
      ? ''
      : `${countScreenplayWords(readyScreenplay)} 字 · ${deriveScenes(readyScreenplay.elements).length} 场`;

  const handleLabelKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      onCreate();
    }
  };

  const readyBody =
    readyVersion === null || readyScreenplay === undefined ? null : (
      <div
        key={readyVersion.fileName}
        className="versions-preview-body"
        data-testid="version-preview-content"
      >
        <header className="versions-preview-header">
          <div className="versions-preview-title-row">
            <span className="version-preview-title" data-testid="version-preview-title">
              {versionLabel(readyVersion)}
            </span>
            <span
              className="version-preview-badge"
              data-testid="version-preview-badge"
              data-kind={readyVersion.kind}
            >
              {versionBadge(readyVersion)}
            </span>
          </div>
          <div className="versions-preview-meta">
            <span className="version-preview-time" data-testid="version-preview-time">
              {new Date(readyVersion.savedAtMs).toLocaleString()}
            </span>
            <span className="version-preview-stats" data-testid="version-preview-stats">
              {statsText}
            </span>
          </div>
        </header>

        <div className="versions-preview-blocks" data-testid="version-preview-blocks">
          {readyScreenplay.elements.map((element) => (
            <div
              key={element.id}
              data-testid="version-preview-block"
              data-kind={element.kind}
              className={`versions-preview-block sp-kind-${element.kind}`}
            >
              {element.text === '' ? '\u00a0' : element.text}
            </div>
          ))}
        </div>

        <div className="versions-preview-actions">
          <Button
            testId="version-restore-button"
            size="sm"
            disabled={restoring === true}
            onClick={() => setRestoreConfirmFileName(readyVersion.fileName)}
          >
            切换到此版本
          </Button>
          <Button
            testId="version-delete-button"
            kind="danger"
            size="sm"
            disabled={deleting === true}
            onClick={() => setDeleteConfirmFileName(readyVersion.fileName)}
          >
            删除此版本
          </Button>
        </div>

        {restoreConfirmFileName === readyVersion.fileName ? (
          <div className="versions-confirm-bar" data-testid="version-restore-confirm-bar">
            <p className="versions-confirm-text">
              切换后当前内容将被此版本覆盖，无法撤销（如需保留请先保存当前版本）。
            </p>
            <div className="versions-confirm-actions">
              <Button
                testId="version-restore-confirm"
                kind="primary"
                size="sm"
                disabled={restoring === true}
                onClick={() => onRestore(readyVersion.fileName)}
              >
                确认切换
              </Button>
              <Button
                testId="version-restore-cancel"
                size="sm"
                disabled={restoring === true}
                onClick={() => setRestoreConfirmFileName(null)}
              >
                取消
              </Button>
            </div>
          </div>
        ) : null}

        {deleteConfirmFileName === readyVersion.fileName ? (
          <div className="versions-confirm-bar" data-testid="version-delete-confirm-bar">
            <p className="versions-confirm-text">
              {readyVersion.kind === 'manual'
                ? '删除后不可恢复。'
                : '删除后不可恢复，下次编辑保存时会重新生成自动保存。'}
            </p>
            <div className="versions-confirm-actions">
              <Button
                testId="version-delete-confirm"
                kind="danger"
                size="sm"
                disabled={deleting === true}
                onClick={() => onDelete(readyVersion.fileName)}
              >
                确认删除
              </Button>
              <Button
                testId="version-delete-cancel"
                size="sm"
                disabled={deleting === true}
                onClick={() => setDeleteConfirmFileName(null)}
              >
                取消
              </Button>
            </div>
          </div>
        ) : null}
      </div>
    );

  return (
    <Dialog testId="versions-dialog" title="版本管理" size="wide" onClose={onClose}>
      <div className="versions-root">
        <div className="versions-create">
          <label className="form-label" htmlFor="version-label-input">
            版本说明（可选）
          </label>
          <div className="versions-create-row">
            <input
              id="version-label-input"
              data-testid="version-label-input"
              className="versions-label-input"
              value={labelInput}
              maxLength={MAX_VERSION_LABEL_LENGTH}
              placeholder="版本说明（可选），例如：第二稿 / 送审版"
              onChange={(event) => onLabelInputChange(event.target.value)}
              onKeyDown={handleLabelKeyDown}
            />
            <Button
              testId="version-create-button"
              kind="primary"
              size="sm"
              disabled={creating === true || canCreate === false}
              onClick={onCreate}
            >
              {creating === true ? '保存中…' : '保存当前版本'}
            </Button>
          </div>
        </div>

        {actionError !== null && actionError !== undefined ? (
          <ErrorBanner testId="versions-action-error" error={actionError} />
        ) : null}

        <div className="versions-columns">
          <section className="versions-list-pane">
            {error !== null && error !== undefined ? <ErrorBanner error={error} /> : null}
            {versions.length === 0 ? (
              <p className="versions-empty" data-testid="versions-empty">
                还没有历史版本。编辑并保存后会生成一份自动保存，也可以保存当前版本。
              </p>
            ) : (
              <ul className="versions-list" data-testid="versions-list">
                {versions.map((version) => {
                  const isSelected = version.fileName === selectedFileName;
                  return (
                    <li key={version.fileName}>
                      <button
                        type="button"
                        data-testid="version-item"
                        data-version-file={version.fileName}
                        data-version-kind={version.kind}
                        data-selected={isSelected ? 'true' : undefined}
                        aria-current={isSelected ? 'true' : undefined}
                        className={`version-item${isSelected ? ' versions-item-selected' : ''}`}
                        onClick={() => handleSelect(version.fileName)}
                      >
                        <span className="version-item-main">
                          <span className="version-item-label" data-testid="version-item-label">
                            {versionLabel(version)}
                          </span>
                          <span className="version-item-meta">
                            <span
                              className="version-item-badge"
                              data-testid="version-item-badge"
                              data-kind={version.kind}
                            >
                              {versionBadge(version)}
                            </span>
                            <span className="version-item-time" data-testid="version-item-time">
                              {new Date(version.savedAtMs).toLocaleString()}
                            </span>
                            <span className="version-item-size" data-testid="version-item-size">
                              {formatBytes(version.sizeBytes)}
                            </span>
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section
            className="versions-preview-pane"
            data-state={preview.status}
            data-testid="version-preview"
          >
            {preview.status === 'loading' ? (
              <p className="versions-preview-hint" data-testid="version-preview-loading">
                正在加载预览…
              </p>
            ) : preview.status === 'error' ? (
              <div data-testid="version-preview-error">
                {preview.error !== undefined && preview.error !== null ? (
                  <ErrorBanner error={preview.error} />
                ) : (
                  <p className="versions-preview-hint">预览加载失败。</p>
                )}
              </div>
            ) : readyBody === null ? (
              <p className="versions-preview-hint" data-testid="version-preview-empty">
                选择一个版本查看内容
              </p>
            ) : (
              readyBody
            )}
          </section>
        </div>
      </div>
    </Dialog>
  );
}
