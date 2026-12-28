/**
 * Settlements and scenery that people live among: villages (houses, market stalls, a well,
 * benches, lamps, fields), castles (curtain walls, towers, gatehouses, a keep) and the
 * boulders and ruins scattered across the land.
 *
 * Every solid piece registers a footprint with the realm's obstacle grid, so walkers path
 * around it; houses, stalls, benches and gate posts are recorded as places residents go.
 * Geometry is batched into one InstancedMesh per (shape, material) per realm.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { registerNightGlow } from '../nature/daynight';
import { swayMaterial } from '../nature/wind';
import type { Theme } from './realm';
import { glowMat } from '../drawing/effects';
import { model } from '../drawing/models';
import type { Stuff } from '../drawing/props';
import { surfaced, type Surface } from '../drawing/surfaces';
import { feather } from './ground';
import type { PartRef } from './structures';

export type SiteKind = 'village' | 'castle';

export interface Site {
  kind: SiteKind;
  /** World-space centre and ground height. */
  x: number;
  z: number;
  y: number;
  /** Radius the site occupies (kept clear of other scenery). */
  r: number;
  houses: number;
  ruined: boolean;
}

/** A building a resident can go into. */
export interface Home {
  door: THREE.Vector3;
  inside: THREE.Vector3;
  /** The building is a ruin: nobody can go in until it is rebuilt. */
  ruined?: boolean;
}

export type SpotKind = 'stall' | 'vendor' | 'bench' | 'well' | 'post' | 'work';

/** A place a resident stands: at a stall, behind its counter, on a bench, at a gate post. */
export interface Spot {
  kind: SpotKind;
  pos: THREE.Vector3;
  /** Point to face while there. */
  look: THREE.Vector3;
  /** Resident assigned to work here (vendors, guards). */
  worker: unknown;
  /** What a visitor is doing here, e.g. "Admiring The Quiet Star" (works.ts). */
  doing?: string;
}

/** What a realm lends the builders. */
export interface Kit {
  readonly theme: Theme;
  readonly color: number;
  rand(): number;
  height(x: number, z: number): number;
  add(o: THREE.Object3D): void;
  instanced(geo: THREE.BufferGeometry, mat: THREE.Material, ms: THREE.Matrix4[], shadow?: boolean): THREE.InstancedMesh;
  /** A destructible building made of instance slots (see structures.ts). */
  building(pos: THREE.Vector3, r: number, parts: PartRef[], home: Home | null): void;
  solid(x: number, z: number, r: number): void;
  /** True if a circle of radius r at (x, z) touches no solid. */
  free(x: number, z: number, r: number): boolean;
  /** Lay a disc or ring over the ground, following it. */
  lay(p: { x: number; z: number }, inner: number, outer: number, mat: THREE.Material, lift?: number): THREE.Mesh;
  /** A free point between minR and maxR from the realm centre, clear of sites and solids. */
  place(minR: number, maxR: number, clearance: number): THREE.Vector3 | null;
  animate(fn: (t: number, dt: number) => void): void;
  emit(pos: THREE.Vector3, kind: 'smoke' | 'ember' | 'spark' | 'mote', rate: number): void;
  home(h: Home): void;
  spot(kind: SpotKind, pos: THREE.Vector3, look: THREE.Vector3): void;
}

// ------------------------------------------------------------------ styles

type RoofKind = 'gable' | 'pyramid' | 'dome' | 'flat';

export interface Style {
  wall: number;
  roof: number;
  trim: number;
  glow: number;
  stone: number;
  roofKind: RoofKind;
  canopy: number[];
  /** Castle roofs and banners. */
  towerRoof: number;
  banner: number;
  fields: number | null;
}

export const STYLES: Record<Theme, Style> = {
  nexus: { wall: 0x2a3040, roof: 0x1a1e28, trim: 0x4fd8ff, glow: 0x7fdfff, stone: 0x3a4458, roofKind: 'flat', canopy: [0x4fd8ff, 0xff6fe0, 0xffd86a, 0x7fffb0], towerRoof: 0x2a3040, banner: 0x4fd8ff, fields: null },
  ember: { wall: 0x3a2a26, roof: 0x1c1412, trim: 0x6a2a14, glow: 0xff8a3d, stone: 0x2a201e, roofKind: 'gable', canopy: [0xa8401a, 0x6a2a14, 0xd8782a], towerRoof: 0x1c1412, banner: 0xff6a1a, fields: null },
  mind: { wall: 0xd8c0e0, roof: 0x8a4aa0, trim: 0xb070c8, glow: 0xff8ae8, stone: 0x7a5a8a, roofKind: 'dome', canopy: [0xff6fe0, 0xa070ff, 0xffb0f0], towerRoof: 0x8a4aa0, banner: 0xff4fd8, fields: null },
  arcane: { wall: 0xd8d4c8, roof: 0x2c5aa8, trim: 0x8fb8ff, glow: 0x9fc8ff, stone: 0x5a6a7a, roofKind: 'pyramid', canopy: [0x3a6aa8, 0x6aa8ff, 0xd8d4e6], towerRoof: 0x2c5aa8, banner: 0x6aa8ff, fields: 0x5fb8a0 },
  forge: { wall: 0x5a5a60, roof: 0x34343a, trim: 0x8a6a3a, glow: 0xffb13b, stone: 0x4a4a4c, roofKind: 'flat', canopy: [0xffb13b, 0x8a6a3a, 0x5a5a60], towerRoof: 0x34343a, banner: 0xffb13b, fields: null },
  umbra: { wall: 0x1e1828, roof: 0x0c0a10, trim: 0x4a2a6a, glow: 0xb36bff, stone: 0x1a1622, roofKind: 'pyramid', canopy: [0x4a2a6a, 0x7a3aa8, 0x2a1a3a], towerRoof: 0x0c0a10, banner: 0xa64dff, fields: null },
  citadel: { wall: 0xb8ae90, roof: 0xa0442a, trim: 0x8a7a3a, glow: 0xffd27a, stone: 0x8a8470, roofKind: 'gable', canopy: [0xc83a2a, 0xffd86a, 0x2a50a0, 0xe8e0c8], towerRoof: 0xd4a23a, banner: 0x2a2050, fields: 0xc8b04a },
  mirage: { wall: 0xc8a878, roof: 0xb08858, trim: 0x2a7a6e, glow: 0x5dffd9, stone: 0x9a8a66, roofKind: 'flat', canopy: [0x33ffd1, 0xe8d8b0, 0xc84a3a], towerRoof: 0xb08858, banner: 0x33ffd1, fields: 0x8a9a3a },
  circuit: { wall: 0x2a2e36, roof: 0x1a1d22, trim: 0xd4ff3a, glow: 0xd4ff3a, stone: 0x30363e, roofKind: 'flat', canopy: [0xd4ff3a, 0x39d0ff, 0x2a2e36], towerRoof: 0x1a1d22, banner: 0xd4ff3a, fields: null },
  shatter: { wall: 0xa8b0c0, roof: 0x4a5468, trim: 0xdfe8ff, glow: 0xcfe0ff, stone: 0x8a92a4, roofKind: 'gable', canopy: [0xdfe8ff, 0x6a7a9a, 0x4a5468], towerRoof: 0x3a4a6a, banner: 0xdfe8ff, fields: null },
  wild: { wall: 0x6a4a30, roof: 0x5a6a2a, trim: 0x3a2a1a, glow: 0x9aff9a, stone: 0x5a6050, roofKind: 'gable', canopy: [0x4dff7a, 0xd8b05a, 0x8a4a2a], towerRoof: 0x3e6a2a, banner: 0x4dff7a, fields: 0x6aa83a },
  abyss: { wall: 0xe0d2c0, roof: 0xd8746a, trim: 0x2a9a94, glow: 0x7afff0, stone: 0x6a8a88, roofKind: 'dome', canopy: [0x3fd8d2, 0xff9a7a, 0xf0e4d0], towerRoof: 0xb85a64, banner: 0x19c9c4, fields: null },
  aerie: { wall: 0xf0e6d8, roof: 0xd89a5a, trim: 0xe8c070, glow: 0xffd8a0, stone: 0xd0c4b4, roofKind: 'pyramid', canopy: [0xffcdb0, 0xf0f4ff, 0xe8b850], towerRoof: 0x5a8ac0, banner: 0xffc4a8, fields: 0xe0c060 },
  under: { wall: 0x5a5064, roof: 0x7a4a6a, trim: 0x3a8a70, glow: 0x9cf0c0, stone: 0x4a4658, roofKind: 'dome', canopy: [0x9cf0c0, 0xe8a04a, 0x8a6ac0], towerRoof: 0x3a3048, banner: 0x9cf0c0, fields: null },
};

