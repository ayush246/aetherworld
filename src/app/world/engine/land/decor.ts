/**
 * Fantasy decor: each realm's own wonders (glowing mushrooms, rune circles, dragon bones, moon
 * wells, orreries, crystal blooms), lantern posts, the flags of whichever faction holds it, and
 * out in the wider world floating islands and a few colossal relics.
 *
 * It is placed after a saved universe has been loaded, round whatever people have already built,
 * and all of a realm's decor is merged into two draws (one lit, one glowing) plus its flags.
 */
import * as THREE from 'three';
import { factionById } from '../society/factions';
import { crown, grassField, leafMaterial } from './foliage';
import { CITY, REALM, ROAD, SEA, WATER } from './land';
import type { Vista } from './landscape';
import { seeded } from '../maths';
import { model } from '../drawing/models';
import type { Realm } from './realm';
import { painted, Sculpt, shape, shining, type V3 } from '../drawing/shape';
import type { Simulation } from '../sim';
import { surfaced } from '../drawing/surfaces';
import { wind } from '../nature/wind';

type Make = (s: Sculpt, l: Sculpt, c: number, rand: () => number) => void;

const STONE = 0x6e6a70;
const OLD = 0x565258;
const BONE = 0xd6ccb2;
const GOLD = 0xc89a3a;

