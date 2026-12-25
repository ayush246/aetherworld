/**
 * Draws the land between the realms (land.ts): the ground in tiles that get finer as the camera
 * comes closer, the water, roads and bridges, forests, and the cities with their townsfolk.
 *
 * The cities are scenery: their people walk the streets but are not part of the simulation,
 * and nothing about them is saved. Travellers on the roads and at sea are real (travel.ts).
 */
import * as THREE from 'three';
import { STYLES } from './architecture';
import { registerNightGlow } from '../nature/daynight';
import { glowMat } from '../drawing/effects';
import { crown, leafMaterial, Meadow, type Sod } from './foliage';
import { APRON, CITY, REALM, ROAD, SEA, SIZE, STEP, N, WATER, type City, type Land } from './land';
import { smooth } from '../maths';
import { model } from '../drawing/models';
import type { Realm, Theme } from './realm';
import { surfaced } from '../drawing/surfaces';
import { texturedGround } from './terrain';
import { Water, waterLight } from './water';

/** Grid cells along one side of a ground tile. */
const TILE = 64;
const TILES = (N - 1) / TILE;
/** Tiles are drawn with every 1st, 2nd, 4th or 8th grid point, by distance. */
const DETAIL: [number, number][] = [[430, 1], [950, 2], [2000, 4], [Infinity, 8]];
const TREES_TO = 1250;

/** Somewhere worth pointing a camera at. */
export interface Vista {
  name: string;
  look: THREE.Vector3;
  dist: number;
  height: number;
}

interface Tile {
  x: number;
  z: number;
  i: number;
  j: number;
  mesh: THREE.Mesh | null;
  made: Map<number, THREE.BufferGeometry>;
  step: number;
  trees: THREE.Group | null;
}

interface Town {
  city: City;
  far: THREE.Group;
  near: THREE.Group;
  /** Plain stand-ins for what `near` shows in detail. */
  plain: THREE.Group;
  folk: { body: THREE.InstancedMesh; head: THREE.InstancedMesh; who: { r: number; a: number; from: number; span: number; v: number; s: number }[] };
  sails: THREE.Mesh | null;
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _e = new THREE.Euler();
const mtx = (x: number, y: number, z: number, sx: number, sy: number, sz: number, yaw = 0, pitch = 0): THREE.Matrix4 =>
  new THREE.Matrix4().compose(_p.set(x, y, z), _q.setFromEuler(_e.set(pitch, yaw, 0, 'YXZ')), _s.set(sx, sy, sz));

function rng(seed: number): () => number {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

const BOX = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);

/** Collects instances by shape and material, then makes one mesh of each kind. */
class Batch {
  private readonly sets = new Map<string, { geo: THREE.BufferGeometry; mat: THREE.Material; list: THREE.Matrix4[] }>();
  put(key: string, geo: THREE.BufferGeometry | null, mat: THREE.Material, m: THREE.Matrix4): void {
    if (!geo) return;
    let s = this.sets.get(key);
    if (!s) this.sets.set(key, (s = { geo, mat, list: [] }));
    s.list.push(m);
  }
  build(parent: THREE.Object3D, shadow = true): void {
    for (const { geo, mat, list } of this.sets.values()) {
      const im = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach((m, i) => im.setMatrixAt(i, m));
      im.castShadow = shadow;
      im.receiveShadow = true;
      im.computeBoundingSphere();
      parent.add(im);
    }
  }
}

export class Landscape {
  readonly group = new THREE.Group();
  readonly vistas: Vista[] = [];
  /** Chimneys and the like, for the world loop's smoke. */
  readonly emitters: { pos: THREE.Vector3; kind: 'smoke'; rate: number }[] = [];
  private readonly tiles: Tile[] = [];
  private readonly towns: Town[] = [];
  private readonly ground: THREE.MeshStandardMaterial;
  private readonly water: Water;
  private readonly boats: { obj: THREE.Object3D; x: number; z: number; t: number }[] = [];
  private readonly palettes = new Map<string, { low: THREE.Color; high: THREE.Color; accent: THREE.Color; rock: THREE.Color }>();
  private readonly crowns: Record<string, THREE.MeshStandardMaterial>;
  private readonly bark: THREE.MeshStandardMaterial;
  private readonly meadow: Meadow;

