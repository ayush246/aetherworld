// `npm run models:pack`: compresses every .glb under public/models with gltfpack (meshopt).
// Run it after tools/models.mjs or tools/blender/races.py write new models. Already-packed files are skipped.
// -kn keeps node names (the shared clips find bones by name); -ac keeps constant animation tracks.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, renameSync, statSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const bin = join(dirname(createRequire(import.meta.url).resolve('gltfpack/package.json')), 'cli.js');

function* glbs(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    // The animals carry colours and joint data that gltfpack would drop.
    if (e.isDirectory() && e.name === 'wild') continue;
    if (e.isDirectory()) yield* glbs(p);
    else if (e.name.endsWith('.glb') && !e.name.endsWith('.tmp.glb')) yield p;
  }
}

let before = 0;
let after = 0;
for (const file of glbs(join(root, 'public', 'models'))) {
  const size = statSync(file).size;
  before += size;
  if (readFileSync(file).includes('EXT_meshopt_compression')) {
    after += size;
    continue;
  }
  const tmp = `${file}.tmp.glb`;
  execFileSync(process.execPath, [bin, '-i', file, '-o', tmp, '-cc', '-kn', '-ac'], { stdio: 'ignore' });
  if (!existsSync(tmp)) throw new Error(`gltfpack failed on ${file}`);
  renameSync(tmp, file);
  after += statSync(file).size;
  console.log(`packed ${file.slice(root.length + 1)}: ${(size / 1024) | 0} KB -> ${(statSync(file).size / 1024) | 0} KB`);
}
console.log(`models: ${(before / 1024) | 0} KB -> ${(after / 1024) | 0} KB`);
