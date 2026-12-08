import { Platform } from 'react-native';
import { describe, expect, it } from 'react-native-harness';
import { CameraRoll } from '@react-native-camera-roll/camera-roll';
import { probe } from '@react-native-montra/core';
import { wait } from './support/wait';

describe('sources', () => {
  it('sources: library uri', async () => {
    // Skipped on the Android 10 emulator, where the app's library query returns nothing:
    // https://github.com/matteohcf/react-native-montra/issues/3
    if (Platform.OS === 'android' && Platform.Version === 29) return;
    // scripts/native-test.sh seeds the library with h264_rot90_6s.mp4.
    // Older Android indexes the seeded file in the background after the scan request.
    let uri = '';
    for (let i = 0; i < 30 && !uri; i++) {
      const page = await CameraRoll.getPhotos({ first: 1, assetType: 'Videos' });
      uri = page.edges[0]?.node.image.uri ?? '';
      if (!uri) await wait(500);
    }
    expect(uri.startsWith('ph://') || uri.startsWith('content://')).toBe(true);
    const info = await probe(uri);
    expect([info.uprightWidth, info.uprightHeight]).toEqual([1080, 1920]);
  });
});
