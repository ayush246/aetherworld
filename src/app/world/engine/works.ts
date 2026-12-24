/**
 * Works: things individuals make from their tribe's stores and leave in the world for good.
 *
 * Somebody with a mind to make something picks what (by their trade, and by what the realm is
 * short of), fetches the materials from the stockpile, carries them to a clear spot and builds;
 * others may lend a hand, and work that was interrupted is taken up again later. A finished work
 * carries its maker's name, does something useful, and is part of the save. When a realm has all
 * it has room for, people improve what is there instead.
 *
 * Each work is drawn from its kind, seed and level alone, so the save only stores those.
 */
import * as THREE from 'three';
import type { Ctx } from './ctx';
import type { Person } from './people';
import type { Simulation } from './sim';
import type { Res, Society, Tribe } from './society';
import type { Realm } from './realm';
import { animateRig, buildRig } from './character';
import { registerNightGlow } from './daynight';
import { glowMat } from './effects';
import { model } from './models';
import { disciplineById, DISCIPLINES } from './powers';
import { dressRig } from './race-look';
import { raceById, RACES } from './races';
import { surfaced } from './surfaces';

export type WorkKind = 'garden' | 'lantern' | 'hearth' | 'statue' | 'ward' | 'font' | 'sculpture';
type Cost = Partial<Record<Res, number>>;

interface Recipe {
  /** "a garden" */
  what: string;
  cost: Cost;
  /** Seconds of one person's work. Several share it. */
  work: number;
  /** Solid radius on the ground. */
  r: number;
  /** Most of this kind in one realm. */
  max: number;
  effect: string;
  /** Trades and disciplines drawn to making it. */
  makers: string[];
  /** What a visitor is doing there (nothing to visit if absent). */
  visit?: string;
}

export const RECIPES: Record<WorkKind, Recipe> = {
  garden: { what: 'a garden', cost: { wood: 8, food: 6 }, work: 50, r: 1.7, max: 3, effect: 'Grows food for the realm', makers: ['Gardener', 'Pilgrim', 'wildcaller'], visit: 'Tending' },
  lantern: { what: 'a lantern', cost: { wood: 6, aether: 5 }, work: 35, r: 0.45, max: 4, effect: 'Lights the way after dark', makers: ['Signal Monk', 'Courier', 'Packet Runner', 'tempo'] },
  hearth: { what: 'a hearth', cost: { wood: 10, stone: 8 }, work: 45, r: 1.1, max: 2, effect: 'Mends those who rest beside it', makers: ['Merchant', 'Musician', 'elemental'], visit: 'Warming up at' },
  statue: { what: 'a statue', cost: { stone: 18 }, work: 110, r: 1.2, max: 3, effect: 'Honours a hero of the realm', makers: ['Builder', 'Scholar', 'Archivist', 'bastion', 'seismic'], visit: 'Admiring' },
  ward: { what: 'a ward', cost: { wood: 12, aether: 8 }, work: 70, r: 0.8, max: 2, effect: 'Burns Hollow that come near', makers: ['Glitch Hunter', 'Gate Guard', 'arcane', 'void'] },
  font: { what: 'an aether font', cost: { stone: 10, aether: 10 }, work: 80, r: 1.4, max: 2, effect: 'Draws up aether and restores wielders', makers: ['Data Weaver', 'Tinkerer', 'psychic', 'engineer'], visit: 'Listening to' },
  sculpture: { what: 'a sculpture', cost: { stone: 8, wood: 6, aether: 4 }, work: 80, r: 1.2, max: 5, effect: 'One of a kind', makers: ['Musician', 'Scholar', 'Cartographer', 'Tinkerer', 'phantom', 'psychic'], visit: 'Admiring' },
};
const KINDS = Object.keys(RECIPES) as WorkKind[];

/** Works one realm has room for, and how far each can be improved. */
const ROOM = 14;
const MAX_LEVEL = 3;
/** Left in the stores for everyone else when somebody takes materials. */
const LEAVE: Record<Res, number> = { food: 12, wood: 9, stone: 9, aether: 4 };

export type WorkSave = {
  k: WorkKind;
  x: number;
  z: number;
  yaw: number;
  seed: number;
  name: string;
  by: string;
  /** Statues: the hero's discipline and race. */
  hero?: [string, string];
  /** Finished levels (0: never finished yet), and progress on the next one while `open`. */
  lv: number;
  p: number;
  open: boolean;
};

/** One row of the creations list. */
export interface WorkEntry {
  id: string;
  name: string;
  what: string;
  maker: string;
  realm: string;
  color: string;
  effect: string;
  level: number;
  /** 0…1 while being built or improved, null when it is not. */
  progress: number | null;
}

/** What somebody has set out to make; kept while they are called away. */
export interface Making {
  kind: WorkKind;
  cost: Cost;
  pos: THREE.Vector3;
  hero: Person | null;
  /** An existing work to improve instead of making a new one. */
  improve: Work | null;
  /** The materials were taken from the stores. */
  paid: boolean;
  /** The work itself, once begun. */
  work: Work | null;
  helper: boolean;
}

const costOf = (kind: WorkKind, level: number): Cost =>
  Object.fromEntries(Object.entries(RECIPES[kind].cost).map(([r, n]) => [r, Math.round(n * (1 + level * 0.5))]));
const entries = (c: Cost) => Object.entries(c) as [Res, number][];

function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// --------------------------------------------------------------------- names

const ADJ = ['Quiet', 'Burning', 'Patient', 'Wandering', 'Silent', 'Bright', 'Last', 'Unbroken', 'Sleeping', 'Distant', 'Gentle', 'Restless', 'Hidden', 'First', 'Falling', 'Golden'];
const NOUN = ['Star', 'Promise', 'River', 'Echo', 'Crown', 'Horizon', 'Memory', 'Storm', 'Question', 'Tide', 'Signal', 'Dream', 'Bridge', 'Song', 'Threshold', 'Morning'];

