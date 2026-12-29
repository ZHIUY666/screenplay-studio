import { describe, expect, it } from 'vitest';
import {
  compareSemVer,
  isReservedPluginId,
  isSafePluginEntryPath,
  isSafePluginSkillPath,
  isSafeRelativePluginPath,
  parseSemVer,
  satisfiesSemVerRange,
  toPublicManifest,
  validatePluginManifest,
  type PluginManifest,
} from '@core/plugins/manifest';

/** 最小合法声明式插件清单。 */
function baseDeclarative(): Record<string, unknown> {
  return {
    schemaVersion: 1,
    id: 'example.scene-report',
    name: '场次概览报告',
    version: '1.0.0',
    apiVersion: 1,
    engines: { paperStudio: '>=0.1.0 <1.0.0' },
    description: '按场次统计镜头数量与时长',
    author: '测试作者',
    license: 'MIT',
    permissions: ['project:read'],
    contributes: {
      reports: [
        {
          id: 'scene-overview',
          title: '场次概览',
          target: 'storyboard',
          rule: 'storyboard-scene-overview',
        },
      ],
      skills: [
        { id: 'shot-check', title: '分镜检查', description: '检查清单', path: 'skills/shot-check.md' },
      ],
      tools: [],
    },
  };
}

function validate(raw: unknown, options: Parameters<typeof validatePluginManifest>[1] = {}) {
  return validatePluginManifest(raw, options);
}

function expectFailure(
  raw: unknown,
  code: 'PLUGIN_MANIFEST_INVALID' | 'PLUGIN_INCOMPATIBLE' | 'PLUGIN_PERMISSION_DENIED' | 'PLUGIN_ALREADY_INSTALLED',
  options: Parameters<typeof validatePluginManifest>[1] = {},
): void {
  const result = validate(raw, options);
  expect(result.ok).toBe(false);
  if (!result.ok) expect(result.code).toBe(code);
}

describe('parseSemVer / compareSemVer', () => {
  it('解析合法 SemVer，非法版本返回 null', () => {
    expect(parseSemVer('1.2.3')).toMatchObject({ major: 1, minor: 2, patch: 3 });
    expect(parseSemVer('2.0.0-beta.1')).toMatchObject({ major: 2, minor: 0, patch: 0 });
    expect(parseSemVer('1.2')).toBeNull();
    expect(parseSemVer('v1.2.3')).toBeNull();
    expect(parseSemVer('')).toBeNull();
  });

  it('比较版本号：相等 / 更大 / 更小 / 预发布', () => {
    expect(compareSemVer('1.2.3', '1.2.3')).toBe(0);
    expect(compareSemVer('1.3.0', '1.2.3')).toBe(1);
    expect(compareSemVer('1.2.2', '1.2.3')).toBe(-1);
    expect(compareSemVer('2.0.0', '1.9.9')).toBe(1);
    expect(compareSemVer('1.0.0-beta', '1.0.0')).toBe(-1);
    expect(compareSemVer('1.0.0', '1.0.0-beta')).toBe(1);
  });
});

describe('satisfiesSemVerRange', () => {
  it('支持 ^ / ~ / 比较运算符 / OR 组合', () => {
    expect(satisfiesSemVerRange('1.2.3', '^1.2.0')).toBe(true);
    expect(satisfiesSemVerRange('1.9.9', '^1.2.0')).toBe(true);
    expect(satisfiesSemVerRange('2.0.0', '^1.2.0')).toBe(false);
    expect(satisfiesSemVerRange('0.2.5', '^0.2.0')).toBe(true);
    expect(satisfiesSemVerRange('0.3.0', '^0.2.0')).toBe(false);
    expect(satisfiesSemVerRange('1.2.7', '~1.2.3')).toBe(true);
    expect(satisfiesSemVerRange('1.3.0', '~1.2.3')).toBe(false);
    expect(satisfiesSemVerRange('1.5.0', '>=1.4.0 <1.6.0')).toBe(true);
    expect(satisfiesSemVerRange('1.6.0', '>=1.4.0 <1.6.0')).toBe(false);
    expect(satisfiesSemVerRange('2.0.0', '^1.0.0 || ^2.0.0')).toBe(true);
  });

  it('非法版本或非法范围返回 false', () => {
    expect(satisfiesSemVerRange('not-a-version', '^1.0.0')).toBe(false);
    expect(satisfiesSemVerRange('1.0.0', 'not-a-range')).toBe(false);
    expect(satisfiesSemVerRange('1.0.0', '')).toBe(false);
  });
});

