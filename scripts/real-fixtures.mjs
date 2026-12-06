// Downloads the real-world media set (fixtures/real.json) into fixtures/generated, checked by SHA-256.
// Real encoder output catches what generated fixtures miss (offset tracks, odd frame rates, HE-AAC, camera EXIF).
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'fixtures', 'generated');
const { files } = JSON.parse(readFileSync(join(root, 'fixtures', 'real.json'), 'utf8'));
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

for (const { file, url, sha256: want } of files) {
  const path = join(outDir, file);
  if (existsSync(path) && sha256(readFileSync(path)) === want) {
    console.log(`· skipped ${file}`);
    continue;
  }
  let buf;
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      buf = Buffer.from(await res.arrayBuffer());
      break;
    } catch (e) {
      if (attempt === 3) throw new Error(`${file}: download failed (${e.message})`);
      await new Promise((r) => setTimeout(r, 2000 * attempt));
    }
  }
  const got = sha256(buf);
  if (got !== want) throw new Error(`${file}: sha256 ${got}, expected ${want}`);
  writeFileSync(`${path}.part`, buf);
  renameSync(`${path}.part`, path);
  console.log(`✓ downloaded ${file}`);
}
