import { Platform } from 'react-native';
import ReactNativeBlobUtil from 'react-native-blob-util';
import manifest from '../../fixtures/manifest.json';

// scripts/native-test.sh serves fixtures/generated on this port. The Android emulator reaches the host at 10.0.2.2.
const HOST = Platform.OS === 'android' ? '10.0.2.2' : 'localhost';
export const BASE_URL = `http://${HOST}:8099`;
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
};

export const fixtures = manifest.fixtures as FixtureEntry[];

// Android 7's extractor reports no HDR color info and skips PCM, ALAC, Opus and AC-3 tracks in MP4 / MOV.
export const legacyExtractor = Platform.OS === 'android' && (Platform.Version as number) < 26;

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
