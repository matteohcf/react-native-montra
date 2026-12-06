const removed: string[] = [];
let sizes: number[] = [];
let calls = 0;

jest.mock('../engine', () => ({
  engine: {
    processImage: async (r: { width: number; height: number; format: string }) => ({
      uri: `file:///out${++calls}.jpg`,
      width: r.width,
      height: r.height,
      fileSize: sizes[calls - 1]!,
      format: r.format,
    }),
    removeFile: async (uri: string) => void removed.push(uri),
  },
}));
jest.mock('../capabilities', () => ({ capabilities: () => ({ imageFormats: ['jpeg', 'png'] }) }));

import { processImage } from '../image';
import { createImageProject } from '../model/create';
import { imageInfo } from './fixtures';

const run = (fileSizes: number[], maxFileSize?: number) => {
  sizes = fileSizes;
  calls = 0;
  removed.length = 0;
  const p = createImageProject({ uri: imageInfo.uri, info: imageInfo });
  if (maxFileSize) p.output.maxFileSize = maxFileSize;
  return processImage(p);
};

describe('processImage', () => {
  it('rejects an empty output file and removes it', async () => {
    await expect(run([0])).rejects.toMatchObject({ code: 'ENCODER_FAILED' });
    expect(removed).toEqual(['file:///out1.jpg']);
  });
});

describe('processImage retries', () => {
  it('rejects an empty retry too', async () => {
    await expect(run([3_000_000, 0], 1_000_000)).rejects.toMatchObject({ code: 'ENCODER_FAILED' });
    expect(removed).toEqual(['file:///out1.jpg', 'file:///out2.jpg']);
  });
});
