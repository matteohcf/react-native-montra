import { createImageProject, createVideoProject, type MediaInfo } from '@react-native-montra/core';

export const videoInfo: MediaInfo = {
  uri: 'file:///v.mp4',
  kind: 'video',
  durationMs: 10_000,
  width: 1920,
  height: 1080,
  uprightWidth: 1920,
  uprightHeight: 1080,
  rotation: 0,
  fps: 30,
  videoCodec: 'h264',
  hasAudio: true,
  isHDR: false,
  fileSize: 1_000_000,
  mimeType: 'video/mp4',
};

export const videoProject = () => createVideoProject({ uri: videoInfo.uri, info: videoInfo });

export const imageInfo: MediaInfo = {
  ...videoInfo,
  uri: 'file:///photo.jpg',
  kind: 'image',
  width: 1200,
  height: 800,
  uprightWidth: 1200,
  uprightHeight: 800,
  durationMs: 0,
  fps: 0,
  videoCodec: '',
  hasAudio: false,
  mimeType: 'image/jpeg',
};

export const imageProject = () => createImageProject({ uri: imageInfo.uri, info: imageInfo });
