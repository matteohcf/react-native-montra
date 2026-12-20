// Generates the media test set into fixtures/generated and verifies every file with ffprobe.
// ffmpeg is a dev-only tool here; it is never a dependency of the library.
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  statSync,
  writeFileSync,
  closeSync,
} from 'node:fs';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'fixtures', 'generated');
const mac = process.platform === 'darwin';
const manifest = JSON.parse(readFileSync(join(root, 'fixtures', 'manifest.json'), 'utf8'));

const video = (size, rate = 30) => ['-f', 'lavfi', '-i', `testsrc2=size=${size}:rate=${rate}`];
const tone = ['-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000'];
const h264 = ['-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'veryfast', '-g', '30'];
const aac = ['-c:a', 'aac', '-b:a', '128k'];
const mp4 = ['-movflags', '+faststart'];

// Four solid blocks (red, green / blue, white): orientation, crop and flips are visible in any frame.
const quadrants = [
  ...['red', '0x00ff00', 'blue', 'white'].flatMap((c) => [
    '-f',
    'lavfi',
    '-i',
    `color=c=${c}:s=640x360:r=30`,
  ]),
  ...tone,
  '-filter_complex',
  '[0][1][2][3]xstack=inputs=4:layout=0_0|w0_0|0_h0|w0_h0[v]',
  '-map',
  '[v]',
  '-map',
  '4:a',
  '-t',
  '3',
  ...h264,
  ...aac,
  ...mp4,
];

// The same four blocks as one 1200x800 still.
const quadrantStill = [
  ...['red', '0x00ff00', 'blue', 'white'].flatMap((c) => ['-f', 'lavfi', '-i', `color=c=${c}:s=600x400`]),
  '-filter_complex',
  '[0][1][2][3]xstack=inputs=4:layout=0_0|w0_0|0_h0|w0_h0',
  '-frames:v',
  '1',
];

// Quadrants at 600x400, for pixel formats where size matters more than color.
const smallQuadrants = [
  ...['red', '0x00ff00', 'blue', 'white'].flatMap((c) => ['-f', 'lavfi', '-i', `color=c=${c}:s=300x200`]),
  '-filter_complex',
  '[0][1][2][3]xstack=inputs=4:layout=0_0|w0_0|0_h0|w0_h0',
];

const recipes = {
  'img_quadrants_1200x800.jpg': [...quadrantStill, '-q:v', '2'],
  'img_quadrants_1200x800.png': quadrantStill,
  // Transparent black on the left: a JPEG encoder that ignores alpha shows it as black.
  'img_alpha_400x400.png': [
    '-f',
    'lavfi',
    '-i',
    'color=c=black@0:s=200x400,format=rgba',
    '-f',
    'lavfi',
    '-i',
    'color=c=blue:s=200x400,format=rgba',
    '-filter_complex',
    '[0][1]hstack',
    '-frames:v',
    '1',
  ],
  'img_1x1.png': ['-f', 'lavfi', '-i', 'color=c=red:s=1x1', '-frames:v', '1'],
  'img_pano_12000x1500.jpg': [
    '-f',
    'lavfi',
    '-i',
    'testsrc2=size=12000x1500:rate=1',
    '-frames:v',
    '1',
    '-q:v',
    '4',
  ],
  'img_16bit_600x400.png': [...smallQuadrants, '-pix_fmt', 'rgb48be', '-frames:v', '1'],
  'img_gray_600x400.jpg': [...smallQuadrants, '-pix_fmt', 'gray', '-frames:v', '1', '-q:v', '2'],
  'img_anim_200x200.gif': ['-f', 'lavfi', '-i', 'testsrc2=size=200x200:rate=3', '-t', '1'],
  // Red follows x and green follows y, so any misplaced tile shows. sips stores it as a grid HEIC.
  'img_gradient_48mp.png': [
    '-f',
    'lavfi',
    '-i',
    'color=c=black:s=8064x6048,format=rgb24',
    '-vf',
    "geq=r='X*255/W':g='Y*255/H':b=128",
    '-frames:v',
    '1',
  ],
  'img_48mp.jpg': ['-f', 'lavfi', '-i', 'testsrc2=size=8000x6000:rate=1', '-frames:v', '1', '-q:v', '4'],
  'quadrants_1280x720_3s.mp4': quadrants,
  'quadrants_rot90_3s.mp4': quadrants,
  // Tagged BT.709 like phone footage, so every decoder agrees on its colours.
  'quadrants_bt709_3s.mp4': [
    ...quadrants.slice(0, quadrants.indexOf('[0][1][2][3]xstack=inputs=4:layout=0_0|w0_0|0_h0|w0_h0[v]')),
    '[0][1][2][3]xstack=inputs=4:layout=0_0|w0_0|0_h0|w0_h0,scale=out_color_matrix=bt709:out_range=tv[v]',
    ...quadrants.slice(quadrants.indexOf('[0][1][2][3]xstack=inputs=4:layout=0_0|w0_0|0_h0|w0_h0[v]') + 1),
    ...['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv'],
  ],
  'h264_1080p30_10s.mp4': [...video('1920x1080'), ...tone, '-t', '10', ...h264, ...aac, ...mp4],
  // Rotation is metadata only: frames stay landscape, players show portrait.
  // ffmpeg's -display_rotation is counter-clockwise, so -90 means 90° clockwise.
  'h264_rot90_6s.mp4': [...video('1920x1080'), ...tone, '-t', '6', ...h264, ...aac, ...mp4],
  'hevc_1080p30_5s.mp4': [
    ...video('1920x1080'),
    ...tone,
    '-t',
    '5',
    '-c:v',
    'libx265',
    '-pix_fmt',
    'yuv420p',
    '-preset',
    'veryfast',
    '-tag:v',
    'hvc1',
    '-x265-params',
    'log-level=error',
    ...aac,
    ...mp4,
  ],
  // 8K is beyond the software HEVC decoder phones list first, yet within their hardware one.
  'hevc_8k_1s.mp4': [
    ...video('7680x4320', 24),
    '-t',
    '1',
    '-c:v',
    'libx265',
    '-pix_fmt',
    'yuv420p',
    '-preset',
    'ultrafast',
    '-tag:v',
    'hvc1',
    '-x265-params',
    'log-level=error',
    '-an',
    ...mp4,
  ],
  // Keyframes at 0, 10 and 20 s only: a seek tolerance shows up as frames seconds away.
  'h264_360p_gop10s_20s.mp4': [
    ...video('640x360'),
    '-t',
    '20',
    ...h264.slice(0, -2),
    '-g',
    '300',
    '-an',
    ...mp4,
  ],
  // One keyframe per 4 s: a tail cut leaves no keyframe near the end to seek to.
  'h264_60fps_gop240_4s.mp4': [
    ...video('1280x720', 60),
    '-t',
    '4',
    ...h264.slice(0, -2),
    '-g',
    '240',
    '-an',
    ...mp4,
  ],
  // Lossless noise makes a single sample larger than 4 MB, like 4K/8K camera keyframes.
  'h264_4k_noise_keyframe.mp4': [
    '-f',
    'lavfi',
    '-i',
    'nullsrc=s=3840x2160:r=1,geq=random(1)*255:128:128',
    '-t',
    '1',
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-qp',
    '0',
    '-pix_fmt',
    'yuv420p',
    '-an',
    ...mp4,
  ],
  'h264_360p_aac320_10s.mp4': [
    ...video('640x360'),
    ...['-f', 'lavfi', '-i', 'anoisesrc=color=white:sample_rate=48000:amplitude=0.5'],
    '-t',
    '10',
    ...h264,
    '-c:a',
    'aac',
    '-ac',
    '2',
    '-b:a',
    '320k',
    ...mp4,
  ],
  // 62 frames at 30 fps in a 600 timescale, like iPhone files: 2066.67 ms, which a probe rounds up past the end.
  'h264_62frames.mp4': [
    ...video('640x360'),
    '-frames:v',
    '62',
    ...h264,
    '-an',
    '-movie_timescale',
    '600',
    ...mp4,
  ],
  'h264_noaudio_5s.mp4': [...video('1280x720'), '-t', '5', ...h264, '-an', ...mp4],
  // Dropping every 7th frame leaves irregular frame intervals: a real VFR stream.
  'h264_vfr_6s.mp4': [
    ...video('1280x720'),
    ...tone,
    '-t',
    '6',
    '-vf',
    "select='not(eq(mod(n\\,7)\\,3))'",
    '-fps_mode',
    'vfr',
    ...h264,
    ...aac,
    ...mp4,
  ],
  // Video starting 16 ms after audio, as phone and editor exports often do (built in generate()).
  'h264_offset_10s.mp4': [...video('1280x720'), ...tone, '-t', '10', ...h264, ...aac],
  // HDR10 (PQ): the iOS Simulator's image generator cannot decode it without a video composition.
  'hevc_pq10_2s.mov': [
    ...video('1280x720'),
    '-t',
    '2',
    '-c:v',
    'libx265',
    '-pix_fmt',
    'yuv420p10le',
    '-preset',
    'veryfast',
    '-tag:v',
    'hvc1',
    '-x265-params',
    'log-level=error:colorprim=bt2020:transfer=smpte2084:colormatrix=bt2020nc',
    '-color_primaries',
    'bt2020',
    '-color_trc',
    'smpte2084',
    '-colorspace',
    'bt2020nc',
  ],
  // Still gray and skin tones tagged HLG: an untone-mapped player shows them visibly brighter.
  'quadrants_hlg_3s.mov': [
    ...['0x606060', '0xa0a0a0', '0xc08060', '0x80a0c0'].flatMap((c) => [
      '-f',
      'lavfi',
      '-i',
      `color=c=${c}:s=640x360:r=30`,
    ]),
    '-filter_complex',
    '[0][1][2][3]xstack=inputs=4:layout=0_0|w0_0|0_h0|w0_h0[v]',
    '-map',
    '[v]',
    '-t',
    '3',
    '-c:v',
    'libx265',
    '-pix_fmt',
    'yuv420p10le',
    '-preset',
    'veryfast',
    '-tag:v',
    'hvc1',
    '-x265-params',
    'log-level=error:colorprim=bt2020:transfer=arib-std-b67:colormatrix=bt2020nc',
    '-color_primaries',
    'bt2020',
    '-color_trc',
    'arib-std-b67',
    '-colorspace',
    'bt2020nc',
  ],
  'hevc_hlg10_5s.mov': [
    ...video('1920x1080'),
    ...tone,
    '-t',
    '5',
    '-c:v',
    'libx265',
    '-pix_fmt',
    'yuv420p10le',
    '-preset',
    'veryfast',
    '-tag:v',
    'hvc1',
    '-x265-params',
    'log-level=error:colorprim=bt2020:transfer=arib-std-b67:colormatrix=bt2020nc',
    '-color_primaries',
    'bt2020',
    '-color_trc',
    'arib-std-b67',
    '-colorspace',
    'bt2020nc',
    ...aac,
  ],
  // Phone and camera formats: each must either work end to end or be rejected as UNSUPPORTED_FORMAT.
  'phone_iphone_hlg_portrait.mov': [
    ...video('1280x720'),
    ...tone,
    '-t',
    '2',
    '-c:v',
    'libx265',
    '-pix_fmt',
    'yuv420p10le',
    '-preset',
    'veryfast',
    '-tag:v',
    'hvc1',
    '-x265-params',
    'log-level=error:colorprim=bt2020:transfer=arib-std-b67:colormatrix=bt2020nc',
    ...['-color_primaries', 'bt2020', '-color_trc', 'arib-std-b67', '-colorspace', 'bt2020nc'],
    ...aac,
    '-ac',
    '2',
  ],
  'phone_iphone_slomo_240fps.mov': [
    ...video('640x360', 240),
    ...tone,
    '-t',
    '2',
    ...['-c:v', 'libx265', '-pix_fmt', 'yuv420p', '-preset', 'veryfast', '-tag:v', 'hvc1'],
    ...['-x265-params', 'log-level=error'],
    ...aac,
  ],
  'phone_pcm.mov': [...video('1280x720'), ...tone, '-t', '2', ...h264, '-c:a', 'pcm_s16le', '-ac', '2'],
  // iPhone ProRes recordings: Android has no ProRes decoder, and its extractor leaves the size out.
  'phone_prores.mov': [
    ...video('1280x720'),
    ...tone,
    '-t',
    '1',
    '-c:v',
    'prores_ks',
    '-profile:v',
    '3',
    '-c:a',
    'pcm_s16le',
    '-ac',
    '2',
  ],
  'phone_alac.mov': [...video('1280x720'), ...tone, '-t', '2', ...h264, '-c:a', 'alac', '-ac', '2'],
  'phone_opus.mp4': [
    ...video('1280x720'),
    ...tone,
    '-t',
    '2',
    ...h264,
    '-c:a',
    'libopus',
    '-ac',
    '2',
    ...mp4,
  ],
  'phone_aac_51.mp4': [...video('1280x720'), ...tone, '-t', '2', ...h264, ...aac, '-ac', '6', ...mp4],
  'audio_only.m4a': [...tone, '-t', '2', ...aac, ...mp4],
  'phone_ac3.mp4': [...video('1280x720'), ...tone, '-t', '2', ...h264, '-c:a', 'ac3', '-ac', '2', ...mp4],
  'phone_aac_mono_8k.mp4': [
    ...video('1280x720'),
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=440:sample_rate=8000',
    '-t',
    '2',
    ...h264,
    ...['-c:a', 'aac', '-ac', '1', '-b:a', '24k'],
    ...mp4,
  ],
  'phone_pixel_hdr10_portrait.mp4': [
    ...video('720x1280'),
    ...tone,
    '-t',
    '2',
    ...['-c:v', 'libx265', '-pix_fmt', 'yuv420p10le', '-preset', 'veryfast', '-tag:v', 'hvc1'],
    '-x265-params',
    'log-level=error:colorprim=bt2020:transfer=smpte2084:colormatrix=bt2020nc:hdr10=1:master-display=G(13250,34500)B(7500,3000)R(34000,16000)WP(15635,16450)L(10000000,1):max-cll=1000,400',
    ...['-color_primaries', 'bt2020', '-color_trc', 'smpte2084', '-colorspace', 'bt2020nc'],
    ...aac,
    ...mp4,
  ],
  'phone_mpeg4_part2.mp4': [
    ...video('640x480'),
    ...tone,
    '-t',
    '2',
    ...['-c:v', 'mpeg4', '-q:v', '4', '-g', '30'],
    ...aac,
    ...mp4,
  ],
  'phone_vp9_opus.webm': [
    ...video('640x360'),
    ...tone,
    '-t',
    '2',
    ...['-c:v', 'libvpx-vp9', '-b:v', '600k', '-deadline', 'realtime', '-cpu-used', '8'],
    ...['-c:a', 'libopus', '-ac', '2'],
  ],
  'phone_unaligned_718x1278.mp4': [...video('718x1278'), ...tone, '-t', '2', ...h264, ...aac, ...mp4],
  'phone_rot180.mp4': [...video('1280x720'), ...tone, '-t', '2', ...h264, ...aac, ...mp4],
  'phone_rot270.mp4': [...video('1280x720'), ...tone, '-t', '2', ...h264, ...aac, ...mp4],
  // 10-bit and 4:4:4 H.264 come out of some cameras and screen recorders; few hardware decoders take them.
  'phone_h264_high10.mp4': [
    ...video('640x360'),
    ...tone,
    '-t',
    '2',
    ...[
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p10le',
      '-profile:v',
      'high10',
      '-preset',
      'veryfast',
      '-g',
      '30',
    ],
    ...aac,
    ...mp4,
  ],
  'phone_h264_444.mp4': [
    ...video('640x360'),
    ...tone,
    '-t',
    '2',
    ...['-c:v', 'libx264', '-pix_fmt', 'yuv444p', '-profile:v', 'high444', '-preset', 'veryfast', '-g', '30'],
    ...aac,
    ...mp4,
  ],
  'phone_av1.mp4': [
    ...video('640x360'),
    ...tone,
    '-t',
    '2',
    ...['-c:v', 'libsvtav1', '-preset', '10', '-g', '30'],
    ...aac,
    ...mp4,
  ],
  // Older compact cameras and webcams record Motion JPEG with PCM audio.
  'phone_mjpeg.mov': [
    ...video('640x480'),
    ...tone,
    '-t',
    '2',
    ...['-c:v', 'mjpeg', '-q:v', '5'],
    '-c:a',
    'pcm_s16le',
  ],
  'phone_h263.3gp': [...video('176x144', 15), ...tone, '-t', '2', '-c:v', 'h263', '-ar', '16000', ...aac],
  'phone_aac_96k.mp4': [
    ...video('1280x720'),
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=440:sample_rate=96000',
    '-t',
    '2',
    ...h264,
    ...aac,
    ...mp4,
  ],
  'phone_two_audio.mp4': [
    ...video('1280x720'),
    ...tone,
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=880:sample_rate=48000',
    ...['-map', '0:v', '-map', '1:a', '-map', '2:a'],
    '-t',
    '2',
    ...h264,
    ...aac,
    ...mp4,
  ],
  'phone_tiny_96x96.mp4': [...video('96x96'), ...tone, '-t', '2', ...h264, ...aac, ...mp4],
  'phone_ntsc_29_97.mp4': [...video('1280x720', '30000/1001'), ...tone, '-t', '2', ...h264, ...aac, ...mp4],
  'phone_film_23_976.mp4': [...video('1280x720', '24000/1001'), ...tone, '-t', '2', ...h264, ...aac, ...mp4],
  // One keyframe and B-frames: every cut lands between keyframes and frames arrive out of order.
  'phone_h264_bframes_1gop.mp4': [
    ...video('1280x720'),
    ...tone,
    '-t',
    '2',
    ...['-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'veryfast', '-g', '600', '-bf', '3'],
    ...aac,
    ...mp4,
  ],
  'phone_hevc_main10_sdr.mp4': [
    ...video('1280x720'),
    ...tone,
    '-t',
    '2',
    ...[
      '-c:v',
      'libx265',
      '-pix_fmt',
      'yuv420p10le',
      '-preset',
      'veryfast',
      '-tag:v',
      'hvc1',
      '-x265-params',
      'log-level=error',
    ],
    ...aac,
    ...mp4,
  ],
  'phone_audio_short.mp4': [
    ...video('1280x720'),
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=440:sample_rate=48000:duration=1.2',
    '-t',
    '2',
    ...h264,
    ...aac,
    ...mp4,
  ],
  'phone_mp3.mp4': [
    ...video('1280x720'),
    ...tone,
    '-t',
    '2',
    ...h264,
    '-c:a',
    'libmp3lame',
    '-b:a',
    '128k',
    ...mp4,
  ],
  // Old camcorders store 1440x1080 with 4:3 pixels for a 16:9 picture.
  'phone_anamorphic_1440x1080.mp4': [
    ...video('1440x1080'),
    ...tone,
    '-t',
    '2',
    '-vf',
    'setsar=4/3',
    ...h264,
    ...aac,
    ...mp4,
  ],
  // Bars across, so a thumbnail a few pixels wide still shows them.
  'phone_tall_720x2560.mp4': [
    ...video('2560x720'),
    ...tone,
    '-vf',
    'transpose=1',
    '-t',
    '2',
    ...h264,
    ...aac,
    ...mp4,
  ],
  'h264_360p_10min.mp4': [
    ...video('640x360'),
    ...tone,
    '-t',
    '600',
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    '-preset',
    'ultrafast',
    '-b:v',
    '300k',
    '-g',
    '60',
    ...aac,
    ...mp4,
  ],
};

function ffmpeg(args) {
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: 'inherit' });
}

