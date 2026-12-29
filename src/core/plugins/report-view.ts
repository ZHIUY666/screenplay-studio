import { z } from 'zod';
import type { PluginReportNode } from '@shared/plugins';

/** 声明式报告安全视图白名单：只允许固定节点，禁止原始 HTML；所有文本按纯文本渲染。 */

export const PLUGIN_REPORT_LIMITS = {
  maxNodes: 200,
  headingMax: 200,
  textMax: 4000,
  kvMaxItems: 60,
  kvLabelMax: 80,
  kvValueMax: 1000,
  tableMaxColumns: 12,
  tableMaxRows: 500,
  tableCellMax: 500,
  listMaxItems: 200,
  listItemMax: 500,
  badgeMax: 60,
  alertMax: 2000,
} as const;

export type ReportViewValidationResult =
  | { readonly ok: true; readonly nodes: readonly PluginReportNode[] }
  | { readonly ok: false; readonly message: string };

function stripControl(value: string): string {
  // 保留换行 / 制表，移除其余控制字符；不是 HTML 解析，渲染端始终按文本节点输出。
  // eslint-disable-next-line no-control-regex -- 报告文本需要清除控制字符
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
}

const text = (max: number) =>
  z.string().max(max).transform((value) => stripControl(value));

const headingNode = z.strictObject({
  type: z.literal('heading'),
  text: text(PLUGIN_REPORT_LIMITS.headingMax),
  level: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
});

const textNode = z.strictObject({
  type: z.literal('text'),
  text: text(PLUGIN_REPORT_LIMITS.textMax),
});

const kvNode = z.strictObject({
  type: z.literal('kv'),
  items: z
    .array(
      z.strictObject({
        label: text(PLUGIN_REPORT_LIMITS.kvLabelMax),
        value: text(PLUGIN_REPORT_LIMITS.kvValueMax),
      }),
    )
    .max(PLUGIN_REPORT_LIMITS.kvMaxItems),
});

const tableNode = z
  .strictObject({
    type: z.literal('table'),
    columns: z
      .array(text(PLUGIN_REPORT_LIMITS.tableCellMax))
      .min(1)
      .max(PLUGIN_REPORT_LIMITS.tableMaxColumns),
    rows: z
      .array(z.array(text(PLUGIN_REPORT_LIMITS.tableCellMax)).max(PLUGIN_REPORT_LIMITS.tableMaxColumns))
      .max(PLUGIN_REPORT_LIMITS.tableMaxRows),
  })
  .superRefine((table, ctx) => {
    for (let i = 0; i < table.rows.length; i += 1) {
      const row = table.rows[i];
      if (row !== undefined && row.length !== table.columns.length) {
        ctx.addIssue({
          code: 'custom',
          message: `表格第 ${i + 1} 行列数（${row.length}）与表头列数（${table.columns.length}）不一致`,
          path: ['rows', i],
        });
      }
    }
  });

const listNode = z.strictObject({
  type: z.literal('list'),
  items: z.array(text(PLUGIN_REPORT_LIMITS.listItemMax)).max(PLUGIN_REPORT_LIMITS.listMaxItems),
  ordered: z.boolean().optional(),
});

const badgeNode = z.strictObject({
  type: z.literal('badge'),
  text: text(PLUGIN_REPORT_LIMITS.badgeMax),
  tone: z.enum(['neutral', 'info', 'success', 'warning', 'danger']).optional(),
});

const alertNode = z.strictObject({
  type: z.literal('alert'),
  tone: z.enum(['info', 'warning', 'danger', 'success']),
  text: text(PLUGIN_REPORT_LIMITS.alertMax),
});

const reportNodeSchema = z.discriminatedUnion('type', [
  headingNode,
  textNode,
  kvNode,
  tableNode,
  listNode,
  badgeNode,
  alertNode,
]);

const reportNodesSchema = z.array(reportNodeSchema).max(PLUGIN_REPORT_LIMITS.maxNodes);

export function validateReportNodes(input: unknown): ReportViewValidationResult {
  const parsed = reportNodesSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const where = issue?.path.length ? `${issue.path.join('.')}: ` : '';
    return { ok: false, message: `报告视图不合法：${where}${issue?.message ?? '格式错误'}` };
  }
  return { ok: true, nodes: parsed.data as readonly PluginReportNode[] };
}

const reportOutputSchema = z.strictObject({
  blocks: reportNodesSchema,
});

export function validateReportOutput(input: unknown): ReportViewValidationResult {
  const parsed = reportOutputSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const where = issue?.path.length ? `${issue.path.join('.')}: ` : '';
    return { ok: false, message: `报告输出不合法：${where}${issue?.message ?? '格式错误'}` };
  }
  return { ok: true, nodes: parsed.data.blocks as readonly PluginReportNode[] };
}

/** 纯文本降级（复制/导出 Markdown 用），不解释 HTML。 */
export function reportNodesToPlainText(nodes: readonly PluginReportNode[]): string {
  const lines: string[] = [];
  for (const node of nodes) {
    switch (node.type) {
      case 'heading':
      case 'text':
      case 'badge':
      case 'alert':
        lines.push(node.text);
        break;
      case 'kv':
        for (const item of node.items) lines.push(`${item.label}：${item.value}`);
        break;
      case 'table':
        lines.push(node.columns.join('\t'));
        for (const row of node.rows) lines.push(row.join('\t'));
        break;
      case 'list':
        node.items.forEach((item, index) => {
          lines.push(node.ordered === true ? `${index + 1}. ${item}` : `- ${item}`);
        });
        break;
    }
  }
  return lines.join('\n');
}