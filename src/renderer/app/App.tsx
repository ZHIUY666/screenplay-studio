import { useCallback, useEffect, useState } from 'react';
import { createAppError, toAppError } from '@application/errors';
import type { AppInfo, AppSettings } from '@shared/types';
import { createServices, type Services } from '@renderer/services/services';
import { IpcLogger } from '@renderer/services/logger';
import { ServicesContext, useServices } from '@renderer/services/services-context';
import { AppStoreProvider, useAppStore, type AppState } from '@renderer/stores/app-store';
import { WelcomePage } from '@renderer/pages/project-home/welcome-page';
import { WorkspacePage } from '@renderer/pages/script-editor/workspace-page';
import { AppErrorBoundary } from '@renderer/app/error-boundary';
import { ErrorBanner } from '@renderer/ui/error-banner';
import { Button } from '@renderer/ui/button';
import { AgentProvider } from '@renderer/features/agent/use-agent';
import { AgentPanel } from '@renderer/features/agent/agent-panel';

const EMPTY_SETTINGS: AppSettings = {
  remoteErrorReportingEnabled: false,
  debugLoggingEnabled: false,
};

const EMPTY_APP_INFO: AppInfo = {
  appVersion: '0.0.0',
  platform: 'unknown',
  osVersion: '',
  logsDir: '',
  userDataDir: '',
  settings: EMPTY_SETTINGS,
  initialProjectDir: null,
  recentErrors: [],
};

export function App({ services }: { readonly services?: Services }) {
  const resolved = services ?? createServices();
  return (
    <ServicesContext.Provider value={resolved}>
      <AppStoreProvider>
        <AppErrorBoundary>
          <AppInner />
        </AppErrorBoundary>
      </AppStoreProvider>
    </ServicesContext.Provider>
  );
}

function AppInner() {
  const services = useServices();
  const { state, dispatch } = useAppStore();
  const [bootAttempt, setBootAttempt] = useState(0);

  const boot = useCallback(async () => {
    if (services.bridge === null) {
      dispatch({ type: 'BOOT_READY', appInfo: EMPTY_APP_INFO });
      return;
    }
    try {
      const resp = await services.bridge.app.info();
      if (resp.ok) {
        if (services.logger instanceof IpcLogger) services.logger.setAppVersion(resp.value.appVersion);
        dispatch({ type: 'BOOT_READY', appInfo: resp.value });
        if (resp.value.initialProjectDir !== null) {
          const opened = await services.useCases.openProject({ dir: resp.value.initialProjectDir });
          if (opened.ok) dispatch({ type: 'ENTER_PROJECT', project: opened.value });
        }
      } else {
        dispatch({
          type: 'BOOT_FATAL',
          error: createAppError({
            code: resp.error.code,
            message: resp.error.message,
            traceId: resp.error.traceId,
            retryable: resp.error.retryable,
          }),
        });
      }
    } catch (unknown) {
      dispatch({ type: 'BOOT_FATAL', error: toAppError(unknown, services.ids.nextTraceId()) });
    }
  }, [dispatch, services]);

  useEffect(() => {
    let cancelled = false;
    if (!cancelled) void boot();
    return () => {
      cancelled = true;
    };
  }, [boot, bootAttempt]);

  const enterProject = useCallback(
    (
      project: NonNullable<AppState['project']>,
      intent?: { readonly scriptFileName?: string; readonly openNewScript?: boolean },
    ) => {
      dispatch({
        type: 'ENTER_PROJECT',
        project,
        initialScriptFileName: intent?.scriptFileName ?? null,
        initialDialog: intent?.openNewScript === true ? 'new-script' : null,
      });
    },
    [dispatch],
  );

  const exitToWelcome = useCallback(() => dispatch({ type: 'EXIT_PROJECT' }), [dispatch]);

  const pushToast = useCallback(
    (message: string, kind: 'info' | 'error') => {
      const id = services.ids.nextTraceId();
      dispatch({ type: 'PUSH_TOAST', toast: { id, kind, message } });
      const delay = kind === 'error' ? 8000 : 4000;
      setTimeout(() => dispatch({ type: 'DISMISS_TOAST', id }), delay);
    },
    [dispatch, services.ids],
  );

  const openOtherProject = useCallback(async () => {
    const picked = await services.chooseDirectory('选择项目文件夹');
    if (!picked.ok || picked.value.path === null) return;
    const opened = await services.useCases.openProject({ dir: picked.value.path });
    if (opened.ok) {
      dispatch({ type: 'ENTER_PROJECT', project: opened.value });
    } else {
      dispatch({
        type: 'PUSH_TOAST',
        toast: { id: services.ids.nextTraceId(), kind: 'error', message: opened.error.message },
      });
    }
  }, [dispatch, services]);

  if (state.boot === 'loading') {
    return (
      <div className="boot-screen" data-testid="boot-screen">
        正在启动…
      </div>
    );
  }

  if (state.boot === 'fatal' && state.fatalError !== null) {
    return (
      <div className="fatal-screen" data-testid="fatal-screen">
        <ErrorBanner error={state.fatalError} onRetry={() => setBootAttempt((n) => n + 1)} />
        <Button kind="primary" onClick={() => setBootAttempt((n) => n + 1)}>
          重试
        </Button>
      </div>
    );
  }

  return state.project === null ? (
    <WelcomePage services={services} onOpened={enterProject} />
  ) : (
    <AgentProvider
      key={state.project.project.id}
      projectId={state.project.project.id}
      dir={state.project.dir}
      onToast={pushToast}
    >
      <WorkspacePage
        key={state.project.dir}
        onExit={exitToWelcome}
        onOpenOtherProject={openOtherProject}
      />
      <AgentPanel />
    </AgentProvider>
  );
}
