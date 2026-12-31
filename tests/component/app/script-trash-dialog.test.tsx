// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { err, ok, type ScriptSummary, type TrashedScriptSummary } from '@shared/types';
import type { AppError } from '@shared/errors';
import { ServicesContext } from '@renderer/services/services-context';
import { ScriptTrashDialog } from '@renderer/features/project/script-trash-dialog';
import type { UseCases } from '@renderer/services/use-cases';
import { createFakeServices } from '../../fixtures/fake-services';

const WAIT = { timeout: 5_000 } as const;
const DIR = '/tmp/projects/test';

const RECOVERABLE: TrashedScriptSummary = {
  trashName: 'lxsr6x6q__night-shift.screenplay',
  originalFileName: 'night-shift.screenplay',
  deletedAtMs: 1_700_000_000_000,
  sizeBytes: 128,
  recoverable: true,
};

const UNRECOVERABLE: TrashedScriptSummary = {
  trashName: 'lxsr6x6q-2__broken.screenplay',
  originalFileName: 'broken.screenplay',
  deletedAtMs: 1_700_000_000_001,
  sizeBytes: 16,
  recoverable: false,
};

const RESTORED_SUMMARY: ScriptSummary = {
  fileName: 'night-shift.screenplay',
  scriptId: 'sp_test',
  title: '夜班',
  sizeBytes: 128,
  modifiedAtMs: 1_700_000_000_000,
  createdAtMs: 1_700_000_000_000,
  parseOk: true,
};

const ERROR: AppError = {
  code: 'FS_READ_FAILED',
  message: '读取失败',
  traceId: 'tr_test',
  retryable: true,
};

function renderDialog(useCases: Partial<UseCases>) {
  const onRestored = vi.fn();
  const onToast = vi.fn();
  const onClose = vi.fn();
  const { services } = createFakeServices({ useCases });
  render(
    <ServicesContext.Provider value={services}>
      <ScriptTrashDialog
        dir={DIR}
        onClose={onClose}
        onRestored={onRestored}
        onToast={onToast}
      />
    </ServicesContext.Provider>,
  );
  return { onRestored, onToast, onClose, services };
}

async function flush(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

describe('剧本回收站对话框', () => {
  it('加载完成后列出条目：原名、时间、大小与可恢复状态', async () => {
    const listTrashedScripts = vi.fn().mockResolvedValue(ok([RECOVERABLE, UNRECOVERABLE]));
    renderDialog({ listTrashedScripts });

    const items = await screen.findAllByTestId('script-trash-item', undefined, WAIT);
    expect(items).toHaveLength(2);
    expect(items[0]!.dataset.trashName).toBe(RECOVERABLE.trashName);
    expect(
      items[0]!.querySelector('[data-testid="script-trash-item-name"]')!.textContent,
    ).toContain(RECOVERABLE.originalFileName);
    expect(
      items[0]!.querySelector('[data-testid="script-trash-item-size"]')!.textContent,
    ).toContain('128 B');
    const recoverableStatus = items[0]!.querySelector(
      '[data-testid="script-trash-item-status"]',
    )! as HTMLElement;
    expect(recoverableStatus.dataset.recoverable).toBe('true');

    const unrecoverableStatus = items[1]!.querySelector(
      '[data-testid="script-trash-item-status"]',
    )! as HTMLElement;
    expect(unrecoverableStatus.dataset.recoverable).toBe('false');
  });

  it('空列表显示空态提示', async () => {
    const listTrashedScripts = vi.fn().mockResolvedValue(ok([]));
    renderDialog({ listTrashedScripts });
    await screen.findByTestId('script-trash-empty', undefined, WAIT);
    expect(screen.queryByTestId('script-trash-item')).toBeNull();
  });

  it('列表失败显示错误态与重试按钮；重试后重新拉取', async () => {
    const listTrashedScripts = vi
      .fn()
      .mockResolvedValueOnce(err(ERROR))
      .mockResolvedValue(ok([RECOVERABLE]));
    renderDialog({ listTrashedScripts });

    await screen.findByTestId('script-trash-error', undefined, WAIT);
    fireEvent.click(screen.getByTestId('script-trash-retry-button'));
    await screen.findByTestId('script-trash-item', undefined, WAIT);
    expect(listTrashedScripts).toHaveBeenCalledTimes(2);
  });

  it('恢复成功：提示已恢复剧本、刷新列表与侧栏，不切换当前文档', async () => {
    const listTrashedScripts = vi.fn().mockResolvedValue(ok([RECOVERABLE]));
    const restoreTrashedScript = vi.fn().mockResolvedValue(ok(RESTORED_SUMMARY));
    const loadScript = vi.fn();
    const { onRestored, onToast } = renderDialog({
      listTrashedScripts,
      restoreTrashedScript,
      loadScript,
    });

    await screen.findByTestId('script-trash-item', undefined, WAIT);
    fireEvent.click(screen.getByTestId('script-trash-restore-button'));

    await vi.waitFor(() => expect(restoreTrashedScript).toHaveBeenCalledTimes(1), WAIT);
    expect(restoreTrashedScript.mock.calls[0]![0]).toEqual({
      dir: DIR,
      trashName: RECOVERABLE.trashName,
    });
    await vi.waitFor(() => expect(onRestored).toHaveBeenCalledTimes(1), WAIT);
    await vi.waitFor(() => expect(onToast).toHaveBeenCalledWith('已恢复剧本', 'info'), WAIT);
    // 恢复后重新拉取回收站列表。
    expect(listTrashedScripts).toHaveBeenCalledTimes(2);
    // 不打开恢复项、不触发离开保护：不调用 loadScript。
    expect(loadScript).not.toHaveBeenCalled();
  });

  it('恢复失败：对话框内显示操作错误，条目保留', async () => {
    const listTrashedScripts = vi.fn().mockResolvedValue(ok([RECOVERABLE]));
    const restoreTrashedScript = vi.fn().mockResolvedValue(err(ERROR));
    renderDialog({ listTrashedScripts, restoreTrashedScript });

    await screen.findByTestId('script-trash-item', undefined, WAIT);
    fireEvent.click(screen.getByTestId('script-trash-restore-button'));

    await screen.findByTestId('script-trash-action-error', undefined, WAIT);
    expect(restoreTrashedScript).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('script-trash-item')).toBeTruthy();
  });

  it('不可恢复条目的恢复按钮禁用', async () => {
    const listTrashedScripts = vi.fn().mockResolvedValue(ok([UNRECOVERABLE]));
    renderDialog({ listTrashedScripts });
    await screen.findByTestId('script-trash-item', undefined, WAIT);
    const button = screen.getByTestId('script-trash-restore-button') as HTMLButtonElement;
    expect(button.disabled).toBe(true);
  });

  it('关闭按钮触发 onClose', async () => {
    const listTrashedScripts = vi.fn().mockResolvedValue(ok([]));
    const { onClose } = renderDialog({ listTrashedScripts });
    await flush();
    fireEvent.click(screen.getByTestId('script-trash-close-button'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
