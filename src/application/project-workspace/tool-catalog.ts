import { z } from 'zod';
import {
  CAMERA_MOVES,
  SHOT_SIZES,
  STORYBOARD_LIMITS,
  applyStoryboardImport,
  breakdownScene,
  buildStoryboardView,
  createEmptyStoryboard,
  deleteShots,
  isStoryboardAssetFileName,
  listSceneHeadings,
  moveShotsRelative,
  moveShotsToScene,
  nextShotNo,
  parseStoryboardImport,
  parseStoryboardXlsx,
  renumberShots,
  sceneSnapshotFor,
  serializeStoryboard,
  serializeStoryboardCsv,
  serializeStoryboardXlsx,
  setStoryboardTitle,
  storyboardDurationStats,
  sumShotDuration,
  updateShot,
  validateStoryboardInvariants,
  type CameraMove,
  type ShotSize,
  type Storyboard,
  type StoryboardShot,
} from '@core/storyboard';
import type { Screenplay } from '@core/model/screenplay';
import { isSafeOpaqueId } from '@shared/file-name';
import type { FileStamp } from '@shared/types';
import type { PluginToolSource } from '@shared/plugins';
import { WorkspaceError } from './errors';
import { nextShotId, nextStoryboardId } from './ids';
import type { ProjectWorkspace, ResolvedScript } from './workspace-port';

/** 工具风险等级：read 自动执行；write/destructive/export 逐次人工批准。 */
export type ToolRisk = 'read' | 'write' | 'destructive' | 'export';

/** 工具暴露范围：both = MCP 与内置 Agent 共用；in-app = 仅内置 Agent。 */
export type ToolExposure = 'mcp' | 'in-app' | 'both';

/** 工具运行上下文：绑定无头项目能力端口与只读标志；activeContext 为应用内活动上下文。 */
export interface WorkspaceToolContext {
  readonly project: ProjectWorkspace;
  readonly readOnly: boolean;
  readonly activeContext?: unknown;
}

/** 一个共享工具的注册定义（协议无关）：元信息、Zod 校验、对外 JSON Schema、风险与处理器。 */
export interface ToolDefinition {
  readonly name: string;
  readonly description: string;
  /** 对外暴露的 JSON Schema（additionalProperties:false）。 */
  readonly inputSchema: Record<string, unknown>;
  readonly schema: z.ZodType<unknown>;
  readonly risk: ToolRisk;
  readonly exposure: ToolExposure;
  readonly run: (ctx: WorkspaceToolContext, input: unknown) => Promise<unknown>;
  /** 插件工具来源标识；内置工具缺省（undefined）。 */
  readonly source?: PluginToolSource;
}

const opaqueIdSchema = z.string().refine(isSafeOpaqueId, { message: 'id 不合法' });
const stampSchema = z.strictObject({
  mtimeMs: z.number().finite().min(0),
  size: z.number().int().min(0),
});

const shotSizeValues = [...SHOT_SIZES] as readonly [string, ...string[]];
const cameraMoveValues = [...CAMERA_MOVES] as readonly [string, ...string[]];

/** 单镜头草稿输入（add_shot / add_shots 共用）。 */
const shotInputSchema = z.strictObject({
  sceneRef: z.string().nullable().optional(),
  shotNo: z.string().max(STORYBOARD_LIMITS.shotNoMax).optional(),
  title: z.string().max(STORYBOARD_LIMITS.shotTitleMax).optional(),
  shotSize: z.enum(shotSizeValues).optional(),
  cameraMove: z.enum(cameraMoveValues).optional(),
  durationSec: z.number().finite().min(0).max(STORYBOARD_LIMITS.durationMaxSec).optional(),
  description: z.string().max(STORYBOARD_LIMITS.textFieldMax).optional(),
  dialogue: z.string().max(STORYBOARD_LIMITS.textFieldMax).optional(),
  note: z.string().max(STORYBOARD_LIMITS.textFieldMax).optional(),
  image: z.string().nullable().optional(),
});

type ShotInput = z.infer<typeof shotInputSchema>;

/** 可变的镜头补丁对象（core 模型字段为 readonly，更新时在本地组装）。 */
interface MutableShotPatch {
  title?: string;
  shotNo?: string;
  shotSize?: ShotSize;
  cameraMove?: CameraMove;
  durationSec?: number;
  description?: string;
  dialogue?: string;
  note?: string;
  image?: string | null;
  sceneRef?: string | null;
  sceneTitle?: string;
  sceneOrdinal?: number;
}

const positionSchema = z.union([
  z.strictObject({ mode: z.literal('append') }),
  z.strictObject({ mode: z.literal('sceneEnd') }),
  z.strictObject({
    mode: z.enum(['before', 'after']),
    anchorShotId: opaqueIdSchema,
  }),
]);

type PositionInput = z.infer<typeof positionSchema>;

/** 读取现有分镜；不存在抛 NOT_FOUND；stamp 由调用方在保存时再校验。 */
async function requireExistingStoryboard(
  ctx: WorkspaceToolContext,
  scriptId: string,
): Promise<{ script: ResolvedScript; storyboard: Storyboard; stamp: FileStamp }> {
  const script = await ctx.project.resolveScriptRef({ scriptId });
  const file = await ctx.project.readStoryboard(scriptId);
  if (!file.exists || file.storyboard === null) {
    throw new WorkspaceError('NOT_FOUND', '分镜不存在，请先创建');
  }
  return { script, storyboard: file.storyboard, stamp: file.stamp! };
}

