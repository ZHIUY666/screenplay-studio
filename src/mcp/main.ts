import process from 'node:process';
import { McpError } from './errors';
import { McpProject } from './project';
import { startMcpServer } from './server';

/** CLI 参数解析：`--project <dir>`、`--read-only`，也支持 `--project=<dir>`。 */
function parseArgs(argv: readonly string[]): {
  readonly project: string | undefined;
  readonly readOnly: boolean;
} {
  let project: string | undefined;
  let readOnly = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i] ?? '';
    if (arg === '--project') {
      project = argv[i + 1];
      i += 1;
    } else if (arg.startsWith('--project=')) {
      project = arg.slice('--project='.length);
    } else if (arg === '--read-only') {
      readOnly = true;
    }
  }
  return { project, readOnly };
}

/** 入口：解析项目目录与只读标志，校验 project.json，然后启动 stdio 服务器。 */
async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const projectDir = args.project ?? process.env.PAPER_STUDIO_PROJECT_DIR;
  const readOnly = args.readOnly || process.env.PAPER_STUDIO_MCP_READ_ONLY === '1';

  if (projectDir === undefined || projectDir.trim() === '') {
    process.stderr.write('MCP 启动失败: 缺少 --project 参数或环境变量 PAPER_STUDIO_PROJECT_DIR\n');
    process.exit(1);
  }

  const project = new McpProject(projectDir, readOnly);
  try {
    await project.loadProject();
  } catch (error) {
    if (error instanceof McpError) {
      process.stderr.write(`MCP 启动失败: [${error.code}] ${error.message}\n`);
    } else {
      process.stderr.write(`MCP 启动失败: ${(error as Error).message}\n`);
    }
    process.exit(1);
  }

  await startMcpServer({
    context: { project, readOnly },
    stdin: process.stdin,
    stdout: process.stdout,
    stderr: process.stderr,
  });
}

void main();