// Shared unit shapes (never disposed: realms live as long as the world).
export const BOX = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
export const CYL = new THREE.CylinderGeometry(1, 1, 1, 10).translate(0, 0.5, 0);
export const CONE = new THREE.ConeGeometry(1, 1, 10).translate(0, 0.5, 0);
const PYRAMID = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4).rotateY(Math.PI / 4).translate(0, 0.5, 0);
const DOME = new THREE.SphereGeometry(0.5, 14, 7, 0, Math.PI * 2, 0, Math.PI / 2);
const ROCK = new THREE.DodecahedronGeometry(1, 0);
export const GABLE = (() => {
  const s = new THREE.Shape();
  s.moveTo(-0.5, 0);
  s.lineTo(0.5, 0);
  s.lineTo(0, 1);
  s.closePath();
  return new THREE.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false }).translate(0, 0, -0.5);
})();
const BANNER = new THREE.PlaneGeometry(1.4, 3.6, 1, 6);

/** A library part, or the plain shape it stands in for (both fill the same unit frame). */
export const shape = (name: string, plain: THREE.BufferGeometry): THREE.BufferGeometry => model(name) ?? plain;

const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();

export function mtx(x: number, y: number, z: number, sx: number, sy: number, sz: number, yaw = 0, pitch = 0, roll = 0): THREE.Matrix4 {
  _q.setFromEuler(_e.set(pitch, yaw, roll, 'YXZ'));
  return new THREE.Matrix4().compose(_p.set(x, y, z), _q, _s.set(sx, sy, sz));
}

/** Local (lx, lz) of a thing at (x, z) turned by `yaw` → world. */
export function at(x: number, z: number, yaw: number, lx: number, lz: number): [number, number] {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return [x + lx * c + lz * s, z - lx * s + lz * c];
}

/**
 * Collects matrices per (shape, material) and turns each set into one InstancedMesh.
 * Pieces put between begin() and end() are remembered as one destructible building.
 */
export class Batch {
  private readonly sets = new Map<string, { geo: THREE.BufferGeometry; mat: THREE.Material; ms: THREE.Matrix4[]; shadow: boolean; trim?: boolean }>();
  private current: { key: string; index: number }[] | null = null;
  private readonly pending: { refs: { key: string; index: number }[]; pos: THREE.Vector3; r: number; home: Home | null }[] = [];
  put(key: string, geo: THREE.BufferGeometry, mat: THREE.Material, m: THREE.Matrix4, shadow = true): void {
    let s = this.sets.get(key);
    if (!s) this.sets.set(key, (s = { geo, mat, ms: [], shadow }));
    s.ms.push(m);
    this.current?.push({ key, index: s.ms.length - 1 });
  }
  /**
   * Extra trimmings that only exist as library parts (skipped without the library). They lie
   * flat against a wall, so they cast no shadow of their own; `trim` tells them from windows.
   */
  detail(name: string, mat: THREE.Material, m: THREE.Matrix4): void {
    const geo = model(name);
    if (!geo) return;
    this.put(name, geo, mat, m, false);
    this.sets.get(name)!.trim = true;
  }
  begin(): void {
    this.current = [];
  }
  end(pos: THREE.Vector3, r: number, home: Home | null): void {
    if (this.current?.length) this.pending.push({ refs: this.current, pos, r, home });
    this.current = null;
  }
  /**
   * Everything put so far as one piece per material, in the axes of `home`: for what stands
   * together, never moves and can't be knocked down.
   */
  bake(kit: Kit, home: THREE.Matrix4): void {
    const into = home.clone().invert();
    const piles = new Map<string, { mat: THREE.Material; shadow: boolean; geos: THREE.BufferGeometry[] }>();
    const m = new THREE.Matrix4();
    for (const { geo, mat, ms, shadow } of this.sets.values()) {
      const plain = geo.index ? geo.toNonIndexed() : geo.clone();
      for (const name of Object.keys(plain.attributes)) if (name !== 'position' && name !== 'normal' && name !== 'uv') plain.deleteAttribute(name);
      const key = `${mat.uuid} ${shadow} ${'uv' in plain.attributes}`;
      let pile = piles.get(key);
      if (!pile) piles.set(key, (pile = { mat, shadow, geos: [] }));
      for (const x of ms) pile.geos.push(plain.clone().applyMatrix4(m.multiplyMatrices(into, x)));
      plain.dispose();
    }
    for (const { mat, shadow, geos } of piles.values()) {
      kit.instanced(mergeGeometries(geos), mat, [home.clone()], shadow);
      for (const g of geos) g.dispose();
    }
    this.sets.clear();
  }
  flush(kit: Kit): void {
    const meshes = new Map<string, THREE.InstancedMesh>();
    for (const [key, s] of this.sets) {
      if (!s.ms.length) continue;
      const mesh = kit.instanced(s.geo, s.mat, s.ms, s.shadow);
      if (s.trim) mesh.userData['trim'] = true;
      meshes.set(key, mesh);
    }
    for (const p of this.pending) kit.building(p.pos, p.r, p.refs.map((r) => ({ mesh: meshes.get(r.key)!, index: r.index })), p.home);
    this.sets.clear();
    this.pending.length = 0;
  }
}

