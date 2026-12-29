import { z } from 'zod';
import {
  PLUGIN_API_VERSION,
  PLUGIN_ID_PATTERN,
  PLUGIN_PERMISSION_NAMES,
  PLUGIN_RESERVED_ID_PREFIXES,
  PLUGIN_SCHEMA_VERSION,
  PLUGIN_TOOL_NAME_PATTERN,
  type PluginManifestPublic,
  type PluginPermission,
  type PluginReportRule,
  type PluginReportTarget,
} from '@shared/plugins';

/** 插件清单纯规则：Zod 校验、SemVer/引擎范围、权限/贡献点限制与错误码映射。 */

export interface PluginManifestReport {
  readonly id: string;
  readonly title: string;
  readonly target: PluginReportTarget;
  readonly description: string;
  readonly rule: PluginReportRule | null;
  readonly entry: string | null;
}

export interface PluginManifestSkill {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly path: string;
}

export interface PluginManifestTool {
  readonly name: string;
  readonly title: string;
  readonly description: string;
  readonly risk: 'read';
  readonly inputSchema: Record<string, unknown>;
  readonly entry: string;
}

export interface PluginManifest {
  readonly schemaVersion: 1;
  readonly id: string;
  readonly name: string;
  readonly version: string;
  readonly apiVersion: 1;
  readonly engines: { readonly paperStudio: string };
  readonly description: string;
  readonly author: string;
  readonly license: string | null;
  readonly permissions: readonly PluginPermission[];
  readonly contributes: {
    readonly reports: readonly PluginManifestReport[];
    readonly skills: readonly PluginManifestSkill[];
    readonly tools: readonly PluginManifestTool[];
  };
  readonly entry: string | null;
  readonly kind: 'declarative' | 'process';
}

export type ManifestErrorCode =
  | 'PLUGIN_MANIFEST_INVALID'
  | 'PLUGIN_INCOMPATIBLE'
  | 'PLUGIN_PERMISSION_DENIED'
  | 'PLUGIN_ALREADY_INSTALLED';

export type ManifestValidationResult =
  | { readonly ok: true; readonly manifest: PluginManifest }
  | { readonly ok: false; readonly code: ManifestErrorCode; readonly message: string };

export interface ManifestValidationOptions {
  /** 宿主应用版本（默认 0.1.0）。 */
  readonly appVersion?: string;
  /** 内置插件允许使用保留 id 前缀（paper. / builtin.）。 */
  readonly allowReservedId?: boolean;
}

export const DEFAULT_APP_VERSION = '0.1.0';

const SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+([0-9A-Za-z.-]+))?$/;
const CONTRIBUTION_ID_RE = /^[a-z0-9][a-z0-9_-]{1,47}$/;
const METHOD_RE = /^[A-Za-z_][A-Za-z0-9_-]{0,63}$/;

export interface ParsedSemVer {
  readonly major: number;
  readonly minor: number;
  readonly patch: number;
  readonly prerelease: readonly string[];
}

export function parseSemVer(input: string): ParsedSemVer | null {
  const match = SEMVER_RE.exec(input.trim());
  if (match === null) return null;
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3]);
  if (!Number.isSafeInteger(major) || !Number.isSafeInteger(minor) || !Number.isSafeInteger(patch)) {
    return null;
  }
  const pre = match[4] === undefined ? [] : match[4].split('.').filter((part) => part.length > 0);
  return { major, minor, patch, prerelease: pre };
}

