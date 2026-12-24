#!/usr/bin/env node
/**
 * Builds public/models/props/props.glb: the props the tribes gather from and build with
 * (trees and stumps, rocks, lumber and stone piles, sacks, crates, tents, tribe flags,
 * watchtowers). Each source model becomes one top-level node named after its file, so the
 * game can find it by name. Run `npm run models:pack` afterwards to compress it.
 *
 * Source: KayKit Medieval Hexagon Pack 1.0 by Kay Lousberg (www.kaylousberg.com), CC0 1.0.
 * https://github.com/KayKit-Game-Assets/KayKit-Medieval-Hexagon-Pack-1.0
 *
 *   node tools/props.mjs --src <folder with the downloaded .gltf/.bin files and hexagons_medieval.png>
 */
import { copyFileSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Document, NodeIO } from '@gltf-transform/core';
import { dedup, mergeDocuments, prune, unpartition, weld } from '@gltf-transform/functions';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const i = process.argv.indexOf('--src');
const src = i > 0 ? process.argv[i + 1] : null;
if (!src) throw new Error('Pass --src <folder with the KayKit .gltf files>');
const out = join(root, 'public', 'models', 'props');
mkdirSync(out, { recursive: true });

const io = new NodeIO();
const target = new Document();
const scene = target.createScene('props');
target.getRoot().setDefaultScene(scene);
const names = readdirSync(src).filter((f) => f.endsWith('.gltf')).sort();
for (const f of names) {
  const name = f.replace('.gltf', '');
  const doc = await io.read(join(src, f));
  const map = mergeDocuments(target, doc);
  const holder = target.createNode(name);
  for (const s of doc.getRoot().listScenes()) {
    const merged = map.get(s);
    for (const n of merged.listChildren()) holder.addChild(n);
    merged.dispose();
  }
  scene.addChild(holder);
}
await target.transform(unpartition(), dedup(), weld(), prune());
const file = join(out, 'props.glb');
await io.write(file, target);
copyFileSync(join(src, 'LICENSE.txt'), join(out, 'LICENSE.txt'));
console.log(`props.glb: ${names.length} props, ${(statSync(file).size / 1024) | 0} KB`);