function nameOf(kind: WorkKind, by: Person, hero: Person | null, seed: number): string {
  const rand = seeded(seed ^ 0x5bd1);
  const adj = ADJ[Math.floor(rand() * ADJ.length)];
  const noun = NOUN[Math.floor(rand() * NOUN.length)];
  const first = by.name.split(' ')[0];
  switch (kind) {
    case 'garden': return `${first}'s Garden`;
    case 'hearth': return `${first}'s Hearth`;
    case 'lantern': return `Lantern of the ${adj} ${noun}`;
    case 'statue': return `Statue of ${hero?.name ?? 'the Unknown'}`;
    case 'ward': return `Ward of the ${adj} ${noun}`;
    case 'font': return `Font of the ${noun}`;
    default: return `The ${adj} ${noun}`;
  }
}

// -------------------------------------------------------------------- shapes

interface Palette {
  stone: THREE.Material;
  wood: THREE.Material;
  leaf: THREE.Material;
  soil: THREE.Material;
  accent: THREE.Material;
  lamp: THREE.Material;
  fire: THREE.Material;
  berry: THREE.Material;
}
const palettes = new Map<Realm, Palette>();
function palette(r: Realm): Palette {
  let p = palettes.get(r);
  if (p) return p;
  const ground = r.groundColor();
  const std = (c: number, mix = 0.2) => new THREE.MeshStandardMaterial({ color: new THREE.Color(c).lerp(ground, mix), roughness: 0.88, side: THREE.DoubleSide });
  const lamp = glowMat(new THREE.Color(0xffd9a0).lerp(new THREE.Color(r.def.color), 0.35), 2.2);
  registerNightGlow(lamp);
  p = {
    stone: surfaced(std(0x9a9aa2), 'rock', 0.7), wood: surfaced(std(0x74502f, 0.05), 'planks', 0.6), leaf: std(0x4f9a3f, 0.1), soil: std(0x3a2a1c, 0.1),
    accent: glowMat(r.def.color, 1.7), lamp, fire: glowMat(0xff8a3a, 2.4), berry: std(0xff5a4a, 0),
  };
  palettes.set(r, p);
  return p;
}

const BOX = new THREE.BoxGeometry(1, 1, 1);
const ROD = new THREE.CylinderGeometry(1, 1, 1, 8);
const CONE = new THREE.ConeGeometry(1, 1, 7);
const BALL = new THREE.IcosahedronGeometry(1, 1);
const GEM = new THREE.OctahedronGeometry(1, 0);
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _n = new THREE.Matrix3();
const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

type Size = number | [number, number, number];

/**
 * Gathers shapes into one mesh per material, with triangles ordered from the ground up, so a
 * work can be drawn as far as it has been built.
 */
class Sculptor {
  private readonly parts = new Map<THREE.Material, { geo: THREE.BufferGeometry; m: THREE.Matrix4 }[]>();

  put(geo: THREE.BufferGeometry, mat: THREE.Material, m: THREE.Matrix4): this {
    let list = this.parts.get(mat);
    if (!list) this.parts.set(mat, (list = []));
    list.push({ geo, m: m.clone() });
    return this;
  }

  add(geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, s: Size = 1, rx = 0, ry = 0, rz = 0): this {
    _q.setFromEuler(_e.set(rx, ry, rz, 'YXZ'));
    return this.put(geo, mat, _m.compose(_v.set(x, y, z), _q, typeof s === 'number' ? _w.setScalar(s) : _w.set(...s)));
  }

  /** A round bar from a to b. */
  rod(a: THREE.Vector3, b: THREE.Vector3, r: number, mat: THREE.Material): this {
    const d = b.clone().sub(a);
    _q.setFromUnitVectors(UP, d.clone().normalize());
    return this.put(ROD, mat, _m.compose(a.clone().lerp(b, 0.5), _q, _w.set(r, d.length(), r)));
  }

