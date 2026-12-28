import * as THREE from 'three';
import type { Rig } from './character';
import type { RaceDef } from './races';
import { model } from '../drawing/models';
import { wings } from './wings';

/** The parts of the simple citizen body that a race reshapes (see buildLite in lite.ts). */
export interface LiteParts {
  root: THREE.Group;
  body: THREE.Group;
  head: THREE.Mesh;
  armL: THREE.Group;
  armR: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
  hip: number;
  lean: number;
}

export interface Look {
  /** A demon's tail, swayed by the owner while alive. */
  tail: THREE.Object3D | null;
}

const UP = new THREE.Vector3(0, 1, 0);
const shared = <T extends THREE.BufferGeometry>(g: T): T => {
  g.userData['shared'] = true;
  return g;
};
const GEO = {
  cone: shared(new THREE.ConeGeometry(1, 1, 7)),
  eye: shared(new THREE.SphereGeometry(1, 8, 6)),
  tail: shared(
    new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, -0.22, -0.16), new THREE.Vector3(0, -0.42, -0.4),
        new THREE.Vector3(0, -0.36, -0.66), new THREE.Vector3(0, -0.2, -0.78),
      ]),
      16, 0.026, 6,
    ),
  ),
};

const mats = new Map<string, THREE.MeshStandardMaterial>();
/** Shared materials for race features, one per colour (never disposed with a body). */
function mat(color: number, opts: { glow?: boolean; rough?: number } = {}): THREE.MeshStandardMaterial {
  const k = `${color}|${opts.glow ? 1 : 0}|${opts.rough ?? 0.6}`;
  let m = mats.get(k);
  if (!m) {
    m = opts.glow
      ? new THREE.MeshStandardMaterial({ color: 0x111111, emissive: color, emissiveIntensity: 3 })
      : new THREE.MeshStandardMaterial({ color, roughness: opts.rough ?? 0.6 });
    m.userData['shared'] = true;
    mats.set(k, m);
  }
  return m;
}

const HAIR = [0x6b4a2b, 0x8a3b1e, 0x9a9a9a, 0x3a2a1a, 0xc9a35a, 0xd8d0c8];

interface Head {
  parent: THREE.Object3D;
  /** Skull centre in the parent's space and its radius: features are placed in skull units. */
  c: THREE.Vector3;
  R: number;
  /** A hood covers the crown (fighters), so horns sit higher. */
  hooded: boolean;
}

/** A cone (or a cone-shaped library part) from `base` (skull units) pointing along `dir`, `h` long and `r` wide (skull units). */
function spike(h: Head, base: [number, number, number], dir: [number, number, number], len: number, r: number, m: THREE.Material, part = ''): THREE.Mesh {
  const d = new THREE.Vector3(...dir).normalize();
  const mesh = new THREE.Mesh(model(part) ?? GEO.cone, m);
  mesh.scale.set(r * h.R, len * h.R, r * h.R);
  mesh.quaternion.setFromUnitVectors(UP, d);
  mesh.position.set(...base).multiplyScalar(h.R).add(h.c).addScaledVector(d, (len * h.R) / 2);
  mesh.castShadow = true;
  h.parent.add(mesh);
  return mesh;
}

