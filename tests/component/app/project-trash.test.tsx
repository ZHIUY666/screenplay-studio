// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ManagedProjectSummary, TrashedProjectSummary } from '@shared/types';
import type { UseCases } from '@renderer/services/use-cases';
import { WelcomePage } from '@renderer/pages/project-home/welcome-page';
import { createFakeServices } from '../../fixtures/fake-services';

function makeItem(over: Partial<TrashedProjectSummary> = {}): TrashedProjectSummary {
  return {
    id: 'trp_1',
    name: '夜班剧场',
    deletedAtMs: 1_700_000_000_000,
    recoverable: true,
    ...over,
  };
}

function makeSummary(name = '夜班剧场'): ManagedProjectSummary {
  return {
    dir: '/tmp/parents/夜班',
    projectId: 'prj_fake',
    name,
    status: 'ok',
    scriptCount: 0,
    modifiedAtMs: 0,
    createdAtMs: 0,
    lastOpenedAtMs: 0,
    scripts: [],
  };
}

function renderHome(useCases: Partial<UseCases>) {
  const onOpened = vi.fn();
  const { services } = createFakeServices({ useCases });
  render(<WelcomePage services={services} onOpened={onOpened} />);
  return { onOpened };
}

async function openTrashDialog(): Promise<void> {
  fireEvent.click(screen.getByTestId('trash-button'));
  await screen.findByTestId('project-trash-dialog');
}

describe('首页项目回收站', () => {
  it('空态：回收站无条目时显示空提示', async () => {
    const listTrashedProjects = vi.fn().mockResolvedValue({ ok: true, value: [] });
    renderHome({
      listProjects: vi.fn().mockResolvedValue({ ok: true, value: [] }),
      listTrashedProjects,
    });
    await openTrashDialog();
    await screen.findByTestId('project-trash-empty');
    expect(listTrashedProjects).toHaveBeenCalledTimes(1);
  });

  it('加载态：拉取回收站列表期间显示加载提示', async () => {
    const pending = new Promise<{ ok: true; value: readonly TrashedProjectSummary[] }>(() => {});
    const listTrashedProjects = vi.fn().mockReturnValue(pending);
    renderHome({
      listProjects: vi.fn().mockResolvedValue({ ok: true, value: [] }),
      listTrashedProjects,
    });
    fireEvent.click(screen.getByTestId('trash-button'));
    await screen.findByTestId('project-trash-loading');
  });

  it('列表展示名称 / 时间 / 状态；不可恢复项恢复按钮禁用', async () => {
    const items = [
      makeItem(),
      makeItem({ id: 'trp_2', name: '损坏项目', recoverable: false }),
    ];
    renderHome({
      listProjects: vi.fn().mockResolvedValue({ ok: true, value: [] }),
      listTrashedProjects: vi.fn().mockResolvedValue({ ok: true, value: items }),
    });
    await openTrashDialog();
    await screen.findAllByTestId('project-trash-item');

    expect(screen.getAllByTestId('project-trash-item')).toHaveLength(2);
    expect(screen.getByText('夜班剧场')).not.toBeNull();
    expect(screen.getByText('损坏项目')).not.toBeNull();
    expect(screen.getByText('可恢复')).not.toBeNull();
    expect(screen.getByText('不可恢复')).not.toBeNull();

    const buttons = screen.getAllByTestId('project-trash-restore-button') as HTMLButtonElement[];
    expect(buttons[0]!.disabled).toBe(false);
    expect(buttons[1]!.disabled).toBe(true);
  });

  it('恢复成功：toast 提示、刷新回收站与首页列表，对话框保持打开', async () => {
    const restoreTrashedProject = vi.fn().mockResolvedValue({ ok: true, value: makeSummary() });
    const listProjects = vi.fn().mockResolvedValue({ ok: true, value: [] });
    const listTrashedProjects = vi.fn().mockResolvedValue({ ok: true, value: [makeItem()] });
    renderHome({ listProjects, listTrashedProjects, restoreTrashedProject });

    await openTrashDialog();
    fireEvent.click(screen.getByTestId('project-trash-restore-button'));

    await vi.waitFor(() =>
      expect(restoreTrashedProject).toHaveBeenCalledWith({ trashedId: 'trp_1' }),
    );
    await screen.findByText('已恢复项目');
    // 首页列表与回收站列表均刷新。
    expect(listProjects).toHaveBeenCalledTimes(2);
    expect(listTrashedProjects).toHaveBeenCalledTimes(2);
    // 对话框保持打开。
    expect(screen.getByTestId('project-trash-dialog')).not.toBeNull();
  });

  it('列表失败：显示错误态与重试按钮，重试后重新拉取', async () => {
    const listTrashedProjects = vi.fn().mockResolvedValue({
      ok: false,
      error: { code: 'FS_READ_FAILED', message: '读取失败', traceId: 'tr_x', retryable: true },
    });
    renderHome({
      listProjects: vi.fn().mockResolvedValue({ ok: true, value: [] }),
      listTrashedProjects,
    });
    await openTrashDialog();
    await screen.findByTestId('project-trash-error');

    fireEvent.click(screen.getByTestId('project-trash-retry-button'));
    await vi.waitFor(() => expect(listTrashedProjects).toHaveBeenCalledTimes(2));
  });

  it('恢复失败：对话框内展示错误，条目保留', async () => {
    const restoreTrashedProject = vi.fn().mockResolvedValue({
      ok: false,
      error: { code: 'FS_NOT_FOUND', message: '项目已不在回收站', traceId: 'tr_x', retryable: false },
    });
    renderHome({
      listProjects: vi.fn().mockResolvedValue({ ok: true, value: [] }),
      listTrashedProjects: vi.fn().mockResolvedValue({ ok: true, value: [makeItem()] }),
      restoreTrashedProject,
    });
    await openTrashDialog();
    fireEvent.click(screen.getByTestId('project-trash-restore-button'));

    await screen.findByTestId('project-trash-action-error');
    expect(screen.getByText('项目已不在回收站')).not.toBeNull();
    expect(screen.getAllByTestId('project-trash-item')).toHaveLength(1);
  });

  it('关闭按钮关闭回收站对话框', async () => {
    renderHome({
      listProjects: vi.fn().mockResolvedValue({ ok: true, value: [] }),
      listTrashedProjects: vi.fn().mockResolvedValue({ ok: true, value: [] }),
    });
    await openTrashDialog();
    fireEvent.click(screen.getByTestId('project-trash-close-button'));
    await vi.waitFor(() =>
      expect(screen.queryByTestId('project-trash-dialog')).toBeNull(),
    );
  });
});
