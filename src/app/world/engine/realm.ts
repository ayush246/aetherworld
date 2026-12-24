import * as THREE from 'three';
import { registerNightGlow } from './daynight';
import { grassField, swayMaterial } from './wind';
import { createNoise2D, type NoiseFunction2D } from 'simplex-noise';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { glowMat } from './effects';
import { model } from './models';
import { Obstacles } from './obstacles';
import { Structures } from './structures';
import { surfaced } from './surfaces';
import { terrainReady, texturedGround } from './terrain';
import { PLAN, buildBazaar, buildBoulders, buildCastle, buildRuins, buildVillage, type Home, type Kit, type Site, type Spot, type SpotKind } from './architecture';

export type Theme =
  | 'nexus' | 'ember' | 'mind' | 'arcane' | 'forge' | 'umbra'
  | 'citadel' | 'mirage' | 'circuit' | 'shatter' | 'wild';

export interface RealmDef {
  id: Theme;
  name: string;
  subtitle: string;
  color: number;
  css: string;
  center: THREE.Vector3;
  /** Where it stood before the realms were joined by land (positions in older saves are relative to this). */
  was: THREE.Vector3;
  radius: number;
  /** Discipline native to this realm, null for the hub. */
  discipline: string | null;
  seed: number;
}

export interface Gate {
  pos: THREE.Vector3;
  dir: THREE.Vector3;
  dest: Realm;
  group: THREE.Group;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

interface Flat {
  x: number;
  z: number;
  r: number;
  h: number;
}

/** One realm: a round country with its own terrain, theme, landmarks and gates, set into the wider land (land.ts). */
export class Realm {
  readonly center: THREE.Vector3;
  readonly radius: number;
  readonly walkRadius: number;
  readonly group = new THREE.Group();
  readonly gates: Gate[] = [];
  readonly pois: THREE.Vector3[] = [];
  shrine: THREE.Vector3;
  plaza: THREE.Vector3;
  training: THREE.Vector3;
  private readonly noise: NoiseFunction2D;
  private readonly rand: () => number;
  private readonly flats: Flat[] = [];
  private readonly animated: ((t: number, dt: number) => void)[] = [];
  private gridMat: THREE.MeshStandardMaterial | null = null;
  private gridUniforms: { uTime: { value: number } } = { uTime: { value: 0 } };
  /** Solid scenery walkers steer around. */
  readonly obstacles = new Obstacles();
  /** Villages and castles on this realm. */
  readonly sites: Site[] = [];
  /** Buildings residents can go into. */
  readonly homes: Home[] = [];
  /** Houses that blasts can bring down and residents rebuild. */
  readonly structures = new Structures();
  /** Market stalls, counters, benches, wells and gate posts. */
  readonly spots: Spot[] = [];
  /** Emitters the world loop runs (smoke from chimneys, embers...). */
  readonly emitters: { pos: THREE.Vector3; kind: 'smoke' | 'ember' | 'spark' | 'mote'; rate: number }[] = [];

  constructor(readonly def: RealmDef) {
    this.center = def.center.clone();
    this.radius = def.radius;
    this.walkRadius = def.radius - 6;
    this.noise = createNoise2D(mulberry32(def.seed));
    this.rand = mulberry32(def.seed * 7 + 3);
    const R = this.radius;
    this.shrine = this.local(0, 0);
    this.plaza = this.local(0, 0);
    this.training = this.local(-R * 0.42, R * 0.28);
    this.flats.push({ x: 0, z: 0, r: def.id === 'nexus' ? 40 : 11, h: def.id === 'nexus' ? 0 : this.base(0, 0) });
    this.flats.push({ x: -R * 0.42, z: R * 0.28, r: 10, h: this.base(-R * 0.42, R * 0.28) });
    this.shrine.y = this.height(this.shrine.x, this.shrine.z);
    this.plaza.y = this.shrine.y;
    this.training.y = this.height(this.training.x, this.training.z);
  }

  private local(x: number, z: number): THREE.Vector3 {
    return new THREE.Vector3(this.center.x + x, this.center.y, this.center.z + z);
  }

  private fbm(x: number, z: number, oct = 4): number {
    let s = 0, a = 1, f = 1, n = 0;
    for (let i = 0; i < oct; i++) {
      s += a * this.noise(x * f, z * f);
      n += a;
      a *= 0.5;
      f *= 2.05;
    }
    return s / n;
  }

  /** Terrain height in local space before flattening. */
  private base(lx: number, lz: number): number {
    const r = Math.hypot(lx, lz);
    const R = this.radius;
    let h = 0;
    switch (this.def.id) {
      case 'nexus':
        h = smooth(40, 75, r) * (2 + this.fbm(lx * 0.02, lz * 0.02) * 4);
        break;
      case 'ember': {
        h = this.fbm(lx * 0.025, lz * 0.025) * 5 + Math.abs(this.noise(lx * 0.05, lz * 0.05)) * 3;
        const vx = lx - R * 0.45, vz = lz + R * 0.2;
        const d = Math.hypot(vx, vz);
        h += Math.max(0, 24 - d * 0.75) - Math.max(0, 10 - d * 1.4) * 1.6;
        break;
      }
      case 'mind':
        h = this.fbm(lx * 0.02, lz * 0.02) * 4 + Math.pow(Math.max(0, this.noise(lx * 0.04, lz * 0.04)), 3) * 14;
        break;
      case 'arcane':
        h = this.fbm(lx * 0.018, lz * 0.018) * 7;
        break;
      case 'forge':
        h = Math.round(this.fbm(lx * 0.015, lz * 0.015) * 3) * 2.2;
        break;
      case 'umbra':
        h = this.fbm(lx * 0.022, lz * 0.022) * 5 - Math.pow(Math.max(0, this.noise(lx * 0.03 + 9, lz * 0.03)), 2) * 9;
        break;
      case 'citadel':
        // A raised central mesa in stepped terraces.
        h = Math.round((this.fbm(lx * 0.02, lz * 0.02) * 2 + smooth(R * 0.75, R * 0.35, r) * 4) * 1.2) * 1.6;
        break;
      case 'mirage':
        // Long sand dunes.
        h = Math.sin(lx * 0.06 + this.noise(lx * 0.01, lz * 0.01) * 3) * 2.2 + this.fbm(lx * 0.02, lz * 0.02) * 3;
        break;
      case 'circuit':
        h = this.fbm(lx * 0.012, lz * 0.012) * 1.6;
        break;
      case 'shatter': {
        const ridge = 1 - Math.abs(this.noise(lx * 0.018, lz * 0.018));
        h = this.fbm(lx * 0.02, lz * 0.02) * 3 + Math.pow(ridge, 5) * 10;
        break;
      }
      case 'wild':
        h = this.fbm(lx * 0.016, lz * 0.016) * 7;
        break;
    }
    h -= smooth(R * 0.82, R, r) * 3;
    return h;
  }

  /** Ground height beyond this realm's edge, once the land around it exists. */
  outside: ((x: number, z: number) => number) | null = null;

  /** World-space ground height at (x, z): the realm's own ground, or the open land beyond its edge. */
  height(x: number, z: number): number {
    if (this.outside && (x - this.center.x) ** 2 + (z - this.center.z) ** 2 > this.radius * this.radius) return this.outside(x, z);
    return this.ground(x, z);
  }

  /** Height of the realm's own ground (also defined just past its edge). */
  ground(x: number, z: number): number {
    const lx = x - this.center.x;
    const lz = z - this.center.z;
    let h = this.base(lx, lz);
    for (const f of this.flats) {
      const d = Math.hypot(lx - f.x, lz - f.z);
      h = THREE.MathUtils.lerp(h, f.h, 1 - smooth(f.r * 0.7, f.r * 1.4, d));
    }
    return this.center.y + h;
  }

  contains(x: number, z: number, margin = 0): boolean {
    return Math.hypot(x - this.center.x, z - this.center.z) < this.walkRadius - margin;
  }

  distToCenter(p: THREE.Vector3): number {
    return Math.hypot(p.x - this.center.x, p.z - this.center.z);
  }

  /** A random walkable point (never inside a building, wall or rock). */
  randomPoint(margin = 10, rand: () => number = Math.random): THREE.Vector3 {
    let x = this.center.x;
    let z = this.center.z;
    for (let i = 0; i < 12; i++) {
      const a = rand() * Math.PI * 2;
      const r = Math.sqrt(rand()) * (this.walkRadius - margin);
      x = this.center.x + Math.cos(a) * r;
      z = this.center.z + Math.sin(a) * r;
      if (!this.obstacles.blocked(x, z, 0.6, 0.4)) break;
    }
    return new THREE.Vector3(x, this.height(x, z), z);
  }

  // ------------------------------------------------------------ settlements