const KINDS: Record<string, { r: number; solid: number; make: Make }> = {
  mushrooms: {
    r: 3.4, solid: 1,
    make: (s, l, c, rand) => {
      for (let i = 0; i < 5; i++) {
        const a = i * 1.35 + rand();
        const d = i ? 1.2 + rand() * 1.3 : 0;
        const h = i ? 0.8 + rand() * 1.3 : 4.2 + rand() * 1.4;
        const w = i ? 0.55 + rand() * 0.5 : 2.1 + rand() * 0.5;
        const [x, z] = [Math.cos(a) * d, Math.sin(a) * d];
        s.rod(w * 0.13, w * 0.22, h, 0xd8cdb8, [x, h / 2 - 0.1, z], [0, 0, (rand() - 0.5) * 0.14], 9);
        s.add(new THREE.SphereGeometry(w, 18, 8, 0, Math.PI * 2, 0, Math.PI * 0.5), new THREE.Color(c).lerp(new THREE.Color(0x5a1c3a), 0.45), [x, h - 0.12, z], [0, 0, 0], [1, 0.62, 1]);
        l.add(new THREE.CylinderGeometry(w * 0.93, w * 0.25, w * 0.12, 18, 1, true), c, [x, h - 0.14, z], [0, 0, 0], 1, 0.75);
        for (let k = 0; k < (i ? 3 : 8); k++) {
          const b = k * 2.4;
          const e = 0.35 + rand() * 0.75;
          l.ball(w * 0.085, c, [x + Math.cos(b) * Math.sin(e) * w, h - 0.12 + Math.cos(e) * w * 0.62, z + Math.sin(b) * Math.sin(e) * w], [1, 0.5, 1], 1.7, 6);
        }
      }
    },
  },
  runes: {
    r: 5, solid: 0,
    make: (s, l, c, rand) => {
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2;
        const h = 2.2 + rand() * 1.8;
        const at: V3 = [Math.cos(a) * 4, h / 2 - 0.25, Math.sin(a) * 4];
        if (i === 5) s.box([1, 0.55, h], OLD, [at[0], 0.2, at[2]], [0, -a, 0.05]);
        else {
          s.add(new THREE.CylinderGeometry(0.42, 0.62, h, 5), i % 2 ? STONE : OLD, at, [(rand() - 0.5) * 0.16, -a, (rand() - 0.5) * 0.16]);
          for (let k = 0; k < 3; k++) l.box([0.05, 0.3, 0.24], c, [Math.cos(a) * 3.47, 0.75 + k * 0.5, Math.sin(a) * 3.47], [k * 0.8, -a, 0], 1.7);
        }
      }
      s.rod(1.5, 1.7, 0.35, OLD, [0, 0.1, 0], [0, 0, 0], 9);
      l.ring(1.15, 0.05, c, [0, 0.31, 0], [Math.PI / 2, 0, 0], 1.6, 28).gem(0.4, c, [0, 2, 0], [0.7, 1.6, 0.7], undefined, 1.5);
    },
  },
  crystals: {
    r: 2.8, solid: 1.5,
    make: (s, l, c, rand) => {
      for (let i = 0; i < 9; i++) {
        const a = i * 2.4;
        const out = i ? 0.35 + rand() * 0.55 : 0;
        const h = i ? 1.2 + rand() * 1.7 : 4;
        const p: V3 = [Math.cos(a) * (0.4 + out), h * 0.42, Math.sin(a) * (0.4 + out)];
        const rot: V3 = [Math.sin(a) * out * 0.9, 0, -Math.cos(a) * out * 0.9];
        s.gem(0.52, new THREE.Color(c).lerp(new THREE.Color(0xffffff), 0.25 + rand() * 0.2), p, [0.62, h * 0.95, 0.62], rot);
        if (i % 2 === 0) l.gem(0.3, c, p, [0.5, h * 0.9, 0.5], rot, 0.9);
      }
      for (let i = 0; i < 6; i++) s.gem(0.5, OLD, [Math.cos(i) * 1.7, 0.05, Math.sin(i) * 1.7], [1, 0.6, 1], [i, i, 0], 1, 1);
    },
  },
  bones: {
    r: 8, solid: 0,
    make: (s, l, c) => {
      // A dragon, long dead: skull, spine, ribs half sunk in the ground.
      const spine: V3[] = [];
      for (let i = 0; i <= 13; i++) spine.push([Math.sin(i * 0.32) * 1.5, 0.35 + Math.sin(Math.min(1, i / 8) * Math.PI) * 1.8, 6.4 - i * 1.02]);
      s.tube(spine, 0.24, BONE, 7);
      spine.forEach((p, i) => {
        s.rod(0, 0.13, 0.6, BONE, [p[0], p[1] + 0.42, p[2]], [-0.4, 0, 0], 5);
        if (i > 2 && i < 9) for (const x of [-1, 1]) {
          const w = 1.35 + Math.sin(((i - 2) / 7) * Math.PI) * 0.8;
          s.tube([p, [p[0] + x * w, p[1] + 0.3, p[2]], [p[0] + x * w * 1.15, p[1] - 1, p[2] + 0.1], [p[0] + x * w * 0.6, -0.4, p[2] + 0.2]], 0.1, BONE, 5);
        }
      });
      s.ball(0.85, BONE, [0, 0.75, 7.4], [0.85, 0.75, 1.1], 1, 12).rod(0.32, 0.62, 1.9, BONE, [0, 0.52, 8.7], [Math.PI / 2, 0, 0], 8).box([0.7, 0.16, 1.9], BONE, [0, 0.12, 8.6]);
      for (const x of [-1, 1]) {
        s.tube([[x * 0.5, 1.2, 7.1], [x * 0.95, 1.8, 6.4], [x * 1.05, 2.1, 5.5]], 0.13, 0x8a7e68, 6).ball(0.2, 0x1a1210, [x * 0.5, 0.95, 7.95], 1, 1, 7);
        l.ball(0.1, c, [x * 0.54, 0.97, 8.03], 1, 2.2, 7);
        for (let i = 0; i < 5; i++) s.rod(0, 0.055, 0.28, 0xf2ead6, [x * 0.3, 0.24, 8 + i * 0.35], [Math.PI, 0, 0], 4);
      }
    },
  },
  well: {
    r: 4, solid: 3,
    make: (s, l, c) => {
      s.rod(2.9, 3.1, 0.7, STONE, [0, 0.2, 0], [0, 0, 0], 20).ring(2.75, 0.22, 0xb8b4bc, [0, 0.6, 0], [Math.PI / 2, 0, 0], 1, 28);
      l.add(new THREE.CircleGeometry(2.55, 28).rotateX(-Math.PI / 2), new THREE.Color(c).lerp(new THREE.Color(0xdfeeff), 0.4), [0, 0.6, 0], undefined, 1, 0.55);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + 0.78;
        s.rod(0.17, 0.22, 3.6, 0xb8b4bc, [Math.cos(a) * 2.75, 2.2, Math.sin(a) * 2.75], [0, 0, 0], 9);
        s.tube([[Math.cos(a) * 2.75, 3.95, Math.sin(a) * 2.75], [Math.cos(a) * 1.7, 4.8, Math.sin(a) * 1.7], [0, 5.2, 0]], 0.12, 0xb8b4bc, 6);
      }
      // A crescent moon hangs over the water.
      l.add(new THREE.TorusGeometry(0.75, 0.16, 7, 22, Math.PI * 1.25), 0xeef4ff, [0, 3.3, 0], [0, 0.4, -0.6], 1, 1.9);
    },
  },
  guardian: {
    r: 2.6, solid: 1.6,
    make: (s, l, c) => {
      s.box([2.6, 0.7, 2.6], OLD, [0, 0.25, 0]).box([2.1, 0.5, 2.1], STONE, [0, 0.8, 0]);
      // A robed figure leaning on a sword, twice life size and more.
      s.rod(0.62, 1.05, 3.3, STONE, [0, 2.6, 0], [0, 0, 0], 12).rod(0.4, 0.75, 1.2, STONE, [0, 4.6, 0], [0, 0, 0], 12).ball(0.42, STONE, [0, 5.4, 0.05], [0.9, 1.1, 1]).add(new THREE.ConeGeometry(0.56, 1.1, 12), OLD, [0, 5.75, -0.12], [-0.2, 0, 0]);
      for (const x of [-1, 1]) s.tube([[x * 0.7, 4.85, 0], [x * 0.95, 4, 0.45], [x * 0.15, 3.55, 1]], 0.2, STONE, 7);
      s.box([0.26, 3, 0.09], 0x9a98a4, [0, 2.2, 1.05]).box([1.1, 0.16, 0.18], GOLD, [0, 3.65, 1.05]).rod(0.07, 0.07, 0.5, OLD, [0, 3.95, 1.05]);
      l.box([0.05, 2.5, 0.12], c, [0, 2.25, 1.05], [0, 0, 0], 1.8).ball(0.07, c, [0.15, 5.42, 0.42], 1, 2.6, 6).ball(0.07, c, [-0.15, 5.42, 0.42], 1, 2.6, 6);
    },
  },
  blooms: {
    r: 3, solid: 0.5,
    make: (s, l, c, rand) => {
      for (let i = 0; i < 4; i++) {
        const a = i * 1.7;
        const d = i ? 1.7 : 0;
        const h = i ? 1.6 + rand() * 1.2 : 3.8;
        const [x, z] = [Math.cos(a) * d, Math.sin(a) * d];
        s.tube([[x, -0.2, z], [x + 0.2, h * 0.5, z], [x, h, z + 0.15]], 0.09, 0x3a7a3a, 6);
        for (let k = 0; k < 7; k++) {
          const b = (k / 7) * Math.PI * 2;
          s.add(new THREE.SphereGeometry(0.5, 8, 6), new THREE.Color(c).lerp(new THREE.Color(k % 2 ? 0xffffff : 0xff8ac0), 0.3), [x + Math.cos(b) * 0.55, h + 0.12, z + 0.15 + Math.sin(b) * 0.55], [Math.sin(b) * 0.45, -b, 0], [1.25, 0.16, 0.6]);
        }
        l.ball(0.26, 0xffe08a, [x, h + 0.2, z + 0.15], [1, 0.7, 1], 1.9, 9);
        for (const y of [0.3, 0.55]) s.add(new THREE.SphereGeometry(0.5, 8, 5), 0x3f8a44, [x + 0.4, h * y, z], [0, a + y * 5, 0.5], [1, 0.1, 0.45]);
      }
    },
  },
  orrery: {
    r: 3.4, solid: 1.6,
    make: (s, l, c) => {
      s.rod(1.4, 1.7, 0.7, OLD, [0, 0.25, 0], [0, 0, 0], 12).rod(0.16, 0.34, 3, GOLD, [0, 2, 0], [0, 0, 0], 10);
      for (const [r, tx, tz] of [[1.3, 0.3, 0.1], [2, -0.35, 0.3], [2.7, 0.15, -0.4]] as const) {
        s.ring(r, 0.055, GOLD, [0, 4, 0], [Math.PI / 2 + tx, tz, 0], 1, 40);
        s.ball(0.2 + r * 0.05, [0x6a9ac8, 0xc86a4a, 0x7ab88a][Math.round(r * 1.4) % 3], [Math.cos(r * 4) * r, 4 - Math.sin(r * 4) * r * tx * 0.9, Math.sin(r * 4) * r], 1, 1, 10);
      }
      l.ball(0.55, c, [0, 4, 0], 1, 1.6, 14);
    },
  },
  nest: {
    r: 3, solid: 2,
    make: (s, l, c, rand) => {
      for (let i = 0; i < 34; i++) {
        const a = i * 0.93;
        s.rod(0.06, 0.09, 2.2, i % 2 ? 0x4a3626 : 0x5e4632, [Math.cos(a) * 1.8, 0.25 + (i % 5) * 0.14, Math.sin(a) * 1.8], [Math.PI / 2, (rand() - 0.5) * 0.7, a + (rand() - 0.5) * 0.5], 4);
      }
      for (const [x, z, k] of [[0, 0.4, 1], [-0.7, -0.4, 0.85], [0.75, -0.35, 0.8]]) {
        s.ball(0.62 * k, new THREE.Color(c).lerp(new THREE.Color(0x2a1a2a), 0.45), [x, 0.75 * k, z], [1, 1.35, 1], 1, 12);
        for (let i = 0; i < 6; i++) l.gem(0.075, c, [x + Math.cos(i * 2.1) * 0.56 * k, (0.55 + (i % 3) * 0.28) * k, z + Math.sin(i * 2.1) * 0.56 * k], [0.7, 1.2, 0.7], undefined, 1.8);
      }
    },
  },
  lantern: {
    r: 1.2, solid: 0.35,
    make: (s, l, c) => {
      s.rod(0.08, 0.14, 3.4, 0x3a2c24, [0, 1.6, 0], [0, 0, 0], 7).tube([[0, 3.2, 0], [0.12, 3.85, 0], [0.62, 4.05, 0], [0.86, 3.72, 0]], 0.06, 0x3a2c24, 6).rod(0.012, 0.012, 0.4, 0x3a2c24, [0.86, 3.55, 0], [0, 0, 0], 4);
      s.rod(0.04, 0.22, 0.14, GOLD, [0.86, 3.36, 0], [0, 0, 0], 6).rod(0.19, 0.12, 0.08, GOLD, [0.86, 2.87, 0], [0, 0, 0], 6);
      l.rod(0.15, 0.13, 0.36, new THREE.Color(c).lerp(new THREE.Color(0xffd890), 0.5), [0.86, 3.1, 0], [0, 0, 0], 6, 1.9);
    },
  },
};

