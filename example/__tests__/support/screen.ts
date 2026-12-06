import { PixelRatio, Platform } from 'react-native';
import ReactNativeBlobUtil from 'react-native-blob-util';
import { BASE_URL } from './fixtures';
import { QUADRANT_CENTRES, pixelsOfJpeg, quadrantsOfJpeg, type Quadrants } from './quadrants';

declare function atob(data: string): string;

export type Measurable = {
  measureInWindow(callback: (x: number, y: number, width: number, height: number) => void): void;
};

export function measure(view: Measurable): Promise<{ x: number; y: number; width: number; height: number }> {
  return new Promise((resolve) =>
    view.measureInWindow((x, y, width, height) => resolve({ x, y, width, height })),
  );
}

// Quadrant colours of what the screen shows inside `view`, read from a real device screenshot taken by
// scripts/fixture-server.mjs: the only way to see composited video layers.
// `region` narrows the read to a rect inside the view, in view points.
export async function screenQuadrants(
  view: Measurable,
  region?: { x: number; y: number; width: number; height: number },
): Promise<Quadrants> {
  return quadrantsOfJpeg(await screenshot(view, region));
}

// RGB at the centre of each quadrant (tl, tr, bl, br) of what the screen shows inside `view`.
export async function screenPixels(
  view: Measurable,
  region?: { x: number; y: number; width: number; height: number },
): Promise<number[][]> {
  return pixelsOfJpeg(await screenshot(view, region), QUADRANT_CENTRES);
}

async function screenshot(
  view: Measurable,
  region?: { x: number; y: number; width: number; height: number },
): Promise<Uint8Array> {
  const v = await measure(view);
  const r = region ? { ...region, x: v.x + region.x, y: v.y + region.y } : v;
  const k = PixelRatio.get();
  const query = `platform=${Platform.OS}&x=${r.x * k}&y=${r.y * k}&w=${r.width * k}&h=${r.height * k}`;
  const response = await ReactNativeBlobUtil.fetch('GET', `${BASE_URL}/screenshot?${query}`);
  const binary = atob(await response.base64());
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
