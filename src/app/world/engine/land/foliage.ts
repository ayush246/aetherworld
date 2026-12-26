/**
 * Leaves and grass. A crown is a cloud of small cards, each a spray of leaves or needles from
 * public/textures/leaves.ktx2 (rendered by tools/blender/leaves.py), lit as if it were a round
 * mass and darker inside, so it looks full without being heavy. Grass is real blades: a thin
 * meadow across a whole realm, and a thick one (`Meadow`) that is sown around the camera as it
 * goes. All of it moves with the wind.
 */
import * as THREE from 'three';
import { ktx2 } from '../drawing/ktx2';
import { ownLook, ownSurface } from '../drawing/look';
import { wind } from '../nature/wind';
import { seeded } from '../maths';

let sheet: THREE.Texture | null = null;
let loading: Promise<boolean> | null = null;

export function loadLeaves(renderer: THREE.WebGLRenderer, url = '/textures/leaves.ktx2'): Promise<boolean> {
  loading ??= (async () => {
    try {
      sheet = await ktx2(renderer).loadAsync(url);
      sheet.colorSpace = THREE.SRGBColorSpace;
      sheet.anisotropy = 4;
      return true;
    } catch (e) {
      console.warn('Leaves unavailable; trees keep their plain crowns.', e);
      return false;
    }
  })();
  return loading;
}

/** Which spray on the sheet. */
const CELL = { broad: 0, pine: 1, small: 2, blades: 3 };

class Cards {
  private readonly pos: number[] = [];
  private readonly nor: number[] = [];
  private readonly uv: number[] = [];
  private readonly col: number[] = [];
  private readonly idx: number[] = [];

  /** A card around `c`, `w` along unit `u` and `h` along unit `v`; lit from `n`; `shade` darkens it. */
  add(cell: number, c: THREE.Vector3, u: THREE.Vector3, v: THREE.Vector3, w: number, h: number, n: THREE.Vector3, shade: number): void {
    const o = this.pos.length / 3;
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      this.pos.push(c.x + (u.x * a * w + v.x * b * h) / 2, c.y + (u.y * a * w + v.y * b * h) / 2, c.z + (u.z * a * w + v.z * b * h) / 2);
      this.nor.push(n.x, n.y, n.z);
      this.uv.push(((cell % 2) + 0.5 + a * 0.495) / 2, (Math.floor(cell / 2) + 0.5 - b * 0.495) / 2);
      this.col.push(shade, shade, shade);
    }
    this.idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    g.userData['shared'] = true;
    return g;
  }
}

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** Rounded masses [x, y, z, radius] of leaves. `n` cards of `size` metres each. */
function clouds(blobs: readonly (readonly [number, number, number, number])[], n: number, size: number, cell: number, seed: number, flat = 0.86): THREE.BufferGeometry {
  const rand = seeded(seed);
  const cards = new Cards();
  const total = blobs.reduce((a, b) => a + b[3] ** 2, 0);
  const mid = blobs.reduce((a, b) => a.addScaledVector(V(b[0], b[1], b[2]), b[3] ** 2 / total), V(0, 0, 0));
  const low = Math.min(...blobs.map((b) => b[1] - b[3]));
  const high = Math.max(...blobs.map((b) => b[1] + b[3]));
  for (const [x, y, z, r] of blobs) {
    const k = Math.max(4, Math.round((n * r * r) / total));
    for (let i = 0; i < k; i++) {
      // Evenly round the ball, most of them near its surface.
      const up = 1 - (2 * (i + 0.5)) / k;
      const a = i * 2.39996 + rand() * 0.5;
      const out = V(Math.cos(a) * Math.sqrt(1 - up * up), up, Math.sin(a) * Math.sqrt(1 - up * up));
      const deep = 0.55 + 0.42 * Math.sqrt(rand());
      const c = V(x, y, z).addScaledVector(V(out.x, out.y * flat, out.z), r * deep);
      const face = out.clone().add(V(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(1.5)).normalize();
      const u = V(0, 1, 0).cross(face).normalize().applyAxisAngle(face, rand() * Math.PI * 2);
      const v = face.clone().cross(u);
      const lit = c.clone().sub(mid).normalize().add(V(0, 0.35, 0)).normalize();
      const s = size * (0.8 + rand() * 0.45);
      const height = (c.y - low) / (high - low);
      cards.add(cell, c, u, v, s, s, lit, (0.58 + 0.42 * height) * (0.55 + 0.45 * deep) * (0.88 + rand() * 0.24));
    }
  }
  return cards.build();
}

/** A conifer `tall` metres high: whorls of drooping boughs round the trunk. */
function conifer(tall: number, foot: number, spread: number, seed: number): THREE.BufferGeometry {
  const rand = seeded(seed);
  const cards = new Cards();
  const TIERS = 17;
  for (let i = 0; i < TIERS; i++) {
    const t = i / (TIERS - 1);
    const y = foot + (tall - foot) * (t * 0.94) ** 0.94;
    const reach = (spread * (1 - t) ** 0.85 + 0.42) * (0.88 + rand() * 0.22);
    const n = Math.round(9 - t * 5);
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + i * 1.1 + rand() * 0.4;
      const droop = 0.62 - t * 0.7 + (rand() - 0.5) * 0.24;
      const v = V(Math.cos(a), -droop, Math.sin(a)).normalize();
      const u = V(-Math.sin(a), 0, Math.cos(a)).applyAxisAngle(v, (k % 2 ? 0.55 : -0.55) + (rand() - 0.5) * 0.4);
      const len = reach * (0.9 + rand() * 0.25);
      cards.add(CELL.pine, V(0, y, 0).addScaledVector(v, len * 0.5), u, v, len * 1.15, len * 1.08, V(Math.cos(a) * 0.75, 0.7, Math.sin(a) * 0.75).normalize(), 0.5 + t * 0.4 + rand() * 0.14);
    }
  }
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI;
    cards.add(CELL.pine, V(0, tall - 0.75, 0), V(Math.cos(a), 0, Math.sin(a)), V(0, 1, 0), 0.9, 1.9, V(0, 1, 0), 0.95);
  }
  return cards.build();
}