export interface Mats {
  wall: THREE.MeshStandardMaterial;
  roof: THREE.MeshStandardMaterial;
  trim: THREE.MeshStandardMaterial;
  stone: THREE.MeshStandardMaterial;
  paving: THREE.MeshStandardMaterial;
  dark: THREE.MeshStandardMaterial;
  wood: THREE.MeshStandardMaterial;
  window: THREE.Material;
  canopy: THREE.MeshStandardMaterial[];
  towerRoof: THREE.MeshStandardMaterial;
  moss: THREE.MeshStandardMaterial;
}

const matCache = new Map<Theme, Mats>();
export function mats(theme: Theme): Mats {
  let m = matCache.get(theme);
  if (m) return m;
  const st = STYLES[theme];
  const std = (color: number, rough = 0.85, metal = 0.05) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, flatShading: true });
  const metallic = theme === 'forge' || theme === 'circuit' || theme === 'nexus';
  const wall: Surface = metallic ? 'plate' : theme === 'wild' ? 'planks' : theme === 'citadel' || theme === 'ember' || theme === 'umbra' ? 'blocks' : 'plaster';
  const roof: Surface = metallic ? 'plate' : st.roofKind === 'flat' || st.roofKind === 'dome' ? 'plaster' : 'slates';
  m = {
    wall: surfaced(std(st.wall, metallic ? 0.5 : 0.9, metallic ? 0.6 : 0.02), wall),
    roof: surfaced(std(st.roof, 0.8, metallic ? 0.5 : 0.05), roof),
    trim: std(st.trim, 0.7, 0.2),
    stone: surfaced(std(st.stone, 0.9), metallic ? 'plate' : 'blocks'),
    paving: surfaced(new THREE.MeshStandardMaterial({ color: st.stone, roughness: 0.95, vertexColors: true, transparent: true, depthWrite: false }), metallic ? 'plate' : 'blocks'),
    dark: surfaced(std(0x1a1614, 0.9), 'planks'),
    wood: surfaced(std(0x5a3e28, 0.9), 'planks', 0.7),
    window: nightGlow(glowMat(st.glow, 1.7)),
    canopy: st.canopy.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.8, side: THREE.DoubleSide })),
    towerRoof: surfaced(std(st.towerRoof, 0.5, theme === 'citadel' ? 0.9 : 0.1), metallic ? 'plate' : 'slates'),
    moss: std(0x3e5a2e, 1),
  };
  matCache.set(theme, m);
  return m;
}

/** What a town makes things of that come from elsewhere: watchtowers, crates, piles of stone. */
export function townStuff(theme: Theme): (stuff: Stuff) => THREE.Material {
  const m = mats(theme);
  const made: Record<Stuff, THREE.Material> = { stone: m.stone, plaster: m.wall, wood: m.wood, roof: m.towerRoof, colour: m.canopy[0] };
  return (stuff) => made[stuff];
}

/** Paving that thins out into the ground round it. */
export function pave(kit: Kit, at: { x: number; z: number }, r: number): void {
  const square = kit.lay(at, 0, r, mats(kit.theme).paving, 0.03);
  feather(square.geometry, r, 2.6);
  square.renderOrder = -2;
}

/** Lowest ground under a footprint, so nothing floats on a slope. */
function floor(kit: Kit, x: number, z: number, r: number): number {
  let y = kit.height(x, z);
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + 0.4;
    y = Math.min(y, kit.height(x + Math.cos(a) * r, z + Math.sin(a) * r));
  }
  return y;
}

/** Circles along the long axis of a w × d rectangle, registered as solids. */
function solidRect(kit: Kit, x: number, z: number, yaw: number, w: number, d: number, pad = 0.1): number {
  const long = Math.max(w, d);
  const short = Math.min(w, d);
  const n = Math.max(1, Math.round(long / short));
  const r = short * 0.5 * 1.12 + pad;
  const along = w >= d;
  for (let i = 0; i < n; i++) {
    const t = n === 1 ? 0 : (i / (n - 1) - 0.5) * (long - short);
    const [sx, sz] = along ? at(x, z, yaw, t, 0) : at(x, z, yaw, 0, t);
    kit.solid(sx, sz, r);
  }
  return n === 1 ? Math.hypot(w, d) * 0.5 * 0.85 : r;
}

// ------------------------------------------------------------------ houses

