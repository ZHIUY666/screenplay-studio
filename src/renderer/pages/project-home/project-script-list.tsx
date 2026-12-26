import type { ManagedProjectSummary } from '@shared/types';
import { Button } from '@renderer/ui/button';
import { formatRelativeTime } from './relative-time';

export interface ProjectScriptListProps {
  readonly project: ManagedProjectSummary;
  readonly nowMs: number;
  readonly onOpenScript: (project: ManagedProjectSummary, fileName: string) => void;
  readonly onCreateScript: (project: ManagedProjectSummary) => void;
}

/**
 * 选中项目下方的「剧本文件」区：列表展示剧本名、字数与相对时间；
 * 无剧本时显示内嵌空状态与「新建剧本」入口。
 */
export function ProjectScriptList({
  project,
  nowMs,
  onOpenScript,
  onCreateScript,
}: ProjectScriptListProps) {
  return (
    <section className="home-scripts" aria-label="剧本文件">
      <div className="home-scripts-head">
        <h2 className="home-scripts-title">剧本文件</h2>
        <span className="home-scripts-subtitle">{project.name}</span>
      </div>
      <div className="home-scripts-list">
        {project.scripts.length === 0 ? (
          <div className="home-scripts-empty">
            <p className="home-scripts-empty-title">这个项目还没有剧本</p>
            <Button
              testId="project-empty-new-script-button"
              kind="primary"
              onClick={() => onCreateScript(project)}
            >
              新建剧本
            </Button>
          </div>
        ) : (
          project.scripts.map((script) => (
            <div className="home-script-row" key={script.fileName}>
              <div className="home-script-info">
                <span className="home-script-title" title={script.title}>
                  {script.title}
                </span>
                <span className="home-script-meta">
                  {(script.wordCount ?? 0)} 字 · {formatRelativeTime(script.modifiedAtMs, nowMs)}
                </span>
              </div>
              <Button
                testId="project-script-open-button"
                size="sm"
                className="home-script-open"
                onClick={() => onOpenScript(project, script.fileName)}
              >
                打开
              </Button>
            </div>
          ))
        )}
      </div>
    </section>
  );
}
