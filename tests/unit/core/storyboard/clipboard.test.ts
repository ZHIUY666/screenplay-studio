import { describe, expect, it } from 'vitest';
import { parseClipboardShots } from '@core/storyboard/clipboard';

describe('parseClipboardShots', () => {
  it('TSV 表头按列名映射，中文枚举与时长正常解析', () => {
    const text = [
      '镜名\t景别\t运镜\t时长\t画面描述\t台词\t备注\t场次标题\t场次序号\t镜号\t图片',
      '开场\t近景\t推\t4\t推门进来\t你好\t小心\t公寓\t2\t1\t',
    ].join('\n');
    const result = parseClipboardShots(text);
    expect(result.diagnostics).toEqual([]);
    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0]).toMatchObject({
      sceneRef: null,
      sceneTitle: '公寓',
      sceneOrdinal: 2,
      shotNo: '1',
      title: '开场',
      shotSize: 'closeUp',
      cameraMove: 'push',
      durationSec: 4,
      description: '推门进来',
      dialogue: '你好',
      note: '小心',
    });
  });

  it('无表头但每行 11 列按位置映射', () => {
    const text = ['2,公寓,1,过场,中景,跟,6,画面,,备注,'].join('\n');
    const result = parseClipboardShots(text);
    expect(result.diagnostics).toEqual([]);
    expect(result.candidates[0]).toMatchObject({
      sceneOrdinal: 2,
      sceneTitle: '公寓',
      shotNo: '1',
      title: '过场',
      shotSize: 'medium',
      cameraMove: 'follow',
      durationSec: 6,
      description: '画面',
      note: '备注',
    });
  });

  it('单列纯文本每行作为一条画面描述候选', () => {
    const text = ['第一行画面', '第二行画面'].join('\n');
    const result = parseClipboardShots(text);
    expect(result.diagnostics).toEqual([]);
    expect(result.candidates).toHaveLength(2);
    expect(result.candidates[0]).toMatchObject({
      description: '第一行画面',
      title: '第一行画面',
      shotSize: 'unspecified',
      cameraMove: 'unspecified',
      durationSec: 3,
    });
    expect(result.candidates[1]!.title).toBe('第二行画面');
  });

  it('时长：空 → 3；非数字 → 3 并记诊断；负数 → 0；超上限 → 3600', () => {
    const text = ['镜名\t时长\t画面描述', 'a\t\tx', 'b\tabc\ty', 'c\t-5\tz', 'd\t5000\tw'].join(
      '\n',
    );
    const result = parseClipboardShots(text);
    const [a, b, c, d] = result.candidates;
    expect(a!.durationSec).toBe(3);
    expect(b!.durationSec).toBe(3);
    expect(c!.durationSec).toBe(0);
    expect(d!.durationSec).toBe(3600);
    expect(result.diagnostics.length).toBe(3);
  });

  it('非法枚举记诊断并回退 unspecified', () => {
    const text = ['镜名\t景别\t画面描述', 'x\t特大远景\ty'].join('\n');
    const result = parseClipboardShots(text);
    expect(result.candidates[0]!.shotSize).toBe('unspecified');
    expect(result.diagnostics.some((d) => d.includes('景别'))).toBe(true);
  });

  it('镜名为空时取描述前 16 字兜底', () => {
    const text = ['镜名\t画面描述', `\t${'一'.repeat(20)}`].join('\n');
    const result = parseClipboardShots(text);
    expect(result.candidates[0]!.title).toBe(`${'一'.repeat(16)}…`);
  });

  it('无法识别的格式返回错误诊断且无候选', () => {
    const result = parseClipboardShots('只有,两列,内容');
    expect(result.candidates).toEqual([]);
    expect(result.diagnostics.some((d) => d.includes('无法识别'))).toBe(true);
  });

  it('空内容返回诊断', () => {
    expect(parseClipboardShots('   ').candidates).toEqual([]);
    expect(parseClipboardShots('').diagnostics.length).toBeGreaterThan(0);
  });

  it('超过 200 行截断并记诊断', () => {
    const lines = Array.from({ length: 205 }, (_, i) => `画面 ${i}`);
    const result = parseClipboardShots(lines.join('\n'));
    expect(result.candidates).toHaveLength(200);
    expect(result.diagnostics.some((d) => d.includes('200'))).toBe(true);
  });
});