// A minimal big-endian EXIF APP1 segment holding only an Orientation tag.
function exifSegment(orientation) {
  const tiff = Buffer.from([
    ...[0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08],
    ...[0x00, 0x01],
    ...[0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01, 0x00, orientation, 0x00, 0x00],
    ...[0x00, 0x00, 0x00, 0x00],
  ]);
  const payload = Buffer.concat([Buffer.from('Exif\0\0', 'binary'), tiff]);
  const header = Buffer.from([0xff, 0xe1, 0, 0]);
  header.writeUInt16BE(payload.length + 2, 2);
  return Buffer.concat([header, payload]);
}

// Same pixels, plus an EXIF orientation right after SOI (the JFIF APP0 segment is dropped).
function withOrientation(jpeg, orientation) {
  let rest = jpeg.subarray(2);
  if (rest[0] === 0xff && rest[1] === 0xe0) rest = rest.subarray(2 + rest.readUInt16BE(2));
  return Buffer.concat([jpeg.subarray(0, 2), exifSegment(orientation), rest]);
}

// Committed in fixtures/static: the Linux and Homebrew ffmpeg builds have no AMR encoder (libopencore).
const staticDir = join(dirname(outDir), 'static');

function generate(entry, path) {
  if (entry.static) return copyFileSync(join(staticDir, entry.file), path);
  if (entry.copyOf) return copyFileSync(join(outDir, entry.copyOf), path);
  if (entry.exifOf)
    return writeFileSync(path, withOrientation(readFileSync(join(outDir, entry.exifOf)), entry.orientation));
  if (entry.progressiveOf) {
    execFileSync('jpegtran', ['-progressive', '-outfile', path, join(outDir, entry.progressiveOf)]);
    return;
  }
  if (entry.webpOf) {
    execFileSync('cwebp', ['-quiet', '-exact', '-q', '90', join(outDir, entry.webpOf), '-o', path]);
    return;
  }
  if (entry.heicOf) {
    const from = join(outDir, entry.heicOf);
    // sips on macOS; libheif's heif-enc on Linux CI.
    if (mac) execFileSync('sips', ['-s', 'format', 'heic', from, '--out', path], { stdio: 'ignore' });
    else execFileSync('heif-enc', ['-q', '90', from, '-o', path], { stdio: 'ignore' });
    return;
  }
  if (entry.truncateOf) {
    const from = join(outDir, entry.truncateOf);
    const bytes = entry.truncateBytes ?? Math.floor(statSync(from).size * entry.truncateFraction);
    const buf = Buffer.alloc(bytes);
    const fd = openSync(from, 'r');
    readSync(fd, buf, 0, bytes, 0);
    closeSync(fd);
    return writeFileSync(path, buf);
  }
  if (entry.displayRotation !== undefined) {
    const tmp = `${path}.tmp${extname(path)}`;
    ffmpeg([...recipes[entry.file], tmp]);
    ffmpeg(['-display_rotation:v:0', String(entry.displayRotation), '-i', tmp, '-c', 'copy', ...mp4, path]);
    execFileSync('rm', [tmp]);
    return;
  }
  if (entry.file === 'h264_offset_10s.mp4') {
    const tmp = `${path}.tmp.mp4`;
    ffmpeg([...recipes[entry.file], tmp]);
    ffmpeg([
      '-itsoffset',
      '0.016',
      '-i',
      tmp,
      '-i',
      tmp,
      '-map',
      '0:v',
      '-map',
      '1:a',
      '-c',
      'copy',
      ...mp4,
      path,
    ]);
    execFileSync('rm', [tmp]);
    return;
  }
  const recipe = recipes[entry.file];
  if (!recipe) throw new Error(`no recipe for ${entry.file}`);
  ffmpeg([...recipe, path]);
}

