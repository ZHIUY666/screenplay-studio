import { Dialog } from '@renderer/ui/dialog';
import { Button } from '@renderer/ui/button';
import { usePlugins } from './plugin-context';
import { permissionLabel } from './plugin-utils';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** 安装预览对话框：展示清单、权限、新增权限、贡献点与包体积，确认后才提交安装令牌。 */
export function PluginInstallPreviewDialog() {
  const { preview, setPreview, confirmInstall } = usePlugins();

  if (preview === null) return null;
  const manifest = preview.manifest;

  return (
    <Dialog
      testId="plugin-install-preview-dialog"
      title="确认安装插件"
      onClose={() => setPreview(null)}
      footer={
        <>
          <Button testId="plugin-install-preview-cancel-button" onClick={() => setPreview(null)}>
            取消
          </Button>
          <Button testId="plugin-install-preview-confirm-button" kind="primary" onClick={() => void confirmInstall()}>
            确认安装
          </Button>
        </>
      }
    >
      <div className="plugin-preview-head">
        <span className="plugin-preview-name">{manifest.name}</span>
        <span className="plugin-preview-version">v{manifest.version}</span>
        <span className="plugin-preview-author">作者：{manifest.author || '未知'}</span>
      </div>
      {manifest.description !== '' ? <p className="plugin-preview-desc">{manifest.description}</p> : null}

      <div className="plugin-preview-section">
        <h4>所需权限</h4>
        <ul>
          {manifest.permissions.map((permission) => (
            <li key={permission}>{permissionLabel(permission)}</li>
          ))}
        </ul>
      </div>

      {preview.addedPermissions.length > 0 ? (
        <div className="plugin-preview-section" data-testid="plugin-added-permissions">
          <h4>相比当前新增权限</h4>
          <ul>
            {preview.addedPermissions.map((permission) => (
              <li key={permission} className="plugin-preview-added-permission">
                {permissionLabel(permission)}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="plugin-preview-section">
        <h4>贡献点</h4>
        <ul>
          <li>报告 {manifest.contributes.reports.length} 个</li>
          <li>技能 {manifest.contributes.skills.length} 个</li>
          <li>工具 {manifest.contributes.tools.length} 个</li>
        </ul>
      </div>

      <div className="plugin-preview-meta">
        <span>文件数：{preview.fileCount}</span>
        <span>包大小：{formatBytes(preview.packageSizeBytes)}</span>
        {preview.action !== 'install' ? <span>操作：{preview.action}</span> : null}
      </div>
    </Dialog>
  );
}
