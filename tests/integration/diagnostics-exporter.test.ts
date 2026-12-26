import { unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { buildDiagnosticsZip, sanitizeText, type DiagnosticsPathSecrets } from '../../src/main/export/diagnostics-core';

const SECRETS: DiagnosticsPathSecrets = {
  userDataDir: 'C:\\Users\\tester\\AppData\\Roaming\\Screenplay',
  logsDir: 'C:\\Users\\tester\\AppData\\Roaming\\Screenplay\\logs',
  homeDir: 'C:\\Users\\tester',
  tmpDir: 'C:\\Users\\tester\\AppData\\Local\\Temp',
};

describe('diagnostics 脱敏与打包（纯函数层）', () => {
  it('sanitizeText：具体目录替换为 <REDACTED>，其余绝对路径替换为 <PATH>', () => {
    const text = [
      `log at ${SECRETS.logsDir}\\main.jsonl`,
      `temp ${SECRETS.tmpDir}\\print.html`,
      `system C:\\Windows\\System32\\drivers\\etc\\hosts`,
      `repo /Users/tester/project/episode.screenplay`,
      `home ${SECRETS.homeDir}\\notes.txt`,
    ].join('\n');
    const sanitized = sanitizeText(text, SECRETS);
    expect(sanitized).not.toContain('tester');
    expect(sanitized).not.toContain('Roaming');
    expect(sanitized).toContain('<REDACTED>');
    expect(sanitized).toContain('<PATH>');
  });

  it('buildDiagnosticsZip：可解开，含 logs / environment / summary，内容不含路径与正文', () => {
    const logContent = `{"event":"script.saved","log":"${SECRETS.logsDir}\\\\main.jsonl"}\n`;
    const zip = buildDiagnosticsZip({
      logs: [{ name: 'main-2026-01-01.jsonl', content: logContent }],
      environment: {
        appVersion: '0.1.0',
        platform: 'win32',
        osVersion: '10.0.0',
        electronVersion: '45.0.0',
        chromeVersion: '130.0.0',
        nodeVersion: '22.0.0',
        locale: 'zh-CN',
        exportedAt: '2026-01-01T00:00:00.000Z',
      },
      summary: { logFileCount: 1 },
      secrets: SECRETS,
    });

    const decoded = unzipSync(zip);
    expect(Object.keys(decoded).sort()).toEqual(['environment.json', 'logs/main-2026-01-01.jsonl', 'summary.json']);
    const logText = Buffer.from(decoded['logs/main-2026-01-01.jsonl']!).toString('utf8');
    expect(logText).not.toContain('tester');
    expect(logText).not.toContain('Roaming');
    expect(logText).toContain('<REDACTED>');

    const envText = Buffer.from(decoded['environment.json']!).toString('utf8');
    expect(envText).toContain('"appVersion": "0.1.0"');
    expect(envText).not.toContain('tester');
  });
});
