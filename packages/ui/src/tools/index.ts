import { adjustTool, createAdjustTool, type AdjustConfig } from './adjust';
import { coverTool } from './cover';
import { createCropTool, cropTool, resolveCropConfig, type CropConfig } from './crop';
import { createFiltersTool, filtersTool, type FiltersConfig } from './filters';
import { createFormatTool, formatTool, type FormatConfig } from './format';
import { rotateTool } from './rotate';
import { soundTool } from './sound';
import { createSpeedTool, speedTool, type SpeedConfig } from './speed';
import { trimTool } from './trim';
import type { EditorTool } from './types';

export {
  adjustTool,
  createAdjustTool,
  type AdjustConfig,
  createFiltersTool,
  type FiltersConfig,
  createFormatTool,
  type FormatConfig,
  createSpeedTool,
  type SpeedConfig,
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