const MAKE = {
  /** For the trunks of the part library (tree, oak, pine, spirit). */
  tree: () => clouds([[0, 4.5, 0, 1.95], [1.25, 3.95, 0.35, 1.4], [-1.15, 4.1, -0.5, 1.45], [0.1, 3.9, 1.1, 1.1]], 230, 1.05, CELL.broad, 3),
  oak: () => clouds([[0, 4.75, 0, 1.95], [1.4, 4.15, 0.5, 1.4], [-1.3, 4.1, -0.55, 1.5], [0.1, 4.0, -1.25, 1.25]], 170, 1.22, CELL.broad, 5),
  pine: () => conifer(9.2, 1.7, 2.3, 7),
  spirit: () => clouds([[0, 30, 0, 11], [8, 26, 3, 7.5], [-8, 27, -2, 8], [2, 34, -7, 7], [-3, 25, 8, 6.5]], 900, 3.4, CELL.broad, 9),
  bush: () => clouds([[0, 0.55, 0, 0.72], [0.45, 0.42, 0.2, 0.5], [-0.42, 0.45, -0.22, 0.52]], 84, 0.52, CELL.small, 11, 0.9),
};

/**
 * Every `keep`th card of a crown, larger to make up for the rest. Leaves overlap many times over, and a
 * shadow only shows whether there is one: all of them cost more than everything else in the wood together.
 */
function thinned(g: THREE.BufferGeometry, keep: number): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry();
  const cards = Math.floor(g.attributes['position'].count / 4 / keep);
  const grow = Math.sqrt(keep) * 0.92;
  const idx: number[] = [];
  for (const name of ['position', 'normal', 'uv']) {
    const from = g.attributes[name];
    const n = from.itemSize;
    const to = new Float32Array(cards * 4 * n);
    for (let c = 0; c < cards; c++) {
      for (let k = 0; k < n; k++) {
        const four = [0, 1, 2, 3].map((v) => from.getComponent(c * keep * 4 + v, k));
        const mid = (four[0] + four[1] + four[2] + four[3]) / 4;
        four.forEach((x, v) => (to[(c * 4 + v) * n + k] = name === 'position' ? mid + (x - mid) * grow : x));
      }
    }
    out.setAttribute(name, new THREE.BufferAttribute(to, n));
  }
  for (let c = 0; c < cards; c++) for (let i = 0; i < 6; i++) idx.push(g.index!.getX(c * keep * 6 + i) - c * keep * 4 + c * 4);
  out.setIndex(idx);
  out.userData['shared'] = true;
  return out;
}

