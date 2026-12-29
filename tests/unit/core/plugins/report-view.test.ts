import { describe, expect, it } from 'vitest';
import {
  PLUGIN_REPORT_LIMITS,
  reportNodesToPlainText,
  validateReportNodes,
  validateReportOutput,
} from '@core/plugins/report-view';
import type { PluginReportNode } from '@shared/plugins';

function repeat(text: string, count: number): string {
  return text.repeat(count);
}

describe('validateReportNodes：白名单节点', () => {
  it('全部允许节点类型通过校验', () => {
    const nodes = [
      { type: 'heading', text: '场次概览', level: 2 },
      { type: 'text', text: '共 3 场。' },
      { type: 'kv', items: [{ label: '镜头总数', value: '12' }] },
      { type: 'table', columns: ['场次', '镜头数'], rows: [['1', '4']] },
      { type: 'list', ordered: true, items: ['镜头 A', '镜头 B'] },
      { type: 'badge', text: '已完成', tone: 'success' },
      { type: 'alert', tone: 'info', text: '暂无分镜文件。' },
    ];
    const result = validateReportNodes(nodes);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.nodes).toHaveLength(7);
  });

  it('未知节点类型或额外字段被拒绝', () => {
    const unknownType = validateReportNodes([{ type: 'html', text: '<b>x</b>' }]);
    expect(unknownType.ok).toBe(false);
    const extraField = validateReportNodes([
      { type: 'text', text: 'x', html: '<b>x</b>' },
    ]);
    expect(extraField.ok).toBe(false);
    const unknownTone = validateReportNodes([
      { type: 'badge', text: 'x', tone: 'error' },
    ]);
    expect(unknownTone.ok).toBe(false);
  });

  it('表格行列不齐拒绝', () => {
    const rows = validateReportNodes([
      { type: 'table', columns: ['场次', '镜头数'], rows: [['1']] },
    ]);
    expect(rows.ok).toBe(false);
    const ok = validateReportNodes([
      { type: 'table', columns: ['场次', '镜头数'], rows: [['1', '4'], ['2', '5']] },
    ]);
    expect(ok.ok).toBe(true);
  });

  it('控制字符被清理，换行与制表保留', () => {
    const result = validateReportNodes([{ type: 'text', text: '标题\u0000\u0008\n第二行\t制表' }]);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.nodes[0]).toMatchObject({ text: '标题\n第二行\t制表' });
  });

  it('节点数量与文本长度超上限拒绝', () => {
    const tooMany = Array.from({ length: PLUGIN_REPORT_LIMITS.maxNodes + 1 }, () => ({
      type: 'text',
      text: 'x',
    }));
    expect(validateReportNodes(tooMany).ok).toBe(false);
    const longText = validateReportNodes([
      { type: 'text', text: repeat('字', PLUGIN_REPORT_LIMITS.textMax + 1) },
    ]);
    expect(longText.ok).toBe(false);
    const longHeading = validateReportNodes([
      { type: 'heading', text: repeat('字', PLUGIN_REPORT_LIMITS.headingMax + 1) },
    ]);
    expect(longHeading.ok).toBe(false);
  });

  it('表格列数 / 行数 / 单元格超上限拒绝', () => {
    const tooManyColumns = validateReportNodes([
      {
        type: 'table',
        columns: Array.from({ length: PLUGIN_REPORT_LIMITS.tableMaxColumns + 1 }, (_, i) => `c${i}`),
        rows: [],
      },
    ]);
    expect(tooManyColumns.ok).toBe(false);
    const tooManyRows = validateReportNodes([
      {
        type: 'table',
        columns: ['c'],
        rows: Array.from({ length: PLUGIN_REPORT_LIMITS.tableMaxRows + 1 }, () => ['x']),
      },
    ]);
    expect(tooManyRows.ok).toBe(false);
    const longCell = validateReportNodes([
      {
        type: 'table',
        columns: ['c'],
        rows: [[repeat('字', PLUGIN_REPORT_LIMITS.tableCellMax + 1)]],
      },
    ]);
    expect(longCell.ok).toBe(false);
  });

  it('kv / list 条目数量超上限拒绝', () => {
    const tooManyKv = validateReportNodes([
      {
        type: 'kv',
        items: Array.from({ length: PLUGIN_REPORT_LIMITS.kvMaxItems + 1 }, () => ({
          label: 'k',
          value: 'v',
        })),
      },
    ]);
    expect(tooManyKv.ok).toBe(false);
    const tooManyList = validateReportNodes([
      {
        type: 'list',
        items: Array.from({ length: PLUGIN_REPORT_LIMITS.listMaxItems + 1 }, () => 'x'),
      },
    ]);
    expect(tooManyList.ok).toBe(false);
  });
});

describe('validateReportOutput', () => {
  it('blocks 节点集合通过；顶层额外字段拒绝', () => {
    const ok = validateReportOutput({ blocks: [{ type: 'text', text: 'x' }] });
    expect(ok.ok).toBe(true);
    const extra = validateReportOutput({ blocks: [{ type: 'text', text: 'x' }], html: '<div/>' });
    expect(extra.ok).toBe(false);
    const missing = validateReportOutput({});
    expect(missing.ok).toBe(false);
  });

  it('HTML 字符串只作为纯文本保留，不作为标签执行', () => {
    const result = validateReportOutput({
      blocks: [
        { type: 'text', text: '<script>alert(1)</script><b>加粗</b>' },
        { type: 'alert', tone: 'danger', text: '<img src=x onerror=alert(1)>' },
      ],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.nodes[0]).toMatchObject({ text: '<script>alert(1)</script><b>加粗</b>' });
    expect(result.nodes[1]).toMatchObject({ text: '<img src=x onerror=alert(1)>' });
  });
});

describe('reportNodesToPlainText', () => {
  it('各节点类型降级为纯文本，列表区分有序 / 无序', () => {
    const nodes: PluginReportNode[] = [
      { type: 'heading', text: '场次概览', level: 1 },
      { type: 'text', text: '统计说明' },
      { type: 'kv', items: [{ label: '镜头总数', value: '12' }] },
      { type: 'table', columns: ['场次', '镜头数'], rows: [['1', '4']] },
      { type: 'list', ordered: true, items: ['镜头 A', '镜头 B'] },
      { type: 'list', items: ['镜头 C'] },
      { type: 'badge', text: '已完成' },
      { type: 'alert', tone: 'info', text: '暂无分镜文件。' },
    ];
    const text = reportNodesToPlainText(nodes);
    expect(text).toContain('场次概览');
    expect(text).toContain('镜头总数：12');
    expect(text).toContain('场次\t镜头数');
    expect(text).toContain('1\t4');
    expect(text).toContain('1. 镜头 A');
    expect(text).toContain('2. 镜头 B');
    expect(text).toContain('- 镜头 C');
    expect(text).toContain('已完成');
    expect(text).toContain('暂无分镜文件。');
  });
});
