import {
  DEFAULT_APP_VERSION,
  validatePluginManifest,
  type PluginManifest,
} from '@core/plugins/manifest';

/**
 * 内置插件（Tier C）：随主进程 bundle 打包，无外部文件依赖。
 * 默认启用、不可卸载；清单经与本地插件相同的 Zod/SemVer 校验。
 */

export interface BuiltinPluginDefinition {
  readonly manifest: PluginManifest;
  readonly skillContents: Readonly<Record<string, string>>;
}

const SHOT_CHECK_SKILL = `# 分镜检查

## 适用场景
当用户要求检查分镜完整性、排查缺失镜名/归场/时长/画面描述时使用。

## 工作步骤
1. 先通过只读分镜工具获取最新分镜数据，不要凭记忆判断。
2. 逐镜头核查：镜名是否为空、镜头是否已归入场次、时长是否大于 0、画面描述是否为空。
3. 汇总问题镜头清单，按场次与镜头号列出缺失项；只给修改建议，不直接修改分镜。

## 约束
- 本技能为只读检查：不得调用任何写分镜、改剧本或导出文件的工具。
- 修改建议必须经用户确认后，由用户在编辑器中调整；不得绕过系统审批与备份规则。
- 不读取项目目录以外的文件，不访问网络，不索要密钥。
`;

interface RawBuiltinManifest {
  readonly schemaVersion: 1;
  readonly apiVersion: 1;
  readonly id: string;
  readonly name: string;
  readonly version: string;
  readonly engines: { readonly paperStudio: string };
  readonly description: string;
  readonly author: string;
  readonly license: string;
  readonly permissions: readonly ('project:read')[];
  readonly contributes: {
    readonly reports: readonly Record<string, unknown>[];
    readonly skills: readonly Record<string, unknown>[];
    readonly tools: readonly Record<string, unknown>[];
  };
}

function buildDefinition(raw: RawBuiltinManifest): BuiltinPluginDefinition {
  const validation = validatePluginManifest(raw, {
    appVersion: DEFAULT_APP_VERSION,
    allowReservedId: true,
  });
  if (!validation.ok) {
    throw new Error(`内置插件清单校验失败：${validation.message}`);
  }
  const skillContents: Record<string, string> = {};
  for (const skill of validation.manifest.contributes.skills) {
    if (skill.id === 'shot-check') {
      skillContents[skill.path] = SHOT_CHECK_SKILL;
    }
  }
  return { manifest: validation.manifest, skillContents };
}

/** 构建全部内置插件；应用版本随宿主传入（默认 0.1.0）。 */
export function createBuiltinPlugins(): readonly BuiltinPluginDefinition[] {
  const overview: RawBuiltinManifest = {
    schemaVersion: 1,
    apiVersion: 1,
    id: 'paper.storyboard-overview',
    name: '分镜场次概览',
    version: '1.0.0',
    engines: { paperStudio: '>=0.1.0 <1.0.0' },
    description: '按场次汇总镜头数量与时长，生成只读分镜概览报告。',
    author: '纸游官方',
    license: 'MIT',
    permissions: ['project:read'],
    contributes: {
      reports: [
        {
          id: 'scene-overview',
          title: '分镜场次概览',
          target: 'storyboard',
          description: '按场次汇总镜头数量与时长',
          rule: 'storyboard-scene-overview',
        },
      ],
      skills: [],
      tools: [],
    },
  };

  const shotCheck: RawBuiltinManifest = {
    schemaVersion: 1,
    apiVersion: 1,
    id: 'paper.shot-check',
    name: '分镜检查',
    version: '1.0.0',
    engines: { paperStudio: '>=0.1.0 <1.0.0' },
    description: '只读分镜完整性检查技能：提示助手核查镜名、归场、时长与画面描述。',
    author: '纸游官方',
    license: 'MIT',
    permissions: [],
    contributes: {
      reports: [],
      skills: [
        {
          id: 'shot-check',
          title: '分镜检查',
          description: '按只读分镜检查镜头完整性',
          path: 'skills/shot-check.md',
        },
      ],
      tools: [],
    },
  };

  const doubaoCli: RawBuiltinManifest = {
    schemaVersion: 1,
    apiVersion: 1,
    id: 'paper.doubao-cli',
    name: '豆包 CLI',
    version: '1.0.0',
    engines: { paperStudio: '>=0.1.0 <1.0.0' },
    description:
      '受控集成：调用本机豆包 CLI 在当前项目目录执行只读分析；经确认后可在项目目录内修改必要文件。进程执行权限仅由宿主受控集成持有，不向第三方插件开放。',
    author: '纸游官方',
    license: 'MIT',
    permissions: [],
    contributes: { reports: [], skills: [], tools: [] },
  };

  return [buildDefinition(overview), buildDefinition(shotCheck), buildDefinition(doubaoCli)];
}
