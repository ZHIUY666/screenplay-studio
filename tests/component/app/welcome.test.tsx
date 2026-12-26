// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { WelcomePage } from '@renderer/pages/project-home/welcome-page';
import { createFakeServices } from '../../fixtures/fake-services';

describe('WelcomePage', () => {
  it('打开项目：选择目录后调用 project.open，成功进入工作区', async () => {
    const { services, calls } = createFakeServices({
      bridgeOverrides: {
        chooseDirectory: async () => ({ ok: true as const, value: { path: '/tmp/projects/demo' }, traceId: 'tr_t' }),
      },
    });
    const onOpened = vi.fn();
    render(<WelcomePage services={services} onOpened={onOpened} />);

    fireEvent.click(screen.getByTestId('open-project-button'));
    await screen.findByTestId('welcome-page');

    expect(calls['dialog.chooseDirectory']?.length).toBe(1);
    expect(calls['project.open']?.[0]?.[0]).toMatchObject({ dir: '/tmp/projects/demo' });
    await vi.waitFor(() => expect(onOpened).toHaveBeenCalledTimes(1));
    expect(onOpened).toHaveBeenCalledWith(expect.objectContaining({ dir: '/tmp/projects/demo' }));
  });

  it('新建项目：空名称时确认禁用，填写后调用 project.create 进入工作区', async () => {
    const { services, calls } = createFakeServices();
    const onOpened = vi.fn();
    render(<WelcomePage services={services} onOpened={onOpened} />);

    fireEvent.click(screen.getByTestId('create-project-button'));
    await screen.findByTestId('create-project-dialog');

    const confirm = screen.getByTestId('create-project-confirm') as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);

    fireEvent.change(screen.getByTestId('project-name-input'), { target: { value: '  第一集  ' } });
    fireEvent.change(screen.getByTestId('project-parent-input'), { target: { value: '/tmp/parents' } });
    expect(confirm.disabled).toBe(false);

    fireEvent.click(confirm);
    await vi.waitFor(() => expect(onOpened).toHaveBeenCalledTimes(1));
    expect(calls['project.create']?.[0]?.[0]).toMatchObject({ name: '第一集', parentDir: '/tmp/parents' });
  });

  it('缺少 bridge 时显示友好提示', async () => {
    const { services } = createFakeServices({ missingBridge: true });
    const onOpened = vi.fn();
    render(<WelcomePage services={services} onOpened={onOpened} />);

    fireEvent.click(screen.getByTestId('open-project-button'));
    expect(screen.getAllByText(/请从桌面应用/).length).toBeGreaterThan(0);
    expect(onOpened).not.toHaveBeenCalled();
  });
});