const made = new Map<string, THREE.BufferGeometry>();
/** Leaves for a kind of tree, or null without the sheet: use a plain shape then. */
export function crown(kind: keyof typeof MAKE): THREE.BufferGeometry | null {
  if (!sheet) return null;
  let g = made.get(kind);
  if (!g) {
    made.set(kind, (g = MAKE[kind]()));
    // What casts its shadow (flock.ts).
    g.userData['shade'] = thinned(g, 3);
  }
  return g;
}

/** Leaves and blades show both sides, and both are lit alike: three would turn the light round on the back. */
const evenly = (fragment: string) =>
  fragment.replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', ''));

const SWAY = /* glsl */ `
  uniform float uWindTime, uWind;
  vec3 sway(vec3 p, vec2 at) {
    float h = clamp((p.y - uSway.x) / uSway.y, 0.0, 1.0);
    float bend = h * h * uSway.z * (0.35 + uWind * 1.4);
    float ph = dot(at, vec2(0.11, 0.07));
    float t = uWindTime;
    float gust = 0.6 + 0.4 * sin(t * 0.37 + at.x * 0.013) * sin(t * 0.23 + at.y * 0.017);
    p.x += (sin(t * 1.6 + ph) + 0.35 * sin(t * 3.7 + ph * 2.3)) * bend * gust;
    p.z += cos(t * 1.3 + ph * 1.4) * 0.6 * bend * gust;
    return p;
  }`;

/** What was given to `leafMaterial`, for drawing many crowns at once (flock.ts). */
export interface Leaves {
  /** Bends from this height, over so many metres, by up to so much. */
  sway: THREE.Vector3;
  compile: THREE.Material['onBeforeCompile'];
}

const leafy = new WeakMap<THREE.Material, Leaves>();

export function leavesOf(mat: THREE.Material): Leaves | null {
  const l = leafy.get(mat);
  return l?.compile === mat.onBeforeCompile ? l : null;
}

/** What every crown shares: the sheet of leaves and the wind. */
export const leafUniforms = () => ({ map: { value: sheet }, emissiveMap: { value: sheet }, uWindTime: wind.time, uWind: wind.strength });

/** The shader of leaves. `root` is where the tree stands, `sway` how it bends: GLSL for either, once `begin_vertex` is reached. */
export function leafShader(s: { vertexShader: string; fragmentShader: string }, declare: string, root: string): void {
  s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${declare}\n${SWAY}`).replace(
    '#include <begin_vertex>',
    `vec2 root = vec2(0.0);
    ${root}
    vec3 transformed = sway(position, root);
    float flutter = uWindTime * 4.6 + dot(position, vec3(2.1, 3.3, 1.7)) + root.x;
    transformed += normal * sin(flutter) * uSway.z * 0.09 * (0.3 + uWind);`,
  );
  s.fragmentShader = evenly(s.fragmentShader).replace(
    '#include <alphatest_fragment>',
    `{
      // Seen from afar leaves blur into half-clear nothing: fill them out, so trees keep their shape.
      vec2 dx = dFdx(vMapUv) * 1024.0, dy = dFdy(vMapUv) * 1024.0;
      diffuseColor.a *= 1.0 + 0.3 * max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy))));
    }
    #include <alphatest_fragment>`,
  );
}

/**
 * The material of a crown: `color` tints the grey leaves. They bend from height `base` over
 * `height` metres by up to `amount`, and every spray flutters by itself.
 */
export function leafMaterial(like: THREE.MeshStandardMaterialParameters, base: number, height: number, amount: number): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ ...like, map: sheet, alphaTest: 0.42, vertexColors: true, roughness: 0.8, side: THREE.DoubleSide });
  if (like.emissive) m.emissiveMap = sheet;
  const uniforms = { uWindTime: wind.time, uWind: wind.strength, uSway: { value: new THREE.Vector3(base, height, amount) } };
  const compile: THREE.Material['onBeforeCompile'] = (s) => {
    Object.assign(s.uniforms, uniforms);
    leafShader(s, 'uniform vec3 uSway;', `#ifdef USE_INSTANCING
      root = instanceMatrix[3].xz;
    #endif`);
  };
  m.onBeforeCompile = compile;
  leafy.set(m, { sway: uniforms.uSway.value, compile });
  m.customProgramCacheKey = () => 'leaves';
  return ownSurface(m);
}

