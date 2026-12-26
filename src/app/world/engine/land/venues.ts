/**
 * The places people go for company, built: market halls, rows of shops, taverns, meeting halls,
 * theatres, arenas and fairs, with their seats, counters and stages, and the paths that lead to
 * them. Where they stand is decided in venue-plan.ts; what goes on in them, in society/outings.ts.
 *
 * Everything is laid out in the venue's own axes: +z is its front, +x its left hand, y up from its
 * level ground.
 */
import * as THREE from 'three';
import { at, Batch, BOX, CYL, GABLE, house, type Kit, type Mats, mats, mtx, pave, shape, type Spot, type SpotKind, type Style, STYLES } from './architecture';
import { smooth, seeded } from '../maths';
import type { Person } from '../people/people';
import { findRoute } from './pathfind';
import type { Realm } from './realm';
import { painted, Sculpt, shining, type V3 } from '../drawing/shape';
import { VENUES, type VenueKind, type VenueSite } from './venue-plan';

/** Where one visitor sits or stands. */
export interface Seat {
  pos: THREE.Vector3;
  look: THREE.Vector3;
  /** Sitting down, rather than on their feet. */
  sit: boolean;
  by: Person | null;
  /** Points to go by on the way in from the door, so that nobody walks through the furniture. */
  via: THREE.Vector3[];
}

/** Where a performer, speaker or fighter takes their place, and the points to go by from the door. */
export interface Mark {
  pos: THREE.Vector3;
  via: THREE.Vector3[];
}

/** Riders on a carousel go round with it. */
export interface Ride {
  /** Where mount `i` is now, and which way it faces. */
  at(i: number, out: THREE.Vector3): number;
  n: number;
}

export class Venue implements VenueSite {
  readonly id: string;
  readonly kind: VenueKind;
  readonly name: string;
  readonly x: number;
  readonly z: number;
  readonly y: number;
  readonly r: number;
  readonly yaw: number;
  /** Where one comes in. */
  readonly door = new THREE.Vector3();
  /** What there is to look at: the stage, the ring, the fire. */
  readonly focus = new THREE.Vector3();
  readonly seats: Seat[] = [];
  /** Where performers, speakers and fighters take their places. */
  readonly marks: Mark[] = [];
  /** Where those who work here stand. */
  readonly posts: Spot[] = [];
  /** Where customers stand. */
  readonly counters: Spot[] = [];
  ride: Ride | null = null;

  constructor(readonly realm: Realm, s: VenueSite) {
    this.id = `${realm.def.id}-${s.kind}`;
    this.kind = s.kind;
    this.name = s.name;
    this.x = s.x;
    this.z = s.z;
    this.y = s.y;
    this.r = s.r;
    this.yaw = s.yaw;
  }

  get label(): string {
    return VENUES[this.kind].label;
  }

  /** A point given in the venue's own axes. */
  point(lx: number, lz: number, up = 0): THREE.Vector3 {
    const [x, z] = at(this.x, this.z, this.yaw, lx, lz);
    return new THREE.Vector3(x, this.y + up, z);
  }

  /** A world point in the venue's own axes. */
  inside(x: number, z: number): [number, number] {
    const [lx, lz] = at(0, 0, -this.yaw, x - this.x, z - this.z);
    return [lx, lz];
  }

  /** A free seat, rather one near the front. */
  free(): Seat | null {
    const open = this.seats.filter((s) => !s.by);
    return open.length ? open[Math.floor(Math.random() ** 1.6 * open.length)] : null;
  }
}

/** What the builders of one venue work with. */
class Plot {
  /** Painted and glowing ornaments. */
  readonly s = new Sculpt();
  readonly l = new Sculpt();
  /** What stands for good. */
  readonly b = new Batch();
  /** `houses`: what can be brought down, and is rebuilt piece by piece. */
  constructor(readonly v: Venue, readonly me: Realm, readonly kit: Kit, readonly houses: Batch, readonly m: Mats, readonly st: Style, readonly rand: () => number) {}

  put(key: string, geo: THREE.BufferGeometry, mat: THREE.Material, p: V3, size: V3, yaw = 0, pitch = 0, roll = 0, shadow = true): void {
    const [x, z] = at(this.v.x, this.v.z, this.v.yaw, p[0], p[2]);
    this.b.put(`v:${key}`, geo, mat, mtx(x, this.v.y + p[1], z, size[0], size[1], size[2], this.v.yaw + yaw, pitch, roll), shadow);
  }
  /** A box standing on `p`. */
  box(key: 'wood' | 'stone' | 'wall' | 'dark' | 'roof' | 'trim', p: V3, size: V3, yaw = 0, pitch = 0, roll = 0): void {
    this.put(`box-${key}`, BOX, this.m[key], p, size, yaw, pitch, roll);
  }
  column(p: V3, r: number, h: number, key: 'wood' | 'stone' = 'stone'): void {
    this.put(`cyl-${key}`, CYL, this.m[key], p, [r, h, r]);
  }
  /** Cloth stretched flat: awnings and canopies. */
  awning(p: V3, w: number, d: number, pitch: number, i: number, yaw = 0): void {
    const n = this.m.canopy.length;
    this.put(`awn${i % n}`, BOX, this.m.canopy[i % n], p, [w, 0.06, d], yaw, pitch);
  }
  solid(lx: number, lz: number, r: number): void {
    const p = this.v.point(lx, lz);
    this.me.obstacles.add(p.x, p.z, r);
  }
  /** Solid along a line. */
  wall(x0: number, z0: number, x1: number, z1: number, r = 0.4): void {
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / (r * 1.5)));
    for (let i = 0; i <= n; i++) this.solid(x0 + ((x1 - x0) * i) / n, z0 + ((z1 - z0) * i) / n, r);
  }
  /** Solid along an arc round (cx, cz); angles from +z toward +x. */
  bend(cx: number, cz: number, r: number, a0: number, a1: number, thick = 0.4): void {
    const n = Math.max(1, Math.ceil(((a1 - a0) * r) / (thick * 1.6)));
    for (let i = 0; i <= n; i++) {
      const a = a0 + ((a1 - a0) * i) / n;
      this.solid(cx + Math.sin(a) * r, cz + Math.cos(a) * r, thick);
    }
  }
  seat(p: V3, look: V3, sit: boolean, via: THREE.Vector3[] = []): void {
    this.v.seats.push({ pos: this.v.point(p[0], p[2], p[1]), look: this.v.point(look[0], look[2], look[1]), sit, by: null, via });
  }
  spot(list: Spot[], kind: SpotKind, x: number, z: number, lx: number, lz: number, doing?: string): void {
    list.push({ kind, pos: this.v.point(x, z), look: this.v.point(lx, lz), worker: null, doing });
  }
  /** A lamp on a post. */
  lamp(x: number, z: number, h = 3): void {
    this.s.rod(0.06, 0.1, h, 0x33291f, [x, h / 2, z], undefined, 7).rod(0.2, 0.05, 0.16, 0x33291f, [x, h - 0.02, z], undefined, 6).rod(0.03, 0.24, 0.16, 0x33291f, [x, h + 0.52, z], undefined, 6);
    this.l.rod(0.17, 0.14, 0.36, this.st.glow, [x, h + 0.25, z], undefined, 6, 1.7);
    this.solid(x, z, 0.22);
  }
  /** A string of little lights that sags between two points. */
  lights(a: V3, b: V3, sag = 0.7): void {
    const q = (t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - Math.sin(t * Math.PI) * sag, a[2] + (b[2] - a[2]) * t];
    this.s.tube([q(0), q(0.25), q(0.5), q(0.75), q(1)], 0.015, 0x2a221c, 3);
    const n = Math.max(3, Math.round(Math.hypot(a[0] - b[0], a[2] - b[2]) / 1.1));
    for (let i = 1; i < n; i++) {
      const p = q(i / n);
      this.l.ball(0.075, i % 3 ? 0xffd890 : this.st.glow, [p[0], p[1] - 0.08, p[2]], [1, 1.25, 1], 1.7, 6);
    }
  }
  banner(p: V3, yaw: number, w = 1, h = 2.4, color: number = this.st.banner): void {
    this.s.cloth(w, h, 0.12, color, p, [0, yaw, 0], 0.92).rod(0.035, 0.035, w + 0.3, 0x33291f, p, [0, yaw, Math.PI / 2], 6);
  }
}

