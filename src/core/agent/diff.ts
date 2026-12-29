import { sumShotDuration, type Storyboard, type StoryboardShot } from '@core/storyboard';
import type {
  AgentDiff,
  AgentDiffExportInfo,
  AgentDiffFieldChange,
  AgentDiffShotChange,
  AgentDiffSummary,
} from '@shared/agent';

const MAX_DIFF_CHANGES = 60;

const SHOT_FIELD_LABELS: readonly { readonly key: keyof StoryboardShot; readonly label: string }[] = [
  { key: 'sceneRef', label: '场次' },
  { key: 'sceneTitle', label: '场次标题' },
  { key: 'shotNo', label: '镜号' },
  { key: 'title', label: '镜头标题' },
  { key: 'shotSize', label: '景别' },
  { key: 'cameraMove', label: '运镜' },
  { key: 'durationSec', label: '时长(秒)' },
  { key: 'description', label: '画面描述' },
  { key: 'dialogue', label: '台词/声音' },
  { key: 'note', label: '备注' },
  { key: 'image', label: '图片' },
];

function displayValue(value: unknown): string {
  if (value === null || value === undefined) return '（空）';
  if (typeof value === 'string') return value === '' ? '（空）' : value;
  return String(value);
}

function diffFields(before: StoryboardShot | null, after: StoryboardShot | null): AgentDiffFieldChange[] {
  const changes: AgentDiffFieldChange[] = [];
  for (const { key, label } of SHOT_FIELD_LABELS) {
    const beforeValue = before === null ? '' : displayValue(before[key]);
    const afterValue = after === null ? '' : displayValue(after[key]);
    if (before !== null && after !== null && beforeValue === afterValue) continue;
    if (before === null && after !== null && after[key] === null) continue;
    if (before === null && after !== null) {
      const raw = after[key];
      if (raw === '' || raw === null || raw === undefined) continue;
      changes.push({ field: key, label, before: '（无）', after: afterValue });
    } else if (after === null && before !== null) {
      const raw = before[key];
      if (raw === '' || raw === null || raw === undefined) continue;
      changes.push({ field: key, label, before: beforeValue, after: '（已删除）' });
    } else {
      changes.push({ field: key, label, before: beforeValue, after: afterValue });
    }
  }
  return changes;
}

function summarize(
  before: Storyboard | null,
  after: Storyboard | null,
  changes: readonly AgentDiffShotChange[],
): AgentDiffSummary {
  const count = (kind: AgentDiffShotChange['kind']): number =>
    changes.filter((change) => change.kind === kind).length;
  return {
    added: count('added'),
    removed: count('removed'),
    changed: count('changed'),
    moved: count('moved'),
    totalBefore: before?.shots.length ?? 0,
    totalAfter: after?.shots.length ?? 0,
    durationBeforeSec: before === null ? 0 : sumShotDuration(before.shots),
    durationAfterSec: after === null ? 0 : sumShotDuration(after.shots),
  };
}

/** 计算分镜前后差异：新增 / 删除 / 字段修改 / 顺序移动。 */
export function computeStoryboardDiffChanges(
  before: Storyboard | null,
  after: Storyboard | null,
): AgentDiffShotChange[] {
  const beforeShots = before?.shots ?? [];
  const afterShots = after?.shots ?? [];
  const beforeIndex = new Map(beforeShots.map((shot, index) => [shot.id, index]));
  const afterIds = new Set(afterShots.map((shot) => shot.id));
  const changes: AgentDiffShotChange[] = [];

  afterShots.forEach((shot, index) => {
    const previousIndex = beforeIndex.get(shot.id);
    if (previousIndex === undefined) {
      changes.push({
        kind: 'added',
        shotId: shot.id,
        shotNo: shot.shotNo,
        title: shot.title,
        fields: diffFields(null, shot),
        toIndex: index,
      });
      return;
    }
    const previous = beforeShots[previousIndex]!;
    const fields = diffFields(previous, shot);
    if (fields.length > 0) {
      changes.push({
        kind: 'changed',
        shotId: shot.id,
        shotNo: shot.shotNo,
        title: shot.title,
        fields,
        fromIndex: previousIndex,
        toIndex: index,
      });
    } else if (previousIndex !== index) {
      changes.push({
        kind: 'moved',
        shotId: shot.id,
        shotNo: shot.shotNo,
        title: shot.title,
        fields: [
          {
            field: 'index',
            label: '顺序',
            before: `第 ${previousIndex + 1} 位`,
            after: `第 ${index + 1} 位`,
          },
        ],
        fromIndex: previousIndex,
        toIndex: index,
      });
    }
  });

  beforeShots.forEach((shot, index) => {
    if (!afterIds.has(shot.id)) {
      changes.push({
        kind: 'removed',
        shotId: shot.id,
        shotNo: shot.shotNo,
        title: shot.title,
        fields: diffFields(shot, null),
        fromIndex: index,
      });
    }
  });

  return changes;
}

