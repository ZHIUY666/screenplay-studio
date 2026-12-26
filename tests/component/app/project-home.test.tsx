// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ManagedProjectSummary, OpenedProject, ScriptSummary } from '@shared/types';
import type { UseCases } from '@renderer/services/use-cases';
import { WelcomePage } from '@renderer/pages/project-home/welcome-page';
import { createFakeServices } from '../../fixtures/fake-services';

const ISO = '2026-01-01T00:00:00.000Z';

function makeScript(fileName: string, over: Partial<ScriptSummary> = {}): ScriptSummary {
  return {
    fileName,
    scriptId: `sp_${fileName}`,
    title: fileName.replace(/\.screenplay$/, ''),
    sizeBytes: 1,
    modifiedAtMs: Date.now() - 1_000,
    createdAtMs: Date.now() - 1_000,
    parseOk: true,
    wordCount: 128,
    ...over,
  };
}

function makeSummary(dir: string, over: Partial<ManagedProjectSummary> = {}): ManagedProjectSummary {
  return {
    dir,
    projectId: `prj_${dir}`,
    name: `项目 ${dir}`,
    status: 'ok',
    scriptCount: 1,
    modifiedAtMs: Date.now() - 1_000,
    createdAtMs: Date.now() - 1_000,
    lastOpenedAtMs: Date.now() - 1_000,
    scripts: [makeScript('ep-1.screenplay')],
    ...over,
  };
}

function makeOpened(dir: string, name: string): OpenedProject {
  return {
    project: {
      schemaVersion: 1,
      id: `prj_${dir}`,
      name,
      preset: 'us-feature',
      autosaveMs: 1200,
      createdAt: ISO,
      updatedAt: ISO,
    },
    dir,
    scripts: [],
  };
}

type OpenedHandler = (
  project: OpenedProject,
  intent?: { readonly scriptFileName?: string; readonly openNewScript?: boolean },
) => void;

function renderHome(useCases: Partial<UseCases>, onOpened: OpenedHandler = vi.fn<OpenedHandler>()) {
  const { services } = createFakeServices({ useCases });
  render(<WelcomePage services={services} onOpened={onOpened} />);
  return onOpened;
}

async function openCardMenu(): Promise<void> {
  await screen.findByTestId('project-card-menu-button');
  fireEvent.click(screen.getAllByTestId('project-card-menu-button')[0]!);
}

async function clickMenuItem(label: string): Promise<void> {
  const item = await screen.findByText(label);
  fireEvent.click(item);
}

