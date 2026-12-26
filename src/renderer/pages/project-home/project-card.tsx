import type { MouseEvent, KeyboardEvent } from 'react';
import type { ManagedProjectSummary } from '@shared/types';
import { IconButton } from '@renderer/ui/icon-button';
import { MoreHorizontalIcon } from '@renderer/ui/icons';
import { formatRelativeTime } from './relative-time';

export interface ProjectCardProps {
  readonly project: ManagedProjectSummary;
  readonly selected: boolean;
  readonly nowMs: number;
  readonly onSelect: (project: ManagedProjectSummary) => void;
  readonly onOpen: (project: ManagedProjectSummary) => void;
  readonly onMenu: (event: MouseEvent<HTMLButtonElement>, project: ManagedProjectSummary) => void;
}

function statusText(status: ManagedProjectSummary['status']): string | null {
  if (status === 'missing') return '文件夹不可用';
  if (status === 'invalid') return '项目文件损坏';
  return null;
}

/**
 * 项目卡片：单击选中、双击打开；Enter 打开、Space 选中；
 * 右上角更多按钮弹出项目菜单。不可用项目禁用打开。
 */
export function ProjectCard({
  project,
  selected,
  nowMs,
  onSelect,
  onOpen,
  onMenu,
}: ProjectCardProps) {
  const openable = project.status === 'ok';
  const statusLabel = statusText(project.status);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      if (openable) onOpen(project);
    } else if (event.key === ' ') {
      event.preventDefault();
      onSelect(project);
    }
  };

  return (
    <div
      data-testid="project-card"
      data-project-dir={project.dir}
      aria-current={selected ? 'true' : undefined}
      className={`project-card${selected ? ' project-card-selected' : ''}`}
      role="button"
      tabIndex={0}
      onClick={() => onSelect(project)}
      onDoubleClick={() => {
        if (openable) onOpen(project);
      }}
      onKeyDown={handleKeyDown}
    >
      {selected ? <span className="project-card-bookmark" aria-hidden="true" /> : null}
      <div className="project-card-head">
        <h3 className="project-card-name">{project.name}</h3>
        <IconButton
          testId="project-card-menu-button"
          label="项目菜单"
          onClick={(event) => {
            event.stopPropagation();
            onMenu(event, project);
          }}
        >
          <MoreHorizontalIcon size={16} />
        </IconButton>
      </div>
      <p className="project-card-meta">
        {project.scriptCount} 个剧本 · {formatRelativeTime(project.modifiedAtMs, nowMs)}
      </p>
      {statusLabel !== null ? <p className="project-card-status">{statusLabel}</p> : null}
    </div>
  );
}
