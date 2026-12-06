import type { MediaInfo } from '../specs/Engine.nitro';

export const videoInfo: MediaInfo = {
  uri: 'file:///a.mp4',
  kind: 'video',
  durationMs: 10000,
  width: 1920,
  height: 1080,
  uprightWidth: 1920,
  uprightHeight: 1080,
  rotation: 0,
  fps: 30,
  videoCodec: 'h264',
  hasAudio: true,
  isHDR: false,
  fileSize: 5_000_000,
  mimeType: 'video/mp4',
};

export const imageInfo: MediaInfo = {
  uri: 'file:///a.jpg',
  kind: 'image',
  durationMs: 0,
  width: 1201,
  height: 801,
  uprightWidth: 1201,
  uprightHeight: 801,
  rotation: 0,
  fps: 0,
  videoCodec: '',
  hasAudio: false,
  isHDR: false,
  fileSize: 300_000,
  mimeType: 'image/jpeg',
};
