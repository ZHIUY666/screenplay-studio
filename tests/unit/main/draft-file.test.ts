import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import {
  DRAFT_DOCX_MAX_BYTES,
  DRAFT_TEXT_MAX_BYTES,
  draftFormatFromFileName,
  parseDraftFile,
} from '../../../src/main/import/draft-file';

const TRACE = 'tr_draft_file';

function utf8(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

describe('draftFormatFromFileName', () => {
  it('按扩展名（大小写不敏感）识别文本 / Markdown / Word / 原生剧本', () => {
    expect(draftFormatFromFileName('剧情.txt')).toBe('txt');
    expect(draftFormatFromFileName('剧情.TXT')).toBe('txt');
    expect(draftFormatFromFileName('剧情.md')).toBe('md');
    expect(draftFormatFromFileName('剧情.markdown')).toBe('md');
    expect(draftFormatFromFileName('剧情.DOCX')).toBe('docx');
    expect(draftFormatFromFileName('剧情.screenplay')).toBe('screenplay');
    expect(draftFormatFromFileName('剧情.SCREENPLAY')).toBe('screenplay');
  });

  it('其它扩展名返回 null', () => {
    expect(draftFormatFromFileName('剧情.rtf')).toBeNull();
    expect(draftFormatFromFileName('剧情.pdf')).toBeNull();
    expect(draftFormatFromFileName('剧情')).toBeNull();
  });
});

describe('parseDraftFile：文本编码', () => {
  it('UTF-8 普通文本：回传 format/encoding/text/sizeBytes 与纯文件名', () => {
    const bytes = utf8('第一场 内景 咖啡馆\n小明推门进来。');
    const result = parseDraftFile({ fileName: '/tmp/粗稿.txt', bytes, traceId: TRACE });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toEqual({
        fileName: '粗稿.txt',
        format: 'txt',
        text: '第一场 内景 咖啡馆\n小明推门进来。',
        sizeBytes: bytes.length,
        encoding: 'utf-8',
      });
    }
  });

  it('UTF-8 BOM：剥离 BOM 后解码，encoding 为 utf-8', () => {
    const bytes = new Uint8Array([0xef, 0xbb, 0xbf, ...utf8('你好，世界')]);
    const result = parseDraftFile({ fileName: 'bom.txt', bytes, traceId: TRACE });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.text).toBe('你好，世界');
      expect(result.value.encoding).toBe('utf-8');
    }
  });

  it('GB18030 回退：UTF-8 失败后用 gb18030 解码中文', () => {
    // 「你好」GBK/GB18030 字节：C4 E3 BA C3
    const bytes = new Uint8Array([0xc4, 0xe3,  0xba, 0xc3]);
    const result = parseDraftFile({ fileName: 'gbk.txt', bytes, traceId: TRACE });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.text).toBe('你好');
      expect(result.value.encoding).toBe('gb18030');
    }
  });

  it('UTF-16LE BOM：按 utf-16le 解码', () => {
    const body = Buffer.from('你好，剧本', 'utf16le');
    const bytes = new Uint8Array([0xff, 0xfe, ...body]);
    const result = parseDraftFile({ fileName: 'u16le.txt', bytes, traceId: TRACE });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.text).toBe('你好，剧本');
      expect(result.value.encoding).toBe('utf-16le');
    }
  });

  it('UTF-16BE BOM：按 utf-16be 解码', () => {
    const le = Buffer.from('你好，剧本', 'utf16le');
    const be = Buffer.alloc(le.length);
    for (let i = 0; i < le.length; i += 2) {
      be[i] = le[i + 1] ?? 0;
      be[i + 1] = le[i] ?? 0;
    }
    const bytes = new Uint8Array([0xfe, 0xff, ...be]);
    const result = parseDraftFile({ fileName: 'u16be.txt', bytes, traceId: TRACE });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.text).toBe('你好，剧本');
      expect(result.value.encoding).toBe('utf-16be');
    }
  });

  it('.markdown 识别为 md 格式', () => {
    const result = parseDraftFile({ fileName: '大纲.markdown', bytes: utf8('# 大纲'), traceId: TRACE });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.format).toBe('md');
  });
});

