import type { Dirent } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { AppError } from '@shared/errors';
import { err, ok, type Result, type ScriptSummary } from '@shared/types';
import { SCREENPLAY_FILE_EXTENSION, SCRIPTS_DIR_NAME } from '@shared/constants';
import { countScreenplayWords } from '@core/model/word-count';
import { parseScreenplay } from '@core/screenplay-format/parser';
import { mapReadError } from './fs-errors';

/**
 * 扫描项目 `scripts/` 目录下的 `.screenplay` 文件并派生列表摘要。
 * 隐藏文件、临时文件与目录一律忽略；解析失败记录 `parseOk:false`，不抛异常。
 */

function baseNameOf(fileName: string): string {
  return fileName.slice(0, -SCREENPLAY_FILE_EXTENSION.length);
}

/**
 * 扫描项目目录（不含 `scripts/` 前缀）下的剧本文件。
 * @returns 按文件名 `localeCompare('en')` 升序排列的摘要；目录不可读时返回 FS_SCAN_FAILED。
 */
export async function scanScripts(
  projectDir: string,
  traceId: string,
): Promise<Result<readonly ScriptSummary[], AppError>> {
  const scriptsDir = join(projectDir, SCRIPTS_DIR_NAME);
  let dirEntries: readonly Dirent[];
  try {
    dirEntries = await readdir(scriptsDir, { withFileTypes: true });
  } catch (error) {
    return err(mapReadError(error, traceId));
  }

  const summaries: ScriptSummary[] = [];
  for (const entry of dirEntries) {
    if (!entry.isFile()) continue;
    if (!entry.name.endsWith(SCREENPLAY_FILE_EXTENSION)) continue;
    if (entry.name.startsWith('.') || entry.name.endsWith('.tmp')) continue;
    const filePath = join(scriptsDir, entry.name);
    try {
      const [info, buffer] = await Promise.all([stat(filePath), readFile(filePath)]);
      const text = buffer.toString('utf8');
      let scriptId: string | null = null;
      let title = baseNameOf(entry.name);
      let parseOk = false;
      let wordCount: number | undefined;
      try {
        const parsed = parseScreenplay(text);
        if (parsed.ok) {
          parseOk = true;
          scriptId = parsed.screenplay.id;
          title = parsed.screenplay.meta.title !== '' ? parsed.screenplay.meta.title : title;
          wordCount = countScreenplayWords(parsed.screenplay);
        }
      } catch {
        parseOk = false;
      }
      summaries.push({
        fileName: entry.name,
        scriptId,
        title,
        sizeBytes: info.size,
        modifiedAtMs: Math.floor(info.mtimeMs),
        createdAtMs: info.birthtimeMs,
        parseOk,
        ...(wordCount === undefined ? {} : { wordCount }),
      });
    } catch (error) {
      return err(mapReadError(error, traceId));
    }
  }

  summaries.sort((a, b) => a.fileName.localeCompare(b.fileName, 'en'));
  return ok(summaries);
}
