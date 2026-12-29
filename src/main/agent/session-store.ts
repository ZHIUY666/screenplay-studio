import { mkdir, readdir, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { createAppError } from '@application/errors';
import {
  AGENT_DEFAULTS,
  type AgentMessage,
  type AgentSession,
  type AgentSessionSummary,
  type AgentToolCallSummary,
} from '@shared/agent';
import { atomicWriteFile } from '../persistence/atomic-writer';

/**
 * 按项目保存会话：`<userData>/agent/sessions/<projectId>/<sessionId>.json`（不写入项目目录）。
 * JSON 原子写入、schemaVersion 1；损坏会话跳过；加载时把未完成运行归一化为 `interrupted`，
 * 绝不重放写入。会话只保存文本与工具摘要，不保存整份剧本/分镜副本。
 */

const safeIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/, 'id 不合法');

const stampSchema = z.strictObject({
  mtimeMs: z.number().finite().min(0),
  size: z.number().int().min(0),
});

const toolRiskSchema = z.enum(['read', 'write', 'destructive', 'export']);

const diffFieldSchema = z.strictObject({
  field: z.string(),
  label: z.string(),
  before: z.string(),
  after: z.string(),
});

const diffShotChangeSchema = z.strictObject({
  kind: z.enum(['added', 'removed', 'changed', 'moved']),
  shotId: z.string().nullable(),
  shotNo: z.string(),
  title: z.string(),
  fields: z.array(diffFieldSchema),
  fromIndex: z.number().int().optional(),
  toIndex: z.number().int().optional(),
});

const diffSchema = z.strictObject({
  toolName: z.string(),
  action: z.string(),
  target: z.strictObject({
    kind: z.enum(['storyboard', 'export', 'none']),
    scriptId: z.string(),
    fileName: z.string().nullable().optional(),
    format: z.string().nullable().optional(),
  }),
  summary: z.strictObject({
    added: z.number().int(),
    removed: z.number().int(),
    changed: z.number().int(),
    moved: z.number().int(),
    totalBefore: z.number().int(),
    totalAfter: z.number().int(),
    durationBeforeSec: z.number(),
    durationAfterSec: z.number(),
  }),
  titleChange: diffFieldSchema.nullable(),
  changes: z.array(diffShotChangeSchema),
  omittedChanges: z.number().int(),
  backupPlanned: z.boolean(),
  warnings: z.array(z.string()),
  exportInfo: z
    .strictObject({
      fileName: z.string(),
      format: z.string(),
      bytes: z.number().int(),
      overwrite: z.boolean(),
    })
    .optional(),
});

const pluginToolSourceSchema = z.strictObject({
  kind: z.literal('plugin'),
  pluginId: z.string().min(1),
  pluginVersion: z.string().min(1),
  pluginName: z.string().min(1),
});

const toolCallSchema = z.strictObject({
  id: z.string(),
  name: z.string(),
  risk: toolRiskSchema,
  source: pluginToolSourceSchema.optional(),
  status: z.enum([
    'proposed',
    'awaiting_approval',
    'approved',
    'rejected',
    'executed',
    'failed',
    'stale',
    'cancelled',
    'interrupted',
  ]),
  summary: z.string(),
  errorCode: z.string().optional(),
  diff: diffSchema.optional(),
  newStamp: stampSchema.nullable().optional(),
});

const messageSchema = z.strictObject({
  id: z.string(),
  role: z.enum(['user', 'assistant']),
  text: z.string(),
  createdAtMs: z.number().finite().min(0),
  status: z.enum(['pending', 'completed', 'failed', 'cancelled', 'interrupted']),
  errorCode: z.string().optional(),
  toolCalls: z.array(toolCallSchema).optional(),
});

const sessionSchema = z.strictObject({
  schemaVersion: z.literal(1),
  id: safeIdSchema,
  projectId: safeIdSchema,
  title: z.string().max(200),
  createdAtMs: z.number().finite().min(0),
  updatedAtMs: z.number().finite().min(0),
  status: z.enum(['idle', 'running', 'interrupted']),
  messages: z.array(messageSchema),
});

export interface AgentSessionStore {
  readonly list: (projectId: string) => Promise<readonly AgentSessionSummary[]>;
  readonly get: (projectId: string, sessionId: string) => Promise<AgentSession | null>;
  readonly create: (projectId: string, title?: string | null) => Promise<AgentSession>;
  readonly save: (projectId: string, session: AgentSession) => Promise<void>;
  readonly remove: (projectId: string, sessionId: string) => Promise<void>;
}

/** 纯函数：解析会话 JSON；不合法返回 null。 */
export function parseAgentSession(raw: unknown): AgentSession | null {
  const parsed = sessionSchema.safeParse(raw);
  if (!parsed.success) return null;
  return parsed.data as AgentSession;
}