describe('parseDraftFile：原生 .screenplay 文本解码', () => {
  const SCREENPLAY = [
    '%screenplay 1',
    '%title 夜班',
    '',
    '@scene{id=s01} INT. 便利店 - 夜',
    '',
    '@action{id=a01} 白炽灯嗡嗡作响。',
  ].join('\n');

  it('UTF-8 原生剧本：回传 format 为 screenplay，文本与字节数保留', () => {
    const bytes = utf8(SCREENPLAY);
    const result = parseDraftFile({ fileName: '/tmp/夜班.screenplay', bytes, traceId: TRACE });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toEqual({
        fileName: '夜班.screenplay',
        format: 'screenplay',
        text: SCREENPLAY,
        sizeBytes: bytes.length,
        encoding: 'utf-8',
      });
    }
  });

  it('扩展名大小写不敏感：.SCREENPLAY 同样识别为 screenplay', () => {
    const result = parseDraftFile({ fileName: '大写.SCREENPLAY', bytes: utf8(SCREENPLAY), traceId: TRACE });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.format).toBe('screenplay');
  });

  it('沿用文本编码探测：GB18030 字节回退解码', () => {
    // 「你好」GBK/GB18030 字节：C4 E3 BA C3
    const bytes = new Uint8Array([0xc4, 0xe3, 0xba, 0xc3]);
    const result = parseDraftFile({ fileName: 'gbk.screenplay', bytes, traceId: TRACE });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.format).toBe('screenplay');
      expect(result.value.text).toBe('你好');
      expect(result.value.encoding).toBe('gb18030');
    }
  });
});

describe('parseDraftFile：限制与拒绝分支', () => {
  it('不支持的扩展名 → IMPORT_UNSUPPORTED_FORMAT', () => {
    const result = parseDraftFile({ fileName: '剧情.rtf', bytes: utf8('x'), traceId: TRACE });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('IMPORT_UNSUPPORTED_FORMAT');
  });

  it('0 字节 → IMPORT_EMPTY_FILE', () => {
    const result = parseDraftFile({ fileName: '空.txt', bytes: new Uint8Array(0), traceId: TRACE });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('IMPORT_EMPTY_FILE');
  });

  it('纯空白文本 → IMPORT_EMPTY_FILE', () => {
    const result = parseDraftFile({ fileName: '空白.txt', bytes: utf8('   \r\n\t '), traceId: TRACE });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('IMPORT_EMPTY_FILE');
  });

  it('文本超 2MB → IMPORT_FILE_TOO_LARGE', () => {
    const bytes = new Uint8Array(DRAFT_TEXT_MAX_BYTES + 1).fill(0x61);
    const result = parseDraftFile({ fileName: '大.txt', bytes, traceId: TRACE });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('IMPORT_FILE_TOO_LARGE');
  });

  it('文本含 NUL → IMPORT_READ_FAILED', () => {
    const bytes = utf8('前面有 NUL\0 后面');
    const result = parseDraftFile({ fileName: '二进制.txt', bytes, traceId: TRACE });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('IMPORT_READ_FAILED');
  });

  it('既非 UTF-8 也非 GB18030 可解码 → IMPORT_READ_FAILED', () => {
    // 高位随机字节在两种编码下都解码失败（fatal）。
    const bytes = new Uint8Array([0x80, 0x81, 0x82, 0x83, 0x84, 0x85, 0x86, 0x87]);
    const result = parseDraftFile({ fileName: '乱码.txt', bytes, traceId: TRACE });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('IMPORT_READ_FAILED');
  });

  it('DOCX 超 10MB → IMPORT_FILE_TOO_LARGE', () => {
    const bytes = new Uint8Array(DRAFT_DOCX_MAX_BYTES + 1).fill(0x61);
    const result = parseDraftFile({ fileName: '大.docx', bytes, traceId: TRACE });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('IMPORT_FILE_TOO_LARGE');
  });

  it('.screenplay 超 2MB 文本上限 → IMPORT_FILE_TOO_LARGE', () => {
    const bytes = new Uint8Array(DRAFT_TEXT_MAX_BYTES + 1).fill(0x61);
    const result = parseDraftFile({ fileName: '大.screenplay', bytes, traceId: TRACE });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('IMPORT_FILE_TOO_LARGE');
  });

  it('.screenplay 含 NUL → IMPORT_READ_FAILED', () => {
    const bytes = utf8('@action{id=a01} 前面有 NUL\0 后面');
    const result = parseDraftFile({ fileName: '二进制.screenplay', bytes, traceId: TRACE });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('IMPORT_READ_FAILED');
  });
});

