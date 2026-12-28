/**
 * The realms that are not on the land: Tidefall Deep on the sea bed, Cloudreach Aerie above the
 * clouds and Glimmerdeep under the ground, and the ways to them, which no road can follow. The land
 * is made without knowing of them, so that everything on it stays where it always was.
 */
import * as THREE from 'three';
import type { Route, RoutePoint, Way } from './land';
import { SEA_LEVEL, SKIRT, skirtRise } from './place';
import type { Realm, RealmDef } from './realm';

const far = (x: number, y: number, z: number) => ({ center: new THREE.Vector3(x, y, z), was: new THREE.Vector3(x, y, z) });

export const APART: readonly RealmDef[] = [
  {
    id: 'abyss', name: 'Tidefall Deep', subtitle: 'Realm beneath the Waves', color: 0x19c9c4, css: '#3fd8d2', ...far(1600, -104, 1500), radius: 112, discipline: null, seed: 701,
    place: 'sea', crafts: ['psychic', 'elemental', 'phantom', 'bastion', 'wildcaller'],
  },
  {
    id: 'aerie', name: 'Cloudreach Aerie', subtitle: 'Realm above the Clouds', color: 0xffc4a8, css: '#ffcdb0', ...far(800, 430, -2300), radius: 100, discipline: null, seed: 733,
    place: 'sky', crafts: ['tempo', 'arcane', 'bastion', 'elemental', 'wildcaller'],
  },
  {
    id: 'under', name: 'Glimmerdeep', subtitle: 'Realm under the Roots', color: 0x7ae8b0, css: '#9cf0c0', ...far(-1400, -260, 1500), radius: 108, discipline: null, seed: 769,
    place: 'cave', crafts: ['seismic', 'engineer', 'void', 'arcane', 'phantom'],
  },
];

/** Which realms of the land each has a gate to. */
export const LINKS: Record<string, readonly string[]> = { abyss: ['mirage', 'circuit'], aerie: ['citadel', 'ember'], under: ['shatter', 'forge'] };

/** Metres between two points of a way. */
const STEP = 24;
/** How far over hills and towers one flies. */
const OVER = 34;

/** The way down to the cavern: a shaft from the rocks in the sea, and a tunnel from its foot to each gate. */
export interface Descent {
  x: number;
  z: number;
  /** Heights of the mouth and of the foot. */
  top: number;
  foot: number;
  r: number;
  tunnels: THREE.Vector3[][];
}

/** Where a tunnel meets the wall of the cavern, and how wide it is. */
export const TUNNEL = 6;

export function descent(cave: Realm): Descent {
  const [a, b] = cave.gates;
  const way = a.dir.clone().add(b.dir).normalize();
  const x = cave.center.x + way.x * (cave.radius + 78);
  const z = cave.center.z + way.z * (cave.radius + 78);
  const foot = cave.center.y + 14;
  const tunnels = [a, b].map((g) => {
    const from = g.pos.clone().setY(g.pos.y + 5);
    const at = (d: number, up: number) => from.clone().addScaledVector(g.dir, d).setY(from.y + up);
    // Out through the wall, and round to the shaft.
    const wall = at(34, 2);
    const bend = wall.clone().addScaledVector(g.dir, 20).lerp(new THREE.Vector3(x, foot, z), 0.35).setY((wall.y + foot) / 2 + 1);
    return [at(8, 0), at(20, 0.8), wall, bend, new THREE.Vector3(x, foot, z)];
  });
  return { x, z, top: SEA_LEVEL + 20, foot, r: 8, tunnels };
}