  /**
   * Choose where this realm's villages and castles go and flatten the ground there. Runs
   * before the terrain mesh is built (flats shape the terrain); keeps clear of the shrine,
   * training ground, gates and each theme's own landmarks.
   */
  private planSites(): void {
    const plan = PLAN[this.def.id];
    const R = this.radius;
    const want: { kind: Site['kind']; r: number; houses: number; ruined: boolean }[] = [];
    if (plan.castle) want.push({ kind: 'castle', r: 21, houses: 0, ruined: plan.ruined });
    if (plan.village) want.push({ kind: 'village', r: 15, houses: plan.village, ruined: false });
    const avoid: { x: number; z: number; r: number }[] = [
      { x: -R * 0.42, z: R * 0.28, r: 14 },
    ];
    if (this.def.id === 'ember') avoid.push({ x: R * 0.45, z: -R * 0.2, r: 34 });
    if (this.def.id === 'wild') avoid.push({ x: R * 0.35, z: R * 0.4, r: 14 });
    for (const w of want) {
      const spread = w.r * 1.6;
      for (let tries = 0; tries < 200; tries++) {
        const a = this.rand() * Math.PI * 2;
        const minD = spread + 14;
        const maxD = this.walkRadius - w.r - 4;
        if (maxD <= minD) break;
        const d = minD + this.rand() * (maxD - minD);
        const lx = Math.cos(a) * d;
        const lz = Math.sin(a) * d;
        if (this.def.id === 'citadel' && Math.abs(d - R * 0.5) < w.r + 4) continue;
        if (avoid.some((o) => Math.hypot(lx - o.x, lz - o.z) < o.r + spread)) continue;
        if (this.gates.some((g) => Math.hypot(g.pos.x - this.center.x - lx, g.pos.z - this.center.z - lz) < spread + 9)) continue;
        if (this.sites.some((s) => Math.hypot(s.x - this.center.x - lx, s.z - this.center.z - lz) < (s.r + w.r) * 1.35)) continue;
        const h = this.base(lx, lz);
        this.flats.push({ x: lx, z: lz, r: w.r * 1.25, h });
        this.sites.push({ kind: w.kind, x: this.center.x + lx, z: this.center.z + lz, y: this.center.y + h, r: w.r, houses: w.houses, ruined: w.ruined });
        break;
      }
    }
  }

  /** What the settlement builders may use. */
  private kit(): Kit {
    return {
      theme: this.def.id,
      color: this.def.color,
      rand: this.rand,
      height: (x, z) => this.height(x, z),
      add: (o) => this.group.add(o),
      instanced: (geo, mat, ms, shadow = true) => this.instanced(geo, mat, ms, shadow),
      building: (pos, r, parts, home) => void this.structures.add(pos, r, parts, home),
      solid: (x, z, r) => this.obstacles.add(x, z, r),
      free: (x, z, r) => this.contains(x, z, r + 1) && !this.obstacles.blocked(x, z, r, 0.3),
      place: (minR, maxR, clearance) => {
        for (let i = 0; i < 40; i++) {
          const p = this.scatter(1, minR, Math.min(maxR, this.walkRadius - clearance - 2), clearance + 2)[0];
          if (p && !this.obstacles.blocked(p.x, p.z, clearance, 0.5)) return p;
        }
        return null;
      },
      animate: (fn) => this.animated.push(fn),
      emit: (pos, kind, rate) => this.emitters.push({ pos, kind, rate }),
      home: (h) => this.homes.push(h),
      spot: (kind: SpotKind, pos, look) => this.spots.push({ kind, pos, look, worker: null }),
    };
  }

  private buildSettlements(): void {
    const kit = this.kit();
    for (const s of this.sites) {
      if (s.kind === 'castle') buildCastle(kit, s);
      else buildVillage(kit, s);
    }
    if (this.def.id === 'nexus') buildBazaar(kit, this.plaza.x, this.plaza.z, this.plaza.y, 26, 8);
    const plan = PLAN[this.def.id];
    buildRuins(kit, plan.ruins);
    buildBoulders(kit, plan.boulders);
  }

  /** Spots of a kind on this realm. */
  spotsOf(kind: SpotKind): Spot[] {
    return this.spots.filter((s) => s.kind === kind);
  }

  /** Adds a gate on the rim facing another realm. Must be called before build(). */
  addGate(dest: Realm): void {
    const dir = dest.center.clone().sub(this.center).setY(0).normalize();
    const lx = dir.x * (this.radius - 14);
    const lz = dir.z * (this.radius - 14);
    this.flats.push({ x: lx, z: lz, r: 7, h: this.base(lx, lz) });
    const pos = this.local(lx, lz);
    pos.y = this.height(pos.x, pos.z);
    this.gates.push({ pos, dir, dest, group: new THREE.Group() });
  }

  gateTo(dest: Realm): Gate | undefined {
    return this.gates.find((g) => g.dest === dest);
  }

  // ------------------------------------------------------------ building

  build(scene: THREE.Scene): void {
    this.planSites();
    this.shrine.y = this.height(this.shrine.x, this.shrine.z);
    this.plaza.y = this.shrine.y;
    this.training.y = this.height(this.training.x, this.training.z);
    scene.add(this.group);
    this.buildGround();
    for (const g of this.gates) this.buildGate(g);
    switch (this.def.id) {
      case 'nexus': this.decorNexus(); break;
      case 'ember': this.decorEmber(); break;
      case 'mind': this.decorMind(); break;
      case 'arcane': this.decorArcane(); break;
      case 'forge': this.decorForge(); break;
      case 'umbra': this.decorUmbra(); break;
      case 'citadel': this.decorCitadel(); break;
      case 'mirage': this.decorMirage(); break;
      case 'circuit': this.decorCircuit(); break;
      case 'shatter': this.decorShatter(); break;
      case 'wild': this.decorWild(); break;
    }
    this.buildSettlements();
    if (this.def.id !== 'nexus') this.buildShrine();
    for (let i = 0; i < 14; i++) this.pois.push(this.randomPoint(14, this.rand));
    // Village squares are where people like to gather.
    for (const s of this.sites) if (s.kind === 'village') this.pois.push(new THREE.Vector3(s.x + 3, s.y, s.z + 3), new THREE.Vector3(s.x - 3, s.y, s.z - 3));
    // Points of interest that ended up inside something are no use to walk to.
    for (let i = this.pois.length - 1; i >= 0; i--) if (this.obstacles.blocked(this.pois[i].x, this.pois[i].z, 0.5)) this.pois.splice(i, 1);
    this.buildGrass();
  }

  /** Swaying meadows in the realms that grow things. Own random stream: the layout above is unchanged. */
  private buildGrass(): void {
    const kinds: Record<string, [number, number, number]> = {
      wild: [9000, 0x2f6a2a, 0x8ad04a],
      arcane: [5500, 0x2a5a7a, 0x7fd0e0],
      citadel: [5500, 0x6a7a2a, 0xc8b84a],
      mind: [3500, 0x8a3a8a, 0xff9ae8],
      mirage: [2000, 0x7a6a3a, 0xc8b070],
    };
    const k = kinds[this.def.id];
    if (!k) return;
    let seed = (this.def.seed * 2654435761) >>> 0 || 1;
    const rand = () => {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      return (seed >>> 0) / 4294967296;
    };
    const R = this.walkRadius - 2;
    const place = (): THREE.Vector3 | null => {
      // Clumps: most blades near a few hundred meadow centres.
      const a = rand() * Math.PI * 2;
      const r = Math.sqrt(rand()) * R;
      const p = this.local(Math.cos(a) * r, Math.sin(a) * r);
      if (r < 9) return null;
      if (this.distToCenterXZ(p, this.training) < 8 || this.distToCenterXZ(p, this.plaza) < 10) return null;
      if (this.sites.some((s) => Math.hypot(s.x - p.x, s.z - p.z) < s.r * 0.75)) return null;
      if (this.obstacles.blocked(p.x, p.z, 0.3)) return null;
      // Patchy: thin out where a slow noise says so.
      if (this.fbm(p.x * 0.03, p.z * 0.03) < -0.05) return null;
      p.y = this.height(p.x, p.z);
      return p;
    };
    const im = grassField(k[0], place, k[1], k[2], rand);
    if (im) this.group.add(im);
  }

  private distToCenterXZ(a: THREE.Vector3, b: THREE.Vector3): number {
    return Math.hypot(a.x - b.x, a.z - b.z);
  }

  /** The colour of this realm's ground (debris, dust). */
  groundColor(): THREE.Color {
    const p = this.palette();
    return p.low.clone().lerp(p.high, 0.5);
  }

  palette(): { low: THREE.Color; high: THREE.Color; accent: THREE.Color; rock: THREE.Color } {
    const c = (h: number) => new THREE.Color(h);
    switch (this.def.id) {
      case 'nexus': return { low: c(0x3a4458), high: c(0x56627a), accent: c(0x2c6f80), rock: c(0x2a2f3a) };
      case 'ember': return { low: c(0x2a1f1c), high: c(0x4a3a32), accent: c(0x7a2e12), rock: c(0x1c1514) };
      case 'mind': return { low: c(0x5a3a6a), high: c(0x8a5a8e), accent: c(0xc46ab0), rock: c(0x3a2a44) };
      case 'arcane': return { low: c(0x2c5a5a), high: c(0x4f7d78), accent: c(0x3a6aa8), rock: c(0x243a44) };
      case 'forge': return { low: c(0x4a4a4c), high: c(0x66625a), accent: c(0x8a6a3a), rock: c(0x2e2c2a) };
      case 'umbra': return { low: c(0x1e1826), high: c(0x352a44), accent: c(0x4a2a6a), rock: c(0x120e18) };
      case 'citadel': return { low: c(0x4a4638), high: c(0x6e6a58), accent: c(0x8a7a3a), rock: c(0x2e2a22) };
      case 'mirage': return { low: c(0x6a5e46), high: c(0x9a8a66), accent: c(0x2a7a6e), rock: c(0x3a3226) };
      case 'circuit': return { low: c(0x22262c), high: c(0x30363e), accent: c(0x4a5a1a), rock: c(0x16181c) };
      case 'shatter': return { low: c(0x4a5060), high: c(0x8a92a4), accent: c(0x6a7a9a), rock: c(0x2a2e38) };
      case 'wild': return { low: c(0x24402a), high: c(0x3e6a3a), accent: c(0x2a7a4a), rock: c(0x1e2a1e) };
    }
  }

