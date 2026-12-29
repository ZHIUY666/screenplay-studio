import { describe, expect, it } from 'vitest';
import { buildStoryboardView } from '@core/storyboard/scene-link';
import {
  EMPTY_STORYBOARD_FILTER,
  filterStoryboardView,
  isStoryboardFilterActive,
  matchesStoryboardFilter,
  type StoryboardFilter,
} from '@core/storyboard/filter';
import { makeScreenplay, heading, makeShot, makeStoryboard } from './helpers';

function buildView() {
  const screenplay = makeScreenplay([heading('h1', '场一'), heading('h2', '场二')]);
  const storyboard = makeStoryboard([
    makeShot({ id: 'a', sceneRef: 'h1', title: '咖啡', description: '推开门', image: 'sh_a.png' }),
    makeShot({ id: 'b', sceneRef: 'h1', title: '走廊', dialogue: '你好', shotSize: 'closeUp' }),
    makeShot({ id: 'u', sceneRef: null, title: '杂项', note: '备注文本' }),
  ]);
  return { screenplay, storyboard, view: buildStoryboardView(screenplay, storyboard) };
}

describe('isStoryboardFilterActive', () => {
  it('空筛选不激活', () => {
    expect(isStoryboardFilterActive(EMPTY_STORYBOARD_FILTER)).toBe(false);
  });

  it('关键词 / 任一非 all 筛选即激活', () => {
    expect(isStoryboardFilterActive({ ...EMPTY_STORYBOARD_FILTER, query: ' 咖啡 ' })).toBe(true);
    expect(isStoryboardFilterActive({ ...EMPTY_STORYBOARD_FILTER, shotSize: 'closeUp' })).toBe(
      true,
    );
    expect(isStoryboardFilterActive({ ...EMPTY_STORYBOARD_FILTER, cameraMove: 'push' })).toBe(true);
    expect(isStoryboardFilterActive({ ...EMPTY_STORYBOARD_FILTER, image: 'withImage' })).toBe(true);
  });
});

describe('matchesStoryboardFilter', () => {
  it('关键词大小写不敏感匹配镜名 / 画面 / 台词 / 备注 / 镜号', () => {
    const { view } = buildView();
    const shot = view.groups[0]!.shots[0]!;
    expect(matchesStoryboardFilter(shot, { ...EMPTY_STORYBOARD_FILTER, query: 'COFFEE' })).toBe(
      false,
    );
    expect(matchesStoryboardFilter(shot, { ...EMPTY_STORYBOARD_FILTER, query: '咖啡' })).toBe(true);
    expect(matchesStoryboardFilter(shot, { ...EMPTY_STORYBOARD_FILTER, query: '推开' })).toBe(true);
    const dialogueShot = view.groups[0]!.shots[1]!;
    expect(
      matchesStoryboardFilter(dialogueShot, { ...EMPTY_STORYBOARD_FILTER, query: '你好' }),
    ).toBe(true);
    const noteShot = view.groups[2]!.shots[0]!;
    expect(matchesStoryboardFilter(noteShot, { ...EMPTY_STORYBOARD_FILTER, query: '备注' })).toBe(
      true,
    );
  });

  it('景别 / 运镜 / 图片精确匹配', () => {
    const { view } = buildView();
    const shot = view.groups[0]!.shots[0]!;
    const closeUp = view.groups[0]!.shots[1]!;
    expect(matchesStoryboardFilter(shot, { ...EMPTY_STORYBOARD_FILTER, image: 'withImage' })).toBe(
      true,
    );
    expect(
      matchesStoryboardFilter(shot, { ...EMPTY_STORYBOARD_FILTER, image: 'withoutImage' }),
    ).toBe(false);
    expect(
      matchesStoryboardFilter(closeUp, { ...EMPTY_STORYBOARD_FILTER, shotSize: 'closeUp' }),
    ).toBe(true);
    expect(matchesStoryboardFilter(shot, { ...EMPTY_STORYBOARD_FILTER, shotSize: 'closeUp' })).toBe(
      false,
    );
  });
});

describe('filterStoryboardView', () => {
  it('未激活时原样返回全部分组（含空组），visible = total', () => {
    const { view } = buildView();
    const result = filterStoryboardView(view, EMPTY_STORYBOARD_FILTER);
    expect(result.active).toBe(false);
    expect(result.groups).toBe(view.groups);
    expect(result.visibleShots).toBe(view.totalShots);
    expect(result.totalShots).toBe(3);
  });

  it('激活时隐藏无匹配镜头的分组，visible 为匹配总数', () => {
    const { view } = buildView();
    const filter: StoryboardFilter = { ...EMPTY_STORYBOARD_FILTER, query: '咖啡' };
    const result = filterStoryboardView(view, filter);
    expect(result.active).toBe(true);
    expect(result.visibleShots).toBe(1);
    expect(result.groups).toHaveLength(1);
    expect(result.groups[0]!.kind).toBe('scene');
  });

  it('图片筛选只保留有图 / 无图镜头', () => {
    const { view } = buildView();
    const withImage = filterStoryboardView(view, {
      ...EMPTY_STORYBOARD_FILTER,
      image: 'withImage',
    });
    expect(withImage.visibleShots).toBe(1);
    const withoutImage = filterStoryboardView(view, {
      ...EMPTY_STORYBOARD_FILTER,
      image: 'withoutImage',
    });
    expect(withoutImage.visibleShots).toBe(2);
  });
});
