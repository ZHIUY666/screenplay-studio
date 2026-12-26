import { zipSync, type ZippableFile, type ZipOptions } from 'fflate';

/**
 * 诊断包纯函数层：路径脱敏 + zip 打包。不依赖 Electron，可在 vitest 中直接测试。
 * 脱敏优先级：具体目录（userData / logs / home / tmp）先替换为 `<REDACTED>`，
 * 剩余盘符路径与常见 Unix 绝对路径再替换为 `<PATH>`。
 */

export interface DiagnosticsEnvironment {
  readonly appVersion: string;
  readonly platform: string;
  readonly osVersion: string;
  readonly electronVersion: string;
  readonly chromeVersion: string;
  readonly nodeVersion: string;
  readonly locale: string;
  readonly exportedAt: string;
}

export interface DiagnosticsPathSecrets {
  readonly userDataDir: string;
  readonly logsDir: string;
  readonly homeDir: string;
  readonly tmpDir: string;
}

const WINDOWS_PATH = /[A-Za-z]:\\[^\s"']+/g;
const UNIX_PATH = /\/(?:Users|home)\/[^\s"']+/g;

/** 把文本中的本地目录与绝对路径替换为脱敏占位符。 */
export function sanitizeText(text: string, secrets: DiagnosticsPathSecrets): string {
  let result = text;
  const dirs = [secrets.userDataDir, secrets.logsDir, secrets.homeDir, secrets.tmpDir]
    .filter((dir): dir is string => typeof dir === 'string' && dir !== '')
    .sort((a, b) => b.length - a.length);
  for (const dir of dirs) {
    result = result.split(dir).join('<REDACTED>');
  }
  result = result.replace(WINDOWS_PATH, '<PATH>');
  result = result.replace(UNIX_PATH, '<PATH>');
  return result;
}

export interface DiagnosticsZipInput {
  readonly logs: readonly { readonly name: string; readonly content: string }[];
  readonly environment: DiagnosticsEnvironment;
  readonly summary: Readonly<Record<string, unknown>>;
  readonly secrets: DiagnosticsPathSecrets;
}

/** 打包诊断包 zip：`logs/*.jsonl`（脱敏后）、`environment.json`、`summary.json`。 */
export function buildDiagnosticsZip(input: DiagnosticsZipInput): Buffer {
  const options: ZipOptions = { level: 6 };
  const files: Record<string, ZippableFile> = {};
  for (const log of input.logs) {
    files[`logs/${log.name}`] = [Buffer.from(sanitizeText(log.content, input.secrets), 'utf8'), options];
  }
  files['environment.json'] = [Buffer.from(JSON.stringify(input.environment, null, 2), 'utf8'), options];
  files['summary.json'] = [Buffer.from(JSON.stringify(input.summary, null, 2), 'utf8'), options];
  return Buffer.from(zipSync(files, options));
}
