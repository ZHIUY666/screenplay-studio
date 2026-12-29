import { Dialog } from '@renderer/ui/dialog';
import { Button } from '@renderer/ui/button';
import { usePlugins } from './plugin-context';
import { STATUS_LABELS, TIER_LABELS, permissionLabel } from './plugin-utils';

/** 插件详情对话框：清单元信息、权限与贡献点（报告 / 技能 / 工具及风险）。 */
export function PluginDetailDialog() {
  const { detail, setDetail } = usePlugins();

  if (detail === null) return null;
  const { contributes } = detail;

  return (
    <Dialog
      testId="plugin-detail-dialog"
      title="插件详情"
      onClose={() => setDetail(null)}
      footer={
        <Button testId="plugin-detail-close-button" onClick={() => setDetail(null)}>
          关闭
        </Button>
      }
    >
      <div className="plugin-detail-head">
        <span className="plugin-detail-name">{detail.name}</span>
        <span className="plugin-detail-version">v{detail.version}</span>
        <span className="plugin-detail-tier">{TIER_LABELS[detail.tier]}</span>
        <span className="plugin-detail-status">{STATUS_LABELS[detail.status]}</span>
      </div>
      <dl className="plugin-detail-meta">
        <div><dt>作者</dt><dd>{detail.author || '未知'}</dd></div>
        <div><dt>许可证</dt><dd>{detail.license ?? '未声明'}</dd></div>
        <div><dt>来源</dt><dd>{detail.builtin ? '内置' : '本地安装'}</dd></div>
        <div><dt>API 版本</dt><dd>{detail.apiVersion}</dd></div>
      </dl>

      {detail.description !== '' ? <p className="plugin-detail-desc">{detail.description}</p> : null}

      <section className="plugin-detail-section">
        <h4>权限</h4>
        <ul>
          {detail.permissions.map((permission) => (
            <li key={permission}>{permissionLabel(permission)}</li>
          ))}
        </ul>
      </section>

      <section className="plugin-detail-section">
        <h4>报告（{contributes.reports.length}）</h4>
        <ul>
          {contributes.reports.map((report) => (
            <li key={report.id}>{report.title}（{report.target}）</li>
          ))}
        </ul>
      </section>

      <section className="plugin-detail-section">
        <h4>技能（{contributes.skills.length}）</h4>
        <ul>
          {contributes.skills.map((skill) => (
            <li key={skill.id}>{skill.title}：{skill.description}</li>
          ))}
        </ul>
      </section>

      <section className="plugin-detail-section">
        <h4>工具（{contributes.tools.length}）</h4>
        <ul>
          {contributes.tools.map((tool) => (
            <li key={tool.name}>
              {tool.title}（{tool.risk}）：{tool.description}
            </li>
          ))}
        </ul>
      </section>
    </Dialog>
  );
}