function probe(path) {
  const out = execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', path], {
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  const { streams, format } = JSON.parse(out.toString());
  const v = streams.find((s) => s.codec_type === 'video');
  const sideRotation = v?.side_data_list?.find((d) => d.rotation !== undefined)?.rotation ?? 0;
  // ffprobe reports counter-clockwise degrees; Montra uses clockwise.
  const rotation = ((-sideRotation % 360) + 360) % 360;
  const swap = rotation === 90 || rotation === 270;
  const [num, den] = (v?.avg_frame_rate ?? '0/1').split('/').map(Number);
  // Montra reports the display width: non-square pixels widen the stored one.
  const [sarW, sarH] = (v?.sample_aspect_ratio ?? '1:1').split(':').map(Number);
  const width = sarW > 0 && sarH > 0 ? Math.round((v?.width * sarW) / sarH) : v?.width;
  return {
    width,
    height: v?.height,
    uprightWidth: swap ? v?.height : width,
    uprightHeight: swap ? width : v?.height,
    rotation,
    videoCodec: v?.codec_name,
    hasAudio: streams.some((s) => s.codec_type === 'audio'),
    isHDR: ['arib-std-b67', 'smpte2084'].includes(v?.color_transfer),
    fps: den ? num / den : 0,
    durationMs: Math.round(Number(format.duration) * 1000),
  };
}

