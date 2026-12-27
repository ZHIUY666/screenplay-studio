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
import { US_FEATURE_PRESET } from '@core/layout';
import { history } from 'prosemirror-history';
import { EditorState, type Transaction } from 'prosemirror-state';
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
import { convertBlockById } from '../commands/convert-kind';
import { executeEditorCommand } from '../commands/registry';
import { computeGapBelowCurrent, insertElementAt } from '../commands/insert-between';
import type { EditorSelectionInfo, ScriptEditorHandle, ScriptEditorProps } from '../index';
import { InsertGapMenu } from './InsertGapMenu';
import { ElementConvertMenu } from './ElementConvertMenu';
import '../editor.css';

const presetStyle = {
  '--sp-font-family': US_FEATURE_PRESET.font.family,
  '--sp-font-size': `${US_FEATURE_PRESET.font.sizePt}pt`,
  '--sp-line-height': `${US_FEATURE_PRESET.font.lineHeightIn}in`,
} as CSSProperties;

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
    const [menuState, setMenuState] = useState<InsertMenuState | null>(null);
    const [convertMenuState, setConvertMenuState] = useState<BlockConvertMenuState | null>(null);
    const [isEmpty, setIsEmpty] = useState(props.screenplay.elements.length === 0);
    const [guideDismissed, setGuideDismissed] = useState(false);
    const wasEmptyRef = useRef(props.screenplay.elements.length === 0);

    onChangeRef.current = props.onChange;
    onSelectionChangeRef.current = props.onSelectionChange;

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

    useImperativeHandle(
      ref,
      () => ({
        focus: () => viewRef.current?.focus(),
        executeCommand: (commandId: CommandId) => {
          if (readOnlyRef.current) return false;
          const view = viewRef.current;
          if (!view) return false;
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
        getScreenplay: () => latestRef.current,
      }),
      [],
    );

    return (
      <div
        className={`sp-editor-host ${props.className ?? ''}`}
        data-testid="editor-surface"
        style={presetStyle}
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
      </div>
    );
  },
);
