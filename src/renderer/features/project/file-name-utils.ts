import { SCREENPLAY_FILE_EXTENSION } from '@shared/constants';

export { uniqueScriptFileName } from '@shared/file-name';

/** 去掉 `.screenplay` 扩展名。 */
export function stripScriptExtension(fileName: string): string {
  return fileName.endsWith(SCREENPLAY_FILE_EXTENSION)
    ? fileName.slice(0, -SCREENPLAY_FILE_EXTENSION.length)
    : fileName;
}
