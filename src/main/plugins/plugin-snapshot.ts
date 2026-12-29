import type { ProjectWorkspace } from '@application/project-workspace/workspace-port';
import {
  CAMERA_MOVE_LABELS,
  SHOT_SIZE_LABELS,
  buildStoryboardView,
  listSceneHeadings,
} from '@core/storyboard';
import type {
  PluginReadSnapshot,
  PluginSnapshotScene,
  PluginSnapshotShot,
} from '@shared/plugins';

/**
 * 受控只读快照构建：只把渲染报告 / 进程插件所需的派生字段交给插件，
 * 绝不携带绝对路径、原始文件句柄或可写能力。
 */

const MAX_SCRIPT_TEXT_CHARS = 120_000;
const MAX_FIELD_CHARS = 4_000;
const MAX_SNAPSHOT_SHOTS = 500;
const MAX_SCRIPT_ENTRIES = 50;

function truncate(text: string, max: number, marker = '…（内容已截断）'): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max)}${marker}`;
}

function sceneLabel(value: string, labels: Readonly<Record<string, string>>): string {
  return labels[value] ?? value;
}

/**
 * 构建当前项目的只读快照。剧本 / 分镜读取失败时活动剧本置空，不抛致命错误；
 * 项目目录本身无效时由调用方把工作区构造异常映射为 PLUGIN_IO_FAILED。
 *
 * @param workspace 绑定项目目录的无头工作区。
 * @param scriptId 指定活动剧本；`null` 时取第一个解析成功的剧本。
 */
export async function buildPluginSnapshot(
  workspace: ProjectWorkspace,
  scriptId: string | null,
): Promise<PluginReadSnapshot> {
  const projectMeta = await workspace.loadProject();
  const summaries = await workspace.listScripts();
  const scriptEntries = summaries
    .filter((entry) => entry.scriptId !== null)
    .slice(0, MAX_SCRIPT_ENTRIES)
    .map((entry) => ({
      scriptId: entry.scriptId as string,
      fileName: entry.fileName,
      title: entry.title,
      sceneCount: entry.sceneCount,
    }));

  const activeSummary = summaries.find(
    (entry) => entry.scriptId !== null && entry.scriptId === scriptId,
  ) ?? summaries.find((entry) => entry.scriptId !== null && entry.parseOk === true) ?? null;

  if (activeSummary === null || activeSummary.scriptId === null) {
    return {
      project: { id: projectMeta.id, name: projectMeta.name },
      scripts: scriptEntries,
      activeScript: null,
      storyboard: null,
    };
  }

  let active: Awaited<ReturnType<ProjectWorkspace['resolveScriptRef']>>;
  try {
    active = await workspace.resolveScriptRef({ scriptId: activeSummary.scriptId });
  } catch {
    return {
      project: { id: projectMeta.id, name: projectMeta.name },
      scripts: scriptEntries,
      activeScript: null,
      storyboard: null,
    };
  }

  const scenes: PluginSnapshotScene[] = listSceneHeadings(active.screenplay).map((heading) => ({
    id: heading.id,
    number: heading.number ?? '',
    heading: heading.title,
    ordinal: heading.ordinal,
  }));

  let storyboard: PluginReadSnapshot['storyboard'] = null;
  const storyboardFile = await workspace.readStoryboard(active.scriptId).catch(() => null);
  if (storyboardFile !== null && storyboardFile.exists && storyboardFile.storyboard !== null) {
    const storyboardModel = storyboardFile.storyboard;
    const view = buildStoryboardView(active.screenplay, storyboardModel);
    const shots: PluginSnapshotShot[] = [];
    for (const group of view.groups) {
      for (const shot of group.shots) {
        if (shots.length >= MAX_SNAPSHOT_SHOTS) break;
        const sceneTitle =
          shot.sceneTitle || (group.kind === 'scene' ? group.heading : shot.sceneTitle);
        const sceneOrdinal = shot.sceneOrdinal || (group.kind === 'scene' ? group.ordinal : 0);
        shots.push({
          id: shot.id,
          shotNo: shot.shotNo,
          sceneRef: shot.sceneRef ?? '',
          sceneTitle,
          sceneOrdinal,
          title: shot.title,
          shotSize: sceneLabel(shot.shotSize, SHOT_SIZE_LABELS),
          cameraMove: sceneLabel(shot.cameraMove, CAMERA_MOVE_LABELS),
          durationSec: shot.durationSec,
          description: truncate(shot.description, MAX_FIELD_CHARS),
          dialogue: truncate(shot.dialogue, MAX_FIELD_CHARS),
          note: truncate(shot.note, MAX_FIELD_CHARS),
        });
      }
    }
    storyboard = {
      scriptId: storyboardModel.scriptId,
      title: storyboardModel.title,
      shots,
    };
  }

  return {
    project: { id: projectMeta.id, name: projectMeta.name },
    scripts: scriptEntries,
    activeScript: {
      scriptId: active.scriptId,
      fileName: active.fileName,
      title: active.title,
      text: truncate(active.text, MAX_SCRIPT_TEXT_CHARS),
      scenes,
    },
    storyboard,
  };
}
