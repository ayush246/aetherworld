// `node tools/textures.mjs --cache <dir>`: fetches the terrain texture sets (Poly Haven, CC0) and
// turns them into GPU-compressed KTX2 files in public/textures/terrain, plus a manifest with each
// colour map's average (linear) colour, which the terrain shader uses to keep every realm's tint.
//
// Needs ImageMagick (`magick`) and KTX-Software (`toktx`). Downloads go to --cache (not the repo);
// already-downloaded files are reused.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const SETS = [
  'metal_plate', 'dark_rock', 'cracked_red_ground', 'burned_ground_01', 'dry_ground_01', 'marble_rock_01',
  'leafy_grass', 'mossy_rock', 'gravel_ground_01', 'rock_face', 'sand_01', 'snow_02',
  // Buildings, trees and works (surfaces.ts).
  'medieval_blocks_02', 'weathered_planks', 'plastered_wall', 'roof_slates_02', 'bark_brown_02',
];

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name, def) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : def;
};
const cache = arg('cache', join(root, '.texture-cache'));
const res = arg('res', '1k');
const out = join(root, 'public', 'textures', 'terrain');
mkdirSync(cache, { recursive: true });
mkdirSync(out, { recursive: true });

const toktx = existsSync('C:/Program Files/KTX-Software/bin/toktx.exe') ? 'C:/Program Files/KTX-Software/bin/toktx.exe' : 'toktx';
const headers = { 'User-Agent': 'aetherfall-texture-tool' };

async function download(url, file) {
  if (existsSync(file)) return;
  const r = await fetch(url, { headers });
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  writeFileSync(file, Buffer.from(await r.arrayBuffer()));
}

const manifest = { source: 'Poly Haven (polyhaven.com), CC0 1.0', res, sets: {} };
for (const id of SETS) {
  const files = await (await fetch(`https://api.polyhaven.com/files/${id}`, { headers })).json();
  const info = await (await fetch(`https://api.polyhaven.com/info/${id}`, { headers })).json();
  const diffUrl = files.Diffuse?.[res]?.jpg?.url;
  const norUrl = files.nor_gl?.[res]?.jpg?.url;
  if (!diffUrl || !norUrl) throw new Error(`${id}: no ${res} maps`);
  const diffJpg = join(cache, `${id}_diff_${res}.jpg`);
  const norJpg = join(cache, `${id}_nor_${res}.jpg`);
  await download(diffUrl, diffJpg);
  await download(norUrl, norJpg);
  // toktx reads PNG; ImageMagick converts (and strips anything odd in the JPEGs).
  const diffPng = join(cache, `${id}_diff.png`);
  const norPng = join(cache, `${id}_nor.png`);
  execFileSync('magick', [diffJpg, '-strip', '-alpha', 'off', diffPng]);
  // Normals at half resolution: terrain detail reads the same, at a quarter of the size.
  execFileSync('magick', [norJpg, '-strip', '-alpha', 'off', '-resize', '50%', norPng]);
  // Colour: ETC1S (small, fine for albedo). Normals: UASTC + zstd (keeps detail).
  execFileSync(toktx, ['--t2', '--encode', 'etc1s', '--clevel', '4', '--qlevel', '200', '--genmipmap', '--assign_oetf', 'srgb', join(out, `${id}_diff.ktx2`), diffPng]);
  execFileSync(toktx, ['--t2', '--encode', 'uastc', '--uastc_quality', '2', '--uastc_rdo_l', '1.0', '--zcmp', '18', '--genmipmap', '--assign_oetf', 'linear', join(out, `${id}_nor.ktx2`), norPng]);
  // Average colour in linear light (the shader divides by it to get pure detail).
  const mean = execFileSync('magick', [diffJpg, '-colorspace', 'RGB', '-resize', '1x1!', '-format', '%[fx:r] %[fx:g] %[fx:b]', 'info:']).toString().trim().split(/\s+/).map(Number);
  manifest.sets[id] = { mean: mean.map((v) => Math.round(v * 1000) / 1000), authors: Object.keys(info.authors ?? {}) };
  console.log(`${id}: mean ${manifest.sets[id].mean.join(', ')} · ${manifest.sets[id].authors.join(', ')}`);
}
writeFileSync(join(out, 'manifest.json'), JSON.stringify(manifest, null, 1));
writeFileSync(
  join(out, 'LICENSE.txt'),
  `Terrain textures from Poly Haven (https://polyhaven.com), released under CC0 1.0 (public domain).\n` +
    Object.entries(manifest.sets).map(([id, s]) => `${id}: https://polyhaven.com/a/${id} (${s.authors.join(', ')})`).join('\n') +
    '\n',
);
console.log('done');
