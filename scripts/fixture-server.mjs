// Serves fixtures/generated to the simulator/emulator with Range support (AVPlayer and Media3 need it),
// plus GET /screenshot?platform=ios|android&x=&y=&w=&h= for view tests: a device screenshot cropped to
// that pixel rect and scaled to a 64 px wide JPEG (no ffmpeg needed on CI).
import { execFileSync } from 'node:child_process';
import {
  createReadStream,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { URL } from 'node:url';
import { extname, join, normalize } from 'node:path';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';

const [root, port = '8099'] = process.argv.slice(2);
const TYPES = { '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.jpg': 'image/jpeg', '.png': 'image/png' };
// SCREENSHOT_DIR keeps every capture and its crop, to see what a failing view test saw.
const keep = process.env.SCREENSHOT_DIR;
let shots = 0;

function capture(platform) {
  if (platform === 'android')
    return execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 64 << 20 });
  const dir = mkdtempSync(join(tmpdir(), 'montra-shot-'));
  try {
    const png = join(dir, 'screen.png');
    execFileSync('xcrun', ['simctl', 'io', 'booted', 'screenshot', '--type=png', png], { stdio: 'ignore' });
    return readFileSync(png);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// The rect, box-averaged down to 64 px wide.
function screenshot(query) {
  const raw = capture(query.get('platform'));
  const png = PNG.sync.read(raw);
  const [x, y, w, h] = ['x', 'y', 'w', 'h'].map((k) => Math.max(0, Math.round(Number(query.get(k)))));
  const cw = Math.min(w, png.width - x);
  const ch = Math.min(h, png.height - y);
  const width = 64;
  const height = Math.max(2, Math.round((ch * width) / cw / 2) * 2);
  const data = Buffer.alloc(width * height * 4);
  for (let oy = 0; oy < height; oy++) {
    for (let ox = 0; ox < width; ox++) {
      const [x0, x1] = [
        Math.floor((ox * cw) / width),
        Math.max(Math.floor((ox * cw) / width) + 1, Math.floor(((ox + 1) * cw) / width)),
      ];
      const [y0, y1] = [
        Math.floor((oy * ch) / height),
        Math.max(Math.floor((oy * ch) / height) + 1, Math.floor(((oy + 1) * ch) / height)),
      ];
      const sum = [0, 0, 0];
      for (let sy = y0; sy < y1; sy++) {
        for (let sx = x0; sx < x1; sx++) {
          const i = ((y + sy) * png.width + x + sx) * 4;
          sum[0] += png.data[i];
          sum[1] += png.data[i + 1];
          sum[2] += png.data[i + 2];
        }
      }
      const n = (x1 - x0) * (y1 - y0);
      const o = (oy * width + ox) * 4;
      [data[o], data[o + 1], data[o + 2], data[o + 3]] = [sum[0] / n, sum[1] / n, sum[2] / n, 255];
    }
  }
  const out = jpeg.encode({ data, width, height }, 95).data;
  if (keep) {
    mkdirSync(keep, { recursive: true });
    const name = String(++shots).padStart(4, '0');
    writeFileSync(join(keep, `${name}-screen.png`), raw);
    writeFileSync(join(keep, `${name}-crop-${x}-${y}-${w}x${h}.jpg`), out);
  }
  return out;
}

createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname === '/screenshot') {
      const body = screenshot(url.searchParams);
      res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': body.length });
      return res.end(body);
    }
    const file = join(root, normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, ''));
    const stat = statSync(file);
    if (!stat.isFile()) throw Object.assign(new Error('not a file'), { code: 'ENOENT' });
    const size = stat.size;
    const type = TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream';
    const range = /bytes=(\d*)-(\d*)/.exec(req.headers.range ?? '');
    if (range) {
      const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
      const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
      res.writeHead(206, {
        'Content-Type': type,
        'Content-Length': end - start + 1,
        'Content-Range': `bytes ${start}-${end}/${size}`,
        'Accept-Ranges': 'bytes',
      });
      return createReadStream(file, { start, end }).pipe(res);
    }
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': size, 'Accept-Ranges': 'bytes' });
    createReadStream(file).pipe(res);
  } catch (e) {
    res.writeHead(e.code === 'ENOENT' ? 404 : 500);
    res.end(String(e.message));
  }
}).listen(Number(port), '127.0.0.1'); // Loopback only: /screenshot captures the device screen. The emulator reaches it through 10.0.2.2.
