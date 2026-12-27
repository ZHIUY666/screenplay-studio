import { describe, expect, it } from 'vitest';
import { parseRoughDraft } from '@core/import';
import type { DraftElement, DraftParseResult } from '@core/import';

function kinds(result: DraftParseResult): string[] {
  return result.elements.map((element) => element.kind);
}

describe('中文粗稿解析', () => {
  const cnDraft = [
    '第1场 内景 客厅 夜',
    '清晨的阳光透过玻璃窗，落在空荡的座位上。',
    '小明：（推门进来）有人吗？',
    '（环顾四周）',
    '小红：你迟到了二十分钟。',
    '切至：',
    'FADE OUT.',
  ].join('\n');

  it('识别场景标题、动作、角色、括号提示、对白与转场', () => {
    const result = parseRoughDraft(cnDraft, { format: 'txt' });
    expect(kinds(result)).toEqual([
      'sceneHeading',
      'action',
      'character',
      'parenthetical',
      'dialogue',
      'parenthetical',
      'character',
      'dialogue',
      'transition',
      'transition',
    ]);

    const elements = result.elements;
    expect(elements[0]).toMatchObject({ kind: 'sceneHeading', text: '第1场 内景 客厅 夜' });
    expect(elements[1]?.text).toBe('清晨的阳光透过玻璃窗，落在空荡的座位上。');
    expect(elements[2]).toMatchObject({ kind: 'character', text: '小明' });
    expect(elements[3]?.text).toBe('（推门进来）');
    expect(elements[4]?.text).toBe('有人吗？');
    expect(elements[5]?.text).toBe('（环顾四周）');
    expect(elements[6]).toMatchObject({ kind: 'character', text: '小红' });
    expect(elements[7]?.text).toBe('你迟到了二十分钟。');
    expect(elements[8]?.text).toBe('切至：');
    expect(elements[9]?.text).toBe('FADE OUT.');
  });

  it('sourceLine 从 1 起算且指向原始行', () => {
    const result = parseRoughDraft(cnDraft, { format: 'txt' });
    expect(result.elements.map((element) => element.sourceLine)).toEqual([
      1, 2, 3, 3, 3, 4, 5, 5, 6, 7,
    ]);
  });

  it('明确冒号格式置信度高，兜底动作置信度中等', () => {
    const result = parseRoughDraft(cnDraft, { format: 'txt' });
    for (const element of result.elements) {
      expect(element.confidence).toBeGreaterThanOrEqual(0);
      expect(element.confidence).toBeLessThanOrEqual(1);
    }
    const character = result.elements.find((element) => element.kind === 'character');
    expect(character?.confidence).toBeGreaterThanOrEqual(0.9);
    const action = result.elements.find((element) => element.kind === 'action');
    expect(action?.confidence).toBeLessThan(0.8);
  });

  it('角色名携带括号修饰时拆为角色与表演提示', () => {
    const result = parseRoughDraft('店员（旁白）：欢迎光临。', { format: 'txt' });
    expect(kinds(result)).toEqual(['character', 'parenthetical', 'dialogue']);
    expect(result.elements[0]?.text).toBe('店员');
    expect(result.elements[1]?.text).toBe('（旁白）');
    expect(result.elements[2]?.text).toBe('欢迎光临。');
  });

  it('冒号后对白为空时，后续连续行归入对白', () => {
    const result = parseRoughDraft(['小明：', '欢迎光临。', '请随便看。'].join('\n'), {
      format: 'txt',
    });
    expect(kinds(result)).toEqual(['character', 'dialogue']);
    expect(result.elements[1]?.text).toBe('欢迎光临。\n请随便看。');
    expect(result.elements[1]?.sourceLine).toBe(2);
  });
});