/** What stands in each realm, and how many. Every realm has lantern posts too. */
const PLANS: Record<string, [string, number][]> = {
  nexus: [['orrery', 1], ['well', 1], ['guardian', 2]],
  ember: [['bones', 1], ['nest', 2], ['crystals', 3]],
  mind: [['orrery', 1], ['well', 1], ['blooms', 3], ['crystals', 2]],
  arcane: [['mushrooms', 6], ['runes', 1], ['well', 1], ['blooms', 3]],
  forge: [['guardian', 2], ['orrery', 1], ['crystals', 3]],
  umbra: [['mushrooms', 5], ['bones', 1], ['runes', 1]],
  citadel: [['guardian', 4], ['well', 1], ['blooms', 1]],
  mirage: [['bones', 1], ['runes', 1], ['crystals', 3], ['guardian', 1]],
  circuit: [['orrery', 1], ['crystals', 4], ['runes', 1]],
  shatter: [['nest', 2], ['crystals', 5], ['runes', 1]],
  wild: [['mushrooms', 5], ['blooms', 5], ['nest', 1], ['runes', 1]],
  abyss: [['bones', 2], ['guardian', 2], ['runes', 1]],
  aerie: [['orrery', 1], ['nest', 2], ['blooms', 3], ['well', 1]],
  under: [['crystals', 5], ['mushrooms', 6], ['runes', 1]],
};

