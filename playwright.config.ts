import { defineConfig } from 'playwright/test';

// E2E 通过 Playwright 的 _electron 启动已构建的 Electron 应用（先 npm run build）。
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 120_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    trace: 'off',
  },
});