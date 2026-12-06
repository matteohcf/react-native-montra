import { formatTime, thumbnailCount } from '../trim';
import {
  defaultWindowMs,
  initialTrim,
  moveTrimHandle,
  shiftTrim,
  stepTrim,
  timelineWindow,
  trimToPixels,
} from '../trim';

const opts = { durationMs: 10_000, width: 1000, minMs: 1000 };

describe('trim math', () => {
  it('maps ms to pixels', () => {
    expect(trimToPixels({ startMs: 2500, endMs: 5000 }, 10_000, 1000)).toEqual({ start: 250, end: 500 });
    expect(trimToPixels({ startMs: 0, endMs: 0 }, 0, 1000)).toEqual({ start: 0, end: 0 });
  });

  it('moves a handle by pixels', () => {
    expect(moveTrimHandle({ startMs: 0, endMs: 10_000 }, 'start', 100, opts)).toEqual({
      startMs: 1000,
      endMs: 10_000,
    });
    expect(moveTrimHandle({ startMs: 0, endMs: 10_000 }, 'end', -250, opts)).toEqual({
      startMs: 0,
      endMs: 7500,
    });
  });

  it('handles never cross and keep the minimum length', () => {
    expect(moveTrimHandle({ startMs: 2000, endMs: 5000 }, 'start', 900, opts)).toEqual({
      startMs: 4000,
      endMs: 5000,
    });
    expect(moveTrimHandle({ startMs: 2000, endMs: 5000 }, 'end', -900, opts)).toEqual({
      startMs: 2000,
      endMs: 3000,
    });
  });

  it('clamps to the media', () => {
    expect(moveTrimHandle({ startMs: 2000, endMs: 5000 }, 'start', -900, opts)).toEqual({
      startMs: 0,
      endMs: 5000,
    });
    expect(moveTrimHandle({ startMs: 2000, endMs: 5000 }, 'end', 900, opts)).toEqual({
      startMs: 2000,
      endMs: 10_000,
    });
  });

  it('a minimum longer than the media clamps to the media', () => {
    const short = { durationMs: 500, width: 100, minMs: 1000 };
    expect(moveTrimHandle({ startMs: 0, endMs: 500 }, 'start', 50, short)).toEqual({
      startMs: 0,
      endMs: 500,
    });
  });

  it('zero width or duration is a no-op, never NaN', () => {
    expect(
      moveTrimHandle({ startMs: 0, endMs: 0 }, 'end', 10, { durationMs: 0, width: 0, minMs: 1000 }),
    ).toEqual({
      startMs: 0,
      endMs: 0,
    });
  });
});

describe('accessibility steps', () => {
  const o = { durationMs: 10_000, minMs: 1000, stepMs: 100 };
  it('steps a handle and respects the limits', () => {
    expect(stepTrim({ startMs: 0, endMs: 5000 }, 'start', 'increment', o)).toEqual({
      startMs: 100,
      endMs: 5000,
    });
    expect(stepTrim({ startMs: 0, endMs: 5000 }, 'start', 'decrement', o)).toEqual({
      startMs: 0,
      endMs: 5000,
    });
    expect(stepTrim({ startMs: 0, endMs: 1000 }, 'end', 'decrement', o)).toEqual({ startMs: 0, endMs: 1000 });
    expect(stepTrim({ startMs: 0, endMs: 9950 }, 'end', 'increment', o)).toEqual({
      startMs: 0,
      endMs: 10_000,
    });
  });
});

describe('thumbnailCount', () => {
  it('fills the strip with frames of the video aspect', () => {
    expect(thumbnailCount(360, 16 / 9, 56)).toBe(4);
    expect(thumbnailCount(360, 9 / 16, 56)).toBe(12);
  });

  it('stays within 1..30', () => {
    expect(thumbnailCount(0, 16 / 9, 56)).toBe(1);
    expect(thumbnailCount(5000, 9 / 16, 56)).toBe(30);
    expect(thumbnailCount(360, 0, 56)).toBe(1);
  });
});

describe('max length', () => {
  const opts = { durationMs: 60_000, width: 600, minMs: 1000, maxMs: 30_000 };

  it('moveTrimHandle respects maxMs', () => {
    // 100 px = 10 s; the end handle stops 30 s after the start.
    expect(moveTrimHandle({ startMs: 0, endMs: 25_000 }, 'end', 100, opts)).toEqual({
      startMs: 0,
      endMs: 30_000,
    });
    expect(moveTrimHandle({ startMs: 20_000, endMs: 40_000 }, 'start', -200, opts)).toEqual({
      startMs: 10_000,
      endMs: 40_000,
    });
  });

  it('stepTrim respects maxMs', () => {
    expect(
      stepTrim({ startMs: 0, endMs: 30_000 }, 'end', 'increment', {
        durationMs: 60_000,
        minMs: 1000,
        maxMs: 30_000,
        stepMs: 100,
      }),
    ).toEqual({ startMs: 0, endMs: 30_000 });
  });

  it('initialTrim clamps a long source', () => {
    expect(initialTrim(60_000, 30_000)).toEqual({ startMs: 0, endMs: 30_000 });
    expect(initialTrim(20_000, 30_000)).toBeUndefined();
    expect(initialTrim(60_000, undefined)).toBeUndefined();
  });
});

