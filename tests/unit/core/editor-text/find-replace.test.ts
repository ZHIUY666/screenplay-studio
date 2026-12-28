import { describe, expect, it } from 'vitest';
import {
  countTextMatches,
  findTextMatches,
  replaceAllInText,
} from '@core/editor-text/find-replace';

describe('findTextMatches', () => {
  it('返回全部非重叠出现位置（end 开区间）', () => {
    const matches = findTextMatches('便利店在巷口，巷口的灯亮着', '巷口');
    expect(matches).toEqual([
      { start: 4, end: 6 },
      { start: 7, end: 9 },
    ]);
  });

  it('空查询 / 空文本返回空数组', () => {
    expect(findTextMatches('', '台')).toEqual([]);
    expect(findTextMatches('剧本', '')).toEqual([]);
    expect(findTextMatches('剧本', '不存在的词')).toEqual([]);
  });

  it('默认不区分大小写', () => {
    expect(findTextMatches('The THE the', 'the')).toHaveLength(3);
  });

  it('caseSensitive 时区分大小写', () => {
    expect(findTextMatches('The THE the', 'the', { caseSensitive: true })).toHaveLength(1);
  });

  it('非重叠匹配：aaa 中找 aa 只命中一次', () => {
    expect(findTextMatches('aaa', 'aa')).toEqual([{ start: 0, end: 2 }]);
  });

  it('中文按字符匹配，偏移为 UTF-16 码元', () => {
    const matches = findTextMatches('INT. 便利店 - 夜', 'INT.');
    expect(matches).toEqual([{ start: 0, end: 4 }]);
  });
});

describe('replaceAllInText', () => {
  it('替换全部出现，保留前后文', () => {
    expect(replaceAllInText('巷口在巷口', '巷口', '街角')).toBe('街角在街角');
  });

  it('不触发 $ 语义：$& / $1 按字面处理', () => {
    expect(replaceAllInText('abc', 'b', '$&')).toBe('a$&c');
    expect(replaceAllInText('abc', 'b', '$1x')).toBe('a$1xc');
  });

  it('无匹配时原样返回，不改变字符串引用', () => {
    const text = '没有匹配';
    expect(replaceAllInText(text, '台', 'X')).toBe(text);
  });

  it('大小写敏感替换', () => {
    expect(replaceAllInText('The the', 'the', 'X', { caseSensitive: true })).toBe('The X');
  });
});

describe('countTextMatches', () => {
  it('汇总多段文本的匹配数，段间不跨段匹配', () => {
    expect(countTextMatches(['便利店在巷口', '巷口灯亮着'], '巷口')).toBe(2);
    expect(countTextMatches(['abc', 'abd'], 'ab')).toBe(2);
  });

  it('空段与空查询计数为 0', () => {
    expect(countTextMatches(['', '台'], '台')).toBe(1);
    expect(countTextMatches(['剧本'], '')).toBe(0);
  });
});
