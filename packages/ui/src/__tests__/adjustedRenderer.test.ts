import { createAdjustedRenderer } from '../adjustedRenderer';

const flush = () => new Promise<void>((r) => setTimeout(r, 0));

function setup() {
  let n = 0;
  const removed: string[] = [];
  const shown: (string | undefined)[] = [];
  const r = createAdjustedRenderer({
    render: async () => `file:///cache/exports/r${++n}.png`,
    remove: async (uri) => void removed.push(uri),
    show: (uri) => shown.push(uri),
  });
  return { r, removed, shown };
}

describe('createAdjustedRenderer', () => {
  it('shows the newest render and removes the ones it replaces', async () => {
    const { r, removed, shown } = setup();
    r.update('src', { brightness: 0.1 }, 400);
    await flush();
    r.update('src', { brightness: 0.2 }, 400);
    await flush();
    expect(shown).toEqual(['file:///cache/exports/r1.png', 'file:///cache/exports/r2.png']);
    expect(removed).toEqual(['file:///cache/exports/r1.png']);
  });

  it('a neutral adjust shows the source at once, so an old render never flashes back', async () => {
    const { r, removed, shown } = setup();
    r.update('src', { brightness: 0.5 }, 400);
    await flush();
    r.update('src', {}, 400);
    expect(shown.at(-1)).toBeUndefined();
    expect(removed).toEqual(['file:///cache/exports/r1.png']);
  });

  it('renders a neutral adjust when the viewer cannot orient the source itself', async () => {
    const { r, shown } = setup();
    r.update('src.dng', undefined, 400, true);
    await flush();
    expect(shown).toEqual(['file:///cache/exports/r1.png']);
  });

  it('dispose removes the last render and ignores late results', async () => {
    const { r, removed, shown } = setup();
    r.update('src', { saturation: -1 }, 400);
    await flush();
    r.update('src', { saturation: -0.5 }, 400);
    r.dispose();
    await flush();
    expect(shown).toEqual(['file:///cache/exports/r1.png']);
    expect(removed.sort()).toEqual(['file:///cache/exports/r1.png', 'file:///cache/exports/r2.png']);
  });
});
