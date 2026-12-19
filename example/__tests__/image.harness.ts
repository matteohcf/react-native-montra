import { describe, expect, it } from 'react-native-harness';
import {
  adjustMatrix,
  capabilities,
  createImageProject,
  engine,
  probe,
  processImage,
  type EditProject,
  type ImageFormat,
  type Transform,
} from '@react-native-montra/core';
import ReactNativeBlobUtil from 'react-native-blob-util';
import { rejectsWith } from './support/assert';
import { fixtureUri } from './support/fixtures';
import {
  QUADRANT_CENTRES,
  SOURCE,
  coloursOfFile,
  expectedPixels,
  near,
  pixelsOf,
  pixelsOfFile,
  quadrantsOfFile,
  transformQuadrants,
} from './support/quadrants';
import { straightenFit } from '@react-native-montra/ui';
import { crop, exportsDir, imageProject, list, tmpDir } from './support/projects';

const QUADRANTS = 'img_quadrants_1200x800.jpg';
const MIME: Record<ImageFormat, string> = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  heic: 'image/heic',
  webp: 'image/webp',
};

const transform = (t: Omit<Transform, 'crop'>) => (p: EditProject) => {
  p.clips[0].transform = { ...p.clips[0].transform, ...t };
};
const output = (o: EditProject['output']) => (p: EditProject) => {
  p.output = { ...p.output, ...o };
};

const run = async (project: EditProject) => {
  const result = await processImage(project);
  return { result, info: await probe(result.uri) };
};

