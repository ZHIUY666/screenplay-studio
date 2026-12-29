import type {
  PluginReadSnapshot,
  PluginReportNode,
  PluginReportRule,
  PluginSnapshotShot,
} from '@shared/plugins';

/** 宿主内置的声明式报告规则（Tier A / 内置插件共用，纯函数无 IO）。 */

function shotLabel(shot: PluginSnapshotShot): string {
  return shot.title.trim().length > 0 ? `${shot.shotNo} ${shot.title}` : shot.shotNo || shot.id;
}

function durationSec(shot: PluginSnapshotShot): number {
  return Number.isFinite(shot.durationSec) && shot.durationSec > 0 ? Math.round(shot.durationSec * 10) / 10 : 0;
}

function buildStoryboardSceneOverview(snapshot: PluginReadSnapshot, scriptId: string | null): PluginReportNode[] {
  const storyboard = snapshot.storyboard;
  if (storyboard === null) {
    return [
      { type: 'heading', text: '分镜场次概览', level: 1 },
      { type: 'alert', tone: 'info', text: '当前剧本尚未保存分镜文件，请先创建并保存分镜后再生成报告。' },
    ];
  }
  const shots = storyboard.shots;
  const totalSec = shots.reduce((sum, shot) => sum + durationSec(shot), 0);
  const sceneMap = new Map<string, { title: string; ordinal: number; count: number; sec: number }>();
  for (const shot of shots) {
    const key = shot.sceneRef.length > 0 ? shot.sceneRef : '未归场';
    const current = sceneMap.get(key);
    if (current === undefined) {
      sceneMap.set(key, {
        title: shot.sceneTitle || key,
        ordinal: shot.sceneOrdinal,
        count: 1,
        sec: durationSec(shot),
      });
    } else {
      current.count += 1;
      current.sec += durationSec(shot);
    }
  }
  const rows = [...sceneMap.entries()]
    .sort((a, b) => a[1].ordinal - b[1].ordinal || a[0].localeCompare(b[0]))
    .map(([_ref, info]) => [
      info.ordinal > 0 ? String(info.ordinal) : '—',
      info.title,
      String(info.count),
      `${Math.round(info.sec * 10) / 10}`,
    ]);

  const blocks: PluginReportNode[] = [
    { type: 'heading', text: '分镜场次概览', level: 1 },
    { type: 'text', text: `剧本：${snapshot.activeScript?.title ?? '未选择'} · 分镜：${storyboard.title || '未命名'}` },
    {
      type: 'kv',
      items: [
        { label: '场次数', value: String(sceneMap.size) },
        { label: '镜头总数', value: String(shots.length) },
        { label: '总时长（秒）', value: String(Math.round(totalSec * 10) / 10) },
      ],
    },
  ];
  if (rows.length === 0) {
    blocks.push({ type: 'alert', tone: 'warning', text: '分镜中还没有镜头。' });
  } else {
    blocks.push({
      type: 'table',
      columns: ['场次', '场次标题', '镜头数', '时长（秒）'],
      rows,
    });
    blocks.push({ type: 'heading', text: '镜头清单', level: 2 });
    blocks.push({
      type: 'list',
      ordered: true,
      items: shots.slice(0, 80).map((shot) => `${shotLabel(shot)} · ${durationSec(shot)}s`),
    });
    if (shots.length > 80) {
      blocks.push({ type: 'text', text: `仅显示前 80 个镜头（共 ${shots.length} 个）。` });
    }
  }
  if (scriptId !== null && scriptId !== storyboard.scriptId) {
    blocks.push({ type: 'alert', tone: 'warning', text: '报告脚本与分镜的脚本 id 不一致，请确认当前活动文档。' });
  }
  return blocks;
}

function buildScriptSceneList(snapshot: PluginReadSnapshot): PluginReportNode[] {
  const script = snapshot.activeScript;
  if (script === null) {
    return [
      { type: 'heading', text: '剧本场次列表', level: 1 },
      { type: 'alert', tone: 'info', text: '当前没有可读取的剧本。' },
    ];
  }
  const rows = script.scenes.map((scene) => [
    scene.number.length > 0 ? scene.number : String(scene.ordinal),
    scene.heading || scene.id,
  ]);
  return [
    { type: 'heading', text: '剧本场次列表', level: 1 },
    {
      type: 'kv',
      items: [
        { label: '剧本', value: script.title || script.scriptId },
        { label: '场次数', value: String(script.scenes.length) },
      ],
    },
    rows.length > 0
      ? { type: 'table', columns: ['场次', '场景标题'], rows }
      : { type: 'alert', tone: 'warning', text: '剧本中还没有场景。' },
  ];
}

function buildShotCompleteness(snapshot: PluginReadSnapshot): PluginReportNode[] {
  const storyboard = snapshot.storyboard;
  if (storyboard === null) {
    return [
      { type: 'heading', text: '分镜检查', level: 1 },
      { type: 'alert', tone: 'info', text: '当前剧本尚未保存分镜文件，暂无检查结果。' },
    ];
  }
  const issues: string[][] = [];
  for (const shot of storyboard.shots) {
    const problems: string[] = [];
    if (shot.title.trim().length === 0) problems.push('缺少镜名');
    if (shot.sceneRef.length === 0) problems.push('未归入场次');
    if (durationSec(shot) <= 0) problems.push('时长为 0');
    if (shot.description.trim().length === 0) problems.push('缺少画面描述');
    if (problems.length > 0) issues.push([shotLabel(shot), problems.join('、')]);
  }
  const blocks: PluginReportNode[] = [
    { type: 'heading', text: '分镜检查', level: 1 },
    {
      type: 'kv',
      items: [
        { label: '检查镜头数', value: String(storyboard.shots.length) },
        { label: '待完善镜头数', value: String(issues.length) },
      ],
    },
  ];
  if (storyboard.shots.length === 0) {
    blocks.push({ type: 'alert', tone: 'info', text: '分镜中还没有镜头可检查。' });
  } else if (issues.length === 0) {
    blocks.push({ type: 'alert', tone: 'success', text: '所有镜头都包含镜名、场次、时长与画面描述。' });
  } else {
    blocks.push({
      type: 'table',
      columns: ['镜头', '待完善项'],
      rows: issues.slice(0, 100),
    });
    if (issues.length > 100) {
      blocks.push({ type: 'text', text: `仅显示前 100 条问题（共 ${issues.length} 条）。` });
    }
  }
  return blocks;
}

export function buildDeclarativeReport(
  rule: PluginReportRule,
  snapshot: PluginReadSnapshot,
  scriptId: string | null = snapshot.activeScript?.scriptId ?? null,
): PluginReportNode[] {
  switch (rule) {
    case 'storyboard-scene-overview':
      return buildStoryboardSceneOverview(snapshot, scriptId);
    case 'script-scene-list':
      return buildScriptSceneList(snapshot);
    case 'shot-completeness':
      return buildShotCompleteness(snapshot);
  }
}