function imageSize(path) {
  if (!mac) {
    const [width, height] = execFileSync('identify', ['-format', '%w %h\n', path])
      .toString()
      .split('\n')[0]
      .split(' ');
    return { width: Number(width), height: Number(height) };
  }
  const out = execFileSync('sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', path]).toString();
  return {
    width: Number(/pixelWidth: (\d+)/.exec(out)?.[1]),
    height: Number(/pixelHeight: (\d+)/.exec(out)?.[1]),
  };
}

function verify(entry, path) {
  if (entry.expectError && !entry.truncateOf) {
    return probe(path).videoCodec ? ['has a video track, it cannot stand in for a file without one'] : [];
  }
  if (entry.expectError) {
    // A broken file must fail either probing or a full decode; otherwise it tests nothing.
    try {
      probe(path);
      execFileSync('ffmpeg', ['-v', 'error', '-xerror', '-i', path, '-f', 'null', '-'], { stdio: 'ignore' });
    } catch {
      return [];
    }
    return ['file is fully decodable, it cannot stand in for a corrupt source'];
  }
  // ffprobe ignores EXIF orientation and reports HEIC grid tiles, so images only check their stored size, via sips.
  const actual = entry.image ? imageSize(path) : probe(path);
  const errors = [];
  const keys = entry.image ? ['width', 'height'] : Object.keys(entry.expect);
  for (const [key, want] of Object.entries(entry.expect).filter(([k]) => keys.includes(k))) {
    if (key === 'durationToleranceMs') continue;
    const got = actual[key];
    if (key === 'durationMs') {
      if (Math.abs(got - want) > entry.expect.durationToleranceMs)
        errors.push(`${key}: got ${got}, want ${want}`);
    } else if (key === 'fps') {
      if (Math.abs(got - want) > 1) errors.push(`${key}: got ${got}, want ${want}`);
    } else if (got !== want) {
      errors.push(`${key}: got ${got}, want ${want}`);
    }
  }
  return errors;
}