  private buildGround(): void {
    // Finer than before: textures and smooth lighting show the shape of the land.
    const textured = terrainReady();
    const rings = textured ? 96 : 46;
    const segs = textured ? 240 : 120;
    const R = this.radius;
    const pos: number[] = [];
    const col: number[] = [];
    const idx: number[] = [];
    const pal = this.palette();
    const c = new THREE.Color();
    const vert = (x: number, z: number) => {
      const y = this.height(x, z) - this.center.y;
      pos.push(x - this.center.x, y, z - this.center.z);
      const n = this.noise((x - this.center.x) * 0.06, (z - this.center.z) * 0.06) * 0.5 + 0.5;
      c.copy(pal.low).lerp(pal.high, THREE.MathUtils.clamp(y / 10 + 0.5, 0, 1) * 0.7 + n * 0.3);
      const m = this.noise((x - this.center.x) * 0.015 + 40, (z - this.center.z) * 0.015);
      if (m > 0.35) c.lerp(pal.accent, smooth(0.35, 0.75, m) * 0.7);
      col.push(c.r, c.g, c.b);
    };
    vert(this.center.x, this.center.z);
    for (let i = 1; i <= rings; i++) {
      const r = (i / rings) * R;
      for (let j = 0; j < segs; j++) {
        const a = (j / segs) * Math.PI * 2;
        vert(this.center.x + Math.cos(a) * r, this.center.z + Math.sin(a) * r);
      }
    }
    for (let j = 0; j < segs; j++) idx.push(0, 1 + ((j + 1) % segs), 1 + j);
    for (let i = 1; i < rings; i++) {
      const a0 = 1 + (i - 1) * segs;
      const a1 = 1 + i * segs;
      for (let j = 0; j < segs; j++) {
        const j1 = (j + 1) % segs;
        idx.push(a0 + j, a0 + j1, a1 + j);
        idx.push(a0 + j1, a1 + j1, a1 + j);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.05, flatShading: true });
    const gridColor = new THREE.Color(this.def.color).multiplyScalar(1.4);
    const uniforms = this.gridUniforms;
    // The glowing grid over the land. With textures, the terrain shader already declares vWPos.
    const grid = (s: THREE.WebGLProgramParametersWithUniforms, declare: boolean) => {
      s.uniforms['uGridColor'] = { value: gridColor };
      s.uniforms['uTime'] = uniforms.uTime;
      s.uniforms['uCenter'] = { value: new THREE.Vector2(this.center.x, this.center.z) };
      if (declare) {
        s.vertexShader = s.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      }
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>\n${declare ? 'varying vec3 vWPos;\n' : ''}uniform vec3 uGridColor;\nuniform float uTime;\nuniform vec2 uCenter;`)
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
          vec2 gc = vWPos.xz / 5.0;
          vec2 gg = abs(fract(gc - 0.5) - 0.5) / fwidth(gc);
          float gline = 1.0 - min(min(gg.x, gg.y), 1.0);
          float dist = length(vWPos.xz - uCenter);
          float pulse = 0.5 + 0.5 * sin(uTime * 1.6 - dist * 0.09);
          float fadeDist = smoothstep(220.0, 40.0, length(vWPos - cameraPosition));
          totalEmissiveRadiance += uGridColor * gline * (0.08 + 0.32 * pow(pulse, 6.0)) * fadeDist;`,
        );
    };
    if (!(textured && texturedGround(mat, this.def.id, (s) => grid(s, false)))) {
      mat.onBeforeCompile = (s) => grid(s, true);
    }
    this.gridMat = mat;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(this.center);
    mesh.receiveShadow = true;
    mesh.userData['far'] = mesh.userData['ground'] = true;
    this.group.add(mesh);

