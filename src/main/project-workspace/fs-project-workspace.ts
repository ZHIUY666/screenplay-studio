import { mkdir, open, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, join, resolve, sep } from 'node:path';
import { countScreenplayWords } from '@core/model/word-count';
import { parseScreenplay } from '@core/screenplay-format';
import { listSceneHeadings } from '@core/storyboard/scene-link';
import { parseStoryboard, type Storyboard } from '@core/storyboard';
import type { FileStamp } from '@shared/types';
import {
  BACKUP_DIR_NAME,
  EXPORTS_DIR_NAME,
  PROJECT_FILE_NAME,
  SCRIPTS_DIR_NAME,
  STORYBOARDS_DIR_NAME,
  STORYBOARD_ASSETS_DIR_NAME,
  STORYBOARD_AUTO_VERSION_FILE_NAME,
  STORYBOARD_BACKUP_PREFIX,
  STORYBOARD_BACKUP_SUBDIR,
} from '@shared/constants';
import { isSafeOpaqueId, isSafeScriptFileName } from '@shared/file-name';
import {
  redactErrorDetail,
  WorkspaceError,
  type ProjectMeta,
  type ProjectWorkspace,
  type ResolvedScript,
  type ScriptSummary,
  type StoryboardFile,
} from '@application/project-workspace';

function stampFromStat(info: { readonly mtimeMs: number; readonly size: number }): FileStamp {
  return { mtimeMs: Math.floor(info.mtimeMs), size: info.size };
}

function stampsEqual(a: FileStamp, b: FileStamp): boolean {
  return a.mtimeMs === b.mtimeMs && a.size === b.size;
}

/**
 * 绑定单个项目目录的文件访问实现（不依赖 Electron，供 MCP Server 与内置 Agent 共用）。
 * 所有路径都收敛在项目根内；fileName / scriptId 均经过安全校验；
 * 保存走 stamp 乐观锁 + 写前备份 + 同目录临时文件原子写，并同步刷新版本管理自动保存点。
 */
export class FileSystemProjectWorkspace implements ProjectWorkspace {
  readonly rootDir: string;
  readonly readOnly: boolean;
  private projectMeta!: ProjectMeta;

  constructor(rootDir: string, readOnly: boolean) {
    this.rootDir = resolve(rootDir);
    this.readOnly = readOnly;
  }

  /** 项目目录内安全拼接：结果必须仍位于根目录内，否则返回 null。 */
  private safeJoin(...parts: string[]): string | null {
    const target = resolve(this.rootDir, ...parts);
    return target === this.rootDir || target.startsWith(this.rootDir + sep) ? target : null;
  }

