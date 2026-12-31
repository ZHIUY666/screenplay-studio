import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import type { ElementKind } from '@core/model/element';
import type { Screenplay } from '@core/model/screenplay';
import { history } from 'prosemirror-history';
import { EditorState, TextSelection, type Transaction } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import type { CommandId } from '@shared/command-catalog';
import { displayShortcut } from '@shared/shortcut';
import { Kbd } from '@renderer/ui/kbd';
import { findBlockAt, screenplayToDoc, docToScreenplay, type DocBase } from '../editor/mapping';
import { detectPlatform } from '../shortcuts/labels';
import { editorSchema } from '../editor/schema';
import { createElementId } from '../editor/ids';
import {
  blockConvertMenuPlugin,
  blockConvertMenuPluginKey,
  clipboardPlugin,
  elementIntegrityPlugin,
  gapDecorationPlugin,
  insertMenuPlugin,
  insertMenuPluginKey,
  type BlockConvertMenuState,
  type InsertMenuState,
} from '../editor/plugins';
import { currentBlockPlugin } from '../editor/current-block';
import { sceneNumberAutoFillPlugin, sceneNumberDecorationsPlugin } from '../editor/scene-number';
import { editorKeymapPlugin } from '../shortcuts/keymap';
import { blockMultiSelectPlugin } from '../multiselect/plugin';
import { blockMultiSelectPluginKey, getSelectedBlockIndices } from '../multiselect/selection';
import {
  convertSelectedBlocks,
  deleteSelectedBlocks,
  moveSelectedBlocks,
} from '../multiselect/batch-ops';
import {
  hasDeleteShortcutModifier,
  hasExplicitBlockSelection,
  hasOpenModalDialog,
  isEditableShortcutTarget,
} from '../multiselect/shortcut-guard';
import { BatchToolbar } from '../multiselect/components/BatchToolbar';
import { smartPastePlugin } from '../paste/paste-plugin';
import { normalizeEditorFontScale, editorFontStyle } from '../typography';
import { convertBlockById } from '../commands/convert-kind';
import { executeEditorCommand } from '../commands/registry';
import { computeGapBelowCurrent, insertElementAt } from '../commands/insert-between';
import {
  collectMatches,
  closeFindBarTr,
  findReplacePlugin,
  getFindState,
  moveMatchTr,
  replaceAllMatchesTr,
  replaceCurrentMatchTr,
  setFindQueryTr,
  setFindReplacementTr,
  toggleCaseSensitiveTr,
  type FindReplaceState,
} from '../search/find-plugin';
import {
  deleteScene,
  duplicateScene,
  moveScene,
  moveSceneTo,
  type SceneDirection,
  type SceneDropPosition,
} from '../scene-nav/scene-ops';
import type { EditorSelectionInfo, ScriptEditorHandle, ScriptEditorProps } from '../index';
import { InsertGapMenu } from './InsertGapMenu';
import { ElementConvertMenu } from './ElementConvertMenu';
import { FindReplaceBar } from './FindReplaceBar';
import '../editor.css';

// 编辑区行高 = 预设行高 × 1.5（24px @100%）；字号缩放由宿主 style 按档位实时计算。

/**
 * 编辑器表面：挂载 ProseMirror EditorView，把 PM 文档与领域模型在 mapping 层互转。
 * 编辑器是文档运行时：仅 `documentKey` 变化时按新 screenplay 重建；其余 props 变化不重置文档。
 */
