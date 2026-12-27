import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseScreenplay } from '@core/screenplay-format/parser';
import type { IdSource, ParseOptions } from '@core/screenplay-format/parser';
import { serializeScreenplay } from '@core/screenplay-format/serializer';
import type { ScriptElement } from '@core/model/element';
import type { Screenplay } from '@core/model/screenplay';

const fixtureUrl = new URL('../../../../examples/night-shift.screenplay', import.meta.url);
const canonical = readFileSync(fileURLToPath(fixtureUrl), 'utf8');

function parse(text: string, options?: ParseOptions) {
  return parseScreenplay(text, options);
}

describe('黄金样例解析', () => {
  it('解析成功、无 error、无 id 补齐警告', () => {
    const result = parse(canonical);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.warnings).toEqual([]);
    expect(result.screenplay.id).toBe('sp_01J9Z3K2Q7');
    expect(result.screenplay.meta.title).toBe('夜班');
    expect(result.screenplay.meta.author).toBe('林默');
    expect(result.screenplay.elements).toHaveLength(9);
  });

  it('元素类型、文本与属性逐项正确', () => {
    const result = parse(canonical);
    if (!result.ok) throw new Error('黄金样例应解析成功');
    const elements = result.screenplay.elements;
    expect(elements.map((el) => el.kind)).toEqual([
      'sceneHeading',
      'action',
      'character',
      'parenthetical',
      'dialogue',
      'action',
      'character',
      'dialogue',
      'transition',
    ]);
    expect(elements[0]).toMatchObject({ id: 's01', number: '1', text: 'INT. 便利店 - 夜' });
    expect(elements[1]?.text).toBe('白炽灯嗡嗡作响。收银台后，店员倚着墙刷手机。');
    expect(elements[2]).toMatchObject({ id: 'c01', text: '店员' });
    expect(elements[3]?.text).toBe('（头也不抬）');
    expect(elements[4]).toMatchObject({ id: 'd01', text: '欢迎光临。' });
    expect(elements[5]?.text).toBe('门铃响。没有人进来。');
    expect(elements[6]).toMatchObject({ id: 'c02', text: '店员' });
    expect(elements[7]?.text).toBe('……有人吗？');
    expect(elements[8]).toMatchObject({ id: 't01', text: 'CUT TO:' });
  });

  it('序列化后与黄金样例逐字节相等', () => {
    const result = parse(canonical);
    if (!result.ok) throw new Error('黄金样例应解析成功');
    expect(serializeScreenplay(result.screenplay)).toBe(canonical);
  });
});

describe('紧凑写法（元素间无空行）', () => {
  it('与标准写法解析结果深度相等', () => {
    const compact = canonical.replace(/\n\n/g, '\n');
    const standard = parse(canonical);
    const compactResult = parse(compact);
    expect(standard.ok).toBe(true);
    expect(compactResult.ok).toBe(true);
    if (!standard.ok || !compactResult.ok) return;
    expect(compactResult.screenplay).toEqual(standard.screenplay);
  });
});

