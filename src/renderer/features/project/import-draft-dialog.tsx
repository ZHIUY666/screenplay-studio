import { useState } from 'react';
import { ELEMENT_KINDS, ELEMENT_KIND_LABELS, type ElementKind } from '@core/model/element';
import type { DraftParseResult, DraftSourceFormat } from '@core/import';
import { uniqueScriptFileName } from '@shared/file-name';
import type { AppError } from '@shared/errors';
import type { ImportDraftElement } from '@renderer/services/use-cases';
import { Button } from '@renderer/ui/button';
import { Dialog } from '@renderer/ui/dialog';
import { IconButton } from '@renderer/ui/icon-button';
import { XIcon, AlertIcon } from '@renderer/ui/icons';
import './import-draft-dialog.css';

/** 粗稿来源格式的中文标签。 */
const FORMAT_LABELS: Readonly<Record<DraftSourceFormat, string>> = {
  txt: '纯文本（TXT）',
  md: 'Markdown',
  docx: 'Word（DOCX）',
  screenplay: '纸游剧本（.screenplay）',
};

/** 粗稿文件扩展名（大小写不敏感）。 */
const DRAFT_EXTENSION = /\.(txt|md|markdown|docx|screenplay)$/i;

/** 去掉粗稿文件的扩展名；无法识别扩展名时原样返回。 */
function stripDraftExtension(fileName: string): string {
  const dotIndex = fileName.lastIndexOf('.');
  if (dotIndex < 0) return fileName;
  return DRAFT_EXTENSION.test(fileName) ? fileName.slice(0, dotIndex) : fileName;
}

/** 字节数转可读尺寸。 */
function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

type ConfidenceLevel = 'high' | 'medium' | 'low';

function confidenceLevel(confidence: number): ConfidenceLevel {
  if (confidence >= 0.8) return 'high';
  if (confidence >= 0.55) return 'medium';
  return 'low';
}

const CONFIDENCE_LABELS: Readonly<Record<ConfidenceLevel, string>> = {
  high: '高',
  medium: '中',
  low: '低',
};

interface DraftRowState {
  readonly id: string;
  readonly kind: ElementKind;
  readonly text: string;
  readonly confidence: number;
  readonly sourceLine: number;
}

export interface ImportDraftDialogProps {
  /** 解析后的粗稿结果（元素 / 提示 / 统计 / 建议标题）。 */
  readonly draft: DraftParseResult;
  /** 来源文件名（不含目录）。 */
  readonly fileName: string;
  /** 来源文件格式。 */
  readonly format: DraftSourceFormat;
  /** 来源文件字节数。 */
  readonly sizeBytes: number;
  /** 当前项目已有剧本文件名（用于目标文件名去重）。 */
  readonly existingNames: readonly string[];
  /** 导入进行中：禁用全部交互，防止重复提交。 */
  readonly busy: boolean;
  /** 导入失败后的错误；null 表示无错误。 */
  readonly error: AppError | null;
  /** 确认导入：标题已 trim，元素为当前保留行的类型与文本。 */
  readonly onConfirm: (input: {
    readonly title: string;
    readonly elements: readonly ImportDraftElement[];
  }) => void;
  /** 取消导入；busy 中由组件内部拦截。 */
  readonly onCancel: () => void;
}

/**
 * 粗稿导入预览对话框：展示来源信息、统计与解析提示，允许改类型、删行、改标题，
 * 确认后把保留行交给上层用例落盘。纯受控展示，不直接调用用例。
 */
