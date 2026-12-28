/**
 * What stands in the three realms that are not on the land: coral, kelp and a wreck under the
 * waves; the hanging rock, its waterfalls and the clouds round it in the sky; and the vault, the
 * great mushrooms and the ways down under the ground.
 */
import * as THREE from 'three';
import { registerNightGlow } from '../nature/daynight';
import { swayMaterial } from '../nature/wind';
import { glowMat } from '../drawing/effects';
import { model } from '../drawing/models';
import { hull, painted, PAINT_INSTANCED, shape, type V3 } from '../drawing/shape';
import { surfaced } from '../drawing/surfaces';
import { seeded, smooth } from '../maths';
import { descent } from './apart';
import { roofAt, SEA_LEVEL, SKIRT, skirtRise } from './place';
import type { Realm, Theme } from './realm';
import { aloft, crystals, instanced, mtx, pool, scatter, trees } from './scenery';
import { waterLight } from './water';

const TURN = Math.PI * 2;
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** Something drawn with a shader of its own that the mist takes as it takes the rest. */
function veil(uniforms: Record<string, THREE.IUniform>, vertex: string, fragment: string, over: Partial<THREE.ShaderMaterialParameters> = {}): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog) },
    vertexShader: `#include <fog_pars_vertex>\n${vertex}`,
    fragmentShader: `#include <common>\n#include <fog_pars_fragment>\nfloat clear() { return exp(-fogDensity * fogDensity * vFogDepth * vFogDepth); }\n${fragment}`,
    transparent: true, depthWrite: false, fog: true, ...over,
  });
  // (Not copies: these are shared.)
  for (const [k, u] of Object.entries(uniforms)) mat.uniforms[k] = u;
  return mat;
}

/** The ground going on past the realm's edge, from `R` out `wide` metres, rising by `rise`. */
function skirt(me: Realm, wide: number, rings: number, rise: (d: number, x: number, z: number) => number, end = 0): void {
  const N = 144;
  const R = me.radius;
  const pal = me.palette();
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const c = new THREE.Color();
  for (let i = 0; i <= rings; i++) {
    const d = i === 0 ? -1.5 : ((i - 1) / (rings - 1)) ** 1.35 * wide;
    for (let j = 0; j < N; j++) {
      const a = (j / N) * TURN;
      const x = me.center.x + Math.cos(a) * (R + d);
      const z = me.center.z + Math.sin(a) * (R + d);
      const y = me.ground(x, z) - me.center.y + (i === 0 ? -0.35 : rise(d, x, z)) + (i === rings ? end : 0);
      pos.push(x - me.center.x, y, z - me.center.z);
      c.copy(pal.low).lerp(pal.high, 0.45 + 0.25 * Math.sin(x * 0.05) * Math.cos(z * 0.04)).lerp(pal.rock, 0.4 * Math.max(0, d / wide)).toArray(col, col.length);
    }
  }
  for (let i = 0; i < rings; i++) for (let j = 0; j < N; j++) {
    const a = i * N + j;
    const b = i * N + ((j + 1) % N);
    idx.push(a, b, a + N, b, b + N, a + N);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, me.earth);
  m.position.copy(me.center);
  m.receiveShadow = true;
  m.userData['far'] = m.userData['ground'] = true;
  me.group.add(m);
}

/** Many of a shape, each in one of several colours. */
function tinted(me: Realm, geo: THREE.BufferGeometry, ms: THREE.Matrix4[], colors: readonly number[], mat: THREE.Material = PAINT_INSTANCED, shadow = true): THREE.InstancedMesh {
  const im = instanced(me, geo, mat, ms, shadow);
  const c = new THREE.Color();
  ms.forEach((_, i) => im.setColorAt(i, c.set(colors[Math.floor(me.rand() * colors.length)]).offsetHSL((me.rand() - 0.5) * 0.04, 0, (me.rand() - 0.5) * 0.08)));
  if (im.instanceColor) im.instanceColor.needsUpdate = true;
  return im;
}

// --------------------------------------------------------------------- the deep

/** Coral that forks like a small tree. */
const branching = () => shape('apart:coral-branch', (s) => {
  const rand = seeded(5);
  const fork = (at: THREE.Vector3, dir: THREE.Vector3, len: number, r: number, depth: number) => {
    const to = at.clone().addScaledVector(dir, len);
    const mid = at.clone().lerp(to, 0.5).add(V((rand() - 0.5) * len * 0.2, 0, (rand() - 0.5) * len * 0.2));
    s.tube([at, mid, to].map((p) => p.toArray() as V3), r, depth ? 0xffffff : 0xfff0e4, 5);
    if (!depth) {
      s.ball(r * 1.25, 0xfff6ea, to.toArray(), 1, 1.1, 5);
      return;
    }
    for (let k = 0, a0 = rand() * TURN; k < 3; k++) {
      const a = a0 + (k / 3) * TURN;
      fork(to, dir.clone().multiplyScalar(1.1).add(V(Math.cos(a) * 0.75, 0.25, Math.sin(a) * 0.75)).normalize(), len * 0.72, r * 0.7, depth - 1);
    }
  };
  for (let k = 0; k < 3; k++) fork(V(0, -0.15, 0), V(Math.cos(k * 2.1) * 0.45, 1, Math.sin(k * 2.1) * 0.45).normalize(), 0.75, 0.12, 2);
});

/** Upright tubes, open at the top. */
const pipes = () => shape('apart:coral-pipes', (s) => {
  const rand = seeded(9);
  for (let k = 0; k < 9; k++) {
    const a = k * 2.4;
    const d = 0.13 * k ** 0.75;
    const h = 1.9 - k * 0.13 + rand() * 0.3;
    const lean: V3 = [Math.sin(a) * 0.05 * k * 0.35, 0, -Math.cos(a) * 0.05 * k * 0.35];
    s.rod(0.17, 0.11, h, 0xffffff, [Math.cos(a) * d, h / 2 - 0.1, Math.sin(a) * d], lean, 8);
    s.rod(0.12, 0.12, 0.03, 0x503848, [Math.cos(a) * d * 1.05, h - 0.09, Math.sin(a) * d * 1.05], lean, 8);
  }
});

/** A lace fan standing across the current. */
const fan = () => shape('apart:coral-fan', (s) => {
  for (let k = -5; k <= 5; k++) {
    const a = k * 0.21;
    const len = 1.9 - Math.abs(k) * 0.1;
    s.tube([[0, 0, 0], [Math.sin(a) * len * 0.5, Math.cos(a * 0.85) * len * 0.52, 0.04 * k * 0.3], [Math.sin(a * 1.2) * len, Math.cos(a) * len, 0]], 0.035, 0xffffff, 4);
  }
  for (const r of [0.55, 0.9, 1.25, 1.6]) {
    const pts: V3[] = [];
    for (let k = -5; k <= 5; k++) pts.push([Math.sin(k * 0.235) * r, Math.cos(k * 0.2) * r, 0.02]);
    s.tube(pts, 0.022, 0xfff0e8, 4);
  }
});

const dome = () => shape('apart:coral-dome', (s) => {
  s.ball(1, 0xffffff, [0, 0.15, 0], [1, 0.72, 1], 1, 16);
  // Its folds.
  for (let k = 0; k < 7; k++) s.ring(Math.sin(0.35 + k * 0.17) * 1.0, 0.045, 0xe8d8d0, [0, 0.15 + Math.cos(0.35 + k * 0.17) * 0.72, 0], [Math.PI / 2, 0, 0], 1, 20);
});

