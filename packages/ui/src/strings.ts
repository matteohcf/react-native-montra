// Every text Montra shows or announces. Override any subset through the theme: `theme={{ strings: { save: 'Salva' } }}`.
export type Strings = {
  save: string;
  done: string;
  cancel: string;
  undo: string;
  redo: string;
  play: string;
  pause: string;
  loading: string;
  playbackPosition: string;
  notVideo: string;
  notImage: string;
  openError: string;
  // Tool labels by tool id; app tools without an entry show their own label.
  tools: Record<string, string>;
  cancelTool: (tool: string) => string;
  applyTool: (tool: string) => string;
  trimStart: string;
  trimEnd: string;
  start: string;
  end: string;
  playSelection: string;
  selectionPosition: string;
  frameEarlier: (edge: string) => string;
  frameLater: (edge: string) => string;
  cropFrame: string;
  reset: string;
  resetCrop: string;
  free: string;
  aspectRatio: (label: string) => string;
  rotateCcw: string;
  rotateCw: string;
  flipH: string;
  flipV: string;
  straighten: string;
  brightness: string;
  contrast: string;
  saturation: string;
  warmth: string;
  filterOriginal: string;
  filterVivid: string;
  filterMono: string;
  filterWarm: string;
  filterCool: string;
  filterFade: string;
  filterDrama: string;
  rotateCcwShort: string;
  rotateCwShort: string;
  flipHShort: string;
  flipVShort: string;
  mute: string;
  unmute: string;
  soundOn: string;
  soundOff: string;
  noSound: string;
  coverFrame: string;
  format: (name: string) => string;
  quality: string;
  qualityValue: (percent: number) => string;
  exporting: string;
  saving: string;
  cancelExport: string;
  previousItem: string;
  nextItem: string;
  itemPosition: (n: number, total: number) => string;
  selectItem: (n: number, total: number) => string;
  removeItem: (n: number) => string;
  edited: string;
  discardTitle: string;
  discard: string;
  keepEditing: string;
  moveEarlier: string;
  moveLater: string;
  reorderHint: string;
  itemRemoved: string;
};

export type StringOverrides = Partial<Omit<Strings, 'tools'>> & { tools?: Record<string, string> };

export const defaultStrings: Strings = {
  save: 'Save',
  done: 'Done',
  cancel: 'Cancel',
  undo: 'Undo',
  redo: 'Redo',
  play: 'Play',
  pause: 'Pause',
  loading: 'Loading',
  playbackPosition: 'Playback position',
  notVideo: 'This file is not a video.',
  notImage: 'This file is not an image.',
  openError: "This file can't be opened.",
  tools: {
    trim: 'Trim',
    speed: 'Speed',
    crop: 'Crop',
    rotate: 'Rotate',
    adjust: 'Adjust',
    filters: 'Filters',
    sound: 'Sound',
    cover: 'Cover',
    format: 'Format',
  },
  cancelTool: (tool) => `Cancel ${tool}`,
  applyTool: (tool) => `Apply ${tool}`,
  trimStart: 'Trim start',
  trimEnd: 'Trim end',
  start: 'Start',
  end: 'End',
  playSelection: 'Play selection',
  selectionPosition: 'Selection position',
  frameEarlier: (edge) => `${edge} one frame earlier`,
  frameLater: (edge) => `${edge} one frame later`,
  cropFrame: 'Crop frame',
  reset: 'Reset',
  resetCrop: 'Reset crop',
  free: 'Free',
  aspectRatio: (label) => `Aspect ratio ${label}`,
  rotateCcw: 'Rotate counterclockwise',
  rotateCw: 'Rotate clockwise',
  flipH: 'Flip horizontally',
  flipV: 'Flip vertically',
  straighten: 'Straighten',
  brightness: 'Brightness',
  contrast: 'Contrast',
  saturation: 'Saturation',
  warmth: 'Warmth',
  filterOriginal: 'Original',
  filterVivid: 'Vivid',
  filterMono: 'Mono',
  filterWarm: 'Warm',
  filterCool: 'Cool',
  filterFade: 'Fade',
  filterDrama: 'Drama',
  rotateCcwShort: 'Left',
  rotateCwShort: 'Right',
  flipHShort: 'Mirror',
  flipVShort: 'Flip',
  mute: 'Mute',
  unmute: 'Unmute',
  soundOn: 'Sound on',
  soundOff: 'Sound off',
  noSound: 'This video has no sound.',
  coverFrame: 'Cover frame',
  format: (name) => `Format ${name}`,
  quality: 'Quality',
  qualityValue: (percent) => `Quality ${percent}%`,
  exporting: 'Exporting',
  saving: 'Saving',
  cancelExport: 'Cancel export',
  previousItem: 'Previous',
  nextItem: 'Next',
  itemPosition: (n, total) => `${n} of ${total}`,
  selectItem: (n, total) => `Item ${n} of ${total}`,
  removeItem: (n) => `Remove item ${n}`,
  edited: 'Edited',
  discardTitle: 'Discard your edits?',
  discard: 'Discard',
  keepEditing: 'Keep editing',
  moveEarlier: 'Move earlier',
  moveLater: 'Move later',
  reorderHint: 'Touch and hold, then drag to reorder',
  itemRemoved: 'Item removed',
};

export function mergeStrings(base: Strings, overrides: StringOverrides = {}): Strings {
  return { ...base, ...overrides, tools: { ...base.tools, ...overrides.tools } };
}
