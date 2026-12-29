import { describe, expect, it } from 'vitest';
import {
  createShot,
  deleteShots,
  duplicateShot,
  moveShotWithinGroup,
  moveShotsRelative,
  moveShotsToScene,
  nextShotNo,
  renumberShots,
  reorderShot,
  setStoryboardTitle,
  updateShot,
  validateStoryboardInvariants,
} from '@core/storyboard/operations';
import { syncStoryboardWithScreenplay } from '@core/storyboard/scene-link';
import { makeScreenplay, heading, makeShot, makeStoryboard, sequenceIds } from './helpers';

describe('nextShotNo', () => {
  it('取现有镜号最大整数 + 1，空组为 1', () => {
    expect(nextShotNo([])).toBe('1');
    expect(nextShotNo([makeShot({ shotNo: '1' }), makeShot({ shotNo: '3' })])).toBe('4');
  });

  it('数字加尾字母解析前导整数', () => {
    expect(nextShotNo([makeShot({ shotNo: '12A' }), makeShot({ shotNo: '9' })])).toBe('13');
  });
});

describe('createShot', () => {
  it('追加到分镜末尾，镜号取目标组下一个整数，其余字段为默认值', () => {
    const storyboard = makeStoryboard([
      makeShot({ id: 's1', sceneRef: 'h1', sceneTitle: '场一', sceneOrdinal: 1, shotNo: '1' }),
    ]);
    const result = createShot(storyboard, {
      sceneRef: 'h1',
      sceneTitle: '场一',
      sceneOrdinal: 1,
      newId: sequenceIds('sh'),
      nowMs: 2000,
    });
    expect(result.shotId).toBe('sh_1');
    expect(result.storyboard.shots).toHaveLength(2);
    const added = result.storyboard.shots[1]!;
    expect(added).toMatchObject({
      sceneRef: 'h1',
      sceneTitle: '场一',
      sceneOrdinal: 1,
      shotNo: '2',
      title: '',
      shotSize: 'unspecified',
      cameraMove: 'unspecified',
      durationSec: 0,
      description: '',
      dialogue: '',
      note: '',
      image: null,
    });
    expect(result.storyboard.updatedAtMs).toBe(2000);
  });

  it('未关联组独立取镜号', () => {
    const storyboard = makeStoryboard([makeShot({ id: 'u1', sceneRef: null, shotNo: '1' })]);
    const result = createShot(storyboard, {
      sceneRef: null,
      sceneTitle: '',
      sceneOrdinal: 0,
      newId: sequenceIds('sh'),
      nowMs: 2000,
    });
    expect(result.storyboard.shots[1]!.shotNo).toBe('2');
  });

  it('不修改入参', () => {
    const storyboard = makeStoryboard([makeShot({ id: 's1', shotNo: '1' })]);
    const before = JSON.stringify(storyboard);
    createShot(storyboard, {
      sceneRef: null,
      sceneTitle: '',
      sceneOrdinal: 0,
      newId: sequenceIds('sh'),
      nowMs: 2000,
    });
    expect(JSON.stringify(storyboard)).toBe(before);
  });
});

describe('updateShot', () => {
  it('合并字段并更新时间戳', () => {
    const storyboard = makeStoryboard([makeShot({ id: 's1', title: '旧' })]);
    const updated = updateShot(storyboard, 's1', { title: '新', durationSec: 12 }, 2000);
    expect(updated.shots[0]!.title).toBe('新');
    expect(updated.shots[0]!.durationSec).toBe(12);
    expect(updated.updatedAtMs).toBe(2000);
  });

  it('镜头不存在时返回原引用', () => {
    const storyboard = makeStoryboard([makeShot({ id: 's1' })]);
    expect(updateShot(storyboard, 'missing', { title: 'x' }, 2000)).toBe(storyboard);
  });
});

describe('deleteShots', () => {
  it('删除指定镜头', () => {
    const storyboard = makeStoryboard([
      makeShot({ id: 'a' }),
      makeShot({ id: 'b' }),
      makeShot({ id: 'c' }),
    ]);
    const next = deleteShots(storyboard, ['b', 'c'], 2000);
    expect(next.shots.map((s) => s.id)).toEqual(['a']);
    expect(next.updatedAtMs).toBe(2000);
  });

  it('未删除任何镜头时返回原引用', () => {
    const storyboard = makeStoryboard([makeShot({ id: 'a' })]);
    expect(deleteShots(storyboard, ['nope'], 2000)).toBe(storyboard);
  });
});

