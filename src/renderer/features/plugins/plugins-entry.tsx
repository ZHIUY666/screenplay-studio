import { Button } from '@renderer/ui/button';
import { usePlugins } from './plugin-context';
import { PluginsDialog } from './plugins-dialog';

/** 顶栏插件入口：killSwitch 开启时隐藏；其余情况（含 systemEnabled=false）保留入口便于重新开启。 */
export function PluginsEntry() {
  const { list, setDialogOpen } = usePlugins();
  const killSwitch = list?.killSwitch ?? false;

  if (killSwitch) return null;

  return (
    <>
      <Button
        testId="plugins-button"
        size="sm"
        onClick={() => setDialogOpen(true)}
      >
        插件
      </Button>
      <PluginsDialog />
    </>
  );
}
