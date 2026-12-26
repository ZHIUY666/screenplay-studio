import { SCREENPLAY_FILE_EXTENSION } from '@shared/constants';
import { slugifyScriptBaseName } from '@shared/file-name';

/** 由标题生成不与现有列表重名的剧本文件名（-2 / -3 递增）。 */
export function uniqueScriptFileName(title: string, existingNames: readonly string[]): string {
  const base = slugifyScriptBaseName(title);
  let candidate = `${base}${SCREENPLAY_FILE_EXTENSION}`;
  let n = 2;
  while (existingNames.includes(candidate)) {
    candidate = `${base}-${n}${SCREENPLAY_FILE_EXTENSION}`;
    n += 1;
  }
  return candidate;
}

/** 去掉 `.screenplay` 扩展名。 */
export function stripScriptExtension(fileName: string): string {
  return fileName.endsWith(SCREENPLAY_FILE_EXTENSION)
    ? fileName.slice(0, -SCREENPLAY_FILE_EXTENSION.length)
    : fileName;
}