    // A faint line of light marks the border.
    const rimPts: THREE.Vector3[] = [];
    for (let j = 0; j < 160; j++) {
      const a = (j / 160) * Math.PI * 2;
      const x = this.center.x + Math.cos(a) * R * 0.999;
      const z = this.center.z + Math.sin(a) * R * 0.999;
      rimPts.push(new THREE.Vector3(x, this.height(x, z) + 0.1, z));
    }
    const rim = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rimPts, true), 320, 0.07, 4, true), glowMat(this.def.color, 1.1, 0.7));
    rim.userData['far'] = true;
    this.group.add(rim);
  }

  private buildGate(g: Gate): void {
    const grp = g.group;
    grp.position.copy(g.pos);
    grp.lookAt(g.pos.clone().add(g.dir));
    const ring0 = model('gate_ring');
    const ring = new THREE.Mesh(ring0 ?? new THREE.TorusGeometry(3.6, 0.28, 10, 48), new THREE.MeshStandardMaterial({ color: 0x1a1d24, metalness: 0.9, roughness: 0.3 }));
    if (!ring0) ring.position.y = 4.2;
    ring.castShadow = true;
    grp.add(ring);
    const glowRing = new THREE.Mesh(new THREE.TorusGeometry(3.6, 0.1, 6, 48), glowMat(g.dest.def.color, 4));
    glowRing.position.y = 4.2;
    glowRing.position.z = 0.25;
    grp.add(glowRing);
    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(3.4, 48),
      new THREE.ShaderMaterial({
        uniforms: { uTime: this.gridUniforms.uTime, uColor: { value: new THREE.Color(g.dest.def.color).multiplyScalar(1.6) } },
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
        fragmentShader: `uniform float uTime; uniform vec3 uColor; varying vec2 vUv;
          void main(){ vec2 p = vUv - 0.5; float r = length(p) * 2.0; float a = atan(p.y, p.x);
            float swirl = sin(a * 5.0 + r * 12.0 - uTime * 4.0) * 0.5 + 0.5;
            float core = smoothstep(1.0, 0.0, r);
            gl_FragColor = vec4(uColor * (0.2 + swirl * 0.5) * core, core * 0.4); }`,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    disc.position.y = 4.2;
    grp.add(disc);
    const base0 = model('gate_base');
    const base = new THREE.Mesh(base0 ?? new THREE.CylinderGeometry(4.5, 5, 0.6, 8), new THREE.MeshStandardMaterial({ color: 0x2a2e38, roughness: 0.6, metalness: 0.5 }));
    if (!base0) base.position.y = 0.1;
    base.receiveShadow = true;
    grp.add(base);
    this.group.add(grp);
    this.animated.push((t) => {
      glowRing.rotation.z = t * 0.5;
    });
  }

  private buildShrine(): void {
    const g = new THREE.Group();
    g.position.copy(this.shrine);
    const stone = surfaced(new THREE.MeshStandardMaterial({ color: 0x3a3e4a, roughness: 0.7, metalness: 0.3, flatShading: true }), 'blocks');
    const plat0 = model('shrine_base');
    const plat = new THREE.Mesh(plat0 ?? new THREE.CylinderGeometry(7, 7.6, 0.8, 6), stone);
    if (!plat0) plat.position.y = -0.2;
    plat.receiveShadow = plat.castShadow = true;
    g.add(plat);
    const inlay = new THREE.Mesh(new THREE.RingGeometry(4.5, 4.8, 6).rotateX(-Math.PI / 2), glowMat(this.def.color, 2.5));
    inlay.position.y = 0.22;
    g.add(inlay);
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2 + Math.PI / 6;
      const h = k % 2 ? 3.2 : 4.6;
      const pil = new THREE.Mesh(model('shrine_pillar') ?? new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), stone);
      pil.scale.set(0.6, h, 0.6);
      pil.position.set(Math.cos(a) * 6.4, 0, Math.sin(a) * 6.4);
      pil.castShadow = true;
      g.add(pil);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.15, 0.65), glowMat(this.def.color, 3));
      cap.position.set(Math.cos(a) * 6.4, h - 0.3, Math.sin(a) * 6.4);
      g.add(cap);
    }
    const sigil = new THREE.Group();
    sigil.position.y = 7.5;
    sigil.add(new THREE.Mesh(new THREE.OctahedronGeometry(0.7, 0), new THREE.MeshStandardMaterial({ color: 0x111111, emissive: this.def.color, emissiveIntensity: 4 })));
    const r1 = new THREE.Mesh(new THREE.TorusGeometry(1.3, 0.05, 6, 48), glowMat(this.def.color, 3));
    const r2 = new THREE.Mesh(new THREE.TorusGeometry(1.7, 0.04, 6, 48), glowMat(this.def.color, 2.5));
    sigil.add(r1, r2);
    g.add(sigil);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 400, 10, 1, true), glowMat(this.def.color, 1.4, 0.3));
    beam.position.y = 10 + 200;
    g.add(beam);
    g.userData['far'] = true;
    this.group.add(g);
    this.animated.push((t) => {
      sigil.rotation.y = t * 0.8;
      r1.rotation.x = t * 1.1;
      r2.rotation.z = t * 0.7;
    });
  }

  // ------------------------------------------------------------ decor helpers

  private scatter(n: number, minR: number, maxR: number, avoid = 9): THREE.Vector3[] {
    const out: THREE.Vector3[] = [];
    for (let i = 0; i < n * 8 && out.length < n; i++) {
      const a = this.rand() * Math.PI * 2;
      const r = minR + Math.sqrt(this.rand()) * (maxR - minR);
      const x = this.center.x + Math.cos(a) * r;
      const z = this.center.z + Math.sin(a) * r;
      const p = new THREE.Vector3(x, this.height(x, z), z);
      if (p.distanceTo(this.shrine) < avoid + 6) continue;
      if (p.distanceTo(this.training) < avoid) continue;
      if (this.gates.some((g) => g.pos.distanceTo(p) < avoid + 3)) continue;
      // Keep villages and castles clear, and don't pile things into each other.
      if (this.sites.some((s) => Math.hypot(s.x - x, s.z - z) < s.r + avoid * 0.5 + 3)) continue;
      if (this.obstacles.blocked(x, z, 1, 0.5)) continue;
      out.push(p);
    }
    return out;
  }

  private instanced(geo: THREE.BufferGeometry, mat: THREE.Material, mats: THREE.Matrix4[], shadow = true): THREE.InstancedMesh {
    const im = new THREE.InstancedMesh(geo, mat, Math.max(1, mats.length));
    im.count = mats.length;
    mats.forEach((m, i) => im.setMatrixAt(i, m));
    im.castShadow = shadow;
    im.receiveShadow = true;
    im.computeBoundingSphere();
    this.group.add(im);
    return im;
  }

  private mtx(p: THREE.Vector3, s: THREE.Vector3 | number, ry = this.rand() * Math.PI * 2, tilt = 0): THREE.Matrix4 {
    const sc = typeof s === 'number' ? new THREE.Vector3(s, s, s) : s;
    return new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromEuler(new THREE.Euler((this.rand() - 0.5) * tilt, ry, (this.rand() - 0.5) * tilt)), sc);
  }

  private trees(n: number, leaf: THREE.Material, bark: THREE.Material, minR: number): void {
    const trunk = model('tree_trunk') ?? new THREE.CylinderGeometry(0.2, 0.35, 3.4, 6).translate(0, 1.7, 0);
    const crown = model('tree_crown') ?? mergeGeometries([
      new THREE.IcosahedronGeometry(2, 0).translate(0, 4.4, 0),
      new THREE.IcosahedronGeometry(1.4, 0).translate(1.2, 3.9, 0.3),
      new THREE.IcosahedronGeometry(1.3, 0).translate(-1, 4.1, -0.5),
    ])!;
    const ms = this.scatter(n, minR, this.walkRadius - 4).map((p) => {
      const s = 0.7 + this.rand() * 0.7;
      this.obstacles.add(p.x, p.z, 0.45 * s);
      return this.mtx(p.setY(p.y - 0.2), s);
    });
    this.instanced(trunk, bark, ms);
    // Crowns sway in the wind (the trunks stay put).
    this.instanced(crown, leaf instanceof THREE.MeshStandardMaterial ? swayMaterial(leaf, 2.6, 4, 0.32) : leaf, ms);
  }

  private crystals(n: number, color: number, minR: number, scale = 1): void {
    const geo = model('crystal') ?? new THREE.OctahedronGeometry(1, 0).scale(0.35, 1.5, 0.35).translate(0, 1.1, 0);
    const mat = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.2, roughness: 0.15, transparent: true, opacity: 0.9 });
    const ms: THREE.Matrix4[] = [];
    for (const c of this.scatter(n, minR, this.walkRadius - 3)) {
      this.obstacles.add(c.x, c.z, 1.1 * scale);
      const k = 2 + Math.floor(this.rand() * 4);
      for (let i = 0; i < k; i++) {
        const p = c.clone().add(new THREE.Vector3((this.rand() - 0.5) * 3, -0.3, (this.rand() - 0.5) * 3));
        p.y = this.height(p.x, p.z) - 0.3;
        ms.push(this.mtx(p, (i === 0 ? 1.4 : 0.5 + this.rand() * 0.7) * scale, undefined, 0.8));
      }
    }
    this.instanced(geo, mat, ms);
  }

  // ---------------------------------------------------------------- themes

  private decorNexus(): void {
    const c = this.center;
    const metal = new THREE.MeshStandardMaterial({ color: 0x2a2f3c, metalness: 0.8, roughness: 0.35 });
    // Central spire.
    const spire = new THREE.Group();
    spire.position.copy(this.plaza);
    const tiers = [[6, 7, 3], [4.5, 5.5, 6], [3, 4, 10], [1.8, 2.6, 14], [0.8, 1.6, 10]];
    let y = 0;
    // The modelled spire is all five tiers in one; the lit bands are the same either way.
    const spire0 = model('spire');
    if (spire0) {
      const m = new THREE.Mesh(spire0, metal);
      m.castShadow = m.receiveShadow = true;
      spire.add(m);
    }
    for (const [r1, r2, h] of tiers) {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, h, 8), metal);
      m.position.y = y + h / 2;
      m.castShadow = m.receiveShadow = true;
      if (!spire0) spire.add(m);
      const band = new THREE.Mesh(new THREE.CylinderGeometry(r1 + 0.05, r1 + 0.05, 0.3, 8, 1, true), glowMat(0x4fd8ff, 3));
      band.position.y = y + h - 0.4;
      spire.add(band);
      y += h;
    }
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(2.5, 0), new THREE.MeshStandardMaterial({ color: 0xdff6ff, emissive: 0x4fd8ff, emissiveIntensity: 2.5 }));
    core.position.y = y + 5;
    core.scale.y = 1.6;
    spire.add(core);
    const rings: THREE.Mesh[] = [];
    for (let i = 0; i < 3; i++) {
      const r = new THREE.Mesh(new THREE.TorusGeometry(5 + i * 2.5, 0.12, 6, 64), glowMat(i === 1 ? 0xffffff : 0x4fd8ff, 2));
      r.position.y = y + 5;
      spire.add(r);
      rings.push(r);
    }
    const light = new THREE.PointLight(0x4fd8ff, 120, 90, 2);
    light.position.copy(spire.position).setY(spire.position.y + y + 5);
    this.addLight(light);
    this.group.add(spire);
    this.obstacles.add(this.plaza.x, this.plaza.z, 7.3);
    this.animated.push((t) => {
      core.rotation.y = t * 0.5;
      rings.forEach((r, i) => {
        r.rotation.x = Math.sin(t * 0.3 + i) * 1.2;
        r.rotation.y = t * (0.2 + i * 0.15);
      });
    });
    // Plaza rings.
    for (const r of [12, 20, 32]) {
      const ring = new THREE.Mesh(new THREE.RingGeometry(r, r + 0.35, 96).rotateX(-Math.PI / 2), glowMat(0x4fd8ff, 1.6));
      ring.position.copy(this.plaza).setY(this.plaza.y + 0.06);
      this.group.add(ring);
    }
    // City blocks with lit windows.
    const winTex = windowTexture();
    const bmat = new THREE.MeshStandardMaterial({ color: 0x252a36, metalness: 0.6, roughness: 0.5, emissive: 0xffffff, emissiveMap: winTex, emissiveIntensity: 1.6 });
    registerNightGlow(bmat);
    const box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    const ms: THREE.Matrix4[] = [];
    for (const p of this.scatter(34, 48, this.walkRadius - 8, 10)) {
      const h = 6 + this.rand() * 18;
      const w = 5 + this.rand() * 6;
      const depth = w * (0.7 + this.rand() * 0.6);
      const yaw = Math.atan2(p.x - c.x, p.z - c.z);
      ms.push(new THREE.Matrix4().compose(p.clone().setY(p.y - 0.5), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0)), new THREE.Vector3(w, h, depth)));
      const r = Math.max(w, depth) * 0.5;
      this.obstacles.add(p.x, p.z, r);
      // The door faces the plaza: residents live in these towers.
      const toPlaza = new THREE.Vector3(c.x - p.x, 0, c.z - p.z).normalize();
      const door = p.clone().addScaledVector(toPlaza, r + 1.2);
      door.y = this.height(door.x, door.z);
      this.pois.push(door.clone().addScaledVector(toPlaza, 1.5));
      this.homes.push({ door, inside: p.clone() });
    }
    this.instanced(box, bmat, ms);
    const trim = model('city_trim');
    if (trim) this.instanced(trim, metal, ms, false);
    // Lamps.
    const lampMs: THREE.Matrix4[] = [];
    const bulbMs: THREE.Matrix4[] = [];
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const p = this.local(Math.cos(a) * 37, Math.sin(a) * 37);
      p.y = this.height(p.x, p.z);
      lampMs.push(this.mtx(p, 1, 0));
      bulbMs.push(this.mtx(p.clone().setY(p.y + 4.2), 1, 0));
    }
    this.instanced(new THREE.CylinderGeometry(0.08, 0.12, 4.2, 6).translate(0, 2.1, 0), metal, lampMs);
    const bulb = glowMat(0xbfefff, 3);
    registerNightGlow(bulb);
    this.instanced(new THREE.SphereGeometry(0.28, 10, 8), bulb, bulbMs, false);
    // Hovering holo-cubes.
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const cube = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), glowMat(0x4fd8ff, 1.2, 0.35));
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(cube.geometry), new THREE.LineBasicMaterial({ color: new THREE.Color(0x9fefff).multiplyScalar(2) }));
      cube.add(edges);
      const base = this.local(Math.cos(a) * 24, Math.sin(a) * 24);
      base.y = this.plaza.y + 9;
      cube.position.copy(base);
      this.group.add(cube);
      this.animated.push((t) => {
        cube.rotation.set(t * 0.4 + i, t * 0.6, 0);
        cube.position.y = base.y + Math.sin(t + i) * 1.2;
      });
    }
  }

  private decorEmber(): void {
    const R = this.radius;
    const crater = this.local(R * 0.45, -R * 0.2);
    crater.y = this.height(crater.x, crater.z) + 0.5;
    const lava = new THREE.Mesh(new THREE.CircleGeometry(6.5, 32).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x220800, emissive: 0xff5a10, emissiveIntensity: 3.5 }));
    lava.position.copy(crater);
    this.group.add(lava);
    const pl = new THREE.PointLight(0xff5a10, 200, 70, 2);
    pl.position.copy(crater).setY(crater.y + 6);
    this.addLight(pl);
    this.emitters.push({ pos: crater.clone(), kind: 'ember', rate: 25 }, { pos: crater.clone().setY(crater.y + 2), kind: 'smoke', rate: 5 });
    this.animated.push((t) => {
      pl.intensity = 180 + Math.sin(t * 3) * 40 + Math.random() * 30;
    });
    // Basalt columns.
    const col = new THREE.CylinderGeometry(1, 1, 1, 6).translate(0, 0.5, 0);
    const basalt = surfaced(new THREE.MeshStandardMaterial({ color: 0x1e1a1a, roughness: 0.9, flatShading: true }), 'rock');
    const ms: THREE.Matrix4[] = [];
    const tips: THREE.Matrix4[] = [];
    for (const c of this.scatter(26, 20, this.walkRadius - 4)) {
      this.obstacles.add(c.x, c.z, 2.6);
      for (let i = 0; i < 4; i++) {
        const p = c.clone().add(new THREE.Vector3((this.rand() - 0.5) * 4, 0, (this.rand() - 0.5) * 4));
        p.y = this.height(p.x, p.z) - 0.5;
        const h = 2 + this.rand() * 7;
        const w = 0.6 + this.rand() * 0.5;
        ms.push(this.mtx(p, new THREE.Vector3(w, h, w), this.rand()));
        tips.push(this.mtx(p.clone().setY(p.y + h), new THREE.Vector3(w * 0.95, 0.12, w * 0.95), this.rand()));
      }
    }
    this.instanced(model('basalt') ?? col, basalt, ms);
    this.instanced(col, glowMat(0xff6a1a, 2.5), tips, false);
    // Lava pools.
    for (const p of this.scatter(7, 25, this.walkRadius - 10, 12)) {
      const pool = new THREE.Mesh(new THREE.CircleGeometry(2 + this.rand() * 3, 20).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x220800, emissive: 0xff4a08, emissiveIntensity: 2.5 }));
      pool.position.copy(p).setY(p.y + 0.12);
      this.group.add(pool);
      this.emitters.push({ pos: p.clone(), kind: 'ember', rate: 3 });
    }
    // Charred trees.
    this.trees(26, new THREE.MeshStandardMaterial({ color: 0x2a1a14, roughness: 1, flatShading: true, emissive: 0x3a0a00, emissiveIntensity: 0.4 }), basalt, 18);
  }

  private decorMind(): void {
    this.crystals(36, 0xff4fd8, 16, 1.4);
    this.crystals(20, 0xa070ff, 16, 0.9);
    // Floating shards orbiting the shrine.
    const rock = surfaced(new THREE.MeshStandardMaterial({ color: 0x5a3a6a, roughness: 0.8, flatShading: true }), 'rock');
    const geo = new THREE.DodecahedronGeometry(1, 0);
    for (let i = 0; i < 26; i++) {
      const m = new THREE.Mesh(model(`rock${i % 3}`) ?? geo, rock);
      const s = 0.8 + this.rand() * 2.6;
      m.scale.set(s, s * 1.4, s);
      m.castShadow = true;
      const r = 18 + this.rand() * (this.walkRadius - 24);
      const a0 = this.rand() * Math.PI * 2;
      const h = 6 + this.rand() * 16;
      const sp = (0.03 + this.rand() * 0.05) * (this.rand() > 0.5 ? 1 : -1);
      const tipGlow = new THREE.Mesh(new THREE.OctahedronGeometry(0.4, 0), glowMat(0xff4fd8, 3));
      tipGlow.position.y = -1.4;
      m.add(tipGlow);
      this.group.add(m);
      this.animated.push((t) => {
        const a = a0 + t * sp;
        m.position.set(this.center.x + Math.cos(a) * r, this.center.y + h + Math.sin(t * 0.7 + i) * 1.2, this.center.z + Math.sin(a) * r);
        m.rotation.y = t * 0.2 + i;
      });
    }
    this.emitters.push({ pos: this.shrine.clone(), kind: 'mote', rate: 6 });
  }

  private decorArcane(): void {
    this.trees(70, new THREE.MeshStandardMaterial({ color: 0x5fb8d6, emissive: 0x2a7acf, emissiveIntensity: 0.6, roughness: 0.6, flatShading: true }), surfaced(new THREE.MeshStandardMaterial({ color: 0xd8d4e6, roughness: 0.7 }), 'bark'), 16);
    const tex = runeTexture();
    for (const p of [this.training, ...this.scatter(4, 25, this.walkRadius - 12, 14)]) {
      const d = new THREE.Mesh(new THREE.PlaneGeometry(14, 14).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(0x6aa8ff).multiplyScalar(2), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      d.position.copy(p).setY(p.y + 0.15);
      this.group.add(d);
      const sp = this.rand() > 0.5 ? 0.15 : -0.15;
      this.animated.push((t) => (d.rotation.y = t * sp));
    }
    // Orbiting rune monoliths.
    const stone = surfaced(new THREE.MeshStandardMaterial({ color: 0x3a4a6a, roughness: 0.6, metalness: 0.2 }), 'blocks');
    for (let i = 0; i < 8; i++) {
      const m = new THREE.Mesh(model('monolith') ?? new THREE.BoxGeometry(0.9, 2.6, 0.4), stone);
      const rune = new THREE.Mesh(new THREE.BoxGeometry(0.15, 1.8, 0.42), glowMat(0x8fb8ff, 3));
      m.add(rune);
      m.castShadow = true;
      this.group.add(m);
      const a0 = (i / 8) * Math.PI * 2;
      this.animated.push((t) => {
        const a = a0 + t * 0.15;
        m.position.set(this.shrine.x + Math.cos(a) * 11, this.shrine.y + 4 + Math.sin(t + i) * 0.6, this.shrine.z + Math.sin(a) * 11);
        m.rotation.y = -a;
      });
    }
    this.emitters.push({ pos: this.shrine.clone(), kind: 'mote', rate: 8 });
  }

  private decorForge(): void {
    const steel = surfaced(new THREE.MeshStandardMaterial({ color: 0x4a4e56, metalness: 0.85, roughness: 0.4 }), 'plate');
    const dark = new THREE.MeshStandardMaterial({ color: 0x2a2c30, metalness: 0.7, roughness: 0.5 });
    for (const p of this.scatter(10, 28, this.walkRadius - 10, 14)) {
      const g = new THREE.Group();
      g.position.copy(p).setY(p.y - 0.3);
      g.rotation.y = this.rand() * Math.PI;
      const w = 7 + this.rand() * 6;
      const h = 5 + this.rand() * 6;
      // Two overlapping circles along the long side.
      for (const s of [-1, 1]) {
        const lx = s * w * 0.18;
        this.obstacles.add(p.x + lx * Math.cos(g.rotation.y), p.z - lx * Math.sin(g.rotation.y), w * 0.4);
      }
      const body = new THREE.Mesh(model('foundry') ?? new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), steel);
      body.scale.set(w, h, w * 0.7);
      body.castShadow = body.receiveShadow = true;
      g.add(body);
      const vent = new THREE.Mesh(new THREE.BoxGeometry(w * 0.8, 0.4, 0.1), glowMat(0xffa030, 3));
      vent.position.set(0, h * 0.6, w * 0.35 + 0.06);
      g.add(vent);
      const ch = 2 + Math.floor(this.rand() * 2);
      for (let k = 0; k < ch; k++) {
        const chH = 6 + this.rand() * 6;
        const chimney = new THREE.Mesh(model('smokestack') ?? new THREE.CylinderGeometry(0.75, 1, 1, 10).translate(0, 0.5, 0), dark);
        chimney.scale.set(0.8, chH, 0.8);
        const cx = (k - (ch - 1) / 2) * 2.4;
        chimney.position.set(cx, h, 0);
        chimney.castShadow = true;
        g.add(chimney);
        const top = new THREE.Vector3(cx, h + chH, 0);
        g.updateMatrixWorld(true);
        this.emitters.push({ pos: g.localToWorld(top.clone()), kind: 'smoke', rate: 3 });
      }
      this.group.add(g);
      this.pois.push(p.clone().add(new THREE.Vector3(this.rand() * 4, 0, w * 0.6)));
    }
    // Giant rotating gears.
    for (const p of this.scatter(4, 20, this.walkRadius - 12, 14)) {
      const gear = new THREE.Group();
      const r = 3 + this.rand() * 3;
      const gear0 = model('gear');
      const ring = new THREE.Mesh(gear0 ?? new THREE.TorusGeometry(1, 0.18, 8, 32), steel);
      ring.scale.setScalar(r);
      gear.add(ring);
      for (let k = 0; !gear0 && k < 12; k++) {
        const tooth = new THREE.Mesh(new THREE.BoxGeometry(r * 0.25, r * 0.35, r * 0.3), steel);
        const a = (k / 12) * Math.PI * 2;
        tooth.position.set(Math.cos(a) * r * 1.15, Math.sin(a) * r * 1.15, 0);
        tooth.rotation.z = a;
        gear.add(tooth);
      }
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.3, r * 0.3, r * 0.4, 12).rotateX(Math.PI / 2), glowMat(0xffb13b, 2.5));
      gear.add(hub);
      gear.position.copy(p).setY(p.y + r + 0.8);
      gear.rotation.y = this.rand() * Math.PI;
      gear.traverse((o) => (o.castShadow = true));
      this.group.add(gear);
      const sp = (0.3 + this.rand() * 0.4) * (this.rand() > 0.5 ? 1 : -1);
      this.animated.push((t) => (gear.rotation.z = t * sp));
    }
    // Pylons with sparking tips.
    for (const p of this.scatter(10, 15, this.walkRadius - 4)) {
      this.obstacles.add(p.x, p.z, 0.45);
      const py = new THREE.Mesh(model('pylon') ?? new THREE.CylinderGeometry(0.15, 0.35, 7, 6), dark);
      py.position.copy(p).setY(p.y + 3.5);
      py.castShadow = true;
      this.group.add(py);
      const tip = new THREE.Mesh(new THREE.SphereGeometry(0.35, 10, 8), glowMat(0x39d0ff, 3));
      tip.position.copy(p).setY(p.y + 7.2);
      this.group.add(tip);
      this.emitters.push({ pos: tip.position.clone(), kind: 'spark', rate: 2 });
    }
  }

  private decorUmbra(): void {
    const obsidian = new THREE.MeshStandardMaterial({ color: 0x0c0a10, roughness: 0.15, metalness: 0.6 });
    const seam = new THREE.LineBasicMaterial({ color: new THREE.Color(0xa64dff).multiplyScalar(2.5) });
    const blade = model('obsidian') ?? new THREE.BoxGeometry(1, 1, 1);
    const bladeEdges = new THREE.EdgesGeometry(blade, 15);
    for (const p of this.scatter(22, 16, this.walkRadius - 4)) {
      const h = 5 + this.rand() * 14;
      const w = 1.6 + this.rand() * 1.5;
      const deep = 1.2 + this.rand();
      this.obstacles.add(p.x, p.z, 1.3);
      const m = new THREE.Mesh(blade, obsidian);
      m.scale.set(w, h, deep);
      m.position.copy(p).setY(p.y + h / 2 - 0.5);
      m.rotation.set((this.rand() - 0.5) * 0.25, this.rand() * Math.PI, (this.rand() - 0.5) * 0.25);
      m.castShadow = true;
      m.add(new THREE.LineSegments(bladeEdges, seam));
      this.group.add(m);
    }
    for (const p of this.scatter(6, 22, this.walkRadius - 10, 12)) {
      const r = 2.5 + this.rand() * 3;
      const pool = new THREE.Mesh(new THREE.CircleGeometry(r, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x000000 }));
      pool.position.copy(p).setY(p.y + 0.1);
      this.group.add(pool);
      const ring = new THREE.Mesh(new THREE.RingGeometry(r, r + 0.25, 40).rotateX(-Math.PI / 2), glowMat(0xa64dff, 3));
      ring.position.copy(pool.position).setY(pool.position.y + 0.02);
      this.group.add(ring);
      this.emitters.push({ pos: p.clone(), kind: 'mote', rate: 3 });
    }
    this.trees(18, new THREE.MeshStandardMaterial({ color: 0x1a1022, roughness: 1, flatShading: true }), obsidian, 18);
    // Drifting dark orbs.
    for (let i = 0; i < 8; i++) {
      const o = new THREE.Mesh(new THREE.SphereGeometry(1.2, 20, 14), new THREE.MeshBasicMaterial({ color: 0x000000 }));
      o.add(new THREE.Mesh(new THREE.SphereGeometry(1.5, 20, 14), glowMat(0xa64dff, 1.5, 0.35)));
      this.group.add(o);
      const a0 = this.rand() * Math.PI * 2;
      const r = 20 + this.rand() * 50;
      this.animated.push((t) => {
        const a = a0 + t * 0.05;
        o.position.set(this.center.x + Math.cos(a) * r, this.center.y + 14 + Math.sin(t * 0.5 + i) * 3, this.center.z + Math.sin(a) * r);
      });
    }
  }

  private decorCitadel(): void {
    const stone = surfaced(new THREE.MeshStandardMaterial({ color: 0x8a8470, roughness: 0.85, flatShading: true }), 'blocks');
    const darkStone = surfaced(new THREE.MeshStandardMaterial({ color: 0x5a5648, roughness: 0.9, flatShading: true }), 'blocks');
    const gold = new THREE.MeshStandardMaterial({ color: 0xd4a23a, metalness: 1, roughness: 0.3 });
    const R = this.radius;
    // Low ramparts in broken arcs around the inner keep, with towers between them.
    const wallR = R * 0.5;
    const towers = 6;
    const block = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    const wallMs: THREE.Matrix4[] = [];
    const crenMs: THREE.Matrix4[] = [];
    for (let i = 0; i < towers; i++) {
      const a0 = (i / towers) * Math.PI * 2 + 0.25;
      const a1 = a0 + (Math.PI * 2) / towers - 0.5;
      for (let a = a0; a < a1; a += 0.06) {
        const p = this.local(Math.cos(a) * wallR, Math.sin(a) * wallR);
        p.y = this.height(p.x, p.z) - 0.4;
        const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -a);
        wallMs.push(new THREE.Matrix4().compose(p, q, new THREE.Vector3(1.2, 3.2, wallR * 0.065)));
        this.obstacles.add(p.x, p.z, 1.75);
        if (Math.round(a / 0.06) % 2) crenMs.push(new THREE.Matrix4().compose(p.clone().setY(p.y + 3.2), q, new THREE.Vector3(1.2, 0.7, 0.8)));
      }
      // Tower in the gap.
      const ta = a0 - 0.25;
      const tp = this.local(Math.cos(ta) * wallR, Math.sin(ta) * wallR);
      tp.y = this.height(tp.x, tp.z) - 0.5;
      this.obstacles.add(tp.x, tp.z, 2.8);
      const tower = new THREE.Group();
      tower.position.copy(tp);
      const h = 11 + this.rand() * 5;
      const body = new THREE.Mesh(model('castle_tower') ?? new THREE.CylinderGeometry(1, 1.18, 1, 10).translate(0, 0.5, 0), stone);
      body.scale.set(2.2, h, 2.2);
      const roof = new THREE.Mesh(model('castle_roof') ?? new THREE.ConeGeometry(1, 1, 10).translate(0, 0.5, 0), gold);
      roof.scale.set(3, 5, 3);
      roof.position.y = h;
      const band = new THREE.Mesh(new THREE.CylinderGeometry(2.25, 2.25, 0.3, 10, 1, true), glowMat(0xffd86a, 3));
      band.position.y = h - 1;
      tower.add(body, roof, band);
      // Banner.
      const banner = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 4.5, 1, 6), new THREE.MeshStandardMaterial({ color: 0x2a2050, emissive: 0xffd86a, emissiveIntensity: 0.25, side: THREE.DoubleSide, roughness: 0.8 }));
      banner.position.set(0, h - 3.5, 2.7);
      tower.add(banner);
      tower.traverse((o) => (o.castShadow = true));
      this.group.add(tower);
      const pos = banner.geometry.attributes['position'] as THREE.BufferAttribute;
      const base = Float32Array.from(pos.array as Float32Array);
      this.animated.push((t) => {
        for (let k = 0; k < pos.count; k++) {
          const y = base[k * 3 + 1];
          pos.setZ(k, Math.sin(t * 2.4 + y * 1.3 + i) * 0.25 * (2.25 - y) * 0.3);
        }
        pos.needsUpdate = true;
      });
    }
    this.instanced(model('castle_wall') ?? block, stone, wallMs);
    this.instanced(model('merlon') ?? block, darkStone, crenMs);
    // Giant stone swords planted in the earth.
    // Upright: point buried below ground, blade 0..12, guard, grip and pommel above.
    const swordGeo = model('stone_sword') ?? mergeGeometries([
      new THREE.ConeGeometry(0.99, 2, 4).rotateY(Math.PI / 4).scale(1, 1, 0.25).rotateX(Math.PI).translate(0, -1, 0),
      new THREE.BoxGeometry(1.4, 12, 0.35).translate(0, 6, 0),
      new THREE.BoxGeometry(5, 0.8, 0.9).translate(0, 12.4, 0),
      new THREE.CylinderGeometry(0.35, 0.35, 3, 8).translate(0, 14.3, 0),
      new THREE.SphereGeometry(0.6, 8, 6).translate(0, 16, 0),
    ])!;
    const swordMs = this.scatter(7, 20, this.walkRadius - 8, 12).map((p) => {
      this.obstacles.add(p.x, p.z, 1.1);
      return this.mtx(p.setY(p.y - 3), 0.8 + this.rand() * 0.5, undefined, 0.35);
    });
    this.instanced(swordGeo, darkStone, swordMs);
    // Braziers.
    for (const p of this.scatter(10, 14, this.walkRadius - 6)) {
      this.obstacles.add(p.x, p.z, 0.75);
      const b = new THREE.Mesh(model('brazier') ?? new THREE.CylinderGeometry(1, 0.6, 1, 8).translate(0, 0.5, 0), gold);
      b.scale.set(0.7, 1.2, 0.7);
      b.position.copy(p);
      b.castShadow = true;
      this.group.add(b);
      const fire = new THREE.Mesh(new THREE.SphereGeometry(0.55, 10, 8), glowMat(0xffb040, 2.5, 0.85));
      fire.position.copy(p).setY(p.y + 1.4);
      this.group.add(fire);
      this.emitters.push({ pos: fire.position.clone(), kind: 'ember', rate: 4 });
      this.animated.push((t) => fire.scale.set(1, 1 + Math.sin(t * 9 + p.x) * 0.2, 1));
    }
    this.trees(18, new THREE.MeshStandardMaterial({ color: 0x4a6a3a, roughness: 0.9, flatShading: true }), surfaced(new THREE.MeshStandardMaterial({ color: 0x4a3a2a, roughness: 0.9 }), 'bark'), wallR + 10);
  }

  private decorMirage(): void {
    const mirror = new THREE.MeshStandardMaterial({ color: 0xe8fffa, metalness: 1, roughness: 0.04, envMapIntensity: 3 });
    const frame = new THREE.LineBasicMaterial({ color: new THREE.Color(0x33ffd1).multiplyScalar(2.5) });
    // Mirror monoliths that catch the sky.
    const slab = model('mirror') ?? new THREE.BoxGeometry(1, 1, 1);
    const slabEdges = new THREE.EdgesGeometry(slab, 15);
    for (const p of this.scatter(22, 15, this.walkRadius - 5)) {
      const h = 4 + this.rand() * 9;
      const wide = 2 + this.rand() * 2;
      this.obstacles.add(p.x, p.z, 1.3);
      const m = new THREE.Mesh(slab, mirror);
      m.scale.set(0.4, h, wide);
      m.position.copy(p).setY(p.y + h / 2 - 0.4);
      m.rotation.set((this.rand() - 0.5) * 0.15, this.rand() * Math.PI, (this.rand() - 0.5) * 0.15);
      m.castShadow = true;
      m.add(new THREE.LineSegments(slabEdges, frame));
      this.group.add(m);
    }
    // Phantom arches that shimmer in and out of existence.
    for (const p of this.scatter(9, 22, this.walkRadius - 10, 12)) {
      const mat = glowMat(0x33ffd1, 1.6, 0.5);
      const archG = new THREE.Group();
      const r = 4 + this.rand() * 4;
      archG.add(new THREE.Mesh(new THREE.TorusGeometry(r, 0.35, 6, 32, Math.PI), mat));
      for (const s of [-1, 1]) {
        const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.8, 2, 0.8), mat);
        pillar.position.set(r * s, -1, 0);
        archG.add(pillar);
      }
      archG.position.copy(p).setY(p.y + 2);
      archG.rotation.y = this.rand() * Math.PI;
      this.group.add(archG);
      const ph = this.rand() * 10;
      this.animated.push((t) => {
        const k = Math.max(0, Math.sin(t * 0.5 + ph));
        mat.opacity = k * k * 0.6;
        archG.position.y = p.y + 2 + Math.sin(t * 0.8 + ph) * 0.4;
      });
    }
    // Floating mirror shards turning slowly overhead.
    const shardGeo = new THREE.OctahedronGeometry(1, 0).scale(0.2, 1.6, 1);
    for (let i = 0; i < 18; i++) {
      const s = new THREE.Mesh(shardGeo, mirror);
      const r = 14 + this.rand() * (this.walkRadius - 20);
      const a0 = this.rand() * Math.PI * 2;
      const h = 8 + this.rand() * 14;
      s.scale.setScalar(0.8 + this.rand() * 1.6);
      this.group.add(s);
      this.animated.push((t) => {
        const a = a0 + t * 0.04;
        s.position.set(this.center.x + Math.cos(a) * r, this.center.y + h + Math.sin(t + i) * 1.5, this.center.z + Math.sin(a) * r);
        s.rotation.set(t * 0.3 + i, t * 0.5, 0);
      });
    }
    this.emitters.push({ pos: this.shrine.clone(), kind: 'mote', rate: 6 });
    for (const p of this.scatter(5, 20, this.walkRadius - 10)) this.emitters.push({ pos: p, kind: 'mote', rate: 2 });
  }

  private decorCircuit(): void {
    const R = this.radius;
    const dark = new THREE.MeshStandardMaterial({ color: 0x1a1d22, metalness: 0.8, roughness: 0.35 });
    // Elevated neon racetracks with light pulses racing around them.
    const tracks: { curve: THREE.CatmullRomCurve3; speed: number }[] = [];
    [0.32, 0.55, 0.78].forEach((k, ti) => {
      const pts: THREE.Vector3[] = [];
      const n = 48;
      for (let j = 0; j < n; j++) {
        const a = (j / n) * Math.PI * 2;
        const wob = 1 + Math.sin(a * (3 + ti)) * 0.08;
        const x = this.center.x + Math.cos(a) * R * k * wob;
        const z = this.center.z + Math.sin(a) * R * k * wob;
        pts.push(new THREE.Vector3(x, this.height(x, z) + 4 + ti * 2.5 + Math.sin(a * 2 + ti) * 2, z));
      }
      const curve = new THREE.CatmullRomCurve3(pts, true);
      this.group.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 240, 0.22, 6, true), glowMat(ti === 1 ? 0x39d0ff : 0xd4ff3a, 3)));
      this.group.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 240, 0.7, 4, true), dark));
      tracks.push({ curve, speed: (0.04 + ti * 0.015) * (ti % 2 ? -1 : 1) });
      // Support struts.
      for (let j = 0; j < 16; j++) {
        const p = curve.getPointAt(j / 16);
        const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.25, p.y - this.height(p.x, p.z), 6), dark);
        strut.position.set(p.x, (p.y + this.height(p.x, p.z)) / 2, p.z);
        strut.castShadow = true;
        this.group.add(strut);
      }
    });
    const pulseGeo = new THREE.SphereGeometry(0.45, 10, 8);
    pulseGeo.scale(1, 1, 4);
    tracks.forEach((tr, ti) => {
      for (let i = 0; i < 8; i++) {
        const pulse = new THREE.Mesh(pulseGeo, glowMat(ti === 1 ? 0x9fefff : 0xf0ffa0, 4));
        this.group.add(pulse);
        const off = i / 8;
        this.animated.push((t) => {
          let u = (off + t * tr.speed) % 1;
          if (u < 0) u += 1;
          tr.curve.getPointAt(u, pulse.position);
          const ahead = tr.curve.getPointAt((u + (tr.speed > 0 ? 0.002 : 0.998)) % 1);
          pulse.lookAt(ahead);
        });
      }
    });
    // Speed gates: rings standing across the ground with chevrons pointing the way.
    for (const p of this.scatter(10, 18, this.walkRadius - 8, 10)) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(3, 0.18, 6, 32), glowMat(0xd4ff3a, 3));
      ring.position.copy(p).setY(p.y + 3.2);
      ring.rotation.y = Math.atan2(p.x - this.center.x, p.z - this.center.z) + Math.PI / 2;
      this.group.add(ring);
      const sp = 1.5 + this.rand();
      this.animated.push((t) => ring.scale.setScalar(1 + Math.max(0, Math.sin(t * sp * 3)) * 0.08));
    }
    const chev = new THREE.Shape();
    chev.moveTo(-1, 0);
    chev.lineTo(0, 1);
    chev.lineTo(1, 0);
    chev.lineTo(0.6, 0);
    chev.lineTo(0, 0.6);
    chev.lineTo(-0.6, 0);
    const chevGeo = new THREE.ShapeGeometry(chev).rotateX(-Math.PI / 2);
    const chevMats: THREE.MeshBasicMaterial[] = [];
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const p = this.local(Math.cos(a) * R * 0.43, Math.sin(a) * R * 0.43);
      p.y = this.height(p.x, p.z) + 0.1;
      const m = glowMat(0xd4ff3a, 2, 0.8);
      chevMats.push(m);
      const c = new THREE.Mesh(chevGeo, m);
      c.position.copy(p);
      c.rotation.y = -a;
      c.scale.setScalar(1.4);
      this.group.add(c);
    }
    this.animated.push((t) => chevMats.forEach((m, i) => (m.opacity = 0.2 + 0.8 * Math.pow(Math.max(0, Math.sin(t * 4 - i * 0.5)), 4))));
    for (const p of this.scatter(8, 15, this.walkRadius - 4)) this.emitters.push({ pos: p.setY(p.y + 1), kind: 'spark', rate: 1.5 });
  }

  private decorShatter(): void {
    const rock = surfaced(new THREE.MeshStandardMaterial({ color: 0x6a7080, roughness: 0.9, flatShading: true }), 'rock');
    const pale = new THREE.MeshStandardMaterial({ color: 0xc8d0e0, roughness: 0.4, metalness: 0.3 });
    // Floating rock chunks that tremble with resonance.
    const geo = new THREE.DodecahedronGeometry(1, 0);
    for (let i = 0; i < 30; i++) {
      const m = new THREE.Mesh(model(`rock${i % 3}`) ?? geo, rock);
      const s = 0.8 + this.rand() * 2.8;
      m.scale.set(s, s * 0.8, s * 1.1);
      m.castShadow = true;
      const p = this.randomPoint(10, this.rand);
      const h = 4 + this.rand() * 14;
      this.group.add(m);
      const ph = this.rand() * 10;
      this.animated.push((t) => {
        const buzz = Math.sin(t * 0.6 + ph) > 0.7 ? 0.12 : 0.02;
        m.position.set(p.x + Math.sin(t * 47 + i) * buzz, p.y + h + Math.sin(t * 0.5 + ph) * 1.2, p.z + Math.cos(t * 53 + i) * buzz);
        m.rotation.y = t * 0.05 + i;
      });
    }
    // Tuning-fork monoliths emitting rings of sound.
    for (const p of this.scatter(6, 20, this.walkRadius - 10, 14)) {
      this.obstacles.add(p.x, p.z, 2.4);
      const g = new THREE.Group();
      g.position.copy(p).setY(p.y - 0.3);
      g.rotation.y = this.rand() * Math.PI;
      const fork = model('tuning_fork');
      if (fork) g.add(new THREE.Mesh(fork, pale));
      else {
        const stem = new THREE.Mesh(new THREE.BoxGeometry(1.2, 4, 1.2), pale);
        stem.position.y = 2;
        g.add(stem);
        const bridge = new THREE.Mesh(new THREE.BoxGeometry(4.4, 1, 1.2), pale);
        bridge.position.y = 4.5;
        g.add(bridge);
        for (const s of [-1, 1]) {
          const prong = new THREE.Mesh(new THREE.BoxGeometry(0.9, 9, 1), pale);
          prong.position.set(1.75 * s, 9.5, 0);
          g.add(prong);
        }
      }
      const core = new THREE.Mesh(new THREE.SphereGeometry(0.6, 12, 8), glowMat(0xdfe8ff, 4));
      core.position.y = 9;
      g.add(core);
      g.traverse((o) => (o.castShadow = true));
      this.group.add(g);
      const rings = [0, 1, 2].map(() => {
        const r = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 48).rotateX(-Math.PI / 2), glowMat(0xdfe8ff, 2.5, 0.8));
        r.position.copy(p).setY(p.y + 0.3);
        this.group.add(r);
        return r;
      });
      const ph = this.rand() * 3;
      this.animated.push((t) => {
        rings.forEach((r, i) => {
          const k = (t * 0.35 + ph + i / 3) % 1;
          r.scale.setScalar(1 + k * 22);
          (r.material as THREE.MeshBasicMaterial).opacity = (1 - k) * 0.7;
        });
        core.scale.setScalar(1 + Math.sin(t * 30) * 0.1);
      });
    }
    // Glowing fissures across the ground.
    const crackMs: THREE.Matrix4[] = [];
    for (let i = 0; i < 14; i++) {
      let p = this.randomPoint(12, this.rand);
      let a = this.rand() * Math.PI * 2;
      for (let k = 0; k < 9; k++) {
        a += (this.rand() - 0.5) * 1.2;
        const len = 1.5 + this.rand() * 2;
        const q = p.clone().add(new THREE.Vector3(Math.cos(a) * len, 0, Math.sin(a) * len));
        if (!this.contains(q.x, q.z, 4)) break;
        q.y = this.height(q.x, q.z);
        const mid = p.clone().lerp(q, 0.5);
        crackMs.push(new THREE.Matrix4().compose(mid.setY(mid.y + 0.06), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -a), new THREE.Vector3(len, 0.08, 0.25)));
        p = q;
      }
    }
    const crackMat = glowMat(0xb0c8ff, 2.5);
    this.instanced(new THREE.BoxGeometry(1, 1, 1), crackMat, crackMs, false);
    this.animated.push((t) => crackMat.color.setRGB(0.69, 0.78, 1).multiplyScalar(1.8 + Math.sin(t * 1.3) * 0.8));
    this.crystals(16, 0xbfd0ff, 18, 1.1);
  }

  private decorWild(): void {
    const leaf = new THREE.MeshStandardMaterial({ color: 0x3e8a3a, roughness: 0.85, flatShading: true });
    const bark = surfaced(new THREE.MeshStandardMaterial({ color: 0x4a3424, roughness: 0.95 }), 'bark');
    this.trees(95, leaf, bark, 15);
    // The great spirit tree on the far side of the vale.
    const R = this.radius;
    const at = this.local(R * 0.35, R * 0.4);
    at.y = this.height(at.x, at.z) - 1;
    const tree = new THREE.Group();
    tree.position.copy(at);
    const crownMat = new THREE.MeshStandardMaterial({ color: 0x2e7a4a, emissive: 0x4dff7a, emissiveIntensity: 0.35, roughness: 0.7, flatShading: true });
    const trunk0 = model('spirit_trunk');
    const crown0 = model('spirit_crown');
    if (trunk0 && crown0) tree.add(new THREE.Mesh(trunk0, bark), new THREE.Mesh(crown0, crownMat));
    else {
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 4, 26, 10), bark);
      trunk.position.y = 13;
      tree.add(trunk);
      for (const [x, y, z, s] of [[0, 30, 0, 11], [7, 26, 3, 7], [-7, 27, -2, 7.5], [2, 33, -6, 6], [-3, 25, 7, 6]]) {
        const c = new THREE.Mesh(new THREE.IcosahedronGeometry(s, 0), crownMat);
        c.position.set(x, y, z);
        tree.add(c);
      }
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const root = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 1.4, 9, 6), bark);
        root.position.set(Math.cos(a) * 4, 2, Math.sin(a) * 4);
        root.rotation.set(Math.sin(a) * 0.9, 0, -Math.cos(a) * 0.9);
        tree.add(root);
      }
    }
    tree.traverse((o) => (o.castShadow = true));
    this.group.add(tree);
    this.obstacles.add(at.x, at.z, 4.6);
    const glowLight = new THREE.PointLight(0x4dff7a, 150, 60, 2);
    glowLight.position.copy(at).setY(at.y + 22);
    this.addLight(glowLight);
    this.emitters.push({ pos: at.clone().setY(at.y + 24), kind: 'mote', rate: 10 });
    // Totems with glowing eyes.
    const wood = surfaced(new THREE.MeshStandardMaterial({ color: 0x6a4a30, roughness: 0.8, flatShading: true }), 'planks');
    for (const p of this.scatter(9, 16, this.walkRadius - 6)) {
      this.obstacles.add(p.x, p.z, 0.8);
      const g = new THREE.Group();
      g.position.copy(p).setY(p.y - 0.2);
      g.rotation.y = this.rand() * Math.PI * 2;
      const tiers = 2 + Math.floor(this.rand() * 3);
      for (let k = 0; k < tiers; k++) {
        const b = new THREE.Mesh(model('totem') ?? new THREE.BoxGeometry(1.1, 1.3, 1.1).translate(0, 0.65, 0), wood);
        b.position.y = k * 1.35;
        g.add(b);
        for (const s of [-1, 1]) {
          const eye = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.12, 0.05), glowMat(0x4dff7a, 4));
          eye.position.set(0.25 * s, 0.85 + k * 1.35, 0.56);
          g.add(eye);
        }
      }
      g.traverse((o) => (o.castShadow = true));
      this.group.add(g);
    }
    // Glowing mushroom clusters.
    const capGeo = model('mushroom_cap') ?? new THREE.SphereGeometry(1, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2);
    const capMs: THREE.Matrix4[] = [];
    const stemMs: THREE.Matrix4[] = [];
    for (const c of this.scatter(16, 12, this.walkRadius - 4)) {
      for (let i = 0; i < 4; i++) {
        const p = c.clone().add(new THREE.Vector3((this.rand() - 0.5) * 3, 0, (this.rand() - 0.5) * 3));
        p.y = this.height(p.x, p.z);
        const s = 0.3 + this.rand() * 0.6;
        stemMs.push(this.mtx(p.clone(), new THREE.Vector3(s * 0.3, s * 1.6, s * 0.3)));
        capMs.push(this.mtx(p.clone().setY(p.y + s * 1.5), new THREE.Vector3(s, s * 0.6, s), 0));
      }
    }
    this.instanced(new THREE.CylinderGeometry(1, 1, 1, 6).translate(0, 0.5, 0), new THREE.MeshStandardMaterial({ color: 0xd8e8d0 }), stemMs);
    this.instanced(capGeo, new THREE.MeshStandardMaterial({ color: 0x1a4a3a, emissive: 0x39ffb0, emissiveIntensity: 1.4 }), capMs, false);
    for (const p of this.scatter(6, 20, this.walkRadius - 10)) this.emitters.push({ pos: p.setY(p.y + 1.5), kind: 'mote', rate: 3 });
  }

  /** A sphere around the realm and its tallest landmarks (for view culling). */
  get bounds(): THREE.Sphere {
    return (this._bounds ??= new THREE.Sphere(this.center.clone(), this.radius * 1.35));
  }
  private _bounds: THREE.Sphere | null = null;

  private distant = false;

  /**
   * Realm lights stay on however far away the camera is. Three.js builds the number of lights into
   * every lit shader, so hiding one makes it rebuild them all: a freeze of several seconds.
   */
  private addLight(light: THREE.PointLight): void {
    light.userData['far'] = true;
    this.group.add(light);
  }

  /** From far away only the ground, the border and the shrine's beam are worth drawing. */
  setDistance(d: number): void {
    const far = d > (this.distant ? 1350 : 1500);
    if (far === this.distant) return;
    this.distant = far;
    for (const o of this.group.children) if (!o.userData['far']) o.visible = !far;
  }

  /** Animate the realm; moving scenery is skipped while the realm is out of view (`seen` false). */
  update(t: number, dt: number, seen = true): void {
    this.gridUniforms.uTime.value = t;
    this.structures.update(dt);
    if (!seen) return;
    for (const a of this.animated) a(t, dt);
  }
}