function features(h: Head, race: RaceDef, skin: number, rand: () => number): void {
  const skinM = mat(skin);
  for (const s of [-1, 1]) {
    switch (race.id) {
      case 'elf':
        // Without a hood to hold them up, bare ears sweep out sideways.
        spike(h, [s * 0.92, 0.05, -0.1], [s, h.hooded ? 0.6 : 0.3, -0.4], h.hooded ? 1.5 : 1.2, 0.26, skinM);
        break;
      case 'halfelf':
        spike(h, [s * 0.92, 0.02, -0.08], [s, h.hooded ? 0.45 : 0.2, -0.35], h.hooded ? 0.9 : 0.75, 0.24, skinM);
        break;
      case 'orc':
        spike(h, [s * 0.36, -0.55, 0.78], [s * 0.25, 1, 0.25], 0.55, 0.14, mat(0xf2ead0, { rough: 0.4 }));
        break;
      case 'troll':
        spike(h, [s * 0.32, -0.6, 0.78], [s * 0.15, 1, 0.3], 0.38, 0.12, mat(0xe6dcc0, { rough: 0.4 }));
        break;
      case 'demon': {
        const horn = mat(0x1c1418, { rough: 0.35 });
        const y = h.hooded ? 1.25 : 0.8;
        const a = spike(h, [s * 0.5, y, 0.2], [s * 0.45, 1, -0.45], 1.2, 0.26, horn, 'race_horn');
        // Curl the tip backwards.
        const tip = new THREE.Vector3(0, 0.5, 0).applyQuaternion(a.quaternion).multiplyScalar(a.scale.y).add(a.position);
        const d = new THREE.Vector3(s * 0.15, 0.4, -1).normalize();
        const t = new THREE.Mesh(GEO.cone, horn);
        t.scale.set(0.16 * h.R, 0.7 * h.R, 0.16 * h.R);
        t.quaternion.setFromUnitVectors(UP, d);
        t.position.copy(tip).addScaledVector(d, 0.3 * h.R);
        h.parent.add(t);
        break;
      }
    }
    if (race.id === 'merfolk') {
      // Three rays of a fin at each cheek.
      for (let k = 0; k < 3; k++) {
        const ray = spike(h, [s * 0.88, 0.2 - k * 0.3, -0.1], [s, 0.55 - k * 0.6, -0.75], 1.15 - k * 0.2, 0.22, mat(k % 2 ? 0x2a6a80 : 0x3a8a98, { rough: 0.35 }));
        ray.scale.z *= 0.3;
      }
    } else if (race.id === 'skyfolk') {
      for (let k = 0; k < 2; k++) spike(h, [s * 0.86, 0.25 + k * 0.25, -0.15], [s * 0.7, 0.8, -0.9], 1 - k * 0.2, 0.2, mat(k ? 0xf4ece0 : 0xe0a884, { rough: 0.9 })).scale.x *= 0.4;
    } else if (race.id === 'deepfolk') spike(h, [s * 0.85, 0.05, -0.05], [s, 0.35, -0.15], 1.35, 0.46, skinM).scale.z *= 0.35;
    // Bare-headed citizens: some peoples' eyes catch the light.
    if (!h.hooded && (race.id === 'demon' || race.id === 'troll' || race.id === 'deepfolk')) {
      const eye = new THREE.Mesh(GEO.eye, mat(race.id === 'demon' ? 0xff3a1a : race.id === 'deepfolk' ? 0x9cf0c0 : 0xffd24a, { glow: true }));
      eye.scale.setScalar(0.11 * h.R);
      eye.position.set(s * 0.36, 0.12, 0.9).multiplyScalar(h.R).add(h.c);
      h.parent.add(eye);
    }
  }
  if (race.id === 'dwarf') spike(h, [0, -0.05, 0.62], [0, -1, 0.22], 1.6, 0.78, mat(HAIR[Math.floor(rand() * HAIR.length)], { rough: 0.9 }), 'race_beard');
  if (race.id === 'merfolk') spike(h, [0, h.hooded ? 1.05 : 0.8, -0.25], [0, 0.9, -0.8], 1.3, 0.5, mat(0x3a8a98, { rough: 0.35 })).scale.x *= 0.2;
  if (race.id === 'troll') spike(h, [0, -0.1, 0.85], [0, -0.3, 1], 0.75, 0.28, skinM);
}