export const ScriptEditor = forwardRef<ScriptEditorHandle, ScriptEditorProps>(
  function ScriptEditor(props, ref) {
    const hostRef = useRef<HTMLDivElement>(null);
    const viewRef = useRef<EditorView | null>(null);
    const baseRef = useRef<DocBase>({
      id: props.screenplay.id,
      meta: props.screenplay.meta,
      schemaVersion: props.screenplay.schemaVersion,
    });
    const latestRef = useRef<Screenplay>(props.screenplay);
    const readOnlyRef = useRef(props.readOnly === true);
    const onChangeRef = useRef(props.onChange);
    const onSelectionChangeRef = useRef(props.onSelectionChange);
    const onNotifyRef = useRef(props.onNotify);
    const [menuState, setMenuState] = useState<InsertMenuState | null>(null);
    const [convertMenuState, setConvertMenuState] = useState<BlockConvertMenuState | null>(null);
    const [findState, setFindState] = useState<FindReplaceState | null>(null);
    const [isEmpty, setIsEmpty] = useState(props.screenplay.elements.length === 0);
    const [guideDismissed, setGuideDismissed] = useState(false);
    const [multiSelection, setMultiSelection] = useState<{
      readonly count: number;
      readonly canMoveUp: boolean;
      readonly canMoveDown: boolean;
    } | null>(null);
    const wasEmptyRef = useRef(props.screenplay.elements.length === 0);

    onChangeRef.current = props.onChange;
    onSelectionChangeRef.current = props.onSelectionChange;
    onNotifyRef.current = props.onNotify;

    const handleUpdate = (view: EditorView, tr: Transaction) => {
      if (tr.docChanged) {
        const next = docToScreenplay(view.state.doc, baseRef.current);
        latestRef.current = next;
        onChangeRef.current?.(next);
        // 首次输入后引导层不再自动弹出；再次回到空文档时只保留一行浅提示。
        if (wasEmptyRef.current) setGuideDismissed(true);
      }
      const nextIsEmpty = view.state.doc.childCount === 0;
      wasEmptyRef.current = nextIsEmpty;
      setIsEmpty(nextIsEmpty);
      const loc = findBlockAt(view.state);
      const info: EditorSelectionInfo = {
        elementId: loc && typeof loc.node.attrs.id === 'string' ? loc.node.attrs.id : null,
        kind: loc ? (loc.node.type.name as ElementKind) : null,
        gapIndex: null,
      };
      onSelectionChangeRef.current?.(info);
      const menu = insertMenuPluginKey.getState(view.state) as InsertMenuState | null;
      setMenuState(menu);
      const convert = blockConvertMenuPluginKey.getState(
        view.state,
      ) as BlockConvertMenuState | null;
      setConvertMenuState(convert);
      setFindState(getFindState(view.state));

      const indices = getSelectedBlockIndices(view.state);
      if (indices.length >= 2 && !readOnlyRef.current) {
        setMultiSelection({
          count: indices.length,
          canMoveUp: indices[0]! > 0,
          canMoveDown: indices[indices.length - 1]! < view.state.doc.childCount - 1,
        });
      } else {
        setMultiSelection(null);
      }
    };

    const closeMenu = () => {
      const view = viewRef.current;
      if (view) {
        const tr = view.state.tr;
        tr.setMeta(insertMenuPluginKey, null);
        view.dispatch(tr);
      }
      setMenuState(null);
    };

    const closeConvertMenu = () => {
      const view = viewRef.current;
      if (view) {
        const tr = view.state.tr;
        tr.setMeta(blockConvertMenuPluginKey, null);
        view.dispatch(tr);
      }
      setConvertMenuState(null);
    };

    // documentKey 变化（加载 / 重载 / 切换文件）时重建视图。
    useEffect(() => {
      const host = hostRef.current;
      if (!host) return;
      baseRef.current = {
        id: props.screenplay.id,
        meta: props.screenplay.meta,
        schemaVersion: props.screenplay.schemaVersion,
      };
      latestRef.current = props.screenplay;
      setIsEmpty(props.screenplay.elements.length === 0);
      wasEmptyRef.current = props.screenplay.elements.length === 0;
      setGuideDismissed(false);
      setMenuState(null);
      setConvertMenuState(null);
      setFindState(null);
      setMultiSelection(null);

      const state = EditorState.create({
        doc: screenplayToDoc(props.screenplay, editorSchema),
        plugins: [
          history(),
          insertMenuPlugin,
          blockConvertMenuPlugin,
          gapDecorationPlugin,
          clipboardPlugin,
          elementIntegrityPlugin,
          currentBlockPlugin,
          sceneNumberDecorationsPlugin,
          sceneNumberAutoFillPlugin,
          findReplacePlugin,
          blockMultiSelectPlugin,
          smartPastePlugin(onNotifyRef.current),
          editorKeymapPlugin(),
        ],
      });

      const ensureStarterBlock = (target: EditorView): void => {
        if (readOnlyRef.current || target.state.doc.childCount !== 0) return;
        insertElementAt(target.state, (tr) => target.dispatch(tr), 0, 'action');
      };

      const dispatchTransaction = (tr: Transaction) => {
        view.updateState(view.state.apply(tr));
        handleUpdate(view, tr);
      };

      const view = new EditorView(host, {
        state,
        attributes: { class: 'sp-editor', spellcheck: 'false', 'aria-label': '剧本编辑区' },
        editable: () => !readOnlyRef.current,
        dispatchTransaction,
        handleDOMEvents: {
          mousedown: (v, event) => {
            if (event.button === 0) ensureStarterBlock(v);
            return false;
          },
          focus: (v) => {
            ensureStarterBlock(v);
            return false;
          },
          beforeinput: (v) => {
            if (!v.composing) ensureStarterBlock(v);
            return false;
          },
          keydown: (v, event) => {
            if (tryDeleteExplicitSelection(v, event, false)) return true;
            if (event.key === 'Escape') {
              const explicit = blockMultiSelectPluginKey.getState(v.state) as
                readonly string[] | null;
              if (explicit !== null && explicit.length > 0) {
                const tr = v.state.tr;
                tr.setMeta(blockMultiSelectPluginKey, { type: 'clear' });
                v.dispatch(tr);
                event.preventDefault();
                event.stopPropagation();
                return true;
              }
            }
            if (event.key === 'Escape' && v.state.doc.childCount === 0) {
              setGuideDismissed(true);
            }
            const isTextKey =
              event.keyCode === 229 ||
              (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey);
            if (isTextKey) ensureStarterBlock(v);
            return false;
          },
        },
        handleTextInput: (v, _from, _to, text) => {
          if (v.state.doc.childCount !== 0) return false;
          const tr = v.state.tr;
          const node = editorSchema.nodes.action.create(
            { id: createElementId('action'), number: null },
            [editorSchema.text(text)],
          );
          tr.insert(0, node);
          v.dispatch(tr);
          return true;
        },
      });
      viewRef.current = view;

      return () => {
        view.destroy();
        viewRef.current = null;
      };
      // 仅随文档标识重建；screenplay 运行时变化由编辑器自身发出。
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [props.documentKey]);

    // documentKey 不变但文档级元数据更新（如重命名剧本）：同步 base / latest 的 id/meta/schemaVersion，
    // 保留当前文档元素与撤销历史，不重建 EditorView；下一次 docToScreenplay / getScreenplay 即带新 meta。
    useEffect(() => {
      const documentBase: DocBase = {
        id: props.screenplay.id,
        meta: props.screenplay.meta,
        schemaVersion: props.screenplay.schemaVersion,
      };
      baseRef.current = documentBase;
      latestRef.current = {
        ...latestRef.current,
        id: documentBase.id,
        meta: documentBase.meta,
        schemaVersion: documentBase.schemaVersion,
      };
    }, [props.screenplay.id, props.screenplay.meta, props.screenplay.schemaVersion]);

    useEffect(() => {
      readOnlyRef.current = props.readOnly === true;
      viewRef.current?.setProps({ editable: () => !readOnlyRef.current });
    }, [props.readOnly]);

    // 编辑器外焦点（批量工具条按钮 / body）时的 Delete 兜底：显式块选择命中才删除。
    // 编辑区内按键已由 handleDOMEvents 路径处理；冒泡到 window 时由 defaultPrevented、
    // 只读态、可编辑目标判定与显式集合已清空等守卫避免二次触发。
    useEffect(() => {
      const onKeyDown = (event: KeyboardEvent) => {
        const view = viewRef.current;
        if (view === null) return;
        tryDeleteExplicitSelection(view, event, true);
      };
      window.addEventListener('keydown', onKeyDown);
      return () => window.removeEventListener('keydown', onKeyDown);
    }, []);

    const dispatchFindTr = (tr: Transaction | null): void => {
      const view = viewRef.current;
      if (view !== null && tr !== null) view.dispatch(tr);
    };

    const applySceneOp = (tr: Transaction | null): boolean => {
      const view = viewRef.current;
      if (view === null || tr === null) return false;
      view.dispatch(tr);
      view.focus();
      return true;
    };

    const dispatchBatchTr = (tr: Transaction | null): void => {
      const view = viewRef.current;
      if (view !== null && tr !== null) view.dispatch(tr);
    };

    /**
     * Delete 删除显式块选择：命中守卫时走既有批量删除事务（自动保存 / 撤销链路不变，一步可撤销）。
     * `checkEditableTarget` 仅用于编辑器外兜底路径（工具条按钮 / body 聚焦）；编辑区自身是 contenteditable，
     * 由 handleDOMEvents 路径直接处理，不再二次判定目标。
     */
    const tryDeleteExplicitSelection = (
      view: EditorView,
      event: KeyboardEvent,
      checkEditableTarget: boolean,
    ): boolean => {
      if (event.defaultPrevented) return false;
      if (readOnlyRef.current) return false;
      if (event.key !== 'Delete') return false;
      if (hasDeleteShortcutModifier(event)) return false;
      if (event.isComposing || view.composing) return false;
      if (checkEditableTarget && isEditableShortcutTarget(event.target)) return false;
      if (hasOpenModalDialog()) return false;
      if (!hasExplicitBlockSelection(view.state)) return false;
      const tr = deleteSelectedBlocks(view.state);
      if (tr === null) return false;
      event.preventDefault();
      view.dispatch(tr);
      return true;
    };

    useImperativeHandle(
      ref,
      () => ({
        focus: () => viewRef.current?.focus(),
        executeCommand: (commandId: CommandId) => {
          const view = viewRef.current;
          if (view === null) return false;
          // 查找浮层为只读查看功能，只读文档仍可打开；其余编辑命令在只读下拒绝。
          if (readOnlyRef.current && commandId !== 'view.find') return false;
          return executeEditorCommand(commandId, view.state, (tr) => view.dispatch(tr), view);
        },
        insertElementAt: (gapIndex: number, kind: ElementKind) => {
          if (readOnlyRef.current) return false;
          const view = viewRef.current;
          if (!view) return false;
          const ok = insertElementAt(view.state, (tr) => view.dispatch(tr), gapIndex, kind);
          view.focus();
          return ok;
        },
        openInsertMenuAtCurrentGap: () => {
          const view = viewRef.current;
          if (!view) return;
          const gapIndex = computeGapBelowCurrent(view.state);
          const rect = hostRef.current?.getBoundingClientRect();
          const tr = view.state.tr;
          tr.setMeta(insertMenuPluginKey, {
            gapIndex,
            x: rect ? rect.left + 40 : 20,
            y: rect ? rect.bottom - 20 : 20,
          });
          view.dispatch(tr);
        },
        moveScene: (startIndex: number, direction: SceneDirection) => {
          if (readOnlyRef.current) return false;
          const view = viewRef.current;
          if (view === null) return false;
          return applySceneOp(moveScene(view.state, startIndex, direction));
        },
        duplicateScene: (startIndex: number) => {
          if (readOnlyRef.current) return false;
          const view = viewRef.current;
          if (view === null) return false;
          return applySceneOp(duplicateScene(view.state, startIndex));
        },
        deleteScene: (startIndex: number) => {
          if (readOnlyRef.current) return false;
          const view = viewRef.current;
          if (view === null) return false;
          return applySceneOp(deleteScene(view.state, startIndex));
        },
        moveSceneTo: (
          fromStartIndex: number,
          targetStartIndex: number,
          position: SceneDropPosition,
        ) => {
          if (readOnlyRef.current) return false;
          const view = viewRef.current;
          if (view === null) return false;
          return applySceneOp(moveSceneTo(view.state, fromStartIndex, targetStartIndex, position));
        },
        scrollToElement: (elementId: string, focus = true) => {
          const view = viewRef.current;
          if (view === null) return false;
          let pos = -1;
          view.state.doc.forEach((node, offset) => {
            if (pos < 0 && node.attrs.id === elementId) pos = offset;
          });
          if (pos < 0) return false;
          const tr = view.state.tr;
          tr.setSelection(TextSelection.near(tr.doc.resolve(pos + 1)));
          tr.scrollIntoView();
          view.dispatch(tr);
          if (focus) view.focus();
          return true;
        },
        getScreenplay: () => latestRef.current,
      }),
      [],
    );

    return (
      <div
        className={`sp-editor-host ${props.className ?? ''}`}
        data-testid="editor-surface"
        style={editorFontStyle(normalizeEditorFontScale(props.fontScale)) as CSSProperties}
        onMouseDown={(event) => {
          if (event.button !== 0 || readOnlyRef.current) return;
          const view = viewRef.current;
          if (view === null || view.state.doc.childCount !== 0) return;
          event.preventDefault();
          insertElementAt(view.state, (tr) => view.dispatch(tr), 0, 'action');
          view.focus();
        }}
      >
        <div ref={hostRef} className="sp-editor-host-inner" />
        {isEmpty && (
          <div className="sp-editor-empty-hint" data-testid="editor-empty-hint">
            {guideDismissed ? (
              <span className="sp-editor-empty-shallow">
                右键两段之间可插入元素 · 右键元素可更改类型
              </span>
            ) : (
              <div className="sp-editor-empty-guide">
                <h3 className="sp-editor-empty-title">开始写第一场</h3>
                <p className="sp-editor-empty-row">
                  <Kbd>右键两段之间</Kbd>
                  插入任意元素
                </p>
                <p className="sp-editor-empty-row">
                  <Kbd>右键元素</Kbd>
                  更改元素类型
                </p>
                <p className="sp-editor-empty-row">
                  <Kbd>{`${displayShortcut({ key: '1', mod: true, alt: true }, detectPlatform())}–6`}</Kbd>
                  切换元素类型
                </p>
                <p className="sp-editor-empty-row">
                  <Kbd>Enter</Kbd>
                  新建下一元素
                </p>
              </div>
            )}
          </div>
        )}
        {menuState && (
          <InsertGapMenu
            state={menuState}
            onSelect={(kind) => {
              const view = viewRef.current;
              if (!view) return;
              insertElementAt(view.state, (tr) => view.dispatch(tr), menuState.gapIndex, kind);
              closeMenu();
              view.focus();
            }}
            onClose={closeMenu}
          />
        )}
        {convertMenuState && (
          <ElementConvertMenu
            state={convertMenuState}
            onSelect={(kind) => {
              const view = viewRef.current;
              if (!view) return;
              if (kind === convertMenuState.currentKind) {
                closeConvertMenu();
                view.focus();
                return;
              }
              convertBlockById(
                view.state,
                (tr) => view.dispatch(tr),
                convertMenuState.elementId,
                kind,
              );
              closeConvertMenu();
              view.focus();
            }}
            onClose={(reason) => {
              closeConvertMenu();
              // Esc 关闭后焦点回到编辑器；外部点击保持落点（不抢回焦点）。
              if (reason === 'escape') viewRef.current?.focus();
            }}
          />
        )}
        {findState?.open ? (
          <FindReplaceBar
            query={findState.query}
            replacement={findState.replacement}
            caseSensitive={findState.caseSensitive}
            activeIndex={findState.activeIndex}
            total={viewRef.current !== null ? collectMatches(viewRef.current.state).length : 0}
            readOnly={readOnlyRef.current}
            onQueryChange={(query) => {
              const view = viewRef.current;
              if (view) dispatchFindTr(setFindQueryTr(view.state, query));
            }}
            onReplacementChange={(replacement) => {
              const view = viewRef.current;
              if (view) dispatchFindTr(setFindReplacementTr(view.state, replacement));
            }}
            onToggleCase={() => {
              const view = viewRef.current;
              if (view) dispatchFindTr(toggleCaseSensitiveTr(view.state));
            }}
            onPrev={() => {
              const view = viewRef.current;
              if (view) dispatchFindTr(moveMatchTr(view.state, -1));
            }}
            onNext={() => {
              const view = viewRef.current;
              if (view) dispatchFindTr(moveMatchTr(view.state, 1));
            }}
            onReplaceOne={() => {
              const view = viewRef.current;
              if (view) dispatchFindTr(replaceCurrentMatchTr(view.state));
            }}
            onReplaceAll={() => {
              const view = viewRef.current;
              if (view) dispatchFindTr(replaceAllMatchesTr(view.state));
            }}
            onClose={() => {
              const view = viewRef.current;
              if (view) dispatchFindTr(closeFindBarTr(view.state));
              viewRef.current?.focus();
            }}
          />
        ) : null}
        {multiSelection !== null && (
          <BatchToolbar
            count={multiSelection.count}
            readOnly={readOnlyRef.current}
            canMoveUp={multiSelection.canMoveUp}
            canMoveDown={multiSelection.canMoveDown}
            onMoveUp={() =>
              dispatchBatchTr(viewRef.current && moveSelectedBlocks(viewRef.current.state, 'up'))
            }
            onMoveDown={() =>
              dispatchBatchTr(viewRef.current && moveSelectedBlocks(viewRef.current.state, 'down'))
            }
            onDelete={() =>
              dispatchBatchTr(viewRef.current && deleteSelectedBlocks(viewRef.current.state))
            }
            onConvert={(kind) =>
              dispatchBatchTr(viewRef.current && convertSelectedBlocks(viewRef.current.state, kind))
            }
            onClear={() => {
              const view = viewRef.current;
              if (view === null) return;
              const tr = view.state.tr;
              tr.setMeta(blockMultiSelectPluginKey, { type: 'clear' });
              view.dispatch(tr);
            }}
          />
        )}
      </div>
    );
  },
);