  /** 启动校验：目录存在、project.json 可解析为对象。 */
  async loadProject(): Promise<ProjectMeta> {
    const rootStat = await stat(this.rootDir).catch(() => null);
    if (rootStat === null || !rootStat.isDirectory()) {
      throw new WorkspaceError('NOT_FOUND', '项目目录不存在或不是目录');
    }
    const manifestPath = this.safeJoin(PROJECT_FILE_NAME);
    if (manifestPath === null) throw new WorkspaceError('INVALID_INPUT', '项目根路径越界');

    let raw: string;
    try {
      raw = await readFile(manifestPath, 'utf8');
    } catch {
      throw new WorkspaceError('NOT_FOUND', '项目缺少 project.json');
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw) as unknown;
    } catch {
      throw new WorkspaceError('INVALID_INPUT', 'project.json 不是合法 JSON');
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      throw new WorkspaceError('INVALID_INPUT', 'project.json 必须是 JSON 对象');
    }
    const record = parsed as Record<string, unknown>;
    this.projectMeta = {
      id: typeof record.id === 'string' ? record.id : '',
      name: typeof record.name === 'string' ? record.name : '',
      preset: typeof record.preset === 'string' ? record.preset : '',
      schemaVersion: typeof record.schemaVersion === 'number' ? record.schemaVersion : 0,
    };
    return this.projectMeta;
  }

  getProjectMeta(): ProjectMeta {
    return this.projectMeta;
  }

  /** 扫描 `scripts/*.screenplay`，构造索引；解析失败的条目保留在列表中但 parseOk:false。 */
  async listScripts(): Promise<ScriptSummary[]> {
    const scriptsDir = this.safeJoin(SCRIPTS_DIR_NAME);
    let entries: string[] = [];
    if (scriptsDir !== null) {
      entries = await readdir(scriptsDir).catch(() => []);
    }
    const summaries: ScriptSummary[] = [];
    for (const fileName of entries) {
      if (!isSafeScriptFileName(fileName)) continue;
      const fullPath = join(scriptsDir ?? '', fileName);
      let info: { readonly mtimeMs: number; readonly size: number } | null = null;
      let text = '';
      try {
        info = await stat(fullPath);
        text = await readFile(fullPath, 'utf8');
      } catch {
        continue;
      }
      const parsed = parseScreenplay(text);
      const storyboardExists = await this.storyboardExists(parsed.ok ? parsed.screenplay.id : null);
      if (parsed.ok) {
        summaries.push({
          fileName,
          scriptId: parsed.screenplay.id,
          title: parsed.screenplay.meta.title.trim() || basename(fileName, '.screenplay'),
          wordCount: countScreenplayWords(parsed.screenplay),
          sizeBytes: info.size,
          modifiedAtMs: Math.floor(info.mtimeMs),
          parseOk: true,
          sceneCount: listSceneHeadings(parsed.screenplay).length,
          storyboardExists,
        });
      } else {
        summaries.push({
          fileName,
          scriptId: null,
          title: basename(fileName, '.screenplay'),
          wordCount: 0,
          sizeBytes: info.size,
          modifiedAtMs: Math.floor(info.mtimeMs),
          parseOk: false,
          sceneCount: 0,
          storyboardExists,
        });
      }
    }
    summaries.sort((a, b) => (a.fileName < b.fileName ? -1 : a.fileName > b.fileName ? 1 : 0));
    return summaries;
  }

  /** 按 fileName 或 scriptId 二选一解析剧本；找不到 / 解析失败抛出对应业务错误。 */
  async resolveScriptRef(ref: {
    readonly fileName?: unknown;
    readonly scriptId?: unknown;
  }): Promise<ResolvedScript> {
    const hasFileName = ref.fileName !== undefined && ref.fileName !== null;
    const hasScriptId = ref.scriptId !== undefined && ref.scriptId !== null;
    if (hasFileName === hasScriptId) {
      throw new WorkspaceError('INVALID_INPUT', '必须提供 fileName 与 scriptId 二者之一');
    }

    let fileName: string | undefined;
    let scriptId: string | undefined;
    if (hasFileName) {
      if (typeof ref.fileName !== 'string' || !isSafeScriptFileName(ref.fileName)) {
        throw new WorkspaceError('INVALID_INPUT', 'fileName 不是合法剧本文件名');
      }
      fileName = ref.fileName;
    } else {
      if (typeof ref.scriptId !== 'string' || !isSafeOpaqueId(ref.scriptId)) {
        throw new WorkspaceError('INVALID_INPUT', 'scriptId 不是合法不透明 id');
      }
      scriptId = ref.scriptId;
    }

    const summaries = await this.listScripts();
    const entry = summaries.find((item) =>
      fileName !== undefined ? item.fileName === fileName : item.scriptId === scriptId,
    );
    if (entry === undefined) {
      throw new WorkspaceError('NOT_FOUND', '剧本不存在');
    }
    if (!entry.parseOk || entry.scriptId === null) {
      throw new WorkspaceError('NOT_FOUND', '剧本解析失败，不能用于分镜操作');
    }

    const fullPath = this.safeJoin(SCRIPTS_DIR_NAME, entry.fileName);
    if (fullPath === null) throw new WorkspaceError('INVALID_INPUT', '剧本路径越界');
    const text = await readFile(fullPath, 'utf8');
    const parsed = parseScreenplay(text);
    if (!parsed.ok) {
      throw new WorkspaceError('PARSE_FAILED', '剧本解析失败', parsed.diagnostics);
    }
    return {
      fileName: entry.fileName,
      scriptId: entry.scriptId,
      title: parsed.screenplay.meta.title.trim() || entry.fileName,
      text,
      screenplay: parsed.screenplay,
    };
  }

  /** 校验 scriptId 安全并返回分镜文件绝对路径。 */
  private storyboardPath(scriptId: string): string {
    if (!isSafeOpaqueId(scriptId)) {
      throw new WorkspaceError('INVALID_INPUT', 'scriptId 不是合法不透明 id');
    }
    const target = this.safeJoin(STORYBOARDS_DIR_NAME, `${scriptId}.storyboard`);
    if (target === null) throw new WorkspaceError('INVALID_INPUT', '分镜路径越界');
    return target;
  }

  /** 分镜是否存在（公开，供 project_info / list_storyboards 计数）。 */
  async storyboardExistsPublic(scriptId: string | null): Promise<boolean> {
    return this.storyboardExists(scriptId);
  }

  private async storyboardExists(scriptId: string | null): Promise<boolean> {
    if (scriptId === null || !isSafeOpaqueId(scriptId)) return false;
    const target = this.safeJoin(STORYBOARDS_DIR_NAME, `${scriptId}.storyboard`);
    if (target === null) return false;
    try {
      await stat(target);
      return true;
    } catch {
      return false;
    }
  }

  /** 读取剧本文件的版本戳（read_script 使用）；文件不存在抛 NOT_FOUND。 */
  async readScriptFile(fileName: string): Promise<{ readonly stamp: FileStamp }> {
    if (!isSafeScriptFileName(fileName)) throw new WorkspaceError('INVALID_INPUT', 'fileName 不合法');
    const fullPath = this.safeJoin(SCRIPTS_DIR_NAME, fileName);
    if (fullPath === null) throw new WorkspaceError('INVALID_INPUT', '剧本路径越界');
    try {
      const info = await stat(fullPath);
      return { stamp: stampFromStat(info) };
    } catch (error) {
      if ((error as { code?: string }).code === 'ENOENT')
        throw new WorkspaceError('NOT_FOUND', '剧本不存在');
      throw new WorkspaceError(
        'WRITE_FAILED',
        '读取剧本文件失败',
        redactErrorDetail((error as Error).message),
      );
    }
  }

  /** 读取分镜文件；文件不存在返回 `exists:false`；内容损坏返回 PARSE_FAILED。 */
  async readStoryboard(scriptId: string): Promise<StoryboardFile> {
    const target = this.storyboardPath(scriptId);
    let info: Awaited<ReturnType<typeof stat>> | null = null;
    try {
      info = await stat(target);
    } catch (error) {
      if ((error as { code?: string }).code === 'ENOENT') {
        return { exists: false, stamp: null, text: '', storyboard: null };
      }
      throw new WorkspaceError(
        'WRITE_FAILED',
        '读取分镜文件失败',
        redactErrorDetail((error as Error).message),
      );
    }
    const text = await readFile(target, 'utf8');
    const parsed = parseStoryboard(text);
    if (!parsed.ok) {
      throw new WorkspaceError('PARSE_FAILED', '分镜文件解析失败', parsed.diagnostics);
    }
    return { exists: true, stamp: stampFromStat(info), text, storyboard: parsed.storyboard };
  }

  /**
   * 原子写分镜文件。写入前重新读取当前文件做 stamp 冲突校验；
   * `createBackup` 时覆盖前把旧文件备份到 `.backup/<scriptId>/storyboards/`。
   * 每次真实保存后同步刷新版本管理的自动保存点 `autosave.storyboard`。
   */
  async saveStoryboard(
    scriptId: string,
    storyboard: Storyboard,
    expectedStamp: FileStamp | null,
    createBackup: boolean,
  ): Promise<{ readonly stamp: FileStamp }> {
    this.assertWritable();
    const target = this.storyboardPath(scriptId);
    await mkdir(join(this.rootDir, STORYBOARDS_DIR_NAME), { recursive: true });

    let existingStat: Awaited<ReturnType<typeof stat>> | null = null;
    let existingBytes: Buffer | null = null;
    try {
      existingStat = await stat(target);
      existingBytes = await readFile(target);
    } catch (error) {
      if ((error as { code?: string }).code !== 'ENOENT') {
        throw new WorkspaceError(
          'WRITE_FAILED',
          '读取分镜文件失败',
          redactErrorDetail((error as Error).message),
        );
      }
    }

    const conflict =
      existingStat === null
        ? expectedStamp !== null
        : expectedStamp === null || !stampsEqual(stampFromStat(existingStat), expectedStamp);
    if (conflict) {
      throw new WorkspaceError('CONFLICT', '分镜已被外部修改，stamp 不匹配', {
        currentStamp: existingStat === null ? null : stampFromStat(existingStat),
      });
    }

    if (createBackup && existingStat !== null && existingBytes !== null) {
      await this.backupExisting(scriptId, existingBytes);
    }

    const newText = JSON.stringify(storyboard, null, 2) + '\n';
    await atomicWrite(target, newText);
    // 与版本管理共享自动保存点；失败不影响主写入结果。
    const backupDir = this.safeJoin(BACKUP_DIR_NAME, scriptId, STORYBOARD_BACKUP_SUBDIR);
    if (backupDir !== null) {
      await mkdir(backupDir, { recursive: true }).catch(() => undefined);
      await atomicWrite(join(backupDir, STORYBOARD_AUTO_VERSION_FILE_NAME), newText).catch(
        () => undefined,
      );
    }
    const newStat = await stat(target);
    return { stamp: stampFromStat(newStat) };
  }

  /** 把旧分镜内容原子备份到 `.backup/<scriptId>/storyboards/`。 */
  private async backupExisting(scriptId: string, existingBytes: Buffer): Promise<void> {
    const backupDir = this.safeJoin(BACKUP_DIR_NAME, scriptId, STORYBOARD_BACKUP_SUBDIR);
    if (backupDir === null) throw new WorkspaceError('WRITE_FAILED', '备份目录越界');
    await mkdir(backupDir, { recursive: true });
    const stamp = new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '');
    let backupName = `${STORYBOARD_BACKUP_PREFIX}${stamp}.storyboard`;
    let counter = 1;
    while (true) {
      const candidate = join(backupDir, backupName);
      let exists = true;
      try {
        await stat(candidate);
      } catch {
        exists = false;
      }
      if (!exists) break;
      backupName = `${STORYBOARD_BACKUP_PREFIX}${stamp}-${counter}.storyboard`;
      counter += 1;
    }
    await atomicWrite(join(backupDir, backupName), existingBytes);
  }

  /** 导出文件到固定 `exports/` 目录；默认不覆盖，`overwrite:true` 才覆盖。 */
  async exportFile(
    sanitizedName: string,
    data: Buffer,
    overwrite: boolean,
  ): Promise<{ readonly relativePath: string; readonly bytes: number }> {
    this.assertWritable();
    const exportsDir = this.safeJoin(EXPORTS_DIR_NAME);
    if (exportsDir === null) throw new WorkspaceError('INVALID_INPUT', '导出目录越界');
    await mkdir(exportsDir, { recursive: true });
    const target = join(exportsDir, sanitizedName);
    if (resolve(target) !== resolve(exportsDir, sanitizedName)) {
      throw new WorkspaceError('INVALID_INPUT', '导出文件名越界');
    }
    let exists = false;
    try {
      await stat(target);
      exists = true;
    } catch {
      exists = false;
    }
    if (exists && !overwrite) {
      throw new WorkspaceError('FILE_EXISTS', '导出文件已存在', {
        relativePath: `exports/${sanitizedName}`,
      });
    }
    await atomicWrite(target, data);
    return { relativePath: `exports/${sanitizedName}`, bytes: data.length };
  }

  /** 只读模式下写操作统一抛 READ_ONLY。 */
  private assertWritable(): void {
    if (this.readOnly) {
      throw new WorkspaceError('READ_ONLY', '当前为只读模式，该操作不可用');
    }
  }

  /** 资产目录路径（预留；不主动复制图片资产）。 */
  assetsDir(scriptId: string): string | null {
    return this.safeJoin(STORYBOARDS_DIR_NAME, STORYBOARD_ASSETS_DIR_NAME, scriptId);
  }
}

/**
 * 同目录临时文件 → 写入 → fsync → rename 的原子写；
 * 任一步失败 best-effort 删除临时文件，不留下半成品。
 */
async function atomicWrite(targetPath: string, data: string | Buffer): Promise<void> {
  const dir = join(targetPath, '..');
  const base = basename(targetPath);
  const suffix = `${process.pid}.${Math.random().toString(16).slice(2, 10)}`;
  const tempPath = join(dir, `.${base}.${suffix}.tmp`);
  let handle: Awaited<ReturnType<typeof open>> | null = null;
  try {
    await writeFile(tempPath, data);
    handle = await open(tempPath, 'r+');
    await handle.sync();
    await handle.close();
    handle = null;
    await rename(tempPath, targetPath);
  } catch (error) {
    await handle?.close().catch(() => undefined);
    await rm(tempPath, { force: true }).catch(() => undefined);
    throw error instanceof WorkspaceError
      ? error
      : new WorkspaceError(
          'WRITE_FAILED',
          '写入文件失败',
          redactErrorDetail((error as Error).message),
        );
  }
}