import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_AGENT_CONFIG,
  parseAgentConfig,
} from '../../../src/main/agent/config-store';
import {
  normalizeInterruptedSession,
  parseAgentSession,
} from '../../../src/main/agent/session-store';
import {
  createAgentSecretStore,
  type SafeStorageLike,
} from '../../../src/main/agent/secret-store';
import type { AgentSession } from '@shared/agent';

const tempDirs: string[] = [];

afterEach(async () => {
  for (const dir of tempDirs) await rm(dir, { recursive: true, force: true });
  tempDirs.length = 0;
});

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'sp-agent-store-'));
  tempDirs.push(dir);
  return dir;
}

/** 可逆的假加密：按固定密钥 XOR，再转 base64；密文不直接包含明文。 */
function makeFakeSafeStorage(available: boolean): SafeStorageLike {
  const key = 'secret-fixed-key';
  return {
    isEncryptionAvailable: () => available,
    encryptString(plainText: string): Buffer {
      const bytes = Buffer.from(plainText, 'utf8');
      const xored = Buffer.from(bytes.map((byte, index) => byte ^ key.charCodeAt(index % key.length)));
      return xored;
    },
    decryptString(encrypted: Buffer): string {
      const xored = Buffer.from(
        encrypted.map((byte, index) => byte ^ key.charCodeAt(index % key.length)),
      );
      return xored.toString('utf8');
    },
  };
}

describe('配置解析（parseAgentConfig）', () => {
  it('缺失/非法输入回退默认值', () => {
    expect(parseAgentConfig(null)).toEqual({ ...DEFAULT_AGENT_CONFIG });
    expect(parseAgentConfig('not-an-object')).toEqual({ ...DEFAULT_AGENT_CONFIG });
    expect(parseAgentConfig(42)).toEqual({ ...DEFAULT_AGENT_CONFIG });
  });

  it('默认 enabled 为 true、privacyAccepted 为 false', () => {
    const parsed = parseAgentConfig({});
    expect(parsed.enabled).toBe(true);
    expect(parsed.privacyAccepted).toBe(false);
  });

  it('接受 http 与 https Base URL，拒绝其他协议', () => {
    expect(parseAgentConfig({ baseUrl: 'http://127.0.0.1:8080/v1' }).baseUrl).toBe(
      'http://127.0.0.1:8080/v1',
    );
    expect(parseAgentConfig({ baseUrl: 'https://api.example.com/v1' }).baseUrl).toBe(
      'https://api.example.com/v1',
    );
    expect(parseAgentConfig({ baseUrl: 'ftp://example.com/v1' }).baseUrl).toBe(
      DEFAULT_AGENT_CONFIG.baseUrl,
    );
    expect(parseAgentConfig({ baseUrl: 'not a url' }).baseUrl).toBe(DEFAULT_AGENT_CONFIG.baseUrl);
  });

  it('空模型名回退默认模型，非空模型保留并截断', () => {
    expect(parseAgentConfig({ model: '' }).model).toBe(DEFAULT_AGENT_CONFIG.model);
    expect(parseAgentConfig({ model: '  ' }).model).toBe(DEFAULT_AGENT_CONFIG.model);
    expect(parseAgentConfig({ model: 'my-model' }).model).toBe('my-model');
  });

  it('maxSteps 非法回退默认值，越界按上下限规整', () => {
    expect(parseAgentConfig({ maxSteps: 'abc' }).maxSteps).toBe(DEFAULT_AGENT_CONFIG.maxSteps);
    expect(parseAgentConfig({ maxSteps: 100 }).maxSteps).toBe(24);
    expect(parseAgentConfig({ maxSteps: 0 }).maxSteps).toBe(1);
    expect(parseAgentConfig({ maxSteps: 5 }).maxSteps).toBe(5);
  });

  it('enabled 显式 false 才关闭，privacyAccepted 显式 true 才已同意', () => {
    expect(parseAgentConfig({ enabled: false }).enabled).toBe(false);
    expect(parseAgentConfig({ privacyAccepted: true }).privacyAccepted).toBe(true);
  });
});

