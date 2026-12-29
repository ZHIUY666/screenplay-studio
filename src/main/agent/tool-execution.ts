import {
  WorkspaceError,
  type ProjectMeta,
  type ProjectWorkspace,
  type ResolvedScript,
  type StoryboardFile,
} from '@application/project-workspace';
import type { ToolDefinition } from '@application/project-workspace/tool-catalog';
import type { Storyboard } from '@core/storyboard';
import type { FileStamp } from '@shared/types';

function stampsEqual(a: FileStamp, b: FileStamp): boolean {
  return a.mtimeMs === b.mtimeMs && a.size === b.size;
}

type CapturedProposal =
  | {
      readonly kind: 'save';
      readonly scriptId: string;
      readonly storyboard: Storyboard;
      readonly expectedStamp: FileStamp | null;
      readonly createBackup: boolean;
    }
  | {
      readonly kind: 'export';
      readonly sanitizedName: string;
      readonly bytes: number;
      readonly overwrite: boolean;
    };

/**
 * 干跑工作区包装：处理器照常执行相同规则，但 `saveStoryboard` / `exportFile`
 * 不落盘，只捕获将写入的分镜/导出信息，用于生成结构化 Diff 与审批请求。
 * 同时按真实文件状态做 stamp 冲突校验：stamp 过期直接抛 CONFLICT，让模型重新读取。
 */
class DryRunWorkspace implements ProjectWorkspace {
  readonly rootDir: string;
  readonly readOnly = false;
  readonly captured: { current: CapturedProposal | null } = { current: null };
  private readonly pending = new Map<string, { storyboard: Storyboard; stamp: FileStamp }>();

  constructor(private readonly real: ProjectWorkspace) {
    this.rootDir = real.rootDir;
  }

  loadProject(): Promise<ProjectMeta> {
    return this.real.loadProject();
  }
  getProjectMeta(): ProjectMeta {
    return this.real.getProjectMeta();
  }
  listScripts() {
    return this.real.listScripts();
  }
  resolveScriptRef(ref: { readonly fileName?: unknown; readonly scriptId?: unknown }): Promise<ResolvedScript> {
    return this.real.resolveScriptRef(ref);
  }
  storyboardExistsPublic(scriptId: string | null): Promise<boolean> {
    return this.real.storyboardExistsPublic(scriptId);
  }
  readScriptFile(fileName: string): Promise<{ readonly stamp: FileStamp }> {
    return this.real.readScriptFile(fileName);
  }
  async readStoryboard(scriptId: string): Promise<StoryboardFile> {
    const pending = this.pending.get(scriptId);
    if (pending !== undefined) {
      return { exists: true, stamp: pending.stamp, text: '', storyboard: pending.storyboard };
    }
    return this.real.readStoryboard(scriptId);
  }
  async saveStoryboard(
    scriptId: string,
    storyboard: Storyboard,
    expectedStamp: FileStamp | null,
    createBackup: boolean,
  ): Promise<{ readonly stamp: FileStamp }> {
    const current = await this.real.readStoryboard(scriptId);
    const conflict = current.exists
      ? current.stamp === null || expectedStamp === null || !stampsEqual(current.stamp, expectedStamp)
      : expectedStamp !== null;
    if (conflict) {
      throw new WorkspaceError('CONFLICT', '分镜已被外部修改，stamp 不匹配', {
        currentStamp: current.exists ? current.stamp : null,
      });
    }
    this.captured.current = {
      kind: 'save',
      scriptId,
      storyboard,
      expectedStamp,
      createBackup,
    };
    const fakeStamp: FileStamp = {
      mtimeMs: Date.now(),
      size: JSON.stringify(storyboard).length,
    };
    this.pending.set(scriptId, { storyboard, stamp: fakeStamp });
    return { stamp: fakeStamp };
  }
  async exportFile(
    sanitizedName: string,
    data: Buffer,
    overwrite: boolean,
  ): Promise<{ readonly relativePath: string; readonly bytes: number }> {
    this.captured.current = { kind: 'export', sanitizedName, bytes: data.length, overwrite };
    return { relativePath: `exports/${sanitizedName}`, bytes: data.length };
  }
  assetsDir(scriptId: string): string | null {
    return this.real.assetsDir(scriptId);
  }
}