export function compareSemVer(a: string, b: string): number {
  const left = parseSemVer(a);
  const right = parseSemVer(b);
  if (left === null || right === null) {
    return a === b ? 0 : a < b ? -1 : 1;
  }
  if (left.major !== right.major) return left.major < right.major ? -1 : 1;
  if (left.minor !== right.minor) return left.minor < right.minor ? -1 : 1;
  if (left.patch !== right.patch) return left.patch < right.patch ? -1 : 1;
  if (left.prerelease.length === 0 && right.prerelease.length === 0) return 0;
  if (left.prerelease.length === 0) return 1;
  if (right.prerelease.length === 0) return -1;
  const length = Math.max(left.prerelease.length, right.prerelease.length);
  for (let i = 0; i < length; i += 1) {
    const l = left.prerelease[i];
    const r = right.prerelease[i];
    if (l === undefined) return -1;
    if (r === undefined) return 1;
    const ln = /^\d+$/.test(l) ? Number(l) : null;
    const rn = /^\d+$/.test(r) ? Number(r) : null;
    if (ln !== null && rn !== null) {
      if (ln !== rn) return ln < rn ? -1 : 1;
    } else if (ln !== null) {
      return -1;
    } else if (rn !== null) {
      return 1;
    } else if (l !== r) {
      return l < r ? -1 : 1;
    }
  }
  return 0;
}

function compareParsed(a: ParsedSemVer, b: ParsedSemVer): number {
  if (a.major !== b.major) return a.major < b.major ? -1 : 1;
  if (a.minor !== b.minor) return a.minor < b.minor ? -1 : 1;
  if (a.patch !== b.patch) return a.patch < b.patch ? -1 : 1;
  if (a.prerelease.length === 0 && b.prerelease.length === 0) return 0;
  if (a.prerelease.length === 0) return 1;
  if (b.prerelease.length === 0) return -1;
  const length = Math.max(a.prerelease.length, b.prerelease.length);
  for (let i = 0; i < length; i += 1) {
    const l = a.prerelease[i];
    const r = b.prerelease[i];
    if (l === undefined) return -1;
    if (r === undefined) return 1;
    const ln = /^\d+$/.test(l) ? Number(l) : null;
    const rn = /^\d+$/.test(r) ? Number(r) : null;
    if (ln !== null && rn !== null) {
      if (ln !== rn) return ln < rn ? -1 : 1;
    } else if (ln !== null) {
      return -1;
    } else if (rn !== null) {
      return 1;
    } else if (l !== r) {
      return l < r ? -1 : 1;
    }
  }
  return 0;
}

function satisfiesComparator(version: ParsedSemVer, token: string): boolean {
  const match = /^(>=|<=|>|<|=|\^|~)?\s*(.+)$/.exec(token.trim());
  if (match === null) return false;
  const op = match[1] ?? '=';
  const targetText = match[2] ?? '';
  const target = parseSemVer(targetText);
  if (target === null) return false;
  if (op === '^') {
    // ^1.2.0 → <2.0.0；^0.2.0 → <0.3.0；^0.0.3 → <0.0.4。
    const upper: ParsedSemVer =
      target.major > 0
        ? { major: target.major + 1, minor: 0, patch: 0, prerelease: [] }
        : target.minor > 0
          ? { major: 0, minor: target.minor + 1, patch: 0, prerelease: [] }
          : { major: 0, minor: 0, patch: target.patch + 1, prerelease: [] };
    return compareParsed(version, target) >= 0 && compareParsed(version, upper) < 0;
  }
  if (op === '~') {
    const upper: ParsedSemVer = {
      major: target.major,
      minor: target.minor + 1,
      patch: 0,
      prerelease: [],
    };
    return compareParsed(version, target) >= 0 && compareParsed(version, upper) < 0;
  }
  const cmp = compareParsed(version, target);
  switch (op) {
    case '>=':
      return cmp >= 0;
    case '<=':
      return cmp <= 0;
    case '>':
      return cmp > 0;
    case '<':
      return cmp < 0;
    default:
      return cmp === 0;
  }
}

/** 支持 `>=x.y.z <a.b.c` 空格 AND 与 `||` OR、`^`、`~`；非法范围返回 false。 */
export function satisfiesSemVerRange(version: string, range: string): boolean {
  if (parseSemVer(version) === null) return false;
  const alternatives = range
    .split('||')
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  if (alternatives.length === 0) return false;
  return alternatives.some((alternative) => {
    const tokens = alternative.split(/\s+/).filter((token) => token.length > 0);
    if (tokens.length === 0) return false;
    return tokens.every((token) => satisfiesComparator(parseSemVer(version) as ParsedSemVer, token));
  });
}

