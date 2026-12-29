import type { IdGenerator } from '../ports/id-generator';
import type { Logger } from '../ports/logger';
import type { Clock } from '../ports/clock';
import type { ProjectRepository } from '../ports/project-repository';
import type { ProjectCatalog } from '../ports/project-catalog';
import type { StoryboardRepository } from '../ports/storyboard-repository';

/** 项目类用例依赖。 */
export interface ProjectUseCaseDeps {
  readonly projects: ProjectRepository;
  readonly logger: Logger;
  /** 项目目录注册表；缺省时目录管理类用例返回不可用错误，不影响项目/剧本读写。 */
  readonly catalog?: ProjectCatalog;
}

/** 剧本类用例依赖（在项目依赖基础上增加 ID 与时钟）。 */
export interface ScriptUseCaseDeps extends ProjectUseCaseDeps {
  readonly ids: IdGenerator;
  readonly clock: Clock;
}

/** 分镜类用例依赖：分镜仓库端口 + 日志 / ID / 时钟。 */
export interface StoryboardUseCaseDeps {
  readonly storyboards: StoryboardRepository;
  readonly logger: Logger;
  readonly ids: IdGenerator;
  readonly clock: Clock;
}

export type { Clock, IdGenerator, Logger, ProjectRepository, ProjectCatalog, StoryboardRepository };