/** 真实写盘包装：强制写前备份已存在分镜（Agent 写入必须保留旧版本备份）。 */
class BackupOnSaveWorkspace implements ProjectWorkspace {
  readonly rootDir: string;
  readonly readOnly: boolean;
  constructor(private readonly real: ProjectWorkspace) {
    this.rootDir = real.rootDir;
    this.readOnly = real.readOnly;
  }
  loadProject(): Promise<ProjectMeta> {
    return this.real.loadProject();
  }
  getProjectMeta(): ProjectMeta {
    return this.real.getProjectMeta();
  }
  listScripts() {
    return this.real.listScripts();
  }
  resolveScriptRef(ref: { readonly fileName?: unknown; readonly scriptId?: unknown }): Promise<ResolvedScript> {
    return this.real.resolveScriptRef(ref);
  }
  storyboardExistsPublic(scriptId: string | null): Promise<boolean> {
    return this.real.storyboardExistsPublic(scriptId);
  }
  readScriptFile(fileName: string): Promise<{ readonly stamp: FileStamp }> {
    return this.real.readScriptFile(fileName);
  }
  readStoryboard(scriptId: string): Promise<StoryboardFile> {
    return this.real.readStoryboard(scriptId);
  }
  saveStoryboard(
    scriptId: string,
    storyboard: Storyboard,
    expectedStamp: FileStamp | null,
    _createBackup: boolean,
  ): Promise<{ readonly stamp: FileStamp }> {
    return this.real.saveStoryboard(scriptId, storyboard, expectedStamp, true);
  }
  exportFile(
    sanitizedName: string,
    data: Buffer,
    overwrite: boolean,
  ): Promise<{ readonly relativePath: string; readonly bytes: number }> {
    return this.real.exportFile(sanitizedName, data, overwrite);
  }
  assetsDir(scriptId: string): string | null {
    return this.real.assetsDir(scriptId);
  }
}

export interface PreparedToolProposal {
  readonly targetScriptId: string;
  readonly scriptFileName: string | null;
  readonly currentStamp: FileStamp | null;
  readonly beforeStoryboard: Storyboard | null;
  readonly saveProposal: Extract<CapturedProposal, { kind: 'save' }> | null;
  readonly exportProposal: Extract<CapturedProposal, { kind: 'export' }> | null;
  readonly dryRunResult: unknown;
}

/**
 * 干跑写工具：生成精确的将写分镜（与真正执行同一处理器规则），绝不落盘。
 * 失败（stamp 冲突/解析失败/参数业务校验）以 WorkspaceError 抛出，由调用方回填模型。
 */
export async function prepareToolProposal(input: {
  readonly workspace: ProjectWorkspace;
  readonly tool: ToolDefinition;
  readonly parsedInput: unknown;
}): Promise<PreparedToolProposal> {
  const { workspace, tool, parsedInput } = input;
  const record = parsedInput as { readonly fileName?: unknown; readonly scriptId?: unknown };
  const resolved = await workspace.resolveScriptRef({
    ...(record.fileName !== undefined ? { fileName: record.fileName } : {}),
    ...(record.scriptId !== undefined ? { scriptId: record.scriptId } : {}),
  });
  const script = resolved;

  const beforeFile = await workspace.readStoryboard(script.scriptId).catch((error: unknown) => {
    if (error instanceof WorkspaceError && error.code === 'PARSE_FAILED') {
      throw new WorkspaceError(
        'PARSE_FAILED',
        '当前分镜文件解析失败或已损坏，无法生成写入提议；请先在分镜页面修复，或通过版本管理恢复后再试。',
      );
    }
    throw error;
  });

  const dry = new DryRunWorkspace(workspace);
  const dryRunResult = await tool.run(
    { project: dry, readOnly: false },
    parsedInput,
  );
  const captured = dry.captured.current;
  return {
    targetScriptId: script.scriptId,
    scriptFileName: script.fileName,
    currentStamp: beforeFile.exists ? beforeFile.stamp : null,
    beforeStoryboard: beforeFile.exists ? beforeFile.storyboard : null,
    saveProposal: captured?.kind === 'save' ? captured : null,
    exportProposal: captured?.kind === 'export' ? captured : null,
    dryRunResult,
  };
}

/** 批准后真正执行工具：写前强制备份旧分镜，冲突由工作区 stamp 校验兜底不覆盖。 */
export async function executeApprovedTool(input: {
  readonly workspace: ProjectWorkspace;
  readonly tool: ToolDefinition;
  readonly parsedInput: unknown;
}): Promise<unknown> {
  const guarded = new BackupOnSaveWorkspace(input.workspace);
  return input.tool.run({ project: guarded, readOnly: false }, input.parsedInput);
}

/** 工具结果中不进入模型/会话的庞大字段（完整分镜正文、完整镜头正文）。 */
export function summarizeToolResultForModel(toolName: string, result: unknown): unknown {
  if (typeof result !== 'object' || result === null) return result;
  const record = { ...(result as Record<string, unknown>) };
  if (toolName === 'read_script' || toolName === 'read_storyboard' || toolName === 'list_scripts' ||
      toolName === 'list_storyboards' || toolName === 'project_info' || toolName === 'get_active_context') {
    return record;
  }
  delete record.storyboard;
  if (typeof record.shot === 'object' && record.shot !== null && toolName !== 'breakdown_scene') {
    const shot = record.shot as Record<string, unknown>;
    record.shot = {
      id: shot.id,
      sceneRef: shot.sceneRef,
      shotNo: shot.shotNo,
      title: shot.title,
      shotSize: shot.shotSize,
      cameraMove: shot.cameraMove,
      durationSec: shot.durationSec,
    };
  }
  return record;
}