/** 相对路径安全检查：禁止绝对路径 / 盘符 / UNC / 反斜杠 / 空段 / `.` / `..`。 */
export function isSafeRelativePluginPath(value: string): boolean {
  if (value.length === 0 || value.length > 200) return false;
  if (value.startsWith('/') || value.startsWith('\\') || value.includes('\\')) return false;
  if (/^[A-Za-z]:/.test(value) || value.startsWith('//')) return false;
  const segments = value.split('/');
  return segments.every((segment) => segment.length > 0 && segment !== '.' && segment !== '..' && !segment.includes(':'));
}

export function isSafePluginEntryPath(value: string): boolean {
  return isSafeRelativePluginPath(value) && /\.(cjs|js|mjs)$/.test(value);
}

export function isSafePluginSkillPath(value: string): boolean {
  return isSafeRelativePluginPath(value) && value.endsWith('.md');
}

export function isReservedPluginId(id: string): boolean {
  return PLUGIN_RESERVED_ID_PREFIXES.some((prefix) => id.startsWith(prefix));
}

const reportTargetSchema = z.enum(['storyboard', 'script', 'project']);
const reportRuleSchema = z.enum(['storyboard-scene-overview', 'script-scene-list', 'shot-completeness']);

const manifestSchema = z.strictObject({
  schemaVersion: z.number().int(),
  apiVersion: z.number().int(),
  id: z.string().min(1).max(64).regex(PLUGIN_ID_PATTERN, '插件 id 不合法'),
  name: z.string().min(1).max(80),
  version: z.string().min(5).max(40),
  engines: z.strictObject({ paperStudio: z.string().min(1).max(120) }),
  description: z.string().max(500).optional().default(''),
  author: z.string().min(1).max(80),
  license: z.string().max(80).optional(),
  permissions: z.array(z.enum(PLUGIN_PERMISSION_NAMES)).max(8).optional().default([]),
  contributes: z
    .strictObject({
      reports: z
        .array(
          z.strictObject({
            id: z.string().min(1).max(48).regex(CONTRIBUTION_ID_RE, '报告 id 不合法'),
            title: z.string().min(1).max(80),
            target: reportTargetSchema,
            description: z.string().max(300).optional().default(''),
            rule: reportRuleSchema.optional(),
            entry: z.string().max(64).regex(METHOD_RE, '报告方法名不合法').optional(),
          }),
        )
        .optional()
        .default([]),
      skills: z
        .array(
          z.strictObject({
            id: z.string().min(1).max(48).regex(CONTRIBUTION_ID_RE, '技能 id 不合法'),
            title: z.string().min(1).max(80),
            description: z.string().max(300).optional().default(''),
            path: z.string().min(1).max(200),
          }),
        )
        .optional()
        .default([]),
      tools: z
        .array(
          z.strictObject({
            name: z.string().min(1).max(48).regex(PLUGIN_TOOL_NAME_PATTERN, '工具名不合法'),
            title: z.string().min(1).max(80),
            description: z.string().min(1).max(500),
            risk: z.string().min(1).max(20),
            inputSchema: z.record(z.string(), z.unknown()),
            entry: z.string().min(1).max(64).regex(METHOD_RE, '工具方法名不合法'),
          }),
        )
        .optional()
        .default([]),
      importers: z.array(z.unknown()).optional().default([]),
      exporters: z.array(z.unknown()).optional().default([]),
      checks: z.array(z.unknown()).optional().default([]),
    })
    .optional()
    .default({ reports: [], skills: [], tools: [], importers: [], exporters: [], checks: [] }),
  entry: z.string().min(1).max(200).optional(),
});

