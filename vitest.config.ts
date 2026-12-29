import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// 默认 node 环境；需要 DOM 的测试文件在文件首行写 `// @vitest-environment jsdom`。
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@core': resolve(import.meta.dirname, 'src/core'),
      '@application': resolve(import.meta.dirname, 'src/application'),
      '@renderer': resolve(import.meta.dirname, 'src/renderer'),
      '@shared': resolve(import.meta.dirname, 'src/shared'),
      '@mcp': resolve(import.meta.dirname, 'src/mcp'),
    },
  },
  test: {
    environment: 'node',
    setupFiles: ['tests/setup/cleanup.ts'],
    include: ['tests/unit/**/*.test.{ts,tsx}', 'tests/integration/**/*.test.{ts,tsx}', 'tests/component/**/*.test.{ts,tsx}'],
    exclude: ['tests/e2e/**', 'node_modules/**', 'dist/**'],
    testTimeout: 30000,
    hookTimeout: 30000,
    restoreMocks: true,
  },
});