// Verified once per recipe set: a CI cache hit then needs neither ffmpeg nor the image tools.
const stampPath = join(outDir, '.verified');
const hash = createHash('sha256');
for (const file of [join(root, 'fixtures', 'manifest.json'), fileURLToPath(import.meta.url)])
  hash.update(readFileSync(file));
for (const file of existsSync(staticDir) ? readdirSync(staticDir).sort() : [])
  hash.update(readFileSync(join(staticDir, file)));
const stamp = hash.digest('hex');
if (
  existsSync(stampPath) &&
  readFileSync(stampPath, 'utf8') === stamp &&
  manifest.fixtures.every((entry) => existsSync(join(outDir, entry.file)))
) {
  console.log(`· ${manifest.fixtures.length} fixtures verified`);
  process.exit(0);
}

mkdirSync(outDir, { recursive: true });
let failures = 0;
for (const entry of manifest.fixtures) {
  const path = join(outDir, entry.file);
  const existed = existsSync(path);
  if (!existed) generate(entry, path);
  const errors = verify(entry, path);
  if (errors.length) {
    failures++;
    console.error(`✗ ${entry.file}\n  ${errors.join('\n  ')}`);
  } else {
    console.log(`${existed ? '· skipped' : '✓ generated'} ${entry.file}`);
  }
}
if (failures) process.exit(1);
writeFileSync(stampPath, stamp);