export function validatePluginManifest(
  raw: unknown,
  options: ManifestValidationOptions = {},
): ManifestValidationResult {
  const parsed = manifestSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const where = issue?.path.length ? `${issue.path.join('.')}: ` : '';
    return {
      ok: false,
      code: 'PLUGIN_MANIFEST_INVALID',
      message: `插件清单不合法：${where}${issue?.message ?? '格式错误'}`,
    };
  }
  const data = parsed.data;

  if (data.schemaVersion !== PLUGIN_SCHEMA_VERSION) {
    return {
      ok: false,
      code: 'PLUGIN_INCOMPATIBLE',
      message: `插件清单 schemaVersion ${data.schemaVersion} 不受支持（需要 ${PLUGIN_SCHEMA_VERSION}）`,
    };
  }
  if (data.apiVersion !== PLUGIN_API_VERSION) {
    return {
      ok: false,
      code: 'PLUGIN_INCOMPATIBLE',
      message: `插件 API 版本 ${data.apiVersion} 不受支持（需要 ${PLUGIN_API_VERSION}）`,
    };
  }
  if (parseSemVer(data.version) === null) {
    return { ok: false, code: 'PLUGIN_MANIFEST_INVALID', message: '插件版本必须符合 SemVer（如 1.0.0）' };
  }
  if (!options.allowReservedId && isReservedPluginId(data.id)) {
    return {
      ok: false,
      code: 'PLUGIN_ALREADY_INSTALLED',
      message: '插件 id 使用了官方保留前缀（builtin. / paper.）',
    };
  }
  const appVersion = options.appVersion ?? DEFAULT_APP_VERSION;
  if (parseSemVer(appVersion) === null || !satisfiesSemVerRange(appVersion, data.engines.paperStudio)) {
    return {
      ok: false,
      code: 'PLUGIN_INCOMPATIBLE',
      message: `插件与当前应用版本不兼容（要求 ${data.engines.paperStudio}，当前 ${appVersion}）`,
    };
  }

  const forbidden = data.permissions.filter((permission) => permission !== 'project:read');
  if (forbidden.length > 0) {
    return {
      ok: false,
      code: 'PLUGIN_PERMISSION_DENIED',
      message: `首版不支持插件权限：${forbidden.join(', ')}`,
    };
  }

  const contributes = data.contributes;
  if (contributes.importers.length > 0 || contributes.exporters.length > 0 || contributes.checks.length > 0) {
    return {
      ok: false,
      code: 'PLUGIN_INCOMPATIBLE',
      message: '首版不支持导入/导出/检查贡献点',
    };
  }

  let entry: string | null = null;
  if (data.entry !== undefined) {
    if (!isSafePluginEntryPath(data.entry)) {
      return {
        ok: false,
        code: 'PLUGIN_MANIFEST_INVALID',
        message: '插件入口必须包内相对路径且为 .js/.cjs/.mjs 文件',
      };
    }
    entry = data.entry;
  }
  const kind: 'declarative' | 'process' = entry === null ? 'declarative' : 'process';

  for (const tool of contributes.tools) {
    if (tool.risk !== 'read') {
      return {
        ok: false,
        code: 'PLUGIN_PERMISSION_DENIED',
        message: `首版插件工具只允许只读风险（${tool.name}: ${tool.risk}）`,
      };
    }
    const schemaType = tool.inputSchema.type;
    if (schemaType !== 'object') {
      return {
        ok: false,
        code: 'PLUGIN_MANIFEST_INVALID',
        message: `工具 ${tool.name} 的 inputSchema 必须是 JSON Schema object`,
      };
    }
  }
  if (contributes.tools.length > 0 && kind === 'declarative') {
    return {
      ok: false,
      code: 'PLUGIN_INCOMPATIBLE',
      message: '声明式插件不能声明工具贡献（需要进程入口 entry）',
    };
  }
  if (contributes.tools.length > 0 && data.permissions.length === 0) {
    return {
      ok: false,
      code: 'PLUGIN_PERMISSION_DENIED',
      message: '声明只读工具的进程插件必须声明 project:read 权限',
    };
  }

  const reportIds = new Set<string>();
  const reports: PluginManifestReport[] = [];
  for (const report of contributes.reports) {
    if (reportIds.has(report.id)) {
      return { ok: false, code: 'PLUGIN_MANIFEST_INVALID', message: `报告 id 重复：${report.id}` };
    }
    reportIds.add(report.id);
    if (kind === 'declarative') {
      if (report.rule === undefined) {
        return {
          ok: false,
          code: 'PLUGIN_MANIFEST_INVALID',
          message: `声明式报告 ${report.id} 必须声明 rule`,
        };
      }
      if (report.entry !== undefined) {
        return {
          ok: false,
          code: 'PLUGIN_MANIFEST_INVALID',
          message: `声明式报告 ${report.id} 不能声明 entry`,
        };
      }
      reports.push({
        id: report.id,
        title: report.title,
        target: report.target,
        description: report.description,
        rule: report.rule,
        entry: null,
      });
    } else {
      if (report.rule !== undefined) {
        return {
          ok: false,
          code: 'PLUGIN_MANIFEST_INVALID',
          message: `进程报告 ${report.id} 不能声明 rule`,
        };
      }
      reports.push({
        id: report.id,
        title: report.title,
        target: report.target,
        description: report.description,
        rule: null,
        entry: report.entry ?? report.id,
      });
    }
  }

  const skillIds = new Set<string>();
  const skills: PluginManifestSkill[] = [];
  for (const skill of contributes.skills) {
    if (skillIds.has(skill.id)) {
      return { ok: false, code: 'PLUGIN_MANIFEST_INVALID', message: `技能 id 重复：${skill.id}` };
    }
    skillIds.add(skill.id);
    if (!isSafePluginSkillPath(skill.path)) {
      return {
        ok: false,
        code: 'PLUGIN_MANIFEST_INVALID',
        message: `技能 ${skill.id} 的 path 必须是包内相对 .md 路径`,
      };
    }
    skills.push({
      id: skill.id,
      title: skill.title,
      description: skill.description,
      path: skill.path,
    });
  }

  const toolNames = new Set<string>();
  const tools: PluginManifestTool[] = [];
  for (const tool of contributes.tools) {
    if (toolNames.has(tool.name)) {
      return { ok: false, code: 'PLUGIN_MANIFEST_INVALID', message: `工具名重复：${tool.name}` };
    }
    toolNames.add(tool.name);
    tools.push({
      name: tool.name,
      title: tool.title,
      description: tool.description,
      risk: 'read',
      inputSchema: tool.inputSchema,
      entry: tool.entry,
    });
  }

  return {
    ok: true,
    manifest: {
      schemaVersion: 1,
      id: data.id,
      name: data.name,
      version: data.version,
      apiVersion: 1,
      engines: { paperStudio: data.engines.paperStudio },
      description: data.description,
      author: data.author,
      license: data.license ?? null,
      permissions: data.permissions as readonly PluginPermission[],
      contributes: { reports, skills, tools },
      entry,
      kind,
    },
  };
}

export function toPublicManifest(manifest: PluginManifest): PluginManifestPublic {
  return {
    schemaVersion: 1,
    id: manifest.id,
    name: manifest.name,
    version: manifest.version,
    apiVersion: 1,
    engines: { paperStudio: manifest.engines.paperStudio },
    description: manifest.description,
    author: manifest.author,
    license: manifest.license,
    permissions: manifest.permissions,
    contributes: {
      reports: manifest.contributes.reports.map((report) => ({
        id: report.id,
        title: report.title,
        target: report.target,
        description: report.description,
      })),
      skills: manifest.contributes.skills.map((skill) => ({
        id: skill.id,
        title: skill.title,
        description: skill.description,
      })),
      tools: manifest.contributes.tools.map((tool) => ({
        name: tool.name,
        title: tool.title,
        description: tool.description,
        risk: 'read',
        inputSchema: tool.inputSchema,
      })),
    },
    entry: manifest.entry,
    kind: manifest.kind,
  };
}