describe('路径安全校验', () => {
  it('包内相对路径放行，绝对路径 / 盘符 / UNC / 反斜杠 / 穿越段拒绝', () => {
    expect(isSafeRelativePluginPath('skills/shot-check.md')).toBe(true);
    expect(isSafeRelativePluginPath('reports/a.json')).toBe(true);
    expect(isSafeRelativePluginPath('/etc/hosts')).toBe(false);
    expect(isSafeRelativePluginPath('C:\\plugins\\a.js')).toBe(false);
    expect(isSafeRelativePluginPath('//server/share/a.js')).toBe(false);
    expect(isSafeRelativePluginPath('dir\\a.js')).toBe(false);
    expect(isSafeRelativePluginPath('../escape.md')).toBe(false);
    expect(isSafeRelativePluginPath('dir/../escape.md')).toBe(false);
    expect(isSafeRelativePluginPath('./a.md')).toBe(false);
    expect(isSafeRelativePluginPath('')).toBe(false);
  });

  it('入口文件必须是包内 .js/.cjs/.mjs；技能必须是包内 .md', () => {
    expect(isSafePluginEntryPath('dist/main.cjs')).toBe(true);
    expect(isSafePluginEntryPath('dist/main.js')).toBe(true);
    expect(isSafePluginEntryPath('dist/main.mjs')).toBe(true);
    expect(isSafePluginEntryPath('dist/main.txt')).toBe(false);
    expect(isSafePluginEntryPath('/abs/main.cjs')).toBe(false);
    expect(isSafePluginSkillPath('skills/a.md')).toBe(true);
    expect(isSafePluginSkillPath('skills/a.txt')).toBe(false);
    expect(isSafePluginSkillPath('../a.md')).toBe(false);
  });
});