function makeDocx(documentXml: string): Uint8Array {
  return zipSync({ 'word/document.xml': strToU8(documentXml) });
}

describe('parseDraftFile：DOCX 提取', () => {
  it('多段落 + 保留空白 + 换行 / 制表符 + XML 实体', () => {
    const xml = [
      '<w:document>',
      '<w:p><w:t xml:space="preserve"> 第一场 内景 咖啡馆 </w:t></w:p>',
      '<w:p><w:t>小明：</w:t><w:br/><w:t>欢迎光临</w:t><w:tab/><w:t>座</w:t></w:p>',
      '<w:p><w:t>实体 &amp; &lt; &gt; &quot; &apos; &#20320;&#22909;</w:t></w:p>',
      '</w:document>',
    ].join('');
    const bytes = makeDocx(xml);
    const result = parseDraftFile({ fileName: '/tmp/剧本.docx', bytes, traceId: TRACE });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.format).toBe('docx');
      expect(result.value.encoding).toBe('docx');
      expect(result.value.fileName).toBe('剧本.docx');
      expect(result.value.sizeBytes).toBe(bytes.length);
      expect(result.value.text).toEqual([
        ' 第一场 内景 咖啡馆 ',
        '小明：\n欢迎光临\t座',
        '实体 & < > " ' + "'" + ' 你好',
      ].join('\n'));
    }
  });

  it('忽略 instrText / delText，自闭合空段不产生空行', () => {
    const xml = [
      '<w:document>',
      '<w:p><w:instrText>FORMULA</w:instrText><w:t>可见文本</w:t></w:p>',
      '<w:p><w:delText>已删除</w:delText><w:t>另一可见</w:t></w:p>',
      '<w:p/>',
      '</w:document>',
    ].join('');
    const bytes = makeDocx(xml);
    const result = parseDraftFile({ fileName: '忽略.docx', bytes, traceId: TRACE });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.text).toEqual('可见文本\n另一可见');
  });

  it('DOCX 内无有效文本 → IMPORT_EMPTY_FILE', () => {
    const bytes = makeDocx('<w:document><w:p><w:delText>已删</w:delText></w:p></w:document>');
    const result = parseDraftFile({ fileName: '空.docx', bytes, traceId: TRACE });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('IMPORT_EMPTY_FILE');
  });

  it('zip 内缺少 word/document.xml → IMPORT_INVALID_DOCX', () => {
    const bytes = zipSync({ 'other.xml': strToU8('x') });
    const result = parseDraftFile({ fileName: '缺正文.docx', bytes, traceId: TRACE });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('IMPORT_INVALID_DOCX');
  });

  it('非 zip 垃圾字节 → IMPORT_INVALID_DOCX', () => {
    const bytes = utf8('this is definitely not a zip file');
    const result = parseDraftFile({ fileName: '坏.docx', bytes, traceId: TRACE });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('IMPORT_INVALID_DOCX');
  });
});