export function house(kit: Kit, b: Batch, m: Mats, st: Style, x: number, z: number, yaw: number, w: number, d: number, h: number): void {
  const rk = st.roofKind;
  const round = rk === 'dome';
  const y = floor(kit, x, z, Math.max(w, d) * 0.5) - 0.15;
  // Circuit's trim colour is neon: a whole frame of it would drown the windows.
  const timber = rk === 'gable' || rk === 'pyramid' ? m.wood : kit.theme === 'circuit' ? m.stone : m.trim;
  b.begin();
  if (round) {
    b.put('hcyl', CYL, m.wall, mtx(x, y - 0.3, z, w * 0.5, h + 0.3, w * 0.5));
    b.put('hdome', shape('roof_dome', DOME), m.roof, mtx(x, y + h, z, w * 1.08, w * 0.75, w * 1.08));
    b.put('htrimc', CYL, m.trim, mtx(x, y + h - 0.2, z, w * 0.52, 0.22, w * 0.52));
    b.detail('house_ribs', m.trim, mtx(x, y - 0.3, z, w * 0.5, h + 0.3, w * 0.5, yaw));
    d = w;
  } else {
    b.put('hbody', BOX, m.wall, mtx(x, y - 0.3, z, w, h + 0.3, d, yaw));
    b.put('htrim', BOX, m.trim, mtx(x, y + h - 0.18, z, w + 0.12, 0.22, d + 0.12, yaw));
    b.detail('house_footing', m.stone, mtx(x, y - 0.3, z, w, h + 0.3, d, yaw));
    b.detail('house_frame', timber, mtx(x, y - 0.3, z, w, h + 0.3, d, yaw));
    if (rk === 'gable') b.put('hgable', shape('roof_gable', GABLE), m.roof, mtx(x, y + h, z, w * 1.14, Math.min(w, d) * 0.55, d * 1.1, yaw));
    else if (rk === 'pyramid') b.put('hpyr', shape('roof_pyramid', PYRAMID), m.roof, mtx(x, y + h, z, w * 1.2, Math.min(w, d) * 0.9, d * 1.2, yaw));
    else {
      b.put('hslab', shape('roof_flat', BOX), m.roof, mtx(x, y + h, z, w * 1.06, 0.35, d * 1.06, yaw));
      // A little rooftop structure on flat roofs.
      if (kit.rand() < 0.6) {
        const [rx, rz] = at(x, z, yaw, (kit.rand() - 0.5) * w * 0.4, (kit.rand() - 0.5) * d * 0.4);
        if (kit.theme === 'mirage') b.put('hdome', shape('roof_dome', DOME), m.roof, mtx(rx, y + h + 0.3, rz, w * 0.45, w * 0.35, w * 0.45));
        else b.put('hbody', BOX, m.wall, mtx(rx, y + h + 0.3, rz, w * 0.35, 1.1, d * 0.35, yaw));
      }
    }
  }
  // Door and lit windows on the front (+z local) and sides.
  const front = d * 0.5 + 0.02;
  {
    const [dx, dz] = at(x, z, yaw, 0, front);
    b.put('hdoor', shape('door', BOX), m.dark, mtx(dx, y, dz, 1.05, 2.0, 0.14, yaw));
    b.detail('door_frame', timber, mtx(dx, y, dz, 1.05, 2.0, 0.14, yaw));
    const [lx, lz] = at(x, z, yaw, 0, front + 0.02);
    b.put('hwin', BOX, m.window, mtx(lx, y + 2.05, lz, 1.15, 0.12, 0.08, yaw), false);
  }
  const winY = y + Math.min(h * 0.55, 2.1);
  for (const s of [-1, 1]) {
    if (w > 3.6) {
      // On a round wall the windows sit back and turn with the curve.
      const [wx, wz] = at(x, z, yaw, s * w * 0.3, round ? w * 0.4 + 0.02 : front);
      const face = yaw + (round ? s * Math.asin(0.6) : 0);
      b.put('hwin', BOX, m.window, mtx(wx, winY, wz, 0.7, 0.7, 0.1, face), false);
      b.detail('window_frame', timber, mtx(wx, winY, wz, 0.7, 0.7, 0.1, face));
    }
    if (!round) {
      const [sx, sz] = at(x, z, yaw, s * (w * 0.5 + 0.02), 0);
      b.put('hwin', BOX, m.window, mtx(sx, winY, sz, 0.1, 0.7, 0.7, yaw), false);
      b.detail('window_frame', timber, mtx(sx, winY, sz, 0.7, 0.7, 0.1, yaw + (s * Math.PI) / 2));
    }
  }
  // Chimney with smoke on pitched roofs.
  if ((rk === 'gable' || rk === 'pyramid') && kit.rand() < 0.55) {
    const [cx, cz] = at(x, z, yaw, w * 0.22, -d * 0.15);
    b.put('hchim', shape('chimney', BOX), m.stone, mtx(cx, y + h * 0.8, cz, 0.6, h * 0.75, 0.6, yaw));
    kit.emit(new THREE.Vector3(cx, y + h * 1.6, cz), 'smoke', 0.7);
  }
  const solidR = round ? (kit.solid(x, z, w * 0.5 + 0.1), w * 0.5 + 0.1) : solidRect(kit, x, z, yaw, w, d);
  const [ox, oz] = at(x, z, yaw, 0, Math.max(d * 0.5, solidR) + 1.0);
  const home: Home = { door: new THREE.Vector3(ox, kit.height(ox, oz), oz), inside: new THREE.Vector3(x, y + 0.15, z) };
  kit.home(home);
  b.end(new THREE.Vector3(x, y + 0.15, z), Math.max(w, d) * 0.5, home);
}

// ------------------------------------------------------------------ villages

