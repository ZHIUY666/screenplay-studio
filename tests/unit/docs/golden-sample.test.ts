import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseScreenplay } from '@core/screenplay-format/parser';
import { serializeScreenplay } from '@core/screenplay-format/serializer';

const repoRoot = path.resolve(import.meta.dirname, '..', '..', '..');

function readDoc(rel: string): string {
  return readFileSync(path.join(repoRoot, rel), 'utf8');
}

/** 提取 `<!-- golden:night-shift -->` 标记后的第一个 ``` 代码块正文。 */
function extractGoldenBlock(doc: string): string {
  const marker = '<!-- golden:night-shift -->';
  const markerIndex = doc.indexOf(marker);
  expect(markerIndex).toBeGreaterThanOrEqual(0);
  const fenceStart = doc.indexOf('```', markerIndex);
  expect(fenceStart).toBeGreaterThan(markerIndex);
  const bodyStart = doc.indexOf('\n', fenceStart) + 1;
  const fenceEnd = doc.indexOf('```', bodyStart);
  expect(fenceEnd).toBeGreaterThan(bodyStart);
  return doc.slice(bodyStart, fenceEnd).replace(/\n+$/, '');
}

describe('格式规范黄金样例', () => {
  const specDoc = readDoc(path.join('docs', 'spec', 'screenplay-format.md'));
  const goldenFile = readDoc(path.join('examples', 'night-shift.screenplay'));
  const golden = goldenFile.replace(/\n+$/, '');
  const block = extractGoldenBlock(specDoc);

  it('文档样例与 examples/night-shift.screenplay 逐字符一致', () => {
    expect(block).toBe(golden);
  });

  it('文档样例可解析，且序列化往返等于规范文本', () => {
    const parsed = parseScreenplay(block);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(serializeScreenplay(parsed.screenplay).replace(/\n+$/, '')).toBe(block);
  });
});
