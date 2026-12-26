import { useState } from 'react';
import type { Diagnostic } from '@core/screenplay-format/diagnostics';
import { Button } from '@renderer/ui/button';

export interface RepairViewProps {
  readonly fileName: string;
  readonly rawText: string;
  readonly diagnostics: readonly Diagnostic[];
  readonly unsupportedVersion: boolean;
  readonly onReload: () => void;
  readonly onBack?: () => void;
  /** 可注入剪贴板；默认走 navigator.clipboard，失败兜底 textarea execCommand。 */
  readonly copyText?: (text: string) => Promise<boolean>;
}

/** 解析失败 / 版本过高时的只读修复视图：展示诊断、原文只读，不创建自动保存。 */
export function RepairView({
  fileName,
  rawText,
  diagnostics,
  unsupportedVersion,
  onReload,
  onBack,
  copyText,
}: RepairViewProps) {
  const [copied, setCopied] = useState(false);
  const notice = unsupportedVersion
    ? '该文件版本高于当前应用，只读打开'
    : '文件格式解析失败，已进入只读修复视图（不会自动保存覆盖）';

  const handleCopy = async () => {
    const success = copyText !== undefined ? await copyText(rawText) : await copyToClipboard(rawText);
    setCopied(success);
  };

  return (
    <div className="repair-view" data-testid="repair-view">
      <div className="repair-head">
        <h2>{notice}</h2>
        <span className="repair-file-name">{fileName}</span>
      </div>
      <ul className="repair-diagnostics">
        {diagnostics.map((diag, index) => (
          <li
            key={`${diag.code}-${diag.line}-${diag.column}-${index}`}
            data-testid="repair-diagnostic"
            data-line={diag.line}
            data-column={diag.column}
            data-code={diag.code}
          >
            第 {diag.line} 行 第 {diag.column} 列 · {diag.code} · {diag.message}
          </li>
        ))}
      </ul>
      <pre data-testid="repair-raw-text" className="repair-raw">
        {rawText}
      </pre>
      <div className="repair-actions">
        <Button testId="repair-copy-button" onClick={handleCopy}>
          {copied ? '已复制' : '复制全文'}
        </Button>
        <Button testId="repair-reload-button" kind="primary" onClick={onReload}>
          重新加载
        </Button>
        {onBack !== undefined ? (
          <Button testId="repair-back-button" onClick={onBack}>
            回到空态
          </Button>
        ) : null}
      </div>
    </div>
  );
}

async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard !== undefined) {
      await navigator.clipboard.writeText(text);
      return true;
    }
    return fallbackCopy(text);
  } catch {
    return fallbackCopy(text);
  }
}

function fallbackCopy(text: string): boolean {
  if (typeof document === 'undefined') return false;
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  document.body.removeChild(textarea);
  return ok;
}
