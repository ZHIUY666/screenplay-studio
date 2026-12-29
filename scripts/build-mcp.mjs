import { build } from 'esbuild';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

/**
 * 打包 MCP stdio 服务器：src/mcp/main.ts → dist/mcp/server.cjs。
 * Node 22 / CJS / bundle zod、fflate 与核心模块；不 external electron，
 * 产物可在任意装有 Node 22 的环境通过 `node dist/mcp/server.cjs` 独立运行。
 */

const root = resolve(import.meta.dirname, '..');
await mkdir(resolve(root, 'dist/mcp'), { recursive: true });

await build({
  entryPoints: [resolve(root, 'src/mcp/main.ts')],
  outfile: resolve(root, 'dist/mcp/server.cjs'),
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  sourcemap: false,
  logLevel: 'info',
  alias: {
    '@core': resolve(root, 'src/core'),
    '@application': resolve(root, 'src/application'),
    '@shared': resolve(root, 'src/shared'),
  },
});

console.log('MCP server bundled -> dist/mcp/server.cjs');