/** The way from a realm apart to one on the land, in points close enough together to be followed. `surface`: the height of land or water. */
export function wayTo(from: Realm, to: Realm, surface: (x: number, z: number) => number): Route {
  const out = from.gateTo(to)!;
  const back = to.gateTo(from)!;
  const points: RoutePoint[] = [];
  const add = (x: number, y: number, z: number, way: Way) => points.push({ x, y, z, way });
  const start = new THREE.Vector3().copy(out.pos);
  add(start.x, start.y + 0.2, start.z, from.def.place === 'cave' ? 'shaft' : from.def.place === 'sea' ? 'dive' : 'air');
  // Out of the realm itself, to where there is open sky.
  if (from.def.place === 'cave') {
    const d = descent(from);
    const tunnel = new THREE.CatmullRomCurve3(d.tunnels[from.gates.indexOf(out)]);
    for (const p of tunnel.getSpacedPoints(Math.ceil(tunnel.getLength() / 14)).slice(0, -1)) add(p.x, p.y - 1.5, p.z, 'shaft');
    for (let y = d.foot; y < d.top + 12; y += 14) add(d.x, y, d.z, 'shaft');
    start.set(d.x, d.top + 26, d.z);
    add(start.x, start.y, start.z, 'air');
  } else if (from.def.place === 'sea') {
    const end = from.radius + SKIRT * 0.8;
    for (let r = from.distToCenter(out.pos) + 14; r < end; r += 14) {
      const x = from.center.x + out.dir.x * r;
      const z = from.center.z + out.dir.z * r;
      const t = (r - from.radius) / (end - from.radius);
      const bed = from.ground(x, z) + skirtRise(Math.max(0, r - from.radius), x, z);
      const y = Math.max(bed + 5, from.center.y + 7 + (SEA_LEVEL + 9 - from.center.y - 7) * Math.max(0, t) ** 1.4);
      add(x, y, z, y > SEA_LEVEL - 1 ? 'air' : 'dive');
      start.set(x, y, z);
    }
  }
  // Over land and sea to the other gate, above whatever lies between, and down to it from outside.
  const end = back.pos.clone();
  const lead = back.pos.clone().addScaledVector(back.dir, 34);
  lead.y = Math.max(end.y + 9, to.height(lead.x, lead.z) + 9);
  const n = Math.max(3, Math.round(Math.hypot(lead.x - start.x, lead.z - start.z) / STEP));
  const xs = Array.from({ length: n + 1 }, (_, i) => ({ x: start.x + ((lead.x - start.x) * i) / n, z: start.z + ((lead.z - start.z) * i) / n }));
  const y = xs.map((p, i) => {
    const t = i / n;
    const line = start.y + (lead.y - start.y) * t + Math.sin(Math.PI * t) * 26;
    let land = -Infinity;
    for (const [dx, dz] of [[0, 0], [12, 0], [-12, 0], [0, 12], [0, -12]]) land = Math.max(land, surface(p.x + dx, p.z + dz));
    return Math.max(line, land + Math.min(OVER, 8 + Math.min(i, n - i) * 9));
  });
  // Climb before the mountain, not at it.
  const steep = STEP * 0.7;
  for (let i = n - 1; i > 0; i--) y[i] = Math.max(y[i], y[i + 1] - steep);
  for (let i = 1; i < n; i++) y[i] = Math.max(y[i], y[i - 1] - steep);
  for (let pass = 0; pass < 2; pass++) for (let i = 1; i < n; i++) y[i] = Math.max(y[i], (y[i - 1] + y[i] * 2 + y[i + 1]) / 4);
  xs.slice(1).forEach((p, i) => add(p.x, y[i + 1], p.z, 'air'));
  add(end.x + back.dir.x * 14, end.y + 4, end.z + back.dir.z * 14, 'air');
  add(end.x, end.y + 0.2, end.z, 'air');
  return { a: from.def.id, b: to.def.id, points };
}

/** What there is to see of them from outside. */
export function farSights(realms: readonly Realm[]): { name: string; look: THREE.Vector3; dist: number; height: number }[] {
  return realms.flatMap((r) => {
    if (r.def.place === 'cave') {
      const { x, z, top } = descent(r);
      return [{ name: `The Maw · the way down to ${r.def.name}`, look: new THREE.Vector3(x, top - 6, z), dist: 82, height: 34 }];
    }
    if (r.def.place === 'sky') return [{ name: `${r.def.name} · seen from below the clouds`, look: r.center.clone().setY(r.center.y - 20), dist: r.radius * 2.3, height: -38 }];
    return [];
  });
}
