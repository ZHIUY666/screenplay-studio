import type { Screenplay } from '../model/screenplay';
import type { LayoutDocument, LayoutPreset, MeasureText } from './types';

export * from './types';
export * from './presets/us-feature';
export * from './paginate';
export * from './speech-groups';

export type PaginateFn = (
  screenplay: Screenplay,
  preset: LayoutPreset,
  measureText: MeasureText,
) => LayoutDocument;