  constructor(scene: THREE.Scene, readonly land: Land, private readonly realms: readonly Realm[]) {
    scene.add(this.group);
    for (const r of realms) this.palettes.set(r.def.id, r.palette());
    this.ground = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 });
    texturedGround(this.ground, 'wild', () => undefined, 'terrain-land');
    this.meadow = new Meadow(this.group, (x, z, out) => this.sod(x, z, out));
    const leaf = (c: number) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.9, flatShading: true });
    this.crowns = { pine: leaf(0xffffff), oak: leaf(0xffffff), palm: leaf(0xffffff), dead: leaf(0x3a2e2a) };
    if (crown('oak')) {
      this.crowns['oak'] = leafMaterial({ color: 0xffffff }, 2.4, 4.5, 0.26);
      this.crowns['pine'] = leafMaterial({ color: 0xffffff }, 2, 8, 0.22);
    }
    this.bark = surfaced(new THREE.MeshStandardMaterial({ color: 0x4a3626, roughness: 0.95 }), 'bark');

    for (let j = 0; j < TILES; j++) {
      for (let i = 0; i < TILES; i++) {
        let hi = -Infinity;
        for (let b = 0; b <= TILE; b += 2) for (let a = 0; a <= TILE; a += 2) hi = Math.max(hi, land.h[(j * TILE + b) * N + i * TILE + a]);
        // The open ocean needs no floor.
        if (hi < SEA - 16) continue;
        const t: Tile = { x: (i + 0.5) * TILE * STEP - SIZE / 2, z: (j + 0.5) * TILE * STEP - SIZE / 2, i, j, mesh: null, made: new Map(), step: 0, trees: null };
        this.tiles.push(t);
        this.show(t, 8);
      }
    }
    this.buildAprons();
    this.water = new Water(this.group, land);
    this.buildRoads();
    for (const [i, c] of land.cities.entries()) this.buildTown(c, i);
    this.findVistas();
  }

  // ------------------------------------------------------------------ ground

  private readonly c1 = new THREE.Color();
  private readonly c2 = new THREE.Color();
  private readonly SAND = new THREE.Color(0x9a8560);
  private readonly GRASS = new THREE.Color(0x2e5228);
  private readonly MEADOW = new THREE.Color(0x5c6a34);
  private readonly HEATH = new THREE.Color(0x5a5440);
  private readonly CLIFF = new THREE.Color(0x4a4642);
  private readonly SNOW = new THREE.Color(0xc4ccd8);
  private readonly BED = new THREE.Color(0x3c4638);
  private readonly TRACK = new THREE.Color(0x5e4e3a);

  /** The colour of the ground: climate from the nearest realm, height, slope and what is on it. */
  private colour(out: THREE.Color, x: number, z: number, h: number, up: number, use: number): THREE.Color {
    const land = this.land;
    const n = land.noise(x * 0.0042, z * 0.0042) * 0.5 + 0.5;
    const f = land.noise(x * 0.031, z * 0.031) * 0.5 + 0.5;
    out.copy(this.GRASS).lerp(this.MEADOW, n * 0.65 + f * 0.25);
    const { realm, k } = land.influence(x, z);
    if (k > 0) {
      const p = this.palettes.get(realm.id)!;
      this.c2.copy(p.low).lerp(p.high, 0.25 + f * 0.6);
      // Land keeps some green even by the strangest realms.
      out.lerp(this.c2, k * (realm.id === 'nexus' || realm.id === 'circuit' || realm.id === 'forge' || realm.id === 'mind' ? 0.42 : 0.85));
    }
    out.lerp(this.HEATH, smooth(38, 95, h + n * 18) * 0.8);
    out.lerp(this.CLIFF, smooth(0.86, 0.66, up));
    const snowline = realm.id === 'shatter' ? 128 - k * 70 : 142;
    out.lerp(this.SNOW, smooth(snowline, snowline + 34, h + f * 26) * smooth(0.55, 0.78, up));
    out.lerp(this.SAND, 1 - smooth(SEA + 1.2, SEA + 3.6, h + f * 0.8));
    if (h < SEA + 0.2) out.lerp(this.BED, smooth(SEA, SEA - 6, h));
    if (use & WATER) out.lerp(this.BED, 0.6);
    if (use & ROAD) out.lerp(this.TRACK, 0.4);
    else if (use & CITY) out.lerp(this.TRACK, 0.35 + f * 0.25);
    return out;
  }

  private normalAt(i: number, j: number, out: THREE.Vector3): THREE.Vector3 {
    const h = this.land.h;
    const i0 = Math.max(0, i - 1), i1 = Math.min(N - 1, i + 1), j0 = Math.max(0, j - 1), j1 = Math.min(N - 1, j + 1);
    return out.set((h[j * N + i0] - h[j * N + i1]) / ((i1 - i0) * STEP), 1, (h[j0 * N + i] - h[j1 * N + i]) / ((j1 - j0) * STEP)).normalize();
  }

  private tileGeometry(t: Tile, step: number): THREE.BufferGeometry {
    const n = TILE / step + 1;
    const skirt = n * 4;
    const pos = new Float32Array((n * n + skirt) * 3);
    const nor = new Float32Array(pos.length);
    const col = new Float32Array(pos.length);
    const land = this.land;
    const v = new THREE.Vector3();
    const c = this.c1;
    for (let b = 0; b < n; b++) {
      for (let a = 0; a < n; a++) {
        const i = t.i * TILE + a * step;
        const j = t.j * TILE + b * step;
        const k = (b * n + a) * 3;
        const h = land.h[j * N + i];
        pos[k] = i * STEP - SIZE / 2;
        pos[k + 1] = h;
        pos[k + 2] = j * STEP - SIZE / 2;
        this.normalAt(i, j, v).toArray(nor, k);
        this.colour(c, pos[k], pos[k + 2], h, v.y, land.use[j * N + i]).toArray(col, k);
      }
    }
    const idx: number[] = [];
    for (let b = 0; b < n - 1; b++) {
      for (let a = 0; a < n - 1; a++) {
        const k = b * n + a;
        idx.push(k, k + n, k + 1, k + 1, k + n, k + n + 1);
      }
    }
    // A curtain round the edge hides the cracks between tiles of different detail.
    let s = n * n;
    const edge = (from: number, by: number, flip: boolean) => {
      for (let q = 0; q < n; q++, s++) {
        const k = from + q * by;
        for (let o = 0; o < 3; o++) {
          pos[s * 3 + o] = pos[k * 3 + o];
          nor[s * 3 + o] = nor[k * 3 + o];
          col[s * 3 + o] = col[k * 3 + o];
        }
        pos[s * 3 + 1] -= 3 + step * 2.5;
        if (q) {
          const [p0, p1] = [k - by, k];
          if (flip) idx.push(p0, p1, s - 1, p1, s, s - 1);
          else idx.push(p0, s - 1, p1, p1, s - 1, s);
        }
      }
    };
    edge(0, 1, true);
    edge(n * (n - 1), 1, false);
    edge(0, n, false);
    edge(n - 1, n, true);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeBoundingSphere();
    return g;
  }

  private show(t: Tile, step: number): void {
    let g = t.made.get(step);
    if (!g) t.made.set(step, (g = this.tileGeometry(t, step)));
    if (!t.mesh) {
      t.mesh = new THREE.Mesh(g, this.ground);
      t.mesh.receiveShadow = true;
      this.group.add(t.mesh);
    } else {
      t.mesh.geometry = g;
      // The finest tiles are the heavy ones: let go of those the camera has left.
      const fine = t.step === 1 ? t.made.get(1) : undefined;
      if (fine && step > 2) {
        fine.dispose();
        t.made.delete(1);
      }
    }
    t.step = step;
  }

  /** The skirt of ground that joins each realm's edge to the open land. */
  private buildAprons(): void {
    const segs = 240;
    const rings = 12;
    const c = this.c1;
    for (const [q, r] of this.realms.entries()) {
      const lr = this.land.realms[q];
      const pos: number[] = [];
      const col: number[] = [];
      const idx: number[] = [];
      const pal = this.palettes.get(r.def.id)!;
      const edge = pal.low.clone().lerp(pal.high, 0.4);
      for (let i = 0; i <= rings; i++) {
        const d = r.radius + (i / rings) * APRON;
        for (let j = 0; j < segs; j++) {
          const a = (j / segs) * Math.PI * 2;
          const x = r.center.x + Math.cos(a) * d;
          const z = r.center.z + Math.sin(a) * d;
          const h = this.land.apron(lr, x, z);
          pos.push(x, h, z);
          this.colour(c, x, z, h, 1, 0).lerp(edge, 1 - smooth(0, 0.9, i / rings));
          col.push(c.r, c.g, c.b);
          if (i < rings) {
            const a0 = i * segs + j;
            const a1 = i * segs + ((j + 1) % segs);
            idx.push(a0, a1, a0 + segs, a1, a1 + segs, a0 + segs);
          }
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, this.ground);
      m.receiveShadow = true;
      this.group.add(m);
    }
  }

  /** Ground height anywhere, realms included. */
  heightAt(x: number, z: number): number {
    for (const r of this.realms) {
      const dx = x - r.center.x;
      const dz = z - r.center.z;
      if (dx * dx + dz * dz < r.radius * r.radius) return r.height(x, z);
    }
    return this.land.height(x, z);
  }

  /** What grows at a point, for the grass around the camera. */
  private sod(x: number, z: number, out: Sod): void {
    out.tall = 0;
    for (const r of this.realms) {
      if ((x - r.center.x) ** 2 + (z - r.center.z) ** 2 >= r.radius ** 2) continue;
      out.tall = r.grassAt(x, z, out.color);
      if (out.tall > 0) out.y = r.height(x, z);
      return;
    }
    const land = this.land;
    const use = land.usedAt(x, z);
    if (use & (ROAD | CITY | WATER | REALM)) return;
    const h = land.height(x, z);
    if (h < SEA + 3.4 || h > 105) return;
    const [sx, sz] = [land.height(x + 1.5, z) - h, land.height(x, z + 1.5) - h];
    const up = 1 / Math.hypot(1, sx / 1.5, sz / 1.5);
    if (up < 0.8) return;
    const { realm, k } = land.influence(x, z);
    // Little grows near the burnt, blighted, frozen and dry realms.
    if (k > 0.3 && 'ember umbra shatter mirage'.includes(realm.id) && land.noise(x * 3.1, z * 3.1) * 0.5 + 0.5 < k) return;
    const lush = land.noise(x * 0.05 + 9, z * 0.05) * 0.5 + land.noise(x * 0.21, z * 0.21) * 0.25 + 0.5;
    if (lush < 0.2) return;
    out.y = h;
    out.tall = (0.2 + lush * 0.34) * smooth(105, 70, h);
    this.colour(out.color, x, z, h, up, use).multiplyScalar(1.9);
  }

  // ------------------------------------------------------------------ forests

  private plant(t: Tile): THREE.Group {
    const g = new THREE.Group();
    const land = this.land;
    const rand = rng(t.i * 131 + t.j * 7919 + 17);
    const kinds: Record<string, { m: THREE.Matrix4[]; c: THREE.Color[] }> = {};
    const half = TILE * STEP * 0.5;
    const GAP = 13;
    const span = TILE * STEP;
    for (let v = 0; v < span; v += GAP) {
      for (let u = 0; u < span; u += GAP) {
        const x = t.x - span / 2 + u + rand() * GAP;
        const z = t.z - span / 2 + v + rand() * GAP;
        const pick = rand();
        const size = 0.75 + rand() * 0.75;
        const tone = rand();
        const yaw = rand() * 6.3;
        // Woods and clearings.
        const wood = land.noise(x * 0.0036 + 50, z * 0.0036) * 0.5 + 0.5;
        const { realm, k } = land.influence(x, z);
        const lush = realm.id === 'wild' || realm.id === 'arcane' ? 0.25 : realm.id === 'mirage' || realm.id === 'ember' || realm.id === 'circuit' ? -0.42 : 0;
        if (pick > smooth(0.42, 0.85, wood + lush * k) * 0.8 + 0.02) continue;
        if (land.usedAt(x, z) & (ROAD | CITY | WATER | REALM)) continue;
        const h = land.height(x, z);
        if (h < SEA + 2.4 || h > 118) continue;
        const slope = Math.abs(land.height(x + 5, z) - h) + Math.abs(land.height(x, z + 5) - h);
        if (slope > 4.2) continue;
        const kind = h < SEA + 7 && realm.id !== 'shatter' ? 'palm' : k > 0.25 && (realm.id === 'ember' || realm.id === 'umbra') ? 'dead' : h > 34 || tone > 0.72 ? 'pine' : 'oak';
        // In quarters, so what is behind the camera or its shadows can be skipped.
        const s = (kinds[`${kind}${u < half ? 0 : 1}${v < half ? 0 : 1}`] ??= { m: [], c: [] });
        s.m.push(mtx(x, h - 0.1, z, size, size * (0.85 + tone * 0.4), size, yaw));
        const c = new THREE.Color().setHSL(kind === 'pine' ? 0.36 - tone * 0.04 : 0.23 + tone * 0.09, 0.5, kind === 'palm' ? 0.13 + tone * 0.08 : kind === 'pine' ? 0.17 + tone * 0.07 : 0.24 + tone * 0.1, THREE.SRGBColorSpace);
        if (k > 0.1 && (realm.id === 'arcane' || realm.id === 'mind')) c.lerp(this.palettes.get(realm.id)!.accent, k * 0.45);
        s.c.push(c);
      }
    }
    for (const [key, s] of Object.entries(kinds)) {
      const kind = key.slice(0, -2);
      const parts: [THREE.BufferGeometry | null, THREE.Material, boolean][] = kind === 'dead'
        ? [[model('dead_tree'), this.crowns['dead'], false]]
        : [[model(`${kind}_trunk`), this.bark, false], [(kind === 'oak' || kind === 'pine' ? crown(kind) : null) ?? model(`${kind}_crown`) ?? FALLBACK_CROWN, this.crowns[kind], true]];
      for (const [geo, mat, tint] of parts) {
        if (!geo) continue;
        const im = new THREE.InstancedMesh(geo, mat, s.m.length);
        s.m.forEach((m, i) => {
          im.setMatrixAt(i, m);
          if (tint) im.setColorAt(i, s.c[i]);
        });
        im.castShadow = true;
        im.receiveShadow = true;
        im.computeBoundingSphere();
        g.add(im);
      }
    }
    return g;
  }

  // ------------------------------------------------------------------ roads

  private buildRoads(): void {
    const stone = surfaced(new THREE.MeshStandardMaterial({ color: 0x7a6a56, roughness: 0.95, vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 }), 'blocks', 1.1);
    const arch = surfaced(new THREE.MeshStandardMaterial({ color: 0x8a8274, roughness: 0.9 }), 'blocks');
    const lampStone = surfaced(new THREE.MeshStandardMaterial({ color: 0x6a665e, roughness: 0.9 }), 'blocks');
    const lamp = glowMat(0xffc878, 3);
    registerNightGlow(lamp);
    const b = new Batch();
    const W = [-3.1, -2.2, 2.2, 3.1];
    let stones = 0;
    for (const r of this.land.routes) {
      const p = r.points;
      let pos: number[] = [];
      let col: number[] = [];
      let idx: number[] = [];
      const flush = () => {
        if (idx.length) {
          const g = new THREE.BufferGeometry();
          g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
          g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
          g.setIndex(idx);
          g.computeVertexNormals();
          const m = new THREE.Mesh(g, stone);
          m.receiveShadow = true;
          m.renderOrder = -3;
          this.group.add(m);
        }
        pos = [];
        col = [];
        idx = [];
      };
      for (let i = 0; i < p.length - 1; i++) {
        const a = p[i];
        const c = p[i + 1];
        const dx = c.x - a.x;
        const dz = c.z - a.z;
        const l = Math.hypot(dx, dz) || 1;
        const yaw = Math.atan2(dx, dz);
        if (a.way === 'bridge' || c.way === 'bridge') {
          b.put('arch', model('bridge_bay') ?? BOX, arch, mtx((a.x + c.x) / 2, (a.y + c.y) / 2 + 0.1, (a.z + c.z) / 2, 1, 1, (l / 12) * 1.03, yaw, -Math.atan2(c.y - a.y, l)));
        }
        if (a.way !== 'road') {
          flush();
          continue;
        }
        // Ribbon, in 4 m pieces that follow the ground; the edges fade into the grass.
        const steps = c.way === 'road' ? 3 : 1;
        for (let s = 0; s < steps; s++) {
          const x = a.x + (dx * s) / 3;
          const z = a.z + (dz * s) / 3;
          const base = pos.length / 3;
          // Turn with the road.
          const o = p[Math.max(0, i - 1)];
          const tx = c.x - o.x;
          const tz = c.z - o.z;
          const tl = Math.hypot(tx, tz) || 1;
          for (const [k, w] of W.entries()) {
            const vx = x + (tz / tl) * w;
            const vz = z - (tx / tl) * w;
            pos.push(vx, this.heightAt(vx, vz) + 0.09, vz);
            col.push(1, 1, 1, k === 0 || k === 3 ? 0 : 1);
          }
          if (base >= 4) for (let k = 0; k < 3; k++) idx.push(base - 4 + k, base + k, base - 3 + k, base - 3 + k, base + k, base + 1 + k);
        }
        // A lantern now and then, on alternate sides.
        if (i > 8 && i < p.length - 9 && i % 7 === 0) {
          const side = stones++ % 2 ? 4.2 : -4.2;
          const x = a.x + (dz / l) * side;
          const z = a.z - (dx / l) * side;
          const y = this.land.height(x, z);
          b.put('stone', model('waystone'), lampStone, mtx(x, y, z, 1, 1, 1, yaw));
          b.put('lamp', LAMP, lamp, mtx(x, y + 2.3, z, 1, 1, 1));
        }
      }
      flush();
    }
    b.build(this.group);
  }

  // ------------------------------------------------------------------ cities

  private buildTown(city: City, n: number): void {
    const land = this.land;
    const st = STYLES[city.near as Theme];
    const rand = rng(n * 977 + 41);
    const far = new THREE.Group();
    const near = new THREE.Group();
    const plain = new THREE.Group();
    this.group.add(far, near, plain);
    const b = new Batch();
    const c0 = new Batch();
    const d = new Batch();
    const big = city.r > 100;
    const mat = (c: number, rough = 0.9) => new THREE.MeshStandardMaterial({ color: c, roughness: rough });
    const lift = (c: number) => new THREE.Color(c).lerp(new THREE.Color(0xb8a890), 0.42).getHex();
    const walls = [0, 1].map((i) => surfaced(mat(new THREE.Color(lift(st.wall)).multiplyScalar(i ? 0.72 : 1).getHex()), i ? 'blocks' : 'plaster'));
    const roof = surfaced(mat(new THREE.Color(st.roof).lerp(new THREE.Color(0x7a4630), 0.35).getHex(), 0.8), 'slates');
    const wood = surfaced(mat(0x4e3624), 'planks');
    const stone = surfaced(mat(0x807a70), 'blocks');
    const glow = glowMat(st.glow, 1.5);
    registerNightGlow(glow);
    const gable = model('roof_gable') ?? BOX;
    const pyramid = model('roof_pyramid') ?? BOX;
    const { x: cx, z: cz, y: cy, r: R } = city;
    const lane = (x: number, z: number, m: number) => [[m, 0], [-m, 0], [0, m], [0, -m], [0, 0]].some(([a, c]) => land.usedAt(x + a, z + c) & (ROAD | WATER | REALM));
    const dry = (x: number, z: number) => land.height(x, z) > SEA + 2.2;

    // Rings of houses facing the middle, taller toward it.
    const doors: THREE.Vector3[] = [];
    for (let ring = 0, rr = big ? 34 : 19; rr < R - 6; rr += 13.5, ring++) {
      const count = Math.floor((rr * Math.PI * 2) / 11.5);
      const a0 = rand() * 6;
      for (let i = 0; i < count; i++) {
        const a = a0 + (i / count) * Math.PI * 2;
        const x = cx + Math.cos(a) * (rr + rand() * 2);
        const z = cz + Math.sin(a) * (rr + rand() * 2);
        const w = 5 + rand() * 3;
        const dd = 5 + rand() * 2.4;
        const tall = rand();
        const kind = rand();
        if (rand() < 0.08 || lane(x, z, 7) || !dry(x, z)) continue;
        const y = land.height(x, z) - 0.2;
        const h = 3 + tall * 1.6 + (rr < R * 0.55 ? 2.8 * (big ? 1.5 : 1) * tall : 0);
        const yaw = Math.atan2(cx - x, cz - z) + (kind - 0.5) * 0.2;
        const wi = kind > 0.65 ? 1 : 0;
        b.put(`wall${wi}`, BOX, walls[wi], mtx(x, y, z, w, h, dd, yaw));
        const cap = kind < 0.8 ? mtx(x, y + h, z, w * 1.14, Math.min(w, dd) * 0.55, dd * 1.1, yaw) : mtx(x, y + h, z, w * 1.2, Math.min(w, dd) * 0.9, dd * 1.2, yaw);
        d.put(kind < 0.8 ? 'gable' : 'pyr', kind < 0.8 ? gable : pyramid, roof, cap);
        c0.put(kind < 0.8 ? 'gable' : 'pyr', kind < 0.8 ? PLAIN_GABLE : PLAIN_PYRAMID, roof, cap);
        d.put('frame', model('house_frame'), wood, mtx(x, y, z, w, h, dd, yaw));
        const fx = Math.sin(yaw), fz = Math.cos(yaw);
        const at = (o: number, f: number): [number, number] => [x + fz * o + fx * f, z - fx * o + fz * f];
        const [dx, dz] = at(0, dd / 2 + 0.03);
        d.put('door', model('door') ?? BOX, wood, mtx(dx, y + 0.1, dz, 1.05, 2, 0.14, yaw));
        for (let fl = 0; fl * 2.7 + 2.4 < h; fl++) {
          for (const s of [-1, 1]) {
            const [ax, az] = at(s * w * 0.31, dd / 2 + 0.03);
            b.put('win', BOX, glow, mtx(ax, y + 1.35 + fl * 2.7, az, 0.72, 0.8, 0.08, yaw));
            const [bx, bz] = at(s * (w / 2 + 0.03), 0);
            b.put('win', BOX, glow, mtx(bx, y + 1.35 + fl * 2.7, bz, 0.08, 0.8, 0.72, yaw));
          }
        }
        if (kind < 0.45) {
          const [hx, hz] = at(w * 0.24, -dd * 0.18);
          d.put('chimney', model('chimney') ?? BOX, stone, mtx(hx, y + h * 0.8, hz, 0.6, h * 0.45 + 1.2, 0.6, yaw));
          if (rand() < 0.4) this.emitters.push({ pos: new THREE.Vector3(hx, y + h * 1.25 + 1.4, hz), kind: 'smoke', rate: 0.6 });
        }
        doors.push(new THREE.Vector3(x + fx * 5, 0, z + fz * 5));
      }
    }
    // The square: a well, or a keep in the great city.
    if (big) {
      const keep = model('castle_keep');
      const kx = cx + (lane(cx, cz, 10) ? 19 : 0);
      if (keep && !lane(kx, cz, 9)) b.put('keep', keep, stone, mtx(kx, cy - 0.3, cz, 12, 17, 12));
    } else if (!lane(cx + 9, cz, 2)) d.put('well', model('well'), stone, mtx(cx + 9, cy - 0.1, cz, 1.2, 1.1, 1.2));
    if (big) {
      // Curtain wall and towers, open where the roads come through.
      const seg = Math.round((Math.PI * 2 * (R - 2)) / 9);
      for (let i = 0; i < seg; i++) {
        const a = (i / seg) * Math.PI * 2;
        const x = cx + Math.cos(a) * (R - 2);
        const z = cz + Math.sin(a) * (R - 2);
        if (lane(x, z, 6) || !dry(x, z)) continue;
        const y = land.height(x, z) - 1;
        b.put('cwall', model('castle_wall') ?? BOX, stone, mtx(x, y, z, 1.8, 7, 9.3, -a));
        if (i % 6 === 0) {
          b.put('tower', model('castle_tower'), stone, mtx(x, y, z, 2.7, 12, 2.7));
          b.put('troof', model('castle_roof'), roof, mtx(x, y + 12, z, 3.1, 4.5, 3.1));
        }
      }
    }
    // Street lamps.
    const lampGlow = glowMat(0xffc878, 3);
    registerNightGlow(lampGlow);
    for (let rr = big ? 27 : 12.5; rr < R; rr += 27) {
      const k = Math.floor((rr * 6.28) / 24);
      for (let i = 0; i < k; i++) {
        const a = (i / k) * Math.PI * 2 + rr;
        const x = cx + Math.cos(a) * rr;
        const z = cz + Math.sin(a) * rr;
        if (lane(x, z, 2.5) || !dry(x, z)) continue;
        const y = land.height(x, z);
        d.put('post', model('lamp') ?? BOX, wood, mtx(x, y, z, 0.14, 3.4, 0.14));
        d.put('bulb', LAMP, lampGlow, mtx(x, y + 3.6, z, 1, 1, 1));
      }
    }
    // A windmill on the edge of the inland towns.
    let sails: THREE.Mesh | null = null;
    if (!city.port && !big && model('windmill')) {
      for (let i = 0; i < 12 && !sails; i++) {
        const a = rand() * Math.PI * 2;
        const x = cx + Math.cos(a) * (R + 13);
        const z = cz + Math.sin(a) * (R + 13);
        if (lane(x, z, 9) || !dry(x, z)) continue;
        const y = land.height(x, z);
        const mill = new THREE.Group();
        mill.position.set(x, y, z);
        mill.rotation.y = Math.PI / 2 - a;
        const tower = new THREE.Mesh(model('windmill')!, walls[1]);
        tower.castShadow = true;
        sails = new THREE.Mesh(model('windmill_sails')!, wood);
        sails.position.set(0, 9.6, 2.75);
        sails.castShadow = true;
        mill.add(tower, sails);
        far.add(mill);
      }
    }
    if (city.port) this.buildHarbour(city, b, wood, stone, rand);
    b.build(far);
    d.build(near);
    c0.build(plain, false);
    // A cobbled square in the middle.
    const square = new THREE.Mesh(new THREE.CircleGeometry(big ? 26 : 11.5, 40).rotateX(-Math.PI / 2), surfaced(new THREE.MeshStandardMaterial({ color: 0x6e675c, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }), 'blocks', 1.2));
    square.position.set(cx, cy + 0.07, cz);
    square.receiveShadow = true;
    if (!(land.usedAt(cx, cz) & WATER)) far.add(square);

    // Townsfolk, strolling round the streets between the rings.
    const total = big ? 44 : 20;
    const who: Town['folk']['who'] = [];
    for (let i = 0; i < 400 && who.length < total; i++) {
      const rr = (big ? 27 : 12.5) + 13.5 * Math.floor(rand() * Math.max(1, (R - 26) / 13.5));
      const from = rand() * Math.PI * 2;
      const span = 0.3 + rand() * 0.9;
      let ok = true;
      for (let q = 0; q <= 8 && ok; q++) ok = dry(cx + Math.cos(from + (span * q) / 8) * rr, cz + Math.sin(from + (span * q) / 8) * rr);
      if (ok) who.push({ r: rr, a: rand(), from, span, v: (0.9 + rand() * 0.6) / (rr * span), s: 0.88 + rand() * 0.2 });
    }
    const body = new THREE.InstancedMesh(FOLK_BODY, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 }), Math.max(1, who.length));
    const head = new THREE.InstancedMesh(FOLK_HEAD, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 }), Math.max(1, who.length));
    who.forEach((_, i) => {
      body.setColorAt(i, new THREE.Color(st.canopy[i % st.canopy.length]).lerp(new THREE.Color(0x5a4a3a), 0.3 + rand() * 0.5));
      head.setColorAt(i, new THREE.Color([0xd8a888, 0xb07850, 0x8a5a3c, 0xe8c4a4, 0x7a9a5a][Math.floor(rand() * 5)]));
    });
    for (const m of [body, head]) {
      m.count = who.length;
      m.castShadow = true;
      m.frustumCulled = false;
      near.add(m);
    }
    this.towns.push({ city, far, near, plain, folk: { body, head, who }, sails });
  }

  private buildHarbour(city: City, b: Batch, wood: THREE.Material, stone: THREE.Material, rand: () => number): void {
    const land = this.land;
    const shore = (a: number): number => {
      let d = 0;
      while (d < 260 && land.height(city.x + Math.cos(a) * d, city.z + Math.sin(a) * d) > SEA + 0.6) d += 3;
      return d;
    };
    for (const off of [-0.32, 0.3]) {
      const a = city.quay + off;
      const d0 = shore(a) - 6;
      if (d0 > 220) continue;
      const yaw = Math.PI / 2 - a;
      for (let i = 0; i < 7; i++) {
        const d = d0 + i * 6;
        b.put('jetty', model('jetty_bay') ?? BOX, wood, mtx(city.x + Math.cos(a) * d, SEA + 1.5, city.z + Math.sin(a) * d, 1, 1, 1, yaw));
      }
      // Ships at their moorings.
      for (const [along, side] of [[26, 4.2], [37, -4.2]]) {
        if (rand() < 0.2 || !model('boat_hull')) continue;
        const x = city.x + Math.cos(a) * (d0 + along) - Math.sin(a) * side;
        const z = city.z + Math.sin(a) * (d0 + along) + Math.cos(a) * side;
        if (land.height(x, z) > SEA - 0.9) continue;
        this.moor(x, z, yaw + (rand() < 0.5 ? Math.PI : 0), wood);
      }
    }
    for (const off of [0.75, -0.75, 1.05, -1.05]) {
      const a = city.quay + off;
      const d = shore(a) - 13;
      const x = city.x + Math.cos(a) * d;
      const z = city.z + Math.sin(a) * d;
      const geo = model('lighthouse');
      if (!geo || d < city.r * 0.5 || d > 200 || land.usedAt(x, z) & ROAD) continue;
      const y = land.height(x, z);
      b.put('light', geo, stone, mtx(x, y, z, 1, 1, 1, Math.PI / 2 - a));
      const beam = glowMat(0xffe0a0, 5);
      registerNightGlow(beam);
      b.put('beacon', LAMP, beam, mtx(x, y + 21, z, 4, 4.5, 4));
      break;
    }
  }

  private moor(x: number, z: number, yaw: number, wood: THREE.Material): void {
    const g = new THREE.Group();
    const sail = new THREE.MeshStandardMaterial({ color: 0xd8ccb0, roughness: 0.95, side: THREE.DoubleSide });
    for (const [n, m] of [['boat_hull', wood], ['boat_rig', wood], ['boat_sail', sail]] as const) {
      const mesh = new THREE.Mesh(model(n)!, m);
      mesh.castShadow = true;
      g.add(mesh);
    }
    g.position.set(x, SEA, z);
    g.rotation.y = yaw;
    this.group.add(g);
    this.boats.push({ obj: g, x, z, t: x + z });
  }

  // ------------------------------------------------------------------ sights

  private findVistas(): void {
    const land = this.land;
    const add = (name: string, x: number, z: number, y: number, dist: number, height: number) => this.vistas.push({ name, look: new THREE.Vector3(x, y, z), dist, height });
    for (const c of land.cities) add(`${c.name} · ${c.port ? 'a port' : c.r > 100 ? 'the great city' : 'a town'} near ${this.realms.find((r) => r.def.id === c.near)?.def.name ?? 'the sea'}`, c.x, c.z, c.y + 4, c.r * 1.35, c.r * 0.55);
    for (const [i, l] of land.lakes.entries()) add(['Mirror Lake', 'Heron Water', 'Lake Sorrow', 'The Deeping', 'Swanmere', 'Coldwater'][i % 6], l.x, l.z, l.y, l.r * 2.2, 46);
    // The highest ground in each quarter of the world.
    for (const [name, x0] of [['The Western Spine', -1], ['The Sunrise Range', 1], ['The Northern Teeth', 0]] as const) {
      let best = -1, bh = 0;
      for (let k = 0; k < land.h.length; k += 3) {
        const x = (k % N) * STEP - SIZE / 2;
        const z = Math.floor(k / N) * STEP - SIZE / 2;
        if (x0 ? x * x0 < 1200 : Math.abs(x) > 700 || z > -1100) continue;
        if (land.h[k] > bh) {
          bh = land.h[k];
          best = k;
        }
      }
      if (best >= 0) add(name, (best % N) * STEP - SIZE / 2, Math.floor(best / N) * STEP - SIZE / 2, bh * 0.6, 520, 130);
    }
    for (const r of land.rivers.slice(0, 4)) {
      const p = r.points[Math.floor(r.points.length * 0.6)];
      add('The river road', p.x, p.z, p.y, 95, 34);
    }
  }

  // ------------------------------------------------------------------ every frame

  private turn = 0;

  update(t: number, dt: number, camera: THREE.Camera, scene: THREE.Scene, sun: THREE.Vector3, daylight: number): void {
    const cam = camera.position;
    waterLight.uTime.value = t;
    waterLight.uSun.value.copy(sun);
    waterLight.uDay.value = daylight;
    if (scene.fog instanceof THREE.FogExp2) {
      waterLight.uFog.value.copy(scene.fog.color);
      waterLight.uFogDensity.value = scene.fog.density;
    }
    this.water.update(camera);
    this.meadow.update(cam);
    // Refine the nearest tile that needs it, a little each frame.
    let work = 2;
    this.turn++;
    let next: Tile | null = null;
    let nd = Infinity;
    let want = 0;
    let bare: Tile | null = null;
    let bd = Infinity;
    const half = (TILE * STEP) / 2;
    for (const q of this.tiles) {
      const dx = Math.max(0, Math.abs(cam.x - q.x) - half);
      const dz = Math.max(0, Math.abs(cam.z - q.z) - half);
      const d = Math.hypot(dx, dz, Math.max(0, cam.y - 60) * 0.7);
      let step = DETAIL.find(([to]) => d < to)![1];
      // Don't flicker between two levels on their border.
      if (step > q.step && d < DETAIL.find(([, s]) => s === q.step)![0] * 1.12) step = q.step;
      if (step !== q.step) {
        if (q.made.has(step)) this.show(q, step);
        else if (d < nd) {
          nd = d;
          next = q;
          want = step;
        }
      }
      const wooded = d < TREES_TO;
      if (q.trees) q.trees.visible = wooded;
      else if (wooded && d < bd) {
        bd = d;
        bare = q;
      }
    }
    if (next && work--) this.show(next, want);
    if (bare && work > 0 && (!next || this.turn % 2)) this.group.add((bare.trees = this.plant(bare)));

    for (const w of this.towns) {
      const d = Math.hypot(cam.x - w.city.x, cam.z - w.city.z, cam.y - w.city.y) - w.city.r;
      w.far.visible = d < 2600;
      w.near.visible = d < 170;
      w.plain.visible = w.far.visible && !w.near.visible;
      if (w.sails) w.sails.rotation.z = t * 0.55;
      if (d > 260) continue;
      const { body, head, who } = w.folk;
      who.forEach((p, i) => {
        // There and back along their stretch of street, pausing at the ends.
        p.a = (p.a + p.v * dt * 0.5) % 1;
        const tri = p.a < 0.5 ? p.a * 2 : 2 - p.a * 2;
        const k = smooth(0.04, 0.96, tri) * 0.35 + THREE.MathUtils.clamp((tri - 0.04) / 0.92, 0, 1) * 0.65;
        const a = p.from + p.span * k;
        const x = w.city.x + Math.cos(a) * p.r;
        const z = w.city.z + Math.sin(a) * p.r;
        const walk = tri > 0.05 && tri < 0.95;
        const y = this.land.height(x, z) + (walk ? Math.abs(Math.sin(t * 6 + i)) * 0.05 : 0);
        const yaw = -a + (p.a < 0.5 ? 0 : Math.PI);
        _m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(0, yaw, walk ? Math.sin(t * 6 + i) * 0.04 : 0)), _s.setScalar(p.s));
        body.setMatrixAt(i, _m);
        head.setMatrixAt(i, _m);
      });
      body.instanceMatrix.needsUpdate = head.instanceMatrix.needsUpdate = true;
    }
    for (const q of this.boats) {
      if (Math.abs(q.x - cam.x) + Math.abs(q.z - cam.z) > 900) continue;
      q.obj.position.y = SEA + Math.sin(t * 0.8 + q.t) * 0.12;
      q.obj.rotation.z = Math.sin(t * 0.65 + q.t) * 0.05;
    }
  }
}