describe('duplicateShot', () => {
  it('副本紧接源镜头之后，使用新 id，标题加「副本」，图片复用', () => {
    const storyboard = makeStoryboard([
      makeShot({
        id: 'src',
        sceneRef: 'h1',
        sceneTitle: '场一',
        sceneOrdinal: 1,
        title: '开场',
        shotNo: '1',
        image: 'sh_src.png',
      }),
    ]);
    const result = duplicateShot(storyboard, 'src', sequenceIds('sh'), 2000);
    expect(result).not.toBeNull();
    if (!result) return;
    expect(result.storyboard.shots).toHaveLength(2);
    const copy = result.storyboard.shots[1]!;
    expect(copy.id).toBe('sh_1');
    expect(copy.title).toBe('开场 副本');
    expect(copy.shotNo).toBe('2');
    expect(copy.image).toBe('sh_src.png');
    expect(copy.sceneRef).toBe('h1');
  });

  it('源标题为空时副本名也为空', () => {
    const storyboard = makeStoryboard([makeShot({ id: 'src', title: '' })]);
    const result = duplicateShot(storyboard, 'src', sequenceIds('sh'), 2000);
    expect(result!.storyboard.shots[1]!.title).toBe('');
  });

  it('源镜头不存在返回 null', () => {
    const storyboard = makeStoryboard([makeShot({ id: 'src' })]);
    expect(duplicateShot(storyboard, 'missing', sequenceIds('sh'), 2000)).toBeNull();
  });
});

describe('moveShotWithinGroup', () => {
  it('同组内上移 / 下移交换相邻镜头', () => {
    const storyboard = makeStoryboard([
      makeShot({ id: 'a', sceneRef: 'h1', shotNo: '1' }),
      makeShot({ id: 'b', sceneRef: 'h1', shotNo: '2' }),
    ]);
    const up = moveShotWithinGroup(storyboard, 'b', 'up', 2000);
    expect(up!.shots.map((s) => s.id)).toEqual(['b', 'a']);
    const down = moveShotWithinGroup(storyboard, 'a', 'down', 2000);
    expect(down!.shots.map((s) => s.id)).toEqual(['b', 'a']);
  });

  it('组首上移 / 组尾下移返回 null', () => {
    const storyboard = makeStoryboard([
      makeShot({ id: 'a', sceneRef: 'h1', shotNo: '1' }),
      makeShot({ id: 'b', sceneRef: 'h1', shotNo: '2' }),
    ]);
    expect(moveShotWithinGroup(storyboard, 'a', 'up', 2000)).toBeNull();
    expect(moveShotWithinGroup(storyboard, 'b', 'down', 2000)).toBeNull();
  });

  it('跨组不交换：未关联镜头在数组下方不与场景镜头交换', () => {
    const storyboard = makeStoryboard([
      makeShot({ id: 'a', sceneRef: 'h1', shotNo: '1' }),
      makeShot({ id: 'u', sceneRef: null, shotNo: '1' }),
    ]);
    expect(moveShotWithinGroup(storyboard, 'u', 'up', 2000)).toBeNull();
  });
});

describe('reorderShot', () => {
  it('同组内移动到目标前 / 后', () => {
    const storyboard = makeStoryboard([
      makeShot({ id: 'a', sceneRef: 'h1' }),
      makeShot({ id: 'b', sceneRef: 'h1' }),
      makeShot({ id: 'c', sceneRef: 'h1' }),
    ]);
    const before = reorderShot(storyboard, 'c', 'a', 'before', 2000);
    expect(before!.shots.map((s) => s.id)).toEqual(['c', 'a', 'b']);
    const after = reorderShot(storyboard, 'c', 'b', 'after', 2000);
    expect(after!.shots.map((s) => s.id)).toEqual(['a', 'b', 'c']);
  });

  it('自身或目标不存在返回 null', () => {
    const storyboard = makeStoryboard([
      makeShot({ id: 'a', sceneRef: 'h1' }),
      makeShot({ id: 'u', sceneRef: null }),
    ]);
    expect(reorderShot(storyboard, 'a', 'a', 'before', 2000)).toBeNull();
    expect(reorderShot(storyboard, 'a', 'missing', 'after', 2000)).toBeNull();
  });

  it('跨组拖拽：迁入目标镜头所在场次，更新场次快照并按目标组补冲突镜号', () => {
    const storyboard = makeStoryboard([
      makeShot({ id: 'a', sceneRef: 'h1', sceneTitle: '场一', sceneOrdinal: 1, shotNo: '2' }),
      makeShot({ id: 'b', sceneRef: 'h2', sceneTitle: '场二', sceneOrdinal: 2, shotNo: '1' }),
      makeShot({ id: 'c', sceneRef: 'h2', sceneTitle: '场二', sceneOrdinal: 2, shotNo: '2' }),
      makeShot({ id: 'u', sceneRef: null, sceneTitle: '', sceneOrdinal: 0, shotNo: '9' }),
    ]);
    const after = reorderShot(storyboard, 'a', 'b', 'after', 2000);
    expect(after!.shots.map((s) => s.id)).toEqual(['b', 'a', 'c', 'u']);
    const moved = after!.shots[1]!;
    expect(moved.sceneRef).toBe('h2');
    expect(moved.sceneTitle).toBe('场二');
    expect(moved.sceneOrdinal).toBe(2);
    expect(moved.shotNo).toBe('3');

    const before = reorderShot(storyboard, 'u', 'c', 'before', 2000);
    expect(before!.shots.map((s) => s.id)).toEqual(['a', 'b', 'u', 'c']);
    expect(before!.shots[2]!.sceneRef).toBe('h2');
    expect(before!.shots[2]!.shotNo).toBe('9');
  });
});

