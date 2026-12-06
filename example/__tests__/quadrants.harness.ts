import { describe, expect, it } from 'react-native-harness';
import { ensureFixture } from './support/fixtures';
import { quadrantsOf, SOURCE, transformQuadrants } from './support/quadrants';

describe('quadrants', () => {
  it('quadrants: source', async () => {
    expect(await quadrantsOf(await ensureFixture('quadrants_1280x720_3s.mp4'))).toEqual(SOURCE);
  });

  it('quadrants: rotated source', async () => {
    const expected = transformQuadrants(SOURCE, { rotation: 90, flipH: false, flipV: false });
    expect(expected).toEqual({ tl: 'blue', tr: 'red', bl: 'white', br: 'green' });
    expect(await quadrantsOf(await ensureFixture('quadrants_rot90_3s.mp4'))).toEqual(expected);
  });

  it('quadrants: transform helper', () => {
    expect(transformQuadrants(SOURCE, { rotation: 0, flipH: true, flipV: false })).toEqual({
      tl: 'green',
      tr: 'red',
      bl: 'white',
      br: 'blue',
    });
    expect(transformQuadrants(SOURCE, { rotation: 180, flipH: false, flipV: false })).toEqual({
      tl: 'white',
      tr: 'blue',
      bl: 'green',
      br: 'red',
    });
    // Flip acts after rotation, in output space.
    expect(transformQuadrants(SOURCE, { rotation: 90, flipH: true, flipV: false })).toEqual({
      tl: 'red',
      tr: 'blue',
      bl: 'green',
      br: 'white',
    });
  });
});
