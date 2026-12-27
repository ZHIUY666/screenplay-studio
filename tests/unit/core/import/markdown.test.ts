import { describe, expect, it } from 'vitest';
import { parseRoughDraft, resolveDraftFormat } from '@core/import';

describe('Markdown 清理', () => {
  it('一级标题作为标题候选，不进入正文元素', () => {
    const result = parseRoughDraft('# 夜班\nINT. OFFICE - DAY', { format: 'md' });
    expect(result.suggestedTitle).toBe('夜班');
    expect(result.elements).toHaveLength(1);
    expect(result.elements[0]?.text).toBe('INT. OFFICE - DAY');
  });

  it('二级及以下标题剥离 # 后保留为正文', () => {
    const result = parseRoughDraft('## 开场说明\n他走进房间。', { format: 'md' });
    expect(result.elements[0]?.text).toBe('开场说明');
    expect(result.elements[1]?.text).toBe('他走进房间。');
  });

  it('剥离粗体、斜体、行内代码与链接标记', () => {
    const result = parseRoughDraft(
      ['**粗体**普通文本', '*斜体*文本', '`代码`片段', '[网站](https://example.com)'].join('\n'),
      { format: 'md' },
    );
    expect(result.elements.map((element) => element.text)).toEqual([
      '粗体普通文本',
      '斜体文本',
      '代码片段',
      '网站',
    ]);
  });

  it('剥离引用前缀与无序列表、有序列表前缀', () => {
    const result = parseRoughDraft(
      ['> 引用的台词', '- 列表项', '* 星号列表', '+ 加号列表', '1. 有序项'].join('\n'),
      {
        format: 'md',
      },
    );
    expect(result.elements.map((element) => element.text)).toEqual([
      '引用的台词',
      '列表项',
      '星号列表',
      '加号列表',
      '有序项',
    ]);
  });

  it('分隔线整行丢弃', () => {
    const result = parseRoughDraft(
      ['INT. OFFICE - DAY', '---', '***', '___', '他坐下了。'].join('\n'),
      { format: 'md' },
    );
    expect(result.elements.map((element) => element.text)).toEqual([
      'INT. OFFICE - DAY',
      '他坐下了。',
    ]);
  });

  it('纯文本模式不剥离 Markdown 标记', () => {
    const result = parseRoughDraft('**保留原样** *斜体*', { format: 'txt' });
    expect(result.elements[0]?.text).toBe('**保留原样** *斜体*');
  });
});

describe('格式推断', () => {
  it('按文件名扩展名推断格式', () => {
    expect(resolveDraftFormat({ fileName: '剧本.md' })).toBe('md');
    expect(resolveDraftFormat({ fileName: '剧本.markdown' })).toBe('md');
    expect(resolveDraftFormat({ fileName: '手稿.docx' })).toBe('docx');
    expect(resolveDraftFormat({ fileName: '手稿.txt' })).toBe('txt');
    expect(resolveDraftFormat({})).toBe('txt');
  });

  it('显式 format 优先于文件名推断', () => {
    expect(resolveDraftFormat({ format: 'txt', fileName: '剧本.md' })).toBe('txt');
  });

  it('docx 按纯文本规则解析', () => {
    const result = parseRoughDraft('INT. OFFICE - DAY', { format: 'docx' });
    expect(result.elements[0]?.kind).toBe('sceneHeading');
  });
});
