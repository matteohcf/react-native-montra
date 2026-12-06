import { useMemo } from 'react';
import type { CropperProps } from '../Cropper';
import { createCropTool, resolveCropConfig, type CropConfig } from './crop';
import { imageTools, videoTools } from './index';
import type { EditorTool } from './types';

export type CropOptions = Pick<CropConfig, 'aspectRatios' | 'aspect' | 'shape'>;
export type CropSlots = {
  renderCropHandle?: CropperProps['renderHandle'];
  renderCropOverlay?: CropperProps['renderOverlay'];
};

// An exact output size locks the crop to its ratio unless the app picked an aspect or shape.
export function withOutputSize(
  crop: CropOptions | undefined,
  size: { width: number; height: number } | undefined,
): CropOptions | undefined {
  return size && crop?.aspect === undefined && !crop?.shape
    ? { ...crop, aspect: size.width / size.height }
    : crop;
}

// The editor's tools: the given list, or the defaults with the crop tool configured.
export function useResolvedTools(
  kind: 'video' | 'image',
  tools: EditorTool[] | undefined,
  crop: CropOptions | undefined,
  slots: CropSlots | undefined,
): EditorTool[] {
  const renderHandle = slots?.renderCropHandle;
  const renderOverlay = slots?.renderCropOverlay;
  const { aspect, shape } = resolveCropConfig(crop);
  // Keyed by value: an inline array must not rebuild the tool, which would remount the crop stage.
  const ratiosKey = crop?.aspectRatios ? JSON.stringify(crop.aspectRatios) : undefined;
  return useMemo(() => {
    if (tools) return tools;
    const defaults = kind === 'video' ? videoTools : imageTools;
    if (aspect === undefined && !shape && !ratiosKey && !renderHandle && !renderOverlay) return defaults;
    const cropTool = createCropTool({
      aspect,
      shape,
      aspectRatios: ratiosKey ? (JSON.parse(ratiosKey) as CropConfig['aspectRatios']) : undefined,
      renderHandle,
      renderOverlay,
    });
    return defaults.map((t) => (t.id === 'crop' ? cropTool : t));
  }, [kind, tools, aspect, shape, ratiosKey, renderHandle, renderOverlay]);
}
