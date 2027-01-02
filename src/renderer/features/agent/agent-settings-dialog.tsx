import { useState } from 'react';
import type { AgentConfigPatch, AgentConfigPublic, AgentConnectionTestResult } from '@shared/agent';
import { AGENT_DEFAULTS } from '@shared/agent';
import { Button } from '@renderer/ui/button';
import { Dialog } from '@renderer/ui/dialog';

interface AgentSettingsDialogProps {
  readonly config: AgentConfigPublic;
  readonly onClose: () => void;
  readonly onSave: (patch: AgentConfigPatch) => Promise<boolean>;
  readonly onSaveSecret: (apiKey: string) => Promise<boolean>;
  readonly onClearSecret: () => Promise<boolean>;
  readonly onTestConnection: () => Promise<AgentConnectionTestResult | null>;
}

type TestState =
  | { readonly status: 'idle' }
  | { readonly status: 'running' }
  | { readonly status: 'ok'; readonly latencyMs: number; readonly message: string }
  | { readonly status: 'failed'; readonly message: string };

/** 助手设置对话框：启用开关、Provider 信息、Base URL / 模型 / 步数、API Key 与连接测试。 */
export function AgentSettingsDialog({
  config,
  onClose,
  onSave,
  onSaveSecret,
  onClearSecret,
  onTestConnection,
}: AgentSettingsDialogProps) {
  const [enabled, setEnabled] = useState(config.enabled);
  const [baseUrl, setBaseUrl] = useState(config.baseUrl);
  const [model, setModel] = useState(config.model);
  const [maxSteps, setMaxSteps] = useState(String(config.maxSteps));
  const [doubaoCliPath, setDoubaoCliPath] = useState(config.doubaoCliPath);
  const [apiKey, setApiKey] = useState('');
  const [saving, setSaving] = useState(false);
  const [secretBusy, setSecretBusy] = useState(false);
  const [test, setTest] = useState<TestState>({ status: 'idle' });

  const maxStepsNumber = Number.parseInt(maxSteps, 10);
  const maxStepsValid =
    Number.isInteger(maxStepsNumber) &&
    maxStepsNumber >= 1 &&
    maxStepsNumber <= AGENT_DEFAULTS.maxStepsLimit;

  const handleSave = async () => {
    setSaving(true);
    const ok = await onSave({
      enabled,
      baseUrl: baseUrl.trim(),
      model: model.trim(),
      maxSteps: maxStepsValid ? maxStepsNumber : AGENT_DEFAULTS.maxSteps,
      doubaoCliPath: doubaoCliPath.trim(),
    });
    setSaving(false);
    if (ok) onClose();
  };

  const handleSaveSecret = async () => {
    if (apiKey.trim() === '') return;
    setSecretBusy(true);
    const ok = await onSaveSecret(apiKey.trim());
    setSecretBusy(false);
    if (ok) setApiKey('');
  };

  const handleClearSecret = async () => {
    setSecretBusy(true);
    await onClearSecret();
    setSecretBusy(false);
    setApiKey('');
  };

  const handleTest = async () => {
    setTest({ status: 'running' });
    const result = await onTestConnection();
    if (result === null) {
      setTest({ status: 'failed', message: '无法发起连接测试' });
      return;
    }
    if (result.ok) setTest({ status: 'ok', latencyMs: result.latencyMs, message: result.message });
    else setTest({ status: 'failed', message: result.message });
  };

  return (
    <Dialog
      testId="agent-settings-dialog"
      title="助手设置"
      size="form"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>取消</Button>
          <Button
            testId="agent-save-settings-button"
            kind="primary"
            disabled={saving || !maxStepsValid}
            onClick={() => void handleSave()}
          >
            保存
          </Button>
        </>
      }
    >
      <fieldset className="agent-settings-form">
        <label className="form-row agent-settings-toggle">
          <input
            type="checkbox"
            data-testid="agent-enabled-toggle"
            checked={enabled}
            onChange={(event) => setEnabled(event.target.checked)}
          />
          <span>启用助手</span>
        </label>

        <label className="form-row">
          <span className="agent-settings-label">Provider</span>
          <span className="agent-settings-readonly">OpenAI 兼容（Chat Completions）</span>
        </label>

        <label className="form-row">
          <span className="agent-settings-label">Base URL</span>
          <input
            type="text"
            data-testid="agent-base-url-input"
            value={baseUrl}
            placeholder="https://api.openai.com/v1"
            onChange={(event) => setBaseUrl(event.target.value)}
          />
        </label>

        <label className="form-row">
          <span className="agent-settings-label">模型</span>
          <input
            type="text"
            data-testid="agent-model-input"
            value={model}
            placeholder="gpt-4o-mini"
            onChange={(event) => setModel(event.target.value)}
          />
        </label>

        <label className="form-row">
          <span className="agent-settings-label">最大工具步数</span>
          <input
            type="number"
            data-testid="agent-max-steps-input"
            min={1}
            max={AGENT_DEFAULTS.maxStepsLimit}
            value={maxSteps}
            onChange={(event) => setMaxSteps(event.target.value)}
          />
        </label>

        <label className="form-row">
          <span className="agent-settings-label">豆包 CLI 路径</span>
          <input
            type="text"
            data-testid="agent-settings-doubao-cli-path"
            value={doubaoCliPath}
            placeholder="留空自动探测 doubao / 常见路径"
            onChange={(event) => setDoubaoCliPath(event.target.value)}
          />
        </label>
        <p className="dialog-hint">
          填写本机 doubao CLI 可执行文件 / 命令路径（如 doubao.exe 完整路径）；留空时按 PATH 自动探测，也可由环境变量
          SCREENPLAY_DOUBAO_CLI_PATH 指定。仅豆包 CLI 模式使用，不影响内置模型服务。
        </p>

        <div className="agent-settings-secret">
          <span className="agent-settings-label">API Key</span>
          <div className="agent-settings-secret-row">
            <input
              type="password"
              data-testid="agent-api-key-input"
              value={apiKey}
              autoComplete="off"
              placeholder={config.hasApiKey ? '已保存，如需更换请输入新 Key' : '未设置，请输入 API Key'}
              onChange={(event) => setApiKey(event.target.value)}
            />
            <Button
              testId="agent-save-key-button"
              size="sm"
              disabled={secretBusy || apiKey.trim() === ''}
              onClick={() => void handleSaveSecret()}
            >
              保存密钥
            </Button>
            <Button
              testId="agent-clear-key-button"
              size="sm"
              disabled={secretBusy || !config.hasApiKey}
              onClick={() => void handleClearSecret()}
            >
              清除密钥
            </Button>
          </div>
          <span className="dialog-hint" data-testid="agent-api-key-status">
            {config.hasApiKey ? '已保存' : '未设置'}
          </span>
        </div>

        <div className="agent-settings-test">
          <Button
            testId="agent-test-connection-button"
            size="sm"
            disabled={test.status === 'running'}
            onClick={() => void handleTest()}
          >
            测试连接
          </Button>
          {test.status === 'running' ? (
            <span className="dialog-hint" data-testid="agent-test-result">测试中…</span>
          ) : test.status === 'ok' ? (
            <span className="dialog-hint agent-test-ok" data-testid="agent-test-result">
              {`${test.message}，延迟 ${test.latencyMs}ms`}
            </span>
          ) : test.status === 'failed' ? (
            <span className="dialog-hint agent-test-failed" data-testid="agent-test-result">
              {test.message}
            </span>
          ) : null}
        </div>

        <p className="dialog-hint">
          隐私说明：剧本 / 分镜与选中片段等活动上下文会发送到上述模型服务；API Key 仅由主进程加密保存、不回显；
          写操作逐次人工批准。
          {config.privacyAccepted ? '（你已同意隐私说明）' : '（尚未同意隐私说明）'}
        </p>
      </fieldset>
    </Dialog>
  );
}
