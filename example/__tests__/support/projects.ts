import { Platform } from 'react-native';
import ReactNativeBlobUtil from 'react-native-blob-util';
import {
  createImageProject,
  createVideoProject,
  engine,
  type EditProject,
  type NormalizedRect,
} from '@react-native-montra/core';
import { ensureFixture } from './fixtures';

const fs = ReactNativeBlobUtil.fs;
export const exportsDir = () => `${engine.cacheDirectory}/exports`;
// On Android in-progress files live in noBackupFilesDir (a sibling of filesDir), out of reach of cache purges.
export const tmpDir = () =>
  Platform.OS === 'android'
    ? `${ReactNativeBlobUtil.fs.dirs.DocumentDir}/../no_backup/montra/tmp`
    : `${engine.cacheDirectory}/tmp`;

export async function list(dir: string): Promise<string[]> {
  return (await fs.isDir(dir)) ? fs.ls(dir) : [];
}

export async function videoProject(
  file: string,
  ...changes: ((p: EditProject) => void)[]
): Promise<EditProject> {
  const project = createVideoProject({ uri: await ensureFixture(file) });
  for (const change of changes) change(project);
  return project;
}

export const trim = (startMs: number, endMs: number) => (p: EditProject) => {
  p.clips[0].trim = { startMs, endMs };
};

export const crop = (rect: NormalizedRect) => (p: EditProject) => {
  p.clips[0].transform.crop = rect;
};

// Just under the full frame: forces a transcode while keeping almost the whole picture.
export const nearlyFull = crop({ x: 0, y: 0, width: 0.99, height: 0.99 });

export async function imageProject(
  file: string,
  ...changes: ((p: EditProject) => void)[]
): Promise<EditProject> {
  const project = createImageProject({ uri: await ensureFixture(file) });
  for (const change of changes) change(project);
  return project;
}
