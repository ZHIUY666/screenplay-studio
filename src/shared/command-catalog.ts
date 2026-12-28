import type { ElementKind } from '@core/model/element';
import type { ShortcutBinding } from './shortcut';

/**
 * 命令目录 —— 命令 ID、中文标题、默认快捷键、菜单/工具栏可见性的唯一权威定义。
 * 主进程应用菜单、渲染进程命令注册表/快捷键映射/工具栏/帮助页都必须从这里读取，
 * 禁止在别处手抄命令 ID 或快捷键。
 */

export const COMMAND_IDS = [
  // 元素编辑（ProseMirror 编辑器命令）
  'element.convert.sceneHeading',
  'element.convert.action',
  'element.convert.character',
  'element.convert.parenthetical',
  'element.convert.dialogue',
  'element.convert.transition',
  'element.cycleKindForward',
  'element.cycleKindBackward',
  'element.smartNew',
  'element.softBreak',
  'element.insertActionBelow',
  'element.insertBetween',
  'element.moveUp',
  'element.moveDown',
  'element.renumberScenes',
  'edit.undo',
  'edit.redo',
  // 视图 / 写作体验（Round 9）
  'view.find',
  'view.toggleSceneNavigator',
  'view.toggleFocusMode',
  'view.zoomIn',
  'view.zoomOut',
  'view.zoomReset',
  'view.writingStats',
  // 应用级命令（由渲染壳层分发）
  'script.save',
  'script.new',
  'project.open',
  'file.exportPdf',
  'help.shortcuts',
] as const;

export type CommandId = (typeof COMMAND_IDS)[number];

export type CommandCategory = 'element' | 'edit' | 'file' | 'project' | 'view' | 'help';

export interface CommandMeta {
  readonly id: CommandId;
  readonly title: string;
  readonly description: string;
  readonly category: CommandCategory;
  /** editor：由 ProseMirror 编辑器执行；app：由渲染壳层的命令分发器执行。 */
  readonly scope: 'editor' | 'app';
  /** 默认快捷键（第一个为帮助页首选展示；同平台冲突由测试保证）。 */
  readonly shortcuts: readonly ShortcutBinding[];
  /**
   * 目录元数据：命令是否归属编辑器工具栏展示位（应用菜单 / 标签等共用元数据可继续读取）。
   * 编辑页自 Round 3 起不再渲染编辑器工具栏，字段与值保留不变，仅作目录元数据使用。
   */
  readonly toolbarVisible: boolean;
  /** 是否出现在 Electron 应用菜单。 */
  readonly menuVisible: boolean;
}

/** 六类元素转换命令：下标顺序对应 Mod+Alt+1..6 与插入菜单顺序（场景标题、动作、角色名、表演提示、对白、转场）。 */
export const ELEMENT_CONVERT_COMMANDS: readonly {
  readonly kind: ElementKind;
  readonly commandId: CommandId;
  readonly shortcut: ShortcutBinding;
}[] = [
  {
    kind: 'sceneHeading',
    commandId: 'element.convert.sceneHeading',
    shortcut: { key: '1', mod: true, alt: true },
  },
  {
    kind: 'action',
    commandId: 'element.convert.action',
    shortcut: { key: '2', mod: true, alt: true },
  },
  {
    kind: 'character',
    commandId: 'element.convert.character',
    shortcut: { key: '3', mod: true, alt: true },
  },
  {
    kind: 'parenthetical',
    commandId: 'element.convert.parenthetical',
    shortcut: { key: '4', mod: true, alt: true },
  },
  {
    kind: 'dialogue',
    commandId: 'element.convert.dialogue',
    shortcut: { key: '5', mod: true, alt: true },
  },
  {
    kind: 'transition',
    commandId: 'element.convert.transition',
    shortcut: { key: '6', mod: true, alt: true },
  },
];

export const CONVERT_COMMAND_BY_KIND: Readonly<Record<ElementKind, CommandId>> = {
  sceneHeading: 'element.convert.sceneHeading',
  action: 'element.convert.action',
  character: 'element.convert.character',
  parenthetical: 'element.convert.parenthetical',
  dialogue: 'element.convert.dialogue',
  transition: 'element.convert.transition',
};

export const KIND_BY_CONVERT_COMMAND: Readonly<Partial<Record<CommandId, ElementKind>>> = {
  'element.convert.sceneHeading': 'sceneHeading',
  'element.convert.action': 'action',
  'element.convert.character': 'character',
  'element.convert.parenthetical': 'parenthetical',
  'element.convert.dialogue': 'dialogue',
  'element.convert.transition': 'transition',
};

