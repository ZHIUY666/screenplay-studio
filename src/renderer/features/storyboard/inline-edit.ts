import { STORYBOARD_LIMITS, type StoryboardShot } from '@core/storyboard';

/** 可内联编辑的镜头字段（图片仍走右侧面板）。 */
export type InlineEditField =
  | 'shotNo'
  | 'title'
  | 'shotSize'
  | 'cameraMove'
  | 'durationSec'
  | 'description'
  | 'dialogue'
  | 'note';

/** 参与 800ms 连续输入合并的文本字段。 */
const TEXT_FIELDS = new Set<InlineEditField>([
  'shotNo',
  'title',
  'description',
  'dialogue',
  'note',
]);

/** 字段对应的文本取值（时长 / 枚举除外）。 */
export function inlineFieldText(shot: StoryboardShot, field: InlineEditField): string {
  switch (field) {
    case 'shotNo':
      return shot.shotNo;
    case 'title':
      return shot.title;
    case 'description':
      return shot.description;
    case 'dialogue':
      return shot.dialogue;
    case 'note':
      return shot.note;
    default:
      return '';
  }
}

/** 该字段是否为可合并的文本字段。 */
export function isInlineTextField(field: InlineEditField): boolean {
  return TEXT_FIELDS.has(field);
}

/** 字段输入最大长度。 */
export function inlineFieldMaxLength(field: InlineEditField): number {
  switch (field) {
    case 'shotNo':
      return STORYBOARD_LIMITS.shotNoMax;
    case 'title':
      return STORYBOARD_LIMITS.shotTitleMax;
    default:
      return STORYBOARD_LIMITS.textFieldMax;
  }
}

/**
 * 规范化时长输入：空串按 0；非有限数字返回 `null`（不提交，保留原值）；
 * 负数归 0，超过上限截断到上限。
 */
export function normalizeDuration(raw: string): number | null {
  if (raw.trim() === '') return 0;
  const parsed = Number.parseFloat(raw);
  if (!Number.isFinite(parsed)) return null;
  return Math.min(STORYBOARD_LIMITS.durationMaxSec, Math.max(0, parsed));
}
