import type { AppError } from '@shared/errors';
import { err, ok, type Result } from '@shared/types';
import type { Project } from '@core/model/project';
import { PROJECT_SCHEMA_VERSION } from '@core/model/project';
import { createAppError } from '@application/errors/app-error';

/**
 * 解析并校验 `project.json` 原始文本。仓库适配器与项目目录注册表共用同一份规则，
 * 避免两份校验；失败统一返回 `SYSTEM_PROJECT_INVALID`（`traceId` 固定 `system`）。
 */
export function parseProjectManifest(raw: string): Result<Project, AppError> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return err(createAppError({ code: 'SYSTEM_PROJECT_INVALID', traceId: 'system' }));
  }
  if (typeof parsed !== 'object' || parsed === null) {
    return err(createAppError({ code: 'SYSTEM_PROJECT_INVALID', traceId: 'system' }));
  }
  const candidate = parsed as Record<string, unknown>;
  const isNonEmptyString = (value: unknown): value is string =>
    typeof value === 'string' && value.trim() !== '';
  if (candidate.schemaVersion !== PROJECT_SCHEMA_VERSION) {
    return err(createAppError({ code: 'SYSTEM_PROJECT_INVALID', traceId: 'system' }));
  }
  if (!isNonEmptyString(candidate.id) || !isNonEmptyString(candidate.name)) {
    return err(createAppError({ code: 'SYSTEM_PROJECT_INVALID', traceId: 'system' }));
  }
  if (candidate.preset !== 'us-feature') {
    return err(createAppError({ code: 'SYSTEM_PROJECT_INVALID', traceId: 'system' }));
  }
  const autosaveMs = candidate.autosaveMs;
  if (
    typeof autosaveMs !== 'number' ||
    !Number.isInteger(autosaveMs) ||
    autosaveMs < 1 ||
    autosaveMs > 60000
  ) {
    return err(createAppError({ code: 'SYSTEM_PROJECT_INVALID', traceId: 'system' }));
  }
  if (
    typeof candidate.createdAt !== 'string' ||
    typeof candidate.updatedAt !== 'string' ||
    Number.isNaN(Date.parse(candidate.createdAt)) ||
    Number.isNaN(Date.parse(candidate.updatedAt))
  ) {
    return err(createAppError({ code: 'SYSTEM_PROJECT_INVALID', traceId: 'system' }));
  }
  const project: Project = {
    schemaVersion: PROJECT_SCHEMA_VERSION,
    id: candidate.id,
    name: candidate.name,
    preset: 'us-feature',
    autosaveMs,
    createdAt: candidate.createdAt,
    updatedAt: candidate.updatedAt,
  };
  return ok(project);
}
