import { Platform } from 'react-native';
import ReactNativeBlobUtil from 'react-native-blob-util';
import manifest from '../../fixtures/manifest.json';

// scripts/native-test.sh serves fixtures/generated on this port; Android reaches it through `adb reverse`,
// emulators and USB phones alike.
export const BASE_URL = 'http://localhost:8099';
const DIR = `${ReactNativeBlobUtil.fs.dirs.DocumentDir}/fixtures`;

export type FixtureExpect = {
  kind?: 'video' | 'image';
  mimeType?: string;
  width?: number;
  height?: number;
  uprightWidth?: number;
  uprightHeight?: number;
  rotation?: number;
  videoCodec?: string;
  hasAudio?: boolean;
  isHDR?: boolean;
  fps?: number;
  durationMs?: number;
  durationToleranceMs?: number;
};
// 'always': the platform has no decoder for it; 'device': depends on the phone (most emulators lack it).
type Support = 'always' | 'device';
export type FixtureEntry = {
  file: string;
  image?: boolean;
  expect?: FixtureExpect;
  expectError?: string;
  unsupported?: { ios?: Support; android?: Support };
  // What one platform's own media stack reports differently (iOS ignores MP3 audio in MP4).
  expectOn?: { ios?: FixtureExpect; android?: FixtureExpect };
};

export const fixtures = manifest.fixtures as FixtureEntry[];

export const expectHere = (f: FixtureEntry): FixtureExpect | undefined =>
  f.expect && { ...f.expect, ...f.expectOn?.[Platform.OS as 'ios' | 'android'] };

export const unsupportedHere = (f: FixtureEntry): Support | undefined =>
  f.unsupported?.[Platform.OS as 'ios' | 'android'];

export function fixturePath(file: string): string {
  return `${DIR}/${file}`;
}

// file:// URI with every path segment percent-encoded, as pickers return it.
export function fixtureUri(file: string): string {
  return `file://${fixturePath(file).split('/').map(encodeURIComponent).join('/')}`;
}

// Downloads a fixture once per app install and returns its file:// URI.
export async function ensureFixture(file: string): Promise<string> {
  const path = fixturePath(file);
  if (!(await ReactNativeBlobUtil.fs.exists(path))) {
    if (!(await ReactNativeBlobUtil.fs.isDir(DIR))) await ReactNativeBlobUtil.fs.mkdir(DIR);
    const res = await ReactNativeBlobUtil.config({ path: `${path}.part` }).fetch(
      'GET',
      `${BASE_URL}/${encodeURIComponent(file)}`,
    );
    if (res.info().status !== 200) throw new Error(`fixture download failed: ${file} (${res.info().status})`);
    await ReactNativeBlobUtil.fs.mv(`${path}.part`, path);
  }
  return fixtureUri(file);
}