export interface ProposalDiffInput {
  readonly toolName: string;
  readonly action: string;
  readonly scriptId: string;
  readonly fileName?: string | null;
  readonly before: Storyboard | null;
  readonly after: Storyboard | null;
  readonly backupPlanned: boolean;
  readonly warnings?: readonly string[];
  readonly exportInfo?: AgentDiffExportInfo;
}

/** 构建结构化 Diff（应用在写工具审批卡片与单元测试）。 */
export function buildProposalDiff(input: ProposalDiffInput): AgentDiff {
  if (input.exportInfo !== undefined) {
    return {
      toolName: input.toolName,
      action: input.action,
      target: {
        kind: 'export',
        scriptId: input.scriptId,
        fileName: input.exportInfo.fileName,
        format: input.exportInfo.format,
      },
      summary: summarize(input.before, input.before, []),
      titleChange: null,
      changes: [],
      omittedChanges: 0,
      backupPlanned: false,
      warnings: [...(input.warnings ?? [])],
      exportInfo: input.exportInfo,
    };
  }

  const allChanges =
    input.before === null && input.after === null
      ? []
      : computeStoryboardDiffChanges(input.before, input.after);
  const changes = allChanges.slice(0, MAX_DIFF_CHANGES);
  const titleChange: AgentDiffFieldChange | null =
    input.before !== null &&
    input.after !== null &&
    input.before.title !== input.after.title
      ? { field: 'title', label: '分镜标题', before: input.before.title, after: input.after.title }
      : input.before === null && input.after !== null && input.after.title !== ''
        ? { field: 'title', label: '分镜标题', before: '（无）', after: input.after.title }
        : null;
  const warnings = [...(input.warnings ?? [])];
  if (input.before === null && input.after === null) {
    warnings.push('该工具不会修改磁盘上的分镜文件');
  }
  return {
    toolName: input.toolName,
    action: input.action,
    target: {
      kind: input.after === null && input.before === null ? 'none' : 'storyboard',
      scriptId: input.scriptId,
      fileName: input.fileName ?? null,
    },
    summary: summarize(input.before, input.after, allChanges),
    titleChange,
    changes,
    omittedChanges: Math.max(0, allChanges.length - changes.length),
    backupPlanned: input.backupPlanned,
    warnings,
  };
}

const ACTION_LABELS: Readonly<Record<string, string>> = {
  create_storyboard: '新建分镜',
  set_storyboard_title: '修改分镜标题',
  add_shot: '添加镜头',
  add_shots: '批量添加镜头',
  update_shot: '更新镜头',
  delete_shots: '删除镜头',
  move_shots: '移动镜头',
  renumber_shots: '重排镜号',
  breakdown_scene: '生成拆镜候选（不写盘）',
  import_storyboard: '导入分镜',
  export_storyboard: '导出分镜',
};

/** 根据工具名与参数生成可读动作标题（不含正文内容）。 */
export function describeToolAction(toolName: string, input: unknown): string {
  if (toolName === 'import_storyboard') {
    const mode =
      typeof input === 'object' && input !== null
        ? (input as { mode?: unknown }).mode
        : undefined;
    const format =
      typeof input === 'object' && input !== null
        ? (input as { format?: unknown }).format
        : undefined;
    return `导入分镜（${mode === 'replace' ? '替换覆盖现有分镜' : '追加'}，${String(format ?? 'csv')}）`;
  }
  if (toolName === 'export_storyboard') {
    const format =
      typeof input === 'object' && input !== null
        ? (input as { format?: unknown }).format
        : undefined;
    return `导出分镜（${String(format ?? 'storyboard')}）`;
  }
  return ACTION_LABELS[toolName] ?? toolName;
}