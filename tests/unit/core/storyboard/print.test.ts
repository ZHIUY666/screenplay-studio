import { describe, expect, it } from 'vitest';
import { buildStoryboardPrintHtml } from '@core/storyboard/print';
import { makeScreenplay, heading, makeShot, makeStoryboard } from './helpers';

function buildHtml(assets: ReadonlyMap<string, string> = new Map()) {
  const screenplay = makeScreenplay([heading('h1', '场一')]);
  const storyboard = makeStoryboard([
    makeShot({
      id: 'a',
      sceneRef: 'h1',
      sceneTitle: '场一',
      sceneOrdinal: 1,
      shotNo: '1',
      title: '开场',
      description: '<b>画面</b>',
      dialogue: '台词',
      note: '备注',
      image: 'sh_a.png',
      durationSec: 4,
    }),
    makeShot({ id: 'u', sceneRef: null, title: '无图镜头' }),
  ]);
  return buildStoryboardPrintHtml({ screenplay, storyboard, assets });
}

describe('buildStoryboardPrintHtml', () => {
  it('包含标题、剧本名、统计与分组镜头字段', () => {
    const html = buildHtml();
    expect(html).toContain('测试剧本 分镜');
    expect(html).toContain('剧本：测试剧本');
    expect(html).toContain('总镜数 2 镜');
    expect(html).toContain('场一');
    expect(html).toContain('开场');
    expect(html).toContain('台词');
    expect(html).toContain('备注');
  });

  it('用户文本做 HTML 转义，不输出 script 标签', () => {
    const html = buildHtml();
    expect(html).toContain('&lt;b&gt;');
    expect(html).not.toContain('<b>画面</b>');
    expect(html).not.toMatch(/<script\b/i);
  });

  it('资产提供 dataURL 时输出缩略图，否则显示无图占位', () => {
    const withAsset = buildHtml(new Map([['sh_a.png', 'data:image/png;base64,abc']]));
    expect(withAsset).toContain('data:image/png;base64,abc');
    expect(withAsset).toContain('<img');
    expect(withAsset).toContain('无图');

    const withoutAsset = buildHtml();
    expect(withoutAsset).not.toContain('<img');
    expect(withoutAsset).toContain('无图');
  });

  it('包含 A4 横向页面规则与镜头块防跨页', () => {
    const html = buildHtml();
    expect(html).toContain('size: A4 landscape');
    expect(html).toContain('margin: 12mm');
    expect(html).toContain('break-inside: avoid');
  });
});
