import { createAppError } from '@application/errors';
import type { AppError } from '@shared/errors';
import type { PluginErrorCode } from '@shared/plugins';

/** 插件领域统一错误构造：message 必须是脱敏后的可行动中文，不含绝对路径/内容/密钥。 */
export function createPluginError(
  code: PluginErrorCode,
  message: string,
  traceId = 'plugin',
): AppError {
  return createAppError({ code, message, traceId });
}