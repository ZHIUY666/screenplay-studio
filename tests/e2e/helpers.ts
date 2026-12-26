import { execFile, type ChildProcess } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { type ElectronApplication, type Page, _electron as electron } from 'playwright';

export type { ElectronApplication, Page };

const execFileAsync = promisify(execFile);

const CLOSE_EVENT_TIMEOUT_MS = 2_000;
const KILL_POLL_INTERVAL_MS = 100;
const KILL_WAIT_TIMEOUT_MS = 5_000;
const TASKKILL_TIMEOUT_MS = 3_000;
const HANDLE_RELEASE_TIMEOUT_MS = 2_000;
const FIRST_WINDOW_TIMEOUT_MS = 5_000;

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** 轮询主进程 PID 直到不存在（ESRCH）；返回 true 表示进程已退出。 */
async function waitPidGone(pid: number, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    let alive = true;
    try {
      process.kill(pid, 0);
    } catch {
      alive = false;
    }
    if (!alive) return true;
    if (Date.now() >= deadline) return false;
    await sleep(KILL_POLL_INTERVAL_MS);
  }
}

/** 同步等待 taskkill 整树终止命令返回；带超时兜底，PID 已退出时的报错一律忽略。 */
async function forceKillTree(pid: number): Promise<void> {
  try {
    await Promise.race([
      execFileAsync('taskkill', ['/F', '/T', '/PID', String(pid)]),
      sleep(TASKKILL_TIMEOUT_MS),
    ]);
  } catch {
    // PID 已退出时 taskkill 非零退出；超时竞态亦忽略。
  }
}

export const repoRoot = path.resolve(import.meta.dirname, '..', '..');
export const E2E_PROJECT_ID = 'prj_e2e';

/** 种子剧本（与 examples/night-shift.screenplay 同构，含五类元素）。 */
export const SEED_SCREENPLAY = `%screenplay 1
%id sp_01J9Z3K2Q7
%title 夜班
%author 林默

@scene{id=s01, number=1} INT. 便利店 - 夜

@action{id=a01} 白炽灯嗡嗡作响。收银台后，店员倚着墙刷手机。

@character{id=c01} 店员

@dialogue{id=d01} 欢迎光临。

@transition{id=t01} CUT TO:
`;

/** 临时种子项目：project.json + scripts/*.screenplay，路径全部来自 os.tmpdir()。 */
export async function createProject(scripts: Record<string, string> = {}): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'sp-e2e-project-'));
  await mkdir(path.join(dir, 'scripts'), { recursive: true });
  const project = {
    schemaVersion: 1,
    id: E2E_PROJECT_ID,
    name: 'E2E 项目',
    preset: 'us-feature',
    autosaveMs: 500,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
  await writeFile(path.join(dir, 'project.json'), `${JSON.stringify(project, null, 2)}\n`, 'utf8');
  for (const [name, text] of Object.entries(scripts)) {
    await writeFile(path.join(dir, 'scripts', name), text, 'utf8');
  }
  return dir;
}

/** 临时 PDF 导出目录（对应 SCREENPLAY_E2E_SAVE_DIR）。 */
export async function makeSaveDir(): Promise<string> {
  return mkdtemp(path.join(os.tmpdir(), 'sp-e2e-save-'));
}

export interface LaunchOptions {
  readonly projectDir?: string;
  readonly saveDir?: string;
  readonly extraEnv?: Record<string, string>;
}

export async function launchApp(options: LaunchOptions = {}): Promise<ElectronApplication> {
  const env = { ...(process.env as Record<string, string>) };
  if (options.projectDir !== undefined) env.SCREENPLAY_OPEN_PROJECT_DIR = options.projectDir;
  if (options.saveDir !== undefined) env.SCREENPLAY_E2E_SAVE_DIR = options.saveDir;
  if (options.extraEnv !== undefined) Object.assign(env, options.extraEnv);
  // 每次启动使用隔离的用户数据目录，避免 E2E 临时项目写入真实 %APPDATA% 注册表。
  const userDataDir = await mkdtemp(path.join(os.tmpdir(), 'sp-e2e-userdata-'));
  env.SCREENPLAY_USER_DATA_DIR = userDataDir;
  return electron.launch({ args: ['.'], cwd: repoRoot, env });
}