describe('头部指令错误', () => {
  it('缺版本号 → FORMAT_MISSING_VERSION（line 1, column 1）', () => {
    const result = parse('');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.diagnostics[0]).toMatchObject({
      code: 'FORMAT_MISSING_VERSION',
      line: 1,
      column: 1,
    });
  });

  it('高版本 → FORMAT_UNSUPPORTED_VERSION', () => {
    const result = parse('%screenplay 2\n');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.diagnostics[0]?.code).toBe('FORMAT_UNSUPPORTED_VERSION');
  });

  it('版本号为 0 → FORMAT_INVALID_DIRECTIVE', () => {
    const result = parse('%screenplay 0\n');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.diagnostics[0]?.code).toBe('FORMAT_INVALID_DIRECTIVE');
  });

  it('BOM 与 CRLF 规范化后正常解析', () => {
    const result = parse('\uFEFF%screenplay 1\r\n%id bom_1\r\n@action{id=a1} 文本\r\n');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.screenplay.id).toBe('bom_1');
    expect(result.screenplay.elements[0]?.text).toBe('文本');
  });

  it('多条错误按行号确定性排序收集', () => {
    const result = parse('%screenplay 1\n@foo{}\n@action{id=a/b}\n');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.diagnostics.map((d) => d.line)).toEqual([2, 3]);
    expect(result.diagnostics.length).toBeGreaterThanOrEqual(2);
  });

  it('空 author 字符串视为未提供', () => {
    const result = parse('%screenplay 1\n%author \n');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.screenplay.meta.author).toBeUndefined();
  });

  it('未知指令 → FORMAT_UNKNOWN_DIRECTIVE', () => {
    const result = parse('%screenplay 1\n%foo bar\n');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.diagnostics.some((d) => d.code === 'FORMAT_UNKNOWN_DIRECTIVE')).toBe(true);
  });

  it('重复指令 → FORMAT_INVALID_DIRECTIVE', () => {
    const result = parse('%screenplay 1\n%id a\n%id b\n');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.diagnostics[0]?.code).toBe('FORMAT_INVALID_DIRECTIVE');
  });

  it('%id 值含空白 → FORMAT_INVALID_DIRECTIVE', () => {
    const result = parse('%screenplay 1\n%id a b\n');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.diagnostics[0]?.code).toBe('FORMAT_INVALID_DIRECTIVE');
  });

  it('%title 后无空格 → FORMAT_INVALID_DIRECTIVE', () => {
    const result = parse('%screenplay 1\n%title\n');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.diagnostics[0]?.code).toBe('FORMAT_INVALID_DIRECTIVE');
  });

  it('指令出现在元素之后 → FORMAT_INVALID_DIRECTIVE', () => {
    const result = parse('@action{id=a1} 文本\n%title 后加\n');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.diagnostics.some((d) => d.code === 'FORMAT_INVALID_DIRECTIVE')).toBe(true);
  });
});

describe('头部指令 %title / %author 引号与转义', () => {
  const title = '第1集 前情轮回·天台篇';

  function titleOf(source: string): string {
    const result = parse(`%screenplay 1\n${source}\n`);
    if (!result.ok) throw new Error(`应解析成功：${JSON.stringify(result.diagnostics)}`);
    return result.screenplay.meta.title;
  }

  it('标题含空格：序列化加双引号，解析读回干净标题，连续往返不叠加引号', () => {
    let current: Screenplay = {
      schemaVersion: 1,
      id: 'sp_t1',
      meta: { title, author: '林默' },
      elements: [{ kind: 'action', id: 'a1', text: '正文' }],
    };
    const first = serializeScreenplay(current);
    expect(first).toContain(`%title "${title}"`);
    expect(first).toContain('%author 林默');
    for (let i = 0; i < 4; i += 1) {
      const parsed = parse(current ? serializeScreenplay(current) : first);
      if (!parsed.ok) throw new Error('应解析成功');
      expect(parsed.screenplay.meta.title).toBe(title);
      expect(parsed.screenplay.meta.author).toBe('林默');
      expect(serializeScreenplay(parsed.screenplay)).toBe(first);
      current = parsed.screenplay;
    }
  });

  it.each([
    { name: '内含双引号', value: '他说"你好"' },
    { name: '含反斜杠', value: 'A\\B' },
    { name: '含等号', value: '标题=1' },
    { name: '含花括号', value: '标题{a}' },
    { name: '含逗号', value: '甲,乙' },
    { name: '引号与反斜杠组合', value: '第1集 "天台"\\篇' },
  ])('标题/作者 $name 往返可逆且稳定', ({ value }) => {
    const source: Screenplay = {
      schemaVersion: 1,
      id: 'sp_t2',
      meta: { title: value, author: value },
      elements: [],
    };
    const text = serializeScreenplay(source);
    const back = parse(text);
    expect(back.ok).toBe(true);
    if (!back.ok) return;
    expect(back.screenplay.meta).toEqual({ title: value, author: value });
    expect(serializeScreenplay(back.screenplay)).toBe(text);
  });

  it('历史多重转义文件打开即恢复干净标题，再序列化为规范形式', () => {
    const corrupted = parse(
      `%screenplay 1\n%id sp_t3\n%title "\\"\\\\\\"${title}\\\\\\"\\""\n%author 林默\n`,
    );
    expect(corrupted.ok).toBe(true);
    if (!corrupted.ok) return;
    expect(corrupted.screenplay.meta.title).toBe(title);
    const rewritten = serializeScreenplay(corrupted.screenplay);
    expect(rewritten).toContain(`%title "${title}"`);
    expect(rewritten).not.toContain('\\"');
    expect(rewritten).not.toContain('\\\\');
    const again = parse(rewritten);
    expect(again.ok).toBe(true);
    if (again.ok) expect(again.screenplay.meta.title).toBe(title);
  });

  it('历史一层引号包裹的标题（%title "第1集 …"）解析为干净标题', () => {
    expect(titleOf(`%title "${title}"`)).toBe(title);
  });

  it('裸写整行标题仍解析为干净标题（不含空格也可裸写）', () => {
    expect(titleOf(`%title ${title}`)).toBe(title);
    expect(titleOf('%title 夜班')).toBe('夜班');
  });

  it('未闭合/不完整引号值原样保留，不被误吞', () => {
    expect(titleOf('%title "未闭合')).toBe('"未闭合');
    expect(titleOf('%title "中间"还有"')).toBe('"中间"还有"');
    expect(titleOf('%title "结尾被转义\\"')).toBe('"结尾被转义\\"');
  });

  it('空引号边界：%title "" 为空串，%author "" 视为未提供', () => {
    const result = parse('%screenplay 1\n%title ""\n%author ""\n');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.screenplay.meta).toEqual({ title: '' });
    expect(result.screenplay.meta.author).toBeUndefined();
  });
});

