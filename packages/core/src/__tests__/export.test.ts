jest.mock('../engine', () => ({ engine: {} }));
jest.mock('../capabilities', () => ({ capabilities: () => ({ hdrEncoding: true }) }));

import { transcodeRequest } from '../export';
import { createVideoProject } from '../model/create';
import { videoInfo } from './fixtures';

const hdr = { ...videoInfo, isHDR: true };
const range = { uri: hdr.uri, startMs: 0, endMs: hdr.durationMs, muted: false };

describe('transcodeRequest', () => {
  const project = () => {
    const p = createVideoProject({ uri: hdr.uri, info: hdr });
    p.output = { codec: 'hevc', hdr: 'keep' };
    return p;
  };

  it('keeps HDR without adjustments', () => {
    expect(transcodeRequest(project(), hdr, range).keepHDR).toBe(true);
  });

  // Adjustments are defined on SDR values; neither platform can apply them to HDR frames.
  it('tone-maps when adjusted', () => {
    const p = project();
    p.clips[0].adjust = { brightness: 0.2 };
    const request = transcodeRequest(p, hdr, range);
    expect(request.keepHDR).toBe(false);
    expect(request.colorMatrix).toHaveLength(20);
  });

  it('carries straighten', () => {
    const p = project();
    p.clips[0].transform.straighten = -12;
    expect(transcodeRequest(p, hdr, range).straighten).toBe(-12);
    expect(transcodeRequest(project(), hdr, range).straighten).toBe(0);
  });
});
