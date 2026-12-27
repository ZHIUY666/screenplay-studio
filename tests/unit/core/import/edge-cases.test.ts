import { describe, expect, it } from 'vitest';
import { parseRoughDraft } from '@core/import';
import type { DraftElement, DraftEnhancer, DraftSourceFormat } from '@core/import';

describe('空输入与二进制', () => {
  it('空字符串返回空元素、全 0 统计、null 标题与 EMPTY_INPUT', () => {
    const result = parseRoughDraft('');
    expect(result.elements).toEqual([]);
    expect(result.stats).toEqual({
      elementCount: 0,
      sceneCount: 0,
      characterCount: 0,
      wordCount: 0,
    });
    expect(result.suggestedTitle).toBeNull();
    expect(result.issues[0]).toMatchObject({ code: 'EMPTY_INPUT' });
  });

  it('纯空白输入同样按空输入处理', () => {
    const result = parseRoughDraft('   \n\t \r\n ');
    expect(result.elements).toEqual([]);
    expect(result.issues[0]?.code).toBe('EMPTY_INPUT');
  });

  it('含 NUL 按二进制内容拒绝', () => {
    const result = parseRoughDraft('abc\u0000def');
    expect(result.elements).toEqual([]);
    expect(result.stats).toEqual({
      elementCount: 0,
      sceneCount: 0,
      characterCount: 0,
      wordCount: 0,
    });
    expect(result.suggestedTitle).toBeNull();
    expect(result.issues[0]).toMatchObject({ code: 'BINARY_CONTENT' });
  });
});

describe('换行规范化与行号', () => {
  it('CRLF 换行下行号仍指向原始行', () => {
    const input = 'INT. OFFICE - NIGHT\r\nACTION LINE\r\nTHIRD LINE';
    const result = parseRoughDraft(input, { format: 'txt' });
    expect(result.elements.map((element) => element.sourceLine)).toEqual([1, 2, 3]);
  });

  it('孤立 CR 换行同样规范化且行号准确', () => {
    const input = 'INT. OFFICE - NIGHT\rACTION LINE\rTHIRD LINE';
    const result = parseRoughDraft(input, { format: 'txt' });
    expect(result.elements.map((element) => element.sourceLine)).toEqual([1, 2, 3]);
  });

  it('元素 sourceLine 可在原始输入 split 后定位', () => {
    const input = ['INT. A - DAY', 'First action.', 'BOB: Hi.', 'Second action.'].join('\n');
    const result = parseRoughDraft(input, { format: 'txt' });
    const rawLines = input.split('\n');
    for (const element of result.elements) {
      expect(rawLines[element.sourceLine - 1]).toBeDefined();
    }
  });

  it('接受开头 UTF-8 BOM', () => {
    const result = parseRoughDraft('\uFEFFINT. OFFICE - DAY', { format: 'txt' });
    expect(result.elements[0]?.text).toBe('INT. OFFICE - DAY');
    expect(result.elements[0]?.sourceLine).toBe(1);
  });
});

describe('建议标题', () => {
  it('H1 优先于文件名回退', () => {
    const result = parseRoughDraft('# 夜班\nINT. A - DAY', { fileName: '咖啡馆.md' });
    expect(result.suggestedTitle).toBe('夜班');
  });

  it('无 H1 时取文件名主体（去路径、去扩展名）', () => {
    const result = parseRoughDraft('INT. A - DAY', { fileName: 'C:\\Users\\demo\\咖啡馆.txt' });
    expect(result.suggestedTitle).toBe('咖啡馆');
  });

  it('无标题候选时返回 null', () => {
    expect(parseRoughDraft('INT. A - DAY', {}).suggestedTitle).toBeNull();
  });

  it('标题截断到 200 字符', () => {
    const longTitle = '夜'.repeat(220);
    const result = parseRoughDraft(`# ${longTitle}\nINT. A - DAY`, { format: 'md' });
    expect(result.suggestedTitle?.length).toBe(200);
  });
});

describe('低置信度提示', () => {
  it('存在置信度低于 0.55 的元素时给出 LOW_CONFIDENCE', () => {
    const result = parseRoughDraft('THE PARK - AFTERNOON', { format: 'txt' });
    expect(result.issues).toContainEqual(expect.objectContaining({ code: 'LOW_CONFIDENCE' }));
  });
});

describe('长文本性能', () => {
  it('5000 场粗稿线性完成且统计一致', () => {
    const lines: string[] = [];
    for (let i = 0; i < 5000; i += 1) {
      lines.push(`INT. ROOM ${i} - DAY`, `Action line number ${i}.`);
    }
    const start = Date.now();
    const result = parseRoughDraft(lines.join('\n'), { format: 'txt' });
    const elapsed = Date.now() - start;
    expect(elapsed).toBeLessThan(1000);
    expect(result.stats.elementCount).toBe(10000);
    expect(result.stats.sceneCount).toBe(5000);
  });
});

describe('DraftEnhancer 扩展点类型', () => {
  it('可从入口导入并满足接口形状', async () => {
    const enhancer: DraftEnhancer = {
      async enhance({
        elements,
      }: {
        format: DraftSourceFormat;
        elements: readonly DraftElement[];
      }) {
        return elements;
      },
    };
    const elements: DraftElement[] = [
      { kind: 'action', text: 'x', confidence: 0.7, sourceLine: 1 },
    ];
    const output = await enhancer.enhance({ format: 'txt', elements });
    expect(output).toEqual(elements);
  });
});
