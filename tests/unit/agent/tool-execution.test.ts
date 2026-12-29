import { describe, expect, it } from 'vitest';
import {
  extractResultStamp,
  summarizeToolForSession,
  summarizeToolResultForModel,
} from '../../../src/main/agent/tool-execution';

describe('工具结果摘要（tool-execution）', () => {
  it('读取工具结果整体回填模型（保留摘要字段）', () => {
    const result = { scriptId: 'sp_1', exists: true, stamp: { mtimeMs: 1, size: 10 }, scenes: [{ id: 's1' }] };
    expect(summarizeToolResultForModel('read_storyboard', result)).toEqual(result);
    expect(summarizeToolResultForModel('list_scripts', { scripts: [] })).toEqual({ scripts: [] });
  });

  it('写工具结果移除完整分镜正文，镜头只保留概要字段', () => {
    const result = {
      stamp: { mtimeMs: 12, size: 100 },
      storyboard: { title: '不该进模型的完整分镜', shots: [] },
      shot: {
        id: 'sh_1',
        sceneRef: null,
        sceneTitle: '',
        shotNo: '1',
        title: '镜头名',
        shotSize: 'medium',
        cameraMove: 'static',
        durationSec: 8,
        description: '完整画面描述不该回填',
        dialogue: '台词不该回填',
      },
    };
    const summarized = summarizeToolResultForModel('add_shot', result) as Record<string, unknown>;
    expect('storyboard' in summarized).toBe(false);
    const shot = summarized.shot as Record<string, unknown>;
    expect(shot.description).toBeUndefined();
    expect(shot.dialogue).toBeUndefined();
    expect(shot.id).toBe('sh_1');
    expect(shot.durationSec).toBe(8);
  });

  it('会话摘要只含数量/动作/新 stamp，不含正文', () => {
    expect(
      summarizeToolForSession('read_script', {}, { scenes: [{ id: 's1' }], stamp: { mtimeMs: 1, size: 10 } }),
    ).toBe('读取剧本（1 场）（新 stamp：mtimeMs=1，size=10）');
    expect(
      summarizeToolForSession('add_shots', {}, { shotIds: ['a', 'b'], stamp: { mtimeMs: 2, size: 20 } }),
    ).toBe('批量添加镜头 2 个（新 stamp：mtimeMs=2，size=20）');
    expect(
      summarizeToolForSession('delete_shots', {}, { deletedIds: ['x'], stamp: { mtimeMs: 3, size: 30 } }),
    ).toBe('删除镜头 1 个（新 stamp：mtimeMs=3，size=30）');
    expect(summarizeToolForSession('breakdown_scene', {}, { candidates: [{ id: 'c1' }] })).toBe(
      '生成拆镜候选 1 个（不写盘）',
    );
    expect(
      summarizeToolForSession('export_storyboard', {}, { relativePath: 'exports/a.csv', bytes: 512 }),
    ).toBe('导出分镜 exports/a.csv（512 字节）');
  });

  it('extractResultStamp 从结果中提取 stamp，缺失返回 null', () => {
    expect(extractResultStamp({ stamp: { mtimeMs: 5, size: 50 } })).toEqual({ mtimeMs: 5, size: 50 });
    expect(extractResultStamp({})).toBeNull();
    expect(extractResultStamp({ stamp: { mtimeMs: 'x', size: 50 } })).toBeNull();
    expect(extractResultStamp(null)).toBeNull();
  });
});