/** A blade of kelp, wound a little, with leaves up both sides. */
function kelp(): THREE.BufferGeometry {
  return shape('apart:kelp', (s) => {
    const H = 13;
    const rand = seeded(21);
    for (let k = 0; k < 3; k++) {
      const a = k * 2.1;
      const h = H * (1 - k * 0.2);
      const at = (y: number): V3 => [Math.cos(a) * 0.35 + Math.sin(y * 0.5 + a) * 0.18, y, Math.sin(a) * 0.35 + Math.cos(y * 0.42 + a) * 0.18];
      s.tube([at(-0.3), at(h * 0.25), at(h * 0.5), at(h * 0.75), at(h)], 0.055, 0x4a5a24, 4);
      for (let y = 0.8; y < h; y += 0.62) {
        const way = y * 2.4 + a + rand();
        const len = 1.35 * (1 - 0.45 * (y / h));
        const leaf = new THREE.BufferGeometry();
        const w = 0.16;
        leaf.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, len * 0.4, 0.22, w, len * 0.4, 0.26, -w, len, 0.12, 0.02], 3));
        leaf.setIndex([0, 2, 1, 1, 2, 3]);
        leaf.computeVertexNormals();
        s.add(leaf, new THREE.Color(0x5a7a2a).lerp(new THREE.Color(0xa8b040), rand() * 0.7 * (y / h) + 0.1), at(y), [0, way, 0]);
      }
    }
  });
}

/** Sunbeams that reach down through the water: tall soft cards that always face whoever looks. */
function sunbeams(me: Realm): void {
  const pos: number[] = [];
  const at: number[] = [];
  const idx: number[] = [];
  const rand = seeded(77);
  const deep = SEA_LEVEL - me.center.y;
  for (let k = 0; k < 26; k++) {
    const a = rand() * TURN;
    const r = Math.sqrt(rand()) * me.radius * 1.15;
    const wide = 3 + rand() * 7;
    const o = pos.length / 3;
    for (const [u, v] of [[-1, 0], [1, 0], [1, 1], [-1, 1]]) {
      pos.push(u * wide * (0.55 + (1 - v) * 0.6), v * (deep - 6) + 4, v);
      at.push(me.center.x + Math.cos(a) * r, me.center.y, me.center.z + Math.sin(a) * r, rand() * 0 + k);
    }
    idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('at', new THREE.Float32BufferAttribute(at, 4));
  geo.setIndex(idx);
  const m = new THREE.Mesh(geo, veil(
    { uTime: waterLight.uTime, uDay: waterLight.uDay, uSun: waterLight.uSun },
    `attribute vec4 at; uniform vec3 uSun; varying vec3 vAt;
    void main() {
      vec3 base = at.xyz + vec3(0.0, position.y, 0.0);
      // They lean the way the sun stands.
      base.xz += uSun.xz * 0.32 * position.y;
      vec3 side = normalize(vec3(cameraPosition.z - base.z, 0.0, base.x - cameraPosition.x));
      vAt = vec3(sign(position.x), position.z, at.w);
      vec4 mvPosition = viewMatrix * vec4(base + side * position.x, 1.0);
      gl_Position = projectionMatrix * mvPosition;
      #include <fog_vertex>
    }`,
    `uniform float uTime, uDay; varying vec3 vAt;
    void main() {
      float x = abs(vAt.x);
      float a = pow(1.0 - x, 1.8) * (0.55 + 0.45 * sin(vAt.x * 9.0 + uTime * 0.6 + vAt.z * 2.0));
      a *= smoothstep(0.0, 0.35, vAt.y) * smoothstep(1.0, 0.8, vAt.y) * (0.5 + 0.5 * sin(uTime * 0.31 + vAt.z * 1.7));
      a *= smoothstep(3.0, 22.0, vFogDepth) * mix(0.25, 1.0, clear());
      gl_FragColor = vec4(vec3(0.42, 0.92, 0.9) * a * (0.05 + uDay * 0.17), 1.0);
    }`,
    { blending: THREE.AdditiveBlending, side: THREE.DoubleSide, forceSinglePass: true },
  ));
  m.frustumCulled = false;
  me.group.add(m);
}

/** The surface of the sea from below: a bright moving roof of light, brightest straight overhead. */
function ceiling(me: Realm): void {
  const m = new THREE.Mesh(new THREE.CircleGeometry(520, 40).rotateX(Math.PI / 2), veil(
    { uTime: waterLight.uTime, uDay: waterLight.uDay, uSun: waterLight.uSun },
    `varying vec3 vP;
    void main() {
      vec4 w = modelMatrix * vec4(position, 1.0);
      vP = w.xyz;
      vec4 mvPosition = viewMatrix * w;
      gl_Position = projectionMatrix * mvPosition;
      #include <fog_vertex>
    }`,
    `uniform float uTime, uDay; uniform vec3 uSun; varying vec3 vP;
    void main() {
      vec2 q = vP.xz * 0.055;
      for (int i = 0; i < 4; i++) q += vec2(sin(q.y * 1.7 + uTime * 0.5 + float(i) * 1.3), cos(q.x * 1.5 - uTime * 0.42)) * 0.5;
      float web = pow(1.0 - abs(sin(q.x) * cos(q.y)), 5.0);
      vec3 d = normalize(vP - cameraPosition);
      float over = smoothstep(0.25, 0.95, d.y);
      float sun = pow(max(0.0, dot(d, normalize(vec3(uSun.x * 0.7, max(0.5, uSun.y), uSun.z * 0.7)))), 14.0);
      vec3 col = vec3(0.1, 0.42, 0.46) * over * (0.35 + web * 0.9) + vec3(0.9, 1.0, 0.86) * sun * (0.5 + web);
      // It takes more water than mist does to hide the light.
      gl_FragColor = vec4(col * (0.05 + uDay * 0.95) * mix(0.3, 1.0, clear()), 1.0);
    }`,
    { blending: THREE.AdditiveBlending },
  ));
  m.position.set(me.center.x, SEA_LEVEL, me.center.z);
  me.group.add(m);
}

function jellyfish(me: Realm): void {
  const N = 26;
  const geo = shape('apart:jelly', (s) => {
    s.add(new THREE.SphereGeometry(1, 14, 7, 0, TURN, 0, Math.PI * 0.55), 0xffffff, [0, 0, 0], [0, 0, 0], [1, 0.8, 1]);
    s.ball(0.42, 0xffe8ff, [0, 0.25, 0], [1, 0.7, 1], 1.8, 8);
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * TURN;
      const r = k % 2 ? 0.8 : 0.35;
      const len = k % 2 ? 2.6 : 1.7;
      s.tube([[Math.cos(a) * r, 0, Math.sin(a) * r], [Math.cos(a) * r * 1.1, -len * 0.35, Math.sin(a + 0.5) * r], [Math.cos(a + 0.4) * r * 0.8, -len * 0.7, Math.sin(a) * r], [Math.cos(a) * r, -len, Math.sin(a + 0.3) * r]], k % 2 ? 0.02 : 0.05, 0xf4e0ff, 3);
    }
  });
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.42, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true });
  const im = new THREE.InstancedMesh(geo, mat, N);
  im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  im.frustumCulled = false;
  const c = new THREE.Color();
  const all = Array.from({ length: N }, (_, i) => {
    im.setColorAt(i, c.set([0xff9ae0, 0x7ae8ff, 0xc09aff, 0x9affd8][i % 4]).multiplyScalar(0.9));
    const r = 16 + me.rand() * (me.walkRadius - 18);
    const size = 0.6 + me.rand() * 1.5;
    return { r, size, a: me.rand() * TURN, h: 7 + me.rand() * 34, sp: (0.006 + me.rand() * 0.012) * (me.rand() > 0.5 ? 1 : -1), over: aloft(me, r, size * 3.4), ph: me.rand() * 9 };
  });
  me.group.add(im);
  const m = new THREE.Matrix4();
  me.animated.push((t) => {
    all.forEach((j, i) => {
      const a = j.a + t * j.sp;
      const beat = t * (1.5 / Math.sqrt(j.size)) + j.ph;
      const wide = 1 + Math.sin(beat) * 0.16;
      const y = Math.max(me.center.y + j.h, j.over(a)) + Math.sin(beat - 0.9) * 0.35 * j.size + Math.sin(t * 0.13 + j.ph) * 3;
      m.makeScale(j.size * wide, (j.size * 1.12) / wide, j.size * wide).setPosition(me.center.x + Math.cos(a) * j.r, y, me.center.z + Math.sin(a) * j.r);
      im.setMatrixAt(i, m);
    });
    im.instanceMatrix.needsUpdate = true;
  });
}

