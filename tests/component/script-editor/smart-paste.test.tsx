// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Screenplay } from '@core/model/screenplay';
import type { ScriptElement } from '@core/model/element';
import { ScriptEditor } from '@renderer/features/script-editor';

beforeEach(() => {
  if (typeof document.elementFromPoint !== 'function') {
    document.elementFromPoint = () => null;
  }
  if (typeof Range !== 'undefined') {
    if (typeof Range.prototype.getClientRects !== 'function') {
      Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
    }
    if (typeof Range.prototype.getBoundingClientRect !== 'function') {
      Range.prototype.getBoundingClientRect = () =>
        ({
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          width: 0,
          height: 0,
          x: 0,
          y: 0,
          toJSON: () => ({}),
        }) as DOMRect;
    }
  }
});

afterEach(cleanup);

const el = (id: string, kind: ScriptElement['kind'], text: string): ScriptElement => ({
  id,
  kind,
  text,
});

function sp(elements: ScriptElement[]): Screenplay {
  return { schemaVersion: 1, id: 'doc-1', meta: { title: '测试剧本' }, elements };
}

const RECOGNIZED = 'INT. 便利店 - 夜\n他走进来，巷口的灯亮着。';

describe('智能粘贴', () => {
  it('结构化多元素粘贴：插入当前块之后并回传模型，触发已识别提示', () => {
    const onChange = vi.fn();
    const onNotify = vi.fn();
    const { container } = render(
      <ScriptEditor
        screenplay={sp([el('a1', 'action', '原动作')])}
        documentKey="k1"
        onChange={onChange}
        onNotify={onNotify}
      />,
    );
    const editorDom = container.querySelector('.sp-editor') as HTMLElement;
    fireEvent.paste(editorDom, {
      clipboardData: { getData: (type: string) => (type === 'text/plain' ? RECOGNIZED : '') },
    });

    const latest = onChange.mock.calls.at(-1)?.[0] as Screenplay;
    expect(latest.elements.map((e) => e.kind)).toEqual(['action', 'sceneHeading', 'action']);
    expect(onNotify).toHaveBeenCalledWith('已识别粘贴 2 个元素');
    expect(screen.queryByTestId('batch-toolbar')).toBeNull();
  });

  it('单行文本不拦截，走默认内联粘贴，不产生结构化事务', () => {
    const onChange = vi.fn();
    const onNotify = vi.fn();
    const { container } = render(
      <ScriptEditor
        screenplay={sp([el('a1', 'action', '原动作')])}
        documentKey="k1"
        onChange={onChange}
        onNotify={onNotify}
      />,
    );
    const editorDom = container.querySelector('.sp-editor') as HTMLElement;
    fireEvent.paste(editorDom, {
      clipboardData: { getData: (type: string) => (type === 'text/plain' ? '只有一句话。' : '') },
    });
    expect(onNotify).not.toHaveBeenCalled();
  });
});