describe('项目首页', () => {
  it('渲染项目卡片与默认选中项目的剧本文件区', async () => {
    const scripts = [
      makeScript('ep-1.screenplay', { wordCount: 128 }),
      makeScript('ep-2.screenplay', { title: '第二集', wordCount: 96 }),
    ];
    const list = [
      makeSummary('/tmp/a', { name: '夜班', scripts, scriptCount: 2 }),
      makeSummary('/tmp/b', { name: '雾中来客', scripts: [], scriptCount: 0 }),
    ];
    renderHome({ listProjects: vi.fn().mockResolvedValue({ ok: true, value: list }) });

    await screen.findAllByTestId('project-card');
    expect(screen.getAllByTestId('project-card')).toHaveLength(2);
    expect(screen.getAllByText('夜班').length).toBeGreaterThan(0);
    expect(screen.getAllByText('雾中来客').length).toBeGreaterThan(0);
    expect(await screen.findByText('ep-1')).not.toBeNull();
    expect(screen.getByText(/128 字/)).not.toBeNull();
    expect(screen.getByText(/96 字/)).not.toBeNull();
  });

  it('单击切换选中项目，剧本区跟随切换', async () => {
    const list = [
      makeSummary('/tmp/a', { name: '夜班' }),
      makeSummary('/tmp/b', { name: '雾中来客', scripts: [makeScript('b.screenplay', { title: 'B 剧本' })] }),
    ];
    renderHome({ listProjects: vi.fn().mockResolvedValue({ ok: true, value: list }) });

    await screen.findAllByTestId('project-card');
    const cards = screen.getAllByTestId('project-card');
    await vi.waitFor(() => expect(cards[0]!.getAttribute('aria-current')).toBe('true'));

    fireEvent.click(cards[1]!);
    expect(cards[1]!.getAttribute('aria-current')).toBe('true');
    expect(cards[0]!.getAttribute('aria-current')).toBeNull();
    expect(await screen.findByText('B 剧本')).not.toBeNull();
  });

  it('点击剧本「打开」带 scriptFileName 进入项目', async () => {
    const list = [makeSummary('/tmp/a', { scripts: [makeScript('ep-1.screenplay')] })];
    const openProject = vi.fn().mockResolvedValue({ ok: true, value: makeOpened('/tmp/a', '项目 a') });
    const onOpened = renderHome({ listProjects: vi.fn().mockResolvedValue({ ok: true, value: list }), openProject });

    await screen.findByTestId('project-script-open-button');
    fireEvent.click(screen.getByTestId('project-script-open-button'));

    await vi.waitFor(() => expect(onOpened).toHaveBeenCalledTimes(1));
    expect(openProject).toHaveBeenCalledWith({ dir: '/tmp/a' });
    expect(onOpened).toHaveBeenCalledWith(
      expect.objectContaining({ dir: '/tmp/a' }),
      { scriptFileName: 'ep-1.screenplay' },
    );
  });

  it('无剧本时点击「新建剧本」带 openNewScript 进入项目', async () => {
    const list = [makeSummary('/tmp/a', { scripts: [], scriptCount: 0 })];
    const openProject = vi.fn().mockResolvedValue({ ok: true, value: makeOpened('/tmp/a', '项目 a') });
    const onOpened = renderHome({ listProjects: vi.fn().mockResolvedValue({ ok: true, value: list }), openProject });

    await screen.findByTestId('project-empty-new-script-button');
    fireEvent.click(screen.getByTestId('project-empty-new-script-button'));

    await vi.waitFor(() => expect(onOpened).toHaveBeenCalledTimes(1));
    expect(onOpened).toHaveBeenCalledWith(
      expect.objectContaining({ dir: '/tmp/a' }),
      { openNewScript: true },
    );
  });

  it('双击卡片或 Enter 打开项目，Space 仅选中', async () => {
    const list = [makeSummary('/tmp/a')];
    const openProject = vi.fn().mockResolvedValue({ ok: true, value: makeOpened('/tmp/a', '项目 a') });
    renderHome({ listProjects: vi.fn().mockResolvedValue({ ok: true, value: list }), openProject });

    await screen.findByTestId('project-card');
    const card = screen.getByTestId('project-card');

    fireEvent.doubleClick(card);
    await vi.waitFor(() => expect(openProject).toHaveBeenCalledTimes(1));

    fireEvent.keyDown(card, { key: 'Enter' });
    await vi.waitFor(() => expect(openProject).toHaveBeenCalledTimes(2));

    fireEvent.keyDown(card, { key: ' ' });
    expect(openProject).toHaveBeenCalledTimes(2);
  });

  it('不可用项目显示状态文案且禁用打开', async () => {
    const list = [
      makeSummary('/tmp/missing', { status: 'missing', name: '丢失项目' }),
      makeSummary('/tmp/invalid', { status: 'invalid', name: '损坏项目' }),
    ];
    const openProject = vi.fn().mockResolvedValue({ ok: true, value: makeOpened('/tmp/missing', 'x') });
    renderHome({ listProjects: vi.fn().mockResolvedValue({ ok: true, value: list }), openProject });

    await screen.findByText('丢失项目');
    expect(screen.getByText('文件夹不可用')).not.toBeNull();
    expect(screen.getByText('项目文件损坏')).not.toBeNull();

    const cards = screen.getAllByTestId('project-card');
    fireEvent.doubleClick(cards[0]!);
    fireEvent.doubleClick(cards[1]!);
    expect(openProject).not.toHaveBeenCalled();
  });

  it('重命名：非法名称禁用确认，成功后刷新列表', async () => {
    const list = [makeSummary('/tmp/a', { name: '旧名' })];
    const renameProject = vi.fn().mockResolvedValue({ ok: true, value: makeSummary('/tmp/a', { name: '新名' }) });
    const listProjects = vi.fn().mockResolvedValue({ ok: true, value: list });
    renderHome({ listProjects, renameProject });

    await openCardMenu();
    await clickMenuItem('重命名');
    await screen.findByTestId('rename-project-dialog');

    const input = screen.getByTestId('rename-project-input');
    const confirm = screen.getByTestId('rename-project-confirm') as HTMLButtonElement;
    fireEvent.change(input, { target: { value: '  .  ' } });
    expect(confirm.disabled).toBe(true);

    fireEvent.change(input, { target: { value: '  新名  ' } });
    expect(confirm.disabled).toBe(false);

    fireEvent.click(confirm);
    await vi.waitFor(() => expect(renameProject).toHaveBeenCalledWith({ dir: '/tmp/a', name: '新名' }));
    await vi.waitFor(() => expect(listProjects).toHaveBeenCalledTimes(2));
  });

  it('删除项目：目录已移入 .trash 时提示已移动到 .trash', async () => {
    const list = [makeSummary('/tmp/a')];
    const trashProject = vi.fn().mockResolvedValue({ ok: true, value: { trashed: true } });
    const listProjects = vi.fn().mockResolvedValue({ ok: true, value: list });
    renderHome({ listProjects, trashProject });

    await openCardMenu();
    await clickMenuItem('删除');
    await screen.findByTestId('delete-project-dialog');
    expect(screen.getByText(/\.trash/)).not.toBeNull();
    expect(screen.getByText(/恢复/)).not.toBeNull();

    fireEvent.click(screen.getByTestId('delete-project-confirm'));
    await vi.waitFor(() => expect(trashProject).toHaveBeenCalledWith({ dir: '/tmp/a' }));
    await screen.findByText('已移动到 .trash');
  });

  it('删除时目录本就不存在：提示已从项目列表移除', async () => {
    const list = [makeSummary('/tmp/a')];
    const trashProject = vi.fn().mockResolvedValue({ ok: true, value: { trashed: false } });
    const listProjects = vi.fn().mockResolvedValue({ ok: true, value: list });
    renderHome({ listProjects, trashProject });

    await openCardMenu();
    await clickMenuItem('删除');
    await screen.findByTestId('delete-project-dialog');
    fireEvent.click(screen.getByTestId('delete-project-confirm'));

    await vi.waitFor(() => expect(trashProject).toHaveBeenCalledWith({ dir: '/tmp/a' }));
    await screen.findByText('已从项目列表移除');
  });

  it('在文件夹中显示调用 revealProject', async () => {
    const revealProject = vi.fn().mockResolvedValue({ ok: true, value: null });
    renderHome({ listProjects: vi.fn().mockResolvedValue({ ok: true, value: [makeSummary('/tmp/a')] }), revealProject });

    await openCardMenu();
    await clickMenuItem('在文件夹中显示');
    await vi.waitFor(() => expect(revealProject).toHaveBeenCalledWith({ dir: '/tmp/a' }));
  });

  it('无项目显示空状态与新建按钮', async () => {
    renderHome({ listProjects: vi.fn().mockResolvedValue({ ok: true, value: [] }) });

    await screen.findByText('还没有项目');
    expect(screen.getByText('创建一个项目，开始整理你的剧本。')).not.toBeNull();
    expect(screen.getByTestId('create-project-empty-button')).not.toBeNull();
  });

  it('列表失败显示常驻横幅，重试后重新拉取', async () => {
    const listProjects = vi.fn().mockResolvedValue({
      ok: false,
      error: { code: 'FS_READ_FAILED', message: '读取失败', traceId: 'tr_x', retryable: true },
    });
    renderHome({ listProjects });

    await screen.findByTestId('project-list-error-banner');
    expect(listProjects).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('error-banner-retry'));
    await vi.waitFor(() => expect(listProjects).toHaveBeenCalledTimes(2));
  });

  it('读取超过 300ms 才显示骨架', async () => {
    vi.useFakeTimers();
    try {
      let resolveList: (value: { ok: true; value: readonly ManagedProjectSummary[] }) => void = () => undefined;
      const listProjects = vi.fn().mockReturnValue(
        new Promise<{ ok: true; value: readonly ManagedProjectSummary[] }>((resolve) => {
          resolveList = resolve;
        }),
      );
      renderHome({ listProjects });

      act(() => {
        vi.advanceTimersByTime(200);
      });
      expect(screen.queryByTestId('home-skeleton-card')).toBeNull();

      act(() => {
        vi.advanceTimersByTime(200);
      });
      expect(screen.getAllByTestId('home-skeleton-card')).toHaveLength(3);
      expect(screen.getAllByTestId('home-skeleton-row')).toHaveLength(2);

      await act(async () => {
        resolveList({ ok: true, value: [] });
      });
      expect(screen.queryByText('还没有项目')).not.toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});

