/**
 * What grows and lies in each realm: food (fruit bushes), wood (trees), stone (rocks) and aether
 * (crystals), in amounts that suit the land. Gathered nodes shrink, and grow back slowly.
 */
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { glowMat } from '../drawing/effects';
import { crown, leafMaterial } from '../land/foliage';
import { seeded } from '../maths';
import { model } from '../drawing/models';
import { prop, type PropPart } from '../drawing/props';
import { PAINT_INSTANCED, shape, type Sculpt, type V3 } from '../drawing/shape';
import type { Place, Realm } from '../land/realm';
import { surfaced } from '../drawing/surfaces';


export type Res = 'food' | 'wood' | 'stone' | 'aether';
export const RES: Res[] = ['food', 'wood', 'stone', 'aether'];
export const RES_COLOR: Record<Res, number> = { food: 0xff7a5a, wood: 0x9a6a3a, stone: 0x9a9aa8, aether: 0x7ad8ff };

/** Resource nodes per realm: food, wood, stone, aether. */
const NODES: Record<string, [number, number, number, number]> = {
  nexus: [12, 5, 5, 8],
  ember: [4, 2, 11, 6],
  mind: [7, 5, 4, 9],
  arcane: [9, 10, 3, 6],
  forge: [5, 4, 11, 4],
  umbra: [5, 3, 6, 10],
  citadel: [9, 6, 7, 3],
  mirage: [5, 2, 6, 7],
  circuit: [5, 3, 4, 9],
  shatter: [4, 3, 11, 5],
  wild: [12, 12, 3, 3],
  abyss: [11, 4, 6, 8],
  aerie: [10, 6, 5, 8],
  under: [8, 4, 10, 9],
};
const NODE_MAX: Record<Res, number> = { food: 12, wood: 14, stone: 18, aether: 10 };
/** Units regrown per second (a picked-clean bush is back in about six minutes). */
const NODE_REGROW: Record<Res, number> = { food: 1 / 30, wood: 1 / 45, stone: 1 / 70, aether: 1 / 55 };

const _v = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

export class ResourceNode {
  amount: number;
  /** Gatherers on their way here (so they spread out). */
  claimed = 0;
  /** Set when the amount changed and the instance needs reposing. */
  dirty = true;

  constructor(
    readonly index: number,
    readonly kind: Res,
    readonly realm: Realm,
    readonly pos: THREE.Vector3,
    readonly yaw: number,
    readonly size: number,
    readonly variant: number,
  ) {
    this.amount = NODE_MAX[kind] * (0.6 + 0.4 * ((index * 0.618) % 1));
  }

  get max(): number {
    return NODE_MAX[this.kind];
  }

  /** How far round its middle one cannot walk through it. */
  get bulk(): number {
    return { wood: 0.6, stone: 1.3 * this.size, food: 0.6 * this.size, aether: 0.45 }[this.kind];
  }

  take(n: number): number {
    const got = Math.min(n, Math.floor(this.amount));
    if (got > 0) {
      this.amount -= got;
      this.dirty = true;
    }
    return got;
  }

  drain(n: number): number {
    const got = Math.min(n, this.amount);
    this.amount -= got;
    if (got > 0) this.dirty = true;
    return got;
  }
}

/** One InstancedMesh per prop part, posed per node. */
class NodeLayer {
  readonly meshes: THREE.InstancedMesh[];
  constructor(parts: PropPart[], count: number, group: THREE.Group, shadow = true) {
    this.meshes = parts.map((p) => {
      const im = new THREE.InstancedMesh(p.geo, p.mat, count);
      im.castShadow = shadow;
      im.receiveShadow = true;
      im.frustumCulled = false;
      for (let i = 0; i < count; i++) im.setMatrixAt(i, _m.makeScale(0, 0, 0));
      group.add(im);
      return im;
    });
  }
  set(i: number, pos: THREE.Vector3, yaw: number, scale: number, sy = scale): void {
    _q.setFromAxisAngle(UP, yaw);
    _s.set(scale, sy, scale);
    if (scale <= 0.001) _s.set(0, 0, 0);
    _m.compose(pos, _q, _s);
    for (const m of this.meshes) {
      m.setMatrixAt(i, _m);
      m.instanceMatrix.needsUpdate = true;
    }
  }
}