describe('image', () => {
  it('image: identity jpeg', async () => {
    const { result, info } = await run(await imageProject(QUADRANTS));
    expect([result.width, result.height]).toEqual([1200, 800]);
    expect([info.uprightWidth, info.uprightHeight]).toEqual([1200, 800]);
    expect(result.format).toBe('jpeg');
    expect(await quadrantsOfFile(result.uri)).toEqual(SOURCE);
  });

  it('image: crop rotate flip', async () => {
    const t = { rotation: 270 as const, flipH: true, flipV: false };
    const { result } = await run(
      await imageProject(QUADRANTS, crop({ x: 0, y: 0, width: 1, height: 0.5 }), transform(t)),
    );
    expect([result.width, result.height]).toEqual([400, 1200]);
    const top = { tl: 'red', tr: 'green', bl: 'red', br: 'green' } as const;
    expect(await quadrantsOfFile(result.uri)).toEqual(transformQuadrants(top, t));
  });

  it('image: a full size 48 MP grid photo keeps every tile in place', async () => {
    // Red follows the stored x and green the stored y; held upright (EXIF 6) they turn a quarter.
    const cases = [
      { file: 'img_gradient_48mp.heic', size: [8064, 6048], at: (x: number, y: number) => [x, y] },
      { file: 'img_gradient_exif6_48mp.heic', size: [6048, 8064], at: (x: number, y: number) => [y, 1 - x] },
    ];
    const points: [number, number][] = [0.1, 0.5, 0.9].flatMap((y) =>
      [0.1, 0.5, 0.9].map((x) => [x, y] as [number, number]),
    );
    for (const { file, size, at } of cases) {
      const { result } = await run(await imageProject(file));
      expect([file, result.width, result.height]).toEqual([file, ...size]);
      // Shrunk through the thumbnail decoder, which reads the saved file correctly, to check it in JS.
      const small = await processImage({
        ...createImageProject({ uri: result.uri }),
        output: { maxDimension: 400, format: 'jpeg' },
      });
      const got = await pixelsOfFile(small.uri, points);
      const off = points.filter(([x, y], i) => {
        const [r, g] = at(x, y);
        return !near(got[i]!, [r! * 255, g! * 255, 128], 16);
      });
      expect([file, off]).toEqual([file, []]);
    }
  });

  it('image: exif 6 crop', async () => {
    const { result } = await run(
      await imageProject('img_quadrants_exif6.jpg', crop({ x: 0, y: 0, width: 0.5, height: 1 })),
    );
    expect([result.width, result.height]).toEqual([400, 1200]);
    // Upright, the left column is the stored bottom row turned: blue over white.
    expect(await quadrantsOfFile(result.uri)).toEqual({ tl: 'blue', tr: 'blue', bl: 'white', br: 'white' });
  });

  it('image: exif 5 transpose', async () => {
    const { result } = await run(await imageProject('img_quadrants_exif5.jpg'));
    expect([result.width, result.height]).toEqual([800, 1200]);
    expect(await quadrantsOfFile(result.uri)).toEqual(
      transformQuadrants(SOURCE, { rotation: 90, flipH: true, flipV: false }),
    );
  });

  it('image: resize', async () => {
    const { result, info } = await run(await imageProject(QUADRANTS, output({ maxDimension: 300 })));
    expect([result.width, result.height]).toEqual([300, 200]);
    expect([info.width, info.height]).toEqual([300, 200]);
  });

  it('image: no upscale', async () => {
    const { result } = await run(await imageProject(QUADRANTS, output({ maxDimension: 5000 })));
    expect([result.width, result.height]).toEqual([1200, 800]);
  });

  it('image: exact size upscales and centers the crop', async () => {
    const { result, info } = await run(
      await imageProject(QUADRANTS, output({ size: { width: 2000, height: 2000 } })),
    );
    expect([result.width, result.height]).toEqual([2000, 2000]);
    expect([info.uprightWidth, info.uprightHeight]).toEqual([2000, 2000]);
    expect(await quadrantsOfFile(result.uri)).toEqual(SOURCE);
  });

  it('image: exact size with a quarter turn', async () => {
    const t = { rotation: 90 as const, flipH: false, flipV: false };
    const { result, info } = await run(
      await imageProject(QUADRANTS, transform(t), output({ size: { width: 301, height: 600 } })),
    );
    expect([result.width, result.height]).toEqual([301, 600]);
    expect([info.uprightWidth, info.uprightHeight]).toEqual([301, 600]);
    expect(await quadrantsOfFile(result.uri)).toEqual(transformQuadrants(SOURCE, t));
  });

  it('image: maxFileSize lowers quality then size until it fits', async () => {
    for (const format of ['jpeg', 'png'] as const) {
      const base = output({ format, maxDimension: 1600 });
      const { result: full } = await run(await imageProject('img_48mp.jpg', base));
      await engine.removeFile(full.uri);
      const before = await list(exportsDir());
      // Far below what quality alone can reach, so the size must drop too.
      const limit = Math.floor(full.fileSize / 10);
      const { result } = await run(await imageProject('img_48mp.jpg', base, output({ maxFileSize: limit })));
      const onDisk = Number((await ReactNativeBlobUtil.fs.stat(result.uri.replace('file://', ''))).size);
      expect({ format, fits: onDisk <= limit && result.fileSize === onDisk }).toEqual({ format, fits: true });
      expect(result.width).toBeLessThan(full.width);
      expect((await list(exportsDir())).length).toBe(before.length + 1);
    }
  });

  it('image: maxFileSize with an exact size only lowers quality', async () => {
    const before = await list(exportsDir());
    await rejectsWith(
      processImage(
        await imageProject(
          'img_48mp.jpg',
          output({ size: { width: 2000, height: 2000 }, maxFileSize: 1024 }),
        ),
      ),
      'FILE_TOO_LARGE',
    );
    expect(await list(exportsDir())).toEqual(before);
  });

  it('image: formats', async () => {
    const formats = capabilities().imageFormats;
    expect(formats).toContain('jpeg');
    expect(formats).toContain('png');
    for (const format of formats) {
      const { result, info } = await run(
        await imageProject(QUADRANTS, output({ format, maxDimension: 600 })),
      );
      expect({ format, mime: info.mimeType }).toEqual({ format, mime: MIME[format] });
      expect({ format, size: [info.uprightWidth, info.uprightHeight] }).toEqual({ format, size: [600, 400] });
      expect(result.format).toBe(format);
      expect(result.fileSize).toBeGreaterThan(0);
    }
  });

  it('image: odd size in every format', async () => {
    for (const format of capabilities().imageFormats) {
      const { result, info } = await run(
        await imageProject(QUADRANTS, output({ format, maxDimension: 301 })),
      );
      expect({ format, size: [result.width, result.height] }).toEqual({ format, size: [301, 201] });
      expect({ format, size: [info.uprightWidth, info.uprightHeight] }).toEqual({ format, size: [301, 201] });
    }
  });

  it('image: unsupported format', async () => {
    const missing = (['jpeg', 'png', 'heic', 'webp'] as const).find(
      (f) => !capabilities().imageFormats.includes(f),
    );
    if (!missing) return;
    const before = [...(await list(exportsDir())), ...(await list(tmpDir()))].length;
    await rejectsWith(
      processImage(await imageProject(QUADRANTS, output({ format: missing }))),
      'UNSUPPORTED_OUTPUT_FORMAT',
    );
    expect([...(await list(exportsDir())), ...(await list(tmpDir()))].length).toBe(before);
  });

  it('image: png alpha to jpeg', async () => {
    const { result } = await run(await imageProject('img_alpha_400x400.png'));
    expect(await quadrantsOfFile(result.uri)).toEqual({ tl: 'white', tr: 'blue', bl: 'white', br: 'blue' });
  });

  it('image: auto keeps png alpha', async () => {
    const { result, info } = await run(
      await imageProject('img_alpha_400x400.png', output({ format: 'auto', maxDimension: 200 })),
    );
    expect(result.format).toBe('png');
    expect(info.mimeType).toBe('image/png');
    expect([result.width, result.height]).toEqual([200, 200]);
  });

  it('image: odd sources', async () => {
    const sources: [string, number, number][] = [
      ['img_1x1.png', 1, 1],
      ['img_pano_12000x1500.jpg', 12000, 1500],
      ['img_16bit_600x400.png', 600, 400],
      ['img_gray_600x400.jpg', 600, 400],
      ['img_progressive_1200x800.jpg', 1200, 800],
      ['img_anim_200x200.gif', 200, 200],
      ['img_alpha_400x400.webp', 400, 400],
    ];
    for (const [file, width, height] of sources) {
      const project = await imageProject(
        file,
        crop({ x: 0.25, y: 0.25, width: 0.5, height: 0.5 }),
        output({ format: 'auto', maxDimension: 4096 }),
      );
      const info = await probe(project.clips[0].source.uri);
      expect([file, info.uprightWidth, info.uprightHeight]).toEqual([file, width, height]);
      const { result } = await run(project);
      const w = Math.max(1, Math.round(width * 0.5 * Math.min(1, 4096 / (width * 0.5))));
      expect([file, result.width]).toEqual([file, w]);
    }
  });

  it('image: webp alpha to jpeg', async () => {
    const { result } = await run(await imageProject('img_alpha_400x400.webp'));
    expect(await quadrantsOfFile(result.uri)).toEqual({ tl: 'white', tr: 'blue', bl: 'white', br: 'blue' });
  });

  it('image: auto keeps webp alpha', async () => {
    const { result } = await run(await imageProject('img_alpha_400x400.webp', output({ format: 'auto' })));
    expect(['png', 'webp']).toContain(result.format);
    // Re-encoded to JPEG, surviving transparency turns white; lost transparency would be black.
    const again = await run(createImageProject({ uri: result.uri }));
    expect(await quadrantsOfFile(again.result.uri)).toEqual({
      tl: 'white',
      tr: 'blue',
      bl: 'white',
      br: 'blue',
    });
  });

  it('image: progressive jpeg colors', async () => {
    const { result } = await run(await imageProject('img_progressive_1200x800.jpg'));
    expect(await quadrantsOfFile(result.uri)).toEqual(SOURCE);
  });

  it('image: gif first frame', async () => {
    const { result, info } = await run(
      await imageProject('img_anim_200x200.gif', output({ format: 'auto' })),
    );
    expect(result.format).toBe('png');
    expect([info.uprightWidth, info.uprightHeight]).toEqual([200, 200]);
  });

  it('image: adjust saturation -1 is gray', async () => {
    const { result } = await run(
      await imageProject(QUADRANTS, (p) => {
        p.clips[0].adjust = { saturation: -1 };
      }),
    );
    for (const [r, g, b] of await pixelsOfFile(result.uri, QUADRANT_CENTRES)) {
      expect([Math.abs(r! - g!) <= 8, Math.abs(g! - b!) <= 8]).toEqual([true, true]);
    }
  });

  it('image: adjust matches the matrix', async () => {
    const adjust = { brightness: 0.3, contrast: -0.2, warmth: 0.5 };
    const { result } = await run(
      await imageProject(QUADRANTS, (p) => {
        p.clips[0].adjust = adjust;
      }),
    );
    const got = await pixelsOfFile(result.uri, QUADRANT_CENTRES);
    const want = expectedPixels(adjustMatrix(adjust), pixelsOf([SOURCE.tl, SOURCE.tr, SOURCE.bl, SOURCE.br]));
    got.forEach((px, i) => expect([i, px, near(px, want[i]!, 8)]).toEqual([i, px, true]));
  });

  it('image: adjust brightness keeps alpha', async () => {
    const { result } = await run(
      await imageProject('img_alpha_400x400.png', output({ format: 'auto' }), (p) => {
        p.clips[0].adjust = { brightness: 1 };
      }),
    );
    expect(result.format).toBe('png');
    // Re-encoded to JPEG: transparency turns white, the opaque blue is lifted by a quarter.
    const again = await run(createImageProject({ uri: result.uri }));
    const [clear, opaque] = await pixelsOfFile(again.result.uri, [
      [0.25, 0.25],
      [0.75, 0.25],
    ]);
    expect(near(clear!, [255, 255, 255], 6)).toBe(true);
    expect(near(opaque!, [64, 64, 255], 12)).toBe(true);
  });

  it('image: straighten rotates clockwise and fills the corners', async () => {
    const degrees = 20;
    const fitted = straightenFit({ x: 0, y: 0, width: 1, height: 1 }, degrees, 1200 / 800);
    const project = await imageProject(QUADRANTS, crop(fitted), (p) => {
      p.clips[0].transform.straighten = degrees;
    });
    const { result } = await run(project);
    // Clockwise turns the red/green border right at the top: just right of the middle is still red.
    // Corners must show the quadrant colours, not the white background of empty pixels.
    expect(
      await coloursOfFile(result.uri, [
        [0.55, 0.15],
        [0.45, 0.85],
        [0.03, 0.03],
        [0.97, 0.03],
        [0.03, 0.97],
      ]),
    ).toEqual(['red', 'white', 'red', 'green', 'blue']);
  });

  it('image: straighten then rotate and flip', async () => {
    const degrees = 20;
    const fitted = straightenFit({ x: 0, y: 0, width: 1, height: 1 }, degrees, 1200 / 800);
    const straight = (p: EditProject) => {
      p.clips[0].transform.straighten = degrees;
    };
    const plain = (await run(await imageProject(QUADRANTS, crop(fitted), straight))).result;
    const turned = (
      await run(
        await imageProject(
          QUADRANTS,
          crop(fitted),
          straight,
          transform({ rotation: 90, flipH: true, flipV: false }),
        ),
      )
    ).result;
    const points: [number, number][] = [
      [0.15, 0.55],
      [0.85, 0.45],
      [0.3, 0.2],
      [0.7, 0.8],
    ];
    // Output (u, v) after rotate 90 then flipH shows the straightened crop at (v, u).
    expect(await coloursOfFile(turned.uri, points)).toEqual(
      await coloursOfFile(
        plain.uri,
        points.map(([u, v]) => [v, u]),
      ),
    );
  });

  it('image: auto jpeg stays jpeg', async () => {
    const { result } = await run(await imageProject(QUADRANTS, output({ format: 'auto' })));
    expect(result.format).toBe('jpeg');
  });

  it('image: 48 MP to 1080', async () => {
    const project = await imageProject('img_48mp.jpg', output({ maxDimension: 1080 }));
    const started = Date.now();
    const { result } = await run(project);
    expect(Date.now() - started).toBeLessThan(5000);
    expect([result.width, result.height]).toEqual([1080, 810]);
  });

  it('image: metadata stripped', async () => {
    const { info } = await run(await imageProject('img_quadrants_exif6.jpg'));
    expect(info.rotation).toBe(0);
    expect([info.width, info.height]).toEqual([800, 1200]);
  });

  it('image: missing source', async () => {
    await rejectsWith(
      processImage(createImageProject({ uri: fixtureUri('missing.jpg') })),
      'SOURCE_NOT_FOUND',
    );
  });
});