describe('moveShotsToScene', () => {
  it('选中镜头按原顺序移到目标组末尾，冲突镜号补号', () => {
    const storyboard = makeStoryboard([
      makeShot({ id: 'x', sceneRef: 'h1', shotNo: '1' }),
      makeShot({ id: 'y', sceneRef: 'h1', shotNo: '2' }),
      makeShot({ id: 'z', sceneRef: null, shotNo: '1' }),
    ]);
    const next = moveShotsToScene(
      storyboard,
      ['z'],
      { sceneRef: 'h1', sceneTitle: '场一', sceneOrdinal: 1 },
      2000,
    );
    expect(next.shots.map((s) => s.id)).toEqual(['x', 'y', 'z']);
    expect(next.shots[2]!.shotNo).toBe('3');
    expect(next.shots[2]!.sceneTitle).toBe('场一');
  });

  it('保留原镜号：目标组无冲突时不改号', () => {
    const storyboard = makeStoryboard([
      makeShot({ id: 'x', sceneRef: 'h1', shotNo: '5' }),
      makeShot({ id: 'z', sceneRef: null, shotNo: '9' }),
    ]);
    const next = moveShotsToScene(
      storyboard,
      ['z'],
      { sceneRef: 'h1', sceneTitle: '场一', sceneOrdinal: 1 },
      2000,
    );
    expect(next.shots[1]!.shotNo).toBe('9');
  });
});

describe('renumberShots', () => {
  it('各组重排为 1..n，未关联组从 1 起', () => {
    const screenplay = makeScreenplay([heading('h1', '场一'), heading('h2', '场二')]);
    const storyboard = makeStoryboard([
      makeShot({ id: 'a', sceneRef: 'h1', shotNo: '9' }),
      makeShot({ id: 'b', sceneRef: 'h2', shotNo: '7' }),
      makeShot({ id: 'c', sceneRef: 'h1', shotNo: '4' }),
      makeShot({ id: 'u', sceneRef: null, shotNo: '3' }),
    ]);
    const next = renumberShots(storyboard, screenplay, 2000);
    const byId = Object.fromEntries(next.shots.map((s) => [s.id, s.shotNo]));
    expect(byId).toEqual({ a: '1', c: '2', b: '1', u: '1' });
  });
});

describe('setStoryboardTitle', () => {
  it('去首尾空白并截断到上限', () => {
    const storyboard = makeStoryboard([]);
    const next = setStoryboardTitle(storyboard, '   很长的标题'.repeat(20), 2000);
    expect(next.title).toBe(next.title.trim());
    expect(next.title.length).toBeLessThanOrEqual(80);
    expect(next.updatedAtMs).toBe(2000);
  });
});

describe('validateStoryboardInvariants', () => {
  it('合法分镜无违规', () => {
    expect(validateStoryboardInvariants(makeStoryboard([makeShot({ id: 'sh_a' })]))).toEqual([]);
  });

  it('重复 id、坏枚举、坏图片名、超长标题均报违规', () => {
    const storyboard = makeStoryboard([
      makeShot({ id: 'sh_dup', shotSize: 'bad' as never, image: 'bad name.png' }),
      makeShot({ id: 'sh_dup', title: 'x'.repeat(61) }),
    ]);
    const issues = validateStoryboardInvariants(storyboard);
    expect(issues.length).toBeGreaterThanOrEqual(4);
  });
});

describe('syncStoryboardWithScreenplay', () => {
  it('仍关联的镜头刷新标题与序号快照', () => {
    const screenplay = makeScreenplay([heading('h1', '新标题')]);
    const storyboard = makeStoryboard([
      makeShot({ id: 's1', sceneRef: 'h1', sceneTitle: '旧标题', sceneOrdinal: 1 }),
    ]);
    const next = syncStoryboardWithScreenplay(storyboard, screenplay);
    expect(next.shots[0]!.sceneTitle).toBe('新标题');
    expect(next.shots[0]!.sceneOrdinal).toBe(1);
    expect(next.updatedAtMs).toBe(1000);
  });

  it('场景被删除后镜头保持快照不变', () => {
    const screenplay = makeScreenplay([]);
    const storyboard = makeStoryboard([
      makeShot({ id: 's1', sceneRef: 'gone', sceneTitle: '旧标题', sceneOrdinal: 2 }),
    ]);
    const next = syncStoryboardWithScreenplay(storyboard, screenplay);
    expect(next.shots[0]!.sceneTitle).toBe('旧标题');
    expect(next.shots[0]!.sceneOrdinal).toBe(2);
  });

  it('不修改入参', () => {
    const screenplay = makeScreenplay([heading('h1', '新标题')]);
    const storyboard = makeStoryboard([
      makeShot({ id: 's1', sceneRef: 'h1', sceneTitle: '旧标题' }),
    ]);
    const before = JSON.stringify(storyboard);
    syncStoryboardWithScreenplay(storyboard, screenplay);
    expect(JSON.stringify(storyboard)).toBe(before);
  });
});

