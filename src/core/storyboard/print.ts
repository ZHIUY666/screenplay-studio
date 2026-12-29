import type { Screenplay } from '@core/model/screenplay';
import { buildStoryboardView } from './scene-link';
import { formatDurationHuman, storyboardDurationStats, UNLINKED_DURATION_KEY } from './stats';
import {
  CAMERA_MOVE_LABELS,
  SHOT_SIZE_LABELS,
  type Storyboard,
  type StoryboardShot,
} from './types';

/** 打印 HTML 输入：剧本、分镜与图片资产映射（资产文件名 → dataURL）。 */
export interface StoryboardPrintInput {
  readonly screenplay: Screenplay;
  readonly storyboard: Storyboard;
  readonly assets: ReadonlyMap<string, string>;
}

/** HTML 文本转义（含属性引号）。 */
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** 有内容时输出字段行，空值省略。 */
function fieldLine(label: string, value: string): string {
  if (value.trim() === '') return '';
  return `<p class="field"><span class="field-label">${escapeHtml(label)}</span>${escapeHtml(value)}</p>`;
}

/** 单个镜头块：镜号、镜名、景别、运镜、时长、画面、台词、备注与可选缩略图。 */
function renderShot(shot: StoryboardShot, assets: ReadonlyMap<string, string>): string {
  const sizeLabel = SHOT_SIZE_LABELS[shot.shotSize];
  const moveLabel = CAMERA_MOVE_LABELS[shot.cameraMove];
  const durationLabel = formatDurationHuman(shot.durationSec);

  let thumbnail: string;
  const assetValue = shot.image === null ? undefined : assets.get(shot.image);
  if (assetValue !== undefined && assetValue.startsWith('data:image/')) {
    thumbnail = `<figure class="thumb"><img src="${escapeHtml(assetValue)}" alt="镜头缩略图"/></figure>`;
  } else {
    thumbnail = `<figure class="thumb placeholder">无图</figure>`;
  }

  const tags = [
    `<span class="tag">${escapeHtml(sizeLabel)}</span>`,
    `<span class="tag">${escapeHtml(moveLabel)}</span>`,
    `<span class="tag">${escapeHtml(durationLabel)}</span>`,
  ].join('');

  return [
    '<article class="shot">',
    '<div class="shot-head">',
    `<span class="shot-no">${escapeHtml(shot.shotNo || '—')}</span>`,
    `<span class="shot-title">${escapeHtml(shot.title || '未命名镜头')}</span>`,
    `<span class="tags">${tags}</span>`,
    '</div>',
    fieldLine('画面内容', shot.description),
    fieldLine('台词 / 声音', shot.dialogue),
    fieldLine('备注', shot.note),
    thumbnail,
    '</article>',
  ].join('');
}

/**
 * 生成分镜打印 HTML：自包含（内联 CSS、无 script、无外链、系统无衬线 + 宋体回退），
 * A4 横向、12mm 页边距；按场次分组（仅输出有镜头的分组），镜头块禁止跨页撕裂。
 * 所有用户文本均做 HTML 转义；图片仅在资产映射提供 `data:image/` 开头 dataURL 时输出缩略图。
 *
 * @param input 剧本、分镜与图片资产映射。
 * @returns 完整 HTML 文本字符串。
 */
export function buildStoryboardPrintHtml(input: StoryboardPrintInput): string {
  const { screenplay, storyboard, assets } = input;
  const view = buildStoryboardView(screenplay, storyboard);
  const stats = storyboardDurationStats(view);

  const groupBlocks = view.groups
    .filter((group) => group.shots.length > 0)
    .map((group) => {
      const heading = group.kind === 'scene' ? group.heading : '未关联镜头';
      const displayNumber = group.kind === 'scene' ? group.displayNumber : '';
      const groupKey = group.kind === 'scene' ? group.sceneId : UNLINKED_DURATION_KEY;
      const groupSec = stats.sceneDurations.get(groupKey) ?? 0;
      const title = displayNumber !== '' ? `${displayNumber} ${heading}` : heading;
      const head =
        `<h2 class="scene-title">${escapeHtml(title)}` +
        `<span class="scene-meta">${group.shots.length} 镜 · ${formatDurationHuman(groupSec)}</span></h2>`;
      const shots = group.shots.map((shot) => renderShot(shot, assets)).join('');
      return `<section class="scene">${head}<div class="shots">${shots}</div></section>`;
    })
    .join('');

  const totalLine = `总镜数 ${view.totalShots} 镜 · 总时长 ${formatDurationHuman(stats.totalSec)} · 场次数 ${view.sceneCount}`;

  const html = [
    '<!doctype html>',
    '<html lang="zh-CN">',
    '<head>',
    '<meta charset="utf-8"/>',
    `<title>${escapeHtml(storyboard.title)}</title>`,
    '<style>',
    '@page { size: A4 landscape; margin: 12mm; }',
    'html, body { margin: 0; padding: 0; }',
    'body { font-family: -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif, "SimSun", serif; color: #1a1a1a; font-size: 12px; line-height: 1.5; }',
    'header { margin-bottom: 12mm; }',
    'h1 { font-size: 20px; margin: 0 0 4mm; }',
    '.script-name { margin: 0 0 2mm; color: #444; }',
    '.summary { margin: 0; color: #444; }',
    '.scene { margin-bottom: 8mm; break-inside: avoid-page; }',
    '.scene-title { font-size: 15px; margin: 0 0 3mm; border-bottom: 1px solid #ccc; padding-bottom: 1mm; }',
    '.scene-meta { font-weight: normal; font-size: 12px; color: #666; margin-left: 4mm; }',
    '.shots { display: grid; grid-template-columns: repeat(2, 1fr); gap: 4mm; }',
    '.shot { break-inside: avoid; border: 1px solid #ddd; border-radius: 4px; padding: 3mm; }',
    '.shot-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2mm; margin-bottom: 2mm; }',
    '.shot-no { font-weight: 700; }',
    '.shot-title { font-weight: 600; flex: 1; }',
    '.tags { display: inline-flex; gap: 1mm; }',
    '.tag { display: inline-block; background: #f0f0f0; border-radius: 3px; padding: 0 2mm; color: #333; }',
    '.field { margin: 1mm 0; }',
    '.field-label { color: #666; margin-right: 2mm; }',
    '.thumb { margin: 2mm 0 0; text-align: center; }',
    '.thumb img { max-width: 100%; max-height: 38mm; object-fit: contain; }',
    '.thumb.placeholder { color: #999; border: 1px dashed #ddd; padding: 4mm; }',
    '</style>',
    '</head>',
    '<body>',
    `<header><h1>${escapeHtml(storyboard.title)}</h1>`,
    `<p class="script-name">剧本：${escapeHtml(storyboard.scriptTitle)}</p>`,
    `<p class="summary">${escapeHtml(totalLine)}</p></header>`,
    `<main>${groupBlocks}</main>`,
    '</body>',
    '</html>',
  ].join('\n');

  return html;
}