  /** Meshes, each with the height at which every triangle sits (ascending). */
  finish(): { mesh: THREE.Mesh; heights: Float32Array }[] {
    const out: { mesh: THREE.Mesh; heights: Float32Array }[] = [];
    for (const [mat, list] of this.parts) {
      const tris: { y: number; p: number[] }[] = [];
      for (const { geo, m } of list) {
        const pos = geo.getAttribute('position');
        const nor = geo.getAttribute('normal');
        const idx = geo.index;
        const n = idx ? idx.count : pos.count;
        _n.getNormalMatrix(m);
        for (let i = 0; i + 2 < n; i += 3) {
          const p: number[] = [];
          let y = 0;
          for (let k = 0; k < 3; k++) {
            const j = idx ? idx.getX(i + k) : i + k;
            _v.fromBufferAttribute(pos, j).applyMatrix4(m);
            _w.fromBufferAttribute(nor, j).applyMatrix3(_n).normalize();
            p.push(_v.x, _v.y, _v.z, _w.x, _w.y, _w.z);
            y += _v.y / 3;
          }
          tris.push({ y, p });
        }
      }
      tris.sort((a, b) => a.y - b.y);
      const position = new Float32Array(tris.length * 9);
      const normal = new Float32Array(tris.length * 9);
      tris.forEach(({ p }, t) => {
        for (let k = 0; k < 3; k++) {
          for (let c = 0; c < 3; c++) {
            position[t * 9 + k * 3 + c] = p[k * 6 + c];
            normal[t * 9 + k * 3 + c] = p[k * 6 + 3 + c];
          }
        }
      });
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(position, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
      const mesh = new THREE.Mesh(geo, mat);
      const lit = mat instanceof THREE.MeshStandardMaterial;
      mesh.castShadow = mesh.receiveShadow = lit;
      out.push({ mesh, heights: Float32Array.from(tris, (t) => t.y) });
    }
    return out;
  }
}

/** A stepped stone base, deep enough to meet sloping ground. */
function plinth(s: Sculptor, p: Palette, w: number, h: number): void {
  s.add(BOX, p.stone, 0, -0.2, 0, [w * 1.25, 0.8, w * 1.25]);
  s.add(BOX, p.stone, 0, 0.2 + h / 2, 0, [w, h, w]);
  s.add(BOX, p.stone, 0, 0.2 + h, 0, [w * 1.12, 0.1, w * 1.12]);
}

function shapeGarden(s: Sculptor, p: Palette, rand: () => number, lv: number): void {
  const round = rand() < 0.45;
  if (round) {
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      s.add(model(`rock${i % 3}`) ?? BALL, p.stone, Math.cos(a) * 1.45, 0.05, Math.sin(a) * 1.45, 0.24 + rand() * 0.08, 0, rand() * 6);
    }
    s.add(ROD, p.soil, 0, 0, 0, [1.4, 0.36, 1.4]);
  } else {
    for (const k of [-1, 1]) {
      s.add(BOX, p.wood, 0, 0.05, k * 1.05, [2.9, 0.6, 0.1]);
      s.add(BOX, p.wood, k * 1.4, 0.05, 0, [0.1, 0.6, 2.1]);
      for (const j of [-1, 1]) s.add(BOX, p.wood, k * 1.4, 0.15, j * 1.05, [0.16, 0.8, 0.16]);
    }
    s.add(BOX, p.soil, 0, 0, 0, [2.75, 0.4, 2.05]);
  }
  const crop = Math.floor(rand() * 3);
  for (let i = 0; i < 10 + lv * 5; i++) {
    const a = i * 2.4;
    const r = Math.sqrt((i + 0.5) / (10 + lv * 5));
    const x = Math.cos(a) * r * 1.15;
    const z = Math.sin(a) * r * (round ? 1.15 : 0.85);
    const h = 0.4 + rand() * 0.35;
    if (crop === 0) s.add(CONE, p.leaf, x, 0.18 + h / 2, z, [0.14, h, 0.14], (rand() - 0.5) * 0.3, 0, (rand() - 0.5) * 0.3);
    else s.add(BALL, p.leaf, x, 0.26, z, [0.2, 0.17 + h * 0.2, 0.2], 0, rand() * 6);
    if (crop > 0 || i % 3 === 0) s.add(GEM, crop === 1 ? p.berry : p.accent, x + 0.07, crop ? 0.45 : 0.2 + h, z + 0.05, 0.07);
  }
  // An arch over the bed for climbing plants.
  if (lv > 1) {
    const pts = Array.from({ length: 9 }, (_, i) => new THREE.Vector3(Math.cos((i / 8) * Math.PI) * 1.3, 0.2 + Math.sin((i / 8) * Math.PI) * 2, 0));
    for (let i = 0; i < 8; i++) {
      s.rod(pts[i], pts[i + 1], 0.045, p.wood);
      s.add(BALL, p.leaf, pts[i].x, pts[i].y, pts[i].z, 0.17 + rand() * 0.08);
    }
  }
}

function shapeLantern(s: Sculptor, p: Palette, rand: () => number, lv: number): void {
  s.add(model('rock0') ?? BALL, p.stone, 0, -0.05, 0, [0.42, 0.3, 0.42], 0, rand() * 6);
  const arms = lv + (rand() < 0.5 ? 1 : 0);
  const h = 2.5 + rand() * 0.6;
  s.rod(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, h, 0), 0.07, p.wood);
  s.add(CONE, p.wood, 0, h + 0.12, 0, [0.12, 0.26, 0.12]);
  for (let i = 0; i < arms; i++) {
    const a = (i / arms) * Math.PI * 2;
    const x = Math.cos(a) * 0.65;
    const z = Math.sin(a) * 0.65;
    const y = h - 0.18 - (i % 2) * 0.3;
    s.rod(new THREE.Vector3(0, y - 0.25, 0), new THREE.Vector3(x, y, z), 0.035, p.wood);
    s.add(CONE, p.wood, x, y - 0.12, z, [0.2, 0.14, 0.2]);
    s.add(ROD, p.lamp, x, y - 0.33, z, [0.12, 0.28, 0.12]);
    s.add(ROD, p.wood, x, y - 0.49, z, [0.15, 0.05, 0.15]);
  }
}

function shapeHearth(s: Sculptor, p: Palette, rand: () => number, lv: number): void {
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    s.add(model(`rock${i % 3}`) ?? BALL, p.stone, Math.cos(a) * 0.85, 0.08, Math.sin(a) * 0.85, 0.24 + rand() * 0.07, 0, rand() * 6);
  }
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    s.rod(new THREE.Vector3(Math.cos(a) * 0.55, 0.05, Math.sin(a) * 0.55), new THREE.Vector3(-Math.cos(a) * 0.08, 0.62, -Math.sin(a) * 0.08), 0.075, p.wood);
    s.add(CONE, p.fire, Math.cos(a + 0.6) * 0.16, 0.5 + rand() * 0.15, Math.sin(a + 0.6) * 0.16, [0.15, 0.7 + rand() * 0.4, 0.15], 0, 0, (rand() - 0.5) * 0.3);
  }
  // Log seats; a spit and pot once somebody has improved it.
  for (let i = 0; i < 2 + lv; i++) {
    const a = 0.8 + (i / (2 + lv)) * Math.PI * 2;
    const c = new THREE.Vector3(Math.cos(a) * 2.1, 0.2, Math.sin(a) * 2.1);
    const t = new THREE.Vector3(-Math.sin(a), 0, Math.cos(a)).multiplyScalar(0.6);
    s.rod(c.clone().sub(t), c.clone().add(t), 0.2, p.wood);
  }
  if (lv > 1) {
    for (const k of [-1, 1]) s.rod(new THREE.Vector3(k * 1.05, 0, 0), new THREE.Vector3(k * 0.95, 1.6, 0), 0.05, p.wood);
    s.rod(new THREE.Vector3(-1.05, 1.5, 0), new THREE.Vector3(1.05, 1.5, 0), 0.035, p.wood);
    s.add(BALL, p.stone, 0, 1.15, 0, [0.3, 0.26, 0.3]);
  }
}