function stampText(stamp: unknown): string {
  if (typeof stamp !== 'object' || stamp === null) return '';
  const record = stamp as Record<string, unknown>;
  if (typeof record.mtimeMs !== 'number' || typeof record.size !== 'number') return '';
  return `（新 stamp：mtimeMs=${Math.floor(record.mtimeMs)}，size=${record.size}）`;
}

/** 会话内保存的工具摘要：只含数量/动作/新 stamp，绝不含正文、标题或绝对路径。 */
export function summarizeToolForSession(toolName: string, input: unknown, result: unknown): string {
  const record = typeof result === 'object' && result !== null ? (result as Record<string, unknown>) : {};
  const inputRecord = typeof input === 'object' && input !== null ? (input as Record<string, unknown>) : {};
  switch (toolName) {
    case 'project_info': {
      const counts = record.counts as { scripts?: number; storyboards?: number } | undefined;
      return `读取项目信息（${counts?.scripts ?? 0} 个剧本，${counts?.storyboards ?? 0} 个分镜）`;
    }
    case 'list_scripts': {
      const scripts = Array.isArray(record.scripts) ? record.scripts.length : 0;
      return `列出 ${scripts} 个剧本`;
    }
    case 'read_script': {
      const scenes = Array.isArray(record.scenes) ? record.scenes.length : 0;
      return `读取剧本（${scenes} 场）${stampText(record.stamp)}`;
    }
    case 'list_storyboards': {
      const boards = Array.isArray(record.storyboards) ? record.storyboards.length : 0;
      return `列出 ${boards} 个分镜条目`;
    }
    case 'read_storyboard': {
      if (record.exists === false) return '读取分镜：尚未创建';
      const storyboard = record.storyboard as { shots?: unknown[] } | null | undefined;
      return `读取分镜（${storyboard?.shots?.length ?? 0} 镜）${stampText(record.stamp)}`;
    }
    case 'get_active_context':
      return '读取当前活动上下文';
    case 'create_storyboard':
      return `新建分镜${stampText(record.stamp)}`;
    case 'set_storyboard_title':
      return `修改分镜标题${stampText(record.stamp)}`;
    case 'add_shot':
      return `添加镜头 1 个${stampText(record.stamp)}`;
    case 'add_shots': {
      const ids = Array.isArray(record.shotIds) ? record.shotIds.length : 0;
      return `批量添加镜头 ${ids} 个${stampText(record.stamp)}`;
    }
    case 'update_shot':
      return `更新镜头${stampText(record.stamp)}`;
    case 'delete_shots': {
      const deleted = Array.isArray(record.deletedIds) ? record.deletedIds.length : 0;
      return `删除镜头 ${deleted} 个${stampText(record.stamp)}`;
    }
    case 'move_shots':
      return `移动镜头${stampText(record.stamp)}`;
    case 'renumber_shots':
      return `重排镜号${stampText(record.stamp)}`;
    case 'breakdown_scene': {
      const candidates = Array.isArray(record.candidates) ? record.candidates.length : 0;
      return `生成拆镜候选 ${candidates} 个（不写盘）`;
    }
    case 'import_storyboard': {
      const count = typeof record.importedCount === 'number' ? record.importedCount : 0;
      const mode = inputRecord.mode === 'replace' ? '替换' : '追加';
      return `导入分镜（${mode} ${count} 个）${stampText(record.stamp)}`;
    }
    case 'export_storyboard': {
      const relativePath = typeof record.relativePath === 'string' ? record.relativePath : '';
      const bytes = typeof record.bytes === 'number' ? record.bytes : 0;
      return `导出分镜 ${relativePath}（${bytes} 字节）`;
    }
    default:
      return `执行 ${toolName}`;
  }
}

/** 从写工具结果中提取新 stamp（若有）。 */
export function extractResultStamp(result: unknown): FileStamp | null {
  if (typeof result !== 'object' || result === null) return null;
  const stamp = (result as { stamp?: unknown }).stamp;
  if (typeof stamp !== 'object' || stamp === null) return null;
  const record = stamp as Record<string, unknown>;
  if (typeof record.mtimeMs === 'number' && typeof record.size === 'number') {
    return { mtimeMs: record.mtimeMs, size: record.size };
  }
  return null;
}

export { stampsEqual };