/** A curved block: part of a ring from r0 to r1, `h` high, standing on y 0. Angles from +z toward +x. */
function sector(r0: number, r1: number, h: number, a0: number, a1: number, y = 0): THREE.BufferGeometry {
  const n = Math.max(2, Math.ceil(((a1 - a0) * r1) / 1.1));
  const pos: number[] = [];
  const quad = (a: V3, b: V3, c: V3, d: V3) => pos.push(...a, ...b, ...c, ...a, ...c, ...d);
  const p = (r: number, a: number, up: number): V3 => [Math.sin(a) * r, y + up, Math.cos(a) * r];
  for (let i = 0; i < n; i++) {
    const a = a0 + ((a1 - a0) * i) / n;
    const b = a0 + ((a1 - a0) * (i + 1)) / n;
    quad(p(r0, a, h), p(r1, a, h), p(r1, b, h), p(r0, b, h));
    quad(p(r1, a, 0), p(r1, b, 0), p(r1, b, h), p(r1, a, h));
    quad(p(r0, b, 0), p(r0, a, 0), p(r0, a, h), p(r0, b, h));
  }
  quad(p(r0, a0, 0), p(r1, a0, 0), p(r1, a0, h), p(r0, a0, h));
  quad(p(r1, a1, 0), p(r0, a1, 0), p(r0, a1, h), p(r1, a1, h));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  g.computeVertexNormals();
  return g;
}

/** Things for sale, on a counter `w` wide with its top at `p`. */
function goods(q: Plot, what: number, p: V3, w: number): void {
  const { s, l } = q;
  const [x, y, z] = p;
  const n = Math.max(2, Math.round(w / 0.62));
  for (let i = 0; i < n; i++) {
    const gx = x + (i - (n - 1) / 2) * (w / n);
    const hue = new THREE.Color().setHSL((what * 0.19 + i * 0.13) % 1, 0.5, 0.45);
    switch (what % 5) {
      case 0: // Fruit and bread in baskets.
        s.rod(0.24, 0.18, 0.16, 0x8a6434, [gx, y + 0.08, z], undefined, 9);
        for (let k = 0; k < 5; k++) s.ball(0.085, [0xc23a2a, 0xe0a83a, 0x7aa63a, 0xc88a4a][(i + what) % 4], [gx + Math.cos(k * 1.26) * 0.11, y + 0.2, z + Math.sin(k * 1.26) * 0.11], 1, 1, 6);
        break;
      case 1: // Rolls of cloth.
        for (let k = 0; k < 3; k++) s.rod(0.085, 0.085, 0.62, new THREE.Color().setHSL((i * 0.21 + k * 0.33) % 1, 0.45, 0.42), [gx + (k - 1) * 0.17, y + 0.09 + (k === 1 ? 0.13 : 0), z], [Math.PI / 2, 0, 0], 8);
        break;
      case 2: // Flasks.
        for (let k = 0; k < 3; k++) {
          const c = new THREE.Color().setHSL((i * 0.27 + k * 0.4) % 1, 0.7, 0.5);
          s.ball(0.085, c, [gx + (k - 1) * 0.2, y + 0.09, z + (k % 2) * 0.12], 1, 1.1, 8).rod(0.03, 0.035, 0.12, 0xc8c0b0, [gx + (k - 1) * 0.2, y + 0.21, z + (k % 2) * 0.12], undefined, 6);
          if (k === 1) l.ball(0.05, c, [gx, y + 0.09, z + 0.21], 1, 1.4, 6);
        }
        break;
      case 3: // Blades and shields.
        s.box([0.07, 0.03, 0.72], 0xb4b8c0, [gx, y + 0.03, z]).box([0.24, 0.05, 0.06], 0x8a6a2a, [gx, y + 0.04, z + 0.22]);
        if (i % 2) s.rod(0.24, 0.24, 0.05, hue, [gx + 0.28, y + 0.06, z], undefined, 12).ball(0.07, 0xb4b8c0, [gx + 0.28, y + 0.09, z], 1, 1, 6);
        break;
      default: // Pots.
        s.ball(0.17, hue.lerp(new THREE.Color(0x9a5a3a), 0.6), [gx, y + 0.15, z], [1, 1, 1], 1, 9).rod(0.11, 0.08, 0.09, 0x9a5a3a, [gx, y + 0.33, z], undefined, 9);
    }
  }
}

/** A table with cushions round it. */
function table(q: Plot, x: number, z: number, n: number, via: THREE.Vector3[] = []): void {
  q.s.rod(0.78, 0.78, 0.07, 0x7a5434, [x, 0.44, z], undefined, 16).rod(0.14, 0.24, 0.42, 0x4a3424, [x, 0.21, z], undefined, 8);
  q.solid(x, z, 0.72);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + 0.6;
    const [sx, sz] = [x + Math.sin(a) * 1.28, z + Math.cos(a) * 1.28];
    q.s.rod(0.36, 0.38, 0.12, q.m.canopy[i % q.m.canopy.length].color, [sx, 0.06, sz], undefined, 12);
    q.s.rod(0.075, 0.065, 0.17, 0x9a7a3a, [x + Math.sin(a) * 0.52, 0.56, z + Math.cos(a) * 0.52], undefined, 8);
    q.seat([sx, 0.1, sz], [x, 0.4, z], true, via);
  }
  q.s.rod(0.2, 0.14, 0.05, 0xb8a888, [x, 0.5, z], undefined, 10).ball(0.12, 0xb87838, [x, 0.55, z], [1.2, 0.8, 1], 1, 8);
}

// ------------------------------------------------------------------ the kinds

