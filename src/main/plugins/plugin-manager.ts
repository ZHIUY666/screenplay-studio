import { randomBytes } from 'node:crypto';
import { cp, lstat, mkdir, readFile, rm, rename } from 'node:fs/promises';
import { join } from 'node:path';
import type { Logger } from '@application/ports/logger';
import { TOOLS } from '@application/project-workspace/tool-catalog';
import {
  createPluginError,
} from '@application/plugins/plugin-errors';
import type {
  PluginManagerInstallInput,
  PluginManagerPickInput,
  PluginManagerPort,
  PluginManagerRollbackInput,
  PluginManagerSetEnabledInput,
  PluginManagerUninstallInput,
  PluginRuntimeRecord,
} from '@application/plugins/plugin-contracts';
import {
  compareSemVer,
  toPublicManifest,
  validatePluginManifest,
  type PluginManifest,
} from '@core/plugins/manifest';
import type { ErrorCode } from '@shared/errors';
import {
  PLUGIN_KILL_SWITCH_ENV,
  type PluginConfigPatch,
  type PluginInstallPreview,
  type PluginListResult,
  type PluginPermission,
  type PluginStatus,
  type PluginSummary,
} from '@shared/plugins';
import {
  installDir,
  pluginDataDir,
  pluginVersionsDir,
  stagingDir,
  stagingRoot,
  stateFilePath,
} from './plugin-paths';
import {
  readPluginState,
  writePluginState,
  type PluginStateFile,
  type StoredLocalPlugin,
} from './plugin-state-store';
import { readAndStagePackage, resolveInside, type StagedPackage } from './package-reader';
import { createBuiltinPlugins, type BuiltinPluginDefinition } from './builtin-plugins';

/**
 * 插件管理器（B 归属）：包安全校验/暂存/安装、状态存储、内置插件、
 * 启用/停用/卸载/回滚/升级/扩权确认，实现 PluginManagerPort。
 * 只读写 userDataDir；不触碰项目目录；日志不记录路径、正文与密钥。
 */

const E2E_PICK_ENV = 'SCREENPLAY_E2E_PICK_PLUGIN';
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{8,100}$/;
const RUNTIME_FAILURE_THRESHOLD = 3;
const SKILL_MAX_BYTES = 256 * 1024;

export interface PluginManagerOptions {
  readonly userDataDir: string;
  readonly appVersion: string;
  readonly logger: Logger;
  readonly now?: () => number;
  readonly newId?: () => string;
  readonly killSwitch?: boolean;
  readonly choosePackagePath?: (kind: 'zip' | 'folder', traceId: string) => Promise<string | null>;
}

interface StagedEntry {
  readonly staged: StagedPackage;
  readonly action: 'install' | 'upgrade' | 'downgrade';
  readonly existing: StoredLocalPlugin | null;
}

interface LoadedLocal {
  readonly manifest: PluginManifest | null;
  readonly errorCode: ErrorCode | null;
}

export interface PluginManager extends PluginManagerPort {
  readonly dispose: () => Promise<void>;
}

function defaultToken(): string {
  return randomBytes(16).toString('base64url');
}

function emptyContributes(): PluginSummary['contributes'] {
  return { reports: [], skills: [], tools: [] };
}

function fallbackManifest(record: StoredLocalPlugin): PluginManifest {
  return {
    schemaVersion: 1,
    id: record.id,
    name: record.id,
    version: record.version,
    apiVersion: 1,
    engines: { paperStudio: '*' },
    description: '',
    author: '',
    license: null,
    permissions: [],
    contributes: { reports: [], skills: [], tools: [] },
    entry: null,
    kind: 'declarative',
  };
}

