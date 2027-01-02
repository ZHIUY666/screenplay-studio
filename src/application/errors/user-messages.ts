import { ERROR_CODES, isErrorCode, type AppError, type ErrorCode } from '@shared/errors';

export { ERROR_CODES, isErrorCode };
export type { ErrorCode };

/**
 * 面向用户的错误文案（可行动：告诉用户下一步能做什么）。
 * 测试保证 ERROR_CODES 中每个错误码都有条目且 hint 非空。
 */
export interface UserMessageSpec {
  readonly title: string;
  readonly hint: string;
  readonly retryable: boolean;
}

export const USER_MESSAGES: Readonly<Record<ErrorCode, UserMessageSpec>> = {
  FORMAT_MISSING_VERSION: {
    title: '.screenplay 文件缺少版本头',
    hint: '文件第一行必须以 %screenplay 1 开头。请在修复视图中修正后重新加载。',
    retryable: false,
  },
  FORMAT_UNSUPPORTED_VERSION: {
    title: '剧本格式版本不受支持',
    hint: '该文件可能由更高版本的应用创建。请升级应用后再打开；当前不会写回原文件。',
    retryable: false,
  },
  FORMAT_UNKNOWN_DIRECTIVE: {
    title: '存在未知的头部指令',
    hint: '检查文件头部 % 开头的指令名，只允许 %screenplay、%id、%title、%author。',
    retryable: false,
  },
  FORMAT_INVALID_DIRECTIVE: {
    title: '头部指令格式不正确',
    hint: '检查 % 指令写法（如 %screenplay 1、%id sp_xxx、%title 标题），修正后重新加载。',
    retryable: false,
  },
  FORMAT_UNKNOWN_TAG: {
    title: '存在未知的元素标签',
    hint: '只允许 @scene、@action、@character、@parenthetical、@dialogue、@transition 六种标签。',
    retryable: false,
  },
  FORMAT_INVALID_ATTRIBUTE: {
    title: '元素属性格式不正确',
    hint: '属性需写成 {id=xxx} 或 {id=xxx, number="1"}，不允许重复属性，修正后重新加载。',
    retryable: false,
  },
  FORMAT_UNKNOWN_ATTRIBUTE: {
    title: '存在未声明的属性',
    hint: '除 id 外，仅场景标题允许 number 属性。请删除多余属性后重新加载。',
    retryable: false,
  },
  FORMAT_DUPLICATE_ID: {
    title: '元素 id 重复',
    hint: '同一剧本内每个元素的 id 必须唯一，请修改重复的 id 后重新加载。',
    retryable: false,
  },
  FORMAT_MIGRATION_FAILED: {
    title: '剧本格式迁移失败',
    hint: '原文件未被修改。请先备份文件，再检查格式或联系支持。',
    retryable: false,
  },
  FORMAT_INVALID_SCREENPLAY: {
    title: '剧本文档未通过校验',
    hint: '文档结构或属性不符合要求，请检查元素类型与 id 是否合法。',
    retryable: false,
  },
  FS_NOT_FOUND: {
    title: '文件或目录不存在',
    hint: '确认文件未被移动或删除，然后重试。',
    retryable: true,
  },
  FS_PERMISSION_DENIED: {
    title: '没有权限访问文件',
    hint: '请检查文件或文件夹的读写权限，或换一个位置保存。',
    retryable: true,
  },
  FS_DISK_FULL: {
    title: '磁盘空间不足',
    hint: '请清理磁盘空间后重试；当前编辑内容仍保留在编辑器中。',
    retryable: true,
  },
  FS_ALREADY_EXISTS: {
    title: '目标文件已存在',
    hint: '请换一个文件名，或先删除、重命名已有文件。',
    retryable: false,
  },
  FS_INVALID_PATH: {
    title: '路径无效',
    hint: '请选择本机存在的文件夹，且文件名不能包含非法字符或以点开头。',
    retryable: false,
  },
  FS_READ_FAILED: {
    title: '读取文件失败',
    hint: '请确认文件可读且未被占用后重试。',
    retryable: true,
  },
  FS_WRITE_FAILED: {
    title: '写入文件失败',
    hint: '请检查磁盘、权限或文件占用情况后重试；未保存内容仍保留在编辑器中。',
    retryable: true,
  },
  FS_SCAN_FAILED: {
    title: '扫描剧本目录失败',
    hint: '请确认项目目录结构完整（包含 scripts 文件夹）后重试。',
    retryable: true,
  },
  SAVE_CONFLICT: {
    title: '文件已被外部修改',
    hint: '请选择：重新加载磁盘版本、用当前版本覆盖（会先写备份），或另存副本。',
    retryable: false,
  },
  SAVE_FAILED: {
    title: '保存失败',
    hint: '当前内容仍标记为未保存。请检查磁盘与权限后重试。',
    retryable: true,
  },
  SAVE_BACKUP_FAILED: {
    title: '写入自动保存副本失败',
    hint: '自动保存副本写入失败，本次没有覆盖原文件。请检查 .backup 目录权限后重试。',
    retryable: true,
  },
  EXPORT_PDF_FAILED: {
    title: '导出 PDF 失败',
    hint: '请确认目标位置可写后重试；可先用分页预览核对版式。',
    retryable: true,
  },
  EXPORT_DIAGNOSTICS_FAILED: {
    title: '导出诊断包失败',
    hint: '请确认目标位置可写后重试。',
    retryable: true,
  },
  IMPORT_FILE_TOO_LARGE: {
    title: '粗稿文件过大',
    hint: '文本文件不能超过 2MB，Word 文件不能超过 10MB。请拆分或换用更小的文件后再导入。',
    retryable: false,
  },
  IMPORT_UNSUPPORTED_FORMAT: {
    title: '文件格式不受支持',
    hint: '仅支持 .txt、.md、.markdown、.docx 粗稿文件或 .screenplay 纸游剧本文件，请选择其它格式后重试。',
    retryable: false,
  },
  IMPORT_EMPTY_FILE: {
    title: '粗稿文件没有可用内容',
    hint: '文件为空或未提取到任何文字。请打开文件确认有内容后再导入。',
    retryable: false,
  },
  IMPORT_INVALID_DOCX: {
    title: 'Word 文件损坏或无法识别',
    hint: '文件不是有效的 Word 文档（缺少正文或已损坏）。请用 Word 打开另存为 .docx 后再导入。',
    retryable: false,
  },
  IMPORT_READ_FAILED: {
    title: '读取粗稿文件失败',
    hint: '文件可能被占用、权限不足或并非文本。请关闭占用程序并确认文件可读后重试。',
    retryable: true,
  },
  STORYBOARD_IMPORT_UNSUPPORTED: {
    title: '不支持的分镜文件格式',
    hint: '仅支持 .storyboard 原生分镜或 .csv 模板文件，请重新选择。',
    retryable: false,
  },
  STORYBOARD_IMPORT_TOO_LARGE: {
    title: '分镜导入文件过大',
    hint: '.storyboard/.csv 不能超过 2MB，单张图片不能超过 5MB，最多 40 张图片。',
    retryable: false,
  },
  STORYBOARD_EXPORT_FAILED: {
    title: '导出分镜失败',
    hint: '请确认目标位置可写后重试。',
    retryable: true,
  },
  IPC_INVALID_PAYLOAD: {
    title: '请求参数不合法',
    hint: '这是程序内部错误，请重试；若持续出现请导出诊断包反馈。',
    retryable: false,
  },
  IPC_HANDLER_FAILED: {
    title: '后台操作失败',
    hint: '请重试；若持续出现请导出诊断包反馈。',
    retryable: true,
  },
  IPC_UNAVAILABLE: {
    title: '无法连接桌面后台服务',
    hint: '请从桌面应用中打开本页面，或重启应用。',
    retryable: true,
  },
  AGENT_DISABLED: {
    title: '助手功能已关闭',
    hint: '请在助手设置中启用助手后再使用。',
    retryable: false,
  },
  AGENT_NOT_CONFIGURED: {
    title: '助手尚未完成配置',
    hint: '请打开助手设置，填写 Base URL、模型与 API Key，并确认隐私说明。',
    retryable: false,
  },
  AGENT_AUTH_FAILED: {
    title: '模型服务认证失败',
    hint: '请检查 API Key 是否正确、是否过期以及是否有权访问该模型。',
    retryable: false,
  },
  AGENT_RATE_LIMITED: {
    title: '模型服务请求过于频繁',
    hint: '请稍后重试；也可在设置中更换模型或端点。',
    retryable: true,
  },
  AGENT_NETWORK_FAILED: {
    title: '无法连接模型服务',
    hint: '请检查网络与 Base URL 是否正确，然后重试。',
    retryable: true,
  },
  AGENT_REQUEST_TIMEOUT: {
    title: '模型请求超时',
    hint: '请检查网络或缩短问题后重试。',
    retryable: true,
  },
  AGENT_PROVIDER_INVALID_RESPONSE: {
    title: '模型服务返回了无法识别的响应',
    hint: '请确认 Base URL 兼容 OpenAI Chat Completions 协议，或更换模型后重试。',
    retryable: false,
  },
  AGENT_TOOL_INPUT_INVALID: {
    title: '助手生成的工具参数不合法',
    hint: '可让助手重新生成，或换一种说法描述需求。',
    retryable: true,
  },
  AGENT_APPROVAL_STALE: {
    title: '文件已变化，变更已过期',
    hint: '当前分镜在提议后被修改，未覆盖磁盘内容。请让助手重新读取分镜并重新提议。',
    retryable: true,
  },
  AGENT_LIMIT_EXCEEDED: {
    title: '助手运行达到步数或并发上限',
    hint: '请缩小需求范围或新建会话后重试。',
    retryable: true,
  },
  AGENT_SESSION_FAILED: {
    title: '会话读取或保存失败',
    hint: '请新建会话后重试；已有会话文件不会被自动删除。',
    retryable: true,
  },
  AGENT_DOUBAO_CLI_NOT_FOUND: {
    title: '未检测到豆包 CLI',
    hint: '请先安装 @bytedance/doubao-cli（npm install -g @bytedance/doubao-cli），或在助手设置中填写本机 doubao CLI 路径后重试。',
    retryable: false,
  },
  AGENT_DOUBAO_CLI_LOGIN_REQUIRED: {
    title: '豆包 CLI 尚未登录',
    hint: '请在终端运行 doubao login 完成登录（按提示在豆包中确认）后重试。',
    retryable: false,
  },
  AGENT_DOUBAO_CLI_TIMEOUT: {
    title: '豆包 CLI 执行超时',
    hint: '任务运行时间过长已被终止；请拆分需求、缩小范围后重试。若项目文件可能已产生部分改动，请检查后再保存。',
    retryable: true,
  },
  AGENT_DOUBAO_CLI_FAILED: {
    title: '豆包 CLI 执行失败',
    hint: '请查看下方输出中的错误信息，确认豆包 CLI 状态与项目目录权限后重试。',
    retryable: true,
  },
  AGENT_DOUBAO_CLI_BUSY: {
    title: '豆包 CLI 正在执行其它任务',
    hint: '同一时间只允许一个豆包 CLI 任务；请等待当前任务结束或取消后再试。',
    retryable: true,
  },
  AGENT_DOUBAO_CLI_DENIED: {
    title: '豆包 CLI 未获得所需权限',
    hint: '当前权限模式未允许该操作；请确认是否选择了正确的「允许修改当前项目」模式并在豆包 CLI 中完成授权。',
    retryable: false,
  },
  AGENT_DOUBAO_CLI_UNAVAILABLE: {
    title: '豆包 CLI 插件不可用',
    hint: '请在插件管理中启用内置插件「豆包 CLI」，并确认应用插件功能总开关已开启。',
    retryable: false,
  },
  PLUGIN_MANIFEST_INVALID: {
    title: '插件清单不合法',
    hint: '请检查 plugin.json 的字段、贡献点与文件路径是否符合插件规范。',
    retryable: false,
  },
  PLUGIN_INCOMPATIBLE: {
    title: '插件与当前版本不兼容',
    hint: '请升级应用或更换兼容的插件版本；首版不支持导入/导出/检查或写工具贡献。',
    retryable: false,
  },
  PLUGIN_PACKAGE_UNSAFE: {
    title: '插件包不安全或已损坏',
    hint: '请确认压缩包来源可信，且不包含路径穿越、符号链接或超出大小限制的文件。',
    retryable: false,
  },
  PLUGIN_ALREADY_INSTALLED: {
    title: '插件已安装或标识冲突',
    hint: '相同版本无需重复安装；如需替换请先卸载旧插件，官方保留前缀不可冒用。',
    retryable: false,
  },
  PLUGIN_PERMISSION_DENIED: {
    title: '插件权限请求被拒绝',
    hint: '首版仅允许 project:read 与只读工具；升级扩大权限时需重新确认后才能启用。',
    retryable: false,
  },
  PLUGIN_TIMEOUT: {
    title: '插件响应超时',
    hint: '已终止本次插件调用；请稍后重试，若频繁超时会自动停用该插件。',
    retryable: true,
  },
  PLUGIN_CRASHED: {
    title: '插件进程异常退出',
    hint: '请重试或重新启用插件；连续崩溃会自动熔断停用，不影响其他功能。',
    retryable: true,
  },
  PLUGIN_INVALID_OUTPUT: {
    title: '插件返回了不合法的结果',
    hint: '结果已被拒绝，未写入或更新任何数据；请联系插件作者更新兼容版本。',
    retryable: false,
  },
  PLUGIN_DISABLED: {
    title: '插件已停用或不可用',
    hint: '请在插件设置中启用该插件，或检查插件功能总开关与兼容状态。',
    retryable: false,
  },
  PLUGIN_IO_FAILED: {
    title: '插件文件读写失败',
    hint: '请检查用户数据目录权限与磁盘空间后重试；已安装的旧版本不会被破坏。',
    retryable: true,
  },
  SYSTEM_INVALID_INPUT: {
    title: '输入内容不合法',
    hint: '请检查名称、标题或文件名后重试。',
    retryable: false,
  },
  SYSTEM_PROJECT_INVALID: {
    title: '项目配置损坏或不受支持',
    hint: 'project.json 缺失、格式错误或版本过高。请从备份恢复，或新建项目。',
    retryable: false,
  },
  SYSTEM_UNEXPECTED: {
    title: '发生意外错误',
    hint: '请重试；若持续出现请导出诊断包反馈。',
    retryable: true,
  },
};

export function getUserMessage(code: ErrorCode): UserMessageSpec {
  return USER_MESSAGES[code];
}

/** 取 traceId 后 6 位作为面向用户的短编号。 */
export function formatShortTraceId(traceId: string): string {
  const trimmed = traceId.trim();
  return trimmed.length <= 6 ? trimmed : trimmed.slice(-6);
}

export interface UserFacingError {
  readonly code: ErrorCode;
  readonly traceId: string;
  readonly shortTraceId: string;
  readonly title: string;
  readonly hint: string;
  readonly retryable: boolean;
}

/** 把 AppError 映射为可行动文案；绝不包含原始堆栈。 */
export function describeAppError(error: AppError): UserFacingError {
  const spec = USER_MESSAGES[error.code];
  return {
    code: error.code,
    traceId: error.traceId,
    shortTraceId: formatShortTraceId(error.traceId),
    title: spec.title,
    hint: spec.hint,
    retryable: error.retryable,
  };
}