describe('会话解析与中断归一化', () => {
  function makeValidSession(overrides: Partial<AgentSession> = {}): AgentSession {
    return {
      schemaVersion: 1,
      id: 'sess_1',
      projectId: 'prj_1',
      title: '对话 1',
      createdAtMs: 1_000,
      updatedAtMs: 2_000,
      status: 'idle',
      messages: [
        { id: 'msg_1', role: 'user', text: '你好', createdAtMs: 1_000, status: 'completed' },
      ],
      ...overrides,
    };
  }

  it('合法会话解析成功，损坏会话返回 null', () => {
    expect(parseAgentSession(makeValidSession())).not.toBeNull();
    expect(parseAgentSession(null)).toBeNull();
    expect(parseAgentSession({ id: 'x' })).toBeNull();
    expect(parseAgentSession({ ...makeValidSession(), schemaVersion: 99 })).toBeNull();
  });

  it('running 会话加载时归一化为 interrupted，不重放挂起审批', () => {
    const session = makeValidSession({
      status: 'running',
      messages: [
        { id: 'msg_1', role: 'user', text: '你好', createdAtMs: 1_000, status: 'completed' },
        {
          id: 'msg_2',
          role: 'assistant',
          text: '',
          createdAtMs: 1_500,
          status: 'pending',
          toolCalls: [
            { id: 'call_1', name: 'add_shot', risk: 'write', status: 'awaiting_approval', summary: '添加镜头' },
            { id: 'call_2', name: 'read_storyboard', risk: 'read', status: 'proposed', summary: '读取分镜' },
            { id: 'call_3', name: 'set_storyboard_title', risk: 'write', status: 'approved', summary: '修改标题' },
          ],
        },
      ],
    });
    const normalized = normalizeInterruptedSession(session);
    expect(normalized.status).toBe('interrupted');
    const assistant = normalized.messages[1]!;
    expect(assistant.status).toBe('interrupted');
    expect(assistant.toolCalls!.map((call) => call.status)).toEqual([
      'interrupted',
      'interrupted',
      'interrupted',
    ]);
  });

  it('已完成消息与 idle 会话不被改动', () => {
    const session = makeValidSession();
    const normalized = normalizeInterruptedSession(session);
    expect(normalized.status).toBe('idle');
    expect(normalized.messages[0]!.status).toBe('completed');
  });
});

describe('API Key 安全存储（secret-store）', () => {
  it('加密落盘：文件不含明文，重新加载可解密', async () => {
    const dir = await makeTempDir();
    const filePath = path.join(dir, 'agent-secrets.json');
    const store = createAgentSecretStore({
      filePath,
      safeStorage: makeFakeSafeStorage(true),
    });
    await store.setApiKey('test-secret-key-123', 'tr_secret');
    expect(store.hasApiKey()).toBe(true);
    expect(store.getApiKey()).toBe('test-secret-key-123');

    const onDisk = await readFile(filePath, 'utf8');
    expect(onDisk).not.toContain('test-secret-key-123');
    expect(onDisk).not.toContain('secret-key-123');

    // 用新实例从磁盘读取（模拟重启后加载）。
    const reopened = createAgentSecretStore({
      filePath,
      safeStorage: makeFakeSafeStorage(true),
    });
    expect(reopened.getApiKey()).toBe('test-secret-key-123');
  });

  it('clear 删除密钥文件并清空内存', async () => {
    const dir = await makeTempDir();
    const filePath = path.join(dir, 'agent-secrets.json');
    const store = createAgentSecretStore({
      filePath,
      safeStorage: makeFakeSafeStorage(true),
    });
    await store.setApiKey('to-be-cleared', 'tr_secret');
    await store.clearApiKey();
    expect(store.hasApiKey()).toBe(false);
    expect(store.getApiKey()).toBe(null);
    await expect(stat(filePath)).rejects.toThrow();
  });

  it('加密不可用时仅内存保存，不落盘明文', async () => {
    const dir = await makeTempDir();
    const filePath = path.join(dir, 'agent-secrets.json');
    const store = createAgentSecretStore({
      filePath,
      safeStorage: makeFakeSafeStorage(false),
    });
    await store.setApiKey('memory-only-key', 'tr_secret');
    expect(store.isMemoryOnly()).toBe(true);
    expect(store.getApiKey()).toBe('memory-only-key');
    await expect(stat(filePath)).rejects.toThrow();
  });

  it('空密钥被拒绝（SYSTEM_INVALID_INPUT 语义）', async () => {
    const dir = await makeTempDir();
    const filePath = path.join(dir, 'agent-secrets.json');
    const store = createAgentSecretStore({
      filePath,
      safeStorage: makeFakeSafeStorage(true),
    });
    await expect(store.setApiKey('   ', 'tr_secret')).rejects.toThrow();
  });
});