export function createPluginManager(options: PluginManagerOptions): PluginManager {
  const now = options.now ?? (() => Date.now());
  const newId = options.newId ?? defaultToken;
  const killSwitch =
    options.killSwitch ?? process.env[PLUGIN_KILL_SWITCH_ENV] === '1';
  const builtins: readonly BuiltinPluginDefinition[] = createBuiltinPlugins();
  const builtinIds = new Set(builtins.map((def) => def.manifest.id));

  let state: PluginStateFile | null = null;
  const staged = new Map<string, StagedEntry>();
  const failureCounts = new Map<string, number>();
  const manifestCache = new Map<string, LoadedLocal>();

  function getState(): PluginStateFile {
    if (state === null) {
      throw createPluginError('PLUGIN_IO_FAILED', '插件状态尚未加载。', 'plugin-manager');
    }
    return state;
  }

  async function loadState(): Promise<PluginStateFile> {
    if (state === null) {
      state = await readPluginState(stateFilePath(options.userDataDir));
    }
    return state;
  }

  async function saveState(): Promise<void> {
    if (state === null) throw createPluginError('PLUGIN_IO_FAILED', '插件状态尚未加载。', 'plugin-manager');
    await writePluginState(stateFilePath(options.userDataDir), state);
  }

  function emitLog(
    level: 'info' | 'warn' | 'error',
    event: string,
    fields: {
      readonly traceId: string;
      readonly pluginId?: string;
      readonly pluginVersion?: string;
      readonly errorCode?: ErrorCode;
    },
  ): void {
    options.logger.log({
      level,
      event,
      traceId: fields.traceId,
      ...(fields.pluginId !== undefined ? { pluginId: fields.pluginId } : {}),
      ...(fields.pluginVersion !== undefined ? { pluginVersion: fields.pluginVersion } : {}),
      ...(fields.errorCode !== undefined ? { errorCode: fields.errorCode } : {}),
    });
  }

  function disabled(traceId: string, message: string): never {
    throw createPluginError('PLUGIN_DISABLED', message, traceId);
  }

  async function assertOperational(traceId: string): Promise<void> {
    if (killSwitch) disabled(traceId, '插件功能已被总开关停用，请在设置中重新启用。');
    const current = await loadState();
    if (!current.enabled) disabled(traceId, '插件功能总开关已关闭，请先在设置中开启。');
  }

  async function loadLocalManifest(record: StoredLocalPlugin): Promise<LoadedLocal> {
    const cached = manifestCache.get(record.id);
    if (cached !== undefined) return cached;

    const dir = installDir(options.userDataDir, record.id, record.version);
    let bytes: Buffer;
    try {
      bytes = await readFile(join(dir, 'plugin.json'));
    } catch {
      const result: LoadedLocal = { manifest: null, errorCode: 'PLUGIN_IO_FAILED' };
      manifestCache.set(record.id, result);
      return result;
    }
    let raw: unknown;
    try {
      raw = JSON.parse(bytes.toString('utf8')) as unknown;
    } catch {
      const result: LoadedLocal = { manifest: null, errorCode: 'PLUGIN_MANIFEST_INVALID' };
      manifestCache.set(record.id, result);
      return result;
    }
    const validation = validatePluginManifest(raw, { appVersion: options.appVersion });
    if (!validation.ok) {
      const result: LoadedLocal = { manifest: null, errorCode: validation.code };
      manifestCache.set(record.id, result);
      return result;
    }
    const result: LoadedLocal = { manifest: validation.manifest, errorCode: null };
    manifestCache.set(record.id, result);
    return result;
  }

  function coreToolNames(): Set<string> {
    const names = new Set<string>(TOOLS.map((tool) => tool.name));
    for (const def of builtins) {
      for (const tool of def.manifest.contributes.tools) names.add(tool.name);
    }
    return names;
  }

  async function checkToolNameUniqueness(
    manifest: PluginManifest,
    exceptPluginId: string | null,
    traceId: string,
  ): Promise<void> {
    const taken = coreToolNames();
    for (const record of getState().plugins) {
      if (record.id === exceptPluginId) continue;
      const loaded = await loadLocalManifest(record);
      if (loaded.manifest === null) continue;
      for (const tool of loaded.manifest.contributes.tools) taken.add(tool.name);
    }
    for (const tool of manifest.contributes.tools) {
      if (taken.has(tool.name)) {
        throw createPluginError(
          'PLUGIN_ALREADY_INSTALLED',
          `工具名 ${tool.name} 已被其他内置或已安装插件占用。`,
          traceId,
        );
      }
    }
  }

  async function readAuthor(dir: string): Promise<string | null> {
    try {
      const bytes = await readFile(join(dir, 'plugin.json'));
      const raw = JSON.parse(bytes.toString('utf8')) as { author?: unknown };
      return typeof raw.author === 'string' ? raw.author : null;
    } catch {
      return null;
    }
  }

  function builtinSummary(def: BuiltinPluginDefinition, effectiveEnabled: boolean): PluginSummary {
    const pub = toPublicManifest(def.manifest);
    return {
      id: def.manifest.id,
      name: def.manifest.name,
      version: def.manifest.version,
      apiVersion: 1,
      description: def.manifest.description,
      author: def.manifest.author,
      license: def.manifest.license,
      source: 'builtin',
      tier: 'builtin',
      builtin: true,
      enabled: effectiveEnabled,
      canDisable: true,
      canUninstall: false,
      canRollback: false,
      previousVersion: null,
      status: effectiveEnabled ? 'enabled' : 'disabled',
      errorCode: null,
      permissions: def.manifest.permissions,
      pendingPermissions: [],
      contributes: pub.contributes,
      installedAtMs: null,
      updatedAtMs: null,
    };
  }

  async function localSummary(record: StoredLocalPlugin, systemOn: boolean): Promise<PluginSummary> {
    const loaded = await loadLocalManifest(record);
    const effectiveEnabled = systemOn && record.enabled;
    let status: PluginStatus;
    const errorCode: ErrorCode | null = loaded.errorCode;
    if (loaded.manifest === null) {
      status = errorCode === 'PLUGIN_INCOMPATIBLE' ? 'incompatible' : 'error';
    } else if (record.errorCode !== null) {
      status = 'error';
    } else if (record.pendingPermissions.length > 0) {
      status = 'pending_confirmation';
    } else {
      status = record.enabled ? 'enabled' : 'disabled';
    }

    const manifest = loaded.manifest;
    const pub = manifest === null ? null : toPublicManifest(manifest);
    return {
      id: record.id,
      name: manifest?.name ?? record.id,
      version: record.version,
      apiVersion: 1,
      description: manifest?.description ?? '',
      author: manifest?.author ?? '',
      license: manifest?.license ?? null,
      source: 'local',
      tier: manifest?.kind === 'process' ? 'process' : 'declarative',
      builtin: false,
      enabled: effectiveEnabled,
      canDisable: true,
      canUninstall: true,
      canRollback: record.previousVersion !== null,
      previousVersion: record.previousVersion,
      status,
      errorCode,
      permissions: manifest?.permissions ?? [],
      pendingPermissions: record.pendingPermissions,
      contributes: pub?.contributes ?? emptyContributes(),
      installedAtMs: record.installedAtMs,
      updatedAtMs: record.updatedAtMs,
    };
  }

  async function list(): Promise<PluginListResult> {
    const current = await loadState();
    const systemOn = current.enabled && !killSwitch;
    const disabledBuiltins = new Set(current.builtinDisabled);
    const builtinSummaries = builtins.map((def) =>
      builtinSummary(def, systemOn && !disabledBuiltins.has(def.manifest.id)),
    );
    const localSummaries = await Promise.all(
      current.plugins.map((record) => localSummary(record, systemOn)),
    );
    return {
      systemEnabled: systemOn,
      killSwitch,
      plugins: [...builtinSummaries, ...localSummaries],
    };
  }

  async function updateConfig(patch: PluginConfigPatch, traceId: string): Promise<PluginListResult> {
    if (killSwitch) disabled(traceId, '插件功能已被总开关停用。');
    const current = await loadState();
    current.enabled = patch.enabled;
    await saveState();
    return list();
  }

  async function resolvePackagePath(kind: 'zip' | 'folder', traceId: string): Promise<string | null> {
    const envPath = process.env[E2E_PICK_ENV];
    if (envPath !== undefined && envPath.length > 0) return envPath;
    if (options.choosePackagePath === undefined) return null;
    return options.choosePackagePath(kind, traceId);
  }

  async function detectKind(sourcePath: string): Promise<'zip' | 'folder'> {
    const stat = await lstat(sourcePath);
    if (stat.isSymbolicLink()) {
      throw createPluginError('PLUGIN_PACKAGE_UNSAFE', '所选插件来源是符号链接，已拒绝。', 'plugin-pick');
    }
    return stat.isDirectory() ? 'folder' : 'zip';
  }

  async function pickPackage(input: PluginManagerPickInput): Promise<PluginInstallPreview | null> {
    await assertOperational(input.traceId);
    const sourcePath = await resolvePackagePath(input.kind, input.traceId);
    if (sourcePath === null) return null;

    // 清理遗留暂存。
    await rm(stagingRoot(options.userDataDir), { recursive: true, force: true }).catch(() => undefined);

    const kind = await detectKind(sourcePath);
    let token = newId();
    if (!TOKEN_PATTERN.test(token)) token = defaultToken();
    const targetStaging = stagingDir(options.userDataDir, token);

    let stagedResult: StagedPackage;
    try {
      stagedResult = await readAndStagePackage({
        sourcePath,
        kind,
        appVersion: options.appVersion,
        traceId: input.traceId,
        stagingDir: targetStaging,
      });
    } catch (error) {
      await rm(targetStaging, { recursive: true, force: true }).catch(() => undefined);
      throw error;
    }

    const manifest = stagedResult.manifest;
    const current = getState();
    const existing = current.plugins.find((record) => record.id === manifest.id) ?? null;

    if (builtinIds.has(manifest.id)) {
      await rm(targetStaging, { recursive: true, force: true }).catch(() => undefined);
      throw createPluginError('PLUGIN_ALREADY_INSTALLED', '插件 id 与官方内置插件冲突。', input.traceId);
    }

    if (existing !== null) {
      const oldAuthor = await readAuthor(installDir(options.userDataDir, existing.id, existing.version));
      if (oldAuthor !== null && oldAuthor !== manifest.author) {
        await rm(targetStaging, { recursive: true, force: true }).catch(() => undefined);
        throw createPluginError(
          'PLUGIN_ALREADY_INSTALLED',
          '同名插件作者不一致，如需替换请先卸载旧插件。',
          input.traceId,
        );
      }
      if (existing.version === manifest.version) {
        await rm(targetStaging, { recursive: true, force: true }).catch(() => undefined);
        throw createPluginError('PLUGIN_ALREADY_INSTALLED', '相同版本已安装，无需重复安装。', input.traceId);
      }
    }

    await checkToolNameUniqueness(manifest, existing?.id ?? null, input.traceId);

    const oldLoaded = existing === null ? null : await loadLocalManifest(existing);
    const oldPermissions: readonly PluginPermission[] = oldLoaded?.manifest?.permissions ?? [];
    const addedPermissions = manifest.permissions.filter(
      (perm) => !oldPermissions.includes(perm),
    );
    const removedPermissions = oldPermissions.filter((perm) => !manifest.permissions.includes(perm));
    const action: StagedEntry['action'] =
      existing === null
        ? 'install'
        : compareSemVer(manifest.version, existing.version) > 0
          ? 'upgrade'
          : 'downgrade';
    const requiresConfirmation =
      addedPermissions.length > 0 || (action === 'install' && manifest.permissions.length > 0);

    staged.set(token, { staged: stagedResult, action, existing });

    return {
      installToken: token,
      action,
      manifest: toPublicManifest(manifest),
      currentVersion: existing?.version ?? null,
      addedPermissions,
      removedPermissions,
      requiresConfirmation,
      packageSizeBytes: stagedResult.packageSizeBytes,
      fileCount: stagedResult.fileCount,
      manifestSha256: stagedResult.manifestSha256,
    };
  }

  async function install(input: PluginManagerInstallInput): Promise<PluginSummary> {
    await assertOperational(input.traceId);
    const entry = staged.get(input.installToken);
    if (entry === undefined) {
      disabled(input.traceId, '暂存的插件包已失效，请重新选择插件包。');
    }
    const { staged: stagedResult, existing } = entry;
    const manifest = stagedResult.manifest;
    const current = getState();

    const oldLoaded = existing === null ? null : await loadLocalManifest(existing);
    const oldPermissions: readonly PluginPermission[] = oldLoaded?.manifest?.permissions ?? [];
    const addedPermissions = manifest.permissions.filter(
      (perm) => !oldPermissions.includes(perm),
    );

    if (existing === null && manifest.permissions.length > 0 && !input.confirmPermissions) {
      throw createPluginError(
        'PLUGIN_PERMISSION_DENIED',
        '插件申请了权限，请确认授权后再安装。',
        input.traceId,
      );
    }

    let enabled: boolean;
    let pendingPermissions: PluginPermission[] = [];
    if (existing === null) {
      enabled = true;
    } else if (addedPermissions.length > 0 && !input.confirmPermissions) {
      enabled = false;
      pendingPermissions = addedPermissions;
    } else {
      enabled = existing.enabled;
    }

    const finalDir = installDir(options.userDataDir, manifest.id, manifest.version);
    await mkdir(pluginVersionsDir(options.userDataDir, manifest.id), { recursive: true });
    try {
      await rename(stagedResult.stagingDir, finalDir);
    } catch {
      try {
        await cp(stagedResult.stagingDir, finalDir, { recursive: true });
        await rm(stagedResult.stagingDir, { recursive: true, force: true });
      } catch {
        await rm(finalDir, { recursive: true, force: true }).catch(() => undefined);
        throw createPluginError('PLUGIN_IO_FAILED', '插件副本安装失败，旧版本未被破坏。', input.traceId);
      }
    }

    const record: StoredLocalPlugin = {
      id: manifest.id,
      version: manifest.version,
      enabled,
      manifestSha256: stagedResult.manifestSha256,
      installedAtMs: existing?.installedAtMs ?? now(),
      updatedAtMs: now(),
      previousVersion: existing?.version ?? null,
      previousManifestSha256: existing?.manifestSha256 ?? null,
      pendingPermissions,
      errorCode: null,
    };
    current.plugins = [...current.plugins.filter((item) => item.id !== record.id), record];
    manifestCache.delete(record.id);
    await saveState();

    staged.delete(input.installToken);
    await rm(stagedResult.stagingDir, { recursive: true, force: true }).catch(() => undefined);

    emitLog('info', 'plugin.installed', {
      traceId: input.traceId,
      pluginId: manifest.id,
      pluginVersion: manifest.version,
    });

    return localSummary(record, current.enabled && !killSwitch);
  }

  async function setEnabled(input: PluginManagerSetEnabledInput): Promise<PluginSummary> {
    await assertOperational(input.traceId);
    const current = await loadState();

    if (builtinIds.has(input.pluginId)) {
      const disabledSet = new Set(current.builtinDisabled);
      if (input.enabled) disabledSet.delete(input.pluginId);
      else disabledSet.add(input.pluginId);
      current.builtinDisabled = [...disabledSet];
      await saveState();
      const def = builtins.find((item) => item.manifest.id === input.pluginId);
      if (def === undefined) disabled(input.traceId, '内置插件不存在。');
      emitLog('info', input.enabled ? 'plugin.enabled' : 'plugin.disabled', {
        traceId: input.traceId,
        pluginId: input.pluginId,
        pluginVersion: def.manifest.version,
      });
      return builtinSummary(def, input.enabled);
    }

    const record = current.plugins.find((item) => item.id === input.pluginId);
    if (record === undefined) disabled(input.traceId, '插件不存在或已卸载。');

    if (input.enabled) {
      const loaded = await loadLocalManifest(record);
      if (loaded.manifest === null) {
        throw createPluginError(
          'PLUGIN_INCOMPATIBLE',
          '插件清单与当前应用版本不兼容，未能启用。',
          input.traceId,
        );
      }
      await checkToolNameUniqueness(loaded.manifest, record.id, input.traceId);
      if (record.pendingPermissions.length > 0) {
        if (!input.confirmPermissions) {
          emitLog('warn', 'plugin.permission_denied', {
            traceId: input.traceId,
            pluginId: record.id,
            errorCode: 'PLUGIN_PERMISSION_DENIED',
          });
          throw createPluginError(
            'PLUGIN_PERMISSION_DENIED',
            '插件申请了新增权限，请确认授权后再启用。',
            input.traceId,
          );
        }
        record.pendingPermissions = [];
      }
    }

    record.enabled = input.enabled;
    record.errorCode = null;
    await saveState();
    manifestCache.delete(record.id);

    emitLog('info', input.enabled ? 'plugin.enabled' : 'plugin.disabled', {
      traceId: input.traceId,
      pluginId: record.id,
      pluginVersion: record.version,
    });
    return localSummary(record, current.enabled && !killSwitch);
  }

  async function uninstall(input: PluginManagerUninstallInput): Promise<void> {
    await assertOperational(input.traceId);
    const current = await loadState();

    if (builtinIds.has(input.pluginId)) {
      disabled(input.traceId, '内置插件不可卸载，可在需要时停用。');
    }
    const record = current.plugins.find((item) => item.id === input.pluginId);
    if (record === undefined) disabled(input.traceId, '插件不存在或已卸载。');

    await rm(pluginVersionsDir(options.userDataDir, record.id), { recursive: true, force: true });
    if (input.deleteData) {
      await rm(pluginDataDir(options.userDataDir, record.id), { recursive: true, force: true });
    }
    current.plugins = current.plugins.filter((item) => item.id !== record.id);
    manifestCache.delete(record.id);
    await saveState();

    emitLog('info', 'plugin.uninstalled', {
      traceId: input.traceId,
      pluginId: record.id,
      pluginVersion: record.version,
    });
  }

  async function rollback(input: PluginManagerRollbackInput): Promise<PluginSummary> {
    await assertOperational(input.traceId);
    const current = await loadState();
    const record = current.plugins.find((item) => item.id === input.pluginId);
    if (record === undefined) disabled(input.traceId, '插件不存在或已卸载。');
    if (record.previousVersion === null) disabled(input.traceId, '没有可回滚的旧版本。');

    const oldDir = installDir(options.userDataDir, record.id, record.previousVersion);
    let oldStat;
    try {
      oldStat = await lstat(oldDir);
    } catch {
      throw createPluginError('PLUGIN_INCOMPATIBLE', '旧版本副本已缺失，无法回滚。', input.traceId);
    }
    if (!oldStat.isDirectory()) {
      throw createPluginError('PLUGIN_INCOMPATIBLE', '旧版本副本已缺失，无法回滚。', input.traceId);
    }
    const oldLoaded = await loadLocalManifest({ ...record, version: record.previousVersion });
    if (oldLoaded.manifest === null) {
      throw createPluginError('PLUGIN_INCOMPATIBLE', '旧版本清单与当前应用不兼容，无法回滚。', input.traceId);
    }

    const newVersionDir = installDir(options.userDataDir, record.id, record.version);
    record.version = record.previousVersion;
    record.manifestSha256 = record.previousManifestSha256 ?? record.manifestSha256;
    record.previousVersion = null;
    record.previousManifestSha256 = null;
    record.pendingPermissions = [];
    record.errorCode = null;
    record.enabled = true;
    await rm(newVersionDir, { recursive: true, force: true });
    manifestCache.delete(record.id);
    await saveState();

    emitLog('info', 'plugin.enabled', {
      traceId: input.traceId,
      pluginId: record.id,
      pluginVersion: record.version,
    });
    return localSummary(record, current.enabled && !killSwitch);
  }

  async function getRuntimeRecords(): Promise<readonly PluginRuntimeRecord[]> {
    const current = await loadState();
    const disabledBuiltins = new Set(current.builtinDisabled);
    const builtinRecords: PluginRuntimeRecord[] = builtins.map((def) => ({
      summary: builtinSummary(def, !disabledBuiltins.has(def.manifest.id)),
      manifest: def.manifest,
      installDir: '',
      dataDir: pluginDataDir(options.userDataDir, def.manifest.id),
    }));
    const localRecords = await Promise.all(
      current.plugins.map(async (record): Promise<PluginRuntimeRecord> => {
        const loaded = await loadLocalManifest(record);
        const manifest = loaded.manifest ?? fallbackManifest(record);
        return {
          summary: await localSummary(record, true),
          manifest,
          installDir: installDir(options.userDataDir, record.id, record.version),
          dataDir: pluginDataDir(options.userDataDir, record.id),
        };
      }),
    );
    return [...builtinRecords, ...localRecords];
  }

  async function getRuntimeRecord(pluginId: string): Promise<PluginRuntimeRecord | null> {
    const records = await getRuntimeRecords();
    return records.find((record) => record.summary.id === pluginId) ?? null;
  }

  async function readSkillContent(record: PluginRuntimeRecord, skillId: string): Promise<string | null> {
    if (!record.summary.enabled) return null;
    const skill = record.manifest.contributes.skills.find((item) => item.id === skillId);
    if (skill === undefined) return null;

    const def = builtins.find((item) => item.manifest.id === record.summary.id);
    if (def !== undefined) {
      return def.skillContents[skill.path] ?? null;
    }
    if (record.installDir === '') return null;
    const target = resolveInside(record.installDir, skill.path);
    if (target === null) return null;
    try {
      const bytes = await readFile(target);
      if (bytes.length > SKILL_MAX_BYTES) return null;
      return bytes.toString('utf8');
    } catch {
      return null;
    }
  }

  async function reportRuntimeFailure(pluginId: string, code: string, traceId: string): Promise<void> {
    const count = (failureCounts.get(pluginId) ?? 0) + 1;
    failureCounts.set(pluginId, count);
    const current = await loadState();
    const record = current.plugins.find((item) => item.id === pluginId);
    if (record !== undefined && count >= RUNTIME_FAILURE_THRESHOLD) {
      record.enabled = false;
      record.errorCode = code as ErrorCode;
      await saveState();
      manifestCache.delete(pluginId);
      emitLog('warn', 'plugin.disabled', {
        traceId,
        pluginId,
        pluginVersion: record.version,
        errorCode: code as ErrorCode,
      });
    }
  }

  async function reportRuntimeSuccess(pluginId: string): Promise<void> {
    failureCounts.delete(pluginId);
  }

  async function dispose(): Promise<void> {
    staged.clear();
    failureCounts.clear();
    await rm(stagingRoot(options.userDataDir), { recursive: true, force: true }).catch(() => undefined);
  }

  return {
    list,
    updateConfig,
    pickPackage,
    install,
    setEnabled,
    uninstall,
    rollback,
    getRuntimeRecords,
    getRuntimeRecord,
    readSkillContent,
    reportRuntimeFailure,
    reportRuntimeSuccess,
    dispose,
  };
}