/**
 * 纯函数：加载时归一化未完成运行 —— 状态 running → interrupted，
 * pending 消息/toolCall → interrupted；绝不重放写入。
 */
export function normalizeInterruptedSession(session: AgentSession): AgentSession {
  const messages: AgentMessage[] = session.messages.map((message) => {
    const toolCalls = message.toolCalls?.map((call: AgentToolCallSummary) =>
      call.status === 'proposed' || call.status === 'awaiting_approval' || call.status === 'approved'
        ? { ...call, status: 'interrupted' as const }
        : call,
    );
    return {
      ...message,
      status: message.status === 'pending' ? ('interrupted' as const) : message.status,
      ...(toolCalls !== undefined ? { toolCalls } : {}),
    };
  });
  return {
    ...session,
    status: session.status === 'running' ? 'interrupted' : session.status,
    messages,
  };
}

function toSummary(session: AgentSession): AgentSessionSummary {
  return {
    id: session.id,
    projectId: session.projectId,
    title: session.title,
    createdAtMs: session.createdAtMs,
    updatedAtMs: session.updatedAtMs,
    messageCount: session.messages.length,
    status: session.status,
  };
}

function assertSafeId(id: string, traceId: string): void {
  if (!safeIdSchema.safeParse(id).success) {
    throw createAppError({ code: 'SYSTEM_INVALID_INPUT', traceId });
  }
}

export function createAgentSessionStore(input: {
  readonly rootDir: string;
  readonly now: () => number;
  readonly newId: () => string;
}): AgentSessionStore {
  function projectDir(projectId: string): string {
    return path.join(input.rootDir, projectId);
  }

  function sessionPath(projectId: string, sessionId: string): string {
    return path.join(projectDir(projectId), `${sessionId}.json`);
  }

  async function readSession(projectId: string, sessionId: string): Promise<AgentSession | null> {
    try {
      const text = await readFile(sessionPath(projectId, sessionId), 'utf8');
      const parsed = parseAgentSession(JSON.parse(text) as unknown);
      if (parsed === null) return null;
      if (parsed.projectId !== projectId || parsed.id !== sessionId) return null;
      return normalizeInterruptedSession(parsed);
    } catch {
      return null;
    }
  }

  return {
    async list(projectId) {
      if (!safeIdSchema.safeParse(projectId).success) return [];
      const dir = projectDir(projectId);
      let files: string[] = [];
      try {
        files = await readdir(dir);
      } catch {
        return [];
      }
      const summaries: AgentSessionSummary[] = [];
      for (const file of files) {
        if (!file.endsWith('.json')) continue;
        const sessionId = file.slice(0, -'.json'.length);
        if (!safeIdSchema.safeParse(sessionId).success) continue;
        const session = await readSession(projectId, sessionId);
        if (session !== null) summaries.push(toSummary(session));
      }
      summaries.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
      return summaries.slice(0, AGENT_DEFAULTS.sessionListLimit);
    },
    async get(projectId, sessionId) {
      if (
        !safeIdSchema.safeParse(projectId).success ||
        !safeIdSchema.safeParse(sessionId).success
      ) {
        return null;
      }
      return readSession(projectId, sessionId);
    },
    async create(projectId, title) {
      assertSafeId(projectId, 'agent-session');
      const now = input.now();
      const id = input.newId();
      const createdAt = new Date(now).toISOString();
      const session: AgentSession = {
        schemaVersion: 1,
        id,
        projectId,
        title:
          typeof title === 'string' && title.trim() !== ''
            ? title.trim().slice(0, 80)
            : `对话 ${createdAt.slice(5, 16).replace('T', ' ')}`,
        createdAtMs: now,
        updatedAtMs: now,
        status: 'idle',
        messages: [],
      };
      await this.save(projectId, session);
      return session;
    },
    async save(projectId, session) {
      assertSafeId(projectId, 'agent-session');
      assertSafeId(session.id, 'agent-session');
      await mkdir(projectDir(projectId), { recursive: true });
      const parsed = sessionSchema.safeParse(session);
      if (!parsed.success) {
        throw createAppError({ code: 'AGENT_SESSION_FAILED', traceId: 'agent-session' });
      }
      await atomicWriteFile(
        sessionPath(projectId, session.id),
        `${JSON.stringify(parsed.data, null, 2)}\n`,
      );
    },
    async remove(projectId, sessionId) {
      assertSafeId(projectId, 'agent-session');
      assertSafeId(sessionId, 'agent-session');
      await rm(sessionPath(projectId, sessionId), { force: true });
    },
  };
}