function windowTexture(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 64;
  cv.height = 128;
  const g = cv.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, 64, 128);
  for (let y = 4; y < 128; y += 10) {
    for (let x = 4; x < 64; x += 10) {
      if (Math.random() < 0.55) {
        const c = Math.random() < 0.8 ? '#7fdfff' : '#ffd27a';
        g.fillStyle = c;
        g.globalAlpha = 0.4 + Math.random() * 0.6;
        g.fillRect(x, y, 6, 5);
      }
    }
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

let runeTex: THREE.CanvasTexture | null = null;
export function runeTexture(): THREE.CanvasTexture {
  if (runeTex) return runeTex;
  const s = 512;
  const cv = document.createElement('canvas');
  cv.width = cv.height = s;
  const g = cv.getContext('2d')!;
  g.translate(s / 2, s / 2);
  g.strokeStyle = g.fillStyle = '#ffffff';
  g.lineWidth = 6;
  for (const r of [240, 222, 150, 90]) {
    g.beginPath();
    g.arc(0, 0, r, 0, Math.PI * 2);
    g.stroke();
  }
  g.lineWidth = 4;
  for (const off of [0, Math.PI]) {
    g.beginPath();
    for (let i = 0; i <= 3; i++) {
      const a = off + (i / 3) * Math.PI * 2 - Math.PI / 2;
      if (i === 0) g.moveTo(Math.cos(a) * 222, Math.sin(a) * 222);
      else g.lineTo(Math.cos(a) * 222, Math.sin(a) * 222);
    }
    g.stroke();
  }
  g.font = 'bold 26px serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const glyphs = 'ᚠᚢᚦᚨᚱᚲᚷᚹᚺᚾᛁᛃᛇᛈᛉᛊᛏᛒᛖᛗᛚᛜᛞᛟ';
  for (let i = 0; i < 24; i++) {
    g.save();
    g.rotate((i / 24) * Math.PI * 2);
    g.fillText(glyphs[i], 0, -186);
    g.restore();
  }
  runeTex = new THREE.CanvasTexture(cv);
  runeTex.colorSpace = THREE.SRGBColorSpace;
  return runeTex;
}