export function buildVillage(kit: Kit, site: Site): void {
  const st = STYLES[kit.theme];
  const m = mats(kit.theme);
  const b = new Batch();
  const { x: cx, z: cz, y: cy } = site;
  // Paved square.
  pave(kit, site, 9.5);
  kit.lay(site, 6.8, 7.1, glowMat(st.glow, 1.2, 0.7), 0.07);
  // Well.
  b.put('well', shape('well', CYL), m.stone, mtx(cx, cy - 0.2, cz, 1.1, 1.1, 1.1));
  b.put('wellw', CYL, glowMat(st.glow, 1.4, 0.8), mtx(cx, cy + 0.85, cz, 0.85, 0.06, 0.85), false);
  for (const s of [-1, 1]) b.put('wpost', BOX, m.wood, mtx(cx + s * 0.95, cy, cz, 0.16, 2.6, 0.16));
  b.put('wroof', shape('roof_gable', GABLE), m.roof, mtx(cx, cy + 2.6, cz, 2.6, 0.9, 1.8, Math.PI / 2));
  kit.solid(cx, cz, 1.3);
  kit.spot('well', new THREE.Vector3(cx + 1.9, cy, cz), new THREE.Vector3(cx, cy, cz));
  kit.spot('well', new THREE.Vector3(cx - 1.9, cy, cz), new THREE.Vector3(cx, cy, cz));

  // Market stalls around the well: a counter, posts and a striped canopy.
  const stalls = 2 + Math.floor(kit.rand() * 2);
  const a0 = kit.rand() * Math.PI * 2;
  for (let i = 0; i < stalls; i++) {
    const a = a0 + (i / stalls) * Math.PI * 2;
    const ox = Math.cos(a);
    const oz = Math.sin(a);
    const sx = cx + ox * 4.6;
    const sz = cz + oz * 4.6;
    // Face outward: customers come from the houses, the vendor stands on the well side.
    const yaw = Math.atan2(ox, oz);
    const y = kit.height(sx, sz);
    b.put('scounter', shape('counter', BOX), m.wood, mtx(sx, y, sz, 2.4, 0.95, 0.9, yaw));
    for (const px of [-1.1, 1.1]) {
      for (const pz of [-0.6, 0.5]) {
        const [qx, qz] = at(sx, sz, yaw, px, pz);
        b.put('spost', BOX, m.wood, mtx(qx, y, qz, 0.1, pz > 0 ? 2.1 : 2.5, 0.1, yaw));
      }
    }
    const [tx, tz] = at(sx, sz, yaw, 0, -0.05);
    const canopy = m.canopy[i % m.canopy.length];
    b.put(`scan${i % m.canopy.length}`, BOX, canopy, mtx(tx, y + 2.25, tz, 2.7, 0.06, 1.6, yaw, -0.3));
    // Goods on the counter.
    for (let k = 0; k < 3; k++) {
      const [gx, gz] = at(sx, sz, yaw, (k - 1) * 0.7, 0.1);
      b.put('sgood', BOX, m.canopy[(i + k + 1) % m.canopy.length], mtx(gx, y + 0.95, gz, 0.45, 0.3, 0.4, yaw + k));
    }
    kit.solid(sx, sz, 1.35);
    const centre = new THREE.Vector3(sx, y, sz);
    kit.spot('vendor', new THREE.Vector3(sx - ox * 1.35, y, sz - oz * 1.35), centre.clone().addScaledVector(new THREE.Vector3(ox, 0, oz), 4));
    kit.spot('stall', new THREE.Vector3(sx + ox * 1.7, y, sz + oz * 1.7), centre);
  }

  // Houses in a ring facing the square.
  const n = site.houses;
  const hr = site.r - 4.5;
  const h0 = kit.rand() * Math.PI * 2;
  for (let i = 0; i < n; i++) {
    const a = h0 + (i / n) * Math.PI * 2 + (kit.rand() - 0.5) * 0.25;
    const rr = hr + (kit.rand() - 0.5) * 2;
    const x = cx + Math.cos(a) * rr;
    const z = cz + Math.sin(a) * rr;
    const w = 4 + kit.rand() * 2.2;
    const d = 3.8 + kit.rand() * 1.8;
    if (!kit.free(x, z, Math.max(w, d) * 0.55)) continue;
    const h = 2.8 + kit.rand() * 1.4 + (kit.theme === 'nexus' || kit.theme === 'circuit' ? 1.5 : 0);
    house(kit, b, m, st, x, z, Math.atan2(cx - x, cz - z), w, d, h);
    // Crates and barrels by some houses.
    if (kit.rand() < 0.5) {
      const side = kit.rand() < 0.5 ? -1 : 1;
      const [bx, bz] = at(x, z, Math.atan2(cx - x, cz - z), side * (w * 0.5 + 0.9), d * 0.2);
      if (kit.free(bx, bz, 0.7)) {
        const by = kit.height(bx, bz);
        b.put('crate', shape('crate', BOX), m.wood, mtx(bx, by, bz, 0.8, 0.8, 0.8, kit.rand()));
        b.put('barrel', shape('barrel', CYL), m.wood, mtx(bx + 0.7, by, bz + 0.3, 0.35, 0.9, 0.35));
        kit.solid(bx + 0.3, bz + 0.15, 0.75);
      }
    }
  }

  // Benches and lamps around the square.
  for (let i = 0; i < 4; i++) {
    const a = h0 + ((i + 0.5) / 4) * Math.PI * 2;
    const x = cx + Math.cos(a) * 8.2;
    const z = cz + Math.sin(a) * 8.2;
    const yaw = Math.atan2(cx - x, cz - z);
    const y = kit.height(x, z);
    b.put('bench', BOX, m.wood, mtx(x, y + 0.42, z, 1.8, 0.1, 0.5, yaw + Math.PI / 2));
    for (const s of [-0.75, 0.75]) {
      const [lx, lz] = at(x, z, yaw + Math.PI / 2, s, 0);
      b.put('bleg', BOX, m.dark, mtx(lx, y, lz, 0.1, 0.42, 0.45, yaw + Math.PI / 2));
    }
    kit.spot('bench', new THREE.Vector3(x, y, z), new THREE.Vector3(cx, cy, cz));
    const la = a + Math.PI / 4;
    const lx = cx + Math.cos(la) * 9.2;
    const lz = cz + Math.sin(la) * 9.2;
    const ly = kit.height(lx, lz);
    b.put('lamp', shape('lamp', BOX), m.dark, mtx(lx, ly, lz, 0.14, 3.4, 0.14));
    b.put('bulb', CYL, m.window, mtx(lx, ly + 3.4, lz, 0.22, 0.35, 0.22), false);
    kit.solid(lx, lz, 0.25);
  }

  // Crop fields beyond the houses.
  if (st.fields !== null) {
    const crop = swayMaterial(new THREE.MeshStandardMaterial({ color: st.fields, roughness: 0.9, flatShading: true }), 0.1, 0.9, 0.16);
    for (let f = 0; f < 2; f++) {
      const a = h0 + (f + 0.5) * Math.PI + (kit.rand() - 0.5) * 0.6;
      const fx = cx + Math.cos(a) * (site.r + 5);
      const fz = cz + Math.sin(a) * (site.r + 5);
      const yaw = a;
      for (let row = -3; row <= 3; row++) {
        for (let k = -4; k <= 4; k++) {
          const [px, pz] = at(fx, fz, yaw, row * 1.2, k * 0.9);
          if (!kit.free(px, pz, 0.3)) continue;
          const py = kit.height(px, pz);
          b.put('crop', CONE, crop, mtx(px, py - 0.05, pz, 0.28, 0.6 + kit.rand() * 0.4, 0.28, kit.rand()), false);
        }
      }
    }
  }
  b.flush(kit);
}

// ------------------------------------------------------------------ castles

