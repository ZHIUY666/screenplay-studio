// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Diagnostic } from '@core/screenplay-format/diagnostics';
import { RepairView } from '@renderer/pages/script-editor/repair-view';

const DIAGNOSTICS: Diagnostic[] = [
  { severity: 'error', code: 'FORMAT_MISSING_VERSION', message: '缺少版本头', line: 1, column: 1 },
  { severity: 'error', code: 'FORMAT_UNKNOWN_TAG', message: '未知标签', line: 4, column: 3 },
];

describe('RepairView', () => {
  it('展示诊断行号/列号/错误码，原文只读呈现', () => {
    render(
      <RepairView
        fileName="broken.screenplay"
        rawText="%bad\n@bogus"
        diagnostics={DIAGNOSTICS}
        unsupportedVersion={false}
        onReload={() => undefined}
      />,
    );

    const rows = screen.getAllByTestId('repair-diagnostic');
    expect(rows).toHaveLength(2);
    const first = rows[0]!;
    const second = rows[1]!;
    expect(first.getAttribute('data-line')).toBe('1');
    expect(first.getAttribute('data-column')).toBe('1');
    expect(first.getAttribute('data-code')).toBe('FORMAT_MISSING_VERSION');
    expect(second.getAttribute('data-line')).toBe('4');
    expect(screen.getByTestId('repair-raw-text').textContent).toContain('%bad');
  });

  it('复制按钮经剪贴板复制全文', async () => {
    const copyText = vi.fn().mockResolvedValue(true);
    render(
      <RepairView
        fileName="broken.screenplay"
        rawText="要复制的正文"
        diagnostics={[]}
        unsupportedVersion={false}
        onReload={() => undefined}
        copyText={copyText}
      />,
    );
    fireEvent.click(screen.getByTestId('repair-copy-button'));
    await vi.waitFor(() => expect(copyText).toHaveBeenCalledWith('要复制的正文'));
  });

  it('重新加载按钮触发回调', () => {
    const onReload = vi.fn();
    render(
      <RepairView
        fileName="broken.screenplay"
        rawText=""
        diagnostics={DIAGNOSTICS}
        unsupportedVersion
        onReload={onReload}
      />,
    );
    fireEvent.click(screen.getByTestId('repair-reload-button'));
    expect(onReload).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('repair-view').textContent).toContain('版本高于当前应用');
  });
});
