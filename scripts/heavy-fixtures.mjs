// Generates the heavy stress set into fixtures/heavy (git-ignored, never part of `yarn ci`).
// Usage: node scripts/heavy-fixtures.mjs [--clean]. Delete the set in the session that made it.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'fixtures', 'heavy');
const FLOOR_GB = 39;

if (process.argv.includes('--clean')) {
  rmSync(outDir, { recursive: true, force: true });
  console.log(`removed ${outDir}`);
  process.exit(0);
}

const tone = ['-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000'];
const aac = ['-c:a', 'aac', '-b:a', '128k'];
const mp4 = ['-movflags', '+faststart'];
const src = (size, rate) => ['-f', 'lavfi', '-i', `testsrc2=size=${size}:rate=${rate}`];
const x264 = (rate, gop) => [
  '-c:v',
  'libx264',
  '-pix_fmt',
  'yuv420p',
  '-preset',
  'veryfast',
  '-b:v',
  rate,
  '-g',
  gop,
];
// Red, green / blue, white blocks: crop and rotation are checkable by color.
const quadrants4k = [
  ...['red', '0x00ff00', 'blue', 'white'].flatMap((c) => [
    '-f',
    'lavfi',
    '-i',
    `color=c=${c}:s=1920x1080:r=30`,
  ]),
  ...tone,
  '-filter_complex',
  '[0][1][2][3]xstack=inputs=4:layout=0_0|w0_0|0_h0|w0_h0[v]',
  '-map',
  '[v]',
  '-map',
  '4:a',
];

const recipes = {
  'h264_720p30_30min.mp4': [
    ...src('1280x720', 30),
    ...tone,
    '-t',
    '1800',
    ...x264('800k', '60'),
    ...aac,
    ...mp4,
  ],
  'hevc_2160p60_30s.mp4': [
    ...src('3840x2160', 60),
    ...tone,
    '-t',
    '30',
    '-c:v',
    'hevc_videotoolbox',
    '-b:v',
    '25M',
    '-tag:v',
    'hvc1',
    ...aac,
    ...mp4,
  ],
  'hevc_hdr10_2160p_10s.mov': [
    ...src('3840x2160', 30),
    ...tone,
    '-t',
    '10',
    '-c:v',
    'libx265',
    '-pix_fmt',
    'yuv420p10le',
    '-preset',
    'ultrafast',
    '-b:v',
    '30M',
    '-tag:v',
    'hvc1',
    '-x265-params',
    'log-level=error:colorprim=bt2020:transfer=smpte2084:colormatrix=bt2020nc:hdr10=1:master-display=G(13250,34500)B(7500,3000)R(34000,16000)WP(15635,16450)L(10000000,1):max-cll=1000,400',
    '-color_primaries',
    'bt2020',
    '-color_trc',
    'smpte2084',
    '-colorspace',
    'bt2020nc',
    ...aac,
  ],
  // Rotation is metadata only; -display_rotation -90 is 90° clockwise.
  'h264_2160p30_rot90_20s.mp4': [...quadrants4k, '-t', '20', ...x264('15M', '60'), ...aac, ...mp4],
  // 60 fps for 5 s, then 15 fps for 5 s, repeated.
  'h264_1080p_vfr_2min.mp4': [
    ...src('1920x1080', 60),
    ...tone,
    '-t',
    '120',
    '-vf',
    "select='lt(mod(t\\,10)\\,5)+not(mod(n\\,4))'",
    '-fps_mode',
    'vfr',
    ...x264('2M', '120'),
    ...aac,
    ...mp4,
  ],
  'img_8000x6000.png': [
    '-f',
    'lavfi',
    '-i',
    'nullsrc=s=8000x6000,geq=r=X*255/W:g=random(1)*255:b=Y*255/H',
    '-frames:v',
    '1',
  ],
};

mkdirSync(outDir, { recursive: true });
const pending = Object.keys(recipes).filter((f) => !existsSync(join(outDir, f)));
if (pending.length) {
  const freeGb =
    Number(execFileSync('df', ['-k', root]).toString().trim().split('\n').pop().split(/\s+/)[3]) / 1024 ** 2;
  if (freeGb < FLOOR_GB) {
    console.error(`only ${freeGb.toFixed(1)} GB free, need ${FLOOR_GB} GB`);
    process.exit(1);
  }
}
for (const file of pending) {
  const recipe = recipes[file];
  const path = join(outDir, file);
  const started = Date.now();
  const tmp = join(outDir, `tmp.${file}`);
  execFileSync('ffmpeg', ['-v', 'error', '-y', ...recipe, tmp], { stdio: 'inherit' });
  if (file.includes('rot90')) {
    execFileSync('ffmpeg', [
      '-v',
      'error',
      '-y',
      '-display_rotation:v:0',
      '-90',
      '-i',
      tmp,
      '-c',
      'copy',
      ...mp4,
      path,
    ]);
    rmSync(tmp);
  } else renameSync(tmp, path);
  console.log(
    `${file}: ${Math.round(statSync(path).size / 1e6)} MB in ${Math.round((Date.now() - started) / 1000)} s`,
  );
}
const total = readdirSync(outDir).reduce((sum, f) => sum + statSync(join(outDir, f)).size, 0);
console.log(`total ${(total / 1e9).toFixed(2)} GB in ${outDir}`);