export function buildCastle(kit: Kit, site: Site): void {
  const st = STYLES[kit.theme];
  const m = mats(kit.theme);
  const b = new Batch();
  const ruined = site.ruined;
  const { x: cx, z: cz, y: cy } = site;
  const S = 14;
  const yaw = kit.rand() * Math.PI * 2;
  const wallH = 6;
  const thick = 1.8;
  const gateHalf = 3.9;
  const W = (lx: number, lz: number) => at(cx, cz, yaw, lx, lz);
  const stoneFor = () => (ruined && kit.rand() < 0.35 ? m.moss : m.stone);
  const stoneKey = (mat: THREE.Material) => (mat === m.moss ? 'moss' : 'stone');

  // Curtain walls: four sides, with gateways on the +z and −z sides.
  const corners: [number, number][] = [
    [-S, -S], [S, -S], [S, S], [-S, S],
  ];
  for (let side = 0; side < 4; side++) {
    const [ax, az] = corners[side];
    const [bx, bz] = corners[(side + 1) % 4];
    const len = Math.hypot(bx - ax, bz - az);
    const ux = (bx - ax) / len;
    const uz = (bz - az) / len;
    const gated = side === 0 || side === 2;
    const segYaw = yaw + Math.atan2(ux, uz);
    const segs = Math.round(len / 2);
    for (let k = 0; k < segs; k++) {
      const t = (k + 0.5) / segs;
      const along = (t - 0.5) * len;
      if (Math.abs(along) > len * 0.5 - 2.5) continue; // corner tower
      if (gated && Math.abs(along) < gateHalf) continue;
      if (ruined && kit.rand() < 0.18) {
        // Collapsed: a heap of rubble instead.
        const [rx, rz] = W(ax + ux * t * len, az + uz * t * len);
        b.put('rubble', shape('rock1', ROCK), m.moss, mtx(rx, kit.height(rx, rz) - 0.3, rz, 1.1, 0.7, 1.3, kit.rand() * 6));
        kit.solid(rx, rz, 1.0);
        continue;
      }
      const lx = ax + ux * t * len;
      const lz = az + uz * t * len;
      const [wx, wz] = W(lx, lz);
      const h = ruined ? wallH * (0.45 + kit.rand() * 0.55) : wallH;
      const mat = stoneFor();
      b.put(`wall_${stoneKey(mat)}`, shape('castle_wall', BOX), mat, mtx(wx, cy - 0.6, wz, thick, h + 0.6, (len / segs) * 1.02, segYaw));
      if ((!ruined || h > wallH * 0.9) && k % 2 === 0) b.put('cren', shape('merlon', BOX), m.stone, mtx(wx, cy + h, wz, thick * 1.05, 0.7, 0.9, segYaw));
      kit.solid(wx, wz, 1.15);
    }
    // Gatehouse: two towers flanking an arch.
    if (gated) {
      const mx = (ax + bx) / 2;
      const mz = (az + bz) / 2;
      for (const s of [-1, 1]) {
        const [tx, tz] = W(mx + ux * s * (gateHalf + 0.2), mz + uz * s * (gateHalf + 0.2));
        const th = ruined ? 5 + kit.rand() * 3 : 8.5;
        b.put('gtower', shape('castle_tower', CYL), m.stone, mtx(tx, cy - 0.6, tz, 1.8, th + 0.6, 1.8));
        if (!ruined) b.put('gtroof', shape('castle_roof', CONE), m.towerRoof, mtx(tx, cy + th, tz, 2.1, 2.6, 2.1));
        b.put('gtband', CYL, m.window, mtx(tx, cy + th - 1.2, tz, 1.85, 0.18, 1.85), false);
        kit.solid(tx, tz, 1.95);
      }
      const [gx, gz] = W(mx, mz);
      if (!ruined) {
        b.put('lintel', BOX, m.stone, mtx(gx, cy + 5.2, gz, thick * 1.1, 1.4, gateHalf * 2 + 1.4, segYaw));
        b.put('lglow', BOX, m.window, mtx(gx, cy + 5.1, gz, thick * 1.15, 0.12, gateHalf * 2 - 0.4, segYaw), false);
      }
      // Guard posts and braziers just outside the gate.
      const out = side === 0 ? -1 : 1; // side 0 runs along z = −S, side 2 along z = +S
      for (const s of [-1, 1]) {
        const [px, pz] = W(mx + ux * s * 2.4, mz + out * 2.6);
        const [lx2, lz2] = W(mx + ux * s * 2.4, mz + out * 12);
        kit.spot('post', new THREE.Vector3(px, kit.height(px, pz), pz), new THREE.Vector3(lx2, cy, lz2));
        const [fx, fz] = W(mx + ux * s * 5.6, mz + out * 2.2);
        const fy = kit.height(fx, fz);
        b.put('brazier', shape('brazier', CYL), m.dark, mtx(fx, fy, fz, 0.55, 1.1, 0.55));
        const fire = new THREE.Mesh(new THREE.SphereGeometry(0.45, 10, 8), glowMat(st.glow, 2.5, 0.85));
        fire.position.set(fx, fy + 1.4, fz);
        kit.add(fire);
        kit.emit(fire.position.clone(), 'ember', 3);
        kit.animate((t) => fire.scale.set(1, 1 + Math.sin(t * 9 + fx) * 0.2, 1));
        kit.solid(fx, fz, 0.6);
      }
    }
  }

  // Corner towers with crenellations, roofs and banners.
  corners.forEach(([lx, lz], i) => {
    const [tx, tz] = W(lx, lz);
    const broken = ruined && i % 2 === 1;
    const th = broken ? 5 + kit.rand() * 2 : 10.5;
    b.put('ctower', shape('castle_tower', CYL), i % 2 && ruined ? m.moss : m.stone, mtx(tx, cy - 0.8, tz, 2.9, th + 0.8, 2.9));
    for (let k = 0; k < 8; k++) {
      if (broken && kit.rand() < 0.5) continue;
      const a = (k / 8) * Math.PI * 2;
      b.put('cren', shape('merlon', BOX), m.stone, mtx(tx + Math.cos(a) * 2.7, cy + th, tz + Math.sin(a) * 2.7, 0.9, 0.8, 0.9, -a));
    }
    if (!broken) {
      b.put('ctroof', shape('castle_roof', CONE), m.towerRoof, mtx(tx, cy + th + 0.6, tz, 3.2, 5, 3.2));
      b.put('ctband', CYL, m.window, mtx(tx, cy + th - 1.5, tz, 2.95, 0.2, 2.95), false);
      // Banner on the outer face.
      const out = Math.atan2(tx - cx, tz - cz);
      const banner = new THREE.Mesh(BANNER.clone(), new THREE.MeshStandardMaterial({ color: st.banner, emissive: st.banner, emissiveIntensity: 0.25, side: THREE.DoubleSide, roughness: 0.8 }));
      banner.position.set(tx + Math.sin(out) * 3.05, cy + th - 3.4, tz + Math.cos(out) * 3.05);
      banner.rotation.y = out;
      kit.add(banner);
      const pos = banner.geometry.attributes['position'] as THREE.BufferAttribute;
      const base = Float32Array.from(pos.array as Float32Array);
      kit.animate((t) => {
        for (let k = 0; k < pos.count; k++) {
          const y = base[k * 3 + 1];
          pos.setZ(k, Math.sin(t * 2.2 + y * 1.3 + i) * 0.22 * (1.8 - y) * 0.3);
        }
        pos.needsUpdate = true;
      });
    } else {
      for (let k = 0; k < 3; k++) {
        const a = kit.rand() * Math.PI * 2;
        const rx = tx + Math.cos(a) * 4.2;
        const rz = tz + Math.sin(a) * 4.2;
        b.put('rubble', shape('rock1', ROCK), m.moss, mtx(rx, kit.height(rx, rz) - 0.3, rz, 0.9, 0.6, 1.1, a));
        kit.solid(rx, rz, 0.8);
      }
    }
    kit.solid(tx, tz, 3.0);
  });

  // The keep.
  const K = 4.5;
  const keepH = ruined ? 9 : 13;
  b.put('keep', shape('castle_keep', BOX), m.stone, mtx(cx, cy - 0.6, cz, K * 2, keepH + 0.6, K * 2, yaw));
  b.put('keeptrim', BOX, m.window, mtx(cx, cy + keepH - 1.6, cz, K * 2 + 0.06, 0.18, K * 2 + 0.06, yaw), false);
  for (let k = 0; k < 6; k++) {
    for (const [sx, sz, ry] of [[1, 0, 0], [-1, 0, 0], [0, 1, Math.PI / 2], [0, -1, Math.PI / 2]] as const) {
      const off = (k / 5 - 0.5) * K * 1.7;
      const [px, pz] = W(sx ? sx * K : off, sz ? sz * K : off);
      if (ruined && kit.rand() < 0.4) continue;
      b.put('cren', shape('merlon', BOX), m.stone, mtx(px, cy + keepH, pz, 0.8, 0.8, 0.8, yaw + ry));
    }
  }
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    const [px, pz] = W(sx * K, sz * K);
    const th = keepH + 3;
    b.put('turret', shape('castle_tower', CYL), m.stone, mtx(px, cy - 0.6, pz, 1.15, th + 0.6, 1.15));
    if (!ruined) b.put('turroof', shape('castle_roof', CONE), m.towerRoof, mtx(px, cy + th, pz, 1.45, 3.2, 1.45));
  }
  // Door, windows and a great banner over the door.
  {
    const [dx, dz] = W(0, K + 0.02);
    b.put('kdoor', shape('door', BOX), m.dark, mtx(dx, cy, dz, 2.2, 3.4, 0.2, yaw));
    const [gx, gz] = W(0, K + 0.06);
    b.put('kdglow', BOX, m.window, mtx(gx, cy + 3.45, gz, 2.4, 0.14, 0.1, yaw), false);
    for (const lvl of [5.5, 9]) {
      if (lvl > keepH - 1) continue;
      for (const s of [-1, 1]) {
        for (const [fx, fz, ry] of [[s * 2.2, K + 0.03, 0], [s * 2.2, -K - 0.03, 0], [K + 0.03, s * 2.2, Math.PI / 2], [-K - 0.03, s * 2.2, Math.PI / 2]] as const) {
          const [wx, wz] = W(fx, fz);
          b.put('kwin', BOX, m.window, mtx(wx, cy + lvl, wz, 0.55, 1.1, 0.1, yaw + ry), false);
        }
      }
    }
  }
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    const [px, pz] = W(sx * 2.25, sz * 2.25);
    kit.solid(px, pz, 2.6);
  }
  kit.solid(cx, cz, 2.8);
  const [hx, hz] = W(0, K + 1.4);
  kit.home({ door: new THREE.Vector3(hx, cy, hz), inside: new THREE.Vector3(cx, cy, cz) });

  // Courtyard clutter: crates, a training dummy, hay.
  for (let i = 0; i < 4; i++) {
    const a = kit.rand() * Math.PI * 2;
    const rr = K + 3 + kit.rand() * 4;
    const px = cx + Math.cos(a) * rr;
    const pz = cz + Math.sin(a) * rr;
    if (!kit.free(px, pz, 0.8)) continue;
    const py = kit.height(px, pz);
    if (i === 0) {
      b.put('dpost', BOX, m.wood, mtx(px, py, pz, 0.2, 1.8, 0.2));
      b.put('darm', BOX, m.wood, mtx(px, py + 1.3, pz, 1.2, 0.15, 0.15, a));
      b.put('dhead', CYL, m.canopy[0], mtx(px, py + 1.6, pz, 0.25, 0.4, 0.25));
      kit.solid(px, pz, 0.4);
    } else {
      b.put('crate', shape('crate', BOX), m.wood, mtx(px, py, pz, 0.9, 0.9, 0.9, a));
      kit.solid(px, pz, 0.65);
    }
  }
  b.flush(kit);
}

