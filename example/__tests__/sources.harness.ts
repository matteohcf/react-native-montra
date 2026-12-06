import { describe, expect, it } from 'react-native-harness';
import { CameraRoll } from '@react-native-camera-roll/camera-roll';
import { probe } from '@montra/core';

describe('sources', () => {
  it('sources: library uri', async () => {
    // scripts/native-test.sh seeds the library with h264_rot90_6s.mp4.
    const page = await CameraRoll.getPhotos({ first: 1, assetType: 'Videos' });
    const uri = page.edges[0]?.node.image.uri ?? '';
    expect(uri.startsWith('ph://') || uri.startsWith('content://')).toBe(true);
    const info = await probe(uri);
    expect([info.uprightWidth, info.uprightHeight]).toEqual([1080, 1920]);
  });
});