/** Put a big still thing on the ground and make it solid along its length. */
function lies(me: Realm, geo: THREE.BufferGeometry, p: THREE.Vector3, yaw: number, rot: V3, solid: { z: number; r: number }[], sink: number): THREE.Mesh {
  const m = painted(geo);
  m.position.copy(p).setY(me.height(p.x, p.z) - sink);
  m.rotation.set(rot[0], yaw + rot[1], rot[2], 'YXZ');
  me.group.add(m);
  for (const s of solid) me.obstacles.add(p.x + Math.sin(yaw) * s.z, p.z + Math.cos(yaw) * s.z, s.r);
  return m;
}

function abyss(me: Realm): void {
  skirt(me, SKIRT, 22, (d, x, z) => skirtRise(d, x, z));
  ceiling(me);
  sunbeams(me);
  // A ship that went down here long ago, before anything grows round her.
  const wreckAt = scatter(me, 1, 48, me.walkRadius - 22, 17)[0];
  if (wreckAt) {
    const geo = shape('apart:wreck', (s) => {
      hull(s, 26, 8, 3.2, 2.6, 0x4a3a2c, 0x5a4a38, 0x3a2e24);
      s.rod(0.28, 0.4, 7, 0x54442f, [0.3, 5.5, 2], [0.12, 0, 0.1], 7);
      s.rod(0.2, 0.34, 11, 0x54442f, [-3.5, 4.4, -5], [0.2, 0, 1.15], 7);
      s.rod(0.12, 0.12, 6.5, 0x54442f, [0.4, 7.4, 2.2], [0, 0.2, Math.PI / 2 + 0.12], 6);
      s.cloth(4.6, 3.2, 0.7, 0x7a8a78, [0.5, 7.2, 2.4], [0.1, 0.2, 0.1], 0.8);
      s.box([4.6, 2.4, 4], 0x5e4a34, [0, 3.6, -9.6], [0, 0, 0.02]).box([5, 0.3, 4.4], 0x3a4e3c, [0, 4.95, -9.6]);
      for (const x of [-1.4, 0, 1.4]) s.box([0.7, 0.8, 0.1], 0x7affe8, [x, 3.7, -11.65], undefined, 1.6);
      // What the sea has made of her.
      for (let k = 0; k < 40; k++) {
        const a = k * 2.4;
        s.ball(0.25 + (k % 4) * 0.13, [0x3a6a4a, 0xd86a6a, 0x4a8a7a, 0xe8b08a][k % 4], [Math.cos(a) * 3.4 * (k % 3 ? 1 : 0.6), 2.4 + (k % 5) * 0.25, -11 + k * 0.55], [1, 0.6, 1], 1, 6);
      }
    });
    lies(me, geo, wreckAt, me.rand() * TURN, [0.06, 0, 0.3], [{ z: -9, r: 4 }, { z: -4, r: 4.2 }, { z: 1, r: 4.2 }, { z: 6, r: 3.6 }, { z: 10.5, r: 2.2 }], 0.6);
    me.emitters.push({ pos: wreckAt.clone().setY(wreckAt.y + 5), kind: 'smoke', rate: 1.2 });
  }
  // The bones of something that was longer still.
  const whale = scatter(me, 1, 34, me.walkRadius - 18, 14)[0];
  if (whale) {
    const bone = 0xe4dcc8;
    const geo = shape('apart:whale', (s) => {
      s.tube(Array.from({ length: 9 }, (_, i) => [Math.sin(i * 0.5) * 0.5, 4.6 - (i / 8) ** 2 * 4, -9 + i * 2.6] as V3), 0.32, bone, 6);
      for (let k = 0; k < 8; k++) {
        const z = -7 + k * 1.9;
        const w = 3.1 - Math.abs(k - 2.5) * 0.28;
        const top = 4.55 - ((k + 0.8) / 8) ** 2 * 2.6;
        for (const e of [-1, 1]) s.tube([[0, top, z], [e * w * 0.75, top + 0.35, z + 0.2], [e * w, top * 0.5, z + 0.5], [e * w * 0.72, -0.4, z + 0.7]], 0.17, bone, 5);
      }
      s.ball(2, bone, [0, 3, -12], [0.85, 0.62, 1.7], 1, 12);
      for (const e of [-1, 1]) s.ball(0.5, 0x2a2a2a, [e * 1.35, 3.1, -11.2], 1, 1, 8).tube([[e * 1.3, 1.6, -10.4], [e * 1.5, 1.2, -13.5], [e * 0.3, 1.7, -16.4]], 0.24, bone, 5);
    });
    // People may walk in under the ribs.
    lies(me, geo, whale, me.rand() * TURN, [0, 0, 0], [{ z: -12, r: 2.4 }, { z: 11, r: 0.8 }], 0.3);
  }
  // Reefs: clumps of coral, thickest where the ground is high.
  const [forks, tubes, fans, domes]: THREE.Matrix4[][] = [[], [], [], []];
  for (const c of scatter(me, 62, 15, me.radius + 22, 7)) {
    const inside = me.contains(c.x, c.z);
    const n = 3 + Math.floor(me.rand() * 5);
    for (let i = 0; i < n; i++) {
      const p = c.clone().add(V((me.rand() - 0.5) * 6, 0, (me.rand() - 0.5) * 6));
      if (me.obstacles.blocked(p.x, p.z, 0.9)) continue;
      p.y = me.height(p.x, p.z) - 0.1 + (inside ? 0 : skirtRise(Math.max(0, me.distToCenter(p) - me.radius), p.x, p.z));
      const s = 0.7 + me.rand() * 1.3;
      const list = [forks, tubes, fans, domes][Math.floor(me.rand() * 4)];
      list.push(mtx(me, p, s, undefined, 0.15));
      if (inside) me.obstacles.add(p.x, p.z, (list === domes ? 0.95 : list === fans ? 0.4 : 0.55) * s);
    }
  }
  tinted(me, branching(), forks, [0xf0687a, 0xffa05a, 0xf08ac8, 0xe8e0d0]);
  tinted(me, pipes(), tubes, [0xb878e0, 0xf0c050, 0x58c8d8]);
  tinted(me, fan(), fans, [0xd8488a, 0xf07848, 0x9860d0]);
  tinted(me, dome(), domes, [0xd8b878, 0x78b898, 0xc88878]);
  // Kelp: two or three groves, so that there are clear lanes between them.
  const groves = scatter(me, 5, 30, me.radius + 6, 8);
  const stalks: THREE.Matrix4[] = [];
  for (const g of groves) for (let i = 0; i < 34; i++) {
    const a = me.rand() * TURN;
    const r = Math.sqrt(me.rand()) * 15;
    const p = V(g.x + Math.cos(a) * r, 0, g.z + Math.sin(a) * r);
    if (me.obstacles.blocked(p.x, p.z, 0.8) || me.gates.some((o) => o.pos.distanceTo(p.clone().setY(o.pos.y)) < 9) || me.sites.some((s) => Math.hypot(s.x - p.x, s.z - p.z) < s.r + 3)) continue;
    p.y = me.height(p.x, p.z) - 0.2 + skirtRise(Math.max(0, me.distToCenter(p) - me.radius), p.x, p.z);
    const s = 0.65 + me.rand() * 0.75;
    stalks.push(mtx(me, p, V(s, s * (0.8 + me.rand() * 0.6), s)));
    if (me.contains(p.x, p.z)) me.obstacles.add(p.x, p.z, 0.42 * s);
  }
  instanced(me, kelp(), swayMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, side: THREE.DoubleSide, emissive: 0x2a3a0a, emissiveIntensity: 0.5 }), 0, 13, 1.5), stalks);
  // Giant clams, some with a pearl.
  const shells: THREE.Matrix4[] = [];
  const pearls: THREE.Matrix4[] = [];
  for (const p of scatter(me, 15, 14, me.walkRadius - 3, 6)) {
    const s = 0.7 + me.rand() * 0.8;
    const m = mtx(me, p.setY(p.y - 0.1), s);
    me.obstacles.add(p.x, p.z, 1.15 * s);
    shells.push(m);
    if (me.rand() < 0.6) pearls.push(m);
  }
  instanced(me, shape('apart:clam', (s) => {
    for (const up of [0, 1]) for (let k = -3; k <= 3; k++) s.ball(0.5, k % 2 ? 0xb8a0c0 : 0xd8c8d8, [k * 0.29, 0.28 + up * (0.55 - Math.abs(k) * 0.03), up * -0.42 + Math.cos(k * 0.35) * 0.28], [0.42, up ? 0.9 : 0.55, 1.25], 1, 8);
    s.ball(0.75, 0xe87a9a, [0, 0.42, 0.05], [1.25, 0.32, 0.85], 1, 10);
  }), PAINT_INSTANCED, shells);
  instanced(me, new THREE.SphereGeometry(0.24, 12, 9).translate(0, 0.72, 0.22), new THREE.MeshStandardMaterial({ color: 0xf4f0ff, emissive: 0xa8d8ff, emissiveIntensity: 0.8, roughness: 0.2 }), pearls, false);
  // Vents where the sea bed boils.
  const chimneys: THREE.Matrix4[] = [];
  for (const p of scatter(me, 9, 26, me.walkRadius - 5, 8)) {
    const s = 0.8 + me.rand() * 0.8;
    chimneys.push(mtx(me, p.setY(p.y - 0.2), s));
    me.obstacles.add(p.x, p.z, 1.1 * s);
    me.emitters.push({ pos: p.clone().setY(p.y + 3.1 * s), kind: 'smoke', rate: 7 });
  }
  instanced(me, shape('apart:vent', (s) => {
    s.rod(0.42, 1.1, 3.2, 0x3a3436, [0, 1.6, 0], undefined, 9).rod(0.3, 0.75, 2.1, 0x443c3a, [0.8, 1, 0.3], [0, 0, -0.14], 8).rod(0.24, 0.6, 1.5, 0x3a3436, [-0.6, 0.7, -0.55], [0.12, 0, 0.12], 8);
    s.rod(0.3, 0.3, 0.06, 0xff7a3a, [0, 3.19, 0], undefined, 9, 3).rod(0.22, 0.22, 0.06, 0xff7a3a, [0.95, 2.04, 0.3], [0, 0, -0.14], 8, 3);
  }), PAINT_INSTANCED, chimneys);
  crystals(me, 9, 0x3fd8d2, 20, 0.9);
  jellyfish(me);
  me.emitters.push({ pos: me.shrine.clone().setY(me.shrine.y + 1), kind: 'smoke', rate: 5 });
}

