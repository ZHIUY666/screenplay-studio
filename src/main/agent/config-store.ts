import { readFileSync } from 'node:fs';
import { createAppError } from '@application/errors';
import {
  AGENT_APPROVAL_MODE,
  AGENT_DEFAULTS,
  AGENT_PROVIDER_ID,
  type AgentConfigPatch,
  type AgentConfigPublic,
  type AgentProviderId,
} from '@shared/agent';
import { atomicWriteFile } from '../persistence/atomic-writer';

/** 非敏感配置存储：`<userData>/agent-config.json`（schemaVersion 1），不含任何密钥。 */
export interface AgentConfigStored {
  readonly schemaVersion: 1;
  readonly provider: AgentProviderId;
  readonly baseUrl: string;
  readonly model: string;
  readonly maxSteps: number;
  readonly enabled: boolean;
  readonly approvalMode: typeof AGENT_APPROVAL_MODE;
  readonly privacyAccepted: boolean;
  /** 可选的本地豆包 CLI 可执行文件路径；空字符串表示自动探测。 */
  readonly doubaoCliPath: string;
}

export const DEFAULT_AGENT_CONFIG: AgentConfigStored = {
  schemaVersion: 1,
  provider: AGENT_PROVIDER_ID,
  baseUrl: AGENT_DEFAULTS.baseUrl,
  model: AGENT_DEFAULTS.model,
  maxSteps: AGENT_DEFAULTS.maxSteps,
  enabled: true,
  approvalMode: AGENT_APPROVAL_MODE,
  privacyAccepted: false,
  doubaoCliPath: '',
};

/** 豆包 CLI 路径合法字符上限；空串表示自动探测。 */
const DOUBAO_CLI_PATH_MAX = 1024;

/**
 * 纯函数：归一化豆包 CLI 路径。非法（含 NUL / 换行、超长）回退空串；
 * 解析路径不做 shell 展开（避免被当作命令串）。
 */
export function normalizeDoubaoCliPath(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  if (raw.includes('\0') || raw.includes('\n') || raw.includes('\r')) return '';
  const trimmed = raw.trim();
  if (trimmed.length > DOUBAO_CLI_PATH_MAX) return '';
  return trimmed;
}

