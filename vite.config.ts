import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// 渲染进程单独由 Vite 构建；主进程与 preload 由 scripts/build-main.mjs（esbuild）打包。
// 构建产物统一落在 dist/renderer，Electron 通过 loadFile('dist/renderer/index.html') 加载。
export default defineConfig({
  root: resolve(import.meta.dirname, 'src/renderer'),
  base: './',
  plugins: [react()],
  resolve: {
    alias: {
      '@core': resolve(import.meta.dirname, 'src/core'),
      '@application': resolve(import.meta.dirname, 'src/application'),
      '@renderer': resolve(import.meta.dirname, 'src/renderer'),
      '@shared': resolve(import.meta.dirname, 'src/shared'),
    },
  },
  build: {
    outDir: resolve(import.meta.dirname, 'dist/renderer'),
    emptyOutDir: true,
    target: 'chrome130',
    sourcemap: false,
  },
  server: {
    port: 5173,
    strictPort: true,
  },
});