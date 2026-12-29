import { useMemo, useState } from 'react';
import type { AppError } from '@shared/errors';
import type { BackupInfo } from '@shared/types';
import {
  MAX_VERSION_LABEL_LENGTH,
  STORYBOARD_AUTO_VERSION_FILE_NAME,
} from '@shared/constants';
import type { Screenplay } from '@core/model/screenplay';
import type { Storyboard } from '@core/storyboard/types';
import {
  buildStoryboardView,
  CAMERA_MOVE_LABELS,
  formatDurationHuman,
  SHOT_SIZE_LABELS,
  storyboardDurationStats,
} from '@core/storyboard';
import { Button } from '@renderer/ui/button';
import { Dialog } from '@renderer/ui/dialog';
import { ErrorBanner } from '@renderer/ui/error-banner';
import '../project/versions-dialog.css';
import './storyboard-versions-dialog.css';

/** 预览加载状态：idle=未选中，loading=读取中，ready=已解析，error=读取 / 解析失败。 */
export interface StoryboardVersionPreviewState {
  readonly status: 'idle' | 'loading' | 'ready' | 'error';
  readonly versionFileName: string | null;
  readonly storyboard?: Storyboard;
  readonly error?: AppError | null;
}

export interface StoryboardVersionsDialogProps {
  readonly versions: readonly BackupInfo[];
  /** 列表加载错误；null/undefined 表示无错误。 */
  readonly error?: AppError | null;
  readonly selectedFileName: string | null;
  readonly onSelect: (fileName: string) => void;
  readonly preview: StoryboardVersionPreviewState;
  readonly screenplay: Screenplay;
  readonly labelInput: string;
  readonly onLabelInputChange: (value: string) => void;
  readonly creating?: boolean;
  /** 创建 / 切换 / 删除失败后的对话框内错误。 */
  readonly actionError?: AppError | null;
  readonly restoring?: boolean;
  readonly deleting?: boolean;
  readonly onRestore: (fileName: string) => void;
  readonly onDelete: (fileName: string) => void;
  readonly onCreate: () => void;
  /** 未加载 / 损坏 / 空分镜时禁用保存版本。 */
  readonly canCreate?: boolean;
  readonly onClose: () => void;
}

/** 字节数转可读尺寸：小于 1 KB 按字节，否则按 KB（一位小数）。 */
function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

/** 版本名称：手动版本缺省回退「手动版本」；唯一自动快照「自动保存」；历史安全备份「安全备份」。 */
function versionLabel(version: BackupInfo): string {
  if (version.kind === 'manual') return version.label ?? '手动版本';
  return version.fileName === STORYBOARD_AUTO_VERSION_FILE_NAME ? '自动保存' : '安全备份';
}

function versionBadge(version: BackupInfo): string {
  if (version.kind === 'manual') return '手动';
  return version.fileName === STORYBOARD_AUTO_VERSION_FILE_NAME ? '自动' : '安全备份';
}

/**
 * 分镜版本管理对话框：左侧版本列表（自动快照 / 历史安全备份 / 手动版本），右侧只读预览
 * （标题、统计、场次分组与镜头表格）；切换 / 删除均内联二次确认，业务调用由 Workbench 执行。
 */
