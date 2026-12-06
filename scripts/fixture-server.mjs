// Serves fixtures/generated to the simulator/emulator with Range support (AVPlayer and Media3 need it),
// plus GET /screenshot?platform=ios|android&x=&y=&w=&h= for view tests: a device screenshot cropped to
// that pixel rect and scaled to a 64 px wide JPEG.
import { execFileSync } from 'node:child_process';
import { createReadStream, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { URL } from 'node:url';
import { extname, join, normalize } from 'node:path';

const [root, port = '8099'] = process.argv.slice(2);
const TYPES = { '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.jpg': 'image/jpeg', '.png': 'image/png' };

function screenshot(query) {
  const dir = mkdtempSync(join(tmpdir(), 'montra-shot-'));
  try {
    const png = join(dir, 'screen.png');
    if (query.get('platform') === 'android') {
      writeFileSync(png, execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 64 << 20 }));
    } else {
      execFileSync('xcrun', ['simctl', 'io', 'booted', 'screenshot', '--type=png', png], { stdio: 'ignore' });
    }
    const [x, y, w, h] = ['x', 'y', 'w', 'h'].map((k) => Math.max(0, Math.round(Number(query.get(k)))));
    const jpg = join(dir, 'crop.jpg');
    execFileSync('ffmpeg', [
      '-v',
      'error',
      '-i',
      png,
      '-vf',
      `crop=${w}:${h}:${x}:${y},scale=64:-2`,
      '-q:v',
      '2',
      jpg,
    ]);
    return readFileSync(jpg);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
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
