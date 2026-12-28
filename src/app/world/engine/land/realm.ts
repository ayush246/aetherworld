import { createNoise2D, type NoiseFunction2D } from 'simplex-noise';
import * as THREE from 'three';
import { buildBazaar, buildBoulders, buildCastle, buildRuins, buildVillage, type Home, type Kit, PLAN, type Site, type Spot, type SpotKind } from './architecture';
import { glowMat } from '../drawing/effects';
import { grassField } from './foliage';
import { disc, drape, Ground, levelled, type Pad, terrace } from './ground';
import { seeded, smooth } from '../maths';
import { fuse } from '../drawing/fuse';
import { model } from '../drawing/models';
import { footprints } from './footprints';
import { Obstacles } from './obstacles';
import { Reach } from './pathfind';
import { FAR_BELOW, roofAt, SEA_LEVEL, SKIRT, skirtRise } from './place';
import { instanced, scatter, SCENERY } from './scenery';
import { SCENERY_APART } from './scenery-apart';
import { Structures } from './structures';
import { surfaced } from '../drawing/surfaces';
import { texturedGround } from './terrain';
import { texturesReady } from '../drawing/textures';
import { type Keep, planVenues, type SavedVenue } from './venue-plan';
import { openVenues, Venue } from './venues';

export type Theme =
  | 'nexus' | 'ember' | 'mind' | 'arcane' | 'forge' | 'umbra'
  | 'citadel' | 'mirage' | 'circuit' | 'shatter' | 'wild'
  | 'abyss' | 'aerie' | 'under';

/** Where a realm lies that is not set into the land: on the sea bed, above the clouds, or under the ground. */
export type Place = 'sea' | 'sky' | 'cave';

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
  place?: Place;
  /** Who fights for a realm that has no discipline of its own: one wielder of each of these. */
  crafts?: readonly string[];
}

export interface Gate {
  pos: THREE.Vector3;
  dir: THREE.Vector3;
  dest: Realm;
  group: THREE.Group;
}


/** What walkers ask about where they can get to. */
export type Reachable = Pick<Reach, 'has' | 'nearest'>;