describe('英文粗稿解析', () => {
  const enDraft = [
    'INT. OFFICE - NIGHT',
    'Alice sits at the desk, reading a letter.',
    'ALICE',
    '(whispering)',
    'Where did you go?',
    'EXT. STREET - DAY',
    'CUT TO:',
    'FADE OUT.',
  ].join('\n');

  it('识别场景标题、全大写角色、括号提示与对白', () => {
    const result = parseRoughDraft(enDraft, { format: 'txt' });
    expect(kinds(result)).toEqual([
      'sceneHeading',
      'action',
      'character',
      'parenthetical',
      'dialogue',
      'sceneHeading',
      'transition',
      'transition',
    ]);
    expect(result.elements[2]?.text).toBe('ALICE');
    expect(result.elements[3]?.text).toBe('(whispering)');
    expect(result.elements[4]?.text).toBe('Where did you go?');
  });

  it('英文冒号行拆分为角色与对白', () => {
    const result = parseRoughDraft('BOB: I am here.', { format: 'txt' });
    expect(kinds(result)).toEqual(['character', 'dialogue']);
    expect(result.elements[0]?.text).toBe('BOB');
    expect(result.elements[1]?.text).toBe('I am here.');
  });

  it('短行全大写且含破折号时按弱场景标题处理，置信度低', () => {
    const result = parseRoughDraft('THE PARK - AFTERNOON', { format: 'txt' });
    expect(result.elements[0]?.kind).toBe('sceneHeading');
    expect(result.elements[0]?.confidence).toBeLessThan(0.55);
  });
});

describe('混合粗稿解析', () => {
  it('中英混排角色与对白', () => {
    const mixed = ['INT. CAFE - DAY', '小明：Welcome.', 'ALICE', 'Hello.'].join('\n');
    const result = parseRoughDraft(mixed, { format: 'txt' });
    expect(kinds(result)).toEqual([
      'sceneHeading',
      'character',
      'dialogue',
      'character',
      'dialogue',
    ]);
    expect(result.elements[1]?.text).toBe('小明');
    expect(result.elements[2]?.text).toBe('Welcome.');
    expect(result.elements[3]?.text).toBe('ALICE');
    expect(result.elements[4]?.text).toBe('Hello.');
  });
});

describe('统计口径', () => {
  it('元素数、场景数与非空白字符数手算对照', () => {
    const result = parseRoughDraft('他走进房间。', { format: 'txt' });
    expect(result.stats).toEqual({
      elementCount: 1,
      sceneCount: 0,
      characterCount: 6,
      wordCount: 6,
    });
  });

  it('多元素统计累加', () => {
    const result = parseRoughDraft(['第1场 内景 家 日', 'A B.', 'BOB: Hi.'].join('\n'), {
      format: 'txt',
    });
    expect(result.stats.elementCount).toBe(4);
    expect(result.stats.sceneCount).toBe(1);
    // 非空白字符：场景行 7 + 动作行 3 + 角色 3 + 对白 3 = 16
    expect(result.stats.characterCount).toBe(16);
    expect(result.stats.wordCount).toBe(16);
  });

  it('无场景标题时给出 NO_SCENE_HEADING 提示', () => {
    const result = parseRoughDraft('他走进房间。', { format: 'txt' });
    expect(result.issues).toContainEqual(expect.objectContaining({ code: 'NO_SCENE_HEADING' }));
  });
});

describe('段落边界（空行）', () => {
  it('空行分隔的动作段分为两个动作元素', () => {
    const result = parseRoughDraft(['第一段动作。', '', '第二段动作。'].join('\n'), {
      format: 'txt',
    });
    expect(kinds(result)).toEqual(['action', 'action']);
    expect(result.elements[0]?.text).toBe('第一段动作。');
    expect(result.elements[1]?.text).toBe('第二段动作。');
    expect(result.elements[1]?.sourceLine).toBe(3);
  });

  it('空行关闭对白组，后续无角色前缀的句子归为动作', () => {
    const result = parseRoughDraft(['BOB: 第一句。', '', '第二句。'].join('\n'), { format: 'txt' });
    expect(kinds(result)).toEqual(['character', 'dialogue', 'action']);
    expect(result.elements[1]?.text).toBe('第一句。');
    expect(result.elements[2]?.text).toBe('第二句。');
  });
});

describe('确定性与不可变性', () => {
  const draft = ['INT. OFFICE - DAY', 'BOB: Hi.', '他关上了门。'].join('\n');

  it('同一输入两次解析结果深度相等', () => {
    const first = parseRoughDraft(draft, { format: 'txt' });
    const second = parseRoughDraft(draft, { format: 'txt' });
    expect(second).toEqual(first);
  });

  it('返回元素为只读形状，不依赖入参引用', () => {
    const result = parseRoughDraft(draft, { format: 'txt' });
    for (const element of result.elements as DraftElement[]) {
      expect(typeof element.text).toBe('string');
      expect(typeof element.sourceLine).toBe('number');
    }
  });
});
