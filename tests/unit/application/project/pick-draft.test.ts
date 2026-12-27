import { describe, expect, it } from 'vitest';
import { pickDraft } from '@application/use-cases/project/pick-draft';
import { err, ok } from '@shared/types';
import {
  FakeDraftPicker,
  RecordingLogger,
  makeRepoError,
} from '../../../fixtures/application-fakes';

const TRACE_ID = 'tr_pick_draft';

describe('pickDraft', () => {
  it('用户取消：透传 ok(null)，不记错误日志', async () => {
    const draftPicker = new FakeDraftPicker();
    const logger = new RecordingLogger();

    const result = await pickDraft({ traceId: TRACE_ID }, { draftPicker, logger });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value).toBeNull();
    expect(logger.records).toHaveLength(0);
  });

  it('成功：透传载荷，不记日志', async () => {
    const draftPicker = new FakeDraftPicker();
    draftPicker.result = ok({ fileName: '粗稿.txt', format: 'txt', text: '正文', sizeBytes: 2, encoding: 'utf-8' });
    const logger = new RecordingLogger();

    const result = await pickDraft({ traceId: TRACE_ID }, { draftPicker, logger });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value?.fileName).toBe('粗稿.txt');
      expect(result.value?.text).toBe('正文');
    }
    expect(logger.records).toHaveLength(0);
  });

  it('失败：记 warn draft.pick_failed（仅 errorCode），原样返回错误；日志不含文件名', async () => {
    const draftPicker = new FakeDraftPicker();
    const readError = makeRepoError('IMPORT_READ_FAILED', '读取失败');
    draftPicker.result = err(readError);
    const logger = new RecordingLogger();

    const result = await pickDraft({ traceId: TRACE_ID }, { draftPicker, logger });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe(readError);
    expect(logger.records).toEqual([
      expect.objectContaining({
        level: 'warn',
        event: 'draft.pick_failed',
        traceId: TRACE_ID,
        errorCode: 'IMPORT_READ_FAILED',
      }),
    ]);
    expect(logger.serialized).not.toContain('粗稿.txt');
  });
});