/** One realm: a round country with its own terrain, theme, landmarks and gates, set into the wider land (land.ts). */
export class Realm {
  /** The open country between the realms (wilds.ts), where nobody lives. */
  readonly isWilds: boolean = false;
  readonly center: THREE.Vector3;
  readonly radius: number;
  readonly walkRadius: number;
  readonly group = new THREE.Group();
  readonly gates: Gate[] = [];
  /** What of it stands elsewhere: the rocks round the way down to a realm under the ground. */
  outworks: THREE.Group | null = null;
  readonly pois: THREE.Vector3[] = [];
  shrine: THREE.Vector3;
  plaza: THREE.Vector3;
  training: THREE.Vector3;
  private readonly noise: NoiseFunction2D;
  readonly rand: () => number;
  private readonly pads: Pad[] = [];
  /** The ground as drawn, once it is known what stands where. */
  private field: Ground | null = null;
  readonly animated: ((t: number, dt: number) => void)[] = [];
  private gridUniforms: { uTime: { value: number } } = { uTime: { value: 0 } };
  /** Solid scenery walkers steer around. */
  readonly obstacles = new Obstacles();
  /** Solid things that are added once the realm is laid out, so as not to change how it is. */
  readonly props: { x: number; z: number; r: number }[] = [];
  /** Villages and castles on this realm. */
  readonly sites: Site[] = [];
  /** Markets, shops, taverns, theatres, arenas (venue-plan.ts). */
  readonly venues: Venue[] = [];
  /** Raised floors people can stand on: stages, tiers of seats. Height above sea level, or null beside them. */
  readonly decks: { x: number; z: number; r: number; top: (x: number, z: number) => number | null }[] = [];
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
    // For leaving it out of the picture as a whole (flock.ts).
    this.group.userData['bounds'] = this.bounds;
    this.walkRadius = def.radius - 6;
    this.noise = createNoise2D(seeded(def.seed));
    this.rand = seeded(def.seed * 7 + 3);
    const R = this.radius;
    this.shrine = this.local(0, 0);
    this.plaza = this.local(0, 0);
    this.training = this.local(-R * 0.42, R * 0.28);
    const hub = def.id === 'nexus';
    this.pads.push({ x: 0, z: 0, inner: hub ? 42 : 9.5, outer: hub ? 62 : 18, h: hub ? 0 : this.base(0, 0) });
    this.pads.push({ x: -R * 0.42, z: R * 0.28, inner: 10, outer: 18, h: this.base(-R * 0.42, R * 0.28) });
    this.shrine.y = this.height(this.shrine.x, this.shrine.z);
    this.plaza.y = this.shrine.y;
    this.training.y = this.height(this.training.x, this.training.z);
  }

  local(x: number, z: number): THREE.Vector3 {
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
        h = terrace(this.fbm(lx * 0.015, lz * 0.015) * 3) * 2.2;
        break;
      case 'umbra':
        h = this.fbm(lx * 0.022, lz * 0.022) * 5 - Math.pow(Math.max(0, this.noise(lx * 0.03 + 9, lz * 0.03)), 2) * 9;
        break;
      case 'citadel':
        // A raised central mesa in stepped terraces.
        h = terrace((this.fbm(lx * 0.02, lz * 0.02) * 2 + smooth(R * 0.75, R * 0.35, r) * 4) * 1.2) * 1.6;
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
      case 'abyss':
        // Ripples of sand between reefs.
        h = this.fbm(lx * 0.017, lz * 0.017) * 6 + Math.sin(lx * 0.09 + lz * 0.05 + this.noise(lx * 0.02, lz * 0.02) * 3) * 0.5;
        break;
      case 'aerie':
        h = this.fbm(lx * 0.016, lz * 0.016) * 5 + smooth(R * 0.6, 0, r) * 3;
        break;
      case 'under':
        h = this.fbm(lx * 0.02, lz * 0.02) * 4 + Math.pow(1 - Math.abs(this.noise(lx * 0.016, lz * 0.016)), 5) * 5;
        break;
    }
    // The land falls away at the edge; a cavern's floor climbs to its walls.
    h -= smooth(R * 0.82, R, r) * (this.def.place === 'cave' ? -4 : 3);
    return h;
  }

  /** Ground height beyond this realm's edge, once the land around it exists. */
  outside: ((x: number, z: number) => number) | null = null;

  /** World-space ground height at (x, z): the realm's own ground, or the open land beyond its edge. */
  height(x: number, z: number): number {
    if (this.outside && (x - this.center.x) ** 2 + (z - this.center.z) ** 2 > this.radius * this.radius) return this.outside(x, z);
    return this.ground(x, z);
  }

  /** Whether something at height `y` over (or under) this realm's ground is in it, and not above the sea or below the clouds. */
  holds(y: number): boolean {
    switch (this.def.place) {
      case 'sea': case 'cave': return y < SEA_LEVEL;
      case 'sky': return y > this.center.y - FAR_BELOW;
      default: return Math.abs(y - this.center.y) < 160;
    }
  }

  /** The sea bed round a realm under the sea, or null beyond it. */
  bed(x: number, z: number): number | null {
    if (this.def.place !== 'sea') return null;
    const d = Math.hypot(x - this.center.x, z - this.center.z) - this.radius;
    return d > SKIRT ? null : this.ground(x, z) + skirtRise(Math.max(0, d), x, z);
  }

  /** The highest something may be here before it is in the rock (or, elsewhere, at all). */
  roof(x: number, z: number): number {
    return this.def.place === 'cave' ? this.center.y + roofAt(this.radius, this.distToCenter(_at.set(x, 0, z))) : Infinity;
  }

  /** Out of sight altogether, as the bottom of the sea is from above it: none of it is drawn. */
  get away(): boolean {
    return this.group.userData['away'] === true;
  }
  set away(on: boolean) {
    this.group.userData['away'] = on;
  }

  /** Height of the realm's own ground (also defined just past its edge). */
  ground(x: number, z: number): number {
    const lx = x - this.center.x;
    const lz = z - this.center.z;
    return this.center.y + (this.field ? this.field.at(lx, lz) : levelled(this.base(lx, lz), lx, lz, this.pads));
  }

  /** What somebody at (x, z) stands on: the ground, or a floor raised above it. */
  footing(x: number, z: number): number {
    const y = this.height(x, z);
    for (const d of this.decks) {
      if ((x - d.x) ** 2 + (z - d.z) ** 2 > d.r * d.r) continue;
      const top = d.top(x, z);
      if (top !== null && top > y) return top;
    }
    return y;
  }

  /** Whether there are raised floors within a step of a point, so that heights change by jumps there. */
  stepped(x: number, z: number): boolean {
    return this.decks.some((d) => (x - d.x) ** 2 + (z - d.z) ** 2 < (d.r + 2) ** 2);
  }

  /** The lowest ground under a footprint `w` by `d`, so that what stands there never hangs over a slope. */
  low(x: number, z: number, w: number, d: number, yaw = 0): number {
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    let y = this.height(x, z);
    for (const [i, j] of [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]]) {
      const lx = (i * w) / 2;
      const lz = (j * d) / 2;
      y = Math.min(y, this.height(x + lx * c + lz * s, z - lx * s + lz * c));
    }
    return y;
  }

  /** How far it is from a point to the nearest solid thing, up to `most`. */
  room(x: number, z: number, most: number): number {
    let d = most;
    for (const s of this.obstacles.near(x, z, most)) d = Math.min(d, Math.hypot(s.x - x, s.z - z) - s.r);
    return Math.max(0, d);
  }

  /** The venue whose grounds a point is on. */
  venueAt(x: number, z: number, margin = 0): Venue | null {
    return this.venues.find((v) => (v.x - x) ** 2 + (v.z - z) ** 2 < (v.r + margin) ** 2) ?? null;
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
        this.pads.push({ x: lx, z: lz, inner: w.kind === 'castle' ? 24 : 16.5, outer: w.kind === 'castle' ? 42 : 30, h });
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
      instanced: (geo, mat, ms, shadow = true) => instanced(this, geo, mat, ms, shadow),
      building: (pos, r, parts, home) => void this.structures.add(pos, r, parts, home),
      solid: (x, z, r) => this.obstacles.add(x, z, r),
      lay: (p, inner, outer, mat, lift) => this.lay(p, inner, outer, mat, lift),
      free: (x, z, r) => this.contains(x, z, r + 1) && !this.obstacles.blocked(x, z, r, 0.3),
      place: (minR, maxR, clearance) => {
        for (let i = 0; i < 40; i++) {
          const p = scatter(this, 1, minR, Math.min(maxR, this.walkRadius - clearance - 2), clearance + 2)[0];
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
    this.pads.push({ x: lx, z: lz, inner: 7.5, outer: 15, h: this.base(lx, lz) });
    const pos = this.local(lx, lz);
    pos.y = this.height(pos.x, pos.z);
    this.gates.push({ pos, dir, dest, group: new THREE.Group() });
  }

  /**
   * A gate opened when everything else already stands: on the most level free ground near the rim that
   * looks toward `dest`. `keep`: what else to keep clear of. False if there is no room for one.
   */
  addLateGate(dest: Realm, keep: readonly Keep[]): boolean {
    const dir = dest.center.clone().sub(this.center).setY(0).normalize();
    const toward = Math.atan2(dir.z, dir.x);
    let best: THREE.Vector3 | null = null;
    let least = Infinity;
    for (let i = 0; i <= 60; i++) {
      const off = (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.03;
      for (const back of [11, 14, 17, 20, 24]) {
        const x = this.center.x + Math.cos(toward + off) * (this.radius - back);
        const z = this.center.z + Math.sin(toward + off) * (this.radius - back);
        if (this.obstacles.blocked(x, z, 5.4) || this.paved(x, z, 5) || !this.reach.has(x, z)) continue;
        if (this.gates.some((g) => Math.hypot(g.pos.x - x, g.pos.z - z) < 17) || keep.some((k) => Math.hypot(k.x - x, k.z - z) < k.r + 6)) continue;
        if (this.sites.some((s) => Math.hypot(s.x - x, s.z - z) < s.r + 7) || Math.hypot(this.training.x - x, this.training.z - z) < 18) continue;
        let lo = Infinity;
        let hi = -Infinity;
        for (let k = 0; k < 12; k++) {
          const h = this.height(x + Math.cos(k * 0.5236) * 4.6, z + Math.sin(k * 0.5236) * 4.6);
          lo = Math.min(lo, h);
          hi = Math.max(hi, h);
        }
        const cost = hi - lo + Math.abs(off) * 2 + Math.abs(back - 14) * 0.02;
        if (cost >= least) continue;
        least = cost;
        best = new THREE.Vector3(x, this.height(x, z), z);
      }
    }
    if (!best) return false;
    const gate: Gate = { pos: best, dir, dest, group: new THREE.Group() };
    this.gates.push(gate);
    this.buildGate(gate);
    gate.group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) this.fixtures.push(o as THREE.Mesh);
    });
    this.reached = null;
    return true;
  }

  private reached: Reach | null = null;
  /** Where people can walk to. Asked for only once everything solid is in place. */
  get reach(): Reachable {
    return (this.reached ??= new Reach(this.obstacles, this.center.x, this.center.z, this.walkRadius - 2, 0.45));
  }

  /** A door that opens into a walled-in pocket is moved to the nearest ground people can get to; one with none near is no use. */
  openDoors(): void {
    for (let i = this.homes.length - 1; i >= 0; i--) {
      const { door } = this.homes[i];
      const free = (x: number, z: number) => !this.obstacles.blocked(x, z, 0.46) && this.reach.has(x, z);
      if (free(door.x, door.z)) continue;
      // Just beside whatever stands on the doorstep, if there is room there.
      let p: { x: number; z: number } | null = null;
      for (let k = 0; k < 96 && !p; k++) {
        const a = k * (Math.PI / 6);
        const d = 0.3 * (1 + Math.floor(k / 12));
        if (free(door.x + Math.cos(a) * d, door.z + Math.sin(a) * d)) p = { x: door.x + Math.cos(a) * d, z: door.z + Math.sin(a) * d };
      }
      p ??= this.reach.nearest(door.x, door.z);
      if (p) door.set(p.x, this.height(p.x, p.z), p.z);
      else this.homes.splice(i, 1);
    }
  }

  gateTo(dest: Realm): Gate | undefined {
    return this.gates.find((g) => g.dest === dest);
  }

  // ------------------------------------------------------------ building

  /** `keep`: places something from a saved universe already stands, for the venues to keep clear of. */
  build(scene: THREE.Scene, keep: readonly Keep[] = [], saved?: readonly SavedVenue[]): void {
    this.planSites();
    for (const s of planVenues(this, keep, (x, z) => levelled(this.base(x, z), x, z, this.pads), saved)) this.venues.push(new Venue(this, s));
    for (const v of this.venues) this.pads.push({ x: v.x - this.center.x, z: v.z - this.center.z, inner: v.r + 0.5, outer: v.r + 12, h: v.y - this.center.y });
    this.field = new Ground(this.radius, (x, z) => levelled(this.base(x, z), x, z, this.pads));
    for (const g of this.gates) g.pos.y = this.height(g.pos.x, g.pos.z);
    this.shrine.y = this.height(this.shrine.x, this.shrine.z);
    this.plaza.y = this.shrine.y;
    this.training.y = this.height(this.training.x, this.training.z);
    scene.add(this.group);
    this.buildGround();
    for (const g of this.gates) this.buildGate(g);
    (SCENERY[this.def.id] ?? SCENERY_APART[this.def.id])!(this);
    this.buildSettlements();
    if (this.def.id !== 'nexus') this.buildShrine();
    for (let i = 0; i < 14; i++) this.pois.push(this.randomPoint(14, this.rand));
    // Village squares are where people like to gather.
    for (const s of this.sites) if (s.kind === 'village') this.pois.push(new THREE.Vector3(s.x + 3, s.y, s.z + 3), new THREE.Vector3(s.x - 3, s.y, s.z - 3));
    // Points of interest that ended up inside something are no use to walk to.
    for (let i = this.pois.length - 1; i >= 0; i--) if (this.obstacles.blocked(this.pois[i].x, this.pois[i].z, 0.5)) this.pois.splice(i, 1);
    this.group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) this.fixtures.push(o as THREE.Mesh);
    });
  }

  /**
   * Nothing wild is left standing where the venues go. The realm is laid out first and cleared
   * afterwards, so that everything else is where it always was.
   */
  openVenues(): void {
    const box = new THREE.Box3();
    const size = new THREE.Vector3();
    for (const o of [...this.group.children]) {
      if ((o as THREE.InstancedMesh).isInstancedMesh || o.userData['far'] || this.gates.some((g) => g.group === o)) continue;
      box.setFromObject(o).getSize(size);
      const r = Math.max(size.x, size.z) / 2;
      if (r > 14 || box.isEmpty()) continue;
      const c = box.getCenter(new THREE.Vector3());
      if (this.gives(c.x, c.z, r)) this.group.remove(o);
    }
    const taken = (p: { x: number; z: number }) => this.venueAt(p.x, p.z, 1) !== null || this.cleared.some((c) => Math.hypot(c.x - p.x, c.z - p.z) < c.r * 0.7);
    const sift = <T>(list: T[], at: (t: T) => { x: number; z: number }) => {
      for (let i = list.length - 1; i >= 0; i--) if (taken(at(list[i]))) list.splice(i, 1);
    };
    sift(this.emitters, (e) => e.pos);
    sift(this.pois, (p) => p);
    sift(this.homes, (h) => h.inside);
    this.obstacles.clear((s) => this.venueAt(s.x, s.z, 0.3 + s.r * 0.5) !== null || this.cleared.some((c) => Math.hypot(c.x - s.x, c.z - s.z) < Math.max(0.3, c.r * 0.7)));
    for (const p of this.props) if (!this.venueAt(p.x, p.z, p.r)) this.obstacles.add(p.x, p.z, p.r);
    this.opened = true;
    const before = new Set(this.group.children);
    openVenues(this, this.kit());
    for (const v of this.venues) this.pois.push(v.door.clone(), v.door.clone().add(new THREE.Vector3(2, 0, 1)));
    for (const o of this.group.children) if (!before.has(o)) o.traverse((m) => (m as THREE.Mesh).isMesh && this.fixtures.push(m as THREE.Mesh));
    this.buildGrass();
  }

  /** The venues have been built: what is added now is meant to be where it is. */
  opened = false;
  /** What was taken away to make room for them. */
  private readonly cleared: Keep[] = [];

  /** Whether something `r` across has to go, as it would reach into a venue. */
  gives(x: number, z: number, r: number): boolean {
    if (!this.venueAt(x, z, Math.min(r, 9) * 0.85)) return false;
    this.cleared.push({ x, z, r: Math.min(r, 9) });
    return true;
  }

  /** The middles of the paths that lead to the venues. */
  readonly paths: { x: number; z: number }[] = [];

  /** Whether a point is on a path or a venue's grounds, or within `margin` of them: not a place to build. */
  paved(x: number, z: number, margin = 0): boolean {
    return this.venueAt(x, z, margin) !== null || this.paths.some((p) => (p.x - x) ** 2 + (p.z - z) ** 2 < (1.3 + margin) ** 2);
  }

  private readonly fixtures: THREE.Mesh[] = [];

  /** Join the ornaments that never move into fewer draws. Once, before the first picture. */
  settle(): void {
    const here = (o: THREE.Object3D | null): boolean => !!o && (o === this.group || here(o.parent));
    fuse(this.group, this.fixtures.splice(0).filter(here), (t) => {
      for (const a of this.animated) a(t, 0);
    });
  }

  /**
   * Make solid what stands here and isn't yet (footprints.ts), and what has `grown` here. Once everything is in its place; the
   * places people go to stay open, and whatever would cut somebody off from where they go is left out.
   */
  firm(grown: readonly { x: number; z: number; r: number }[]): void {
    const venues = this.venues.flatMap((v) => [v.door, ...[...v.seats, ...v.marks, ...v.posts, ...v.counters].map((s) => s.pos), ...[...v.seats, ...v.marks].flatMap((s) => s.via)]);
    const keep = [this.shrine, this.plaza, this.training, ...this.homes.flatMap((h) => [h.door, h.inside]), ...this.spots.map((s) => s.pos), ...this.gates.map((g) => g.pos), ...venues];
    // What goes about is told by looking twice. (What turns on the spot is as solid as the rest.)
    const places = [1.3, 8.9].map((t) => {
      for (const a of this.animated) a(t, 0);
      this.group.updateWorldMatrix(true, true);
      const at = new Map<THREE.Object3D, string>();
      this.group.traverse((o) => at.set(o, o.matrixWorld.elements.slice(12, 15).map((x) => x.toFixed(2)).join()));
      return at;
    });
    const found = footprints(
      this.group,
      { footing: (x, z) => this.footing(x, z), within: (x, z) => (x - this.center.x) ** 2 + (z - this.center.z) ** 2 < this.radius ** 2, keep },
      this.obstacles,
      (o) => places[0].get(o) === places[1].get(o),
    );
    found.push(...grown);
    const open = keep.filter((p) => this.reach.has(p.x, p.z));
    for (const s of found) this.obstacles.add(s.x, s.z, s.r);
    const mine = new Set(found.map((s) => `${s.x} ${s.z} ${s.r}`));
    for (const near of [2.5, 5, 9]) {
      this.reached = null;
      const cut = open.filter((p) => !this.reach.has(p.x, p.z));
      if (!cut.length) break;
      this.obstacles.clear((s) => mine.has(`${s.x} ${s.z} ${s.r}`) && cut.some((p) => (p.x - s.x) ** 2 + (p.z - s.z) ** 2 < near * near));
    }
    this.reached = null;
  }

  /** Swaying meadows in the realms that grow things. Own random stream: the layout above is unchanged. */
  private buildGrass(): void {
    const k = MEADOWS[this.def.id];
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
      if (!this.grows(p.x, p.z)) return null;
      p.y = this.height(p.x, p.z);
      return p;
    };
    const im = grassField(k[0], place, k[1], k[2], rand);
    if (im) this.group.add(im);
  }

  /** How tall the thick grass near the camera stands here (metres; 0: none), and its colour. */
  grassAt(x: number, z: number, color: THREE.Color): number {
    const k = MEADOWS[this.def.id];
    if (!k || !this.grows(x, z)) return 0;
    const tone = this.noise(x * 0.07, z * 0.07) * 0.5 + 0.5;
    color.set(k[1]).lerp(_grass.set(k[2]), 0.15 + tone * 0.5);
    // Uneven, with bare spots.
    const h = this.fbm(x * 0.09 + 20, z * 0.09);
    return h < -0.3 ? 0 : k[3] * (0.75 + h * 0.8);
  }

  /** Whether grass grows here: not on squares, in houses or on a bare patch. */
  private grows(x: number, z: number): boolean {
    if (Math.hypot(x - this.center.x, z - this.center.z) < 9) return false;
    if (Math.hypot(x - this.training.x, z - this.training.z) < 8 || Math.hypot(x - this.plaza.x, z - this.plaza.z) < 10) return false;
    if (this.sites.some((s) => Math.hypot(s.x - x, s.z - z) < s.r * 0.75) || this.paved(x, z, -0.4)) return false;
    // Patchy: thin out where a slow noise says so.
    return this.fbm(x * 0.03, z * 0.03) > -0.05 && !this.obstacles.blocked(x, z, 0.3);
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
      case 'abyss': return { low: c(0x4a6a6a), high: c(0xa89a78), accent: c(0x2a8a80), rock: c(0x2a3c44) };
      case 'aerie': return { low: c(0x6a8a5a), high: c(0xb0a878), accent: c(0xd89a8a), rock: c(0x8a7a78) };
      case 'under': return { low: c(0x2a2a38), high: c(0x4a4658), accent: c(0x2a6a5a), rock: c(0x1c1a26) };
    }
  }

  /** The ground's shape, for the land outside to be joined to. */
  soil!: THREE.BufferGeometry;
  /** What the ground is drawn with. */
  earth!: THREE.MeshStandardMaterial;

  /** Lay a disc or ring over the ground at a point. */
  lay(p: { x: number; z: number }, inner: number, outer: number, mat: THREE.Material, lift = 0.05): THREE.Mesh {
    mat.polygonOffset = true;
    mat.polygonOffsetFactor = -2;
    mat.polygonOffsetUnits = -4;
    const m = new THREE.Mesh(drape(disc(inner, outer), p.x, p.z, (x, z) => this.height(x, z), lift), mat);
    m.position.set(p.x, this.height(p.x, p.z), p.z);
    m.userData['drape'] = true;
    m.receiveShadow = true;
    this.group.add(m);
    return m;
  }

  private buildGround(): void {
    const textured = texturesReady();
    const R = this.radius;
    const pal = this.palette();
    const geo = this.field!.mesh((x, y, z, c) => {
      const n = this.noise(x * 0.06, z * 0.06) * 0.5 + 0.5;
      c.copy(pal.low).lerp(pal.high, THREE.MathUtils.clamp(y / 10 + 0.5, 0, 1) * 0.7 + n * 0.3);
      const m = this.noise(x * 0.015 + 40, z * 0.015);
      if (m > 0.35) c.lerp(pal.accent, smooth(0.35, 0.75, m) * 0.7);
    });
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.05, flatShading: true });
    const gridColor = new THREE.Color(this.def.color).multiplyScalar(1.4);
    const uniforms = this.gridUniforms;
    // The glowing grid over the land: faint, but for the waves that run out from the middle. With textures, the terrain shader already declares vWPos.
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
          this.def.place && this.def.place !== 'sky' ? WEB[this.def.place] : `#include <emissivemap_fragment>
          vec2 gc = vWPos.xz / 5.0;
          vec2 gg = abs(fract(gc - 0.5) - 0.5) / fwidth(gc);
          float gline = 1.0 - min(min(gg.x, gg.y), 1.0);
          float dist = length(vWPos.xz - uCenter);
          float pulse = 0.5 + 0.5 * sin(uTime * 1.6 - dist * 0.09);
          float fadeDist = smoothstep(150.0, 25.0, length(vWPos - cameraPosition));
          totalEmissiveRadiance += uGridColor * gline * (0.022 + 0.2 * pow(pulse, 8.0)) * fadeDist;`,
        );
    };
    if (!(textured && texturedGround(mat, this.def.id, (s) => grid(s, false)))) {
      mat.onBeforeCompile = (s) => grid(s, true);
    }
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(this.center);
    mesh.receiveShadow = true;
    mesh.userData['far'] = mesh.userData['ground'] = true;
    this.soil = geo;
    this.earth = mat;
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
    // Up to the clouds, the surface of the sea or the roof of the cavern.
    const tall = this.def.place === 'sea' ? SEA_LEVEL - this.shrine.y - 10 : this.def.place === 'cave' ? roofAt(this.radius, 0) - 14 : 400;
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, tall, 10, 1, true), glowMat(this.def.color, 1.4, 0.3));
    beam.position.y = 10 + tall / 2;
    g.add(beam);
    g.userData['far'] = true;
    this.group.add(g);
    this.animated.push((t) => {
      sigil.rotation.y = t * 0.8;
      r1.rotation.x = t * 1.1;
      r2.rotation.z = t * 0.7;
    });
  }

  /** A sphere around the realm and its tallest landmarks (for view culling). */
  get bounds(): THREE.Sphere {
    return (this._bounds ??= new THREE.Sphere(this.center.clone(), this.radius * (this.def.place === 'sea' ? 2.8 : this.def.place === 'cave' ? 1.9 : this.def.place ? 1.7 : 1.35)));
  }
  private _bounds: THREE.Sphere | null = null;

  private distant = false;

  /**
   * Realm lights stay on however far away the camera is. Three.js builds the number of lights into
   * every lit shader, so hiding one makes it rebuild them all: a freeze of several seconds.
   */
  addLight(light: THREE.PointLight): void {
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

/** Realms with grass: tufts in the thin meadow, colours, and how tall the thick grass stands. */
const MEADOWS: Record<string, [number, number, number, number]> = {
  wild: [9000, 0x2f6a2a, 0x8ad04a, 0.5],
  arcane: [5500, 0x2a5a7a, 0x7fd0e0, 0.42],
  citadel: [5500, 0x6a7a2a, 0xc8b84a, 0.38],
  mind: [3500, 0x8a3a8a, 0xff9ae8, 0.3],
  mirage: [2000, 0x7a6a3a, 0xc8b070, 0.26],
  abyss: [6000, 0x1a6a5a, 0x6ad8a8, 0.55],
  aerie: [6500, 0x7a9a5a, 0xf0dca0, 0.42],
  under: [3000, 0x1f5a50, 0x7affd0, 0.22],
};
const _grass = new THREE.Color();
const _at = new THREE.Vector3();

/** In place of the glowing grid: sunlight broken by the waves, on the sea bed, and veins that glow in the dark, under the ground. */
const WEB: Record<'sea' | 'cave', string> = {
  sea: `#include <emissivemap_fragment>
          vec2 wq = vWPos.xz * 0.16;
          for (int i = 0; i < 3; i++) wq += vec2(sin(wq.y * 1.6 + uTime * 0.55 + float(i)), cos(wq.x * 1.4 - uTime * 0.45)) * 0.55;
          float web = pow(1.0 - abs(sin(wq.x) * cos(wq.y)), 7.0);
          totalEmissiveRadiance += diffuseColor.rgb * uGridColor * web * 0.8 * smoothstep(170.0, 30.0, length(vWPos - cameraPosition));`,
  cave: `#include <emissivemap_fragment>
          vec2 wq = vWPos.xz * 0.075;
          for (int i = 0; i < 3; i++) wq += vec2(sin(wq.y * 1.9 + float(i) * 2.1), cos(wq.x * 1.7 + float(i))) * 0.6;
          float web = pow(1.0 - abs(sin(wq.x * 1.3)), 26.0);
          totalEmissiveRadiance += uGridColor * web * (0.1 + 0.14 * pow(0.5 + 0.5 * sin(uTime * 0.7 + wq.y * 2.0), 3.0)) * smoothstep(150.0, 25.0, length(vWPos - cameraPosition));`,
};
