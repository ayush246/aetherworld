/**
 * Shapes built from coloured primitives and merged into one geometry, so that an animal, a ship
 * or a whole realm's worth of scenery is a single draw. Colour is baked into the vertices, and
 * everything shares four materials: painted or glowing, plain or instanced.
 *
 * Plain and instanced meshes must not share a material: three.js would switch its shader back
 * and forth every frame.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export type V3 = readonly [number, number, number];

const paint = () => {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, side: THREE.DoubleSide });
  m.userData['shared'] = true;
  return m;
};
const lume = () => {
  const m = new THREE.MeshBasicMaterial({ vertexColors: true });
  m.userData['shared'] = true;
  return m;
};
/** Lit surfaces. */
export const PAINT = paint();
export const PAINT_INSTANCED = paint();
/** Surfaces that shine by themselves (give their colours a brightness above 1). */
export const LUME = lume();
export const LUME_INSTANCED = lume();

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _c = new THREE.Color();

export class Sculpt {
  private readonly parts: THREE.BufferGeometry[] = [];

  /** Add a geometry (taken over: do not reuse it). `bright` lifts the colour for glowing parts. */
  add(geo: THREE.BufferGeometry, color: THREE.ColorRepresentation, at: V3 = [0, 0, 0], rot: V3 = [0, 0, 0], scale: number | V3 = 1, bright = 1): this {
    const s = typeof scale === 'number' ? _s.setScalar(scale) : _s.set(...scale);
    geo.applyMatrix4(_m.compose(_p.set(...at), _q.setFromEuler(_e.set(rot[0], rot[1], rot[2])), s));
    for (const k of Object.keys(geo.attributes)) if (k !== 'position' && k !== 'normal') geo.deleteAttribute(k);
    const n = geo.attributes['position'].count;
    if (!geo.index) geo.setIndex([...Array(n).keys()]);
    _c.set(color).multiplyScalar(bright);
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([_c.r, _c.g, _c.b], i * 3);
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.morphAttributes = {};
    this.parts.push(geo);
    return this;
  }

  box(size: V3, color: THREE.ColorRepresentation, at?: V3, rot?: V3, bright = 1): this {
    return this.add(new THREE.BoxGeometry(...size), color, at, rot, 1, bright);
  }

  ball(r: number, color: THREE.ColorRepresentation, at?: V3, scale: number | V3 = 1, bright = 1, detail = 10): this {
    return this.add(new THREE.SphereGeometry(r, detail, Math.max(4, Math.round(detail * 0.7))), color, at, [0, 0, 0], scale, bright);
  }

  /** A cylinder or cone (`top` 0) standing on its middle. */
  rod(top: number, bottom: number, h: number, color: THREE.ColorRepresentation, at?: V3, rot?: V3, sides = 8, bright = 1): this {
    return this.add(new THREE.CylinderGeometry(top, bottom, h, sides), color, at, rot, 1, bright);
  }

  /** A crystal or chunk of rock. */
  gem(r: number, color: THREE.ColorRepresentation, at?: V3, scale: number | V3 = 1, rot?: V3, bright = 1, detail = 0): this {
    return this.add(detail ? new THREE.IcosahedronGeometry(r, detail - 1) : new THREE.OctahedronGeometry(r, 0), color, at, rot, scale, bright);
  }

  tube(points: V3[], r: number, color: THREE.ColorRepresentation, sides = 6, bright = 1): this {
    const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
    return this.add(new THREE.TubeGeometry(curve, points.length * 3, r, sides), color, undefined, undefined, 1, bright);
  }

  ring(r: number, thick: number, color: THREE.ColorRepresentation, at?: V3, rot?: V3, bright = 1, sides = 20): this {
    return this.add(new THREE.TorusGeometry(r, thick, 6, sides), color, at, rot, 1, bright);
  }