describe('元素标签与属性错误', () => {
  const cases: ReadonlyArray<{
    readonly name: string;
    readonly text: string;
    readonly code: string;
  }> = [
    { name: '未知标签', text: '@foo{id=x}\n', code: 'FORMAT_UNKNOWN_TAG' },
    { name: '缺少 }', text: '@action{id=a1\n', code: 'FORMAT_INVALID_ATTRIBUTE' },
    { name: '缺少 =', text: '@action{id a1}\n', code: 'FORMAT_INVALID_ATTRIBUTE' },
    { name: '空值', text: '@action{id=}\n', code: 'FORMAT_INVALID_ATTRIBUTE' },
    { name: '未闭合引号', text: '@action{id="a1}\n', code: 'FORMAT_INVALID_ATTRIBUTE' },
    { name: '重复 key', text: '@action{id=a1, id=a2}\n', code: 'FORMAT_INVALID_ATTRIBUTE' },
    { name: '未知属性', text: '@action{id=a1, foo=1}\n', code: 'FORMAT_UNKNOWN_ATTRIBUTE' },
    { name: 'number 用在动作', text: '@action{number=1}\n', code: 'FORMAT_UNKNOWN_ATTRIBUTE' },
    { name: '非法 id 字符', text: '@action{id=a/b}\n', code: 'FORMAT_INVALID_ATTRIBUTE' },
  ];

  for (const item of cases) {
    it(`${item.name} → ${item.code}`, () => {
      const result = parse(`%screenplay 1\n${item.text}`);
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.diagnostics.some((d) => d.code === item.code)).toBe(true);
      expect(result.diagnostics[0]?.line).toBe(2);
    });
  }

  it('元素前杂散文本 → FORMAT_UNKNOWN_TAG', () => {
    const result = parse('%screenplay 1\n杂散的一行\n');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.diagnostics[0]?.code).toBe('FORMAT_UNKNOWN_TAG');
  });

  it('重复元素 id → FORMAT_DUPLICATE_ID', () => {
    const result = parse('%screenplay 1\n@action{id=dup} 一\n@action{id=dup} 二\n');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.diagnostics[0]).toMatchObject({ code: 'FORMAT_DUPLICATE_ID', line: 3 });
  });
});