/** Rocks for the picking: lumps worn round, with a facet here and there. */
function boulder(seed: number): THREE.BufferGeometry {
  const g = mergeVertices(new THREE.IcosahedronGeometry(1, 5).deleteAttribute('normal').deleteAttribute('uv'));
  const p = g.attributes['position'] as THREE.BufferAttribute;
  const rand = seeded(seed);
  const cuts = Array.from({ length: 13 }, () => ({ n: new THREE.Vector3(rand() - 0.5, rand() - 0.45, rand() - 0.5).normalize(), d: 0.62 + rand() * 0.26 }));
  for (let i = 0; i < p.count; i++) {
    _v.fromBufferAttribute(p, i);
    for (const c of cuts) _v.addScaledVector(c.n, Math.min(0, c.d - _v.dot(c.n)) * 0.92);
    _v.multiplyScalar(1 + Math.sin(_v.x * 9 + seed) * Math.sin(_v.y * 11) * Math.sin(_v.z * 8) * 0.035);
    p.setXYZ(i, _v.x * 0.21, _v.y * 0.15 + 0.07, _v.z * 0.18);
  }
  g.computeVertexNormals();
  g.computeBoundingSphere();
  g.userData['shared'] = true;
  return g;
}

/** What people cut for timber where no trees grow, at the scale of a tree 1.1 tall: whole, and what is left of it. */
const NATIVE: Partial<Record<Place, (s: Sculpt, kind: number, cut: boolean) => void>> = {
  // Horny corals: a tall whip and a broad fan of branches.
  sea: (s, kind, cut) => {
    const color = kind ? 0x9a4a7a : 0xc87a48;
    s.rod(0.05, 0.085, 0.2, color, [0, 0.08, 0], undefined, 8).ball(0.1, 0x6a5a58, [0, 0, 0], [1.3, 0.5, 1.3], 1, 8);
    if (cut) return;
    const n = kind ? 9 : 6;
    for (let k = 0; k < n; k++) {
      const a = k * 2.4;
      const lean = kind ? 0.42 : 0.17;
      const h = (kind ? 0.72 : 1.08) - (k % 3) * 0.13;
      const to: V3 = [Math.cos(a) * lean, h, Math.sin(a) * lean];
      s.tube([[0, 0.14, 0], [to[0] * 0.55, h * 0.42, to[2] * 0.55], to], 0.032, color, 5).ball(0.045, kind ? 0xf0a8d0 : 0xffd098, to, 1, 1.15, 6);
      for (let j = 0; j < 3; j++) {
        const b = a + j * 2.1;
        const at: V3 = [to[0] * (0.6 + j * 0.13), h * (0.5 + j * 0.15), to[2] * (0.6 + j * 0.13)];
        s.tube([at, [at[0] + Math.cos(b) * 0.09, at[1] + 0.07, at[2] + Math.sin(b) * 0.09], [at[0] + Math.cos(b) * 0.12, at[1] + 0.17, at[2] + Math.sin(b) * 0.12]], 0.018, kind ? 0xc06a9a : 0xe09a60, 4);
      }
    }
  },
  // Mushrooms with stalks as hard as wood.
  cave: (s, kind, cut) => {
    const cap = kind ? 0x9a5a3a : 0x5a5a9a;
    s.rod(0.075, 0.12, 0.2, 0xc8b8a4, [0, 0.08, 0], undefined, 9);
    if (cut) return;
    s.tube([[0, 0, 0], [0.02, 0.3, 0.01], [-0.02, 0.62, 0], [0, 0.86, 0]], 0.07, 0xd4c6b4, 8).ring(0.1, 0.022, 0xe4d8c8, [0, 0.6, 0], [Math.PI / 2, 0, 0], 1, 12);
    s.add(new THREE.SphereGeometry(kind ? 0.42 : 0.3, 16, 7, 0, Math.PI * 2, 0, Math.PI / 2), cap, [0, 0.8, 0], [0, 0, 0], [1, kind ? 0.55 : 1.1, 1]);
    s.add(new THREE.ConeGeometry(kind ? 0.41 : 0.29, 0.06, 16, 1, true), 0xa8e8d0, [0, 0.83, 0]);
    for (let k = 0; k < 8; k++) {
      const e = 0.3 + (k % 4) * 0.27;
      const r = kind ? 0.42 : 0.3;
      s.ball(0.035, 0xe8f0d8, [Math.cos(k * 2.4) * Math.sin(e) * r, 0.8 + Math.cos(e) * r * (kind ? 0.55 : 1.1), Math.sin(k * 2.4) * Math.sin(e) * r], [1, 0.5, 1], 1, 6);
    }
    s.tube([[0.09, 0, 0.05], [0.17, 0.2, 0.08], [0.18, 0.36, 0.09]], 0.03, 0xd4c6b4, 6).ball(0.1, cap, [0.18, 0.37, 0.09], [1, 0.6, 1], 1, 8);
  },
};
/** Leaves and berries of the bushes in those places. */
const BUSHES: Partial<Record<Place, [leaf: number, berry: number]>> = { sea: [0x2a8a78, 0xffe8c8], cave: [0x3a6a8a, 0x8affd8] };

