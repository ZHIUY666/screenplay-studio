import { readFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { createAppError } from '@application/errors';
import { atomicWriteFile } from '../persistence/atomic-writer';

/**
 * API Key 存储：仅主进程持有。使用 Electron `safeStorage` 加密后写
 * `<userData>/agent-secrets.json`；系统加密不可用时拒绝保存（绝不落明文），
 * 仅保留进程内存中的临时密钥。明文永不出现在日志/配置/渲染层响应中。
 */
export interface SafeStorageLike {
  isEncryptionAvailable(): boolean;
  encryptString(plainText: string): Buffer;
  decryptString(encrypted: Buffer): string;
}

interface SecretsFile {
  readonly schemaVersion: 1;
  readonly algorithm: 'safeStorage';
  readonly ciphertextBase64: string;
}

export interface AgentSecretStore {
  /** 是否已保存密钥（加密文件可解密或内存中有临时密钥）。 */
  readonly hasApiKey: () => boolean;
  /** 主进程内部获取明文密钥；缺失/损坏返回 null。 */
  readonly getApiKey: () => string | null;
  readonly setApiKey: (apiKey: string, traceId: string) => Promise<void>;
  readonly clearApiKey: () => Promise<void>;
  /** 是否仅保存在内存（系统加密不可用时）。 */
  readonly isMemoryOnly: () => boolean;
}

export function createAgentSecretStore(input: {
  readonly filePath: string;
  readonly safeStorage: SafeStorageLike;
}): AgentSecretStore {
  let cached: string | null = null;
  let loaded = false;
  let memoryOnly = false;

  function loadFromDisk(): string | null {
    try {
      const raw = JSON.parse(readFileSync(input.filePath, 'utf8')) as unknown;
      if (typeof raw !== 'object' || raw === null) return null;
      const record = raw as Record<string, unknown>;
      if (
        record.schemaVersion !== 1 ||
        record.algorithm !== 'safeStorage' ||
        typeof record.ciphertextBase64 !== 'string'
      ) {
        return null;
      }
      if (!input.safeStorage.isEncryptionAvailable()) return null;
      const decrypted = input.safeStorage.decryptString(
        Buffer.from(record.ciphertextBase64, 'base64'),
      );
      return decrypted.length > 0 ? decrypted : null;
    } catch {
      return null;
    }
  }

  function ensureLoaded(): string | null {
    if (!loaded) {
      cached = loadFromDisk();
      loaded = true;
    }
    return cached;
  }

  return {
    hasApiKey: () => {
      const key = ensureLoaded();
      return key !== null && key.trim() !== '';
    },
    getApiKey: () => {
      const key = ensureLoaded();
      return key !== null && key.trim() !== '' ? key : null;
    },
    async setApiKey(apiKey, traceId) {
      const normalized = apiKey.trim();
      if (normalized === '') {
        throw createAppError({ code: 'SYSTEM_INVALID_INPUT', traceId });
      }
      loaded = true;
      if (!input.safeStorage.isEncryptionAvailable()) {
        // 系统加密不可用：只保留内存临时密钥，明确拒绝落盘明文。
        cached = normalized;
        memoryOnly = true;
        await rm(input.filePath, { force: true }).catch(() => undefined);
        return;
      }
      const encrypted = input.safeStorage.encryptString(normalized);
      const payload: SecretsFile = {
        schemaVersion: 1,
        algorithm: 'safeStorage',
        ciphertextBase64: encrypted.toString('base64'),
      };
      await atomicWriteFile(input.filePath, `${JSON.stringify(payload, null, 2)}\n`);
      cached = normalized;
      memoryOnly = false;
    },
    async clearApiKey() {
      cached = null;
      loaded = true;
      memoryOnly = false;
      await rm(input.filePath, { force: true }).catch(() => undefined);
    },
    isMemoryOnly: () => memoryOnly,
  };
}