// --------------------------------------------------------------------- the sky

/** Cloud painted in a square, for the cards that make up the clouds round the island. */
function puff(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  const rand = seeded(31);
  for (let i = 0; i < 90; i++) {
    const a = rand() * TURN;
    const d = Math.sqrt(rand());
    const x = 128 + Math.cos(a) * d * 78;
    const y = 138 + Math.sin(a) * d * 44;
    const r = (1.15 - d) * 34 + 14;
    const grad = g.createRadialGradient(x, y - r * 0.2, 0, x, y, r);
    grad.addColorStop(0, 'rgba(255,255,255,0.32)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  return new THREE.CanvasTexture(c);
}

/** Clouds lying round and under the island; they drift about it, and part before whoever flies through. */
function clouds(me: Realm): void {
  const N = 84;
  const rand = seeded(57);
  const at = new Float32Array(N * 4);
  const how = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    const low = i < 54;
    const size = low ? 46 + rand() * 44 : 20 + rand() * 24;
    // A sea of them below, and a broken ring just under the rim.
    const r = low ? me.radius * (0.35 + rand() * 1.75) : me.radius + size * 0.42 + rand() * 46;
    at.set([rand() * TURN, r, low ? -78 - rand() * 26 : -20 - rand() * 14, size], i * 4);
    how.set([rand() * TURN, (0.0012 + rand() * 0.0022) * (low ? 1 : 1.6), rand()], i * 3);
  }
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  geo.setAttribute('at', new THREE.InstancedBufferAttribute(at, 4));
  geo.setAttribute('how', new THREE.InstancedBufferAttribute(how, 3));
  geo.instanceCount = N;
  const m = new THREE.Mesh(geo, veil(
    { uTime: waterLight.uTime, uDay: waterLight.uDay, uSun: waterLight.uSun, tPuff: { value: puff() }, uMiddle: { value: me.center.clone() } },
    `attribute vec4 at; attribute vec3 how; uniform float uTime; uniform vec3 uMiddle, uSun;
    varying vec2 vUv; varying float vLit; varying float vNear;
    void main() {
      float a = at.x + uTime * how.y;
      vec3 p = uMiddle + vec3(cos(a) * at.y, at.z + sin(uTime * 0.07 + how.x) * 2.5, sin(a) * at.y);
      vec4 mvPosition = viewMatrix * vec4(p, 1.0);
      mvPosition.xy += vec2(position.x * (how.z > 0.5 ? 1.0 : -1.0) * 1.5, position.y) * at.w;
      vUv = position.xy + 0.5;
      vLit = dot(normalize(vec3(cos(a), 0.3, sin(a))), normalize(uSun)) * 0.5 + 0.5;
      vNear = smoothstep(8.0, 60.0, -mvPosition.z);
      gl_Position = projectionMatrix * mvPosition;
      #include <fog_vertex>
    }`,
    `uniform float uDay; uniform vec3 uSun; uniform sampler2D tPuff; varying vec2 vUv; varying float vLit; varying float vNear;
    void main() {
      float a = texture2D(tPuff, vUv).a;
      vec3 warm = mix(vec3(0.95, 0.55, 0.4), vec3(0.86, 0.9, 0.96), clamp(uSun.y * 2.5, 0.0, 1.0));
      vec3 col = mix(vec3(0.05, 0.06, 0.1), warm, uDay) * (0.42 + 0.34 * vLit + 0.3 * vUv.y);
      gl_FragColor = vec4(mix(fogColor, col, clear()), smoothstep(0.02, 0.9, a) * 0.8 * vNear);
    }`,
  ));
  m.frustumCulled = false;
  m.userData['far'] = true;
  me.group.add(m);
}

/** The rock the island rests on, hanging down into the clouds. */
function underside(me: Realm): void {
  const N = 72;
  const RINGS = 16;
  const rand = seeded(91);
  const bumps = Array.from({ length: 9 }, () => [Math.floor(2 + rand() * 11), rand() * TURN, 0.2 + rand() * 0.5] as const);
  const pos: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= RINGS; i++) {
    const k = i / RINGS;
    for (let j = 0; j < N; j++) {
      const a = (j / N) * TURN;
      let rough = 0;
      for (const [n, ph, w] of bumps) rough += Math.sin(a * n + ph + k * 5 * w) * w;
      const r = me.radius * (1 - k ** 1.35) * (1 + rough * 0.045 * Math.min(1, k * 5)) + (i === 1 ? 3 : 0);
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const rim = me.ground(me.center.x + Math.cos(a) * me.radius, me.center.z + Math.sin(a) * me.radius) - me.center.y;
      pos.push(x, i === 0 ? rim : rim * (1 - k) - 5 - k * 82 - rough * 4 * k, z);
    }
  }
  for (let i = 0; i < RINGS; i++) for (let j = 0; j < N; j++) {
    const a = i * N + j;
    const b = i * N + ((j + 1) % N);
    idx.push(a, b, a + N, b, b + N, a + N);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, surfaced(new THREE.MeshStandardMaterial({ color: 0x9a8880, roughness: 0.95, side: THREE.DoubleSide }), 'rock'));
  m.position.copy(me.center);
  m.receiveShadow = true;
  m.userData['far'] = m.userData['ground'] = true;
  me.group.add(m);
}