describe('moveShotsRelative', () => {
  it('多选同组重排：保持输入相对顺序，原镜号不变', () => {
    const storyboard = makeStoryboard([
      makeShot({ id: 'a', sceneRef: 'h1', shotNo: '1' }),
      makeShot({ id: 'b', sceneRef: 'h1', shotNo: '2' }),
      makeShot({ id: 'c', sceneRef: 'h1', shotNo: '3' }),
    ]);
    const next = moveShotsRelative(storyboard, ['c', 'a'], 'b', 'before', 2000);
    expect(next!.shots.map((s) => s.id)).toEqual(['c', 'a', 'b']);
    expect(next!.shots.map((s) => s.shotNo)).toEqual(['3', '1', '2']);
    expect(next!.updatedAtMs).toBe(2000);
  });

  it('多选跨场插入：整组迁入目标场次并刷新快照，保持相对顺序', () => {
    const storyboard = makeStoryboard([
      makeShot({ id: 'a1', sceneRef: 'h1', sceneTitle: '场一', sceneOrdinal: 1, shotNo: '1' }),
      makeShot({ id: 'a2', sceneRef: 'h1', sceneTitle: '场一', sceneOrdinal: 1, shotNo: '2' }),
      makeShot({ id: 'b', sceneRef: 'h2', sceneTitle: '场二', sceneOrdinal: 2, shotNo: '1' }),
    ]);
    const next = moveShotsRelative(storyboard, ['a2', 'a1'], 'b', 'before', 2000);
    expect(next!.shots.map((s) => s.id)).toEqual(['a2', 'a1', 'b']);
    for (const shot of next!.shots.slice(0, 2)) {
      expect(shot.sceneRef).toBe('h2');
      expect(shot.sceneTitle).toBe('场二');
      expect(shot.sceneOrdinal).toBe(2);
    }
  });

  it('跨场镜号冲突时按目标组补号，无冲突保留原镜号', () => {
    const storyboard = makeStoryboard([
      makeShot({ id: 'a', sceneRef: 'h1', sceneTitle: '场一', sceneOrdinal: 1, shotNo: '1' }),
      makeShot({ id: 'b', sceneRef: 'h2', sceneTitle: '场二', sceneOrdinal: 2, shotNo: '1' }),
      makeShot({ id: 'c', sceneRef: 'h2', sceneTitle: '场二', sceneOrdinal: 2, shotNo: '2' }),
    ]);
    const next = moveShotsRelative(storyboard, ['a'], 'c', 'after', 2000);
    expect(next!.shots.map((s) => s.id)).toEqual(['b', 'c', 'a']);
    expect(next!.shots[2]!.shotNo).toBe('3');
  });

  it('目标不存在 / 列表为空 / 包含目标自身 / 无有效源返回 null', () => {
    const storyboard = makeStoryboard([
      makeShot({ id: 'a', sceneRef: 'h1' }),
      makeShot({ id: 'b', sceneRef: 'h1' }),
    ]);
    expect(moveShotsRelative(storyboard, ['a'], 'missing', 'before', 2000)).toBeNull();
    expect(moveShotsRelative(storyboard, [], 'a', 'before', 2000)).toBeNull();
    expect(moveShotsRelative(storyboard, ['a', 'b'], 'b', 'before', 2000)).toBeNull();
    expect(moveShotsRelative(storyboard, ['ghost'], 'a', 'before', 2000)).toBeNull();
  });

  it('去重后保持输入顺序', () => {
    const storyboard = makeStoryboard([
      makeShot({ id: 'a', sceneRef: 'h1', shotNo: '1' }),
      makeShot({ id: 'b', sceneRef: 'h1', shotNo: '2' }),
      makeShot({ id: 'c', sceneRef: 'h1', shotNo: '3' }),
    ]);
    const next = moveShotsRelative(storyboard, ['c', 'c', 'a'], 'b', 'after', 2000);
    expect(next!.shots.map((s) => s.id)).toEqual(['b', 'c', 'a']);
  });
});