/** 等待工作区加载并返回页面；自动打开项目由主进程 appInfo 后的渲染流程完成。 */
export async function getWorkspacePage(app: ElectronApplication): Promise<Page> {
  let page: Page;
  try {
    page = await app.firstWindow({ timeout: FIRST_WINDOW_TIMEOUT_MS });
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new Error(
      `E2E 启动后 ${FIRST_WINDOW_TIMEOUT_MS / 1000}s 内未出现应用窗口。可能存在残留 electron.exe 占用 ` +
        `app.requestSingleInstanceLock，新实例已立即退出；请先结束所有残留 Electron 进程（E2E 期间不要并发跑其他 ` +
        `Electron 应用或手动 npm start）后重跑。原始错误：${detail}`,
    );
  }
  await page.waitForSelector('[data-testid="project-workspace"]', { timeout: 20_000 });
  return page;
}

/** 等待保存状态回到 saved；自动保存防抖 500ms，失败/冲突时保持非 saved。 */
export async function waitSaved(page: Page): Promise<void> {
  await page.waitForSelector('[data-testid="save-status"][data-status="saved"]', { timeout: 10_000 });
}

export async function cleanupDir(dir: string): Promise<void> {
  await rm(dir, { recursive: true, force: true });
}

/**
 * 关闭应用：返回时保证主进程进程树已退出，避免残留实例占住单实例锁。
 *
 * 流程：主进程直接 `app.exit(0)`（绕过 beforeunload / will-prevent-unload 阻塞与原生确认对话框，
 * 不依赖 evaluate 回执）→ 等待 close 事件 → 兜底 `taskkill /F /T` 整树强杀（await 命令返回，
 * 不 fire-and-forget）→ 轮询 PID 直到 ESRCH（最多 5s）→ 最后释放 Playwright 包装层句柄。
 * 不依赖 `app.close()` 来关窗；afterEach 兜底强杀保证失败用例也走本流程。
 */
export async function closeApp(app: ElectronApplication): Promise<void> {
  let child: ChildProcess | undefined;
  let pid: number | undefined;
  try {
    child = app.process();
    pid = child?.pid;
  } catch {
    child = undefined;
    pid = undefined;
  }

  // 1) 主进程直接退出；退出后通道会断开，不等待回执，仅加短超时兜底。
  try {
    await Promise.race([app.evaluate(({ app }) => app.exit(0)), sleep(1_000)]);
  } catch {
    // 主进程可能已退出，evaluate 通道断开。
  }

  // 2) 等待 close 事件，超时则进入兜底强杀。
  try {
    await app.waitForEvent('close', { timeout: CLOSE_EVENT_TIMEOUT_MS });
  } catch {
    // 未在超时内退出，下面兜底终止。
  }

  if (pid !== undefined) {
    // 3) 先尝试温和终止，再整树强杀并等待命令返回。
    try {
      process.kill(pid);
    } catch {
      // 进程可能已退出。
    }
    await forceKillTree(pid);

    // 4) 轮询 PID 直到消失；仍存活则再强杀一次并短等。
    let gone = await waitPidGone(pid, KILL_WAIT_TIMEOUT_MS);
    if (!gone) {
      await forceKillTree(pid);
      gone = await waitPidGone(pid, 1_000);
    }
    // 即便仍有残余，也不再阻塞用例；主进程已被强制终止，锁随之释放。
  }

  // 5) 通知 Playwright 包装层释放句柄（不依赖它关窗）。
  try {
    await Promise.race([app.close(), sleep(HANDLE_RELEASE_TIMEOUT_MS)]);
  } catch {
    // 包装层关闭竞态忽略。
  }
}
