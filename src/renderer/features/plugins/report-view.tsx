import type { PluginReportNode, PluginReportResult } from '@shared/plugins';

const BADGE_TONE_CLASS: Readonly<Record<string, string>> = {
  neutral: 'plugin-report-badge-neutral',
  info: 'plugin-report-badge-info',
  success: 'plugin-report-badge-success',
  warning: 'plugin-report-badge-warning',
  danger: 'plugin-report-badge-danger',
};

const ALERT_TONE_CLASS: Readonly<Record<string, string>> = {
  info: 'plugin-report-alert-info',
  success: 'plugin-report-alert-success',
  warning: 'plugin-report-alert-warning',
  danger: 'plugin-report-alert-danger',
};

/** 渲染单个报告节点；所有字符串均作为 React 文本节点渲染（自动转义，绝不使用 HTML）。 */
function ReportNode({ node }: { readonly node: PluginReportNode }) {
  switch (node.type) {
    case 'heading': {
      const level = node.level ?? 2;
      const Heading = level === 1 ? 'h3' : level === 3 ? 'h5' : 'h4';
      return (
        <Heading className="plugin-report-heading" data-testid="plugin-report-heading">
          {node.text}
        </Heading>
      );
    }
    case 'text':
      return (
        <p className="plugin-report-text" data-testid="plugin-report-text">
          {node.text}
        </p>
      );
    case 'kv':
      return (
        <dl className="plugin-report-kv" data-testid="plugin-report-kv">
          {node.items.map((item, index) => (
            <div className="plugin-report-kv-row" key={`${item.label}-${index}`}>
              <dt>{item.label}</dt>
              <dd>{item.value}</dd>
            </div>
          ))}
        </dl>
      );
    case 'table':
      return (
        <div className="plugin-report-table-wrap">
          <table className="plugin-report-table" data-testid="plugin-report-table">
            <thead>
              <tr>
                {node.columns.map((column, index) => (
                  <th key={`${column}-${index}`}>{column}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {node.rows.map((row, rowIndex) => (
                <tr key={rowIndex}>
                  {row.map((cell, cellIndex) => (
                    <td key={cellIndex}>{cell}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case 'list':
      return node.ordered ? (
        <ol className="plugin-report-list" data-testid="plugin-report-list">
          {node.items.map((item, index) => (
            <li key={index}>{item}</li>
          ))}
        </ol>
      ) : (
        <ul className="plugin-report-list" data-testid="plugin-report-list">
          {node.items.map((item, index) => (
            <li key={index}>{item}</li>
          ))}
        </ul>
      );
    case 'badge': {
      const toneClass = BADGE_TONE_CLASS[node.tone ?? 'neutral'];
      return (
        <span className={`plugin-report-badge ${toneClass}`} data-testid="plugin-report-badge">
          {node.text}
        </span>
      );
    }
    case 'alert': {
      const toneClass = ALERT_TONE_CLASS[node.tone ?? 'info'];
      return (
        <div className={`plugin-report-alert ${toneClass}`} data-testid="plugin-report-alert" role="alert">
          {node.text}
        </div>
      );
    }
    default:
      // 未知节点类型：不渲染内容，避免把未白名单结构带进界面。
      return null;
  }
}

/** 插件报告安全视图：白名单节点类型 + 纯文本渲染，输出 heading/text/kv/table/list/badge/alert。 */
export function PluginReportView({ report }: { readonly report: PluginReportResult }) {
  return (
    <div className="plugin-report-body">
      {report.blocks.map((node, index) => (
        <ReportNode key={index} node={node} />
      ))}
    </div>
  );
}