// ------------------------------------------------------------------ grass

/** Metres from the camera within which the thick grass stands; it shrinks away toward the edge. */
const LUSH = 58;
const PATCH = 20;
const PER_PATCH = 2400;
/** Tufts sown in a frame, so that sowing is never felt. */
const HANDFUL = 400;
/** With distance the tufts of a patch go one by one: the last of them only this much nearer. */
const THIN = 0.75;

/** A tuft one unit tall: slim curved blades, dark at the root. All normals point up, so it is lit like the ground. */
function tuft(blades: number, seed: number): THREE.BufferGeometry {
  const rand = seeded(seed);
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  for (let b = 0; b < blades; b++) {
    const a = rand() * Math.PI * 2;
    const [ca, sa] = [Math.cos(a), Math.sin(a)];
    const r = Math.sqrt(rand()) * 0.62;
    const at = rand() * Math.PI * 2;
    const [ox, oz] = [Math.cos(at) * r, Math.sin(at) * r];
    const h = 0.55 + rand() * 0.5;
    const lean = 0.06 + rand() * 0.3;
    const w = 0.017 + rand() * 0.013;
    const o = pos.length / 3;
    for (const [side, t] of [[-1, 0], [1, 0], [-0.8, 0.4], [0.8, 0.4], [-0.5, 0.75], [0.5, 0.75], [0, 1]]) {
      const x = side * w;
      const z = lean * t * t;
      pos.push(ox + x * ca - z * sa, h * (t - lean * 0.25 * t * t), oz + x * sa + z * ca);
      const c = 0.4 + 0.75 * t;
      col.push(c, c, c);
    }
    for (const [p, q, s] of [[0, 1, 2], [1, 3, 2], [2, 3, 4], [3, 5, 4], [4, 5, 6]]) idx.push(o + p, o + q, o + s);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

/** Grass that thins out between `far` metres from the camera and four fifths of that (0: never). */
function grassMaterial(far: number): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.9, vertexColors: true, side: THREE.DoubleSide });
  const uniforms = { uWindTime: wind.time, uWind: wind.strength, uSway: { value: new THREE.Vector3(0, 1, 0.2) }, uFar: { value: far } };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nuniform vec3 uSway;\n${SWAY}\nuniform float uFar;`).replace(
      '#include <begin_vertex>',
      `vec2 root = instanceMatrix[3].xz;
      vec3 transformed = sway(position, root * 3.0);
      if (uFar > 0.0) transformed *= smoothstep(uFar, uFar * 0.72, distance(root, cameraPosition.xz) / (1.0 - THIN * float(gl_InstanceID) / PER));`,
    ).replaceAll('THIN', THIN.toFixed(2)).replaceAll('PER', PER_PATCH.toFixed(1));
    s.fragmentShader = evenly(s.fragmentShader);
  };
  m.userData['blades'] = true;
  m.customProgramCacheKey = () => 'grass';
  return ownLook(m);
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();
const _c = new THREE.Color();
const UP = new THREE.Vector3(0, 1, 0);

/** Tufts at up to `count` points given by `place` (null skips one), coloured from `low` to `high`. */
export function grassField(count: number, place: () => THREE.Vector3 | null, low: THREE.ColorRepresentation, high: THREE.ColorRepresentation, rand: () => number): THREE.InstancedMesh | null {
  const im = new THREE.InstancedMesh(tuft(7, 21), grassMaterial(0), count);
  const [a, b] = [new THREE.Color(low), new THREE.Color(high)];
  let k = 0;
  for (let i = 0; i < count; i++) {
    const at = place();
    if (!at) continue;
    im.setMatrixAt(k, _m.compose(_p.copy(at).setY(at.y - 0.05), _q.setFromAxisAngle(UP, rand() * Math.PI * 2), _s.set(0.75 + rand() * 0.3, 0.32 + rand() * 0.4, 0.75 + rand() * 0.3)));
    im.setColorAt(k++, _c.copy(a).lerp(b, rand()));
  }
  if (!k) return null;
  im.count = k;
  im.receiveShadow = true;
  im.computeBoundingSphere();
  return im;
}

/** Where a tuft would stand. */
export interface Sod {
  y: number;
  color: THREE.Color;
  /** Height in metres; 0 where nothing grows. */
  tall: number;
}

/** The thick grass around the camera, in patches that are sown ahead of it and mown behind. */
export class Meadow {
  private readonly geo = tuft(9, 33);
  private readonly mat = grassMaterial(LUSH);
  private readonly sown = new Map<string, THREE.InstancedMesh | null>();
  private readonly spare: THREE.InstancedMesh[] = [];
  private sowing: Generator<void, void> | null = null;
  private readonly sod: Sod = { y: 0, color: new THREE.Color(), tall: 0 };

  constructor(private readonly group: THREE.Object3D, private readonly at: (x: number, z: number, out: Sod) => void) {
    // One to begin with, so that its shader is ready.
    this.spare.push(this.blank());
  }

  private blank(): THREE.InstancedMesh {
    const im = new THREE.InstancedMesh(this.geo, this.mat, PER_PATCH);
    im.setColorAt(0, _c.set(0xffffff));
    im.count = 0;
    im.receiveShadow = true;
    im.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 0);
    this.group.add(im);
    return im;
  }

  update(cam: THREE.Vector3): void {
    const near = Math.ceil(LUSH / PATCH);
    const [ci, cj] = [Math.floor(cam.x / PATCH), Math.floor(cam.z / PATCH)];
    const away = (i: number, j: number) => Math.hypot(Math.max(0, Math.abs(cam.x - (i + 0.5) * PATCH) - PATCH / 2), Math.max(0, Math.abs(cam.z - (j + 0.5) * PATCH) - PATCH / 2));
    for (const [key, im] of this.sown) {
      const [i, j] = key.split(',').map(Number);
      const d = away(i, j);
      if (d < LUSH * 1.15) {
        // Only the tufts that can still be seen from here.
        if (im) im.count = Math.min(im.userData['grown'] as number, Math.ceil((Math.max(0, 1 - d / LUSH) / THIN) * PER_PATCH));
        continue;
      }
      if (im) {
        im.count = 0;
        this.spare.push(im);
      }
      this.sown.delete(key);
    }
    if (this.sowing) {
      if (this.sowing.next().done) this.sowing = null;
      return;
    }
    // The nearest bare patch.
    let best: [number, number] | null = null;
    let bd = LUSH;
    for (let i = ci - near; i <= ci + near; i++) {
      for (let j = cj - near; j <= cj + near; j++) {
        const d = away(i, j);
        if (d >= bd || this.sown.has(`${i},${j}`)) continue;
        bd = d;
        best = [i, j];
      }
    }
    if (best) this.sowing = this.sow(...best);
  }

  private *sow(i: number, j: number): Generator<void, void> {
    const rand = seeded(i * 73856093 + j * 19349663);
    const im = this.spare.pop() ?? this.blank();
    const { sod } = this;
    let k = 0;
    let [lo, hi] = [Infinity, -Infinity];
    for (let n = 0; n < PER_PATCH; n++) {
      if (n % HANDFUL === HANDFUL - 1) yield;
      const x = (i + rand()) * PATCH;
      const z = (j + rand()) * PATCH;
      const [turn, size, tone] = [rand(), rand(), rand()];
      this.at(x, z, sod);
      if (sod.tall <= 0) continue;
      lo = Math.min(lo, sod.y);
      hi = Math.max(hi, sod.y);
      const wide = 0.35 + sod.tall * (0.8 + size * 0.5);
      im.setMatrixAt(k, _m.compose(_p.set(x, sod.y - 0.04, z), _q.setFromAxisAngle(UP, turn * Math.PI * 2), _s.set(wide, sod.tall * (0.6 + size * 0.7), wide)));
      im.setColorAt(k++, _c.copy(sod.color).multiplyScalar(0.85 + tone * 0.6));
    }
    im.count = im.userData['grown'] = k;
    if (!k) {
      this.spare.push(im);
      this.sown.set(`${i},${j}`, null);
      return;
    }
    im.instanceMatrix.needsUpdate = im.instanceColor!.needsUpdate = true;
    im.boundingSphere!.center.set((i + 0.5) * PATCH, (lo + hi) / 2, (j + 0.5) * PATCH);
    im.boundingSphere!.radius = PATCH * 0.75 + (hi - lo) / 2 + 1;
    this.sown.set(`${i},${j}`, im);
  }
}