export function ImportDraftDialog({
  draft,
  fileName,
  format,
  sizeBytes,
  existingNames,
  busy,
  error,
  onConfirm,
  onCancel,
}: ImportDraftDialogProps) {
  const [title, setTitle] = useState(() => draft.suggestedTitle ?? stripDraftExtension(fileName));
  const [rows, setRows] = useState<readonly DraftRowState[]>(() =>
    draft.elements.map((element, index) => ({
      id: `${element.sourceLine}-${index}`,
      kind: element.kind,
      text: element.text,
      confidence: element.confidence,
      sourceLine: element.sourceLine,
    })),
  );

  const trimmedTitle = title.trim();
  const targetFileName =
    trimmedTitle.length > 0 ? uniqueScriptFileName(trimmedTitle, existingNames) : null;
  const confirmDisabled = busy || trimmedTitle.length === 0 || rows.length === 0;

  const updateKind = (id: string, kind: ElementKind) => {
    setRows((prev) => prev.map((row) => (row.id === id ? { ...row, kind } : row)));
  };

  const removeRow = (id: string) => {
    setRows((prev) => prev.filter((row) => row.id !== id));
  };

  const handleConfirm = () => {
    if (confirmDisabled) return;
    onConfirm({
      title: trimmedTitle,
      elements: rows.map((row) => ({ kind: row.kind, text: row.text })),
    });
  };

  const handleClose = () => {
    if (!busy) onCancel();
  };

  return (
    <Dialog
      testId="import-draft-dialog"
      title="导入粗稿"
      size="form"
      onClose={handleClose}
      footer={
        <>
          <Button testId="import-draft-cancel" disabled={busy} onClick={handleClose}>
            取消
          </Button>
          <Button
            testId="import-draft-confirm"
            kind="primary"
            disabled={confirmDisabled}
            onClick={handleConfirm}
          >
            {busy ? '导入中…' : '导入并打开'}
          </Button>
        </>
      }
    >
      <div className="import-meta">
        <span className="import-meta-file" title={fileName}>
          {fileName}
        </span>
        <span>{FORMAT_LABELS[format]}</span>
        <span>{formatSize(sizeBytes)}</span>
        <span>
          共 {draft.stats.elementCount} 个元素 · {draft.stats.sceneCount} 场 · 字数{' '}
          {draft.stats.characterCount} 字
        </span>
      </div>

      {draft.issues.length > 0 ? (
        <div className="import-issues" data-testid="import-draft-issues">
          <AlertIcon className="import-issues-icon" />
          <ul>
            {draft.issues.map((issue) => (
              <li key={`${issue.code}-${issue.line ?? 'doc'}`}>
                {issue.message}
                {issue.line !== undefined ? `（第 ${issue.line} 行）` : ''}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {error !== null ? (
        <div className="import-error" data-testid="import-draft-error" role="alert">
          {error.message}
        </div>
      ) : null}

      <label className="form-field">
        <span className="form-label">剧本标题</span>
        <input
          data-testid="import-draft-title"
          value={title}
          maxLength={200}
          disabled={busy}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="剧本标题"
        />
      </label>
      <div className="import-target" data-testid="import-draft-target-file">
        {targetFileName === null ? '—' : `将保存为：${targetFileName}`}
      </div>

      <div className="import-rows" data-testid="import-draft-elements">
        {rows.length === 0 ? (
          <p className="import-rows-empty" data-testid="import-draft-elements-empty">
            没有可导入的元素，请至少保留一行
          </p>
        ) : (
          rows.map((row, index) => {
            const level = confidenceLevel(row.confidence);
            return (
              <div
                key={row.id}
                className={`import-row${level === 'low' ? ' import-row-low' : ''}`}
                data-testid="import-draft-element-row"
                data-confidence={level}
              >
                <span className="import-row-index">{index + 1}</span>
                <select
                  data-testid="import-draft-kind-select"
                  value={row.kind}
                  disabled={busy}
                  onChange={(event) => updateKind(row.id, event.target.value as ElementKind)}
                >
                  {ELEMENT_KINDS.map((kind) => (
                    <option key={kind} value={kind}>
                      {ELEMENT_KIND_LABELS[kind]}
                    </option>
                  ))}
                </select>
                <span className="import-row-text">{row.text}</span>
                <span
                  className={`import-row-confidence import-confidence-${level}`}
                  data-testid="import-draft-confidence"
                  data-confidence={level}
                >
                  {CONFIDENCE_LABELS[level]}
                </span>
                <IconButton
                  testId="import-draft-remove"
                  label="删除此行"
                  disabled={busy}
                  onClick={() => removeRow(row.id)}
                >
                  <XIcon />
                </IconButton>
              </div>
            );
          })
        )}
      </div>
    </Dialog>
  );
}
