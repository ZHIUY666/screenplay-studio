import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

/**
 * ESLint 配置：正确性 + 分层边界。
 * 边界用 no-restricted-imports 的 glob 规则强制：
 *   core        不能导入 react / electron / node / application / renderer / main / preload
 *   application 不能导入 renderer / main / preload / electron / node:fs 等具体适配器
 *   renderer    不能直接导入 electron / node:fs / main
 *   shared      不能导入 core 以外的运行时模块（类型导入 core 允许）
 */
export default tseslint.config(
  {
    ignores: ['dist/**', 'release/**', 'node_modules/**', 'test-results/**', 'playwright-report/**', 'coverage/**'],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'module',
      globals: { ...globals.browser, ...globals.node },
    },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/consistent-type-imports': ['error', { prefer: 'type-imports', fixStyle: 'inline-type-imports' }],
      'no-console': ['warn', { allow: ['warn', 'error'] }],
      eqeqeq: ['error', 'always'],
      'prefer-const': 'error',
    },
  },
  {
    files: ['src/core/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['react', 'react-dom', 'react/*', 'electron', 'node:*', 'fs', 'path', 'os', 'crypto', 'child_process', 'process'], message: 'core 必须是纯 TypeScript，不得依赖 React / Electron / Node / IO。' },
            { group: ['@application/*', '@renderer/*', '../application/*', '../renderer/*', '../../application/*', '../../renderer/*', '../../main/*', '../main/*'], message: 'core 不能依赖上层。' },
          ],
        },
      ],
    },
  },
  {
    files: ['src/shared/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['react', 'react-dom', 'electron', 'node:*', 'fs', 'path', 'os', 'crypto'], message: 'shared 只放线类型、Result 形状与纯常量，不得依赖运行时模块。' },
            { group: ['@application/*', '@renderer/*', '@core/*/**.impl'], message: 'shared 只能对 core 做类型导入。' },
          ],
        },
      ],
    },
  },
  {
    files: ['src/application/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['react', 'react-dom', 'electron', 'node:*', 'fs', 'path', 'os', 'electron/*'], message: 'application 不能导入具体适配器或 UI/运行时。' },
            { group: ['@renderer/*', '@main/*', '../../main/*', '../main/*', '../../preload/*', '../preload/*'], message: 'application 只能依赖 core 与 shared。' },
          ],
        },
      ],
    },
  },
  {
    files: ['src/renderer/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['electron', 'node:fs', 'node:fs/*', 'node:child_process', 'fs', 'child_process'], message: 'renderer 不能直接使用 Node / Electron API，只能经 services 网关。' },
            { group: ['@core/layout/presets/*', '../../main/*', '../../../main/*'], message: 'renderer 不应深层导入主进程或排版预设内部实现，请走公开入口。' },
          ],
        },
      ],
    },
  },
  {
    files: ['src/main/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['react', 'react-dom', '@renderer/*', '../../renderer/*'], message: 'main 只做特权与 IO，不能依赖 renderer。' },
          ],
        },
      ],
    },
  },
  {
    files: ['src/preload/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['@renderer/*', '@application/*', '@core/*', 'prosemirror-*'], message: 'preload 只做最小桥接，不承载业务逻辑。' },
          ],
        },
      ],
    },
  },
  {
    files: ['tests/**/*.{ts,tsx}', 'scripts/**/*.{js,mjs,ts}', '*.config.{ts,js}'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
    rules: {
      'no-restricted-imports': 'off',
      'no-console': 'off',
      '@typescript-eslint/no-explicit-any': 'error',
    },
  },
  {
    files: ['examples/plugins/**/*.{js,cjs,mjs}'],
    languageOptions: { globals: { ...globals.node } },
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
  {
    files: ['**/*.js', '**/*.mjs'],
    languageOptions: { globals: { ...globals.node } },
  },
);