  /** A sheet of cloth w by h in the XY plane, hanging from its top edge, bellied out by `belly` along z. */
  cloth(w: number, h: number, belly: number, color: THREE.ColorRepresentation, at?: V3, rot?: V3, taper = 1): this {
    const g = new THREE.PlaneGeometry(w, h, 5, 5).translate(0, -h / 2, 0);
    const p = g.attributes['position'] as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i) / w;
      const v = -p.getY(i) / h;
      p.setX(i, p.getX(i) * (taper + (1 - taper) * v));
      p.setZ(i, belly * (1 - 4 * u * u) * Math.sin(Math.PI * Math.min(1, v * 0.85 + 0.1)));
    }
    g.computeVertexNormals();
    return this.add(g, color, at, rot);
  }

  /** Append another shape, moved into place. Its own geometry is left alone. */
  put(geo: THREE.BufferGeometry, at: V3 = [0, 0, 0], yaw = 0, scale = 1, tilt = 0): this {
    this.parts.push(geo.clone().applyMatrix4(_m.compose(_p.set(...at), _q.setFromEuler(_e.set(tilt, yaw, 0, 'YXZ')), _s.setScalar(scale))));
    return this;
  }

  get empty(): boolean {
    return !this.parts.length;
  }

  build(): THREE.BufferGeometry {
    const g = mergeGeometries(this.parts)!;
    for (const p of this.parts) p.dispose();
    this.parts.length = 0;
    g.computeBoundingSphere();
    g.userData['shared'] = true;
    return g;
  }
}

/** A mesh of a built shape. */
export function painted(geo: THREE.BufferGeometry, shadow = true): THREE.Mesh {
  const m = new THREE.Mesh(geo, PAINT);
  m.castShadow = m.receiveShadow = shadow;
  return m;
}

export function shining(geo: THREE.BufferGeometry): THREE.Mesh {
  return new THREE.Mesh(geo, LUME);
}

const cache = new Map<string, THREE.BufferGeometry>();
/** A shape that is built once and then shared by everything that asks for the same key. */
export function shape(key: string, make: (s: Sculpt) => void): THREE.BufferGeometry {
  let g = cache.get(key);
  if (!g) {
    const s = new Sculpt();
    make(s);
    cache.set(key, (g = s.build()));
  }
  return g;
}

/** A ship's hull, `len` long and `beam` wide, bow toward +z, waterline at y 0. */
export function hull(s: Sculpt, len: number, beam: number, free: number, draft: number, color: THREE.ColorRepresentation, deck: THREE.ColorRepresentation, rail: THREE.ColorRepresentation): void {
  const NS = 14;
  const NP = 7;
  const pos: number[] = [];
  const idx: number[] = [];
  const rimY = (t: number) => free * (1 + 0.55 * Math.pow(Math.abs(t * 2 - 0.85), 2.4));
  const half = (t: number) => (beam / 2) * Math.min(1, Math.pow(Math.sin(Math.PI * (0.16 + 0.84 * (1 - t))), 0.62)) * (t > 0.995 ? 0.02 : 1);
  for (let i = 0; i <= NS; i++) {
    const t = i / NS;
    const z = (t - 0.5) * len;
    const w = half(t);
    const top = rimY(t);
    const keel = -draft * (1 - Math.pow(Math.max(0, t * 2 - 1), 3) * 0.8);
    for (let j = 0; j <= NP; j++) {
      const a = (j / NP) * Math.PI;
      const out = Math.sign(Math.cos(a)) * Math.pow(Math.abs(Math.cos(a)), 0.55);
      pos.push(out * w, top + (keel - top) * Math.pow(Math.sin(a), 0.75), z + (t > 0.5 ? (t - 0.5) * (1 - Math.sin(a)) * len * 0.1 : 0));
    }
  }
  for (let i = 0; i < NS; i++) {
    for (let j = 0; j < NP; j++) {
      const k = i * (NP + 1) + j;
      idx.push(k, k + 1, k + NP + 1, k + 1, k + NP + 2, k + NP + 1);
    }
  }
  // Close the stern.
  for (let j = 1; j < NP; j++) idx.push(0, j + 1, j);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  s.add(g, color);
  // The deck, a little below the rail.
  const dp: number[] = [];
  const di: number[] = [];
  const rl: V3[] = [];
  const rr: V3[] = [];
  for (let i = 0; i <= NS; i++) {
    const t = i / NS;
    const z = (t - 0.5) * len + (t > 0.5 ? (t - 0.5) * len * 0.1 : 0);
    const w = half(t) * 0.97;
    dp.push(-w, free * 0.72, z, w, free * 0.72, z);
    rl.push([-half(t), rimY(t), z]);
    rr.push([half(t), rimY(t), z]);
    if (i < NS) di.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3);
  }
  const d = new THREE.BufferGeometry();
  d.setAttribute('position', new THREE.Float32BufferAttribute(dp, 3));
  d.setIndex(di);
  d.computeVertexNormals();
  s.add(d, deck);
  s.tube(rl, 0.02 * beam, rail, 5).tube(rr, 0.02 * beam, rail, 5);
}
