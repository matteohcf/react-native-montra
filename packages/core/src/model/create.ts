import type { EditProject, MediaSource } from './types';

export function createVideoProject(source: MediaSource): EditProject {
  return create('video', source);
}

export function createImageProject(source: MediaSource): EditProject {
  return create('image', source);
}

function create(kind: EditProject['kind'], source: MediaSource): EditProject {
  return {
    version: 1,
    kind,
    clips: [{ source, transform: { rotation: 0, flipH: false, flipV: false } }],
    layers: [],
    audio: { muted: false },
    output: {},
  };
}
