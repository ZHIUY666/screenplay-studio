import { usePlugins } from './plugin-context';
import { PluginsDialog } from './plugins-dialog';

/** 顶栏插件入口：killSwitch 开启时隐藏；其余情况（含 systemEnabled=false）保留入口便于重新开启。 */
export function PluginsEntry() {
  const { list, setDialogOpen } = usePlugins();
  const killSwitch = list?.killSwitch ?? false;

  if (killSwitch) return null;

  return (
    <>
      <button
        type="button"
        data-testid="plugins-button"
        className="ui-icon-button"
        onClick={() => setDialogOpen(true)}
      >
        插件
      </button>
      <PluginsDialog />
    </>
  );
}