function shapeStatue(s: Sculptor, p: Palette, lv: number, hero: [string, string] | undefined): void {
  plinth(s, p, 1.5, 0.7 + lv * 0.15);
  const top = 0.25 + 0.7 + lv * 0.15;
  const disc = disciplineById(hero?.[0] ?? '') ?? DISCIPLINES[0];
  const race = raceById(hero?.[1]) ?? RACES.human;
  // The hero's own body and weapon, posed once and turned to stone.
  const rig = buildRig({ cloth: 0, cloth2: 0, skin: 0, accent: 0 });
  dressRig(rig, race, 0, seeded(7));
  const weapon = disc.buildWeapon();
  rig.handR.add(weapon.group);
  if (weapon.offhand) rig.handL.add(weapon.offhand);
  for (let i = 0; i < 4; i++) animateRig(rig, { speed: 0, airborne: false, cast: 0.75, dt: 1, time: 0, pose: disc.pose, cape: false });
  const k = 1.35 * race.scale.wielder;
  const root = new THREE.Group();
  root.add(rig.root);
  root.position.y = top;
  root.scale.setScalar(k);
  root.updateMatrixWorld(true);
  const inWeapon = (o: THREE.Object3D | null): boolean => !!o && (o === weapon.group || o === weapon.offhand || inWeapon(o.parent));
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.visible || !m.geometry.getAttribute('normal')) return;
    const mat = m.material as THREE.MeshStandardMaterial;
    const glows = !mat.isMeshStandardMaterial || (mat.emissiveIntensity > 1 && mat.emissive?.getHex() > 0);
    // See-through effects (auras, trails) are not something you can carve.
    if (mat.transparent && mat.opacity < 0.6) return;
    s.put(m.geometry, inWeapon(o) && glows ? p.accent : p.stone, m.matrixWorld);
  });
  if (lv > 1) for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) s.add(GEM, p.accent, x * 0.9, 0.42, z * 0.9, [0.1, 0.24, 0.1]);
}

function shapeWard(s: Sculptor, p: Palette, rand: () => number, lv: number): void {
  s.add(model('rock1') ?? BALL, p.stone, 0, -0.05, 0, [0.85, 0.35, 0.85], 0, rand() * 6);
  const head = model('totem');
  let y = 0.1;
  for (let i = 0; i < 1 + lv; i++) {
    const k = 0.85 - i * 0.12;
    if (head) s.add(head, p.wood, 0, y, 0, k, 0, i * Math.PI * (rand() < 0.5 ? 0.5 : 1));
    else s.add(BOX, p.wood, 0, y + 0.65 * k, 0, [k, 1.25 * k, k]);
    y += 1.27 * k;
  }
  s.add(GEM, p.accent, 0, y + 0.45, 0, [0.24, 0.5, 0.24]);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    s.add(GEM, p.accent, Math.cos(a) * 1.05, 0.2, Math.sin(a) * 1.05, [0.08, 0.3, 0.08], 0, 0, -Math.cos(a) * 0.3);
  }
}

function shapeFont(s: Sculptor, p: Palette, rand: () => number, lv: number): void {
  const well = model('well');
  if (well) s.add(well, p.stone, 0, -0.25, 0, [1.25, 0.8, 1.25]);
  else s.add(ROD, p.stone, 0, 0.2, 0, [1.25, 0.9, 1.25]);
  s.add(ROD, p.accent, 0, 0.5, 0, [1.05, 0.05, 1.05]);
  const crystal = model('crystal') ?? GEM;
  s.add(crystal, p.accent, 0, 0.7, 0, 0.45 + lv * 0.08, 0, rand() * 6);
  const n = 3 + lv;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const foot = new THREE.Vector3(Math.cos(a) * 1.35, -0.2, Math.sin(a) * 1.35);
    const tip = new THREE.Vector3(Math.cos(a) * 0.95, 1.7 + lv * 0.25, Math.sin(a) * 0.95);
    s.rod(foot, tip, 0.1, p.stone);
    s.add(GEM, p.stone, tip.x, tip.y + 0.1, tip.z, [0.13, 0.28, 0.13]);
  }
}

