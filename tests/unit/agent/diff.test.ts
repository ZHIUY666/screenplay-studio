import { describe, expect, it } from 'vitest';
import {
  buildProposalDiff,
  computeStoryboardDiffChanges,
  describeToolAction,
} from '@core/agent/diff';
import type { Storyboard, StoryboardShot } from '@core/storyboard';

function makeShot(overrides: Partial<StoryboardShot> & { readonly id: string }): StoryboardShot {
  return {
    sceneRef: null,
    sceneTitle: '',
    sceneOrdinal: 0,
    shotNo: '1',
    title: '镜头',
    shotSize: 'unspecified',
    cameraMove: 'unspecified',
    durationSec: 5,
    description: '',
    dialogue: '',
    note: '',
    image: null,
    ...overrides,
  };
}

function makeStoryboard(title: string, shots: readonly StoryboardShot[]): Storyboard {
  return {
    format: 'storyboard',
    version: 1,
    id: 'sb_1',
    scriptId: 'sp_1',
    scriptTitle: '测试剧本',
    title,
    updatedAtMs: 1_000,
    shots,
  };
}

describe('分镜结构化 Diff（diff.ts）', () => {
  it('识别新增镜头', () => {
    const before = makeStoryboard('旧标题', [makeShot({ id: 'sh_a' })]);
    const after = makeStoryboard('旧标题', [
      makeShot({ id: 'sh_a' }),
      makeShot({ id: 'sh_b', title: '新镜头' }),
    ]);
    const changes = computeStoryboardDiffChanges(before, after);
    expect(changes).toHaveLength(1);
    expect(changes[0]!.kind).toBe('added');
    expect(changes[0]!.shotId).toBe('sh_b');
  });

  it('识别删除镜头', () => {
    const before = makeStoryboard('旧标题', [
      makeShot({ id: 'sh_a' }),
      makeShot({ id: 'sh_b' }),
    ]);
    const after = makeStoryboard('旧标题', [makeShot({ id: 'sh_a' })]);
    const changes = computeStoryboardDiffChanges(before, after);
    expect(changes).toHaveLength(1);
    expect(changes[0]!.kind).toBe('removed');
    expect(changes[0]!.shotId).toBe('sh_b');
  });

  it('识别字段修改', () => {
    const before = makeStoryboard('旧标题', [
      makeShot({ id: 'sh_a', description: '旧画面' }),
    ]);
    const after = makeStoryboard('旧标题', [
      makeShot({ id: 'sh_a', description: '新画面' }),
    ]);
    const changes = computeStoryboardDiffChanges(before, after);
    expect(changes).toHaveLength(1);
    expect(changes[0]!.kind).toBe('changed');
    const fields = changes[0]!.fields;
    expect(fields.some((field) => field.field === 'description')).toBe(true);
  });

  it('仅顺序变化识别为移动', () => {
    const first = makeShot({ id: 'sh_a', shotNo: '1' });
    const second = makeShot({ id: 'sh_b', shotNo: '2' });
    const before = makeStoryboard('旧标题', [first, second]);
    const after = makeStoryboard('旧标题', [second, first]);
    const changes = computeStoryboardDiffChanges(before, after);
    expect(changes).toHaveLength(2);
    expect(changes.every((change) => change.kind === 'moved')).toBe(true);
  });

  it('构建 Diff：标题变更、时长统计与备份标记', () => {
    const before = makeStoryboard('旧分镜标题', [
      makeShot({ id: 'sh_a', durationSec: 10 }),
    ]);
    const after = makeStoryboard('新分镜标题', [
      makeShot({ id: 'sh_a', durationSec: 15 }),
    ]);
    const diff = buildProposalDiff({
      toolName: 'set_storyboard_title',
      action: '修改分镜标题',
      scriptId: 'sp_1',
      before,
      after,
      backupPlanned: true,
    });
    expect(diff.titleChange).toEqual({
      field: 'title',
      label: '分镜标题',
      before: '旧分镜标题',
      after: '新分镜标题',
    });
    expect(diff.summary.totalBefore).toBe(1);
    expect(diff.summary.totalAfter).toBe(1);
    expect(diff.summary.durationBeforeSec).toBe(10);
    expect(diff.summary.durationAfterSec).toBe(15);
    expect(diff.backupPlanned).toBe(true);
    expect(diff.target.kind).toBe('storyboard');
  });

  it('超过变更条数上限时 omittedChanges 记录未列出数量', () => {
    const before = makeStoryboard('标题', []);
    const after = makeStoryboard(
      '标题',
      Array.from({ length: 65 }, (_, index) =>
        makeShot({ id: `sh_${index}`, shotNo: String(index + 1) }),
      ),
    );
    const diff = buildProposalDiff({
      toolName: 'add_shots',
      action: '批量添加镜头',
      scriptId: 'sp_1',
      before,
      after,
      backupPlanned: false,
    });
    expect(diff.changes).toHaveLength(60);
    expect(diff.omittedChanges).toBe(5);
  });

  it('导出 Diff：目标为 export，不带镜头变更', () => {
    const before = makeStoryboard('标题', [makeShot({ id: 'sh_a' })]);
    const diff = buildProposalDiff({
      toolName: 'export_storyboard',
      action: '导出分镜（csv）',
      scriptId: 'sp_1',
      before,
      after: null,
      backupPlanned: false,
      exportInfo: { fileName: '分镜.csv', format: 'csv', bytes: 2048, overwrite: false },
    });
    expect(diff.target.kind).toBe('export');
    expect(diff.target.fileName).toBe('分镜.csv');
    expect(diff.changes).toHaveLength(0);
    expect(diff.omittedChanges).toBe(0);
    expect(diff.exportInfo).toEqual({
      fileName: '分镜.csv',
      format: 'csv',
      bytes: 2048,
      overwrite: false,
    });
  });

  it('无文件变更：目标为 none 并附带不写盘提示', () => {
    const diff = buildProposalDiff({
      toolName: 'breakdown_scene',
      action: '生成拆镜候选（不写盘）',
      scriptId: 'sp_1',
      before: null,
      after: null,
      backupPlanned: false,
    });
    expect(diff.target.kind).toBe('none');
    expect(diff.warnings).toContain('该工具不会修改磁盘上的分镜文件');
  });

  it('describeToolAction 按工具与参数生成可读动作标题', () => {
    expect(describeToolAction('import_storyboard', { mode: 'replace', format: 'csv' })).toBe(
      '导入分镜（替换覆盖现有分镜，csv）',
    );
    expect(describeToolAction('import_storyboard', { mode: 'append', format: 'xlsx' })).toBe(
      '导入分镜（追加，xlsx）',
    );
    expect(describeToolAction('export_storyboard', { format: 'xlsx' })).toBe('导出分镜（xlsx）');
    expect(describeToolAction('set_storyboard_title', {})).toBe('修改分镜标题');
    expect(describeToolAction('unknown_tool', {})).toBe('unknown_tool');
  });
});
