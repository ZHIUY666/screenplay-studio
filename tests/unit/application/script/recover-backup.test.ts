import { describe, expect, it } from 'vitest';
import { recoverBackup } from '@application/use-cases/script/recover-backup';
import {
  FixedClock,
  FakeProjectRepository,
  RecordingLogger,
  SequentialIdGenerator,
  failedResult,
  makeRepoError,
} from '../../../fixtures/application-fakes';

const TRACE_ID = 'tr_backup';
const VALID_TEXT = [
  '%screenplay 1',
  '%id sp_01',
  '%title 夜班',
  '',
  '@action{id=a01} 备份正文。',
  '',
].join('\n');

function makeDeps() {
  const projects = new FakeProjectRepository();
  const logger = new RecordingLogger();
  const ids = new SequentialIdGenerator();
  const clock = new FixedClock();
  return { projects, logger, ids, clock, deps: { projects, logger, ids, clock } };
}

describe('recoverBackup', () => {
  it('成功：返回模型、序列化文本与备份文件名，记录 script.backup_recovered', async () => {
    const { projects, logger, deps } = makeDeps();
    projects.backupText = VALID_TEXT;

    const result = await recoverBackup(
      { dir: 'D:/projects/夜班', scriptId: 'sp_01', backupFileName: '20260101-120000.screenplay', traceId: TRACE_ID },
      deps,
    );

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.screenplay.id).toBe('sp_01');
      expect(result.value.backupFileName).toBe('20260101-120000.screenplay');
      expect(result.value.text).toContain('%title 夜班');
    }
    expect(projects.lastInput<{ dir: string; scriptId: string; backupFileName: string; traceId: string }>('readBackup')).toEqual({
      dir: 'D:/projects/夜班',
      scriptId: 'sp_01',
      backupFileName: '20260101-120000.screenplay',
      traceId: TRACE_ID,
    });
    expect(logger.records).toEqual([
      expect.objectContaining({ level: 'info', event: 'script.backup_recovered', scriptId: 'sp_01' }),
    ]);
  });

  it('备份解析失败：返回 FORMAT_INVALID_SCREENPLAY，记 warn backup_failed', async () => {
    const { projects, logger, deps } = makeDeps();
    projects.backupText = '@bogus{id=x} 内容\n';

    const result = await recoverBackup(
      { dir: 'D:/projects/夜班', scriptId: 'sp_01', backupFileName: 'b.screenplay', traceId: TRACE_ID },
      deps,
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('FORMAT_INVALID_SCREENPLAY');
      expect(result.error.message).toContain('行');
    }
    expect(logger.records).toEqual([
      expect.objectContaining({ level: 'warn', event: 'script.backup_failed', errorCode: 'FORMAT_INVALID_SCREENPLAY' }),
    ]);
  });

  it('高版本备份：返回 FORMAT_UNSUPPORTED_VERSION', async () => {
    const { projects, logger, deps } = makeDeps();
    projects.backupText = '%screenplay 9\n%id sp_01\n';

    const result = await recoverBackup(
      { dir: 'D:/projects/夜班', scriptId: 'sp_01', backupFileName: 'b.screenplay', traceId: TRACE_ID },
      deps,
    );

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('FORMAT_UNSUPPORTED_VERSION');
    expect(logger.records[0]?.errorCode).toBe('FORMAT_UNSUPPORTED_VERSION');
  });

  it('读取备份失败：原样透传仓库错误', async () => {
    const { projects, logger, deps } = makeDeps();
    const repoError = makeRepoError('FS_NOT_FOUND', '备份不存在');
    projects.handlers.readBackup = async () => failedResult(repoError);

    const result = await recoverBackup(
      { dir: 'D:/projects/夜班', scriptId: 'sp_01', backupFileName: 'b.screenplay', traceId: TRACE_ID },
      deps,
    );

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe(repoError);
    expect(logger.records).toEqual([
      expect.objectContaining({ level: 'warn', event: 'script.backup_failed', errorCode: 'FS_NOT_FOUND' }),
    ]);
  });

  it('日志不包含标题与正文片段', async () => {
    const { projects, logger, deps } = makeDeps();
    projects.backupText = VALID_TEXT;
    await recoverBackup(
      { dir: 'E:/私密目录', scriptId: 'sp_01', backupFileName: 'b.screenplay', traceId: TRACE_ID },
      deps,
    );
    expect(logger.serialized).not.toContain('夜班');
    expect(logger.serialized).not.toContain('备份正文');
    expect(logger.serialized).not.toContain('E:/私密目录');
  });
});
