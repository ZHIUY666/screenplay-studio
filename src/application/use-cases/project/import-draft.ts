import type { ElementKind } from '@core/model/element';
import { isElementKind } from '@core/model/element';
import { createEmptyScreenplay, type Screenplay } from '@core/model/screenplay';
import { validateScreenplayInvariants } from '@core/model/invariants';
import { serializeScreenplay } from '@core/screenplay-format/serializer';
import { uniqueScriptFileName } from '@shared/file-name';
import { createAppError } from '../../errors/app-error';
import { err, ok, type Result, type ScriptSummary } from '@shared/types';
import { levelForRepoError } from '../internal/repo-log-level';
import type { ScriptUseCaseDeps } from '../deps';

export interface ImportDraftElement {
  readonly kind: ElementKind;
  readonly text: string;
}

export interface ImportDraftInput {
  readonly dir: string;
  readonly title: string;
  readonly elements: readonly ImportDraftElement[];
  readonly traceId: string;
}

export interface ImportDraftOutcome {
  readonly summary: ScriptSummary;
  readonly screenplay: Screenplay;
  readonly text: string;
}

const MAX_TITLE_LENGTH = 200;
const MAX_ELEMENTS = 5000;
const MAX_ELEMENT_TEXT_LENGTH = 20_000;
const MAX_TOTAL_TEXT_LENGTH = 2_000_000;

/** 输入校验：标题、元素数量、类型合法性、文本长度；不合法返回 false。 */
function isValidInput(input: ImportDraftInput): boolean {
  const trimmedTitle = input.title.trim();
  if (trimmedTitle.length === 0 || trimmedTitle.length > MAX_TITLE_LENGTH) return false;
  if (!Array.isArray(input.elements)) return false;
  if (input.elements.length === 0 || input.elements.length > MAX_ELEMENTS) return false;

  let totalTextLength = 0;
  for (const element of input.elements) {
    if (!isElementKind(element.kind)) return false;
    if (typeof element.text !== 'string') return false;
    const text = element.text.trim();
    if (text.length === 0 || text.length > MAX_ELEMENT_TEXT_LENGTH) return false;
    totalTextLength += text.length;
    if (totalTextLength > MAX_TOTAL_TEXT_LENGTH) return false;
  }
  return true;
}

/**
 * 导入粗稿用例：
 * 1. 校验标题与元素（类型 / 空文本 / 长度上限）；不合法记 `script.import_rejected`，返回 SYSTEM_INVALID_INPUT；
 * 2. 构造领域模型（注入剧本 id 与元素 id；场景标题按出现顺序重排 number 1..N），不变量校验；
 * 3. 序列化后按重名唯一文件名落盘；遇 `FS_ALREADY_EXISTS`（并发）重新列表并重算唯一文件名重试一次；
 * 4. 成功记 `script.imported`（仅 scriptId / durationMs）。
 * 日志绝不记录标题、文件名、目录与正文。
 */
export async function importDraft(
  input: ImportDraftInput,
  deps: ScriptUseCaseDeps,
): Promise<Result<ImportDraftOutcome>> {
  if (!isValidInput(input)) {
    deps.logger.log({
      level: 'warn',
      event: 'script.import_rejected',
      traceId: input.traceId,
      errorCode: 'SYSTEM_INVALID_INPUT',
    });
    return err(createAppError({ code: 'SYSTEM_INVALID_INPUT', traceId: input.traceId }));
  }

  const trimmedTitle = input.title.trim();
  const elements: Screenplay['elements'] = input.elements.map((element, index) => {
    const text = element.text.trim();
    const id = deps.ids.nextElementId(element.kind);
    if (element.kind === 'sceneHeading') {
      return { kind: 'sceneHeading' as const, id, text, number: String(index + 1) };
    }
    return { kind: element.kind, id, text };
  });

  const screenplay: Screenplay = {
    ...createEmptyScreenplay({ id: deps.ids.nextScriptId(), title: trimmedTitle }),
    elements,
  };

  const violations = validateScreenplayInvariants(screenplay);
  if (violations.length > 0) {
    deps.logger.log({
      level: 'error',
      event: 'script.import_failed',
      traceId: input.traceId,
      scriptId: screenplay.id,
      errorCode: 'FORMAT_INVALID_SCREENPLAY',
    });
    return err(
      createAppError({
        code: 'FORMAT_INVALID_SCREENPLAY',
        traceId: input.traceId,
        message: violations[0] === undefined ? '剧本未通过不变量校验' : violations[0].message,
      }),
    );
  }

  const text = serializeScreenplay(screenplay);
  const start = deps.clock.nowMs();

  const listResult = await deps.projects.listScripts({ dir: input.dir, traceId: input.traceId });
  if (!listResult.ok) {
    deps.logger.log({
      level: levelForRepoError(listResult.error.code),
      event: 'script.import_failed',
      traceId: input.traceId,
      scriptId: screenplay.id,
      errorCode: listResult.error.code,
    });
    return listResult;
  }

  const existingNames = listResult.value.map((summary) => summary.fileName);
  let fileName = uniqueScriptFileName(trimmedTitle, existingNames);

  let created = await deps.projects.createScript({
    dir: input.dir,
    fileName,
    text,
    traceId: input.traceId,
  });

  if (!created.ok && created.error.code === 'FS_ALREADY_EXISTS') {
    // 并发重名：重新列表并重算唯一文件名，重试一次。
    const retryList = await deps.projects.listScripts({ dir: input.dir, traceId: input.traceId });
    if (retryList.ok) {
      fileName = uniqueScriptFileName(trimmedTitle, retryList.value.map((summary) => summary.fileName));
      created = await deps.projects.createScript({
        dir: input.dir,
        fileName,
        text,
        traceId: input.traceId,
      });
    } else {
      created = retryList;
    }
  }

  if (!created.ok) {
    deps.logger.log({
      level: levelForRepoError(created.error.code),
      event: 'script.import_failed',
      traceId: input.traceId,
      scriptId: screenplay.id,
      errorCode: created.error.code,
    });
    return created;
  }

  deps.logger.log({
    level: 'info',
    event: 'script.imported',
    traceId: input.traceId,
    scriptId: screenplay.id,
    durationMs: Math.max(0, deps.clock.nowMs() - start),
  });
  return ok({ summary: created.value, screenplay, text });
}