/** Streams that run over the edge and are gone in the air before they land. */
function falls(me: Realm): void {
  const turns = [0.35, 2.35, 4.4].map((a) => {
    // Not where people come and go.
    for (let i = 0; i < 20 && me.gates.some((g) => Math.abs(Math.atan2(Math.sin(a - Math.atan2(g.dir.z, g.dir.x)), Math.cos(a - Math.atan2(g.dir.z, g.dir.x)))) < 0.25); i++) a += 0.12;
    return a;
  });
  const water = new THREE.MeshStandardMaterial({ color: 0x6ab8d8, emissive: 0x1a5a78, emissiveIntensity: 0.35, roughness: 0.12, metalness: 0.2 });
  for (const a of turns) {
    const out = V(Math.cos(a), 0, Math.sin(a));
    const src = me.center.clone().addScaledVector(out, me.radius - 13);
    if (!me.obstacles.blocked(src.x, src.z, 4)) {
      pool(me, src, 3.6, 0xbfe8ff, water);
      me.obstacles.add(src.x, src.z, 3.2);
    }
    const wide = 5.5;
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    const across = V(-out.z, 0, out.x);
    // From the pool over the ground to the rim, then out and down.
    const line: THREE.Vector3[] = [];
    for (let d = -10; d <= 0; d += 2.5) {
      const p = me.center.clone().addScaledVector(out, me.radius + d);
      line.push(p.setY(me.ground(p.x, p.z) + 0.12));
    }
    const lip = line[line.length - 1];
    for (let k = 1; k <= 12; k++) line.push(lip.clone().addScaledVector(out, 1 + k * 0.75).setY(lip.y - (k / 12) ** 1.6 * 88));
    line.forEach((p, i) => {
      const w = wide * (0.5 + (i / line.length) * 1.1) * (i === 0 ? 0.6 : 1);
      for (const e of [-0.5, 0, 0.5]) {
        const q = p.clone().addScaledVector(across, e * w);
        if (i < 5 && e) q.y = me.ground(q.x, q.z) + 0.1;
        pos.push(q.x, q.y, q.z);
        uv.push(e + 0.5, i / (line.length - 1));
      }
      if (i) for (const e of [0, 1]) {
        const o = i * 3 + e;
        idx.push(o - 3, o - 2, o, o - 2, o + 1, o);
      }
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    const m = new THREE.Mesh(geo, veil(
      { uTime: waterLight.uTime, uDay: waterLight.uDay },
      `varying vec2 vUv; void main() { vUv = uv; vec4 mvPosition = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mvPosition; #include <fog_vertex>\n}`.replace(' #include', '\n#include'),
      `uniform float uTime, uDay; varying vec2 vUv;
      float h(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
      float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
      void main() {
        float s = n(vec2(vUv.x * 9.0, sqrt(vUv.y) * 16.0 - uTime * 2.6)) * 0.6 + n(vec2(vUv.x * 23.0, sqrt(vUv.y) * 30.0 - uTime * 4.2)) * 0.4;
        float side = smoothstep(0.0, 0.18, vUv.x) * smoothstep(1.0, 0.82, vUv.x);
        float a = side * mix(0.75, 0.35 + s * 0.6, smoothstep(0.2, 0.45, vUv.y)) * smoothstep(1.0, 0.45, vUv.y);
        vec3 col = mix(vec3(0.3, 0.62, 0.78), vec3(0.95, 1.0, 1.0), smoothstep(0.35, 0.75, s)) * (0.12 + uDay * 0.8);
        gl_FragColor = vec4(mix(fogColor, col, clear()), a);
      }`,
      { side: THREE.DoubleSide, forceSinglePass: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 },
    ));
    m.userData['far'] = true;
    me.group.add(m);
  }
}

function aerie(me: Realm): void {
  underside(me);
  falls(me);
  clouds(me);
  trees(me, 34, new THREE.MeshStandardMaterial({ color: 0xffb8c4, emissive: 0xd86a7a, emissiveIntensity: 0.25, roughness: 0.7 }), surfaced(new THREE.MeshStandardMaterial({ color: 0xe0d8cc, roughness: 0.8 }), 'bark'), 18);
  // Broken colonnades of the first who lived up here.
  const marble = 0xe8e0d4;
  const gold = 0xd8a850;
  const columns: THREE.Matrix4[] = [];
  const stumps: THREE.Matrix4[] = [];
  for (const c of scatter(me, 5, 26, me.walkRadius - 12, 11)) {
    const n = 6 + Math.floor(me.rand() * 3);
    const a0 = me.rand() * TURN;
    for (let i = 0; i < n; i++) {
      const a = a0 + (i / n) * TURN * 0.8;
      const p = V(c.x + Math.cos(a) * 6.5, 0, c.z + Math.sin(a) * 6.5);
      if (me.obstacles.blocked(p.x, p.z, 1.1) || !me.contains(p.x, p.z, 2)) continue;
      p.y = me.height(p.x, p.z) - 0.15;
      (me.rand() < 0.65 ? columns : stumps).push(mtx(me, p, 0.9 + me.rand() * 0.25, undefined, 0.06));
      me.obstacles.add(p.x, p.z, 0.75);
    }
  }
  instanced(me, shape('apart:column', (s) => {
    s.box([1.5, 0.4, 1.5], marble, [0, 0.2, 0]).rod(0.44, 0.52, 5.4, marble, [0, 3.1, 0], undefined, 12);
    for (let k = 0; k < 10; k++) s.rod(0.05, 0.05, 5.3, 0xcfc6b8, [Math.cos(k * 0.628) * 0.48, 3.1, Math.sin(k * 0.628) * 0.48], undefined, 4);
    s.ring(0.52, 0.09, gold, [0, 5.75, 0], [Math.PI / 2, 0, 0]).box([1.35, 0.35, 1.35], marble, [0, 6, 0]);
  }), PAINT_INSTANCED, columns);
  instanced(me, shape('apart:stump', (s) => {
    s.box([1.5, 0.4, 1.5], marble, [0, 0.2, 0]).rod(0.48, 0.52, 1.5, marble, [0, 1.1, 0], undefined, 12).gem(0.45, marble, [0.1, 1.85, 0], [1, 0.5, 0.9]);
    s.rod(0.44, 0.44, 1.9, 0xdcd4c8, [1.2, 0.42, 0.6], [Math.PI / 2, 0, 0.7], 12);
  }), PAINT_INSTANCED, stumps);
  // Kites and streamers on tall poles, all of them out on the wind.
  const poles: THREE.Matrix4[] = [];
  const flags: THREE.Matrix4[] = [];
  for (const p of scatter(me, 18, 16, me.walkRadius - 2, 7)) {
    const s = 0.85 + me.rand() * 0.5;
    const m = mtx(me, p, s, me.rand() * 0.6 + 0.2);
    poles.push(m);
    flags.push(m);
    me.obstacles.add(p.x, p.z, 0.3);
  }
  instanced(me, shape('apart:pole', (s) => {
    s.rod(0.05, 0.1, 7.4, 0xc8b89a, [0, 3.6, 0], undefined, 7).ball(0.16, gold, [0, 7.4, 0], 1, 1, 8).rod(0.24, 0.3, 0.3, marble, [0, 0.12, 0], undefined, 8);
  }), PAINT_INSTANCED, poles);
  const sheet = new THREE.PlaneGeometry(3.4, 1, 14, 2).translate(1.75, 6.7, 0);
  const wave = new THREE.InstancedMesh(sheet, streamers(), flags.length);
  const tone = new THREE.Color();
  flags.forEach((m, i) => {
    wave.setMatrixAt(i, me.gives(m.elements[12], m.elements[14], 0.4) ? m.clone().scale(V(0, 0, 0)) : m);
    wave.setColorAt(i, tone.set([0xffc4a8, 0x7ab0e8, 0xf0d070, 0xf0f0f4][i % 4]));
  });
  wave.computeBoundingSphere();
  me.group.add(wave);
  crystals(me, 10, 0xffd8b0, 22, 0.8);
  // Lesser islands about it, each with a tree and a stone of its own.
  const rock = 0x94847c;
  const isle = shape('apart:islet', (s) => {
    s.add(new THREE.ConeGeometry(5, 9, 9, 3), rock, [0, -4.6, 0], [Math.PI, 0, 0]);
    s.add(new THREE.CylinderGeometry(4.6, 5.1, 1, 11), 0x8aa860, [0, 0, 0]);
    s.rod(0.16, 0.3, 3, 0xd8d0c4, [0.8, 2, 0.4], [0.06, 0, 0.1], 6);
    for (const [x, y, z, r] of [[0.6, 4, 0.4, 1.5], [1.6, 3.5, 0.7, 1], [0, 3.6, -0.5, 1.1]] as const) s.ball(r, 0xf0a8b4, [x, y, z], [1, 0.75, 1], 1, 8);
    s.gem(0.8, 0xb0a498, [-2.2, 0.8, -1], [1, 1.2, 0.8]).gem(0.5, 0xb0a498, [-1.5, 0.6, 1.4]);
  });
  for (let i = 0; i < 9; i++) {
    const a0 = (i / 9) * TURN + me.rand() * 0.4;
    const r = me.radius + 32 + me.rand() * 62;
    const h = -14 + me.rand() * 46;
    const m = painted(isle);
    // (Shadows fall on the island only from what is over it.)
    m.castShadow = false;
    m.scale.setScalar(0.7 + me.rand() * 1.5);
    m.userData['far'] = true;
    me.group.add(m);
    const ph = me.rand() * 9;
    me.animated.push((t) => {
      const a = a0 + t * 0.0016;
      m.position.set(me.center.x + Math.cos(a) * r, me.center.y + h + Math.sin(t * 0.22 + ph) * 1.6, me.center.z + Math.sin(a) * r);
      m.rotation.y = ph + t * 0.012;
    });
  }
  // Rings that turn with the wind, high over the shrine.
  const loom = new THREE.Group();
  loom.position.copy(me.shrine).setY(me.shrine.y + 30);
  loom.userData['far'] = true;
  const rings = [15, 12, 9.4].map((r, i) => {
    const ring = painted(shape(`apart:loom${i}`, (s) => {
      s.ring(r, 0.34, gold, undefined, undefined, 1, 64);
      for (let k = 0; k < 12; k++) s.gem(0.75, i % 2 ? 0xffc4a8 : 0xbfe0ff, [Math.cos((k / 12) * TURN) * r, Math.sin((k / 12) * TURN) * r, 0], [0.6, 1.3, 0.6], [0, 0, (k / 12) * TURN - Math.PI / 2], 1.5);
    }), false);
    loom.add(ring);
    return ring;
  });
  me.group.add(loom);
  me.animated.push((t) => rings.forEach((r, i) => r.rotation.set(t * (0.11 + i * 0.05) + i, t * (0.17 - i * 0.04), 0)));
  me.emitters.push({ pos: me.shrine.clone(), kind: 'mote', rate: 5 });
}

/** Cloth on a pole, streaming out along +x and rippling. */
function streamers(): THREE.ShaderMaterial {
  return veil(
    { uTime: waterLight.uTime, uDay: waterLight.uDay },
    `uniform float uTime; varying vec3 vTone; varying float vShade;
    void main() {
      vec3 p = position;
      float k = p.x / 3.4;
      float ph = uTime * 5.0 - p.x * 2.4 + instanceMatrix[3].x;
      p.y = 6.7 + (p.y - 6.7) * (1.0 - k * 0.65) - k * k * 0.5 + sin(ph * 0.6) * k * 0.12;
      p.z += sin(ph) * 0.24 * k;
      vShade = 0.72 + 0.28 * cos(ph);
      vTone = instanceColor;
      vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(p, 1.0);
      gl_Position = projectionMatrix * mvPosition;
      #include <fog_vertex>
    }`,
    `uniform float uDay; varying vec3 vTone; varying float vShade;
    void main() { gl_FragColor = vec4(mix(fogColor, vTone * vShade * (0.12 + uDay * 0.8), clear()), 1.0); }`,
    { transparent: false, depthWrite: true, side: THREE.DoubleSide },
  );
}

// --------------------------------------------------------------------- the under-earth

/** Rock seen from inside: vertices on rings, joined where `open` doesn't say there is a way through. */
function hollow(rings: THREE.Vector3[][], open: (p: THREE.Vector3) => boolean, inward: boolean, tint: (p: THREE.Vector3) => THREE.Color): THREE.BufferGeometry {
  const N = rings[0].length;
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  for (const ring of rings) for (const p of ring) {
    pos.push(p.x, p.y, p.z);
    tint(p).toArray(col, col.length);
  }
  const mid = V(0, 0, 0);
  const face = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, i: number, j: number, k: number) => {
    if (open(mid.copy(a).add(b).add(c).divideScalar(3))) return;
    if (inward) idx.push(i, k, j);
    else idx.push(i, j, k);
  };
  for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < N; j++) {
    const j1 = (j + 1) % N;
    const [a, b, c, d] = [i * N + j, i * N + j1, (i + 1) * N + j, (i + 1) * N + j1];
    face(rings[i][j], rings[i][j1], rings[i + 1][j], a, b, c);
    face(rings[i][j1], rings[i + 1][j1], rings[i + 1][j], b, d, c);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** Rough noise that is the same on both sides of a seam. */
const craggy = (x: number, y: number, z: number) =>
  Math.sin(x * 0.13 + Math.sin(z * 0.09) * 2) * Math.cos(z * 0.12 + y * 0.07) * 0.6 + Math.sin(x * 0.31 + z * 0.27 + y * 0.35) * 0.28 + Math.sin(x * 0.71 - z * 0.63 + y * 0.8) * 0.12;

function under(me: Realm): void {
  const { x: sx, z: sz, top, foot, r: sr, tunnels } = descent(me);
  const stone = surfaced(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }), 'rock');
  const tone = new THREE.Color();
  const [dark, mid, green] = [new THREE.Color(0x4a4458), new THREE.Color(0x8a7c9c), new THREE.Color(0x3f8a78)];
  const tint = (p: THREE.Vector3) => {
    const k = craggy(p.x, p.y, p.z);
    return tone.copy(dark).lerp(mid, 0.5 + k * 0.5).lerp(green, Math.max(0, craggy(p.z * 0.5, p.x * 0.4, p.y) - 0.35) * 1.1);
  };
  const ways = tunnels.map((t) => new THREE.CatmullRomCurve3(t));
  const lines = ways.map((w) => w.getSpacedPoints(40));
  const bore = (p: THREE.Vector3, r: number) => lines.some((l) => l.some((q) => q.distanceToSquared(p) < r * r));
  skirt(me, 9, 3, () => 0);
  // The vault.
  const N = 128;
  const reach = me.radius + 7.9;
  const vault: THREE.Vector3[][] = [];
  for (let i = 0; i <= 34; i++) {
    // Closer together toward the wall, where it is steep.
    const d = reach * Math.sin((i / 34) * (Math.PI / 2));
    vault.push(Array.from({ length: N }, (_, j) => {
      const a = (j / N) * TURN;
      const p = V(me.center.x + Math.cos(a) * d, me.center.y + roofAt(me.radius, d), me.center.z + Math.sin(a) * d);
      const k = craggy(p.x, p.y, p.z);
      // Bulges reach in, never so far that people or the camera would meet them.
      const drop = (2.2 + k * 2.2) * smooth(0, 14, p.y - me.center.y);
      p.y -= drop;
      const inn = (1 + k) * 1.2 * smooth(0.55, 1, d / reach);
      p.x -= Math.cos(a) * inn;
      p.z -= Math.sin(a) * inn;
      return p;
    }));
  }
  const roof = new THREE.Mesh(hollow(vault, (p) => bore(p, 6.1), true, tint), stone);
  roof.receiveShadow = true;
  roof.userData['far'] = roof.userData['ground'] = true;
  me.group.add(roof);
  // The tunnels, and the shaft they lead to.
  const inShaft = (p: THREE.Vector3) => Math.hypot(p.x - sx, p.z - sz) < sr - 0.6 || (me.distToCenter(p) < me.radius + 1.5);
  const lampsAt: THREE.Vector3[] = [];
  for (const way of ways) {
    const n = Math.ceil(way.getLength() / 3);
    const { tangents } = way.computeFrenetFrames(n, false);
    const rings = way.getSpacedPoints(n).map((c, i) => {
      const side = V(-tangents[i].z, 0, tangents[i].x).normalize();
      const up = V(0, 1, 0);
      if (i % 4 === 2 && !inShaft(c)) lampsAt.push(c.clone().addScaledVector(side, i % 8 === 2 ? 5 : -5).setY(c.y + 1.2));
      return Array.from({ length: 18 }, (_, j) => {
        const a = (j / 18) * TURN;
        const p = c.clone().addScaledVector(side, Math.cos(a) * 6.2).addScaledVector(up, Math.sin(a) * (Math.sin(a) < 0 ? 5 : 6.4));
        const k = craggy(p.x, p.y, p.z) * 0.8;
        return p.addScaledVector(side, -Math.cos(a) * k).addScaledVector(up, -Math.sin(a) * k);
      });
    });
    const m = new THREE.Mesh(hollow(rings, inShaft, true, tint), stone.clone());
    m.material.side = THREE.DoubleSide;
    m.userData['ground'] = true;
    me.group.add(m);
  }
  const wall = Array.from({ length: 48 }, (_, i) => {
    const y = foot - 6 + (i / 47) * (top - 1 - foot + 6);
    return Array.from({ length: 24 }, (_, j) => {
      const a = (j / 24) * TURN;
      const r = sr + 0.8 + craggy(Math.cos(a) * 20 + sx, y, Math.sin(a) * 20) * 0.9;
      return V(sx + Math.cos(a) * r, y, sz + Math.sin(a) * r);
    });
  });
  const shaft = new THREE.Mesh(hollow(wall, (p) => p.y < foot + 9 && bore(p, 5.9), false, tint), stone.clone());
  shaft.material.side = THREE.DoubleSide;
  shaft.userData['ground'] = shaft.userData['far'] = true;
  me.group.add(shaft);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(sr + 1.5, 24).rotateX(-Math.PI / 2), surfaced(new THREE.MeshStandardMaterial({ color: 0x3a3446, roughness: 1 }), 'rock'));
  floor.position.set(sx, foot - 5, sz);
  floor.userData['ground'] = true;
  me.group.add(floor);
  // Rings of light all the way down, and a rail for the carts winding round them.
  const rings: THREE.Matrix4[] = [];
  for (let y = foot + 8; y < top - 8; y += 15) rings.push(new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(sx, y, sz));
  const ringGlow = glowMat(me.def.color, 2.2);
  const hoops = new THREE.InstancedMesh(new THREE.TorusGeometry(sr - 0.1, 0.13, 6, 40), ringGlow, rings.length);
  rings.forEach((m, i) => hoops.setMatrixAt(i, m));
  hoops.computeBoundingSphere();
  me.group.add(hoops);
  const rail = new THREE.CatmullRomCurve3(Array.from({ length: 140 }, (_, i) => {
    const k = i / 139;
    return V(sx + Math.cos(k * TURN * 9) * (sr - 1.1), foot - 4 + k * (top - foot - 2), sz + Math.sin(k * TURN * 9) * (sr - 1.1));
  }));
  me.group.add(new THREE.Mesh(new THREE.TubeGeometry(rail, 700, 0.09, 4), new THREE.MeshStandardMaterial({ color: 0x8a7048, roughness: 0.5, metalness: 0.6 })));
  maw(me, sx, sz, top, sr);

  // The great crystal in the roof: what they have for a sun.
  const heart = new THREE.Group();
  heart.position.copy(me.shrine).setY(me.center.y + roofAt(me.radius, 0) - 5);
  heart.userData['far'] = true;
  const glass = new THREE.MeshStandardMaterial({ color: 0x9cf0c0, emissive: 0x5affb0, emissiveIntensity: 2.2, roughness: 0.15 });
  const spike = model('crystal') ?? new THREE.OctahedronGeometry(1, 0).scale(0.35, 1.5, 0.35).translate(0, 1.1, 0);
  for (let i = 0; i < 17; i++) {
    const m = new THREE.Mesh(spike, glass);
    const a = i * 2.4;
    const lean = i ? 0.25 + (i % 4) * 0.24 : 0;
    m.rotation.set(Math.PI + Math.cos(a) * lean, a, Math.sin(a) * lean);
    m.position.set(Math.cos(a) * Math.sqrt(i) * 1.5, 1.5, Math.sin(a) * Math.sqrt(i) * 1.5);
    m.scale.setScalar(i ? 3 + (i % 5) * 1.1 : 8.5);
    heart.add(m);
  }
  me.group.add(heart);
  me.animated.push((t) => (glass.emissiveIntensity = 2 + Math.sin(t * 0.4) * 0.5));

  // Stone that hangs, and stone that stands under it.
  const drip = shape('apart:drip', (s) => {
    const rand = seeded(3);
    for (let k = 0; k < 6; k++) {
      const h = 6.5 - k * 0.8;
      s.rod(0.5 - k * 0.05, 0.05, h, k % 2 ? 0x6a6078 : 0x5a5068, [Math.cos(k * 2.4) * 0.35 * k ** 0.6, -h / 2, Math.sin(k * 2.4) * 0.35 * k ** 0.6], [rand() * 0.06, 0, rand() * 0.06], 7);
      s.ring(0.42 - k * 0.045, 0.05, 0x746a84, [Math.cos(k * 2.4) * 0.35 * k ** 0.6, -h * 0.25, Math.sin(k * 2.4) * 0.35 * k ** 0.6], [Math.PI / 2, 0, 0], 1, 8);
    }
  });
  const hang: THREE.Matrix4[] = [];
  const threads: THREE.Matrix4[] = [];
  for (let i = 0; i < 260; i++) {
    const a = me.rand() * TURN;
    const d = Math.sqrt(me.rand()) * me.radius * 0.94;
    const p = V(me.center.x + Math.cos(a) * d, 0, me.center.z + Math.sin(a) * d);
    const y = me.center.y + roofAt(me.radius, d);
    const free = y - me.height(p.x, p.z);
    if (free < 17) continue;
    if (i < 130) {
      const s = 0.8 + me.rand() * 2;
      hang.push(mtx(me, p.setY(y - 0.4), V(s, Math.min(s * 1.2, free / 16), s)));
    } else for (let k = 0; k < 4; k++) threads.push(mtx(me, V(p.x + (me.rand() - 0.5) * 6, y - 3, p.z + (me.rand() - 0.5) * 6), V(1, Math.min(1.7, free / 26) * (0.5 + me.rand() * 0.6), 1)));
  }
  instanced(me, drip, PAINT_INSTANCED, hang, false);
  // Glow-worms' threads, beaded with light.
  const worms = glowMat(0x7affd8, 1.7, 0.8);
  instanced(me, shape('apart:thread', (s) => {
    s.box([0.025, 9, 0.025], 0x3a8a78, [0, -4.5, 0]);
    for (let k = 0; k < 9; k++) s.gem(0.07 + (k === 8 ? 0.05 : 0), 0xffffff, [0, -1 - k, 0], [1, 1.5, 1]);
  }), Object.assign(worms, { vertexColors: true }), threads, false);
  const stand: THREE.Matrix4[] = [];
  for (const p of scatter(me, 46, 18, me.walkRadius - 1, 6)) {
    const s = 0.5 + me.rand() * 0.9;
    stand.push(new THREE.Matrix4().makeRotationX(Math.PI).premultiply(mtx(me, p.setY(p.y - 0.3), s)));
    me.obstacles.add(p.x, p.z, 0.95 * s);
  }
  instanced(me, drip, PAINT_INSTANCED, stand);

  // Mushrooms as tall as trees.
  const stalk = shape('apart:shroom', (s) => {
    s.tube([[0, -0.4, 0], [0.12, 2, 0.05], [-0.06, 4.2, 0], [0, 6.2, 0]], 0.42, 0xd8ccc0, 9);
    s.rod(0.42, 0.75, 1, 0xc4b8ac, [0, 0.2, 0], undefined, 9).ring(0.6, 0.13, 0xe8dccc, [0, 4.7, 0], [Math.PI / 2, 0, 0], 1, 14);
    s.add(new THREE.SphereGeometry(3.1, 22, 8, 0, TURN, 0, Math.PI / 2), 0xffffff, [0, 5.7, 0], [0, 0, 0], [1, 0.62, 1]);
  });
  // The gills and the spots shine.
  const shine = shape('apart:shroom-glow', (s) => {
    s.add(new THREE.ConeGeometry(3.02, 0.5, 26, 1, true), 0x88ffe0, [0, 5.95, 0], [0, 0, 0], 1, 0.55);
    for (let k = 0; k < 26; k++) s.box([0.05, 0.3, 2.3], 0xb8fff0, [Math.sin(k * 0.2417) * 1.75, 5.72, Math.cos(k * 0.2417) * 1.75], [0.1, k * 0.2417, 0], 1.1);
    for (let k = 0; k < 13; k++) {
      const a = k * 2.4;
      const e = 0.25 + (k / 13) * 1.05;
      s.ball(0.2 + (k % 3) * 0.1, 0xd8fff4, [Math.cos(a) * Math.sin(e) * 3.08, 5.7 + Math.cos(e) * 1.93, Math.sin(a) * Math.sin(e) * 3.08], [1, 0.45, 1], 1.3, 6);
    }
  });
  const tall: THREE.Matrix4[] = [];
  const low: THREE.Matrix4[] = [];
  for (const p of scatter(me, 40, 16, me.walkRadius - 3, 9)) {
    const s = 0.65 + me.rand() * 1.15;
    const m = mtx(me, p.clone().setY(p.y - 0.1), s, undefined, 0.12);
    tall.push(m);
    me.obstacles.add(p.x, p.z, 0.7 * s);
    for (let k = 0; k < 6; k++) {
      const a = me.rand() * TURN;
      const d = 1.6 + me.rand() * 3;
      const q = V(p.x + Math.cos(a) * d, 0, p.z + Math.sin(a) * d);
      q.y = me.height(q.x, q.z) - 0.02;
      low.push(mtx(me, q, 0.07 + me.rand() * 0.1, undefined, 0.3));
    }
  }
  const caps = [0xb05a8a, 0x5a7ac0, 0x3a9a8a, 0xc08048];
  const gills = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
  tinted(me, stalk, tall, caps);
  tinted(me, stalk, low, caps, PAINT_INSTANCED, false);
  instanced(me, shine, gills, tall, false);
  instanced(me, shine, gills, low, false);
  for (const p of tall.slice(0, 8)) me.emitters.push({ pos: V(p.elements[12], p.elements[13] + 5, p.elements[14]), kind: 'mote', rate: 1.5 });

  crystals(me, 26, 0x5affb0, 15, 1.3);
  crystals(me, 14, 0xb07aff, 20, 1);
  const lit = new THREE.MeshStandardMaterial({ color: 0x0a3a3a, emissive: 0x1ad8b0, emissiveIntensity: 1.1, roughness: 0.1 });
  for (const p of scatter(me, 5, 28, me.walkRadius - 9, 12)) {
    const size = 3 + me.rand() * 4;
    pool(me, p, size, 0x7affd8, lit);
    me.emitters.push({ pos: p.clone(), kind: 'mote', rate: 2 });
  }
  // Lamps along the tunnels.
  const lamp = glowMat(0xffc878, 3);
  registerNightGlow(lamp);
  const posts = new THREE.InstancedMesh(new THREE.SphereGeometry(0.24, 8, 6), lamp, lampsAt.length);
  lampsAt.forEach((p, i) => posts.setMatrixAt(i, new THREE.Matrix4().setPosition(p)));
  posts.computeBoundingSphere();
  me.group.add(posts);
}