function market(q: Plot): void {
  const { v, m } = q;
  const roof = shape('roof_gable', GABLE);
  q.put('mroof', roof, m.roof, [0, 3.6, 0], [10.4, 2.7, 16.4], Math.PI / 2);
  for (const z of [-4, 4]) {
    q.box('wood', [0, 3.35, z], [15.2, 0.3, 0.3]);
    for (const x of [-7.2, -3.6, 0, 3.6, 7.2]) {
      q.box('stone', [x, 0, z], [0.62, 0.45, 0.62]);
      q.box('wood', [x, 0.4, z], [0.3, 3.1, 0.3]);
      q.solid(x, z, 0.36);
      if (Math.abs(x) < 7) for (const d of [-1, 1]) q.box('wood', [x + d * 0.42, 2.85, z], [0.14, 0.75, 0.14], 0, 0, d * -0.75);
    }
  }
  for (const x of [-7.2, 0, 7.2]) {
    q.box('wood', [x, 3.4, 0], [0.24, 0.24, 8]);
    q.s.rod(0.012, 0.012, 0.7, 0x2a221c, [x * 0.65, 3, 0], undefined, 4);
    q.l.rod(0.2, 0.15, 0.36, q.st.glow, [x * 0.65, 2.5, 0], undefined, 6, 1.7);
    q.s.rod(0.03, 0.26, 0.14, 0x33291f, [x * 0.65, 2.74, 0], undefined, 6);
  }
  let i = 0;
  for (const side of [1, -1]) {
    for (const x of [-4.7, 0, 4.7]) {
      const z = side * 2;
      q.put('mcount', shape('counter', BOX), m.wood, [x, 0, z], [2.7, 0.95, 0.9], side > 0 ? 0 : Math.PI);
      q.wall(x - 1.1, z, x + 1.1, z, 0.42);
      goods(q, i, [x, 0.95, z], 2.5);
      q.awning([x, 2.35, z + side * 0.1], 2.8, 1.25, side * 0.22, i);
      for (const px of [-1.3, 1.3]) q.s.rod(0.04, 0.04, 2.35, 0x4a3424, [x + px, 1.18, z - side * 0.42], undefined, 6);
      if (i === 1 || i === 3) q.spot(v.posts, 'vendor', x, side * 0.85, x, side * 6);
      q.spot(v.counters, 'stall', x + (i % 2 ? 0.4 : -0.4), side * 3.15, x, z, 'Browsing the market hall');
      i++;
    }
  }
  // Goods still to be unpacked, and a cart.
  for (const [x, z, k] of [[-8.6, 1.6, 0.9], [-8.7, 0.5, 0.75], [8.6, -1.4, 0.9]]) {
    q.put('crate', shape('crate', BOX), m.wood, [x, 0, z], [k, k, k], x * z);
    q.solid(x, z, k * 0.6);
  }
  q.s.box([1.5, 0.12, 2.4], 0x7a5434, [8.4, 0.75, 3.8]).box([0.1, 0.4, 2.4], 0x6a4628, [7.7, 0.98, 3.8]).box([0.1, 0.4, 2.4], 0x6a4628, [9.1, 0.98, 3.8]);
  for (const x of [7.55, 9.25]) q.s.ring(0.5, 0.06, 0x3a2a1e, [x, 0.55, 3.8], [0, Math.PI / 2, 0], 1, 16).rod(0.09, 0.09, 0.14, 0x3a2a1e, [x, 0.55, 3.8], [0, 0, Math.PI / 2], 8).box([0.05, 0.9, 0.07], 0x5a4028, [x, 0.55, 3.8]).box([0.05, 0.07, 0.9], 0x5a4028, [x, 0.55, 3.8]);
  for (let k = 0; k < 4; k++) q.s.ball(0.34, 0xc8b080, [8.4 + ((k % 2) - 0.5) * 0.7, 1.08, 3.2 + k * 0.4], [1, 0.8, 1], 1, 9);
  q.wall(8.4, 2.9, 8.4, 4.7, 0.85);
  v.door.copy(v.point(0, 8.6));
  v.focus.copy(v.point(0, 0, 1.2));
}

const WARES: [number, V3][] = [[3, [0, 0, 0]], [0, [0, 0, 0]], [2, [0, 0, 0]]];

function shops(q: Plot): void {
  const { v, s, l } = q;
  // (Nobody lives over these shops: they are no use as homes.)
  const kit: Kit = { ...q.kit, rand: q.rand, home: () => undefined };
  WARES.forEach(([ware], i) => {
    const x = (i - 1) * 6.1;
    const back = i === 1 ? -4.4 : -3.6;
    const p = v.point(x, back);
    const h = [3.3, 4.3, 3.6][i];
    house(kit, q.houses, q.m, q.st, p.x, p.z, v.yaw, 5, 4.6, h);
    const front = back + 2.35;
    q.awning([x, 2.45, front + 0.75], 4.9, 1.7, 0.24, i);
    for (const px of [-2.3, 2.3]) {
      s.rod(0.045, 0.05, 2.3, 0x4a3424, [x + px, 1.15, front + 1.5], undefined, 6);
      q.solid(x + px, front + 1.5, 0.15);
    }
    q.box('wood', [x + 1.45, 0, front + 0.85], [1.55, 0.85, 0.7]);
    q.wall(x + 1, front + 0.85, x + 1.9, front + 0.85, 0.36);
    goods(q, ware, [x + 1.45, 0.85, front + 0.85], 1.45);
    // What they sell, over the door.
    const y = 3.05;
    const sz = front + 1.95;
    s.box([0.07, 0.07, 1.9], 0x33291f, [x - 2.1, y + 0.5, front + 1]).rod(0.42, 0.42, 0.07, 0xd8c8a0, [x - 2.1, y - 0.05, sz - 0.45], [0, 0, Math.PI / 2], 18).ring(0.42, 0.045, 0x5a4028, [x - 2.1, y - 0.05, sz - 0.45], [0, Math.PI / 2, 0], 1, 20);
    for (const side of [-0.06, 0.06]) {
      const c: V3 = [x - 2.1 + side, y - 0.05, sz - 0.45];
      if (ware === 3) s.box([0.04, 0.5, 0.07], 0x4a5058, c, [0.7, 0, 0]).box([0.05, 0.06, 0.24], 0x8a6a2a, [c[0], c[1] - 0.1, c[2] - 0.09], [0.7, 0, 0]);
      else if (ware === 0) s.ball(0.17, 0xb8742e, c, [0.3, 0.7, 1.2], 1, 8);
      else l.gem(0.18, q.st.glow, c, [0.3, 1.2, 0.8], undefined, 1.3);
    }
    if (i < 2) q.spot(v.posts, 'vendor', x - 1.25, front + 1.15, x - 1.25, front + 8);
    q.spot(v.counters, 'stall', x + 1.3, front + 2.1, x + 1.45, front + 0.8, ['Trying a blade for size', 'Buying bread', 'Looking over the curios'][i]);
    q.spot(v.counters, 'stall', x + 0.1, front + 2.3, x + 1.45, front + 0.8, ['Asking after a shield', 'Smelling the fruit', 'Haggling over a flask'][i]);
  });
  // Somewhere to sit with the shopping.
  for (const x of [-3, 3]) {
    q.box('wood', [x, 0.36, 4.6], [2.2, 0.09, 0.6]);
    for (const d of [-0.85, 0.85]) q.box('stone', [x + d, 0, 4.6], [0.24, 0.37, 0.5]);
    q.wall(x - 0.8, 4.6, x + 0.8, 4.6, 0.3);
    q.spot(v.counters, 'bench', x, 5.35, x, 9, 'Resting from the shopping');
  }
  s.rod(0.8, 0.62, 0.55, 0x7a7068, [0, 0.27, 4.6], undefined, 10).ball(0.62, 0x4a7a3a, [0, 0.72, 4.6], [1, 0.7, 1], 1, 9);
  for (let k = 0; k < 7; k++) s.ball(0.1, k % 2 ? 0xe87a9a : 0xf0c850, [Math.cos(k * 0.9) * 0.45, 0.98 + (k % 3) * 0.08, 4.6 + Math.sin(k * 0.9) * 0.45], 1, 1, 6);
  q.solid(0, 4.6, 0.8);
  for (const x of [-8.2, 8.2]) q.lamp(x, 1.8);
  q.lights([-8.2, 3.1, 1.8], [0, 4.2, -0.6], 0.9);
  q.lights([0, 4.2, -0.6], [8.2, 3.1, 1.8], 0.9);
  v.door.copy(v.point(0, 7.8));
  v.focus.copy(v.point(0, 0, 1.4));
}

