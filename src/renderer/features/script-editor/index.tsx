/**
 * 剧本编辑器特性（features/script-editor）的公开契约 —— 这是 Part 5 与渲染壳层（Part 6）之间
 * 唯一的导入入口。导出名与签名固定，内部实现可按目录结构重组。
 */
import type { ElementKind } from '@core/model/element';
import type { Screenplay } from '@core/model/screenplay';
import type { CommandId } from '@shared/command-catalog';
import type { ForwardRefExoticComponent, RefAttributes } from 'react';
import { ScriptEditor as EditorSurface } from './components/EditorSurface';

/** 当前选区对应的元素信息，供状态栏展示。 */
export interface EditorSelectionInfo {
  readonly elementId: string | null;
  readonly kind: ElementKind | null;
  /** 光标位于第几个间隙（0..elements.length）；不在间隙时为 null。 */
  readonly gapIndex: number | null;
}

/** 通过 ref 暴露给壳层的命令式接口。 */
export interface ScriptEditorHandle {
  /** 把焦点移回编辑区。 */
  focus(): void;
  /** 执行一个 editor 作用域命令（或 edit.undo / edit.redo），成功返回 true。 */
  executeCommand(commandId: CommandId): boolean;
  /**
   * 在指定间隙（0..elements.length）插入指定类型的空元素：
   * 生成新 id、插入空块、光标放入、滚动可见，整个动作一步撤销。
   * 成功返回 true。
   */
  insertElementAt(gapIndex: number, kind: ElementKind): boolean;
  /** 在当前元素下方打开插入菜单（Mod+Shift+Enter 的键盘等价入口）。 */
  openInsertMenuAtCurrentGap(): void;
  /** 获取当前领域模型（最新编辑器状态转换结果）。 */
  getScreenplay(): Screenplay;
}

export interface ScriptEditorProps {
  /**
   * 初始/当前领域模型。编辑器是文档的编辑运行时：
   * 仅在 `documentKey` 变化（加载/重载/切换文件）时用新的 screenplay 重建内部状态；
   * `documentKey` 不变时忽略该 prop 的 `elements` 变化（文档内容由编辑器通过 onChange 向外发出），
   * 但会同步文档级元数据 `id`/`meta`/`schemaVersion`（如重命名剧本后标题更新），不重建视图、不清撤销历史。
   */
  readonly screenplay: Screenplay;
  /** 文档标识：切换剧本、重新加载磁盘版本、恢复备份时更换该 key 以重建编辑器。 */
  readonly documentKey: string;
  readonly readOnly?: boolean;
  /** 每次文档变化（含选区/输入/结构编辑）后用最新领域模型回调。 */
  readonly onChange?: (screenplay: Screenplay) => void;
  readonly onSelectionChange?: (selection: EditorSelectionInfo) => void;
  readonly className?: string;
}

export type ScriptEditorComponent = ForwardRefExoticComponent<
  ScriptEditorProps & RefAttributes<ScriptEditorHandle>
>;

export const ScriptEditor: ScriptEditorComponent = EditorSurface;