describe('缺失 id 补齐', () => {
  it('注入 IdSource：补齐元素 id，警告 FORMAT_IDS_ASSIGNED（元素行号）', () => {
    const ids: IdSource = {
      scriptId: () => 'sp_injected',
      elementId: (kind) => `${kind}_inj`,
    };
    const result = parse('%screenplay 1\n%id sp_injected\n@action{}\n', { ids });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.screenplay.id).toBe('sp_injected');
    expect(result.screenplay.elements[0]?.id).toBe('action_inj');
    expect(result.warnings).toEqual([
      expect.objectContaining({ code: 'FORMAT_IDS_ASSIGNED', line: 3, column: 1 }),
    ]);
  });

  it('缺失剧本 id 时补齐行号记为 1', () => {
    const ids: IdSource = {
      scriptId: () => 'sp_injected',
      elementId: (kind) => `${kind}_inj`,
    };
    const result = parse('%screenplay 1\n@action{}\n', { ids });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.warnings).toEqual([
      expect.objectContaining({ code: 'FORMAT_IDS_ASSIGNED', line: 1, column: 1 }),
    ]);
  });

  it('默认确定性 auto_ 前缀，且不与已有 id 冲突', () => {
    const result = parse('%screenplay 1\n@action{id=action_auto_1} 一\n@action{}\n');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.screenplay.id).toBe('sp_auto_1');
    expect(result.screenplay.elements[1]?.id).toBe('action_auto_2');
    expect(result.warnings).toHaveLength(1);
  });

  it('注入来源返回的 id 与文件内重复仍报 FORMAT_DUPLICATE_ID', () => {
    const ids: IdSource = {
      scriptId: () => 'sp_x',
      elementId: () => 'dup',
    };
    const result = parse('%screenplay 1\n@action{id=dup} 一\n@action{}\n', { ids });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.diagnostics.some((d) => d.code === 'FORMAT_DUPLICATE_ID')).toBe(true);
  });
});

describe('往返保真', () => {
  const doc = (overrides?: Partial<Screenplay>): Screenplay => ({
    schemaVersion: 1,
    id: 'sp_round_1',
    meta: { title: '往返', author: '甲' },
    elements: [],
    ...overrides,
  });

  it.each([
    { name: '空元素', elements: [{ kind: 'action' as const, id: 'a1', text: '' }] },
    {
      name: '内部空行与软换行',
      elements: [{ kind: 'action' as const, id: 'a1', text: '第一行\n\n第三行' }],
    },
    {
      name: '行首 @ / % / \\',
      elements: [{ kind: 'action' as const, id: 'a1', text: '@角色\n%提示\n\\反斜杠' }],
    },
    {
      name: '行首 \\x 与行尾空格',
      elements: [{ kind: 'action' as const, id: 'a1', text: '\\x 保留字面量  ' }],
    },
    {
      name: '中文标点、emoji、连续空格',
      elements: [{ kind: 'dialogue' as const, id: 'd1', text: '你好，世界！🎉  三个空格' }],
    },
    {
      name: '场景标题带编号（含空格需加引号）',
      elements: [{ kind: 'sceneHeading' as const, id: 'h1', text: 'INT. 场 - 夜', number: '1 A' }],
    },
    {
      name: '场景标题无编号',
      elements: [{ kind: 'sceneHeading' as const, id: 'h1', text: 'INT. 场 - 日' }],
    },
  ])('$name', ({ elements }) => {
    const source = doc({ elements });
    const text = serializeScreenplay(source);
    const back = parse(text);
    expect(back.ok).toBe(true);
    if (!back.ok) return;
    expect(back.warnings).toEqual([]);
    expect(back.screenplay).toEqual(source);
  });

  it('零元素剧本', () => {
    const source = doc();
    const back = parse(serializeScreenplay(source));
    expect(back.ok).toBe(true);
    if (!back.ok) return;
    expect(back.screenplay).toEqual(source);
  });

  it('无 title、无 author', () => {
    const source: Screenplay = { ...doc(), meta: { title: '' } };
    const back = parse(serializeScreenplay(source));
    expect(back.ok).toBe(true);
    if (!back.ok) return;
    expect(back.screenplay.meta).toEqual({ title: '' });
  });

  it('有 author 无 title', () => {
    const source: Screenplay = { ...doc(), meta: { title: '', author: '乙' } };
    const back = parse(serializeScreenplay(source));
    expect(back.ok).toBe(true);
    if (!back.ok) return;
    expect(back.screenplay.meta).toEqual({ title: '', author: '乙' });
  });
});

