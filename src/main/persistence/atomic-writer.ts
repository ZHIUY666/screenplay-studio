import { randomBytes } from 'node:crypto';
import { open, rename, rm, writeFile, type FileHandle } from 'node:fs/promises';
import { dirname, join } from 'node:path';

/**
 * 原子写：同目录临时文件 → 写入 → fsync → rename 覆盖目标。
 * 任一步失败都会 best-effort 删除临时文件，绝不把半成品留在目录里。
 * 映射后的系统错误由调用方（仓库层）统一转成 AppError。
 */

function tmpPath(targetPath: string): string {
  const dir = dirname(targetPath);
  const base = targetPath.split(/[\\/]/).pop() ?? 'target';
  const suffix = randomBytes(4).toString('hex');
  return join(dir, `.${base}.${process.pid}.${suffix}.tmp`);
}

/**
 * 把内容原子写入 `targetPath`。调用方负责目录已存在。
 * @throws 写入或 rename 失败时抛出原始系统错误（临时文件已被 best-effort 删除）。
 */
export async function atomicWriteFile(targetPath: string, data: string | Buffer): Promise<void> {
  const tempPath = tmpPath(targetPath);
  let handle: FileHandle | null = null;
  try {
    await writeFile(tempPath, data);
    handle = await open(tempPath, 'r+');
    await handle.sync();
    await handle.close();
    handle = null;
    await rename(tempPath, targetPath);
  } catch (error) {
    await handle?.close().catch(() => undefined);
    await rm(tempPath, { force: true }).catch(() => undefined);
    throw error;
  }
}
