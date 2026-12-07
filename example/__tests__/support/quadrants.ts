import ReactNativeBlobUtil from 'react-native-blob-util';
import { decode } from 'jpeg-js';
import { frameAt, type Rotation } from '@react-native-montra/core';

// Hermes provides atob; React Native's type definitions do not declare it.
declare function atob(data: string): string;

export type Colour = 'red' | 'green' | 'blue' | 'white';
export type Quadrants = { tl: Colour; tr: Colour; bl: Colour; br: Colour };

// Layout of the quadrants_* fixtures as encoded (before any rotation metadata).
export const SOURCE: Quadrants = { tl: 'red', tr: 'green', bl: 'blue', br: 'white' };

const PALETTE: Record<Colour, [number, number, number]> = {
  red: [255, 0, 0],
  green: [0, 255, 0],
  blue: [0, 0, 255],
  white: [255, 255, 255],
};

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function nearest(r: number, g: number, b: number): Colour {
  let best: Colour = 'white';
  let bestDistance = Infinity;
  for (const [name, [pr, pg, pb]] of Object.entries(PALETTE) as [Colour, [number, number, number]][]) {
    const d = (r - pr) ** 2 + (g - pg) ** 2 + (b - pb) ** 2;
    if (d < bestDistance) {
      bestDistance = d;
      best = name;
    }
  }
  return best;
}

// Colour at the centre of each quadrant of the upright frame at timeMs.
export async function quadrantsOf(uri: string, timeMs = 1000): Promise<Quadrants> {
  const frame = await frameAt(uri, timeMs, { maxSize: 64 });
  return quadrantsOfFile(frame.uri);
}

// Quadrants of a JPEG file on disk.
export async function quadrantsOfFile(uri: string): Promise<Quadrants> {
  const path = decodeURIComponent(uri.replace(/^file:\/\//, ''));
  return quadrantsOfJpeg(base64ToBytes(await ReactNativeBlobUtil.fs.readFile(path, 'base64')));
}

export function quadrantsOfJpeg(bytes: Uint8Array): Quadrants {
  const jpeg = decode(bytes, { useTArray: true });
  const at = (fx: number, fy: number) => {
    const i = (Math.floor(fy * jpeg.height) * jpeg.width + Math.floor(fx * jpeg.width)) * 4;
    return nearest(jpeg.data[i]!, jpeg.data[i + 1]!, jpeg.data[i + 2]!);
  };
  return { tl: at(0.25, 0.25), tr: at(0.75, 0.25), bl: at(0.25, 0.75), br: at(0.75, 0.75) };
}

// Colours at points of a JPEG file, each point in 0..1 of the image.
export async function coloursOfFile(uri: string, points: [number, number][]): Promise<Colour[]> {
  const path = decodeURIComponent(uri.replace(/^file:\/\//, ''));
  const jpeg = decode(base64ToBytes(await ReactNativeBlobUtil.fs.readFile(path, 'base64')), {
    useTArray: true,
  });
  return points.map(([fx, fy]) => {
    const i = (Math.floor(fy * jpeg.height) * jpeg.width + Math.floor(fx * jpeg.width)) * 4;
    return nearest(jpeg.data[i]!, jpeg.data[i + 1]!, jpeg.data[i + 2]!);
  });
}

// Expected quadrants after rotating clockwise, then flipping in output space (Montra's transform order).
export function transformQuadrants(
  q: Quadrants,
  t: { rotation: Rotation; flipH: boolean; flipV: boolean },
): Quadrants {
  let r = q;
  for (let i = 0; i < t.rotation / 90; i++) r = { tl: r.bl, tr: r.tl, br: r.tr, bl: r.br };
  if (t.flipH) r = { tl: r.tr, tr: r.tl, bl: r.br, br: r.bl };
  if (t.flipV) r = { tl: r.bl, tr: r.br, bl: r.tl, br: r.tr };
  return r;
}

// RGB at points of a JPEG file, each point in 0..1 of the image.
export async function pixelsOfFile(uri: string, points: [number, number][]): Promise<number[][]> {
  const path = decodeURIComponent(uri.replace(/^file:\/\//, ''));
  return pixelsOfJpeg(base64ToBytes(await ReactNativeBlobUtil.fs.readFile(path, 'base64')), points);
}

export function pixelsOfJpeg(bytes: Uint8Array, points: [number, number][]): number[][] {
  const jpeg = decode(bytes, { useTArray: true });
  return points.map(([fx, fy]) => {
    const i = (Math.floor(fy * jpeg.height) * jpeg.width + Math.floor(fx * jpeg.width)) * 4;
    return [jpeg.data[i]!, jpeg.data[i + 1]!, jpeg.data[i + 2]!];
  });
}

export const pixelsOf = (colours: Colour[]) => colours.map((c) => PALETTE[c]);

export const QUADRANT_CENTRES: [number, number][] = [
  [0.25, 0.25],
  [0.75, 0.25],
  [0.25, 0.75],
  [0.75, 0.75],
];

export const near = (a: number[], b: number[], tolerance: number) =>
  a.every((v, i) => Math.abs(v - b[i]!) <= tolerance);

// The matrix applied to each pixel (0..255), clamped like an encoder.
export function expectedPixels(m: number[], pixels: number[][]): number[][] {
  return pixels.map((px) => {
    const rgba = [...px.map((v) => v / 255), 1];
    return [0, 1, 2].map((row) => {
      const v = rgba.reduce((sum, x, k) => sum + m[row * 5 + k]! * x, m[row * 5 + 4]!);
      return Math.round(Math.min(1, Math.max(0, v)) * 255);
    });
  });
}
