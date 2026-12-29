import { describe, expect, it } from 'vitest';
import { buildStoryboardView, sceneSnapshotFor } from '@core/storyboard/scene-link';
import { makeScreenplay, heading, makeShot, makeStoryboard } from './helpers';

describe('buildStoryboardView', () => {
  it('分组顺序与场景顺序一致，组内保持数组相对顺序', () => {
    const screenplay = makeScreenplay([heading('h1', '场一'), heading('h2', '场二')]);
    const storyboard = makeStoryboard([
      makeShot({ id: 'a', sceneRef: 'h2', shotNo: '1' }),
      makeShot({ id: 'b', sceneRef: 'h1', shotNo: '1' }),
      makeShot({ id: 'c', sceneRef: 'h1', shotNo: '2' }),
    ]);
    const view = buildStoryboardView(screenplay, storyboard);
    expect(view.groups.map((g) => (g.kind === 'scene' ? g.sceneId : 'unlinked'))).toEqual([
      'h1',
      'h2',
    ]);
    expect(view.groups[0]!.shots.map((s) => s.id)).toEqual(['b', 'c']);
    expect(view.groups[1]!.shots.map((s) => s.id)).toEqual(['a']);
  });

  it('无镜头的场景仍产生空分组', () => {
    const screenplay = makeScreenplay([heading('h1', '场一'), heading('h2', '场二')]);
    const storyboard = makeStoryboard([makeShot({ id: 'a', sceneRef: 'h1' })]);
    const view = buildStoryboardView(screenplay, storyboard);
    expect(view.groups).toHaveLength(2);
    expect(view.groups[1]!.shots).toHaveLength(0);
  });

  it('未关联镜头：null 与指向已删除场景的镜头归入末尾未关联组', () => {
    const screenplay = makeScreenplay([heading('h1', '场一')]);
    const storyboard = makeStoryboard([
      makeShot({ id: 'a', sceneRef: 'h1' }),
      makeShot({ id: 'u1', sceneRef: null }),
      makeShot({ id: 'u2', sceneRef: 'deleted' }),
    ]);
    const view = buildStoryboardView(screenplay, storyboard);
    expect(view.groups).toHaveLength(2);
    const unlinked = view.groups[1]!;
    expect(unlinked.kind).toBe('unlinked');
    expect(unlinked.shots.map((s) => s.id)).toEqual(['u1', 'u2']);
  });

  it('全部关联时不出现未关联组', () => {
    const screenplay = makeScreenplay([heading('h1', '场一')]);
    const storyboard = makeStoryboard([makeShot({ id: 'a', sceneRef: 'h1' })]);
    const view = buildStoryboardView(screenplay, storyboard);
    expect(view.groups).toHaveLength(1);
  });

  it('displayNumber：手写场号优先，缺省用序号', () => {
    const screenplay = makeScreenplay([heading('h1', '场一', '3'), heading('h2', '场二')]);
    const storyboard = makeStoryboard([]);
    const view = buildStoryboardView(screenplay, storyboard);
    const first = view.groups[0]!;
    const second = view.groups[1]!;
    expect(first.kind === 'scene' && first.displayNumber).toBe('3');
    expect(second.kind === 'scene' && second.displayNumber).toBe('2');
  });

  it('计数：linked + unlinked = total，sceneCount 为场景数', () => {
    const screenplay = makeScreenplay([heading('h1', '场一'), heading('h2', '场二')]);
    const storyboard = makeStoryboard([
      makeShot({ id: 'a', sceneRef: 'h1' }),
      makeShot({ id: 'b', sceneRef: 'h1' }),
      makeShot({ id: 'u', sceneRef: null }),
    ]);
    const view = buildStoryboardView(screenplay, storyboard);
    expect(view.totalShots).toBe(3);
    expect(view.linkedShots).toBe(2);
    expect(view.unlinkedShots).toBe(1);
    expect(view.sceneCount).toBe(2);
  });
});

describe('sceneSnapshotFor', () => {
  it('返回存在场景的快照', () => {
    const screenplay = makeScreenplay([heading('h1', '场一')]);
    expect(sceneSnapshotFor(screenplay, 'h1')).toEqual({
      sceneRef: 'h1',
      sceneTitle: '场一',
      sceneOrdinal: 1,
    });
  });

  it('不存在返回 null', () => {
    const screenplay = makeScreenplay([heading('h1', '场一')]);
    expect(sceneSnapshotFor(screenplay, 'missing')).toBeNull();
  });
});