describe('validatePluginManifest', () => {
  it('合法声明式插件通过，kind 为 declarative 且 entry 为 null', () => {
    const result = validate(baseDeclarative());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.manifest.kind).toBe('declarative');
    expect(result.manifest.entry).toBeNull();
    expect(result.manifest.contributes.reports).toHaveLength(1);
    expect(result.manifest.contributes.skills).toHaveLength(1);
  });

  it('schemaVersion 不兼容返回 PLUGIN_INCOMPATIBLE', () => {
    const raw = baseDeclarative();
    raw.schemaVersion = 2;
    expectFailure(raw, 'PLUGIN_INCOMPATIBLE');
  });

  it('apiVersion 不兼容返回 PLUGIN_INCOMPATIBLE', () => {
    const raw = baseDeclarative();
    raw.apiVersion = 99;
    expectFailure(raw, 'PLUGIN_INCOMPATIBLE');
  });

  it('engines 范围与当前应用版本不兼容返回 PLUGIN_INCOMPATIBLE', () => {
    const raw = baseDeclarative();
    raw.engines = { paperStudio: '>=2.0.0' };
    expectFailure(raw, 'PLUGIN_INCOMPATIBLE');
  });

  it('非法 SemVer 版本返回 PLUGIN_MANIFEST_INVALID', () => {
    const raw = baseDeclarative();
    raw.version = 'v1.0';
    expectFailure(raw, 'PLUGIN_MANIFEST_INVALID');
  });

  it('官方保留前缀 id 拒绝为 PLUGIN_ALREADY_INSTALLED；内置插件可放行', () => {
    const raw = baseDeclarative();
    raw.id = 'builtin.official';
    expectFailure(raw, 'PLUGIN_ALREADY_INSTALLED');
    const allowed = validate(raw, { allowReservedId: true });
    expect(allowed.ok).toBe(true);
    expect(isReservedPluginId('paper.official')).toBe(true);
    expect(isReservedPluginId('example.x')).toBe(false);
  });

  it('超集权限（project:write）拒绝为 PLUGIN_PERMISSION_DENIED', () => {
    const raw = baseDeclarative();
    raw.permissions = ['project:write'];
    expectFailure(raw, 'PLUGIN_PERMISSION_DENIED');
  });

  it('未知权限名被 Zod 拒绝为 PLUGIN_MANIFEST_INVALID', () => {
    const raw = baseDeclarative();
    raw.permissions = ['secrets:read'];
    expectFailure(raw, 'PLUGIN_MANIFEST_INVALID');
  });

  it('importers / exporters / checks 非空拒绝为 PLUGIN_INCOMPATIBLE', () => {
    for (const key of ['importers', 'exporters', 'checks'] as const) {
      const raw = baseDeclarative();
      (raw.contributes as Record<string, unknown>)[key] = [{ name: 'x' }];
      expectFailure(raw, 'PLUGIN_INCOMPATIBLE');
    }
  });

  it('声明式报告缺少 rule 拒绝', () => {
    const raw = baseDeclarative();
    (raw.contributes as Record<string, unknown>).reports = [
      { id: 'plain', title: '纯文本', target: 'script' },
    ];
    expectFailure(raw, 'PLUGIN_MANIFEST_INVALID');
  });

  it('声明式报告携带 entry 拒绝', () => {
    const raw = baseDeclarative();
    (raw.contributes as Record<string, unknown>).reports = [
      { id: 'plain', title: '纯文本', target: 'script', rule: 'script-scene-list', entry: 'render' },
    ];
    expectFailure(raw, 'PLUGIN_MANIFEST_INVALID');
  });

  it('进程报告携带 rule 拒绝', () => {
    const raw = baseDeclarative();
    raw.entry = 'dist/main.cjs';
    (raw.contributes as Record<string, unknown>).reports = [
      { id: 'proc', title: '进程报告', target: 'script', rule: 'script-scene-list', entry: 'runReport' },
    ];
    expectFailure(raw, 'PLUGIN_MANIFEST_INVALID');
  });

  it('声明式插件声明 tools 拒绝为 PLUGIN_INCOMPATIBLE', () => {
    const raw = baseDeclarative();
    (raw.contributes as Record<string, unknown>).tools = [
      {
        name: 'analyze_pacing',
        title: '节奏分析',
        description: '统计节奏',
        risk: 'read',
        inputSchema: { type: 'object', properties: {} },
        entry: 'analyzePacing',
      },
    ];
    expectFailure(raw, 'PLUGIN_INCOMPATIBLE');
  });

  it('工具风险非 read 拒绝为 PLUGIN_PERMISSION_DENIED', () => {
    const raw = baseDeclarative();
    raw.entry = 'dist/main.cjs';
    (raw.contributes as Record<string, unknown>).tools = [
      {
        name: 'write_shot',
        title: '写镜头',
        description: '写入镜头',
        risk: 'write',
        inputSchema: { type: 'object' },
        entry: 'writeShot',
      },
    ];
    expectFailure(raw, 'PLUGIN_PERMISSION_DENIED');
  });

  it('工具 inputSchema 不是 object 拒绝为 PLUGIN_MANIFEST_INVALID', () => {
    const raw = baseDeclarative();
    raw.entry = 'dist/main.cjs';
    (raw.contributes as Record<string, unknown>).tools = [
      {
        name: 'analyze_pacing',
        title: '节奏分析',
        description: '统计节奏',
        risk: 'read',
        inputSchema: { type: 'array' },
        entry: 'analyzePacing',
      },
    ];
    expectFailure(raw, 'PLUGIN_MANIFEST_INVALID');
  });

  it('进程插件声明只读工具但未声明 project:read 拒绝为 PLUGIN_PERMISSION_DENIED', () => {
    const raw = baseDeclarative();
    raw.entry = 'dist/main.cjs';
    raw.permissions = [];
    (raw.contributes as Record<string, unknown>).tools = [
      {
        name: 'analyze_pacing',
        title: '节奏分析',
        description: '统计节奏',
        risk: 'read',
        inputSchema: { type: 'object' },
        entry: 'analyzePacing',
      },
    ];
    expectFailure(raw, 'PLUGIN_PERMISSION_DENIED');
  });

  it('技能 path 越出包内或不是 .md 拒绝', () => {
    const outside = baseDeclarative();
    (outside.contributes as Record<string, unknown>).skills = [
      { id: 'bad', title: '越界', description: 'x', path: '../escape.md' },
    ];
    expectFailure(outside, 'PLUGIN_MANIFEST_INVALID');
    const text = baseDeclarative();
    (text.contributes as Record<string, unknown>).skills = [
      { id: 'bad', title: '文本', description: 'x', path: 'skills/a.txt' },
    ];
    expectFailure(text, 'PLUGIN_MANIFEST_INVALID');
  });

  it('入口路径不安全或扩展名非法拒绝', () => {
    const absolute = baseDeclarative();
    absolute.entry = '/abs/main.cjs';
    expectFailure(absolute, 'PLUGIN_MANIFEST_INVALID');
    const text = baseDeclarative();
    text.entry = 'dist/main.txt';
    expectFailure(text, 'PLUGIN_MANIFEST_INVALID');
  });

  it('重复报告 / 技能 / 工具名拒绝', () => {
    const dupReport = baseDeclarative();
    (dupReport.contributes as Record<string, unknown>).reports = [
      { id: 'dup', title: '一', target: 'script', rule: 'script-scene-list' },
      { id: 'dup', title: '二', target: 'script', rule: 'script-scene-list' },
    ];
    expectFailure(dupReport, 'PLUGIN_MANIFEST_INVALID');
    const dupSkill = baseDeclarative();
    (dupSkill.contributes as Record<string, unknown>).skills = [
      { id: 'dup', title: '一', description: 'x', path: 'skills/a.md' },
      { id: 'dup', title: '二', description: 'x', path: 'skills/b.md' },
    ];
    expectFailure(dupSkill, 'PLUGIN_MANIFEST_INVALID');
    const dupTool = baseDeclarative();
    dupTool.entry = 'dist/main.cjs';
    (dupTool.contributes as Record<string, unknown>).tools = [
      {
        name: 'dup',
        title: '一',
        description: 'x',
        risk: 'read',
        inputSchema: { type: 'object' },
        entry: 'one',
      },
      {
        name: 'dup',
        title: '二',
        description: 'x',
        risk: 'read',
        inputSchema: { type: 'object' },
        entry: 'two',
      },
    ];
    expectFailure(dupTool, 'PLUGIN_MANIFEST_INVALID');
  });

  it('清单顶层未知字段拒绝', () => {
    const raw = baseDeclarative();
    (raw as Record<string, unknown>).unknownField = 1;
    expectFailure(raw, 'PLUGIN_MANIFEST_INVALID');
  });

  it('合法进程插件通过：携带 entry、进程报告与只读工具', () => {
    const raw = baseDeclarative();
    raw.entry = 'dist/main.cjs';
    (raw.contributes as Record<string, unknown>).reports = [
      { id: 'proc-report', title: '进程报告', target: 'script', entry: 'runReport' },
    ];
    (raw.contributes as Record<string, unknown>).tools = [
      {
        name: 'analyze_pacing',
        title: '节奏分析',
        description: '统计节奏',
        risk: 'read',
        inputSchema: { type: 'object', properties: {} },
        entry: 'analyzePacing',
      },
    ];
    const result = validate(raw);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.manifest.kind).toBe('process');
    expect(result.manifest.entry).toBe('dist/main.cjs');
    expect(result.manifest.contributes.reports[0]?.rule).toBeNull();
  });
});