function tavern(q: Plot): void {
  const { v, s, l } = q;
  const kit: Kit = { ...q.kit, rand: q.rand, home: () => undefined };
  const p = v.point(0, -4.2);
  house(kit, q.houses, q.m, q.st, p.x, p.z, v.yaw, 8, 5.4, 4.7);
  const front = -1.5;
  // The sign: a tankard.
  s.box([0.09, 0.09, 1.3], 0x33291f, [-1.7, 3.5, front + 0.6]).box([0.08, 0.95, 0.95], 0x7a5434, [-1.7, 2.85, front + 0.75]);
  for (const x of [-1.77, -1.63]) {
    l.box([0.03, 0.42, 0.34], 0xffc860, [x, 2.8, front + 0.8], undefined, 1.2);
    s.box([0.035, 0.12, 0.42], 0xf4ecd8, [x, 3.06, front + 0.8]).ring(0.14, 0.03, 0xd8b050, [x, 2.8, front + 0.53], [0, Math.PI / 2, 0], 1, 12);
  }
  // The bar, in the open under an awning.
  q.box('wood', [5.4, 0, 1.6], [3.4, 1.05, 0.7]);
  q.box('stone', [5.4, 1.03, 1.6], [3.6, 0.08, 0.85]);
  q.wall(3.9, 1.6, 6.9, 1.6, 0.42);
  q.awning([5.4, 2.55, 1.2], 4.2, 2.6, 0.14, 0);
  for (const [x, z] of [[3.45, 2.35], [7.35, 2.35], [7.35, 0.05]]) {
    s.rod(0.05, 0.06, 2.45, 0x4a3424, [x, 1.22, z], undefined, 6);
    q.solid(x, z, 0.15);
  }
  for (let i = 0; i < 5; i++) s.rod(0.075, 0.065, 0.18, i % 2 ? 0x9a7a3a : 0xb8b0a0, [4.1 + i * 0.62, 1.2, 1.5 + (i % 2) * 0.2], undefined, 8);
  for (const [x, y] of [[7.6, 0.42], [7.6, 1.18]] as const) s.rod(0.4, 0.4, 0.95, 0x6a4628, [x + (y > 1 ? 0 : 0), y, -1.2 + (y > 1 ? 0 : 0)], [Math.PI / 2, 0, 0], 14).ring(0.405, 0.03, 0x33363c, [x, y, -0.95], undefined, 1, 16).ring(0.405, 0.03, 0x33363c, [x, y, -1.45], undefined, 1, 16);
  q.solid(7.6, -1.2, 0.6);
  q.spot(v.posts, 'vendor', 5.2, 0.75, 5.2, 8);
  q.spot(v.counters, 'stall', 4.6, 2.55, 4.6, 1.6, 'Ordering at the bar');
  q.spot(v.counters, 'stall', 6.2, 2.55, 6.2, 1.6, 'Trading gossip at the bar');
  table(q, -4.6, 4.3, 4);
  table(q, -0.6, 5.6, 4);
  table(q, 3.6, 5.7, 4);
  // Where the musicians play.
  s.rod(1.25, 1.35, 0.26, 0x6a4a30, [-5.2, 0.13, 0.7], undefined, 18);
  v.marks.push({ pos: v.point(-5.2, 0.7, 0.26), via: [] });
  deck(q, 1.4, -5.2, 0.7, (x, z) => (Math.hypot(x + 5.2, z - 0.7) < 1.28 ? 0.26 : null));
  for (const [x, z] of [[-7.6, 2.4], [-3, 8.1], [3, 8.3], [7.4, 4.6]]) q.lamp(x, z, 3.2);
  q.lights([-7.6, 3.4, 2.4], [-3, 3.4, 8.1]);
  q.lights([-3, 3.4, 8.1], [3, 3.4, 8.3]);
  q.lights([3, 3.4, 8.3], [7.4, 3.4, 4.6]);
  q.lights([7.4, 3.4, 4.6], [3.9, 4.3, front], 0.9);
  q.lights([-7.6, 3.4, 2.4], [-3.9, 4.3, front], 0.9);
  v.door.copy(v.point(0, 8));
  v.focus.copy(v.point(-5.2, 0.7, 1.4));
}

/** Tell the realm of a floor above the ground: a stage, steps, tiers. `top` works in the venue's axes, from its ground. */
function deck(q: Plot, r: number, cx: number, cz: number, top: (x: number, z: number) => number | null): void {
  const { v, me } = q;
  const c = v.point(cx, cz);
  me.decks.push({
    x: c.x, z: c.z, r,
    top: (x, z) => {
      const [lx, lz] = v.inside(x, z);
      const y = top(lx, lz);
      return y === null ? null : v.y + y;
    },
  });
}

function hall(q: Plot): void {
  const { v, s, l, m } = q;
  q.put('hstep', CYL_WIDE, m.stone, [0, -0.3, 0], [7.5, 0.5, 7.5]);
  q.put('hstep', CYL_WIDE, m.stone, [0, -0.3, 0], [6.8, 0.7, 6.8]);
  deck(q, 7.6, 0, 0, (x, z) => {
    const d = Math.hypot(x, z);
    return d < 6.8 ? 0.4 : d < 7.5 ? 0.2 : null;
  });
  const n = 10;
  for (let i = 0; i < n; i++) {
    const a = ((i + 0.5) / n) * Math.PI * 2;
    const [x, z] = [Math.sin(a) * 6, Math.cos(a) * 6];
    q.box('stone', [x, 0.4, z], [1, 0.3, 1], a);
    q.column([x, 0.6, z], 0.36, 4.2);
    q.box('stone', [x, 4.7, z], [0.95, 0.3, 0.95], a);
    q.solid(x, z, 0.52);
    if (i !== 0 && i !== n - 1) {
      const b = (i / n) * Math.PI * 2;
      q.banner([Math.sin(b) * 5.9, 4.7, Math.cos(b) * 5.9], b, 1.1, 2.1);
    }
  }
  q.put('hring', CYL_WIDE, m.stone, [0, 5, 0], [6.7, 0.55, 6.7]);
  q.put('hrim', CYL_WIDE, m.trim, [0, 5.5, 0], [6.85, 0.14, 6.85]);
  q.put('hcap', shape('roof_dome', new THREE.SphereGeometry(0.5, 20, 9, 0, Math.PI * 2, 0, Math.PI / 2)), m.towerRoof, [0, 5.6, 0], [12.4, 6.8, 12.4]);
  s.rod(0.05, 0.16, 1.4, 0xc89a3a, [0, 9.5, 0], undefined, 8);
  l.ball(0.26, q.st.glow, [0, 10.3, 0], 1, 1.6, 10);
  // The world, hung over a brazier in the middle.
  s.rod(1.1, 1.25, 0.35, 0x5a565c, [0, 0.55, 0], undefined, 14).ring(1, 0.05, 0xc89a3a, [0, 2.4, 0], [1.1, 0.3, 0], 1, 30).ring(1.12, 0.05, 0xc89a3a, [0, 2.4, 0], [0.2, 0, 0.5], 1, 30);
  l.ball(0.62, q.st.glow, [0, 2.4, 0], 1, 0.9, 16);
  q.solid(0, 0, 1.25);
  v.marks.push({ pos: v.point(0, 1.9, 0.4), via: [v.point(0, 6.2, 0.4)] });
  // Cushioned seats in a half ring before the speaker.
  for (const [r, k] of [[4.6, 9]] as const) {
    for (let i = 0; i < k; i++) {
      const a = (i / (k - 1) - 0.5) * 2.5;
      if (Math.abs(a) < 0.18) continue;
      const [x, z] = [Math.sin(a) * r, Math.cos(a) * r];
      s.rod(0.38, 0.4, 0.14, m.canopy[i % m.canopy.length].color, [x, 0.47, z], undefined, 12);
      q.seat([x, 0.5, z], [0, 1.4, 1.6], true, [v.point(0, 6.2, 0.4)]);
    }
  }
  // Notices, either side of the steps.
  for (const x of [-7, 7]) {
    const z = 5.6;
    q.box('wood', [x, 1, z], [1.9, 1.3, 0.12], x > 0 ? -0.4 : 0.4);
    for (const d of [-0.85, 0.85]) s.rod(0.06, 0.07, 2.4, 0x4a3424, [x + d * 0.92, 1.2, z + (x > 0 ? 1 : -1) * d * 0.39], undefined, 6);
    for (let i = 0; i < 5; i++) {
      const u = (i % 3) * 0.5 - 0.5;
      const yaw = x > 0 ? -0.4 : 0.4;
      s.box([0.36, 0.42, 0.02], [0xe8dcc0, 0xd8c8a0, 0xf0e8d0][i % 3], [x + Math.cos(yaw) * u + Math.sin(yaw) * 0.08, i > 2 ? 1.95 : 1.42, z - Math.sin(yaw) * u + Math.cos(yaw) * 0.08], [0, yaw, (i - 2) * 0.05]);
    }
    q.wall(x - 0.7, z, x + 0.7, z, 0.25);
    q.spot(v.counters, 'work', x * 0.96, z + 1.15, x, z, 'Reading the notices');
  }
  for (const [x, z] of [[-3.2, 8.6], [3.2, 8.6]]) q.lamp(x, z, 3.2);
  v.door.copy(v.point(0, 8.6));
  v.focus.copy(v.point(0, 0, 2));
}