/** A rounded lump with flat faces, like the world's own trees. */
function facets(r: number): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(r, 1);
  g.computeVertexNormals();
  return g;
}

function flag(s: Sculpt): void {
  // White cloth: the material's colour is the holder's. The pole is a separate, plain shape.
  s.cloth(1.5, 3.4, 0.22, 0xffffff, [0.85, 5.8, 0], undefined, 0.9).add(new THREE.CircleGeometry(0.42, 6), 0xf8f0d8, [0.85, 4.4, 0.3]).add(new THREE.CircleGeometry(0.42, 6), 0xf8f0d8, [0.85, 4.4, -0.02]);
}

/** A sheet of water leaving the rim of an island (radius 21) and thinning into mist 30 m down. */
function fallGeometry(): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(1, 1, 6, 24);
  const p = g.attributes['position'] as THREE.BufferAttribute;
  const col = new Float32Array(p.count * 4);
  for (let i = 0; i < p.count; i++) {
    const t = 0.5 - p.getY(i);
    const side = p.getX(i) * 2;
    // Out over the edge, then down.
    p.setXYZ(i, 18.6 + 3.6 * Math.min(1, t * 4) ** 0.8 + t * 1.6 - side * side * 0.35, 0.45 - 30 * t ** 1.7, -side * (1.3 + t * 1.5));
    col.set([1, 1, 1, Math.min(1, (1 - t) * 1.5) * (1 - side ** 4 * 0.8)], i * 4);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 4));
  g.computeVertexNormals();
  return g;
}

function fallMaterial(): THREE.MeshStandardMaterial {
  const cv = document.createElement('canvas');
  cv.width = 128;
  cv.height = 256;
  const c = cv.getContext('2d')!;
  c.fillStyle = 'rgba(120, 180, 215, 0.45)';
  c.fillRect(0, 0, 128, 256);
  for (let i = 0; i < 260; i++) {
    const [x, y, h] = [Math.random() * 128, Math.random() * 256, 20 + Math.random() * 90];
    c.fillStyle = `rgba(235, 248, 255, ${0.08 + Math.random() * 0.3})`;
    // Drawn twice, so that top and bottom meet.
    for (const at of [y, y - 256]) c.fillRect(x, at, 1 + Math.random() * 1.6, h);
  }
  const map = new THREE.CanvasTexture(cv);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(1, 1.6);
  return new THREE.MeshStandardMaterial({ map, vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, roughness: 0.35 });
}

