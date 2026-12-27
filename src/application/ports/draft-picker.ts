import type { DraftFilePayload, Result } from '@shared/types';

/**
 * 粗稿文件选择/读取端口：主进程弹系统对话框并读取用户选择的粗稿文件，
 * 返回内容（不含绝对路径）；用户取消返回 null（取消不是错误）。
 * 生产实现：主进程 `MainDraftPicker` → 系统对话框 + 本地文件读取；
 * 测试实现：内存假端口。
 */
export interface DraftPicker {
  pickDraft(input: { readonly traceId: string }): Promise<Result<DraftFilePayload | null>>;
}
