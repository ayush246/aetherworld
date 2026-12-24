#!/usr/bin/env node
/**
 * Prepares the Risen (undead) race models for the web.
 *
 * Source: KayKit Character Pack: Skeletons 1.0 by Kay Lousberg (www.kaylousberg.com), CC0 1.0.
 * https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Skeletons-1.0
 *
 * The four skeletons share one rig. Each source file carries the same 95 animations, which are
 * most of its size, so the animations we use are written once (risen-anims.glb) and the bodies
 * are written without any (one file each). The game plays the shared clips on every body.
 *
 *   node tools/models.mjs --src <folder with Skeleton_*.glb>
 */
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { dedup, getBounds, prune, resample, weld } from '@gltf-transform/functions';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []));
const src = args.src;
if (!src) throw new Error('Pass --src <folder containing the KayKit Skeleton_*.glb files>');
const out = join(root, 'public', 'models', 'risen');
mkdirSync(out, { recursive: true });

/** Clips the game plays (see risen.ts). */
const KEEP = new Set([
  'Idle', 'Idle_B', 'Walking_D_Skeletons', 'Walking_A', 'Running_A', 'Interact', 'Cheer', 'Taunt',
  'Sit_Floor_Idle', 'Lie_Idle', 'Hit_A', 'Death_C_Skeletons', 'Skeletons_Awaken_Floor', 'Spellcasting', 'PickUp',
]);
const BODIES = ['Skeleton_Minion', 'Skeleton_Warrior', 'Skeleton_Mage', 'Skeleton_Rogue'];

const io = new NodeIO();
/** Disposing an animation leaves its samplers (and their keyframe data) behind; drop them too. */
const drop = (a) => {
  for (const s of a.listSamplers()) s.dispose();
  for (const c of a.listChannels()) c.dispose();
  a.dispose();
};
const size = (f) => `${(statSync(f).size / 1024).toFixed(0)} KB`;

// Animations: from one body, keep only the clips we use and none of the meshes.
{
  const doc = await io.read(join(src, `${BODIES[0]}.glb`));
  for (const a of doc.getRoot().listAnimations()) if (!KEEP.has(a.getName())) drop(a);
  for (const n of doc.getRoot().listNodes()) if (n.getMesh()) n.setMesh(null).setSkin(null);
  await doc.transform(resample(), prune(), dedup());
  const missing = [...KEEP].filter((k) => !doc.getRoot().listAnimations().some((a) => a.getName() === k));
  if (missing.length) throw new Error(`Missing clips: ${missing.join(', ')}`);
  const file = join(out, 'risen-anims.glb');
  await io.write(file, doc);
  console.log(`risen-anims.glb  ${doc.getRoot().listAnimations().length} clips  ${size(file)}`);
}

// Bodies: meshes, skin and texture, no animations.
for (const name of BODIES) {
  const doc = await io.read(join(src, `${name}.glb`));
  for (const a of doc.getRoot().listAnimations()) drop(a);
  await doc.transform(prune(), dedup(), weld());
  const scene = doc.getRoot().getDefaultScene() ?? doc.getRoot().listScenes()[0];
  const b = getBounds(scene);
  const file = join(out, `${name.replace('Skeleton_', '').toLowerCase()}.glb`);
  await io.write(file, doc);
  console.log(`${name}  height ${(b.max[1] - b.min[1]).toFixed(2)}  ${size(file)}`);
}

writeFileSync(join(out, 'LICENSE.txt'), readFileSync(join(src, 'LICENSE.txt')));
console.log(`Wrote ${out}`);