const CYL_WIDE = new THREE.CylinderGeometry(1, 1, 1, 40).translate(0, 0.5, 0);

/** Tiers of seats round (0, cz): how high the floor is at a distance from there. */
const TIER = 0.42;

function theatre(q: Plot): void {
  const { v, s, l, m } = q;
  const cz = -5;
  const [r0, wide, tiers, half] = [6.6, 1.5, 5, 1.08];
  // The stage.
  q.box('wood', [0, 0, -8], [11, 0.9, 5.6]);
  q.box('stone', [0, 0, -5.12], [11.3, 0.96, 0.24]);
  q.wall(-5.4, -5.3, 5.4, -5.3, 0.3);
  for (const x of [-1, 1]) {
    for (let k = 0; k < 3; k++) q.box('stone', [x * (6.6 - k * 0.4), 0, -7.4], [0.8 + k * 0.05, 0.3 * (k + 1) - 0.02, 1.7]);
    q.wall(x * 5.6, -5.3, x * 5.6, -6.2, 0.25);
    q.wall(x * 5.6, -8.6, x * 5.6, -10.6, 0.25);
    // Towers either side, with curtains drawn back between them.
    q.box('wall', [x * 6.3, 0, -10.2], [1.5, 6.6, 1.5]);
    q.put('tcap', shape('roof_pyramid', new THREE.ConeGeometry(Math.SQRT1_2, 1, 4).rotateY(Math.PI / 4).translate(0, 0.5, 0)), m.towerRoof, [x * 6.3, 6.6, -10.2], [2, 1.7, 2]);
    q.solid(x * 6.3, -10.2, 0.95);
    for (let k = 0; k < 3; k++) s.cloth(1.05, 4.3, 0.16 + k * 0.05, k % 2 ? 0x8a1c2c : 0xa42436, [x * (5 - k * 0.55), 5.3, -8.8 + k * 0.05], [0, x * 0.25, 0], 0.75);
    s.box([0.1, 5.2, 0.1], 0x4a3424, [x * 5.2, 3.2, -5.6]);
    q.banner([x * 6.3, 6.1, -9.38], 0, 1, 3);
    q.solid(x * 5.2, -5.6, 0.15);
  }
  q.box('wall', [0, 0, -10.8], [11.4, 5.9, 0.4]);
  q.wall(-5.6, -10.8, 5.6, -10.8, 0.35);
  q.awning([0, 6, -8.3], 12, 5.4, 0.16, 0);
  s.box([11.6, 0.22, 0.22], 0x4a3424, [0, 5.75, -5.6]).cloth(11, 0.75, 0.1, 0xa42436, [0, 5.7, -5.5], undefined, 1);
  for (let i = 0; i < 9; i++) s.rod(0, 0.09, 0.2, 0xd8b050, [(i - 4) * 1.3, 4.93, -5.42], [Math.PI, 0, 0], 6);
  // The scenery: hills under a moon.
  s.box([10.4, 4.2, 0.06], 0x1c2c52, [0, 3, -10.52]);
  for (const [x, y, r, c] of [[-3.4, 0.7, 2.2, 0x2c4a5c], [1, 0.4, 2.7, 0x26405a], [4, 0.8, 1.9, 0x34586a]] as const) s.add(new THREE.CircleGeometry(r, 20, 0, Math.PI), c, [x, y + 0.25, -10.46 + r * 0.01], undefined, [1.3, 1, 1]);
  l.add(new THREE.CircleGeometry(0.62, 24), 0xfff0c8, [2.6, 4.2, -10.42], undefined, 1, 1.5);
  for (let i = 0; i < 12; i++) l.gem(0.05, 0xdfeaff, [((i * 2.7) % 9) - 4.5, 3.3 + ((i * 1.3) % 1.6), -10.44], 1, undefined, 1.6);
  for (let i = 0; i < 9; i++) {
    const x = (i - 4) * 1.2;
    s.box([0.3, 0.1, 0.14], 0x33291f, [x, 0.97, -5.2]);
    l.ball(0.07, 0xffdc98, [x, 1.04, -5.3], [1, 0.7, 0.7], 2, 6);
  }
  for (const x of [-2.6, 0, 2.6]) v.marks.push({ pos: v.point(x, -7.4 + Math.abs(x) * 0.12, 0.9), via: [v.point(8.3, -7.4), v.point(5.1, -7.4, 0.9)] });
  // Tiers of seats before it, and steps up through the middle of them.
  for (let i = 0; i < tiers; i++) {
    const r = r0 + i * wide;
    q.put(`tier${i}`, sector(r, r + wide + (i < tiers - 1 ? 0.02 : 0), TIER * (i + 1) + 0.2, -half, half, -0.2), m.stone, [0, 0, cz], [1, 1, 1]);
    q.box('stone', [0, TIER * i, cz + r - 0.24], [1.5, TIER / 2, 0.5]);
    const n = Math.floor((half * 2 * (r + 0.8)) / 1.45);
    for (let k = 0; k < n && i < 4; k++) {
      const a = ((k + 0.5) / n - 0.5) * 2 * (half - 0.05);
      const x = Math.sin(a) * (r + 0.85);
      if (Math.abs(x) < 1.1) continue;
      const side = Math.sign(x);
      const via = [v.point(side * 7.4, cz + 1.2), v.point(Math.sin(a * 0.9) * (r0 - 0.7), cz + Math.cos(a * 0.9) * (r0 - 0.7))];
      s.box([0.8, 0.07, 0.6], m.canopy[(k + i) % m.canopy.length].color, [x, TIER * (i + 1) + 0.03, cz + Math.cos(a) * (r + 0.85)], [0, a, 0]);
      q.seat([x, TIER * (i + 1) + 0.05, cz + Math.cos(a) * (r + 0.85)], [0, 1.6, -7.4], true, via);
    }
  }
  const out = r0 + tiers * wide;
  const high = TIER * tiers;
  q.put('tback', sector(out, out + 0.45, high + 1.1, -half, half, -0.2), m.wall, [0, 0, cz], [1, 1, 1]);
  q.put('tcope', sector(out - 0.06, out + 0.51, 0.14, -half, half, high + 0.9), m.trim, [0, 0, cz], [1, 1, 1]);
  q.bend(0, cz, out + 0.22, -half, half, 0.4);
  for (const x of [-1, 1]) {
    const [sx, sz] = [Math.sin(half) * x, Math.cos(half)];
    q.wall(sx * (r0 + 2.2), cz + sz * (r0 + 2.2), sx * out, cz + sz * out, 0.35);
    const g = x > 0 ? [half, half + 0.035] : [-half - 0.035, -half];
    q.put('tend' + x, sector(r0 + 1.4, out + 0.45, high + 1.1, g[0], g[1], -0.2), m.wall, [0, 0, cz], [1, 1, 1]);
    q.lamp(x * 8.8, cz - 0.6, 3.2);
  }
  for (let i = 0; i < 5; i++) {
    const a = (i / 4 - 0.5) * 2 * (half - 0.08);
    const [x, z] = [Math.sin(a) * (out + 0.22), cz + Math.cos(a) * (out + 0.22)];
    q.column([x, 0, z], 0.36, high + 2);
    l.ball(0.24, q.st.glow, [x, high + 2.25, z], 1, 1.6, 10);
  }
  deck(q, 16, 0, cz, (x, z) => {
    if (Math.abs(x) < 5.5 && z > -10.8 && z < -5.1) return 0.9;
    if (Math.abs(x) < 7 && z > -8.25 && z < -6.55 && Math.abs(x) >= 5.5) return 0.9 * (1 - (Math.abs(x) - 5.5) / 1.6);
    const d = Math.hypot(x, z - cz);
    const a = Math.abs(Math.atan2(x, z - cz));
    if (d < r0 - 0.5 || d > out || a > half) return null;
    const i = Math.min(tiers - 1, Math.floor((d - r0) / wide));
    if (Math.abs(x) < 0.75 && i < tiers - 1 && d > r0 + (i + 1) * wide - 0.5) return TIER * (i + 1.5);
    return d < r0 ? (Math.abs(x) < 0.75 ? TIER / 2 : null) : TIER * (i + 1);
  });
  v.door.copy(v.point(10.6, cz - 1.4));
  v.focus.copy(v.point(0, -7.6, 1.8));
}

