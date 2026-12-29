import { Dialog } from '@renderer/ui/dialog';
import { Button } from '@renderer/ui/button';
import { usePlugins } from './plugin-context';
import { permissionLabel } from './plugin-utils';

/** 权限二次确认对话框：启用前向用户展示待确认权限，确认后才以 confirmPermissions=true 提交。 */
export function PluginPermissionConfirmDialog() {
  const { confirmTarget, setConfirmTarget, confirmEnable } = usePlugins();

  if (confirmTarget === null) return null;
  const permissions = confirmTarget.pendingPermissions.length > 0
    ? confirmTarget.pendingPermissions
    : confirmTarget.permissions;

  return (
    <Dialog
      testId="plugin-permission-confirm-dialog"
      title="确认插件权限"
      onClose={() => setConfirmTarget(null)}
      footer={
        <>
          <Button testId="plugin-permission-cancel-button" onClick={() => setConfirmTarget(null)}>
            取消
          </Button>
          <Button testId="plugin-permission-confirm-button" kind="primary" onClick={() => void confirmEnable()}>
            确认启用
          </Button>
        </>
      }
    >
      <p className="plugin-permission-intro">
        插件「{confirmTarget.name}」请求以下权限，确认后才会启用：
      </p>
      <ul className="plugin-pending-permissions" data-testid="plugin-pending-permissions">
        {permissions.map((permission) => (
          <li key={permission}>{permissionLabel(permission)}</li>
        ))}
      </ul>
    </Dialog>
  );
}
