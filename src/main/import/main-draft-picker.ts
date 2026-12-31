import { promises as fsPromises } from 'node:fs';
import path from 'node:path';
import type { BrowserWindow, Dialog } from 'electron';
import { createAppError } from '@application/errors/app-error';
import type { DraftPicker } from '@application/ports/draft-picker';
import type { DraftFilePayload, Result } from '@shared/types';
import { parseDraftFile } from './draft-file';

/**
 * 主进程粗稿文件选择适配器：弹系统对话框（或 E2E 环境变量注入路径），读取字节后
 * 交给纯函数 `parseDraftFile` 解析。只把基础文件名 / 文本回传，不暴露绝对路径；
 * 读取失败映射 `IMPORT_READ_FAILED`；日志不记路径 / 文件名 / 正文。
 */
export interface MainDraftPickerDeps {
  readonly dialog: Pick<Dialog, 'showOpenDialog'>;
  readonly getMainWindow: () => BrowserWindow | null;
}

const DIALOG_TITLE = '选择粗稿文件';
const FILE_FILTERS = [
  { name: '粗稿文件', extensions: ['txt', 'md', 'markdown', 'docx', 'screenplay'] },
];

/** E2E 注入：预置粗稿文件路径；设置后跳过原生文件对话框。 */
const ENV_PICK_DRAFT = 'SCREENPLAY_E2E_PICK_DRAFT';

export function createMainDraftPicker(deps: MainDraftPickerDeps): DraftPicker {
  async function chooseDraftFile(traceId: string): Promise<Result<DraftFilePayload | null>> {
    const envPath = process.env[ENV_PICK_DRAFT];
    let filePath: string | null;

    if (envPath !== undefined && envPath !== '') {
      filePath = envPath;
    } else {
      const window = deps.getMainWindow();
      const choice =
        window !== null
          ? await deps.dialog.showOpenDialog(window, { properties: ['openFile'], title: DIALOG_TITLE, filters: FILE_FILTERS })
          : await deps.dialog.showOpenDialog({ properties: ['openFile'], title: DIALOG_TITLE, filters: FILE_FILTERS });
      if (choice.canceled) return { ok: true, value: null };
      filePath = choice.filePaths[0] ?? null;
    }

    if (filePath === null) return { ok: true, value: null };

    let bytes: Buffer;
    try {
      bytes = await fsPromises.readFile(filePath);
    } catch {
      return {
        ok: false,
        error: createAppError({ code: 'IMPORT_READ_FAILED', traceId }),
      };
    }

    return parseDraftFile({ fileName: path.basename(filePath), bytes, traceId });
  }

  return {
    pickDraft: ({ traceId }) => chooseDraftFile(traceId),
  };
}