/** The fighting ring's radius. */
export const RING = 8;

function arena(q: Plot): void {
  const { v, s, l, m, me } = q;
  const gate = 0.2;
  const [r0, wide, tiers] = [10.2, 1.5, 4];
  const out = r0 + tiers * wide;
  const high = TIER * tiers;
  const sand = new THREE.MeshStandardMaterial({ color: new THREE.Color(0xb89a6a).lerp(me.groundColor(), 0.35), roughness: 1 });
  me.lay(v, 0, RING + 0.4, sand, 0.05);
  // From the front gate to the back one, outside the walls.
  const round = (side: number) => [0.35, 0.9, 1.57, 2.25, 2.8].map((a) => v.point(Math.sin(a) * side * (out + 2), Math.cos(a) * (out + 2)));
  const halves: [number, number][] = [[gate, Math.PI - gate], [Math.PI + gate, Math.PI * 2 - gate]];
  halves.forEach(([a, b], h) => {
    q.put(`awall${h}`, sector(RING + 0.35, RING + 0.75, 1.25, a, b, -0.2), m.wall, [0, 0, 0], [1, 1, 1]);
    q.put(`acope${h}`, sector(RING + 0.29, RING + 0.81, 0.12, a, b, 1.05), m.trim, [0, 0, 0], [1, 1, 1]);
    q.bend(0, 0, RING + 0.55, a, b, 0.32);
    for (let i = 0; i < tiers; i++) {
      const r = r0 + i * wide;
      q.put(`atier${h}${i}`, sector(r, r + wide, TIER * (i + 1) + 0.2, a, b, -0.2), m.stone, [0, 0, 0], [1, 1, 1]);
      const n = Math.floor(((b - a) * (r + 0.8)) / 1.75);
      for (let k = 0; k < n && i < 3; k++) {
        const t = a + ((k + 0.5) / n) * (b - a);
        // In by the nearer gate, then round between the ring and the seats.
        const from = t < Math.PI / 2 || t > Math.PI * 1.5 ? (t > Math.PI ? Math.PI * 2 : 0) : Math.PI;
        const via = [...(from === Math.PI ? round(t > Math.PI ? -1 : 1) : []), v.point(0, from === Math.PI ? -out - 1 : out + 1), v.point(0, (from === Math.PI ? -1 : 1) * (r0 - 0.6))];
        const turns = Math.ceil(Math.abs(t - from) / 0.5);
        for (let j = 1; j <= turns; j++) {
          const w = from + ((t - from) * j) / turns;
          via.push(v.point(Math.sin(w) * (r0 - 0.6), Math.cos(w) * (r0 - 0.6)));
        }
        const [x, z] = [Math.sin(t) * (r + 0.85), Math.cos(t) * (r + 0.85)];
        s.box([0.8, 0.07, 0.6], m.canopy[(k + i) % m.canopy.length].color, [x, TIER * (i + 1) + 0.03, z], [0, t, 0]);
        q.seat([x, TIER * (i + 1) + 0.05, z], [0, 1, 0], true, via);
      }
    }
    q.put(`aout${h}`, sector(out, out + 0.5, high + 1.5, a, b, -0.2), m.wall, [0, 0, 0], [1, 1, 1]);
    q.put(`atop${h}`, sector(out - 0.07, out + 0.57, 0.16, a, b, high + 1.3), m.trim, [0, 0, 0], [1, 1, 1]);
    q.bend(0, 0, out + 0.25, a, b, 0.42);
    // The walls of the ways in.
    for (const t of [a, b]) {
      const w = t === a ? 0.035 : -0.035;
      q.put(`aside${h}${t === a}`, sector(r0 + 0.9, out + 0.5, high + 1.1, Math.min(t, t + w), Math.max(t, t + w), -0.2), m.wall, [0, 0, 0], [1, 1, 1]);
      q.wall(Math.sin(t) * (r0 + 1), Math.cos(t) * (r0 + 1), Math.sin(t) * out, Math.cos(t) * out, 0.35);
      const [x, z] = [Math.sin(t) * (out + 0.4), Math.cos(t) * (out + 0.4)];
      q.column([x, 0, z], 0.55, high + 3.4);
      s.rod(0.62, 0.3, 0.45, 0x3a332e, [x, high + 3.6, z], undefined, 10);
      l.rod(0, 0.4, 0.85, 0xffa040, [x, high + 4.2, z], undefined, 8, 2);
      me.emitters.push({ pos: v.point(x, z, high + 4.4), kind: 'ember', rate: 1.2 });
      q.solid(x, z, 0.65);
    }
    for (let k = 1; k < 5; k++) {
      const t = a + (k / 5) * (b - a);
      const [x, z] = [Math.sin(t) * (out + 0.3), Math.cos(t) * (out + 0.3)];
      q.column([x, 0, z], 0.4, high + 2.6);
      s.rod(0.05, 0.06, 2.6, 0x33291f, [x, high + 3.8, z], undefined, 6);
      q.banner([x + Math.sin(t) * 0.12, high + 4.9, z + Math.cos(t) * 0.12], t + Math.PI, 1.1, 2, k % 2 ? q.st.banner : 0xe8e0c8);
      q.solid(x, z, 0.5);
    }
  });
  for (const z of [-1, 1]) {
    // A beam over each gate, with a shield.
    q.box('stone', [0, high + 2.7, z * (out + 0.35)], [7.4, 0.6, 0.8]);
    s.rod(0.8, 0.8, 0.16, q.st.banner, [0, high + 3, z * (out + 0.8)], [Math.PI / 2, 0, 0], 20).ring(0.8, 0.08, 0xc89a3a, [0, high + 3, z * (out + 0.88)], undefined, 1, 24);
    v.marks.push({ pos: v.point(0, z * 4.5), via: [...(z < 0 ? round(1) : []), v.point(0, z * (out + 1)), v.point(0, z * (r0 - 0.6))] });
  }
  l.ring(RING - 0.5, 0.05, q.st.glow, [0, 0.09, 0], [Math.PI / 2, 0, 0], 1.2, 72).ring(2, 0.04, q.st.glow, [0, 0.09, 0], [Math.PI / 2, 0, 0], 1.2, 36);
  deck(q, out + 0.1, 0, 0, (x, z) => {
    const d = Math.hypot(x, z);
    if (d < r0 || d > out) return null;
    const a = Math.abs(Math.atan2(x, z));
    if (a < gate || a > Math.PI - gate) return null;
    return TIER * (Math.min(tiers - 1, Math.floor((d - r0) / wide)) + 1);
  });
  v.door.copy(v.point(0, out + 1));
  v.focus.copy(v.point(0, 0, 1));
}