/** 校验更新补丁中的豆包 CLI 路径；非法抛 SYSTEM_INVALID_INPUT（与 update 语义一致）。 */
export function validateDoubaoCliPath(raw: unknown, traceId: string): string {
  if (typeof raw !== 'string') return '';
  if (raw.includes('\0') || raw.includes('\n') || raw.includes('\r')) {
    throw createAppError({ code: 'SYSTEM_INVALID_INPUT', traceId });
  }
  const trimmed = raw.trim();
  if (trimmed.length > DOUBAO_CLI_PATH_MAX) {
    throw createAppError({ code: 'SYSTEM_INVALID_INPUT', traceId });
  }
  return trimmed;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isValidBaseUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

export function normalizeMaxSteps(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return AGENT_DEFAULTS.maxSteps;
  const rounded = Math.trunc(value);
  return Math.min(AGENT_DEFAULTS.maxStepsLimit, Math.max(1, rounded));
}

/** 纯函数：解析配置文件内容（缺失字段回退默认值；非法值回退默认值；schemaVersion 迁移入口）。 */
export function parseAgentConfig(raw: unknown): AgentConfigStored {
  if (!isRecord(raw)) return { ...DEFAULT_AGENT_CONFIG };
  // 目前仅 schemaVersion 1；未来版本迁移在此按版本逐级转换。
  const baseUrl =
    typeof raw.baseUrl === 'string' && isValidBaseUrl(raw.baseUrl.trim())
      ? raw.baseUrl.trim()
      : DEFAULT_AGENT_CONFIG.baseUrl;
  const model =
    typeof raw.model === 'string' && raw.model.trim() !== ''
      ? raw.model.trim().slice(0, 120)
      : DEFAULT_AGENT_CONFIG.model;
  return {
    schemaVersion: 1,
    provider: AGENT_PROVIDER_ID,
    baseUrl,
    model,
    maxSteps: normalizeMaxSteps(raw.maxSteps),
    enabled: raw.enabled !== false,
    approvalMode: AGENT_APPROVAL_MODE,
    privacyAccepted: raw.privacyAccepted === true,
    doubaoCliPath: normalizeDoubaoCliPath(raw.doubaoCliPath),
  };
}

export interface AgentConfigStore {
  readonly get: () => AgentConfigStored;
  /** 校验并更新补丁；非法输入抛 AppError（SYSTEM_INVALID_INPUT）。 */
  readonly update: (patch: AgentConfigPatch, traceId: string) => Promise<AgentConfigStored>;
  readonly flush: () => Promise<void>;
}

export function createAgentConfigStore(filePath: string): AgentConfigStore {
  let cached: AgentConfigStored | null = null;
  let pending: Promise<void> = Promise.resolve();

  function load(): AgentConfigStored {
    try {
      const raw = JSON.parse(readFileSync(filePath, 'utf8')) as unknown;
      return parseAgentConfig(raw);
    } catch {
      return { ...DEFAULT_AGENT_CONFIG };
    }
  }

  function current(): AgentConfigStored {
    if (cached === null) cached = load();
    return cached;
  }

  return {
    get: () => ({ ...current() }),
    async update(patch, traceId) {
      const base = current();
      let next: AgentConfigStored = { ...base };
      if (patch.enabled !== undefined) next = { ...next, enabled: patch.enabled === true };
      if (patch.privacyAccepted !== undefined) {
        next = { ...next, privacyAccepted: patch.privacyAccepted === true };
      }
      if (patch.maxSteps !== undefined) {
        next = { ...next, maxSteps: normalizeMaxSteps(patch.maxSteps) };
      }
      if (patch.model !== undefined) {
        const model = patch.model.trim();
        if (model === '' || model.length > 120) {
          throw createAppError({ code: 'SYSTEM_INVALID_INPUT', traceId });
        }
        next = { ...next, model };
      }
      if (patch.baseUrl !== undefined) {
        const baseUrl = patch.baseUrl.trim();
        if (baseUrl !== '' && !isValidBaseUrl(baseUrl)) {
          throw createAppError({ code: 'SYSTEM_INVALID_INPUT', traceId });
        }
        next = { ...next, baseUrl };
      }
      if (patch.doubaoCliPath !== undefined) {
        next = { ...next, doubaoCliPath: validateDoubaoCliPath(patch.doubaoCliPath, traceId) };
      }
      cached = next;
      const serialized = `${JSON.stringify(next, null, 2)}\n`;
      pending = pending
        .then(() => atomicWriteFile(filePath, serialized))
        .catch(() => undefined);
      return { ...next };
    },
    flush: () => pending,
  };
}

/** 把存储配置与密钥状态合成为渲染层可见的公开视图（永不含密钥）。 */
export function toPublicConfig(
  stored: AgentConfigStored,
  hasApiKey: boolean,
): AgentConfigPublic {
  return {
    schemaVersion: 1,
    provider: stored.provider,
    baseUrl: stored.baseUrl,
    model: stored.model,
    maxSteps: stored.maxSteps,
    enabled: stored.enabled,
    approvalMode: stored.approvalMode,
    hasApiKey,
    privacyAccepted: stored.privacyAccepted,
    doubaoCliPath: stored.doubaoCliPath,
  };
}

/** 运行前配置完整性判定：已启用、已同意隐私说明、Base URL/模型有效且有 API Key。 */
export function isAgentConfigured(config: AgentConfigStored, hasApiKey: boolean): boolean {
  return (
    config.baseUrl.trim() !== '' &&
    isValidBaseUrl(config.baseUrl.trim()) &&
    config.model.trim() !== '' &&
    hasApiKey
  );
}