/** The trees and rocks people gather from, at the scale of the props they replace (a tree is about 1.1 tall). */
function gathered(realm: Realm): Record<string, PropPart[]> {
  const green = realm.groundColor();
  const bark = surfaced(new THREE.MeshStandardMaterial({ color: 0x5a4230, roughness: 0.95 }), 'bark');
  const stone = surfaced(new THREE.MeshStandardMaterial({ color: new THREE.Color(0x9a9a9e).lerp(green, 0.2), roughness: 0.9 }), 'rock', 0.6);
  const tree = (kind: 'pine' | 'oak', tall: number, color: number): PropPart[] | null => {
    const [top, trunk] = [crown(kind), model(`${kind}_trunk`)];
    if (!top || !trunk) return null;
    const small = (g: THREE.BufferGeometry) => {
      const s = g.clone().scale(1.1 / tall, 1.1 / tall, 1.1 / tall);
      s.computeBoundingSphere();
      s.userData['shared'] = true;
      return s;
    };
    return [{ geo: small(trunk), mat: bark }, { geo: small(top), mat: leafMaterial({ color: new THREE.Color(color).lerp(green, 0.2) }, 0.3, 0.8, 0.04) }];
  };
  const native = NATIVE[realm.def.place ?? 'sky'];
  if (native) {
    const of = (name: string, make: (s: Sculpt) => void) => [{ geo: shape(`node:${realm.def.place}:${name}`, make), mat: PAINT_INSTANCED }];
    return {
      treeA: of('a', (s) => native(s, 0, false)), treeB: of('b', (s) => native(s, 1, false)),
      stumpA: of('sa', (s) => native(s, 0, true)), stumpB: of('sb', (s) => native(s, 1, true)),
      rockA: [{ geo: ROCKS[0], mat: stone }], rockB: [{ geo: ROCKS[1], mat: stone }],
    };
  }
  return {
    treeA: tree('pine', 9.2, 0x4a7a44) ?? prop('tree_single_A'),
    treeB: tree('oak', 6.6, 0x6a9a3e) ?? prop('tree_single_B'),
    rockA: [{ geo: ROCKS[0], mat: stone }],
    rockB: [{ geo: ROCKS[1], mat: stone }],
  };
}

