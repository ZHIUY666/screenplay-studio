import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ERROR_CODES } from '@shared/errors';

const repoRoot = path.resolve(import.meta.dirname, '..', '..', '..');
const observabilityDoc = readFileSync(
  path.join(repoRoot, 'docs', 'ops', 'observability.md'),
  'utf8',
);

const EVENT_RE = /^[a-z]+\.[a-z0-9_]+$/;
const FILE_EXT_RE = /\.(json|jsonl|ts|tsx|js|mjs|md)$/;

function walkSourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkSourceFiles(full, out);
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full);
  }
  return out;
}

function isEventName(name: string): boolean {
  return EVENT_RE.test(name) && !FILE_EXT_RE.test(name);
}

/** 从源码收集真实事件名：event: 'x'（含类型联合）、guard('x')、包装器调用的事件位置参数、导出用例三元表达式两侧。 */
function collectSourceEvents(): Set<string> {
  const events = new Set<string>();
  const add = (name: string) => {
    if (isEventName(name)) events.add(name);
  };
  const WRAPPERS = ['emitLog(', 'logFailure(', 'rejectAll(', 'failureEvent('];
  for (const file of walkSourceFiles(path.join(repoRoot, 'src'))) {
    const content = readFileSync(file, 'utf8');
    for (const match of content.matchAll(/event:\s*'([^']+)'/g)) {
      add(match[1] ?? '');
    }
    for (const match of content.matchAll(/guard\('([^']+)'/g)) {
      add(match[1] ?? '');
    }
    for (const line of content.split('\n')) {
      const isWrapperLine = WRAPPERS.some((w) => line.includes(w));
      if (line.includes('event:') || isWrapperLine) {
        for (const match of line.matchAll(/'([^']+)'/g)) add(match[1] ?? '');
      }
      if (!line.includes('event:')) continue;
      for (const match of line.matchAll(/\? '([^']+)' : '([^']+)'/g)) {
        add(match[1] ?? '');
        add(match[2] ?? '');
      }
    }
  }
  return events;
}

/** 从可观测性文档收集反引号包裹的事件名。 */
function collectDocEvents(doc: string): Set<string> {
  const events = new Set<string>();
  for (const match of doc.matchAll(/`([^`]+)`/g)) {
    const name = match[1] ?? '';
    if (isEventName(name)) events.add(name);
  }
  return events;
}

describe('可观测性文档与源码一致性', () => {
  const sourceEvents = collectSourceEvents();
  const docEvents = collectDocEvents(observabilityDoc);

  it('文档列出的事件都能在源码中找到', () => {
    for (const event of docEvents) {
      expect(sourceEvents.has(event), `文档事件 ${event} 未在源码中出现`).toBe(true);
    }
  });

  it('源码中的事件全部在文档中列出', () => {
    for (const event of sourceEvents) {
      expect(docEvents.has(event), `源码事件 ${event} 未写入文档`).toBe(true);
    }
  });

  it('每个错误码都出现在可观测性文档中', () => {
    for (const code of ERROR_CODES) {
      expect(observabilityDoc.includes(code), `错误码 ${code} 未写入文档`).toBe(true);
    }
  });
});