/** The Maw: a stack of black rock standing in the sea, hollow to the bottom of the world. */
function maw(me: Realm, x: number, z: number, top: number, r: number): void {
  const g = new THREE.Group();
  g.name = 'maw';
  const N = 40;
  const profile: [number, number][] = [[40, SEA_LEVEL - 46], [27, SEA_LEVEL - 14], [19, SEA_LEVEL + 1], [15.5, SEA_LEVEL + 9], [12.5, SEA_LEVEL + 16], [11, top], [r + 0.7, top - 0.6], [r + 0.4, SEA_LEVEL - 4]];
  const at = profile.map(([rr, y], i) => Array.from({ length: N }, (_, j) => {
    const a = (j / N) * TURN;
    const k = craggy(Math.cos(a) * 26, y * 0.6, Math.sin(a) * 26);
    const rough = i < 6 ? 1 + k * 0.2 : 1;
    return V(Math.cos(a) * rr * rough, y + (i > 1 && i < 7 ? k * 2.6 : 0), Math.sin(a) * rr * rough);
  }));
  const tone = new THREE.Color();
  const rock = new THREE.Mesh(hollow(at, () => false, false, (p) => tone.set(0x4a4450).lerp(new THREE.Color(0x26222c), 0.5 + craggy(p.x, p.y, p.z) * 0.5)), surfaced(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true, side: THREE.DoubleSide }), 'rock'));
  rock.castShadow = rock.receiveShadow = true;
  g.add(rock);
  // Horns of rock leaning in over the mouth, and what glows down there.
  const horns = painted(shape('apart:horns', (s) => {
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * TURN + 0.3;
      const [c, d] = [Math.cos(a), Math.sin(a)];
      const h = 9 + (k % 3) * 4;
      s.tube([[c * 15, 0, d * 15], [c * 15.5, h * 0.5, d * 15.5], [c * 12.5, h, d * 12.5]], 1.5 - (k % 3) * 0.25, 0x3c3644, 6);
      s.gem(1.6, 0x4a4454, [c * 12, h + 0.6, d * 12], [0.8, 2, 0.8], [d * 0.5, 0, -c * 0.5]);
      s.gem(1.3, 0x7affd8, [c * 15.2, 1.2, d * 15.2], [0.7, 2.1, 0.7], [0.2, a, 0.2], 1.6);
    }
  }));
  horns.position.y = SEA_LEVEL + 8;
  g.add(horns);
  const eye = new THREE.Mesh(new THREE.CircleGeometry(r + 0.6, 40).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    uniforms: { uTime: waterLight.uTime, uColor: { value: new THREE.Color(me.def.color) } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform float uTime; uniform vec3 uColor; varying vec2 vUv;
      void main() { vec2 p = vUv * 2.0 - 1.0; float d = length(p); float a = atan(p.y, p.x);
        float s = 0.5 + 0.5 * sin(a * 3.0 + d * 9.0 - uTime * 1.3);
        gl_FragColor = vec4(uColor * (0.03 + 0.5 * s * smoothstep(0.15, 1.0, d) * (1.0 - d * 0.6)), 1.0); }`,
  }));
  eye.position.y = SEA_LEVEL + 3;
  eye.name = 'eye';
  g.add(eye);
  g.position.set(x, 0, z);
  g.userData['bounds'] = new THREE.Sphere(V(x, SEA_LEVEL, z), 62);
  me.outworks = g;
  me.group.parent!.add(g);
}

export const SCENERY_APART: Partial<Record<Theme, (me: Realm) => void>> = { abyss, aerie, under };
