import type {
  Clock,
  DiagnosticsExporter,
  DraftPicker,
  ErrorReporter,
  IdGenerator,
  Logger,
  PdfExporter,
  ProjectCatalog,
  ProjectRepository,
  StoryboardRepository,
} from '@application/ports';
import type { MeasureText } from '@core/layout/types';
import type { ScreenplayBridge } from '@shared/bridge';
import type { AppSettings, Result } from '@shared/types';
import { createAppError } from '@application/errors';
import { err } from '@shared/types';
import { getBridge } from './bridge';
import { unwrapIpcResponse } from './ipc-result';
import { systemClock } from './clock';
import { RendererIdGenerator } from './id-generator';
import { IpcLogger } from './logger';
import { IpcProjectRepository } from './project-repository';
import { IpcProjectCatalog } from './project-catalog';
import { IpcDraftPicker } from './draft-picker';
import { IpcDiagnosticsExporter, IpcPdfExporter } from './exporters';
import { IpcStoryboardRepository } from './storyboard-repository';
import { RendererErrorReporter } from './error-reporter';
import { createCanvasTextMeasurer } from './text-measurer';
import { bindUseCases, type UseCases } from './use-cases';

/** 组合根产出的全部运行时能力；组件只通过它访问 IPC / 端口 / 用例。 */
export interface Services {
  readonly bridge: ScreenplayBridge | null;
  readonly logger: Logger;
  readonly projects: ProjectRepository;
  readonly storyboards: StoryboardRepository;
  readonly draftPicker: DraftPicker;
  readonly catalog: ProjectCatalog;
  readonly pdfExporter: PdfExporter;
  readonly diagnosticsExporter: DiagnosticsExporter;
  readonly clock: Clock;
  readonly ids: IdGenerator;
  readonly measurer: MeasureText;
  readonly reporter: ErrorReporter;
  readonly chooseDirectory: (title: string) => Promise<Result<{ path: string | null }>>;
  /** 读取系统剪贴板纯文本（优先 navigator.clipboard 失败时走主进程 IPC；E2E 可经环境变量覆盖）。 */
  readonly readClipboardText: () => Promise<Result<{ readonly text: string }>>;
  readonly useCases: UseCases;
}

export interface CreateServicesInput {
  readonly bridge?: ScreenplayBridge | null;
  readonly appVersion?: string;
  readonly platform?: string;
  readonly getSettings?: () => AppSettings;
  readonly draftPicker?: DraftPicker;
}

/** 构建默认服务集合；测试可逐项注入替身（见 services-context 与各组件测试）。 */
export function createServices(input: CreateServicesInput = {}): Services {
  const bridge = input.bridge ?? getBridge();
  const clock = systemClock;
  const ids = new RendererIdGenerator();
  const appVersion = input.appVersion ?? '0.0.0';
  const logger = new IpcLogger(bridge, appVersion, clock);
  const projects = new IpcProjectRepository(bridge);
  const storyboards = new IpcStoryboardRepository(bridge);
  const draftPicker = input.draftPicker ?? new IpcDraftPicker(bridge);
  const catalog = new IpcProjectCatalog(bridge);
  const pdfExporter = new IpcPdfExporter(bridge);
  const diagnosticsExporter = new IpcDiagnosticsExporter(bridge);
  const measurer = createCanvasTextMeasurer();
  const reporter: ErrorReporter = new RendererErrorReporter({
    logger,
    isEnabled: () => input.getSettings?.().remoteErrorReportingEnabled ?? false,
    appVersion,
    platform: input.platform ?? 'unknown',
  });
  const useCases = bindUseCases({
    projects,
    storyboards,
    draftPicker,
    logger,
    ids,
    clock,
    pdfExporter,
    diagnosticsExporter,
    catalog,
  });

  const chooseDirectory: Services['chooseDirectory'] = (title) => {
    const traceId = ids.nextTraceId();
    if (bridge === null) {
      return Promise.resolve(err(createAppError({ code: 'IPC_UNAVAILABLE', traceId })));
    }
    return bridge.dialog
      .chooseDirectory({ title, traceId })
      .then((resp) => unwrapIpcResponse(resp, traceId));
  };

  const readClipboardText: Services['readClipboardText'] = async (): Promise<
    Result<{ readonly text: string }>
  > => {
    const traceId = ids.nextTraceId();
    // 桌面端优先走主进程 Electron clipboard（稳定、可被 E2E 环境变量覆盖）；
    // 无 bridge 的浏览器开发模式回退 navigator.clipboard。
    if (bridge !== null) {
      const resp = await bridge.clipboard.readText({ traceId });
      const unwrapped = unwrapIpcResponse(resp, traceId);
      if (unwrapped.ok) return unwrapped;
      try {
        if (typeof navigator !== 'undefined' && navigator.clipboard?.readText) {
          return { ok: true, value: { text: await navigator.clipboard.readText() } };
        }
      } catch {
        // 回退也失败时返回原 IPC 错误。
      }
      return unwrapped;
    }
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.readText) {
        return { ok: true, value: { text: await navigator.clipboard.readText() } };
      }
    } catch {
      // 忽略并返回 IPC_UNAVAILABLE。
    }
    return err(createAppError({ code: 'IPC_UNAVAILABLE', traceId }));
  };

  return {
    bridge,
    logger,
    projects,
    storyboards,
    draftPicker,
    catalog,
    pdfExporter,
    diagnosticsExporter,
    clock,
    ids,
    measurer,
    reporter,
    chooseDirectory,
    readClipboardText,
    useCases,
  };
}