function fair(q: Plot): void {
  const { v, s, l, m, me } = q;
  // The carousel.
  const [cx, cz, R] = [0, -2.4, 3.9];
  s.rod(R + 0.35, R + 0.5, 0.34, 0x6a4a30, [cx, 0.13, cz], undefined, 32).ring(R + 0.36, 0.07, 0xc89a3a, [cx, 0.3, cz], [Math.PI / 2, 0, 0], 1, 48);
  const [ts, tl] = [new Sculpt(), new Sculpt()];
  ts.rod(0.55, 0.65, 3.6, 0xd8c8a8, [0, 2.1, 0], undefined, 14).ring(0.62, 0.06, 0xc89a3a, [0, 1, 0], [Math.PI / 2, 0, 0], 1, 20).ring(0.6, 0.06, 0xc89a3a, [0, 3.2, 0], [Math.PI / 2, 0, 0], 1, 20);
  const wedge = 16;
  for (let i = 0; i < wedge; i++) {
    ts.add(new THREE.ConeGeometry(R + 0.4, 1.5, 3, 1, true, (i / wedge) * Math.PI * 2, (Math.PI * 2) / wedge), i % 2 ? 0xf0e6cc : m.canopy[0].color, [0, 4.6, 0]);
    const a = ((i + 0.5) / wedge) * Math.PI * 2;
    ts.cloth(1.55, 0.42, 0.04, i % 2 ? m.canopy[0].color : 0xf0e6cc, [Math.sin(a) * (R + 0.32), 3.9, Math.cos(a) * (R + 0.32)], [0, a, 0], 1);
    tl.ball(0.075, i % 2 ? 0xffd890 : q.st.glow, [Math.sin(a) * (R + 0.4), 3.93, Math.cos(a) * (R + 0.4)], 1, 1.9, 6);
  }
  tl.ball(0.22, q.st.glow, [0, 5.5, 0], 1, 1.7, 10);
  const N = 8;
  const at0 = R - 0.95;
  const top = new THREE.Group();
  top.position.copy(v.point(cx, cz, 0.3));
  top.rotation.y = v.yaw;
  const mounts: THREE.Mesh[] = [];
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    ts.rod(0.035, 0.035, 3.5, 0xc89a3a, [Math.sin(a) * at0, 2, Math.cos(a) * at0], undefined, 6);
    // A horse, a stag or a little dragon, nose the way it goes round.
    const h = new Sculpt();
    const coat = [0xe8e0d0, 0x7a4a2a, 0x3a5a8a, 0xb84a3a][i % 4];
    h.ball(0.36, coat, [0, 0.95, 0], [0.75, 0.82, 1.55], 1, 12).rod(0.13, 0.2, 0.62, coat, [0, 1.3, 0.5], [0.55, 0, 0], 8).ball(0.16, coat, [0, 1.58, 0.75], [0.8, 0.85, 1.5], 1, 9).box([0.34, 0.08, 0.5], 0x8a1c2c, [0, 1.25, -0.05]);
    for (const x of [-0.17, 0.17]) for (const z of [-0.36, 0.38]) h.rod(0.07, 0.05, 0.62, coat, [x, 0.52, z + (z > 0 ? 0.12 : -0.1)], [z > 0 ? -0.5 : 0.45, 0, 0], 6);
    if (i % 4 === 1) for (const x of [-1, 1]) h.tube([[x * 0.06, 1.68, 0.66], [x * 0.24, 1.98, 0.6], [x * 0.2, 2.2, 0.7]], 0.025, 0xd8c8a0, 5);
    else if (i % 4 === 3) for (const x of [-1, 1]) h.add(new THREE.SphereGeometry(0.4, 8, 5), 0xd87a3a, [x * 0.42, 1.35, -0.1], [0.3, 0, x * 0.6], [1, 0.08, 0.7]);
    else h.box([0.05, 0.5, 0.2], 0x3a2a1e, [0, 1.45, 0.36], [0.55, 0, 0]);
    h.tube([[0, 1.05, -0.52], [0, 1, -0.75], [0, 0.68, -0.85]], 0.05, 0x3a2a1e, 5);
    const mesh = painted(h.build());
    mesh.position.set(Math.sin(a) * at0, 0, Math.cos(a) * at0);
    mesh.rotation.y = a + Math.PI / 2;
    mounts.push(mesh);
    top.add(mesh);
  }
  top.add(painted(ts.build()), shining(tl.build()));
  me.group.add(top);
  q.solid(cx, cz, R + 0.4);
  const bob = (i: number, t: number) => Math.sin(t * 2 + i * 1.7) * 0.16 - 0.05;
  let now = 0;
  me.animated.push((t) => {
    now = t;
    top.rotation.y = v.yaw + t * 0.42;
    mounts.forEach((o, i) => (o.position.y = bob(i, t)));
  });
  v.ride = {
    n: N,
    at: (i, out) => {
      const a = (i / N) * Math.PI * 2 + v.yaw + now * 0.42;
      out.set(top.position.x + Math.sin(a) * at0, top.position.y + 1.18 + bob(i, now), top.position.z + Math.cos(a) * at0);
      return a + Math.PI / 2;
    },
  };
  for (let i = 0; i < N; i++) q.seat([Math.sin(i * 0.785) * (R + 1.1) + cx, 0, Math.cos(i * 0.785) * (R + 1.1) + cz], [cx, 1.5, cz], true);
  // Two booths, and a hammer to ring the bell with.
  [[-7, 3.4, 0.9], [7, 3.4, -0.9]].forEach(([x, z, yaw], i) => {
    q.put('mcount', shape('counter', BOX), m.wood, [x, 0, z], [2.6, 0.95, 0.9], yaw);
    const [fx, fz] = [Math.sin(yaw), Math.cos(yaw)];
    q.wall(x - fz * 1, z + fx * 1, x + fz * 1, z - fx * 1, 0.42);
    for (const px of [-1.35, 1.35]) for (const pz of [-1.3, 0.55]) s.rod(0.045, 0.045, 2.5, 0xf0e6cc, [x + fz * px + fx * pz, 1.25, z - fx * px + fz * pz], undefined, 6);
    for (let k = 0; k < 4; k++) s.add(new THREE.ConeGeometry(2.05, 1.15, 1, 1, true, (k * Math.PI) / 2 + Math.PI / 4, Math.PI / 2), k % 2 ? 0xf0e6cc : m.canopy[(i + 1) % m.canopy.length].color, [x - fx * 0.38, 3, z - fz * 0.38], [0, yaw, 0]);
    for (let k = -1; k <= 1; k++) {
      const [gx, gz] = [x + fz * k * 0.75, z - fx * k * 0.75];
      if (i) s.rod(0.17, 0.12, 0.15, 0x8a6434, [gx, 1.03, gz], undefined, 9).ball(0.13, [0xc23a2a, 0xe0a83a, 0x7aa63a][k + 1], [gx, 1.15, gz], 1, 1, 7);
      else for (let y = 0; y < 3 - Math.abs(k); y++) s.rod(0.08, 0.1, 0.2, 0xd8d0c0, [gx, 1.05 + y * 0.21, gz], undefined, 8);
    }
    q.spot(v.posts, 'vendor', x - fx * 0.95, z - fz * 0.95, x + fx * 6, z + fz * 6);
    q.spot(v.counters, 'stall', x + fx * 1.35, z + fz * 1.35, x, z, i ? 'Eating sweet dumplings' : 'Throwing balls at a pile of tins');
  });
  s.box([1.1, 0.3, 1.1], 0x6a4a30, [5.6, 0.15, 7.2]).box([0.42, 4.2, 0.16], 0xf0e6cc, [5.6, 2.3, 7.5]).rod(0.3, 0.3, 0.12, 0xd8b050, [5.6, 4.55, 7.5], [Math.PI / 2, 0, 0], 14);
  for (let k = 0; k < 6; k++) l.box([0.3, 0.1, 0.03], k < 4 ? 0x9affa0 : 0xff8a6a, [5.6, 0.9 + k * 0.56, 7.4], undefined, 1.3);
  q.solid(5.6, 7.4, 0.7);
  q.spot(v.counters, 'stall', 5.6, 5.9, 5.6, 7.4, 'Trying to ring the bell');
  // Strings of lights from the carousel to a ring of poles.
  const poles = 7;
  const tops: V3[] = [];
  for (let i = 0; i < poles; i++) {
    const a = ((i + 0.5) / poles) * Math.PI * 2;
    const [x, z] = [Math.sin(a) * 9.8, Math.cos(a) * 9.8];
    s.rod(0.05, 0.08, 4, 0x4a3424, [x, 2, z], undefined, 6).cloth(0.7, 0.5, 0.05, m.canopy[i % m.canopy.length].color, [x + 0.36, 4, z], [0, a, 0], 1);
    q.solid(x, z, 0.2);
    tops.push([x, 3.9, z]);
  }
  tops.forEach((p, i) => q.lights(p, tops[(i + 1) % poles], 0.9));
  v.door.copy(v.point(0, 8.6));
  v.focus.copy(v.point(cx, cz, 1.8));
}

