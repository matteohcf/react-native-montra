import { adjustTool } from './adjust';
import { coverTool } from './cover';
import { createCropTool, cropTool, resolveCropConfig, type CropConfig } from './crop';
import { filtersTool } from './filters';
import { formatTool } from './format';
import { rotateTool } from './rotate';
import { soundTool } from './sound';
import { speedTool } from './speed';
import { trimTool } from './trim';
import type { EditorTool } from './types';

export {
  adjustTool,
  createCropTool,
  resolveCropConfig,
  type CropConfig,
  coverTool,
  cropTool,
  filtersTool,
  formatTool,
  rotateTool,
  soundTool,
  speedTool,
  trimTool,
};
export { filterPresets, presetOf, type FilterId } from './presets';
export type { EditorTool, PlayerControls, ToolProps } from './types';

export const videoTools: EditorTool[] = [
  trimTool,
  speedTool,
  cropTool,
  rotateTool,
  filtersTool,
  adjustTool,
  soundTool,
  coverTool,
];
export const imageTools: EditorTool[] = [cropTool, rotateTool, filtersTool, adjustTool, formatTool];