/** 校验镜头草稿字段并补全场次快照；返回待构造镜头的标准字段。 */
function normalizeShotFields(
  screenplay: Screenplay,
  input: ShotInput,
  targetGroupShots: readonly StoryboardShot[],
): {
  readonly sceneRef: string | null;
  readonly sceneTitle: string;
  readonly sceneOrdinal: number;
  readonly shotNo: string;
  readonly title: string;
  readonly shotSize: ShotSize;
  readonly cameraMove: CameraMove;
  readonly durationSec: number;
  readonly description: string;
  readonly dialogue: string;
  readonly note: string;
  readonly image: string | null;
} {
  const sceneRef: string | null = input.sceneRef ?? null;
  if (sceneRef !== null) {
    if (!isSafeOpaqueId(sceneRef)) {
      throw new WorkspaceError('INVALID_INPUT', 'sceneRef 不是合法不透明 id');
    }
  }
  let sceneTitle = '';
  let sceneOrdinal = 0;
  if (sceneRef !== null) {
    const snapshot = sceneSnapshotFor(screenplay, sceneRef);
    if (snapshot === null) {
      throw new WorkspaceError('INVALID_INPUT', 'sceneRef 对应的剧本场次不存在');
    }
    sceneTitle = snapshot.sceneTitle;
    sceneOrdinal = snapshot.sceneOrdinal;
  }

  const image = input.image === undefined ? null : input.image;
  if (image !== null && !isStoryboardAssetFileName(image)) {
    throw new WorkspaceError('INVALID_INPUT', 'image 不是合法资产文件名');
  }

  const shotNo =
    input.shotNo !== undefined && input.shotNo.trim() !== ''
      ? input.shotNo.trim()
      : nextShotNo(targetGroupShots);

  return {
    sceneRef,
    sceneTitle,
    sceneOrdinal,
    shotNo,
    title: input.title ?? '',
    shotSize: (input.shotSize ?? 'unspecified') as ShotSize,
    cameraMove: (input.cameraMove ?? 'unspecified') as CameraMove,
    durationSec: input.durationSec ?? 0,
    description: input.description ?? '',
    dialogue: input.dialogue ?? '',
    note: input.note ?? '',
    image,
  };
}

/** 按位置把新镜头插入分镜数组，返回新分镜。 */
function placeShot(
  storyboard: Storyboard,
  position: PositionInput,
  shot: StoryboardShot,
): Storyboard {
  const shots = storyboard.shots;
  let insertAt = shots.length;
  if (position.mode === 'sceneEnd') {
    const groupIndices = shots
      .map((candidate, index) => ({ index, shot: candidate }))
      .filter(({ shot: candidate }) => candidate.sceneRef === shot.sceneRef)
      .map(({ index }) => index);
    insertAt =
      groupIndices.length > 0
        ? (groupIndices[groupIndices.length - 1] ?? shots.length) + 1
        : shots.length;
  } else if (position.mode === 'before' || position.mode === 'after') {
    const anchorIndex = shots.findIndex((candidate) => candidate.id === position.anchorShotId);
    if (anchorIndex === -1) throw new WorkspaceError('NOT_FOUND', '锚点镜头不存在');
    insertAt = position.mode === 'before' ? anchorIndex : anchorIndex + 1;
  }
  const next = [...shots.slice(0, insertAt), shot, ...shots.slice(insertAt)];
  return { ...storyboard, shots: next, updatedAtMs: Date.now() };
}

/** 保存前统一做不变量校验；不合法抛 INVALID_INPUT。 */
function assertInvariants(storyboard: Storyboard): void {
  const issues = validateStoryboardInvariants(storyboard);
  if (issues.length > 0) {
    throw new WorkspaceError('INVALID_INPUT', '分镜不满足不变量约束', issues);
  }
}

/** 把统计 Map 转为可序列化数组（场景顺序在前，未关联在末尾）。 */
function sceneDurationsToArray(
  sceneDurations: ReadonlyMap<string, number>,
): readonly { readonly sceneId: string; readonly durationSec: number }[] {
  return [...sceneDurations.entries()].map(([sceneId, durationSec]) => ({ sceneId, durationSec }));
}

const noArgsSchema = z.strictObject({});