describe('toPublicManifest', () => {
  it('剥离贡献点内部 entry / path，不向渲染层泄漏方法名与包内路径', () => {
    const raw = baseDeclarative();
    raw.entry = 'dist/main.cjs';
    (raw.contributes as Record<string, unknown>).reports = [
      { id: 'proc-report', title: '进程报告', target: 'script', entry: 'runReport' },
    ];
    (raw.contributes as Record<string, unknown>).tools = [
      {
        name: 'analyze_pacing',
        title: '节奏分析',
        description: '统计节奏',
        risk: 'read',
        inputSchema: { type: 'object' },
        entry: 'analyzePacing',
      },
    ];
    const result = validate(raw);
    if (!result.ok) throw new Error('基线清单应通过校验');
    const publicManifest = toPublicManifest(result.manifest as PluginManifest);
    expect(publicManifest.contributes.reports[0]).toEqual({
      id: 'proc-report',
      title: '进程报告',
      target: 'script',
      description: '',
    });
    expect(publicManifest.contributes.skills[0]).toEqual({
      id: 'shot-check',
      title: '分镜检查',
      description: '检查清单',
    });
    expect(publicManifest.contributes.tools[0]).toEqual({
      name: 'analyze_pacing',
      title: '节奏分析',
      description: '统计节奏',
      risk: 'read',
      inputSchema: { type: 'object' },
    });
    expect(JSON.stringify(publicManifest)).not.toContain('runReport');
    expect(JSON.stringify(publicManifest)).not.toContain('shot-check.md');
    expect(JSON.stringify(publicManifest)).not.toContain('analyzePacing');
  });
});
