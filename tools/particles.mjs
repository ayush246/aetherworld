// `node tools/particles.mjs`: draws the particle sprite sheet with ImageMagick (`magick`) into
// public/textures/particles.png. A 4 × 2 grid of 128 px white sprites whose alpha is the shape:
//   0 soft glow   1 smoke puff   2 smoke puff (another)   3 spark streak
//   4 star flare  5 flame        6 shard                  7 ring
// The order must match SPRITES in src/app/world/engine/drawing/particles.ts.
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'public', 'textures', 'particles.png');
const tmp = join(tmpdir(), `aether-particles-${process.pid}`);
mkdirSync(tmp, { recursive: true });
mkdirSync(dirname(out), { recursive: true });
const S = '128x128';
const im = (...args) => execFileSync('magick', args.flat());
const radial = (pow) => ['(', '-size', S, 'radial-gradient:white-black', '-evaluate', 'pow', String(pow), ')'];
const cell = (i) => join(tmp, `c${i}.png`);

// 0: soft glow (like the old round particle, a touch softer at the rim).
im('-size', S, 'radial-gradient:white-black', '-evaluate', 'pow', '1.7', cell(0));
// 1, 2: smoke: fractal noise in a soft round mask, lumpy edges.
for (const [i, seed] of [[1, 11], [2, 47]]) {
  im('-size', S, '-seed', String(seed), 'plasma:fractal', '-colorspace', 'gray', '-blur', '0x4', '-auto-level',
    radial(1.1), '-compose', 'multiply', '-composite', '-level', '8%,75%', '-blur', '0x1.5', cell(i));
}
// 3: spark: a thin bright streak (the shader turns it along the particle's motion).
im('-size', S, 'xc:black', '-fill', 'white', '-draw', 'ellipse 64,64 60,6 0,360', '-blur', '0x4',
  '(', '-size', S, 'xc:black', '-fill', 'white', '-draw', 'ellipse 64,64 40,2 0,360', '-blur', '0x1.2', ')',
  '-compose', 'screen', '-composite', cell(3));
// 4: star: a four-point flare around a small hot core.
im('-size', S, 'xc:black', '-fill', 'white', '-draw', 'ellipse 64,64 62,2.5 0,360', '-draw', 'ellipse 64,64 2.5,62 0,360', '-blur', '0x2.2',
  radial(6), '-compose', 'screen', '-composite', cell(4));
// 5: flame: a noisy teardrop, rounder at the bottom.
im('-size', S, '-seed', '5', 'plasma:fractal', '-colorspace', 'gray', '-blur', '0x3', '-auto-level',
  '(', '-size', S, 'xc:black', '-fill', 'white', '-draw', 'ellipse 64,80 30,40 0,360', '-draw', 'polygon 40,70 64,6 88,70', '-blur', '0x9', ')',
  '-compose', 'multiply', '-composite', '-level', '5%,60%', cell(5));
// 6: shard: an angular fragment with a lit face and a darker one.
im('-size', S, 'xc:black', '-fill', 'white', '-draw', 'polygon 64,8 104,46 86,116 34,104 24,42',
  '-fill', 'gray70', '-draw', 'polygon 64,8 104,46 70,64', '-blur', '0x0.8', cell(6));
// 7: ring: a soft circle outline (shockwaves, ripples).
im('-size', S, 'xc:black', '-fill', 'none', '-stroke', 'white', '-strokewidth', '9', '-draw', 'circle 64,64 64,16', '-blur', '0x3', cell(7));

// Grid them, then turn brightness into alpha on white.
const sheet = join(tmp, 'sheet.png');
im(
  '(', cell(0), cell(1), cell(2), cell(3), '+append', ')',
  '(', cell(4), cell(5), cell(6), cell(7), '+append', ')',
  '-append', '-colorspace', 'gray', sheet,
);
im(sheet, '-alpha', 'copy', '-channel', 'RGB', '-evaluate', 'set', '100%', '+channel', '+repage', '-depth', '8', '-define', 'png:color-type=6', out);
rmSync(tmp, { recursive: true, force: true });
console.log(`wrote ${out}`);
