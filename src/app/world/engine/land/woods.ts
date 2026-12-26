/**
 * Where the trees of the open country stand. The same every time for the same piece of land, so
 * what is drawn (landscape.ts) and what people walk round (wilds.ts) are the same trees. Pure.
 */
import { smooth } from '../maths';
import { CITY, type Land, type LandRealm, REALM, ROAD, SEA, SIZE, STEP, WATER } from './land';

/** Grid steps along one side of a tile. */
export const TILE = 64;
/** Metres along one side of a tile. */
export const SPAN = TILE * STEP;
/** Metres between the places where a tree may stand. */
const GAP = 13;

export type Wood = 'palm' | 'dead' | 'pine' | 'oak';

export interface Tree {
  kind: Wood;
  x: number;
  z: number;
  h: number;
  size: number;
  tone: number;
  yaw: number;
  /** The realm whose country this is, and how strongly it shows. */
  realm: LandRealm;
  k: number;
  /** Which quarter of the tile it stands in, 0…3. */
  quarter: number;
}

/** Random numbers for laying out the land: the same every time for the same seed. */
export function rng(seed: number): () => number {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

/** The tile a point lies in. */
export const tileOf = (v: number): number => Math.floor((v + SIZE / 2) / SPAN);

export function trees(land: Land, i: number, j: number): Tree[] {
  const rand = rng(i * 131 + j * 7919 + 17);
  const out: Tree[] = [];
  const x0 = i * SPAN - SIZE / 2;
  const z0 = j * SPAN - SIZE / 2;
  for (let v = 0; v < SPAN; v += GAP) {
    for (let u = 0; u < SPAN; u += GAP) {
      const x = x0 + u + rand() * GAP;
      const z = z0 + v + rand() * GAP;
      const pick = rand();
      const size = 0.75 + rand() * 0.75;
      const tone = rand();
      const yaw = rand() * 6.3;
      // Woods and clearings.
      const wood = land.noise(x * 0.0036 + 50, z * 0.0036) * 0.5 + 0.5;
      const { realm, k } = land.influence(x, z);
      const lush = realm.id === 'wild' || realm.id === 'arcane' ? 0.25 : realm.id === 'mirage' || realm.id === 'ember' || realm.id === 'circuit' ? -0.42 : 0;
      if (pick > smooth(0.42, 0.85, wood + lush * k) * 0.8 + 0.02) continue;
      if (land.usedAt(x, z) & (ROAD | CITY | WATER | REALM)) continue;
      const h = land.height(x, z);
      if (h < SEA + 2.4 || h > 118) continue;
      const slope = Math.abs(land.height(x + 5, z) - h) + Math.abs(land.height(x, z + 5) - h);
      if (slope > 4.2) continue;
      const kind = h < SEA + 7 && realm.id !== 'shatter' ? 'palm' : k > 0.25 && (realm.id === 'ember' || realm.id === 'umbra') ? 'dead' : h > 34 || tone > 0.72 ? 'pine' : 'oak';
      out.push({ kind, x, z, h, size, tone, yaw, realm, k, quarter: (u < SPAN / 2 ? 0 : 2) + (v < SPAN / 2 ? 0 : 1) });
    }
  }
  return out;
}