/** Build proportions per race: legs (length, width), arms (width, length), chest and head width, hunch. */
function shape(race: RaceDef) {
  switch (race.id) {
    case 'elf': return { ly: 1.06, lw: 0.95, aw: 0.92, al: 1.04, chest: 0.9, head: 0.95, lean: 0 };
    case 'halfelf': return { ly: 1.03, lw: 1, aw: 0.97, al: 1.02, chest: 0.95, head: 1, lean: 0 };
    case 'dwarf': return { ly: 0.68, lw: 1.22, aw: 1.2, al: 0.92, chest: 1.25, head: 1.08, lean: 0.04 };
    case 'orc': return { ly: 1, lw: 1.12, aw: 1.18, al: 1.05, chest: 1.28, head: 1.12, lean: 0.1 };
    case 'troll': return { ly: 0.92, lw: 1.25, aw: 1.25, al: 1.3, chest: 1.2, head: 1.1, lean: 0.32 };
    case 'demon': return { ly: 1.02, lw: 1, aw: 1.02, al: 1, chest: 1.05, head: 1, lean: 0.02 };
    case 'merfolk': return { ly: 1.03, lw: 0.95, aw: 0.95, al: 1.05, chest: 0.95, head: 0.97, lean: 0 };
    case 'skyfolk': return { ly: 1.05, lw: 0.92, aw: 0.92, al: 1.02, chest: 0.92, head: 0.96, lean: 0 };
    case 'deepfolk': return { ly: 0.82, lw: 1.1, aw: 1.08, al: 1.08, chest: 1.08, head: 1.1, lean: 0.12 };
    default: return null;
  }
}

function tail(parent: THREE.Object3D, y: number, z: number, skin: number): THREE.Object3D {
  const g = new THREE.Group();
  g.position.set(0, y, z);
  const m = new THREE.Mesh(GEO.tail, mat(skin));
  m.castShadow = true;
  g.add(m);
  const tip = new THREE.Mesh(GEO.cone, mat(0x1c1418, { rough: 0.35 }));
  tip.scale.set(0.06, 0.12, 0.02);
  tip.position.set(0, -0.17, -0.82);
  tip.rotation.x = -1.2;
  g.add(tip);
  parent.add(g);
  return g;
}

/** Reshape and decorate a fighter's rig for its race. */
export function dressRig(r: Rig, race: RaceDef, skin: number, rand: () => number = Math.random): Look {
  const s = shape(race);
  if (s) {
    r.legL.scale.set(s.lw, s.ly, s.lw);
    r.legR.scale.set(s.lw, s.ly, s.lw);
    r.armL.scale.set(s.aw, s.al, s.aw);
    r.armR.scale.set(s.aw, s.al, s.aw);
    r.chest.scale.x *= s.chest;
    r.skull.scale.x = s.head;
    // Leg length from the hip joint to the sole is about 0.94.
    r.hip = 0.98 - 0.94 * (1 - s.ly);
    r.lean = s.lean;
  }
  features({ parent: r.head, c: new THREE.Vector3(0, 0.12, 0), R: 0.13, hooded: true }, race, skin, rand);
  if (race.id === 'skyfolk') r.torso.add(wings(0.36, -0.17, 0.62));
  return { tail: race.id === 'demon' ? tail(r.body, -0.02, -0.15, skin) : null };
}

/** Reshape and decorate a citizen's simple body for its race. */
export function dressLite(l: LiteParts, race: RaceDef, skin: number, rand: () => number = Math.random): Look {
  const s = shape(race);
  if (s) {
    l.legL.scale.set(s.lw, s.ly, s.lw);
    l.legR.scale.set(s.lw, s.ly, s.lw);
    l.armL.scale.set(s.aw, s.al, s.aw);
    l.armR.scale.set(s.aw, s.al, s.aw);
    const torso = l.body.children[0] as THREE.Mesh;
    torso.scale.x = s.chest;
    // The head is scaled in x only, so features (its children) stay in proportion.
    l.head.scale.x = s.head;
    // Leg length from the hip joint to the sole is about 0.8.
    l.hip = 0.92 - 0.8 * (1 - s.ly);
    l.lean = s.lean;
  }
  features({ parent: l.head, c: new THREE.Vector3(), R: 0.15, hooded: false }, race, skin, rand);
  return { tail: race.id === 'demon' ? tail(l.body, 0.06, -0.17, skin) : null };
}

/** Free a body's own geometry and materials, leaving shared ones alone. */
export function disposeBody(root: THREE.Object3D): void {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || (m as unknown as THREE.SkinnedMesh).isSkinnedMesh) return;
    if (!m.geometry.userData['shared']) m.geometry.dispose();
    const list = Array.isArray(m.material) ? m.material : [m.material];
    for (const x of list) if (!x.userData['shared']) x.dispose();
  });
}