/** No two alike: a form picked and proportioned by the maker's seed. */
function shapeSculpture(s: Sculptor, p: Palette, rand: () => number, lv: number): void {
  plinth(s, p, 1.4, 0.35);
  const base = 0.6;
  const mats = [p.stone, p.wood, p.stone];
  const size = 1 + lv * 0.14;
  switch (Math.floor(rand() * 5)) {
    case 0: { // a twisting tower of slabs
      const n = 9 + Math.floor(rand() * 8);
      const twist = 0.15 + rand() * 0.4;
      for (let i = 0; i < n; i++) {
        const w = (0.95 - (i / n) * (0.3 + rand() * 0.3)) * size;
        s.add(BOX, i % 4 === 3 ? p.accent : mats[i % 3], 0, base + (i + 0.5) * 0.19 * size, 0, [w, 0.16 * size, w * 0.45], 0, i * twist);
      }
      break;
    }
    case 1: { // rings nested about a heart
      const c = base + 1.25 * size;
      const n = 3 + Math.floor(rand() * 3);
      for (let i = 0; i < n; i++) s.add(new THREE.TorusGeometry(1, 0.075, 6, 22), i % 2 ? p.wood : p.stone, 0, c, 0, (0.55 + i * 0.17) * size, rand() * 3, rand() * 3);
      s.add(BALL, p.accent, 0, c, 0, 0.24 * size);
      s.rod(new THREE.Vector3(0, base, 0), new THREE.Vector3(0, c - 0.5 * size, 0), 0.09, p.stone);
      break;
    }
    case 2: { // a balanced cairn
      let y = base;
      const n = 5 + Math.floor(rand() * 3);
      for (let i = 0; i < n; i++) {
        const r = (0.55 - i * 0.055 + rand() * 0.1) * size;
        const h = r * (0.45 + rand() * 0.3);
        s.add(model(`rock${i % 3}`) ?? BALL, i === n - 1 ? p.accent : p.stone, (rand() - 0.5) * 0.14, y + h, (rand() - 0.5) * 0.14, [r, h, r], 0, rand() * 6);
        y += h * 1.72;
      }
      break;
    }
    case 3: { // a tree of branches bearing light
      const grow = (a: THREE.Vector3, d: THREE.Vector3, len: number, r: number, depth: number) => {
        const b = a.clone().addScaledVector(d, len);
        s.rod(a, b, r, p.wood);
        if (!depth) {
          s.add(GEM, p.accent, b.x, b.y, b.z, [0.09, 0.17, 0.09]);
          return;
        }
        const n = 2 + Math.floor(rand() * 2);
        const turn = rand() * 6;
        for (let i = 0; i < n; i++) {
          const t = turn + (i / n) * Math.PI * 2;
          const o = new THREE.Vector3(Math.cos(t), 0, Math.sin(t)).multiplyScalar(0.55 + rand() * 0.35);
          grow(b, d.clone().add(o).setY(Math.max(0.35, d.y * 0.85)).normalize(), len * 0.68, r * 0.62, depth - 1);
        }
      };
      grow(new THREE.Vector3(0, base, 0), UP.clone(), 0.95 * size, 0.13, 3);
      break;
    }
    default: { // a ribbon of shards climbing in a spiral
      const n = 14 + Math.floor(rand() * 8);
      const turns = 1.2 + rand() * 1.3;
      s.rod(new THREE.Vector3(0, base, 0), new THREE.Vector3(0, base + 2.5 * size, 0), 0.07, p.wood);
      for (let i = 0; i < n; i++) {
        const t = i / (n - 1);
        const a = t * turns * Math.PI * 2;
        const r = (0.62 - t * 0.35) * size;
        s.add(GEM, i % 3 ? p.stone : p.accent, Math.cos(a) * r, base + 0.25 + t * 2.3 * size, Math.sin(a) * r, [0.12, 0.34 - t * 0.12, 0.2], 0, -a, 0.5);
        s.rod(new THREE.Vector3(0, base + 0.25 + t * 2.3 * size, 0), new THREE.Vector3(Math.cos(a) * r, base + 0.25 + t * 2.3 * size, Math.sin(a) * r), 0.022, p.wood);
      }
    }
  }
}

// ---------------------------------------------------------------------- work

export class Work {
  level = 0;
  progress = 0;
  /** Being built, or improved to its next level. */
  open = true;
  /** Added to the realm's places to visit. */
  visitable = false;
  private readonly group = new THREE.Group();
  private parts: { mesh: THREE.Mesh; heights: Float32Array }[] = [];
  private shownTo = -1;
  private readonly sub: Element | null;

  constructor(
    ctx: Ctx,
    readonly id: string,
    readonly kind: WorkKind,
    readonly tribe: Tribe,
    readonly pos: THREE.Vector3,
    readonly yaw: number,
    readonly seed: number,
    readonly name: string,
    readonly by: string,
    readonly hero: [string, string] | undefined,
  ) {
    this.group.position.copy(pos);
    this.group.rotation.y = yaw;
    tribe.realm.group.add(this.group);
    tribe.realm.obstacles.add(pos.x, pos.z, RECIPES[kind].r);
    const plate = ctx.labels.nameplate(this.group, '', '', tribe.css, kind === 'garden' || kind === 'hearth' ? 2.3 : 3.9, 20);
    // Text, not markup: these come back from the save file.
    plate.element.querySelector('b')!.textContent = name;
    this.sub = plate.element.querySelector('span');
  }

  get label(): string {
    return this.open ? `${this.level ? 'Being improved' : 'Being made'} · ${Math.floor(this.progress * 100)}%` : `Made by ${this.by}`;
  }

  /** (Re)build the shape for the level it has, or is being raised to for the first time. */
  shape(): void {
    for (const p of this.parts) {
      p.mesh.removeFromParent();
      p.mesh.geometry.dispose();
    }
    const s = new Sculptor();
    const p = palette(this.tribe.realm);
    const rand = seeded(this.seed);
    const lv = Math.max(1, this.level);
    switch (this.kind) {
      case 'garden': shapeGarden(s, p, rand, lv); break;
      case 'lantern': shapeLantern(s, p, rand, lv); break;
      case 'hearth': shapeHearth(s, p, rand, lv); break;
      case 'statue': shapeStatue(s, p, lv, this.hero); break;
      case 'ward': shapeWard(s, p, rand, lv); break;
      case 'font': shapeFont(s, p, rand, lv); break;
      case 'sculpture': shapeSculpture(s, p, rand, lv); break;
    }
    this.parts = s.finish();
    for (const x of this.parts) this.group.add(x.mesh);
    this.shownTo = -1;
    this.pose();
  }