/** 带种子的 PRNG（mulberry32），保证随机往返可复现。 */
function mulberry32(seed: number): () => number {
  let value = seed >>> 0;
  return () => {
    value += 0x6830_605;
    let t = value;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294_967_296;
  };
}

const ID_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789_.:-';
const TEXT_CHARS = [
  'a',
  'B',
  '1',
  '中',
  '文',
  '🎉',
  ' ',
  '@',
  '%',
  '\\',
  '{',
  '}',
  '=',
  '"',
  '，',
  '！',
  '·',
];

describe('随机往返（≥300 组）', () => {
  it('parse(serialize(doc)) 深度相等且无警告', () => {
    const random = mulberry32(20261226);
    const kinds = [
      'sceneHeading',
      'action',
      'character',
      'parenthetical',
      'dialogue',
      'transition',
    ] as const;
    let roundTrips = 0;

    for (let trial = 0; trial < 300; trial += 1) {
      const elementCount = Math.floor(random() * 9);
      const elements: ScriptElement[] = [];
      const usedIds = new Set<string>();
      for (let i = 0; i < elementCount; i += 1) {
        const kind = kinds[Math.floor(random() * kinds.length)] ?? 'action';
        let id = Array.from(
          { length: 3 + Math.floor(random() * 5) },
          () => ID_CHARS[Math.floor(random() * ID_CHARS.length)],
        ).join('');
        while (usedIds.has(id)) {
          id = Array.from(
            { length: 3 + Math.floor(random() * 5) },
            () => ID_CHARS[Math.floor(random() * ID_CHARS.length)],
          ).join('');
        }
        usedIds.add(id);
        const lineCount = Math.floor(random() * 4);
        const lines: string[] = [];
        for (let line = 0; line < lineCount; line += 1) {
          const length = Math.floor(random() * 12);
          const text = Array.from(
            { length },
            () => TEXT_CHARS[Math.floor(random() * TEXT_CHARS.length)],
          ).join('');
          lines.push(text);
        }
        // 解析器会去掉末尾空行，生成文本先做同样归一化以保证深度相等。
        while (lines.length > 0 && (lines[lines.length - 1] ?? '').trim() === '') lines.pop();
        const text = lines.join('\n');
        elements.push(
          kind === 'sceneHeading'
            ? { kind, id, text, ...(random() > 0.5 ? { number: '1' } : {}) }
            : { kind, id, text },
        );
      }
      const source: Screenplay = {
        schemaVersion: 1,
        id: 'sp_rand',
        meta: { title: '随机', author: '测' },
        elements,
      };
      const text = serializeScreenplay(source);
      const back = parse(text);
      expect(back.ok).toBe(true);
      if (!back.ok) continue;
      expect(back.warnings).toEqual([]);
      expect(back.screenplay).toEqual(source);
      roundTrips += 1;
    }
    expect(roundTrips).toBeGreaterThanOrEqual(300);
  });

  it('任意随机文本解析永不抛异常', () => {
    const random = mulberry32(987654);
    const junk = ['@', '%', '{', '}', '=', '"', '\\', ' ', '\n', 'a', '1', '中'];
    for (let trial = 0; trial < 300; trial += 1) {
      const length = Math.floor(random() * 60);
      const text = Array.from({ length }, () => junk[Math.floor(random() * junk.length)]).join('');
      expect(() => parse(text)).not.toThrow();
      const result = parse(text);
      expect(result.ok === true || result.ok === false).toBe(true);
    }
  });
});