// ------------------------------------------------------------------ scenery

/** Weathered boulders, from knee-high stones to car-sized rocks. */
export function buildBoulders(kit: Kit, n: number): void {
  const m = mats(kit.theme);
  const b = new Batch();
  for (let i = 0; i < n; i++) {
    const s = 0.7 + kit.rand() * 1.8;
    const p = kit.place(14, 999, s + 1.5);
    if (!p) continue;
    const k = kit.rand() < 0.5 ? 2 : 1;
    for (let j = 0; j < k; j++) {
      const ss = j ? s * 0.5 : s;
      const x = p.x + (j ? (kit.rand() - 0.5) * s * 2.2 : 0);
      const z = p.z + (j ? (kit.rand() - 0.5) * s * 2.2 : 0);
      const y = floor(kit, x, z, ss * 0.7) - ss * 0.2;
      b.put(`boulder${(i + j) % 3}`, shape(`rock${(i + j) % 3}`, ROCK), m.stone, mtx(x, y, z, ss * (1 + kit.rand() * 0.4), ss * (0.6 + kit.rand() * 0.4), ss * (1 + kit.rand() * 0.4), kit.rand() * 6, kit.rand() * 0.4));
      kit.solid(x, z, ss * 0.95);
    }
  }
  b.flush(kit);
}