describe('timeline window', () => {
  it('centers on the trim, clamped to the source', () => {
    // Centered would start at 85 s; it snaps to the 15 s grid.
    expect(timelineWindow({ startMs: 100_000, endMs: 130_000 }, 600_000, 60_000)).toEqual({
      startMs: 90_000,
      endMs: 150_000,
    });
    expect(timelineWindow({ startMs: 0, endMs: 30_000 }, 600_000, 60_000)).toEqual({
      startMs: 0,
      endMs: 60_000,
    });
    expect(timelineWindow({ startMs: 580_000, endMs: 600_000 }, 600_000, 60_000)).toEqual({
      startMs: 540_000,
      endMs: 600_000,
    });
    expect(timelineWindow({ startMs: 0, endMs: 5000 }, 10_000, 60_000)).toEqual({
      startMs: 0,
      endMs: 10_000,
    });
  });

  it('shiftTrim keeps the length and clamps', () => {
    expect(shiftTrim({ startMs: 0, endMs: 30_000 }, 15_000, 600_000)).toEqual({
      startMs: 15_000,
      endMs: 45_000,
    });
    expect(shiftTrim({ startMs: 10_000, endMs: 40_000 }, -20_000, 600_000)).toEqual({
      startMs: 0,
      endMs: 30_000,
    });
    expect(shiftTrim({ startMs: 560_000, endMs: 590_000 }, 50_000, 600_000)).toEqual({
      startMs: 570_000,
      endMs: 600_000,
    });
  });

  it('defaultWindowMs is twice the max when that is shorter than the source', () => {
    expect(defaultWindowMs(600_000, 30_000)).toBe(60_000);
    expect(defaultWindowMs(50_000, 30_000)).toBeUndefined();
    expect(defaultWindowMs(600_000, undefined)).toBeUndefined();
  });

  it('moveTrimHandle respects spanMs and bounds', () => {
    // 600 px cover a 60 s window from 85 s; 100 px = 10 s.
    const o = {
      durationMs: 600_000,
      width: 600,
      spanMs: 60_000,
      minMs: 1000,
      boundsMs: { startMs: 85_000, endMs: 145_000 },
    };
    expect(moveTrimHandle({ startMs: 100_000, endMs: 130_000 }, 'end', 100, o)).toEqual({
      startMs: 100_000,
      endMs: 140_000,
    });
    expect(moveTrimHandle({ startMs: 100_000, endMs: 130_000 }, 'start', -300, o)).toEqual({
      startMs: 85_000,
      endMs: 130_000,
    });
  });
});

describe('timeline window stability', () => {
  it('a small trim change does not move the window', () => {
    const a = timelineWindow({ startMs: 100_000, endMs: 130_000 }, 600_000, 60_000);
    const b = timelineWindow({ startMs: 100_000, endMs: 131_000 }, 600_000, 60_000);
    expect(b).toEqual(a);
  });

  it('the window always contains the selection', () => {
    for (let start = 0; start <= 570_000; start += 7_000) {
      const w = timelineWindow({ startMs: start, endMs: start + 30_000 }, 600_000, 60_000);
      expect(w.startMs).toBeLessThanOrEqual(start);
      expect(w.endMs).toBeGreaterThanOrEqual(start + 30_000);
    }
  });

  it('grows past windowMs when the selection is longer', () => {
    const w = timelineWindow({ startMs: 0, endMs: 600_000 }, 600_000, 20_000);
    expect(w).toEqual({ startMs: 0, endMs: 600_000 });
    const v = timelineWindow({ startMs: 100_000, endMs: 140_000 }, 600_000, 20_000);
    expect(v.startMs).toBeLessThanOrEqual(100_000);
    expect(v.endMs).toBeGreaterThanOrEqual(140_000);
  });

  it('never ends past a fractional duration', () => {
    expect(shiftTrim({ startMs: 0, endMs: 1000 }, 99_999, 10_000.4).endMs).toBeLessThanOrEqual(10_000.4);
    expect(timelineWindow({ startMs: 9000, endMs: 10_000 }, 10_000.4, 4000).endMs).toBeLessThanOrEqual(
      10_000.4,
    );
  });
});

describe('formatTime', () => {
  it('formats whole seconds and tenths, never negative', () => {
    expect(formatTime(5_000)).toBe('0:05');
    expect(formatTime(61_234)).toBe('1:01');
    expect(formatTime(61_234, true)).toBe('1:01.2');
    expect(formatTime(9_960, true)).toBe('0:10.0');
    expect(formatTime(-5, true)).toBe('0:00.0');
  });
});
