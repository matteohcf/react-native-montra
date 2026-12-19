import { Platform } from 'react-native';
import { describe, expect, it } from 'react-native-harness';
import { MontraError, probe, type MontraErrorCode } from '@react-native-montra/core';
import { ensureFixture, fixturePath, fixtures, fixtureUri, unsupportedHere } from './support/fixtures';
import { rejectsWith } from './support/assert';

describe('probe', () => {
  for (const fixture of fixtures.filter((f) => f.expect)) {
    it(`probe: ${fixture.file}`, async () => {
      const support = unsupportedHere(fixture);
      const uri = await ensureFixture(fixture.file);
      if (support === 'always') return rejectsWith(probe(uri), 'UNSUPPORTED_FORMAT');
      const info = await probe(uri).catch((e) => {
        if (support === 'device' && e instanceof MontraError && e.code === 'UNSUPPORTED_FORMAT')
          return undefined;
        throw e;
      });
      if (!info) return;
      const { durationToleranceMs = 100, durationMs, fps, kind = 'video', ...exact } = fixture.expect!;
      for (const [key, want] of Object.entries(exact)) {
        expect({ key, value: info[key as keyof typeof info] }).toEqual({ key, value: want });
      }
      if (durationMs !== undefined)
        expect(Math.abs(info.durationMs - durationMs)).toBeLessThanOrEqual(durationToleranceMs);
      if (fps !== undefined) expect(Math.abs(info.fps - fps)).toBeLessThanOrEqual(1);
      expect(info.kind).toBe(kind);
      expect(info.fileSize).toBeGreaterThan(0);
    });
  }

  it('probe: unicode/space path', async () => {
    const uri = await ensureFixture('video con spazio è.mp4');
    expect(uri).toContain('%20');
    const [a, b] = await Promise.all([probe(uri), probe(await ensureFixture('h264_1080p30_10s.mp4'))]);
    expect({ ...a, uri: '' }).toEqual({ ...b, uri: '' });
  });

  for (const fixture of fixtures.filter((f) => f.expectError)) {
    it(`probe: ${fixture.file} rejects`, async () => {
      await rejectsWith(probe(await ensureFixture(fixture.file)), fixture.expectError as MontraErrorCode);
    });
  }

  it('probe: unencoded file uri', async () => {
    await ensureFixture('video con spazio è.mp4');
    const info = await probe(`file://${fixturePath('video con spazio è.mp4')}`);
    expect(info.durationMs).toBeGreaterThan(0);
  });

  it('probe: a codec the device cannot decode is named in the error', async () => {
    if (Platform.OS !== 'android') return;
    const error = await probe(await ensureFixture('phone_prores.mov')).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(MontraError);
    expect((error as MontraError).message).toContain('no decoder for video/');
  });

  it('probe: missing file', async () => {
    await rejectsWith(probe(fixtureUri('does-not-exist.mp4')), 'SOURCE_NOT_FOUND');
  });
});
