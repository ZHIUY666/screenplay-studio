import { describe, expect, it } from 'vitest';
import { buildDeclarativeReport } from '@core/plugins/report-templates';
import { validateReportNodes } from '@core/plugins/report-view';
import type {
  PluginReadSnapshot,
  PluginSnapshotScript,
  PluginSnapshotShot,
} from '@shared/plugins';

function snapshot(over: {
  activeScript?: PluginSnapshotScript | null;
  storyboard?: PluginReadSnapshot['storyboard'];
} = {}): PluginReadSnapshot {
  return {
    project: { id: 'p1', name: '示例项目' },
    scripts: [],
    activeScript: over.activeScript ?? null,
    storyboard: over.storyboard ?? null,
  };
}

function shot(over: Partial<PluginSnapshotShot>): PluginSnapshotShot {
  return {
    id: 'shot_1',
    shotNo: '1',
    sceneRef: 'sc_1',
    sceneTitle: '公寓',
    sceneOrdinal: 1,
    title: '开场',
    shotSize: 'closeUp',
    cameraMove: 'push',
    durationSec: 4,
    description: '推门进来',
    dialogue: '',
    note: '',
    ...over,
  };
}

const MAIN_SCRIPT: PluginSnapshotScript = {
  scriptId: 'sp_1',
  fileName: '主剧本.screenplay',
  title: '主剧本',
  text: '',
  scenes: [],
};

describe('storyboard-scene-overview', () => {
  it('无分镜文件时返回信息提示', () => {
    const blocks = buildDeclarativeReport('storyboard-scene-overview', snapshot());
    expect(blocks[0]).toMatchObject({ type: 'heading', text: '分镜场次概览' });
    expect(blocks[1]).toMatchObject({ type: 'alert', tone: 'info' });
  });

  it('按场次聚合镜头数与时长，输出汇总 / 表格 / 有序清单', () => {
    const blocks = buildDeclarativeReport(
      'storyboard-scene-overview',
      snapshot({
        activeScript: MAIN_SCRIPT,
        storyboard: {
          scriptId: 'sp_1',
          title: '主剧本分镜',
          shots: [
            shot({ id: 'shot_1', shotNo: '1', durationSec: 4 }),
            shot({
              id: 'shot_2',
              shotNo: '2',
              durationSec: 6,
              sceneRef: 'sc_2',
              sceneTitle: '街道',
              sceneOrdinal: 2,
            }),
          ],
        },
      }),
    );
    expect(validateReportNodes(blocks).ok).toBe(true);
    const kv = blocks.find((node) => node.type === 'kv');
    expect(kv).toMatchObject({
      type: 'kv',
      items: [
        { label: '场次数', value: '2' },
        { label: '镜头总数', value: '2' },
        { label: '总时长（秒）', value: '10' },
      ],
    });
    const table = blocks.find((node) => node.type === 'table');
    expect(table).toMatchObject({
      type: 'table',
      columns: ['场次', '场次标题', '镜头数', '时长（秒）'],
    });
    expect(blocks.some((node) => node.type === 'list' && node.ordered === true)).toBe(true);
  });

  it('分镜中没有镜头时给出警告提示', () => {
    const blocks = buildDeclarativeReport(
      'storyboard-scene-overview',
      snapshot({ storyboard: { scriptId: 'sp_1', title: '空分镜', shots: [] } }),
    );
    expect(blocks).toContainEqual({ type: 'alert', tone: 'warning', text: '分镜中还没有镜头。' });
  });
});

describe('script-scene-list', () => {
  it('未打开剧本时返回信息提示', () => {
    const blocks = buildDeclarativeReport('script-scene-list', snapshot());
    expect(blocks[1]).toMatchObject({ type: 'alert', tone: 'info' });
  });

  it('按场次输出表格', () => {
    const blocks = buildDeclarativeReport(
      'script-scene-list',
      snapshot({
        activeScript: {
          ...MAIN_SCRIPT,
          scenes: [
            { id: 'sc_1', number: '1', heading: '公寓·夜', ordinal: 1 },
            { id: 'sc_2', number: '2', heading: '街道·日', ordinal: 2 },
          ],
        },
      }),
    );
    expect(validateReportNodes(blocks).ok).toBe(true);
    expect(blocks.find((node) => node.type === 'table')).toMatchObject({
      type: 'table',
      columns: ['场次', '场景标题'],
      rows: [['1', '公寓·夜'], ['2', '街道·日']],
    });
  });

  it('剧本中没有场景时给出警告提示', () => {
    const blocks = buildDeclarativeReport('script-scene-list', snapshot({ activeScript: MAIN_SCRIPT }));
    expect(blocks).toContainEqual({ type: 'alert', tone: 'warning', text: '剧本中还没有场景。' });
  });
});

describe('shot-completeness', () => {
  it('无分镜文件时返回信息提示', () => {
    const blocks = buildDeclarativeReport('shot-completeness', snapshot());
    expect(blocks[1]).toMatchObject({ type: 'alert', tone: 'info' });
  });

  it('缺少镜名 / 场次 / 时长 / 描述的镜头进入待完善表格', () => {
    const blocks = buildDeclarativeReport(
      'shot-completeness',
      snapshot({
        storyboard: {
          scriptId: 'sp_1',
          title: '分镜',
          shots: [shot({ title: '', sceneRef: '', durationSec: 0, description: '' })],
        },
      }),
    );
    const table = blocks.find((node) => node.type === 'table');
    expect(table).toMatchObject({
      type: 'table',
      columns: ['镜头', '待完善项'],
    });
    expect(validateReportNodes(blocks).ok).toBe(true);
  });

  it('所有镜头要素齐全时返回成功提示', () => {
    const blocks = buildDeclarativeReport(
      'shot-completeness',
      snapshot({ storyboard: { scriptId: 'sp_1', title: '分镜', shots: [shot({})] } }),
    );
    expect(blocks).toContainEqual({
      type: 'alert',
      tone: 'success',
      text: '所有镜头都包含镜名、场次、时长与画面描述。',
    });
  });

  it('空分镜返回信息提示', () => {
    const blocks = buildDeclarativeReport(
      'shot-completeness',
      snapshot({ storyboard: { scriptId: 'sp_1', title: '分镜', shots: [] } }),
    );
    expect(blocks).toContainEqual({ type: 'alert', tone: 'info', text: '分镜中还没有镜头可检查。' });
  });
});
