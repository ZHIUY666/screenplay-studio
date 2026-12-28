import { useMemo } from 'react';
import { deriveScenes } from '@core/model/derive-scenes';
import { ELEMENT_KIND_LABELS, type ElementKind, type ScriptElement } from '@core/model/element';
import type { Screenplay } from '@core/model/screenplay';
import { countScreenplayWords } from '@core/model/word-count';
import { US_FEATURE_PRESET } from '@core/layout';
import type { ActiveDocument } from '@renderer/stores/app-store';
import type { EditorSelectionInfo } from '@renderer/features/script-editor';
import { normalizeEditorFontScale } from '@renderer/features/script-editor/typography';
import { Button } from '@renderer/ui/button';

export interface EditorStatusBarProps {
  /** 当前打开的剧本；空态为 null。 */
  readonly active: ActiveDocument | null;
  /** 编辑器当前选区信息；无选区为 null。 */
  readonly selection: EditorSelectionInfo | null;
  /** 最新领域模型；可能为 null。 */
  readonly screenplay: Screenplay | null;
  /** 打开快捷键对话框。 */
  readonly onOpenShortcuts: () => void;
  /** 打开写作统计面板。 */
  readonly onOpenStats?: () => void;
  /** 编辑区字号缩放档位（%）；缺省 100。 */
  readonly fontScale?: number;
  /** 点击字号按钮按档位循环。 */
  readonly onCycleZoom?: () => void;
}

/** 场次展示文案：未分场归为「未分场」，其余按派生序号展示「第 N 场」。 */
function sceneLabel(
  elements: readonly ScriptElement[],
  selection: EditorSelectionInfo | null,
): string {
  const scenes = deriveScenes(elements);
  if (scenes.length === 0) return '未分场';
  const elementId = selection?.elementId ?? null;
  const current =
    elementId !== null
      ? scenes.find((scene) => scene.elements.some((element) => element.id === elementId))
      : scenes[0];
  if (current === undefined || current.index === 0) return '未分场';
  return `第 ${current.index} 场`;
}

/**
 * 编辑页底部状态栏（28px）：左侧展示当前元素类型 / 场次 / 字数，右侧展示排版规格与快捷键入口。
 * 保存状态由顶栏的 `StatusBar` 负责，本组件不重复渲染保存状态。
 */
export function EditorStatusBar({
  active,
  selection,
  screenplay,
  onOpenShortcuts,
  onOpenStats,
  fontScale,
  onCycleZoom,
}: EditorStatusBarProps) {
  const latest = screenplay ?? active?.initialScreenplay ?? null;
  const scale = normalizeEditorFontScale(fontScale);

  const leftLabel = useMemo(() => {
    if (active === null) return '未选择剧本';
    const elements = latest?.elements ?? [];
    const kind: ElementKind | null = selection?.kind ?? elements[0]?.kind ?? null;
    const kindLabel = kind === null ? '—' : ELEMENT_KIND_LABELS[kind];
    const words = latest === null ? 0 : countScreenplayWords(latest);
    return `${kindLabel} · ${sceneLabel(elements, selection)} · ${words} 字`;
  }, [active, selection, latest]);

  return (
    <footer className="editor-status-bar" data-testid="editor-status-bar" role="status">
      <span className="editor-status-bar-left" data-testid="editor-status-label">
        {leftLabel}
      </span>
      <span className="editor-status-bar-right">
        <span className="editor-status-bar-spec">
          Courier {US_FEATURE_PRESET.font.sizePt}pt · 美式剧本
        </span>
        <Button testId="writing-stats-button" size="sm" onClick={onOpenStats}>
          写作统计
        </Button>
        <Button
          testId="editor-zoom-button"
          size="sm"
          onClick={onCycleZoom}
          aria-label="循环字号档位"
        >
          {`字号 ${scale}%`}
        </Button>
        <Button
          testId="shortcuts-button"
          size="sm"
          className="editor-status-bar-shortcuts"
          onClick={onOpenShortcuts}
        >
          快捷键
        </Button>
      </span>
    </footer>
  );
}