/** A stump has the bark of its tree. */
const stump = (name: string, tree: PropPart[]): PropPart[] => prop(name).map((p) => ({ geo: p.geo, mat: tree[0].mat }));

const ROCKS = [boulder(5), boulder(12)];
const bushGeo = new THREE.IcosahedronGeometry(0.9, 1).scale(1, 0.75, 1).translate(0, 0.55, 0);
/** A little bunch. */
const berryGeo = mergeGeometries([[0, 0, 0, 0.062], [0.075, 0.03, 0.03, 0.055], [-0.05, 0.05, 0.05, 0.055], [0.02, -0.07, 0.045, 0.052], [-0.03, 0.02, -0.07, 0.055]].map(([x, y, z, r]) => new THREE.SphereGeometry(r * 0.62, 8, 6).translate(x * 0.62, y * 0.62, z * 0.62)));
export const crystalGeo = new THREE.OctahedronGeometry(0.45, 0).scale(0.7, 2.2, 0.7).translate(0, 0.9, 0);
for (const g of [bushGeo, berryGeo, crystalGeo]) g.userData['shared'] = true;

/** Berries sit on the bush at these offsets. */
const BERRIES = [
  [0.55, 0.75, 0.2], [-0.4, 0.9, 0.45], [0.1, 1.05, -0.5], [-0.6, 0.6, -0.3], [0.35, 0.55, 0.6],
];

/** Every node of one realm, and the models that show how much is left. */
export class RealmNodes {
  readonly list: ResourceNode[] = [];
  private readonly layers: Record<string, NodeLayer> = {};