interface Placed {
  r: number;
  x: number;
  z: number;
}

export class Decor {
  private readonly bark = surfaced(new THREE.MeshStandardMaterial({ color: 0x5a4230, roughness: 0.95 }), 'bark');
  private readonly fallMat = fallMaterial();
  private readonly fallShape = fallGeometry();
  private readonly flags: { realm: Realm; mat: THREE.MeshStandardMaterial; mesh: THREE.InstancedMesh; id: string }[] = [];

  constructor(scene: THREE.Scene, private readonly sim: Simulation, vistas: Vista[]) {
    for (const r of sim.realms) this.adorn(r);
    this.isles(scene, vistas);
    this.relics(scene, vistas);
  }

  /** A free spot for something `r` across, or null. Every item draws on its own random numbers, so one that cannot be placed moves no other. */
  private spot(realm: Realm, r: number, rand: () => number, taken: Placed[]): { x: number; z: number } | null {
    const soc = this.sim.society;
    const tribe = soc.tribeOf(realm);
    const hub = realm.def.id === 'nexus';
    for (let i = 0; i < 60; i++) {
      const p = realm.randomPoint(r + 5, rand);
      if (realm.distToCenter(p) < (hub ? 40 : 17) + r || realm.obstacles.blocked(p.x, p.z, r, 0.8) || realm.paved(p.x, p.z, r + 0.5)) continue;
      const far = (q: { x: number; z: number }, d: number) => Math.hypot(q.x - p.x, q.z - p.z) > d + r;
      if (!far(realm.training, 13) || !far(tribe.stockpile, 7) || realm.gates.some((g) => !far(g.pos, 10)) || realm.sites.some((s) => !far(s, s.r + 1))) continue;
      if (soc.nodesIn(realm).some((n) => !far(n.pos, 2.5)) || soc.works.in(tribe).some((w) => !far(w.pos, 4.5)) || taken.some((q) => !far(q, q.r + 1.5))) continue;
      return p;
    }
    return null;
  }