const BUILD: Record<VenueKind, (q: Plot) => void> = { market, shops, tavern, hall, theatre, arena, fair };

/** Build every venue of a realm. Its ground is level and clear by now. */
export function openVenues(me: Realm, kit: Kit): void {
  if (!me.venues.length) return;
  const b = new Batch();
  const lit = new Sculpt();
  const glow = new Sculpt();
  const c = me.center;
  me.venues.forEach((v, i) => {
    const q = new Plot(v, me, kit, b, mats(me.def.id), STYLES[me.def.id], seeded(me.def.seed * 61 + i * 17 + 3));
    pave(kit, v, v.r + 1);
    BUILD[v.kind](q);
    q.b.bake(kit, mtx(v.x, v.y, v.z, 1, 1, 1, v.yaw));
    const p: V3 = [v.x - c.x, v.y - c.y, v.z - c.z];
    if (!q.s.empty) lit.put(q.s.build(), p, v.yaw);
    if (!q.l.empty) glow.put(q.l.build(), p, v.yaw);
  });
  b.flush(kit);
  for (const mesh of [painted(lit.build()), shining(glow.build())]) {
    mesh.position.copy(c);
    me.group.add(mesh);
  }
  for (const v of me.venues) path(me, kit, v);
}

/** A trodden path from a venue's door to where people live, round whatever is in the way. */
function path(me: Realm, kit: Kit, v: Venue): void {
  const village = me.sites.find((s) => s.kind === 'village');
  const hub = village ?? me.plaza;
  const from = v.door;
  const reach = Math.hypot(hub.x - from.x, hub.z - from.z);
  const stop = village ? 7.5 : me.def.id === 'nexus' ? 30 : 10;
  const goal = { x: hub.x + ((from.x - hub.x) / reach) * stop, z: hub.z + ((from.z - hub.z) / reach) * stop };
  const route = findRoute(me.obstacles, from, goal, 1.1, (x, z) => me.contains(x, z, 2), false) ?? findRoute(me.obstacles, from, goal, 0.6, (x, z) => me.contains(x, z, 2), false);
  if (!route || route.short || !route.points.length) return;
  const line = new THREE.CatmullRomCurve3([from, ...route.points].map((p) => new THREE.Vector3(p.x, 0, p.z)), false, 'centripetal');
  const long = line.getLength();
  const n = Math.max(4, Math.ceil(long / 0.8));
  const pts = line.getSpacedPoints(n);
  const across = [-1.35, -0.8, 0, 0.8, 1.35];
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  pts.forEach((p, i) => {
    const t = line.getTangentAt(i / n);
    const ends = smooth(0, 1.8, i * (long / n)) * smooth(0, 1.8, (n - i) * (long / n));
    across.forEach((w, k) => {
      // Worn unevenly at the edges.
      const u = w * (1 + Math.sin(i * 0.9 + k * 2) * 0.09);
      const x = p.x - t.z * u;
      const z = p.z + t.x * u;
      pos.push(x - from.x, me.height(x, z) - from.y + 0.04, z - from.z);
      col.push(1, 1, 1, Math.abs(w) > 1 ? 0 : 0.85 * ends);
      if (i && k) {
        const o = (i - 1) * across.length + k - 1;
        const o1 = o + across.length;
        idx.push(o, o + 1, o1, o + 1, o1 + 1, o1);
      }
    });
    me.paths.push({ x: p.x, z: p.z });
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  g.setIndex(idx);
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, mats(kit.theme).paving);
  mesh.position.copy(from);
  mesh.receiveShadow = true;
  mesh.renderOrder = -3;
  mesh.userData['drape'] = true;
  me.group.add(mesh);
}