export const TOOLS: readonly ToolDefinition[] = [
  {
    name: 'project_info',
    risk: 'read',
    exposure: 'both',
    description: '读取当前绑定项目的元信息与剧本 / 分镜条目计数。',
    inputSchema: { type: 'object', additionalProperties: false, properties: {}, required: [] },
    schema: noArgsSchema,
    async run(ctx) {
      const meta = ctx.project.getProjectMeta();
      const scripts = await ctx.project.listScripts();
      const storyboardEntries = await Promise.all(
        scripts.map(async (entry) => ({
          exists: await ctx.project.storyboardExistsPublic(entry.scriptId),
        })),
      );
      return {
        project: {
          id: meta.id,
          name: meta.name,
          preset: meta.preset,
          schemaVersion: meta.schemaVersion,
        },
        counts: { scripts: scripts.length, storyboards: storyboardEntries.length },
        capabilities: { readOnly: ctx.readOnly },
      };
    },
  },
  {
    name: 'list_scripts',
    risk: 'read',
    exposure: 'both',
    description: '扫描 scripts/*.screenplay，列出剧本索引（含字数、场次、分镜是否存在）。',
    inputSchema: { type: 'object', additionalProperties: false, properties: {}, required: [] },
    schema: noArgsSchema,
    async run(ctx) {
      return { scripts: await ctx.project.listScripts() };
    },
  },
  {
    name: 'read_script',
    risk: 'read',
    exposure: 'both',
    description: '按 fileName 或 scriptId 二选一读取剧本原文、版本戳与场次摘要。',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        fileName: { type: 'string', description: '剧本文件名（与 scriptId 二选一）' },
        scriptId: { type: 'string', description: '剧本 id（与 fileName 二选一）' },
      },
    },
    schema: z.strictObject({
      fileName: z.string().optional(),
      scriptId: z.string().optional(),
    }),
    async run(ctx, raw) {
      const input = raw as { readonly fileName?: unknown; readonly scriptId?: unknown };
      const script = await ctx.project.resolveScriptRef(input);
      const scenes = listHeadingsSummary(script.screenplay);
      const file = await ctx.project.readScriptFile(script.fileName);
      return {
        fileName: script.fileName,
        scriptId: script.scriptId,
        title: script.title,
        stamp: file.stamp,
        text: script.text,
        scenes,
      };
    },
  },
  {
    name: 'list_storyboards',
    risk: 'read',
    exposure: 'both',
    description: '列出每个剧本对应的分镜条目；分镜不存在也列出，stamp 为 null。',
    inputSchema: { type: 'object', additionalProperties: false, properties: {}, required: [] },
    schema: noArgsSchema,
    async run(ctx) {
      const scripts = await ctx.project.listScripts();
      const storyboards = await Promise.all(
        scripts.map(async (entry) => {
          if (entry.scriptId === null) {
            return {
              scriptId: entry.fileName,
              scriptTitle: entry.title,
              fileName: entry.fileName,
              exists: false,
              stamp: null,
              title: null,
              shotCount: 0,
              totalDurationSec: 0,
            };
          }
          const file = await ctx.project.readStoryboard(entry.scriptId).catch(() => null);
          if (file === null || !file.exists || file.storyboard === null) {
            return {
              scriptId: entry.scriptId,
              scriptTitle: entry.title,
              fileName: entry.fileName,
              exists: false,
              stamp: file?.stamp ?? null,
              title: null,
              shotCount: 0,
              totalDurationSec: 0,
            };
          }
          const totalDurationSec = sumShotDuration(file.storyboard.shots);
          return {
            scriptId: entry.scriptId,
            scriptTitle: entry.title,
            fileName: entry.fileName,
            exists: true,
            stamp: file.stamp,
            title: file.storyboard.title,
            shotCount: file.storyboard.shots.length,
            totalDurationSec,
          };
        }),
      );
      return { storyboards };
    },
  },
  {
    name: 'read_storyboard',
    risk: 'read',
    exposure: 'both',
    description: '读取分镜文档、时长统计与分组视图；不存在返回 exists:false。',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: { scriptId: { type: 'string' } },
      required: ['scriptId'],
    },
    schema: z.strictObject({ scriptId: opaqueIdSchema }),
    async run(ctx, raw) {
      const input = raw as { readonly scriptId: string };
      const script = await ctx.project.resolveScriptRef({ scriptId: input.scriptId });
      const file = await ctx.project.readStoryboard(script.scriptId);
      if (!file.exists || file.storyboard === null) {
        return {
          scriptId: script.scriptId,
          exists: false,
          stamp: null,
          storyboard: null,
          stats: null,
          view: null,
        };
      }
      const view = buildStoryboardView(script.screenplay, file.storyboard);
      const stats = storyboardDurationStats(view);
      return {
        scriptId: script.scriptId,
        exists: true,
        stamp: file.stamp,
        storyboard: file.storyboard,
        stats: {
          totalSec: stats.totalSec,
          linkedSec: stats.linkedSec,
          unlinkedSec: stats.unlinkedSec,
          sceneDurations: sceneDurationsToArray(stats.sceneDurations),
        },
        view: { groups: view.groups },
      };
    },
  },
  {
    name: 'create_storyboard',
    risk: 'write',
    exposure: 'both',
    description: '为剧本创建空白分镜；文件已存在返回 CONFLICT，expectedStamp 必须为 null。',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        scriptId: { type: 'string' },
        title: { type: 'string' },
        expectedStamp: { type: ['object', 'null'] },
      },
      required: ['scriptId', 'expectedStamp'],
    },
    schema: z.strictObject({
      scriptId: opaqueIdSchema,
      title: z.string().max(STORYBOARD_LIMITS.titleMax).optional(),
      expectedStamp: stampSchema.nullable(),
    }),
    async run(ctx, raw) {
      const input = raw as {
        readonly scriptId: string;
        readonly title?: string;
        readonly expectedStamp: FileStamp | null;
      };
      if (input.expectedStamp !== null) {
        throw new WorkspaceError('INVALID_INPUT', '新建分镜 expectedStamp 必须为 null');
      }
      const script = await ctx.project.resolveScriptRef({ scriptId: input.scriptId });
      const existing = await ctx.project.readStoryboard(script.scriptId);
      if (existing.exists) {
        throw new WorkspaceError('CONFLICT', '分镜已存在', { currentStamp: existing.stamp });
      }
      let storyboard = createEmptyStoryboard({
        id: nextStoryboardId(),
        scriptId: script.scriptId,
        scriptTitle: script.title,
        nowMs: Date.now(),
      });
      if (input.title !== undefined) {
        storyboard = setStoryboardTitle(storyboard, input.title, Date.now());
      }
      assertInvariants(storyboard);
      const { stamp } = await ctx.project.saveStoryboard(script.scriptId, storyboard, null, false);
      storyboard = (await ctx.project.readStoryboard(script.scriptId)).storyboard ?? storyboard;
      return { stamp, storyboard };
    },
  },
  {
    name: 'set_storyboard_title',
    risk: 'write',
    exposure: 'both',
    description: '修改分镜标题。',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        scriptId: { type: 'string' },
        title: { type: 'string' },
        expectedStamp: { type: ['object', 'null'] },
      },
      required: ['scriptId', 'title', 'expectedStamp'],
    },
    schema: z.strictObject({
      scriptId: opaqueIdSchema,
      title: z.string().max(STORYBOARD_LIMITS.titleMax),
      expectedStamp: stampSchema.nullable(),
    }),
    async run(ctx, raw) {
      const input = raw as {
        readonly scriptId: string;
        readonly title: string;
        readonly expectedStamp: FileStamp;
      };
      const { script, storyboard } = await requireExistingStoryboard(ctx, input.scriptId);
      let next = setStoryboardTitle(storyboard, input.title, Date.now());
      assertInvariants(next);
      const saved = await ctx.project.saveStoryboard(
        script.scriptId,
        next,
        input.expectedStamp,
        false,
      );
      next = (await ctx.project.readStoryboard(script.scriptId)).storyboard ?? next;
      return { stamp: saved.stamp, storyboard: next };
    },
  },
  {
    name: 'add_shot',
    risk: 'write',
    exposure: 'both',
    description: '在指定位置添加一个镜头；position 支持 append / sceneEnd / before / after。',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        scriptId: { type: 'string' },
        expectedStamp: { type: ['object', 'null'] },
        shot: { type: 'object', additionalProperties: false },
        position: { type: 'object', additionalProperties: false },
      },
      required: ['scriptId', 'expectedStamp', 'shot', 'position'],
    },
    schema: z.strictObject({
      scriptId: opaqueIdSchema,
      expectedStamp: stampSchema.nullable(),
      shot: shotInputSchema,
      position: positionSchema,
    }),
    async run(ctx, raw) {
      const input = raw as {
        readonly scriptId: string;
        readonly expectedStamp: FileStamp;
        readonly shot: ShotInput;
        readonly position: PositionInput;
      };
      const { script, storyboard } = await requireExistingStoryboard(ctx, input.scriptId);
      const groupShots = storyboard.shots.filter(
        (candidate) => candidate.sceneRef === (input.shot.sceneRef ?? null),
      );
      const fields = normalizeShotFields(script.screenplay, input.shot, groupShots);
      const shot: StoryboardShot = { id: nextShotId(), ...fields };
      let next = placeShot(storyboard, input.position, shot);
      assertInvariants(next);
      const saved = await ctx.project.saveStoryboard(
        script.scriptId,
        next,
        input.expectedStamp,
        false,
      );
      next = (await ctx.project.readStoryboard(script.scriptId)).storyboard ?? next;
      const savedShot = next.shots.find((candidate) => candidate.id === shot.id) ?? shot;
      return { stamp: saved.stamp, shot: savedShot, storyboard: next };
    },
  },
  {
    name: 'add_shots',
    risk: 'write',
    exposure: 'both',
    description: '批量添加镜头（1..200 条）；插到 afterShotId 之后或指定场次末尾，保持输入顺序。',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        scriptId: { type: 'string' },
        expectedStamp: { type: ['object', 'null'] },
        sceneRef: { type: ['string', 'null'] },
        shots: { type: 'array', items: { type: 'object' }, minItems: 1, maxItems: 200 },
        afterShotId: { type: 'string' },
      },
      required: ['scriptId', 'expectedStamp', 'sceneRef', 'shots'],
    },
    schema: z.strictObject({
      scriptId: opaqueIdSchema,
      expectedStamp: stampSchema.nullable(),
      sceneRef: z.string().nullable(),
      shots: shotInputSchema.array().min(1).max(200),
      afterShotId: opaqueIdSchema.optional(),
    }),
    async run(ctx, raw) {
      const input = raw as {
        readonly scriptId: string;
        readonly expectedStamp: FileStamp;
        readonly sceneRef: string | null;
        readonly shots: readonly ShotInput[];
        readonly afterShotId?: string;
      };
      const { script, storyboard } = await requireExistingStoryboard(ctx, input.scriptId);

      let sceneTitle = '';
      let sceneOrdinal = 0;
      if (input.sceneRef !== null) {
        if (!isSafeOpaqueId(input.sceneRef)) {
          throw new WorkspaceError('INVALID_INPUT', 'sceneRef 不是合法不透明 id');
        }
        const snapshot = sceneSnapshotFor(script.screenplay, input.sceneRef);
        if (snapshot === null) throw new WorkspaceError('INVALID_INPUT', 'sceneRef 对应的剧本场次不存在');
        sceneTitle = snapshot.sceneTitle;
        sceneOrdinal = snapshot.sceneOrdinal;
      }

      let anchorIndex = storyboard.shots.length;
      if (input.afterShotId !== undefined) {
        anchorIndex = storyboard.shots.findIndex((candidate) => candidate.id === input.afterShotId);
        if (anchorIndex === -1) throw new WorkspaceError('NOT_FOUND', 'afterShotId 对应的镜头不存在');
        anchorIndex += 1;
      }

      const occupied = new Set(
        storyboard.shots
          .filter((candidate) => candidate.sceneRef === input.sceneRef)
          .map((candidate) => candidate.shotNo),
      );
      const newShots: StoryboardShot[] = [];
      for (const draft of input.shots) {
        const groupShots = storyboard.shots.filter(
          (candidate) => candidate.sceneRef === input.sceneRef,
        );
        const fields = normalizeShotFields(script.screenplay, draft, groupShots);
        let shotNo = fields.shotNo;
        if (occupied.has(shotNo)) {
          shotNo = nextShotNo([...storyboard.shots, ...newShots]);
        }
        occupied.add(shotNo);
        newShots.push({
          id: nextShotId(),
          sceneRef: input.sceneRef,
          sceneTitle,
          sceneOrdinal,
          shotNo,
          title: fields.title,
          shotSize: fields.shotSize,
          cameraMove: fields.cameraMove,
          durationSec: fields.durationSec,
          description: fields.description,
          dialogue: fields.dialogue,
          note: fields.note,
          image: fields.image,
        });
      }

      let shots = [...storyboard.shots];
      if (input.afterShotId !== undefined) {
        shots = [...shots.slice(0, anchorIndex), ...newShots, ...shots.slice(anchorIndex)];
      } else {
        const groupIndices = shots
          .map((candidate, index) => ({ index, candidate }))
          .filter(({ candidate }) => candidate.sceneRef === input.sceneRef)
          .map(({ index }) => index);
        const insertAt =
          groupIndices.length > 0
            ? (groupIndices[groupIndices.length - 1] ?? shots.length) + 1
            : shots.length;
        shots = [...shots.slice(0, insertAt), ...newShots, ...shots.slice(insertAt)];
      }

      let next: Storyboard = { ...storyboard, shots, updatedAtMs: Date.now() };
      assertInvariants(next);
      const saved = await ctx.project.saveStoryboard(
        script.scriptId,
        next,
        input.expectedStamp,
        false,
      );
      next = (await ctx.project.readStoryboard(script.scriptId)).storyboard ?? next;
      const shotIds = newShots.map((shot) => shot.id);
      return { stamp: saved.stamp, shotIds, storyboard: next };
    },
  },
  {
    name: 'update_shot',
    risk: 'write',
    exposure: 'both',
    description: '更新镜头字段；patch 不接受 id；sceneRef 改变时同步场次快照。',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        scriptId: { type: 'string' },
        expectedStamp: { type: ['object', 'null'] },
        shotId: { type: 'string' },
        patch: { type: 'object', additionalProperties: false },
      },
      required: ['scriptId', 'expectedStamp', 'shotId', 'patch'],
    },
    schema: z.strictObject({
      scriptId: opaqueIdSchema,
      expectedStamp: stampSchema.nullable(),
      shotId: opaqueIdSchema,
      patch: shotInputSchema,
    }),
    async run(ctx, raw) {
      const input = raw as {
        readonly scriptId: string;
        readonly expectedStamp: FileStamp;
        readonly shotId: string;
        readonly patch: ShotInput;
      };
      const { script, storyboard } = await requireExistingStoryboard(ctx, input.scriptId);
      const index = storyboard.shots.findIndex((candidate) => candidate.id === input.shotId);
      if (index === -1) throw new WorkspaceError('NOT_FOUND', '镜头不存在');
      const oldShot = storyboard.shots[index]!;

      const patch: MutableShotPatch = {};
      if (input.patch.title !== undefined) patch.title = input.patch.title;
      if (input.patch.shotNo !== undefined) patch.shotNo = input.patch.shotNo.trim();
      if (input.patch.shotSize !== undefined) patch.shotSize = input.patch.shotSize as ShotSize;
      if (input.patch.cameraMove !== undefined)
        patch.cameraMove = input.patch.cameraMove as CameraMove;
      if (input.patch.durationSec !== undefined) patch.durationSec = input.patch.durationSec;
      if (input.patch.description !== undefined) patch.description = input.patch.description;
      if (input.patch.dialogue !== undefined) patch.dialogue = input.patch.dialogue;
      if (input.patch.note !== undefined) patch.note = input.patch.note;
      if (input.patch.image !== undefined) {
        const image = input.patch.image;
        if (image !== null && !isStoryboardAssetFileName(image)) {
          throw new WorkspaceError('INVALID_INPUT', 'image 不是合法资产文件名');
        }
        patch.image = image;
      }

      if (input.patch.sceneRef !== undefined) {
        const sceneRef = input.patch.sceneRef;
        if (sceneRef === null) {
          patch.sceneRef = null;
          patch.sceneTitle = '';
          patch.sceneOrdinal = 0;
        } else {
          if (!isSafeOpaqueId(sceneRef)) {
            throw new WorkspaceError('INVALID_INPUT', 'sceneRef 不是合法不透明 id');
          }
          const snapshot = sceneSnapshotFor(script.screenplay, sceneRef);
          if (snapshot === null)
            throw new WorkspaceError('INVALID_INPUT', 'sceneRef 对应的剧本场次不存在');
          patch.sceneRef = snapshot.sceneRef;
          patch.sceneTitle = snapshot.sceneTitle;
          patch.sceneOrdinal = snapshot.sceneOrdinal;
        }
        // 跨场补号：镜号为空或与目标组冲突时按目标组重新分配。
        const targetRef = patch.sceneRef ?? oldShot.sceneRef;
        const targetGroup = storyboard.shots.filter(
          (candidate) => candidate.id !== oldShot.id && candidate.sceneRef === targetRef,
        );
        const proposed = patch.shotNo ?? oldShot.shotNo;
        if (
          proposed.trim() === '' ||
          targetGroup.some((candidate) => candidate.shotNo === proposed)
        ) {
          patch.shotNo = nextShotNo(targetGroup);
        } else {
          patch.shotNo = proposed;
        }
      }

      let next = updateShot(storyboard, input.shotId, patch, Date.now());
      assertInvariants(next);
      const saved = await ctx.project.saveStoryboard(
        script.scriptId,
        next,
        input.expectedStamp,
        false,
      );
      next = (await ctx.project.readStoryboard(script.scriptId)).storyboard ?? next;
      const savedShot = next.shots.find((candidate) => candidate.id === input.shotId) ?? oldShot;
      return { stamp: saved.stamp, shot: savedShot, storyboard: next };
    },
  },
  {
    name: 'delete_shots',
    risk: 'destructive',
    exposure: 'both',
    description: '按 id 删除镜头；缺失 id 忽略，返回实际删除的 id 列表。',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        scriptId: { type: 'string' },
        expectedStamp: { type: ['object', 'null'] },
        shotIds: { type: 'array', items: { type: 'string' } },
      },
      required: ['scriptId', 'expectedStamp', 'shotIds'],
    },
    schema: z.strictObject({
      scriptId: opaqueIdSchema,
      expectedStamp: stampSchema.nullable(),
      shotIds: opaqueIdSchema.array(),
    }),
    async run(ctx, raw) {
      const input = raw as {
        readonly scriptId: string;
        readonly expectedStamp: FileStamp;
        readonly shotIds: readonly string[];
      };
      const { script, storyboard } = await requireExistingStoryboard(ctx, input.scriptId);
      const existing = new Set(storyboard.shots.map((candidate) => candidate.id));
      const deletedIds = input.shotIds.filter((id) => existing.has(id));
      let next = storyboard;
      if (deletedIds.length > 0) {
        next = deleteShots(storyboard, deletedIds, Date.now());
        assertInvariants(next);
      }
      const saved = await ctx.project.saveStoryboard(
        script.scriptId,
        next,
        input.expectedStamp,
        false,
      );
      next = (await ctx.project.readStoryboard(script.scriptId)).storyboard ?? next;
      return { stamp: saved.stamp, deletedIds, storyboard: next };
    },
  },
  {
    name: 'move_shots',
    risk: 'write',
    exposure: 'both',
    description:
      '移动镜头：targetShotId 前/后相对移动，或移动到指定场次末尾（sceneRef null 为未关联）。',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        scriptId: { type: 'string' },
        expectedStamp: { type: ['object', 'null'] },
        shotIds: { type: 'array', items: { type: 'string' } },
        target: { type: 'object', additionalProperties: false },
      },
      required: ['scriptId', 'expectedStamp', 'shotIds', 'target'],
    },
    schema: z.strictObject({
      scriptId: opaqueIdSchema,
      expectedStamp: stampSchema.nullable(),
      shotIds: opaqueIdSchema.array(),
      target: z.union([
        z.strictObject({
          targetShotId: opaqueIdSchema,
          position: z.enum(['before', 'after']),
        }),
        z.strictObject({ sceneRef: z.string().nullable() }),
      ]),
    }),
    async run(ctx, raw) {
      const input = raw as {
        readonly scriptId: string;
        readonly expectedStamp: FileStamp;
        readonly shotIds: readonly string[];
        readonly target:
          | { readonly targetShotId: string; readonly position: 'before' | 'after' }
          | { readonly sceneRef: string | null };
      };
      const { script, storyboard } = await requireExistingStoryboard(ctx, input.scriptId);
      let next: Storyboard;

      if ('targetShotId' in input.target) {
        const moved = moveShotsRelative(
          storyboard,
          input.shotIds,
          input.target.targetShotId,
          input.target.position,
          Date.now(),
        );
        if (moved === null) {
          throw new WorkspaceError('NOT_FOUND', '相对移动失败：目标镜头不存在或与源镜头相同');
        }
        next = moved;
      } else {
        const sceneRef = input.target.sceneRef;
        if (sceneRef !== null) {
          if (!isSafeOpaqueId(sceneRef)) {
            throw new WorkspaceError('INVALID_INPUT', 'sceneRef 不是合法不透明 id');
          }
          const snapshot = sceneSnapshotFor(script.screenplay, sceneRef);
          if (snapshot === null) throw new WorkspaceError('NOT_FOUND', '目标场次不存在');
          next = moveShotsToScene(storyboard, input.shotIds, snapshot, Date.now());
        } else {
          next = moveShotsToScene(
            storyboard,
            input.shotIds,
            { sceneRef: null, sceneTitle: '', sceneOrdinal: 0 },
            Date.now(),
          );
        }
      }

      assertInvariants(next);
      const saved = await ctx.project.saveStoryboard(
        script.scriptId,
        next,
        input.expectedStamp,
        false,
      );
      next = (await ctx.project.readStoryboard(script.scriptId)).storyboard ?? next;
      return { stamp: saved.stamp, storyboard: next };
    },
  },
  {
    name: 'renumber_shots',
    risk: 'write',
    exposure: 'both',
    description: '按视图分组与组内顺序把各组镜号重写为 1..n。',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        scriptId: { type: 'string' },
        expectedStamp: { type: ['object', 'null'] },
      },
      required: ['scriptId', 'expectedStamp'],
    },
    schema: z.strictObject({
      scriptId: opaqueIdSchema,
      expectedStamp: stampSchema.nullable(),
    }),
    async run(ctx, raw) {
      const input = raw as { readonly scriptId: string; readonly expectedStamp: FileStamp };
      const { script, storyboard } = await requireExistingStoryboard(ctx, input.scriptId);
      let next = renumberShots(storyboard, script.screenplay, Date.now());
      assertInvariants(next);
      const saved = await ctx.project.saveStoryboard(
        script.scriptId,
        next,
        input.expectedStamp,
        false,
      );
      next = (await ctx.project.readStoryboard(script.scriptId)).storyboard ?? next;
      return { stamp: saved.stamp, storyboard: next };
    },
  },
  {
    name: 'breakdown_scene',
    risk: 'write',
    exposure: 'both',
    description: '基于剧本场次生成候选镜头（与 UI 拆镜同一核心规则）。',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        fileName: { type: 'string' },
        scriptId: { type: 'string' },
        sceneRef: { type: ['string', 'null'] },
      },
      required: ['sceneRef'],
    },
    schema: z.strictObject({
      fileName: z.string().optional(),
      scriptId: z.string().optional(),
      sceneRef: z.string().nullable(),
    }),
    async run(ctx, raw) {
      const input = raw as {
        readonly fileName?: string;
        readonly scriptId?: string;
        readonly sceneRef: string | null;
      };
      const script = await ctx.project.resolveScriptRef({
        fileName: input.fileName,
        scriptId: input.scriptId,
      });
      if (input.sceneRef !== null && !isSafeOpaqueId(input.sceneRef)) {
        throw new WorkspaceError('INVALID_INPUT', 'sceneRef 不是合法不透明 id');
      }
      const candidates = breakdownScene(script.screenplay, input.sceneRef);
      return { sceneRef: input.sceneRef, candidates };
    },
  },
  {
    name: 'import_storyboard',
    risk: 'write',
    exposure: 'both',
    description:
      '导入分镜（storyboard / csv / xlsx；xlsx content 为 base64）。append 追加或 replace 替换；replace 覆盖前自动备份。',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        scriptId: { type: 'string' },
        expectedStamp: { type: ['object', 'null'] },
        format: { type: 'string', enum: ['storyboard', 'csv', 'xlsx'] },
        content: { type: 'string' },
        mode: { type: 'string', enum: ['append', 'replace'] },
        sceneChoices: { type: 'object', additionalProperties: false },
      },
      required: ['scriptId', 'expectedStamp', 'format', 'content', 'mode'],
    },
    schema: z.strictObject({
      scriptId: opaqueIdSchema,
      expectedStamp: stampSchema.nullable(),
      format: z.enum(['storyboard', 'csv', 'xlsx']),
      content: z.string(),
      mode: z.enum(['append', 'replace']),
      sceneChoices: z.record(z.string(), z.string().nullable()).optional(),
    }),
    async run(ctx, raw) {
      const input = raw as {
        readonly scriptId: string;
        readonly expectedStamp: FileStamp | null;
        readonly format: 'storyboard' | 'csv' | 'xlsx';
        readonly content: string;
        readonly mode: 'append' | 'replace';
        readonly sceneChoices?: Readonly<Record<string, string | null>>;
      };
      const script = await ctx.project.resolveScriptRef({ scriptId: input.scriptId });
      const existing = await ctx.project.readStoryboard(script.scriptId);

      const conflict = existing.exists
        ? existing.stamp === null ||
          input.expectedStamp === null ||
          !stampsEqual(existing.stamp, input.expectedStamp)
        : input.expectedStamp !== null;
      if (conflict) {
        throw new WorkspaceError('CONFLICT', '分镜已被外部修改，stamp 不匹配', {
          currentStamp: existing.stamp,
        });
      }

      let importFormat: 'storyboard' | 'csv';
      let importText: string;
      if (input.format === 'xlsx') {
        let bytes: Uint8Array;
        try {
          bytes = new Uint8Array(Buffer.from(input.content, 'base64'));
        } catch {
          throw new WorkspaceError('INVALID_INPUT', 'xlsx content 不是合法 base64');
        }
        if (bytes.length > STORYBOARD_LIMITS.maxImportFileBytes) {
          throw new WorkspaceError('INVALID_INPUT', 'xlsx 文件超过大小上限');
        }
        const parsedXlsx = parseStoryboardXlsx(bytes);
        if (parsedXlsx.diagnostics.some((diag) => diag.severity === 'error')) {
          throw new WorkspaceError('PARSE_FAILED', 'xlsx 解析失败', parsedXlsx.diagnostics);
        }
        importFormat = 'csv';
        importText = parsedXlsx.csvText;
      } else {
        importFormat = input.format;
        importText = input.content;
      }

      const parsed = parseStoryboardImport({ format: importFormat, text: importText });
      if (!parsed.ok) {
        throw new WorkspaceError('PARSE_FAILED', '导入内容解析失败', parsed.diagnostics);
      }

      const current =
        existing.exists && existing.storyboard !== null
          ? existing.storyboard
          : createEmptyStoryboard({
              id: nextStoryboardId(),
              scriptId: script.scriptId,
              scriptTitle: script.title,
              nowMs: Date.now(),
            });

      const applied = applyStoryboardImport({
        current,
        screenplay: script.screenplay,
        parsed: parsed.value,
        ...(input.sceneChoices !== undefined ? { sceneChoices: input.sceneChoices } : {}),
        mode: input.mode,
        availableImageRefs: [],
        newId: nextShotId,
        nowMs: Date.now(),
      });

      assertInvariants(applied.storyboard);
      const saved = await ctx.project.saveStoryboard(
        script.scriptId,
        applied.storyboard,
        existing.exists ? existing.stamp : null,
        input.mode === 'replace',
      );
      const next =
        (await ctx.project.readStoryboard(script.scriptId)).storyboard ?? applied.storyboard;
      return { stamp: saved.stamp, importedCount: applied.importedCount, storyboard: next };
    },
  },
  {
    name: 'export_storyboard',
    risk: 'export',
    exposure: 'both',
    description:
      '导出分镜到项目 exports/ 目录（storyboard / csv / xlsx）；默认不覆盖，overwrite:true 才覆盖。',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        scriptId: { type: 'string' },
        format: { type: 'string', enum: ['storyboard', 'csv', 'xlsx'] },
        fileName: { type: 'string' },
        overwrite: { type: 'boolean' },
      },
      required: ['scriptId', 'format'],
    },
    schema: z.strictObject({
      scriptId: opaqueIdSchema,
      format: z.enum(['storyboard', 'csv', 'xlsx']),
      fileName: z.string().optional(),
      overwrite: z.boolean().optional(),
    }),
    async run(ctx, raw) {
      const input = raw as {
        readonly scriptId: string;
        readonly format: 'storyboard' | 'csv' | 'xlsx';
        readonly fileName?: string;
        readonly overwrite?: boolean;
      };
      const { script, storyboard } = await requireExistingStoryboard(ctx, input.scriptId);

      let data: Buffer;
      let extension: string;
      if (input.format === 'storyboard') {
        data = Buffer.from(serializeStoryboard(storyboard), 'utf8');
        extension = '.storyboard';
      } else if (input.format === 'csv') {
        data = Buffer.from(serializeStoryboardCsv(script.screenplay, storyboard), 'utf8');
        extension = '.csv';
      } else {
        data = Buffer.from(serializeStoryboardXlsx(script.screenplay, storyboard));
        extension = '.xlsx';
      }

      const sanitized = sanitizeExportName(input.fileName ?? storyboard.title, extension);
      const result = await ctx.project.exportFile(sanitized, data, input.overwrite === true);
      return { relativePath: result.relativePath, bytes: result.bytes, format: input.format };
    },
  },
  {
    name: 'get_active_context',
    risk: 'read',
    exposure: 'in-app',
    description: '读取当前界面活动上下文（当前打开的剧本 / 场次 / 分镜摘要），仅在应用内可用。',
    inputSchema: { type: 'object', additionalProperties: false, properties: {}, required: [] },
    schema: noArgsSchema,
    async run(ctx) {
      return { activeContext: ctx.activeContext ?? null };
    },
  },
];

const TOOL_BY_NAME = new Map(TOOLS.map((tool) => [tool.name, tool]));

/** 按名称查找工具；未注册返回 undefined。 */
export function findTool(name: string): ToolDefinition | undefined {
  return TOOL_BY_NAME.get(name);
}

/** 场次摘要（read_script 输出）。 */
function listHeadingsSummary(screenplay: Screenplay) {
  return listSceneHeadings(screenplay).map((heading) => ({
    id: heading.id,
    ordinal: heading.ordinal,
    displayNumber: heading.number ?? String(heading.ordinal),
    heading: heading.title,
  }));
}

function stampsEqual(a: FileStamp, b: FileStamp): boolean {
  return a.mtimeMs === b.mtimeMs && a.size === b.size;
}

/** 净化导出文件名：去非法字符、空回退 storyboard、强制扩展名。 */
function sanitizeExportName(input: string, extension: string): string {
  const cleaned = input.replace(/[\\/:*?"<>|]/g, '').trim();
  const base = cleaned.length > 0 ? cleaned : 'storyboard';
  const dotIndex = base.lastIndexOf('.');
  const stem = dotIndex >= 0 ? base.slice(0, dotIndex) : base;
  return `${stem}${extension}`;
}