  /** Draw as much of it as has been built. */
  pose(): void {
    const k = this.level > 0 ? 1 : Math.max(0.04, this.progress);
    const step = Math.floor(k * 60);
    if (this.sub) this.sub.textContent = this.label;
    if (step === this.shownTo) return;
    this.shownTo = step;
    let lo = Infinity, hi = -Infinity;
    for (const { heights } of this.parts) {
      lo = Math.min(lo, heights[0]);
      hi = Math.max(hi, heights[heights.length - 1]);
    }
    const y = lo + (hi - lo) * k + 1e-3;
    for (const { mesh, heights } of this.parts) {
      let n = heights.length;
      if (k < 1) {
        let a = 0;
        while (a < n) {
          const mid = (a + n) >> 1;
          if (heights[mid] <= y) a = mid + 1;
          else n = mid;
        }
      }
      mesh.geometry.setDrawRange(0, n * 3);
    }
  }
}

// --------------------------------------------------------------------- works

export class Works {
  private readonly byTribe = new Map<Tribe, Work[]>();
  /** Sim time before which nobody in the tribe starts something new. */
  private readonly rest = new Map<Tribe, number>();
  readonly stats = { begun: 0, finished: 0, improved: 0, burned: 0, yielded: 0, mended: 0 };
  /** Called when something is begun or finished (the world saves itself). */
  onChange: (() => void) | null = null;
  private t = 0;

  constructor(private readonly ctx: Ctx, private readonly sim: Simulation, private readonly society: Society) {}

  in(t: Tribe): Work[] {
    let list = this.byTribe.get(t);
    if (!list) this.byTribe.set(t, (list = []));
    return list;
  }

  // -------------------------------------------------------------- deciding

  /** What this person would make (or help with) now, if anything. */
  propose(p: Person): Making | null {
    const t = this.society.tribeOf(p.home);
    const list = this.in(t);
    const busy = this.sim.people.filter((q) => q.making && q.alive && !q.benched && q.home === p.home);
    const open = list.filter((w) => w.open);
    for (const w of open) {
      if (busy.filter((q) => q.making!.work === w).length >= 3) continue;
      // The maker comes back to their own work; neighbours lend a hand.
      if (w.by === p.name || Math.random() < 0.5) return { kind: w.kind, cost: {}, pos: w.pos, hero: null, improve: null, paid: true, work: w, helper: w.by !== p.name };
    }
    const atOnce = p.home.def.id === 'nexus' ? 2 : 1;
    if (open.length + busy.filter((q) => !q.making!.work).length >= atOnce) return null;
    let ready = this.rest.get(t);
    if (ready === undefined) this.rest.set(t, (ready = this.sim.time + 20 + Math.random() * 90));
    if (this.sim.time < ready) return null;

    if (list.length < ROOM) {
      const kind = this.pickKind(p, t, list);
      if (!kind) return null;
      const hero = kind === 'statue' ? this.hero(t, list) : null;
      const pos = this.site(t, RECIPES[kind].r);
      return pos && { kind, cost: costOf(kind, 0), pos, hero, improve: null, paid: false, work: null, helper: false };
    }
    // No room left: improve something, their own before others'.
    const next = list
      .filter((w) => w.level < MAX_LEVEL && this.affords(t, costOf(w.kind, w.level)))
      .sort((a, b) => a.level - b.level || Number(b.by === p.name) - Number(a.by === p.name))[0];
    return next ? { kind: next.kind, cost: costOf(next.kind, next.level), pos: next.pos, hero: null, improve: next, paid: false, work: null, helper: false } : null;
  }

  private affords(t: Tribe, c: Cost): boolean {
    return entries(c).every(([r, n]) => t.store[r] >= n + LEAVE[r]);
  }

  private pickKind(p: Person, t: Tribe, list: Work[]): WorkKind | null {
    const troubled = this.sim.hollow.some((h) => h.alive && h.realm === t.realm);
    let total = 0;
    const options: [WorkKind, number][] = [];
    for (const kind of KINDS) {
      const r = RECIPES[kind];
      const have = list.filter((w) => w.kind === kind).length;
      if (have >= r.max || !this.affords(t, r.cost)) continue;
      if (kind === 'statue' && !this.hero(t, list)) continue;
      let w = 1 / (1 + have);
      if (r.makers.includes(p.title) || (p.discipline && r.makers.includes(p.discipline.id))) w *= 3.5;
      if (kind === 'garden') w *= 1 + t.need('food') * 2;
      if (kind === 'font') w *= 1 + t.need('aether');
      if (kind === 'ward' && troubled) w *= 2.5;
      options.push([kind, w]);
      total += w;
    }
    let roll = Math.random() * total;
    for (const [kind, w] of options) if ((roll -= w) <= 0) return kind;
    return null;
  }

  /** The tribe's most celebrated wielder without a statue yet. */
  private hero(t: Tribe, list: Work[]): Person | null {
    let best: Person | null = null;
    for (const p of this.sim.people) {
      if (p.home !== t.realm || !p.discipline || p.kills + p.wins * 2 < 3) continue;
      if (list.some((w) => w.name === `Statue of ${p.name}`)) continue;
      if (!best || p.kills + p.wins * 2 > best.kills + best.wins * 2) best = p;
    }
    return best;
  }

