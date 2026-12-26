/**
 * The ground of one realm, as a mesh of rings round its middle. The mesh is the ground: what is
 * drawn and what people, houses and rolling barrels stand on are the same triangles, so nothing
 * sinks into the land or hangs over it.
 */
import * as THREE from 'three';
import { smooth } from '../maths';

export const RINGS = 128;
export const SEGMENTS = 320;

/** Level ground: all of it within `inner` of its middle, sloping into the land by `outer`. */
export interface Pad {
  x: number;
  z: number;
  h: number;
  inner: number;
  outer: number;
}

/** The height of the land at a point with level ground worked into it. Where pads meet, the nearer (by its own measure) counts for more. */
export function levelled(h: number, x: number, z: number, pads: readonly Pad[]): number {
  let sum = 0;
  let all = 0;
  let most = 0;
  for (const p of pads) {
    const d = Math.hypot(x - p.x, z - p.z);
    if (d >= p.outer) continue;
    const w = 1 - smooth(p.inner, p.outer, d);
    if (w >= 1) return p.h;
    const k = w / (1.0001 - w);
    sum += k * p.h;
    all += k;
    most = Math.max(most, w);
  }
  return all > 0 ? h + (sum / all - h) * most : h;
}

/** Steps with a slope between them that can be walked, instead of a cliff. */
export function terrace(v: number): number {
  const low = Math.floor(v);
  return low + smooth(0.16, 0.84, v - low);
}

export class Ground {
  /** Heights: the middle, then ring by ring. */
  readonly h = new Float32Array(1 + RINGS * SEGMENTS);

  /** `shape` gives the land's height at a point measured from the middle. */
  constructor(readonly radius: number, shape: (x: number, z: number) => number) {
    this.h[0] = shape(0, 0);
    for (let i = 1; i <= RINGS; i++) {
      const r = (i / RINGS) * radius;
      for (let j = 0; j < SEGMENTS; j++) {
        const a = (j / SEGMENTS) * Math.PI * 2;
        this.h[1 + (i - 1) * SEGMENTS + j] = shape(Math.cos(a) * r, Math.sin(a) * r);
      }
    }
  }

  /** Height at a point measured from the middle; past the edge, that of the edge. */
  at(x: number, z: number): number {
    const { h } = this;
    const turn = (Math.atan2(z, x) / (Math.PI * 2) + 1) * SEGMENTS;
    const j = Math.floor(turn) % SEGMENTS;
    const j1 = (j + 1) % SEGMENTS;
    // Between two spokes, the rings are straight lines: how far out along them, and across.
    const half = Math.PI / SEGMENTS;
    const off = (turn - Math.floor(turn) - 0.5) * 2 * half;
    const flat = Math.hypot(x, z) * Math.cos(off);
    const out = Math.min(RINGS, (flat / (this.radius * Math.cos(half))) * RINGS);
    const across = Math.min(1, Math.max(0, 0.5 + Math.tan(off) / (2 * Math.tan(half))));
    const i = Math.min(RINGS - 1, Math.floor(out));
    const f = out - i;
    const b0 = h[1 + i * SEGMENTS + j];
    const b1 = h[1 + i * SEGMENTS + j1];
    if (i === 0) return h[0] + (b0 + (b1 - b0) * across - h[0]) * f;
    const a0 = h[1 + (i - 1) * SEGMENTS + j];
    const a1 = h[1 + (i - 1) * SEGMENTS + j1];
    // Two triangles: (a0, a1, b0) and (a1, b1, b0), as in `mesh`.
    // Measured in units where ring i is i wide between the two spokes.
    const px = (across - 0.5) * out;
    const s = (px + 0.5 * i + 0.5 * f) / i;
    if (s + f <= 1) return a0 + s * (a1 - a0) + f * (b0 - a0);
    const back = 1 - f;
    const s1 = (0.5 * (i + 1) - 0.5 * back - px) / (i + 1);
    return b1 + s1 * (b0 - b1) + back * (a1 - b1);
  }

  /** The mesh, round the origin; `paint` colours a corner given where it is and its height. */
  mesh(paint: (x: number, y: number, z: number, out: THREE.Color) => void): THREE.BufferGeometry {
    const n = this.h.length;
    const pos = new Float32Array(n * 3);
    const col = new Float32Array(n * 3);
    const c = new THREE.Color();
    for (let k = 0; k < n; k++) {
      const i = k ? Math.floor((k - 1) / SEGMENTS) + 1 : 0;
      const a = k ? (((k - 1) % SEGMENTS) / SEGMENTS) * Math.PI * 2 : 0;
      const r = (i / RINGS) * this.radius;
      pos.set([Math.cos(a) * r, this.h[k], Math.sin(a) * r], k * 3);
      paint(pos[k * 3], this.h[k], pos[k * 3 + 2], c);
      c.toArray(col, k * 3);
    }
    const idx: number[] = [];
    for (let j = 0; j < SEGMENTS; j++) idx.push(0, 1 + ((j + 1) % SEGMENTS), 1 + j);
    for (let i = 1; i < RINGS; i++) {
      const a = 1 + (i - 1) * SEGMENTS;
      const b = 1 + i * SEGMENTS;
      for (let j = 0; j < SEGMENTS; j++) {
        const j1 = (j + 1) % SEGMENTS;
        idx.push(a + j, a + j1, b + j, a + j1, b + j1, b + j);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return geo;
  }
}

/**
 * Lay a flat shape (made in the XZ plane round the origin) over the land at (x, z), as paving,
 * pools and painted lines lie: every corner follows the ground, `lift` above it.
 */
export function drape(geo: THREE.BufferGeometry, x: number, z: number, height: (x: number, z: number) => number, lift = 0.05): THREE.BufferGeometry {
  const p = geo.attributes['position'] as THREE.BufferAttribute;
  const y = height(x, z);
  for (let i = 0; i < p.count; i++) p.setY(i, height(x + p.getX(i), z + p.getZ(i)) - y + lift);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

/** A disc or ring in the XZ plane with corners close enough together to follow the ground. */
export function disc(inner: number, outer: number, step = 0.8): THREE.BufferGeometry {
  const round = Math.max(24, Math.ceil((outer * Math.PI * 2) / step));
  return new THREE.RingGeometry(inner, outer, round, Math.max(1, Math.ceil((outer - inner) / step))).rotateX(-Math.PI / 2);
}

/** Give a disc's corners an opacity that fades out over its last `edge` metres. Its material needs `vertexColors` and `transparent`. */
export function feather(geo: THREE.BufferGeometry, outer: number, edge: number): THREE.BufferGeometry {
  const p = geo.attributes['position'];
  const col = new Float32Array(p.count * 4);
  for (let i = 0; i < p.count; i++) {
    const d = Math.hypot(p.getX(i), p.getZ(i));
    col.set([1, 1, 1, 1 - smooth(outer - edge, outer, d)], i * 4);
  }
  return geo.setAttribute('color', new THREE.BufferAttribute(col, 4));
}
