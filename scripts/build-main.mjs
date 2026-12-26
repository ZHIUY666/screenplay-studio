import { build } from 'esbuild';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const shared = {
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  external: ['electron'],
  logLevel: 'info',
  sourcemap: false,
  alias: {
    '@core': resolve(root, 'src/core'),
    '@application': resolve(root, 'src/application'),
    '@renderer': resolve(root, 'src/renderer'),
    '@shared': resolve(root, 'src/shared'),
  },
};

await mkdir(resolve(root, 'dist/main'), { recursive: true });
await mkdir(resolve(root, 'dist/preload'), { recursive: true });

await build({
  ...shared,
  entryPoints: [resolve(root, 'src/main/main.ts')],
  outfile: resolve(root, 'dist/main/main.cjs'),
});

await build({
  ...shared,
  entryPoints: [resolve(root, 'src/preload/preload.ts')],
  outfile: resolve(root, 'dist/preload/preload.cjs'),
});

console.log('main & preload bundled -> dist/main/main.cjs, dist/preload/preload.cjs');
