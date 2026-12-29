import { useState } from 'react';
import { Dialog } from '@renderer/ui/dialog';
import { Button } from '@renderer/ui/button';
import { usePlugins } from './plugin-context';

/** 卸载确认对话框：默认保留插件数据，勾选后连同插件数据一并删除。 */
export function PluginUninstallDialog() {
  const { uninstallTarget, setUninstallTarget, confirmUninstall } = usePlugins();
  const [deleteData, setDeleteData] = useState(false);

  if (uninstallTarget === null) return null;

  return (
    <Dialog
      testId="plugin-uninstall-dialog"
      title="卸载插件"
      onClose={() => setUninstallTarget(null)}
      footer={
        <>
          <Button testId="plugin-uninstall-cancel-button" onClick={() => setUninstallTarget(null)}>
            取消
          </Button>
          <Button
            testId="plugin-uninstall-confirm-button"
            kind="danger"
            onClick={() => void confirmUninstall(deleteData)}
          >
            确认卸载
          </Button>
        </>
      }
    >
      <p className="plugin-uninstall-intro">
        确定卸载插件「{uninstallTarget.name}」吗？卸载后其贡献的报告、技能与工具将不再可用。
      </p>
      <label className="plugin-uninstall-delete-data">
        <input
          type="checkbox"
          data-testid="plugin-uninstall-delete-data-checkbox"
          checked={deleteData}
          onChange={(event) => setDeleteData(event.target.checked)}
        />
        同时删除该插件的本地数据（不勾选则保留数据）
      </label>
    </Dialog>
  );
}