  private adorn(realm: Realm): void {
    const lit = new Sculpt();
    const lum = new Sculpt();
    const taken: Placed[] = [];
    const c = new THREE.Vector3().copy(realm.center);
    const put = (kind: string, p: { x: number; z: number }, yaw: number, scale: number, variant: number) => {
      const k = KINDS[kind];
      const lamp = shape(`decor-${kind}-${variant}-${realm.def.id}-l`, (l) => k.make(new Sculpt(), l, realm.def.color, seeded(variant * 91 + 7)));
      const body = shape(`decor-${kind}-${variant}-${realm.def.id}`, (s) => k.make(s, new Sculpt(), realm.def.color, seeded(variant * 91 + 7)));
      // Sit on the lowest ground under it.
      const reach = Math.min(1.6, k.r * 0.4);
      const y = Math.min(realm.height(p.x, p.z), ...[0, 1, 2, 3].map((i) => realm.height(p.x + Math.cos(i * 1.57) * reach, p.z + Math.sin(i * 1.57) * reach)));
      const at: V3 = [p.x - c.x, y - c.y, p.z - c.z];
      lit.put(body, at, yaw, scale);
      lum.put(lamp, at, yaw, scale);
      taken.push({ x: p.x, z: p.z, r: k.r });
      if (k.solid) realm.obstacles.add(p.x, p.z, k.solid * scale);
    };
    (PLANS[realm.def.id] ?? []).forEach(([kind, n], i) => {
      for (let j = 0; j < n; j++) {
        const rand = seeded(realm.def.seed * 977 + i * 131 + j * 17);
        const p = this.spot(realm, KINDS[kind].r, rand, taken);
        if (!p) continue;
        put(kind, p, rand() * Math.PI * 2, 0.85 + rand() * 0.35, j % 2);
        if (kind !== 'guardian' && kind !== 'orrery') realm.emitters.push({ pos: new THREE.Vector3(p.x, realm.height(p.x, p.z) + 1.6, p.z), kind: 'mote', rate: 1.2 });
      }
    });
    for (let j = 0; j < 9; j++) {
      const p = this.spot(realm, 1.2, seeded(realm.def.seed * 311 + j * 29), taken);
      if (p) put('lantern', p, j * 2.4, 1, 0);
    }
    // Flags by the gates and the square, in the holder's colours.
    const poles: THREE.Matrix4[] = [];
    const want: { x: number; z: number; yaw: number }[] = [];
    for (const g of realm.gates) for (const side of [-1, 1]) want.push({ x: g.pos.x - g.dir.x * 5 - g.dir.z * side * 6.5, z: g.pos.z - g.dir.z * 5 + g.dir.x * side * 6.5, yaw: Math.atan2(-g.dir.x, -g.dir.z) });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.4;
      const d = realm.def.id === 'nexus' ? 36 : 14;
      want.push({ x: realm.plaza.x + Math.cos(a) * d, z: realm.plaza.z + Math.sin(a) * d, yaw: -a + Math.PI / 2 });
    }
    for (const w of want) {
      if (realm.obstacles.blocked(w.x, w.z, 0.5, 0.4) || realm.paved(w.x, w.z, 0.3) || !realm.contains(w.x, w.z, 1)) continue;
      const y = realm.height(w.x, w.z);
      realm.obstacles.add(w.x, w.z, 0.25);
      poles.push(new THREE.Matrix4().compose(new THREE.Vector3(w.x, y, w.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), w.yaw), new THREE.Vector3(1, 1, 1)));
      lit.put(shape('flag-pole', (s) => s.rod(0.07, 0.11, 6.4, 0x4a3626, [0, 3.1, 0], [0, 0, 0], 7).rod(0.05, 0.05, 1.8, 0x4a3626, [0.8, 5.85, 0], [0, 0, Math.PI / 2], 6).ball(0.15, GOLD, [0, 6.4, 0], 1, 1, 8)), [w.x - c.x, y - c.y, w.z - c.z], w.yaw);
    }
    for (const [s, make] of [[lit, painted], [lum, shining]] as const) {
      if (s.empty) continue;
      const geo = s.build();
      const m = make(geo);
      m.position.copy(c);
      realm.group.add(m);
    }
    if (poles.length) {
      const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide });
      const mesh = new THREE.InstancedMesh(shape('flag-cloth', flag), mat, poles.length);
      poles.forEach((p, i) => mesh.setMatrixAt(i, p));
      mesh.castShadow = true;
      mesh.computeBoundingSphere();
      realm.group.add(mesh);
      this.flags.push({ realm, mat, mesh, id: '' });
    }
    this.update();
  }

  /** Fly the colours of whoever holds each realm. */
  update(): void {
    for (const f of this.flags) {
      const holder = this.sim.society.factions.holder(f.realm.def.id);
      const id = holder?.id ?? 'none';
      if (id === f.id) continue;
      f.id = id;
      const c = factionById(id)?.color ?? (f.realm.def.place ? f.realm.def.color : 0x3a8ea8);
      f.mat.color.set(c);
      f.mat.emissive.set(c).multiplyScalar(0.12);
    }
  }

  // ------------------------------------------------------------------ the wider world

  /** Islands that never learned to fall. */
  private isles(scene: THREE.Scene, vistas: Vista[]): void {
    const at: [string, number, number, number, number][] = [
      ['The Lost Garden', 330, -420, 150, 1.25], ['Heron’s Perch', -430, 470, 165, 1], ['Aloft', 620, 420, 175, 0.9], ['The Hanging Chapel', -620, -120, 190, 1.15],
      ['Farsight', 1180, -620, 230, 1.2], ['The Drifting Orchard', -1220, -560, 330, 1.3], ['Cloudmoor', 1250, 1050, 190, 1], ['The Last Tower', -1050, 1050, 200, 1.1], ['Skyreef', 60, 1080, 160, 0.95], ['Wanderer’s Rest', -160, -1300, 330, 1],
    ];
    at.forEach(([name, x, z, up, size], n) => {
      const rand = seeded(n * 613 + 5);
      const s = new Sculpt();
      const l = new Sculpt();
      const R = 21;
      // The top, and rock tapering away beneath it.
      s.add(new THREE.CylinderGeometry(R, R * 0.93, 2.6, 22), 0x4a7a3c, [0, -1.3, 0]);
      for (let i = 0; i < 24; i++) {
        const a = i * 2.4;
        const d = Math.sqrt(i / 24) * R * 0.86;
        const h = (1 - d / R) * 32 + 7 + rand() * 5;
        s.add(new THREE.ConeGeometry(4.2 + rand() * 2.6, h, 6), i % 3 ? 0x5e5450 : 0x4a423e, [Math.cos(a) * d, -2 - h / 2, Math.sin(a) * d], [Math.PI, a, 0]);
      }
      const knolls: Placed[] = [];
      for (let i = 0; i < 10; i++) {
        const k = { r: 4 + rand() * 3, x: Math.cos(i * 2.4) * R * 0.7 * rand(), z: Math.sin(i * 2.4) * R * 0.7 * rand() };
        knolls.push(k);
        s.add(new THREE.SphereGeometry(k.r, 28, 14), i % 2 ? 0x568a44 : 0x447238, [k.x, -0.7, k.z], [0, 0, 0], [1, 0.3, 1]);
      }
      const top = (px: number, pz: number) => knolls.reduce((h, k) => Math.max(h, -0.7 + 0.3 * Math.sqrt(Math.max(0, k.r ** 2 - (px - k.x) ** 2 - (pz - k.z) ** 2))), 0);
      const [leaves, trunk] = [crown('oak'), model('oak_trunk')];
      const trees: THREE.Matrix4[] = [];
      for (let i = 0; i < 13; i++) {
        const a = i * 2.1 + rand();
        const d = R * (0.42 + rand() * 0.42);
        const h = 3.5 + rand() * 3;
        const [tx, tz] = [Math.cos(a) * d, Math.sin(a) * d];
        if (leaves && trunk) {
          const k = (h + 2.4) / 6.6;
          trees.push(new THREE.Matrix4().compose(new THREE.Vector3(tx, top(tx, tz) - 0.15, tz), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), a), new THREE.Vector3(k, k, k)));
        } else s.rod(0.2, 0.38, h, 0x5a4230, [tx, h / 2, tz], [0, 0, 0], 6).add(facets(1), n % 3 === 1 ? 0xd88aa8 : n % 3 === 2 ? 0xc89040 : 0x3f7a3a, [tx, h + 0.8, tz], [a, a * 2, 0], 1.9 + rand());
      }
      if (n % 2) {
        // A tower with a lit window.
        s.rod(2, 2.6, 9.5, 0x8a8480, [0, 4.6, 0], [0, 0, 0], 12).add(new THREE.ConeGeometry(3, 5, 12), 0x5a3a7a, [0, 11.8, 0]).ring(2.35, 0.25, 0xb8b0a8, [0, 9, 0], [Math.PI / 2, 0, 0], 1, 18);
        for (let i = 0; i < 4; i++) l.box([0.6, 1.1, 0.1], 0xffd080, [Math.sin(i * 1.57) * 2.22, 6.4, Math.cos(i * 1.57) * 2.22], [0, i * 1.57, 0], 1.7);
      } else for (let i = 0; i < 6; i++) s.rod(0.5, 0.6, 5 - (i % 3) * 1.4, 0xc8c0b0, [Math.cos(i * 1.05) * 5, 2.2 - (i % 3) * 0.7, Math.sin(i * 1.05) * 5], [0, 0, 0], 9);
      // A pond that spills over the edge, and crystals in the rock.
      s.add(new THREE.CircleGeometry(4.4, 16).rotateX(-Math.PI / 2), 0x4a9ac8, [R * 0.62, 0.42, 0], undefined, [1.35, 1, 0.75]);
      for (let i = 0; i < 9; i++) l.gem(1, [0x7ad8ff, 0xc88aff, 0x7affc0][n % 3], [Math.cos(i * 2.4) * R * 0.55, -8 - rand() * 9, Math.sin(i * 2.4) * R * 0.55], [0.6, 2.2, 0.6], [Math.PI + rand() - 0.5, 0, rand() - 0.5], 1.4);
      const g = new THREE.Group();
      const ground = Math.max(this.sim.land.height(x, z), SEA);
      g.position.set(x, ground + up, z);
      g.scale.setScalar(size);
      const fall = new THREE.Mesh(this.fallShape, this.fallMat);
      fall.onBeforeRender = () => void (this.fallMat.map!.offset.y = (wind.time.value * 0.55) % 1);
      g.add(painted(s.build(), false), shining(l.build()), fall);
      if (leaves && trunk) {
        const tint = n % 3 === 1 ? 0xf0a0c0 : n % 3 === 2 ? 0xe0a848 : 0x6aa04a;
        for (const [geo, mat] of [[trunk, this.bark], [leaves, leafMaterial({ color: tint }, 2.4, 4.5, 0.26)]] as const) {
          const im = new THREE.InstancedMesh(geo, mat, trees.length);
          trees.forEach((m, i) => im.setMatrixAt(i, m));
          im.castShadow = im.receiveShadow = true;
          im.computeBoundingSphere();
          g.add(im);
        }
        const blades = grassField(1100, () => {
          const [a, d] = [rand() * Math.PI * 2, Math.sqrt(rand()) * (R - 0.8)];
          const [gx, gz] = [Math.cos(a) * d, Math.sin(a) * d];
          return ((gx - R * 0.62) / 6.2) ** 2 + (gz / 3.6) ** 2 < 1 || (gx > R * 0.6 && Math.abs(gz) < 1.6) || d < 3 ? null : new THREE.Vector3(gx, top(gx, gz), gz);
        }, 0x3a6a2c, 0x7ab04a, rand);
        if (blades) g.add(blades);
      }
      scene.add(g);
      if (n % 2 === 0) vistas.push({ name: `${name} · a floating island`, look: g.position.clone(), dist: 74 * size, height: 26 });
    });
  }

  /** Three things too big for anyone living to have made. */
  private relics(scene: THREE.Scene, vistas: Vista[]): void {
    const { land } = this.sim;
    const open = (x: number, z: number, r: number) => {
      for (let i = 0; i < 9; i++) {
        const [px, pz] = i ? [x + Math.cos(i * 0.785) * r, z + Math.sin(i * 0.785) * r] : [x, z];
        if (land.height(px, pz) < SEA + 3 || land.usedAt(px, pz) & (WATER | ROAD | CITY | REALM) || Math.abs(land.height(px, pz) - land.height(x, z)) > r * 0.4) return false;
      }
      return true;
    };
    const find = (x: number, z: number, r: number) => {
      for (let d = 0; d < 500; d += 24) for (let a = 0; a < 6.28; a += 0.4) if (open(x + Math.cos(a) * d, z + Math.sin(a) * d, r)) return [x + Math.cos(a) * d, z + Math.sin(a) * d] as const;
      return null;
    };
    const raise = (name: string, x: number, z: number, r: number, look: number, make: (s: Sculpt, l: Sculpt) => void) => {
      const p = find(x, z, r);
      if (!p) return;
      const s = new Sculpt();
      const l = new Sculpt();
      make(s, l);
      const g = new THREE.Group();
      g.position.set(p[0], land.height(p[0], p[1]), p[1]);
      g.add(painted(s.build()), shining(l.build()));
      scene.add(g);
      vistas.push({ name, look: g.position.clone().setY(g.position.y + look), dist: r * 3.1, height: look + 8 });
    };
    raise('The Giant’s Sword', 520, -640, 16, 26, (s, l) => {
      s.box([7, 46, 1.6], 0x8a8c98, [0, 20, 0], [0.09, 0, 0.13]).box([3, 46, 2.1], 0xa8aab8, [0, 20, 0], [0.09, 0, 0.13]).box([20, 2.6, 3.2], GOLD, [-5.6, 43.6, 3.9], [0.09, 0, 0.13]).rod(0.95, 1.1, 11, 0x4a3426, [-6.4, 50, 4.5], [0.09, 0, 0.13], 10).ball(2, GOLD, [-7.2, 56.4, 5.1]);
      l.box([0.5, 34, 2.3], 0x7ad8ff, [-0.8, 24, 0.5], [0.09, 0, 0.13], 1.5).gem(1.2, 0xff5a4a, [-5.6, 43.6, 5.4], 1, undefined, 2);
      for (let i = 0; i < 12; i++) s.gem(3, i % 2 ? 0x5e5a5a : 0x6e6a68, [Math.cos(i * 0.52) * (6 + (i % 3) * 2), 0.4, Math.sin(i * 0.52) * (5 + (i % 3) * 2)], [1, 0.7, 1], [i, i, i], 1, 1);
    });
    raise('The Bones of Vharoth', -900, 60, 22, 9, (s, l) => {
      const inner = new Sculpt();
      const eyes = new Sculpt();
      KINDS['bones'].make(inner, eyes, 0xff7a3a, Math.random);
      s.put(inner.build(), [0, -0.6, 0], 0.4, 3.6);
      l.put(eyes.build(), [0, -0.6, 0], 0.4, 3.6);
    });
    raise('The Broken Gate', 1100, 380, 17, 15, (s, l) => {
      for (let i = 0; i < 17; i++) {
        if (i === 4 || i === 5 || i === 12) continue;
        const a = (i / 17) * Math.PI * 2;
        s.box([5.4, 4.6, 4.2], i % 2 ? 0x5a5660 : 0x6a6670, [Math.cos(a) * 14, 14 + Math.sin(a) * 14, 0], [0, 0, a]);
        l.box([0.4, 2.6, 4.4], 0xb08aff, [Math.cos(a) * 11.6, 14 + Math.sin(a) * 11.6, 0], [0, 0, a], 1.6);
      }
      for (const [x, y, z] of [[7, 32, 3], [-3, 34, -2], [19, 24, 2], [-14, 0.6, 9]]) s.box([4.6, 4, 3.8], 0x5a5660, [x, y, z], [x, y * 0.3, z]);
      l.ring(9.6, 0.16, 0xb08aff, [0, 14, 0], [0, 0, 0], 1.7, 56);
    });
  }
}
