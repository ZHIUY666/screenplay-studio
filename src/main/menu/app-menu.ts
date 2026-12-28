import { Menu, type MenuItemConstructorOptions } from 'electron';
import {
  COMMAND_META_BY_ID,
  ELEMENT_CONVERT_COMMANDS,
  type CommandId,
} from '@shared/command-catalog';
import { primaryShortcut, toElectronAccelerator, type Platform } from '@shared/shortcut';
import { APP_NAME } from '@shared/constants';

/**
 * 应用菜单：标题与快捷键全部从命令目录读取，不手抄命令 ID / 快捷键。
 * 命令项点击后经 `onCommand` 把 CommandId 发给渲染进程。
 */

export interface AppMenuDeps {
  readonly onCommand: (commandId: string) => void;
  readonly platform: Platform;
}

function commandItem(id: CommandId, deps: AppMenuDeps): MenuItemConstructorOptions {
  const meta = COMMAND_META_BY_ID[id];
  const shortcut = primaryShortcut(meta.shortcuts, deps.platform);
  const accelerator = shortcut !== null ? toElectronAccelerator(shortcut) : undefined;
  return {
    id,
    label: meta.title,
    ...(accelerator !== undefined ? { accelerator } : {}),
    click: () => deps.onCommand(id),
  };
}

/** 构建应用菜单；macOS 额外补一级应用菜单。 */
export function buildAppMenu(deps: AppMenuDeps): Menu {
  const template: MenuItemConstructorOptions[] = [
    {
      label: '文件',
      submenu: [
        commandItem('script.new', deps),
        commandItem('project.open', deps),
        commandItem('script.save', deps),
        commandItem('file.exportPdf', deps),
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    {
      label: '编辑',
      submenu: [
        commandItem('edit.undo', deps),
        commandItem('edit.redo', deps),
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    {
      label: '元素',
      submenu: [
        ...ELEMENT_CONVERT_COMMANDS.map((entry) => commandItem(entry.commandId, deps)),
        { type: 'separator' },
        commandItem('element.insertActionBelow', deps),
        commandItem('element.insertBetween', deps),
        commandItem('element.moveUp', deps),
        commandItem('element.moveDown', deps),
        { type: 'separator' },
        commandItem('element.renumberScenes', deps),
      ],
    },
    {
      label: '视图',
      submenu: [
        commandItem('view.find', deps),
        commandItem('view.toggleSceneNavigator', deps),
        commandItem('view.writingStats', deps),
        commandItem('view.toggleFocusMode', deps),
        { type: 'separator' },
        commandItem('view.zoomIn', deps),
        commandItem('view.zoomOut', deps),
        commandItem('view.zoomReset', deps),
        { type: 'separator' },
        { role: 'reload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { role: 'togglefullscreen' },
      ],
    },
    {
      label: '帮助',
      submenu: [commandItem('help.shortcuts', deps), { type: 'separator' }, { role: 'about' }],
    },
  ];

  if (deps.platform === 'darwin') {
    template.unshift({
      label: APP_NAME,
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' },
      ],
    });
  }

  return Menu.buildFromTemplate(template);
}