  constructor(realm: Realm, avoid: { x: number; z: number; r: number }[]) {
    const counts = NODES[realm.def.id] ?? [5, 5, 5, 5];
    const rand = seeded(realm.def.seed * 131 + 17);
    const placed: THREE.Vector3[] = [];
    let index = 0;
    RES.forEach((kind, ki) => {
      for (let n = 0; n < counts[ki]; n++) {
        let pos: THREE.Vector3 | null = null;
        for (let tries = 0; tries < 60 && !pos; tries++) {
          const p = realm.randomPoint(16, rand);
          if (realm.distToCenter(p) < 18) continue;
          if (avoid.some((a) => Math.hypot(a.x - p.x, a.z - p.z) < a.r)) continue;
          if (realm.obstacles.blocked(p.x, p.z, 2.2, 0.5)) continue;
          if (placed.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 6)) continue;
          // Clumps: wood and food near earlier nodes of their kind now and then.
          pos = p;
        }
        if (!pos) continue;
        placed.push(pos);
        const node = new ResourceNode(index++, kind, realm, pos, rand() * Math.PI * 2, 0.85 + rand() * 0.35, Math.floor(rand() * 3));
        this.list.push(node);
        if (kind === 'wood') realm.obstacles.add(pos.x, pos.z, 0.6);
        if (kind === 'stone') realm.obstacles.add(pos.x, pos.z, 0.9 * node.size);
      }
    });
    const g = realm.group;
    const n = this.list.length || 1;
    const leaves = crown('bush');
    const [leafTone, berryTone] = BUSHES[realm.def.place ?? 'sky'] ?? [0x4a8a3e, 0xff5a4a];
    const leafColor = new THREE.Color(leafTone).lerp(realm.groundColor(), 0.25);
    const leaf = leaves ? leafMaterial({ color: leafColor }, 0.1, 1.2, 0.05) : new THREE.MeshStandardMaterial({ color: leafColor, roughness: 0.9, flatShading: true });
    const parts = gathered(realm);
    const berry = new THREE.MeshStandardMaterial({ color: berryTone, emissive: berryTone, emissiveIntensity: 0.35, roughness: 0.5 });
    this.layers['treeA'] = new NodeLayer(parts['treeA'], n, g);
    this.layers['treeB'] = new NodeLayer(parts['treeB'], n, g);
    this.layers['stumpA'] = new NodeLayer(parts['stumpA'] ?? stump('tree_single_A_cut', parts['treeA']), n, g);
    this.layers['stumpB'] = new NodeLayer(parts['stumpB'] ?? stump('tree_single_B_cut', parts['treeB']), n, g);
    this.layers['rockA'] = new NodeLayer(parts['rockA'], n, g);
    this.layers['rockB'] = new NodeLayer(parts['rockB'], n, g);
    this.layers['bush'] = new NodeLayer([{ geo: leaves ?? bushGeo, mat: leaf }], n, g);
    for (let b = 0; b < BERRIES.length; b++) this.layers['berry' + b] = new NodeLayer([{ geo: berryGeo, mat: berry }], n, g, false);
    this.layers['crystal'] = new NodeLayer([{ geo: crystalGeo, mat: glowMat(realm.def.color, 2.2, 0.9) }], n * 3, g, false);
  }

  update(dt: number): void {
    for (const node of this.list) {
      if (node.amount < node.max) {
        node.amount = Math.min(node.max, node.amount + NODE_REGROW[node.kind] * dt);
        // Repose in steps, not every frame.
        if (Math.floor(node.amount * 2) !== Math.floor((node.amount - NODE_REGROW[node.kind] * dt) * 2)) node.dirty = true;
      }
      if (node.dirty) this.pose(node);
    }
  }

  private pose(n: ResourceNode): void {
    n.dirty = false;
    const k = n.amount / n.max;
    const i = n.index;
    const L = this.layers;
    switch (n.kind) {
      case 'wood': {
        const a = n.variant % 2 === 0;
        const standing = n.amount >= 1;
        // A felled tree leaves a stump; a sapling grows back in its place.
        L[a ? 'treeA' : 'treeB'].set(i, n.pos, n.yaw, standing ? 5.2 * n.size * (0.35 + 0.65 * k) : 0);
        L[a ? 'stumpA' : 'stumpB'].set(i, n.pos, n.yaw, k < 0.55 ? 5.2 * n.size : 0);
        L[a ? 'treeB' : 'treeA'].set(i, n.pos, 0, 0);
        L[a ? 'stumpB' : 'stumpA'].set(i, n.pos, 0, 0);
        break;
      }
      case 'stone': {
        const a = n.variant % 2 === 0;
        const s = n.amount >= 0.5 ? 7.5 * n.size * (0.35 + 0.65 * k) : 0;
        L[a ? 'rockA' : 'rockB'].set(i, n.pos, n.yaw, s);
        L[a ? 'rockB' : 'rockA'].set(i, n.pos, 0, 0);
        break;
      }
      case 'food': {
        L['bush'].set(i, n.pos, n.yaw, n.size * (0.75 + 0.25 * k));
        const ripe = Math.round(k * BERRIES.length);
        for (let b = 0; b < BERRIES.length; b++) {
          const o = BERRIES[b];
          const c = Math.cos(n.yaw), s = Math.sin(n.yaw);
          _v.set(n.pos.x + (o[0] * c + o[2] * s) * n.size, n.pos.y + o[1] * n.size, n.pos.z + (-o[0] * s + o[2] * c) * n.size);
          L['berry' + b].set(i, _v, 0, b < ripe ? n.size : 0);
        }
        break;
      }
      case 'aether': {
        for (let c = 0; c < 3; c++) {
          const a = n.yaw + (c / 3) * Math.PI * 2;
          const r = c === 0 ? 0 : 0.55 * n.size;
          _v.set(n.pos.x + Math.cos(a) * r, n.pos.y - 0.1, n.pos.z + Math.sin(a) * r);
          const s = n.amount >= 0.5 ? n.size * (c === 0 ? 1.2 : 0.75) * (0.3 + 0.7 * k) : 0;
          L['crystal'].set(i * 3 + c, _v, a, s);
        }
        break;
      }
    }
  }
}