const PLAIN_GABLE = new THREE.CylinderGeometry(0, Math.SQRT1_2, 1, 4, 1).toNonIndexed();
{
  // A triangular prism: ridge along z, base 1 × 1.
  const p = [[-0.5, 0, 0.5], [0.5, 0, 0.5], [0, 1, 0.5], [0.5, 0, -0.5], [-0.5, 0, -0.5], [0, 1, -0.5], [0.5, 0, 0.5], [0.5, 0, -0.5], [0, 1, -0.5], [0.5, 0, 0.5], [0, 1, -0.5], [0, 1, 0.5], [-0.5, 0, -0.5], [-0.5, 0, 0.5], [0, 1, 0.5], [-0.5, 0, -0.5], [0, 1, 0.5], [0, 1, -0.5]];
  PLAIN_GABLE.deleteAttribute('uv');
  PLAIN_GABLE.setAttribute('position', new THREE.Float32BufferAttribute(p.flat(), 3));
  PLAIN_GABLE.computeVertexNormals();
}
const PLAIN_PYRAMID = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4, 1).rotateY(Math.PI / 4).translate(0, 0.5, 0);
const LAMP = new THREE.SphereGeometry(0.17, 8, 6);
const FALLBACK_CROWN = new THREE.IcosahedronGeometry(2, 0).translate(0, 4.2, 0);
const FOLK_BODY = new THREE.CylinderGeometry(0.17, 0.3, 1.25, 8).translate(0, 0.66, 0);
const FOLK_HEAD = new THREE.SphereGeometry(0.17, 10, 8).translate(0, 1.48, 0);