/** Old ruins: broken wall runs, standing and fallen columns. */
export function buildRuins(kit: Kit, n: number): void {
  const m = mats(kit.theme);
  const b = new Batch();
  for (let i = 0; i < n; i++) {
    const p = kit.place(18, 999, 7);
    if (!p) continue;
    const yaw = kit.rand() * Math.PI;
    // A broken wall run.
    const segs = 3 + Math.floor(kit.rand() * 3);
    for (let k = 0; k < segs; k++) {
      if (kit.rand() < 0.2) continue;
      const [x, z] = at(p.x, p.z, yaw, (k - segs / 2) * 1.6, 0);
      const h = 0.8 + kit.rand() * 2.6;
      const y = kit.height(x, z) - 0.3;
      const mat = kit.rand() < 0.3 ? m.moss : m.stone;
      b.put(mat === m.moss ? 'rw_moss' : 'rw_stone', shape('ruin_wall', BOX), mat, mtx(x, y, z, 1.6, h, 0.8, yaw, 0, (kit.rand() - 0.5) * 0.08));
      kit.solid(x, z, 0.9);
    }
    // Columns: some standing, one fallen.
    for (let k = 0; k < 3; k++) {
      const [x, z] = at(p.x, p.z, yaw, (k - 1) * 2.6, 3.2);
      const y = kit.height(x, z);
      if (k === 1 && kit.rand() < 0.7) {
        b.put('rcol', shape('ruin_column', CYL), m.stone, mtx(x, y + 0.45, z, 0.45, 4.2, 0.45, yaw + 0.3, Math.PI / 2));
        const [ex, ez] = at(x, z, yaw + 0.3, 0, 1.4);
        kit.solid(x, z, 0.6);
        kit.solid(ex, ez, 0.6);
      } else {
        const h = 1.5 + kit.rand() * 3.5;
        b.put('rcol', shape('ruin_column', CYL), m.stone, mtx(x, y - 0.2, z, 0.45, h, 0.45));
        b.put('rcap', shape('ruin_capital', BOX), m.stone, mtx(x, y + h - 0.2, z, 1.1, 0.3, 1.1, yaw));
        kit.solid(x, z, 0.6);
      }
    }
  }
  b.flush(kit);
}

/** The grand bazaar ringing the Nexus plaza. */
export function buildBazaar(kit: Kit, cx: number, cz: number, cy: number, radius: number, count: number): void {
  const m = mats(kit.theme);
  const b = new Batch();
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + Math.PI / count;
    const ox = Math.cos(a);
    const oz = Math.sin(a);
    const sx = cx + ox * radius;
    const sz = cz + oz * radius;
    const yaw = Math.atan2(ox, oz);
    const y = kit.height(sx, sz);
    b.put('bcounter', shape('counter', BOX), m.wall, mtx(sx, y, sz, 2.6, 1, 1, yaw));
    b.put('bglow', BOX, m.window, mtx(sx, y + 1, sz, 2.65, 0.06, 1.05, yaw), false);
    const can = m.canopy[i % m.canopy.length];
    for (const px of [-1.2, 1.2]) {
      const [qx, qz] = at(sx, sz, yaw, px, -0.4);
      b.put('bpost', BOX, m.dark, mtx(qx, y, qz, 0.1, 2.7, 0.1, yaw));
    }
    const [tx, tz] = at(sx, sz, yaw, 0, 0);
    b.put(`bcan${i % m.canopy.length}`, BOX, new THREE.MeshStandardMaterial({ color: can.color, emissive: can.color, emissiveIntensity: 0.6, side: THREE.DoubleSide }), mtx(tx, y + 2.6, tz, 3, 0.06, 1.8, yaw, -0.25), false);
    kit.solid(sx, sz, 1.4);
    const centre = new THREE.Vector3(sx, y, sz);
    // Vendors stand on the plaza side, customers come from outside.
    kit.spot('vendor', new THREE.Vector3(sx - ox * 1.4, y, sz - oz * 1.4), centre.clone().addScaledVector(new THREE.Vector3(ox, 0, oz), 4));
    kit.spot('stall', new THREE.Vector3(sx + ox * 1.8, y, sz + oz * 1.8), centre);
  }
  b.flush(kit);
}

/** What each realm gets built on it. */
export const PLAN: Record<Theme, { castle: boolean; ruined: boolean; village: number; ruins: number; boulders: number }> = {
  nexus: { castle: false, ruined: false, village: 0, ruins: 0, boulders: 0 },
  ember: { castle: true, ruined: false, village: 5, ruins: 2, boulders: 10 },
  mind: { castle: false, ruined: false, village: 7, ruins: 2, boulders: 8 },
  arcane: { castle: false, ruined: false, village: 7, ruins: 3, boulders: 6 },
  forge: { castle: false, ruined: false, village: 7, ruins: 1, boulders: 8 },
  umbra: { castle: true, ruined: false, village: 5, ruins: 3, boulders: 8 },
  citadel: { castle: false, ruined: false, village: 8, ruins: 1, boulders: 6 },
  mirage: { castle: false, ruined: false, village: 7, ruins: 4, boulders: 6 },
  circuit: { castle: false, ruined: false, village: 7, ruins: 0, boulders: 4 },
  shatter: { castle: true, ruined: false, village: 5, ruins: 2, boulders: 14 },
  wild: { castle: true, ruined: true, village: 6, ruins: 2, boulders: 8 },
  abyss: { castle: true, ruined: true, village: 6, ruins: 4, boulders: 6 },
  aerie: { castle: true, ruined: false, village: 5, ruins: 2, boulders: 3 },
  under: { castle: false, ruined: false, village: 7, ruins: 2, boulders: 8 },
};

/** Lit windows and lamps: dim by day, bright after dusk. */
function nightGlow<M extends THREE.Material>(m: M): M {
  registerNightGlow(m);
  return m;
}