export function StoryboardVersionsDialog({
  versions,
  error,
  selectedFileName,
  onSelect,
  preview,
  screenplay,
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
}: StoryboardVersionsDialogProps) {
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

  const previewStoryboard = preview.status === 'ready' ? preview.storyboard : undefined;
  const readyStoryboard =
    selected !== null && previewStoryboard !== undefined ? previewStoryboard : null;
  const readyVersion = readyStoryboard !== null ? selected : null;

  const previewView = useMemo(
    () => (previewStoryboard === undefined ? null : buildStoryboardView(screenplay, previewStoryboard)),
    [screenplay, previewStoryboard],
  );
  const previewStats = useMemo(
    () => (previewView === null ? null : storyboardDurationStats(previewView)),
    [previewView],
  );

  const handleLabelKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      if (canCreate !== false && creating !== true) onCreate();
    }
  };

  const readyBody =
    readyVersion === null || readyStoryboard === null || previewView === null ? null : (
      <div
        key={readyVersion.fileName}
        className="versions-preview-body sbv-preview-body"
        data-testid="sb-version-preview-content"
      >
        <header className="versions-preview-header">
          <div className="versions-preview-title-row">
            <span className="version-preview-title" data-testid="sb-version-preview-label">
              {versionLabel(readyVersion)}
            </span>
            <span
              className="version-preview-badge"
              data-testid="sb-version-preview-badge"
              data-kind={readyVersion.kind}
            >
              {versionBadge(readyVersion)}
            </span>
          </div>
          <div className="versions-preview-meta">
            <span className="version-preview-time" data-testid="sb-version-preview-time">
              {new Date(readyVersion.savedAtMs).toLocaleString()}
            </span>
            <span className="version-preview-stats" data-testid="sb-version-preview-stats">
              {`${previewView.totalShots} 镜 · ${previewView.sceneCount} 场 · 总时长 ${formatDurationHuman(
                previewStats?.totalSec ?? 0,
              )}`}
            </span>
          </div>
        </header>

        <div className="sbv-preview-title" data-testid="sb-version-preview-title">
          {readyStoryboard.title}
        </div>

        {readyStoryboard.shots.length === 0 ? (
          <p className="sbv-preview-empty" data-testid="sb-version-preview-empty-shots">
            该版本为空分镜（0 个镜头）。
          </p>
        ) : (
          <div className="sbv-preview-groups" data-testid="sb-version-preview-groups">
            {previewView.groups
              .filter((group) => group.shots.length > 0)
              .map((group) => {
                const key = group.kind === 'scene' ? group.sceneId : '__unlinked__';
                const heading =
                  group.kind === 'scene'
                    ? `${group.displayNumber} · ${group.heading === '' ? '（空场景）' : group.heading}`
                    : '未关联';
                return (
                  <section
                    key={key}
                    className="sbv-preview-group"
                    data-testid="sb-version-preview-group"
                  >
                    <div className="sbv-preview-group-heading">
                      <span className="sbv-preview-group-title">{heading}</span>
                      <span className="sbv-preview-group-count">{`${group.shots.length} 镜`}</span>
                    </div>
                    <table className="sbv-preview-table">
                      <thead>
                        <tr>
                          <th scope="col">镜号</th>
                          <th scope="col">镜名</th>
                          <th scope="col">景别</th>
                          <th scope="col">运镜</th>
                          <th scope="col">时长</th>
                          <th scope="col">画面内容</th>
                          <th scope="col">台词 / 声音</th>
                        </tr>
                      </thead>
                      <tbody>
                        {group.shots.map((shot) => (
                          <tr key={shot.id} data-testid="sb-version-preview-shot">
                            <td>{shot.shotNo}</td>
                            <td>{shot.title}</td>
                            <td>{SHOT_SIZE_LABELS[shot.shotSize]}</td>
                            <td>{CAMERA_MOVE_LABELS[shot.cameraMove]}</td>
                            <td>{`${shot.durationSec}s`}</td>
                            <td className="sbv-preview-text">{shot.description}</td>
                            <td className="sbv-preview-text">{shot.dialogue}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </section>
                );
              })}
          </div>
        )}

        <div className="versions-preview-actions">
          <Button
            testId="sb-version-restore-button"
            size="sm"
            disabled={restoring === true}
            onClick={() => setRestoreConfirmFileName(readyVersion.fileName)}
          >
            切换到此版本
          </Button>
          <Button
            testId="sb-version-delete-button"
            kind="danger"
            size="sm"
            disabled={deleting === true}
            onClick={() => setDeleteConfirmFileName(readyVersion.fileName)}
          >
            删除此版本
          </Button>
        </div>

        {restoreConfirmFileName === readyVersion.fileName ? (
          <div className="versions-confirm-bar" data-testid="sb-version-restore-confirm-bar">
            <p className="versions-confirm-text">
              切换后当前分镜将被此版本覆盖并写入磁盘，无法撤销（如需保留请先保存当前版本）。
            </p>
            <div className="versions-confirm-actions">
              <Button
                testId="sb-version-restore-confirm"
                kind="primary"
                size="sm"
                disabled={restoring === true}
                onClick={() => onRestore(readyVersion.fileName)}
              >
                确认切换
              </Button>
              <Button
                testId="sb-version-restore-cancel"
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
          <div className="versions-confirm-bar" data-testid="sb-version-delete-confirm-bar">
            <p className="versions-confirm-text">
              {readyVersion.kind === 'manual'
                ? '删除后不可恢复。'
                : '删除后不可恢复，下次保存分镜时会重新生成自动保存。'}
            </p>
            <div className="versions-confirm-actions">
              <Button
                testId="sb-version-delete-confirm"
                kind="danger"
                size="sm"
                disabled={deleting === true}
                onClick={() => onDelete(readyVersion.fileName)}
              >
                确认删除
              </Button>
              <Button
                testId="sb-version-delete-cancel"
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
    <Dialog testId="sb-versions-dialog" title="分镜版本管理" size="wide" onClose={onClose}>
      <div className="versions-root">
        <div className="versions-create">
          <label className="form-label" htmlFor="sb-version-label-input">
            版本说明（可选）
          </label>
          <div className="versions-create-row">
            <input
              id="sb-version-label-input"
              data-testid="sb-version-label-input"
              className="versions-label-input"
              value={labelInput}
              maxLength={MAX_VERSION_LABEL_LENGTH}
              placeholder="版本说明（可选），例如：初稿 / 送审版"
              onChange={(event) => onLabelInputChange(event.target.value)}
              onKeyDown={handleLabelKeyDown}
            />
            <Button
              testId="sb-version-create-button"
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
          <ErrorBanner testId="sb-versions-action-error" error={actionError} />
        ) : null}

        <div className="versions-columns">
          <section className="versions-list-pane">
            {error !== null && error !== undefined ? <ErrorBanner error={error} /> : null}
            {versions.length === 0 ? (
              <p className="versions-empty" data-testid="sb-versions-empty">
                还没有分镜历史版本。编辑并保存后会生成自动保存，也可以保存当前版本。
              </p>
            ) : (
              <ul className="versions-list" data-testid="sb-versions-list">
                {versions.map((version) => {
                  const isSelected = version.fileName === selectedFileName;
                  return (
                    <li key={version.fileName}>
                      <button
                        type="button"
                        data-testid="sb-version-item"
                        data-version-file={version.fileName}
                        data-version-kind={version.kind}
                        data-selected={isSelected ? 'true' : undefined}
                        aria-current={isSelected ? 'true' : undefined}
                        className={`version-item${isSelected ? ' versions-item-selected' : ''}`}
                        onClick={() => handleSelect(version.fileName)}
                      >
                        <span className="version-item-main">
                          <span className="version-item-label" data-testid="sb-version-item-label">
                            {versionLabel(version)}
                          </span>
                          <span className="version-item-meta">
                            <span
                              className="version-item-badge"
                              data-testid="sb-version-item-badge"
                              data-kind={version.kind}
                            >
                              {versionBadge(version)}
                            </span>
                            <span className="version-item-time" data-testid="sb-version-item-time">
                              {new Date(version.savedAtMs).toLocaleString()}
                            </span>
                            <span className="version-item-size" data-testid="sb-version-item-size">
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
            data-testid="sb-version-preview"
          >
            {preview.status === 'loading' ? (
              <p className="versions-preview-hint" data-testid="sb-version-preview-loading">
                正在加载预览…
              </p>
            ) : preview.status === 'error' ? (
              <div data-testid="sb-version-preview-error">
                {preview.error !== undefined && preview.error !== null ? (
                  <ErrorBanner error={preview.error} />
                ) : (
                  <p className="versions-preview-hint">预览加载失败。</p>
                )}
              </div>
            ) : readyBody === null ? (
              <p className="versions-preview-hint" data-testid="sb-version-preview-empty">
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