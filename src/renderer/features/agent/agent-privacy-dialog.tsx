import { Button } from '@renderer/ui/button';
import { Dialog } from '@renderer/ui/dialog';

interface AgentPrivacyDialogProps {
  readonly accepted: boolean;
  readonly onAccept: () => void;
  readonly onClose: () => void;
}

/** 隐私说明对话框：首次发送前必须确认；说明上下文发送范围、密钥保管与逐次审批。 */
export function AgentPrivacyDialog({ accepted, onAccept, onClose }: AgentPrivacyDialogProps) {
  return (
    <Dialog
      testId="agent-privacy-dialog"
      title="隐私与数据说明"
      onClose={onClose}
      footer={
        <>
          <Button testId="agent-privacy-accept-button" kind="primary" onClick={onAccept}>
            我已了解并同意
          </Button>
        </>
      }
    >
      <ul className="agent-privacy-list">
        <li>
          发送给模型的内容包括：你输入的消息，以及当前打开的剧本 / 分镜、场次与选中片段等活动上下文，
          它们将被发送到你在设置中配置的模型服务（Base URL 与模型名）。
        </li>
        <li>
          API Key 仅由主进程通过系统加密（safeStorage）保存，不向界面回显，不写入日志、诊断包、会话文件或项目目录。
        </li>
        <li>
          修改 / 删除 / 导出分镜等写操作均需逐次人工批准；未点击「批准并应用」不会写入磁盘。
        </li>
        <li>本功能不上报使用遥测；模型服务的留存策略以你所选服务的条款为准。</li>
      </ul>
      {accepted ? (
        <p className="dialog-hint" data-testid="agent-privacy-accepted-hint">
          你已同意过隐私说明。
        </p>
      ) : null}
    </Dialog>
  );
}