  /** Clear, fairly level ground near where people live. */
  private site(t: Tribe, radius: number): THREE.Vector3 | null {
    const r = t.realm;
    const centres = [t.stockpile, r.plaza, ...r.sites.map((s) => new THREE.Vector3(s.x, s.y, s.z))];
    const near = (list: { x: number; z: number }[], x: number, z: number, d: number) => list.some((o) => Math.hypot(o.x - x, o.z - z) < d);
    for (let i = 0; i < 70; i++) {
      const c = centres[i % centres.length];
      const a = Math.random() * Math.PI * 2;
      const d = 8 + Math.random() * 18 + i * 0.15;
      const x = c.x + Math.cos(a) * d;
      const z = c.z + Math.sin(a) * d;
      if (!r.contains(x, z, 8) || r.obstacles.blocked(x, z, radius + 0.6, 1)) continue;
      if (near([t.stockpile], x, z, 6.5) || near([r.shrine], x, z, 11) || near([r.training], x, z, 14)) continue;
      if (near(r.gates.map((g) => g.pos), x, z, 12) || near(r.homes.map((h) => h.door), x, z, radius + 2.5)) continue;
      if (near(r.spots.map((s) => s.pos), x, z, radius + 1.8) || near(this.society.nodesIn(r).map((n) => n.pos), x, z, radius + 2.4)) continue;
      if (near(this.in(t).map((w) => w.pos), x, z, 5.5)) continue;
      const y = r.height(x, z);
      let lo = y, hi = y;
      for (let k = 0; k < 6; k++) {
        const b = (k / 6) * Math.PI * 2;
        const h = r.height(x + Math.cos(b) * (radius + 0.6), z + Math.sin(b) * (radius + 0.6));
        lo = Math.min(lo, h);
        hi = Math.max(hi, h);
      }
      if (hi - lo > 0.75) continue;
      return new THREE.Vector3(x, (y + lo) / 2, z);
    }
    return null;
  }

  // ---------------------------------------------------------------- making

  /** Take the materials from the stores. False if they have gone in the meantime. */
  pay(p: Person, m: Making): boolean {
    const t = this.society.tribeOf(p.home);
    if (!entries(m.cost).every(([r, n]) => t.store[r] >= n)) return false;
    for (const [r, n] of entries(m.cost)) t.store[r] -= n;
    m.paid = true;
    return true;
  }

  refund(p: Person, m: Making): void {
    if (!m.paid || m.work) return;
    const t = this.society.tribeOf(p.home);
    for (const [r, n] of entries(m.cost)) t.add(r, n);
    m.paid = false;
  }

  /** The materials arrived: start building. Null if there is nowhere left to put it. */
  begin(p: Person, m: Making): Work | null {
    const t = this.society.tribeOf(p.home);
    const list = this.in(t);
    if (m.improve) {
      if (m.improve.open || m.improve.level >= MAX_LEVEL) return null;
      m.improve.open = true;
      m.improve.progress = 0;
      m.improve.pose();
      m.work = m.improve;
      this.sim.event('craft', `${p.name} set about improving ${m.improve.name}`, p.css, t.realm);
    } else {
      // Something else may have been put there while they fetched the materials.
      if (list.length >= ROOM || t.realm.obstacles.blocked(m.pos.x, m.pos.z, RECIPES[m.kind].r, 0.3)) return null;
      const seed = Math.floor(Math.random() * 2 ** 31);
      const yaw = Math.atan2(t.stockpile.x - m.pos.x, t.stockpile.z - m.pos.z);
      const hero: [string, string] | undefined = m.hero?.discipline ? [m.hero.discipline.id, m.hero.race.id] : undefined;
      const w = new Work(this.ctx, `${t.realm.def.id}-${list.length}`, m.kind, t, m.pos.clone(), yaw, seed, nameOf(m.kind, p, m.hero, seed), p.name, hero);
      w.shape();
      list.push(w);
      m.work = w;
      this.stats.begun++;
      this.sim.event('craft', `${p.name} began making ${RECIPES[m.kind].what}`, p.css, t.realm);
    }
    this.rest.set(t, this.sim.time + 140 + Math.random() * 140);
    this.onChange?.();
    return m.work;
  }

  /** Put `dt` seconds of one person's labour in. Returns true once it is finished. */
  labour(w: Work, dt: number): boolean {
    if (!w.open) return true;
    w.progress = Math.min(1, w.progress + dt / RECIPES[w.kind].work);
    if (w.progress < 1) {
      w.pose();
      return false;
    }
    const improved = w.level > 0;
    this.close(w);
    const r = w.tribe.realm;
    if (improved) this.stats.improved++;
    else this.stats.finished++;
    this.sim.event('craft', improved ? `${w.name} was improved` : `${w.by} finished ${w.name}`, w.tribe.css, r);
    this.sim.ping(w.pos.clone().setY(w.pos.y + 1.5), 6, null, r);
    if (w.pos.distanceTo(this.ctx.camera.position) < 90) {
      this.ctx.fx.ring(w.pos, r.def.color, RECIPES[w.kind].r + 2, 0.8);
      this.ctx.glow.emit({ pos: w.pos.clone().setY(w.pos.y + 1.5), count: 40, spread: 1, speed: 2.5, color: r.def.color, size: 0.3, life: 1, intensity: 3, sprite: 'star' });
    }
    this.onChange?.();
    return true;
  }

  private close(w: Work): void {
    w.level = Math.min(MAX_LEVEL, w.level + 1);
    w.progress = 0;
    w.open = false;
    w.shape();
    this.settle(w);
  }

  /** A finished work joins the life of the realm. */
  private settle(w: Work): void {
    if (w.visitable || !w.level) return;
    w.visitable = true;
    const r = w.tribe.realm;
    const visit = RECIPES[w.kind].visit;
    if (visit) {
      const d = w.kind === 'hearth' ? 1.75 : RECIPES[w.kind].r + 1.1;
      for (const a of [0, 1.1, -1.1]) {
        const x = w.pos.x + Math.sin(w.yaw + a) * d;
        const z = w.pos.z + Math.cos(w.yaw + a) * d;
        if (r.contains(x, z, 3) && !r.obstacles.blocked(x, z, 0.4)) r.spots.push({ kind: 'work', pos: new THREE.Vector3(x, r.height(x, z), z), look: w.pos, worker: null, doing: `${visit} ${w.name}` });
      }
    }
    if (w.kind === 'hearth') r.emitters.push({ pos: w.pos.clone().setY(w.pos.y + 0.8), kind: 'ember', rate: 2 });
    if (w.kind === 'font') r.emitters.push({ pos: w.pos.clone().setY(w.pos.y + 1), kind: 'mote', rate: 1.5 });
  }