export const COMMAND_CATALOG: readonly CommandMeta[] = [
  ...ELEMENT_CONVERT_COMMANDS.map((item): CommandMeta => ({
    id: item.commandId,
    title: `转换为${convertTitle(item.kind)}`,
    description: `把当前元素转换为「${convertTitle(item.kind)}」，保留文本、id 与选区，一步撤销。`,
    category: 'element',
    scope: 'editor',
    shortcuts: [item.shortcut],
    toolbarVisible: true,
    menuVisible: true,
  })),
  {
    id: 'element.cycleKindForward',
    title: '循环切换为下一种类型',
    description: '按 场景标题 → 动作 → 角色名 → 表演提示 → 对白 → 转场 的顺序循环转换当前元素。',
    category: 'element',
    scope: 'editor',
    shortcuts: [{ key: 'Tab' }],
    toolbarVisible: false,
    menuVisible: false,
  },
  {
    id: 'element.cycleKindBackward',
    title: '循环切换为上一种类型',
    description: '按相反顺序循环转换当前元素。',
    category: 'element',
    scope: 'editor',
    shortcuts: [{ key: 'Tab', shift: true }],
    toolbarVisible: false,
    menuVisible: false,
  },
  {
    id: 'element.smartNew',
    title: '智能新建下一元素',
    description: '光标在块尾时按下一类型表新建元素；光标在文本中间时按当前类型拆分。',
    category: 'element',
    scope: 'editor',
    shortcuts: [{ key: 'Enter' }],
    toolbarVisible: false,
    menuVisible: false,
  },
  {
    id: 'element.softBreak',
    title: '块内换行',
    description: '在当前元素内插入软换行（Shift+Enter），仍是同一个元素。',
    category: 'element',
    scope: 'editor',
    shortcuts: [{ key: 'Enter', shift: true }],
    toolbarVisible: false,
    menuVisible: false,
  },
  {
    id: 'element.insertActionBelow',
    title: '在下方插入动作',
    description: '在当前元素下方插入一个新的空动作元素。',
    category: 'element',
    scope: 'editor',
    shortcuts: [{ key: 'Enter', mod: true }],
    toolbarVisible: true,
    menuVisible: true,
  },
  {
    id: 'element.insertBetween',
    title: '打开插入菜单',
    description: '在当前元素下方打开插入菜单（右键两行之间插入的键盘等价入口）。',
    category: 'element',
    scope: 'editor',
    shortcuts: [{ key: 'Enter', mod: true, shift: true }],
    toolbarVisible: true,
    menuVisible: true,
  },
  {
    id: 'element.moveUp',
    title: '上移当前元素',
    description: '与上方相邻元素交换位置，id 与选区跟随。',
    category: 'element',
    scope: 'editor',
    shortcuts: [{ key: 'ArrowUp', alt: true }],
    toolbarVisible: true,
    menuVisible: true,
  },
  {
    id: 'element.moveDown',
    title: '下移当前元素',
    description: '与下方相邻元素交换位置，id 与选区跟随。',
    category: 'element',
    scope: 'editor',
    shortcuts: [{ key: 'ArrowDown', alt: true }],
    toolbarVisible: true,
    menuVisible: true,
  },
  {
    id: 'element.renumberScenes',
    title: '重排场号',
    description: '按场景标题出现顺序把场号重排为 1..N，覆盖手写编号；整次重排为一步可撤销操作。',
    category: 'element',
    scope: 'editor',
    shortcuts: [],
    toolbarVisible: false,
    menuVisible: true,
  },
  {
    id: 'edit.undo',
    title: '撤销',
    description: '撤销上一步编辑操作（结构操作独立成步，连续输入合并为一步）。',
    category: 'edit',
    scope: 'editor',
    shortcuts: [{ key: 'z', mod: true }],
    toolbarVisible: true,
    menuVisible: true,
  },
  {
    id: 'edit.redo',
    title: '重做',
    description: '重做被撤销的编辑操作。',
    category: 'edit',
    scope: 'editor',
    shortcuts: [
      { key: 'z', mod: true, shift: true },
      { key: 'y', mod: true, onlyOn: 'nonMac' },
    ],
    toolbarVisible: true,
    menuVisible: true,
  },
  {
    id: 'view.find',
    title: '查找与替换',
    description: '在当前剧本中查找文本并逐个或全部替换（不改变元素类型与 id，整次替换一步撤销）。',
    category: 'view',
    scope: 'editor',
    shortcuts: [{ key: 'f', mod: true }],
    toolbarVisible: false,
    menuVisible: true,
  },
  {
    id: 'view.toggleSceneNavigator',
    title: '显示/隐藏场景导航',
    description:
      '打开或关闭右侧场景导航/大纲面板，按场定位并执行整场上移、下移、复制、删除与拖拽排序。',
    category: 'view',
    scope: 'app',
    shortcuts: [],
    toolbarVisible: false,
    menuVisible: true,
  },
  {
    id: 'view.toggleFocusMode',
    title: '专注模式',
    description:
      '隐藏侧栏与非必要界面元素，仅保留当前标题与保存状态；再次触发或按 Esc 退出并恢复布局。',
    category: 'view',
    scope: 'app',
    shortcuts: [{ key: 'f', mod: true, shift: true }],
    toolbarVisible: false,
    menuVisible: true,
  },
  {
    id: 'view.zoomIn',
    title: '增大编辑字号',
    description: '编辑区字号档位增大一档（90% → 100% → 110% → 120%），仅影响编辑区观感。',
    category: 'view',
    scope: 'app',
    shortcuts: [{ key: '=', mod: true, alt: true }],
    toolbarVisible: false,
    menuVisible: true,
  },
  {
    id: 'view.zoomOut',
    title: '减小编辑字号',
    description: '编辑区字号档位减小一档，仅影响编辑区观感。',
    category: 'view',
    scope: 'app',
    shortcuts: [{ key: '-', mod: true, alt: true }],
    toolbarVisible: false,
    menuVisible: true,
  },
  {
    id: 'view.zoomReset',
    title: '重置编辑字号',
    description: '把编辑区字号恢复为 100%。',
    category: 'view',
    scope: 'app',
    shortcuts: [{ key: '0', mod: true, alt: true }],
    toolbarVisible: false,
    menuVisible: true,
  },
  {
    id: 'view.writingStats',
    title: '写作统计',
    description: '打开或关闭写作统计面板（总字数、场数、页数、各场字数、今日字数与每日目标）。',
    category: 'view',
    scope: 'app',
    shortcuts: [],
    toolbarVisible: false,
    menuVisible: true,
  },
  {
    id: 'script.save',
    title: '保存剧本',
    description: '立即保存当前未保存的修改（原子写 + 唯一自动保存副本）。',
    category: 'file',
    scope: 'app',
    shortcuts: [{ key: 's', mod: true }],
    toolbarVisible: false,
    menuVisible: true,
  },
  {
    id: 'script.new',
    title: '新建剧本',
    description: '在当前项目中新建一个剧本文件。',
    category: 'project',
    scope: 'app',
    shortcuts: [{ key: 'n', mod: true }],
    toolbarVisible: false,
    menuVisible: true,
  },
  {
    id: 'project.open',
    title: '打开项目',
    description: '选择并打开一个已有的项目文件夹。',
    category: 'project',
    scope: 'app',
    shortcuts: [{ key: 'o', mod: true }],
    toolbarVisible: false,
    menuVisible: true,
  },
  {
    id: 'file.exportPdf',
    title: '导出 PDF',
    description: '按美式电影剧本分页结果导出当前剧本为 PDF。',
    category: 'file',
    scope: 'app',
    shortcuts: [{ key: 'e', mod: true, shift: true }],
    toolbarVisible: false,
    menuVisible: true,
  },
  {
    id: 'help.shortcuts',
    title: '键盘快捷键',
    description: '查看全部命令与快捷键。',
    category: 'help',
    scope: 'app',
    shortcuts: [],
    toolbarVisible: false,
    menuVisible: true,
  },
];

function convertTitle(kind: ElementKind): string {
  switch (kind) {
    case 'sceneHeading':
      return '场景标题';
    case 'action':
      return '动作';
    case 'character':
      return '角色名';
    case 'parenthetical':
      return '表演提示';
    case 'dialogue':
      return '对白';
    case 'transition':
      return '转场';
  }
}

export const COMMAND_META_BY_ID: Readonly<Record<CommandId, CommandMeta>> = Object.fromEntries(
  COMMAND_CATALOG.map((meta) => [meta.id, meta]),
) as Record<CommandId, CommandMeta>;

export function isCommandId(value: string): value is CommandId {
  return (COMMAND_IDS as readonly string[]).includes(value);
}

export function getCommandMeta(id: CommandId): CommandMeta {
  return COMMAND_META_BY_ID[id];
}
