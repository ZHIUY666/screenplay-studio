import { describe, expect, it } from 'vitest';
import { recognizePastedText } from '@core/import/paste-recognition';

describe('recognizePastedText', () => {
  it('空文本 / 仅空白 → inline，不计入元素', () => {
    expect(recognizePastedText('')).toEqual({ mode: 'inline', elements: [], fallback: false });
    expect(recognizePastedText('   \n  ')).toEqual({
      mode: 'inline',
      elements: [],
      fallback: false,
    });
  });

  it('单行文本 → inline（走默认内联粘贴）', () => {
    const result = recognizePastedText('只有一句话的动作描述。');
    expect(result.mode).toBe('inline');
    expect(result.elements).toEqual([]);
    expect(result.fallback).toBe(false);
  });

  it('可识别的多行粗稿 → structured，fallback=false', () => {
    const result = recognizePastedText('INT. 便利店 - 夜\n他走进来，巷口的灯亮着。');
    expect(result.mode).toBe('structured');
    expect(result.fallback).toBe(false);
    expect(result.elements.length).toBeGreaterThanOrEqual(2);
    expect(result.elements[0]!.kind).toBe('sceneHeading');
  });

  it('未识别为对白组的多行 → 按动作行拆分，fallback=true', () => {
    const text =
      '这是一段很长很长的动作描写句子，包含标点。\n另一段更长的动作描写句子，也包含标点。';
    const result = recognizePastedText(text);
    expect(result.mode).toBe('structured');
    expect(result.fallback).toBe(true);
    expect(result.elements).toEqual([
      { kind: 'action', text: '这是一段很长很长的动作描写句子，包含标点。' },
      { kind: 'action', text: '另一段更长的动作描写句子，也包含标点。' },
    ]);
  });

  it('规范化 CRLF、BOM、NBSP 与零宽字符', () => {
    const bom = '\uFEFF';
    const text = `${bom}第一行\u00A0内容\r\n第二行\u200B带零宽`;
    const result = recognizePastedText(text);
    expect(result.mode).toBe('structured');
    expect(result.elements[0]!.text).toBe('第一行 内容');
  });

  it('首尾空行被剥离', () => {
    const result = recognizePastedText('\n\n第一行内容，带标点。\n第二行内容，也带标点。\n\n');
    expect(result.mode).toBe('structured');
    expect(result.elements.length).toBe(2);
  });
});