  // --------------------------------------------------------------- effects

  update(dt: number): void {
    this.t += dt;
    if (this.t < 1) return;
    const s = this.t;
    this.t = 0;
    for (const [t, list] of this.byTribe) {
      for (const w of list) {
        if (!w.level) continue;
        switch (w.kind) {
          case 'garden':
            t.add('food', (w.level * s) / 40);
            this.stats.yielded += (w.level * s) / 40;
            break;
          case 'font':
            t.add('aether', (w.level * s) / 60);
            for (const p of this.sim.people) if (p.isWielder && this.beside(p, w, 12)) p.energy = Math.min(p.maxEnergy, p.energy + 4 * w.level * s);
            break;
          case 'hearth':
            for (const p of this.sim.people) {
              if (p.hp >= p.maxHp || p.hunger >= 1 || !this.beside(p, w, 9)) continue;
              const was = p.hp;
              p.hp = Math.min(p.maxHp, p.hp + 2 * w.level * s);
              this.stats.mended += p.hp - was;
            }
            break;
          case 'ward':
            for (const h of [...this.sim.hollow]) {
              // Nests are for warbands to tear down.
              if (!h.alive || h.hidden || h.kind === 'nest' || h.realm !== t.realm || h.pos.distanceToSquared(w.pos) > (11 + 2 * w.level) ** 2) continue;
              this.sim.hurt(h, 4 * w.level * s, null, { color: t.css, silent: true });
              this.stats.burned += 4 * w.level * s;
              if (h.pos.distanceTo(this.ctx.camera.position) < 80) this.ctx.glow.emit({ pos: h.center, count: 4, speed: 1.5, color: t.realm.def.color, size: 0.25, life: 0.5, intensity: 3, sprite: 'spark' });
            }
            break;
        }
      }
    }
  }

  private beside(p: Person, w: Work, d: number): boolean {
    return p.alive && !p.hidden && p.realm === w.tribe.realm && p.pos.distanceToSquared(w.pos) < d * d;
  }

  // ---------------------------------------------------------- list and save

  entries(): WorkEntry[] {
    return [...this.byTribe.values()].flat().map((w) => ({
      id: w.id, name: w.name, what: RECIPES[w.kind].what.replace(/^an? /, ''), maker: w.by, realm: w.tribe.realm.def.name, color: w.tribe.css,
      effect: RECIPES[w.kind].effect, level: w.level, progress: w.open ? w.progress : null,
    }));
  }

  find(id: string): Work | null {
    for (const list of this.byTribe.values()) for (const w of list) if (w.id === id) return w;
    return null;
  }

  /** How many finished works somebody has to their name. */
  madeBy(p: Person): number {
    return this.in(this.society.tribeOf(p.home)).filter((w) => w.by === p.name && w.level > 0).length;
  }

  /** Materials out of the stores but not yet part of a work, so a save never loses them. */
  inHand(t: Tribe): Record<Res, number> {
    const sum: Record<Res, number> = { food: 0, wood: 0, stone: 0, aether: 0 };
    for (const p of this.sim.people) {
      if (p.home !== t.realm || !p.alive || !p.making?.paid || p.making.work) continue;
      for (const [r, n] of entries(p.making.cost)) sum[r] += n;
    }
    return sum;
  }

  save(t: Tribe): WorkSave[] {
    const round = (x: number, k = 100) => Math.round(x * k) / k;
    return this.in(t).map((w) => ({
      k: w.kind, x: round(w.pos.x), z: round(w.pos.z), yaw: round(w.yaw), seed: w.seed, name: w.name, by: w.by,
      ...(w.hero ? { hero: w.hero } : {}), lv: w.level, p: round(w.progress), open: w.open,
    }));
  }

  /** `dx`, `dz`: how far the realm has moved since the save. */
  load(t: Tribe, saved: unknown, dx = 0, dz = 0): void {
    if (!Array.isArray(saved)) return;
    const list = this.in(t);
    const r = t.realm;
    for (const old of saved as WorkSave[]) {
      if (list.length >= ROOM) break;
      const s = old && { ...old, x: old.x + dx, z: old.z + dz };
      if (!s || !Object.hasOwn(RECIPES, s.k) || ![s.x, s.z, s.yaw, s.seed].every(Number.isFinite) || !r.contains(s.x, s.z)) continue;
      const lv = Math.max(0, Math.min(MAX_LEVEL, s.lv | 0));
      const y = r.height(s.x, s.z);
      let lo = y;
      for (let k = 0; k < 6; k++) {
        const b = (k / 6) * Math.PI * 2;
        const d = RECIPES[s.k].r + 0.6;
        lo = Math.min(lo, r.height(s.x + Math.cos(b) * d, s.z + Math.sin(b) * d));
      }
      const hero = Array.isArray(s.hero) ? ([String(s.hero[0]), String(s.hero[1])] as [string, string]) : undefined;
      const w = new Work(this.ctx, `${r.def.id}-${list.length}`, s.k, t, new THREE.Vector3(s.x, (y + lo) / 2, s.z), s.yaw, s.seed, String(s.name).slice(0, 80), String(s.by).slice(0, 60), hero);
      w.level = lv;
      w.open = lv === 0 || (!!s.open && lv < MAX_LEVEL);
      w.progress = w.open ? Math.max(0, Math.min(0.99, Number(s.p) || 0)) : 0;
      w.shape();
      list.push(w);
      this.settle(w);
    }
  }
}
