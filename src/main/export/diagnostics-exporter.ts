import { dialog } from 'electron';
import type { BrowserWindow } from 'electron';
import os from 'node:os';
import path from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import type { Logger } from '@application/ports/logger';
import type { DiagnosticsExporter } from '@application/ports/diagnostics-exporter';
import { createAppError } from '@application/errors/app-error';
import type { DiagnosticsExportPayload, Result } from '@shared/types';
import { err, ok } from '@shared/types';
import type { FileLogger } from '../logging/file-logger';
import { buildDiagnosticsZip, type DiagnosticsEnvironment } from './diagnostics-core';

/**
 * 诊断包导出适配器：收集日志（纯函数层脱敏）+ 环境信息，打 zip 后经保存对话框落盘。
 * 绝不打包项目目录或剧本正文；宿主失败记录 `export.diagnostics_host_failed`。
 */

export interface DiagnosticsExporterDeps {
  readonly getMainWindow: () => BrowserWindow | null;
  readonly logger: Logger;
  readonly logsDir: string;
  readonly userDataDir: string;
  readonly appVersion: string;
  readonly fileLogger: FileLogger;
}

function timestampStamp(date: Date): string {
  const iso = date.toISOString();
  return `${iso.slice(0, 4)}${iso.slice(5, 7)}${iso.slice(8, 10)}-${iso.slice(11, 13)}${iso.slice(14, 16)}${iso.slice(17, 19)}`;
}

export function createDiagnosticsExporter(deps: DiagnosticsExporterDeps): DiagnosticsExporter {
  return {
    async exportDiagnostics(input): Promise<Result<DiagnosticsExportPayload>> {
      try {
        const logs = deps.fileLogger.readAllLogs();
        const environment: DiagnosticsEnvironment = {
          appVersion: deps.appVersion,
          platform: process.platform,
          osVersion: os.release(),
          electronVersion: process.versions.electron ?? 'unknown',
          chromeVersion: process.versions.chrome ?? 'unknown',
          nodeVersion: process.versions.node ?? 'unknown',
          locale: Intl.DateTimeFormat().resolvedOptions().locale,
          exportedAt: new Date().toISOString(),
        };
        const summary = {
          exportedAt: environment.exportedAt,
          appVersion: deps.appVersion,
          logFileCount: logs.length,
        };
        const zip = buildDiagnosticsZip({
          logs,
          environment,
          summary,
          secrets: {
            userDataDir: deps.userDataDir,
            logsDir: deps.logsDir,
            homeDir: os.homedir(),
            tmpDir: os.tmpdir(),
          },
        });

        const defaultName = `screenplay-diagnostics-${timestampStamp(new Date())}.zip`;
        const e2eDir = process.env.SCREENPLAY_E2E_SAVE_DIR;
        let targetPath: string | null;
        if (e2eDir !== undefined) {
          await mkdir(e2eDir, { recursive: true });
          targetPath = path.join(e2eDir, defaultName);
        } else {
          const win = deps.getMainWindow();
          const choice =
            win !== null
              ? await dialog.showSaveDialog(win, {
                  title: '导出诊断包',
                  defaultPath: defaultName,
                  filters: [{ name: '诊断包', extensions: ['zip'] }],
                })
              : await dialog.showSaveDialog({
                  title: '导出诊断包',
                  defaultPath: defaultName,
                  filters: [{ name: '诊断包', extensions: ['zip'] }],
                });
          targetPath = choice.canceled ? null : (choice.filePath ?? null);
        }
        if (targetPath === null) return ok({ filePath: null });

        await writeFile(targetPath, zip);
        return ok({ filePath: targetPath });
      } catch (error) {
        deps.logger.log({
          level: 'error',
          event: 'export.diagnostics_host_failed',
          traceId: input.traceId,
          err: {
            name: 'DiagnosticsExport',
            message: error instanceof Error ? error.message : String(error),
          },
        });
        return err(
          createAppError({ code: 'EXPORT_DIAGNOSTICS_FAILED', traceId: input.traceId, cause: error }),
        );
      }
    },
  };
}
