/**
 * Society: how the peoples of each realm (and the Hollow) look after themselves.
 *
 * - Resources. Every realm grows food (fruit bushes), wood (trees), stone (rocks) and aether
 *   (crystals) in amounts that suit its land, so some realms are rich in what others lack.
 *   Gathered nodes shrink, trees fall to stumps, and all of it grows back slowly.
 * - Tribes. The residents of a realm are one tribe with a shared stockpile. Citizens gather and
 *   haul by what the tribe needs most (and by their trade), eat from the stockpile when hungry,
 *   and starve if it runs dry. A tribe spends its stores on watchtowers that shoot the Hollow,
 *   on better arms for its wielders, on rebuilding, and on welcoming newcomers.
 * - Works. Individuals make things of their own from the stores (works.ts).
 * - Groups. Tribes keep relations with one another (from old racial feuds and bonds, then from
 *   what happens): friends trade by caravan and send help against rifts and nests; rivals raid
 *   each other's stockpiles with warbands, and the raided tribe's wielders fight them off.
 * - Factions. Each tribe also belongs to whichever faction holds its realm (factions.ts). While
 *   two factions are at war their tribes send warbands to storm each other's realms, which
 *   change hands if the attackers can hold the stockpile.
 * - The Hollow hunt in packs: they muster at their rift, go for the weak and the isolated,
 *   pull back to heal when outmatched, drain stockpiles and crystals for essence, and with
 *   enough essence raise a nest that keeps spawning more of them until it is torn down.
 *
 * Every choice is a small utility calculation (needs against opportunities), re-made often,
 * so behaviour follows the state of the world rather than a script.
 */
import * as THREE from 'three';
import type { Ctx } from './ctx';
import type { Realm } from './realm';
import type { Person } from './people';
import type { Hollow } from './hollow';
import type { Actor } from './actor';
import type { Simulation } from './sim';
import { attitude, HOMELANDS, type RaceId } from './races';
import { prop, type PropPart } from './props';
import { glowMat } from './effects';
import { Works, type WorkSave } from './works';
import { Factions, nativeFaction, type FactionDef, type FactionsSave } from './factions';

export type Res = 'food' | 'wood' | 'stone' | 'aether';
export const RES: Res[] = ['food', 'wood', 'stone', 'aether'];
/** What a tribe likes to keep in store, and the most it can hold. */
const TARGET: Record<Res, number> = { food: 40, wood: 30, stone: 30, aether: 25 };
const CAP: Record<Res, number> = { food: 140, wood: 110, stone: 110, aether: 90 };
const RES_COLOR: Record<Res, number> = { food: 0xff7a5a, wood: 0x9a6a3a, stone: 0x9a9aa8, aether: 0x7ad8ff };

/** Seconds of sim time from fed to starving. */
export const HUNGER_CITIZEN = 480;
export const HUNGER_WIELDER = 720;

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
};
/** Essence a pack must gather to raise a nest. */
const NEST_ESSENCE = 20;
const NODE_MAX: Record<Res, number> = { food: 12, wood: 14, stone: 18, aether: 10 };
/** Units regrown per second (a picked-clean bush is back in about six minutes). */
const NODE_REGROW: Record<Res, number> = { food: 1 / 30, wood: 1 / 45, stone: 1 / 70, aether: 1 / 55 };

const TRIBE_NAMES: Record<string, string> = {
  nexus: 'Nexus Council', ember: 'Ember Clans', mind: 'Mindscape Circle', arcane: 'Starweave Kin', forge: 'Foundry Guild',
  umbra: 'Umbral Coven', citadel: 'Aegis Order', mirage: 'Mirage Caravan', circuit: 'Circuit Crews', shatter: 'Shatterpeak Holds', wild: 'Wildheart Packs',
};
export function tribeName(realmId: string): string {
  return TRIBE_NAMES[realmId] ?? realmId;
}
const TOWER_COLOR: Record<string, string> = {
  nexus: 'blue', ember: 'red', mind: 'blue', arcane: 'blue', forge: 'yellow', umbra: 'red', citadel: 'yellow', mirage: 'green', circuit: 'yellow', shatter: 'blue', wild: 'green',
};

const _v = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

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

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

// ------------------------------------------------------------------ resources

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

const bushGeo = new THREE.IcosahedronGeometry(0.9, 1).scale(1, 0.75, 1).translate(0, 0.55, 0);
const berryGeo = new THREE.IcosahedronGeometry(0.16, 0);
const crystalGeo = new THREE.OctahedronGeometry(0.45, 0).scale(0.7, 2.2, 0.7).translate(0, 0.9, 0);
for (const g of [bushGeo, berryGeo, crystalGeo]) g.userData['shared'] = true;

/** Berries sit on the bush at these offsets. */
const BERRIES = [
  [0.55, 0.75, 0.2], [-0.4, 0.9, 0.45], [0.1, 1.05, -0.5], [-0.6, 0.6, -0.3], [0.35, 0.55, 0.6],
];

class RealmNodes {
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
    const leaf = new THREE.MeshStandardMaterial({ color: new THREE.Color(0x3f7a3a).lerp(realm.groundColor(), 0.25), roughness: 0.9, flatShading: true });
    const berry = new THREE.MeshStandardMaterial({ color: 0xff5a4a, emissive: 0xff3a2a, emissiveIntensity: 0.35, roughness: 0.5 });
    this.layers['treeA'] = new NodeLayer(prop('tree_single_A'), n, g);
    this.layers['treeB'] = new NodeLayer(prop('tree_single_B'), n, g);
    this.layers['stumpA'] = new NodeLayer(prop('tree_single_A_cut'), n, g);
    this.layers['stumpB'] = new NodeLayer(prop('tree_single_B_cut'), n, g);
    this.layers['rockA'] = new NodeLayer(prop('rock_single_C'), n, g);
    this.layers['rockB'] = new NodeLayer(prop('rock_single_E'), n, g);
    this.layers['bush'] = new NodeLayer([{ geo: bushGeo, mat: leaf }], n, g);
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

// ------------------------------------------------------------------ tribes

export interface Carry {
  kind: Res;
  amount: number;
  /** The tribe the goods are going to (home, or a trading partner). */
  to: Tribe;
  /** For trade: what to bring back. */
  want?: Res;
}

export class Tower {
  progress = 0;
  cd = Math.random() * 2;
  readonly top: THREE.Vector3;
  private readonly obj: THREE.Group;

  constructor(readonly tribe: Tribe, readonly pos: THREE.Vector3, built: number) {
    this.progress = built;
    this.top = pos.clone().setY(pos.y + 8.6);
    this.obj = new THREE.Group();
    this.obj.position.copy(pos);
    for (const p of prop(`building_tower_A_${TOWER_COLOR[tribe.realm.def.id] ?? 'blue'}`)) {
      const m = new THREE.Mesh(p.geo, p.mat);
      m.castShadow = m.receiveShadow = true;
      this.obj.add(m);
    }
    tribe.realm.group.add(this.obj);
    tribe.realm.obstacles.add(pos.x, pos.z, 2.3);
    this.pose();
  }

  get built(): boolean {
    return this.progress >= 1;
  }

  pose(): void {
    const k = Math.min(1, this.progress);
    this.obj.scale.set(4, 4 * Math.max(0.06, k), 4);
  }

  update(ctx: Ctx, dt: number, society: Society): void {
    if (!this.built) return;
    this.cd -= dt;
    if (this.cd > 0) return;
    this.cd = 1.8;
    let best: Hollow | null = null;
    let bd = 40 * 40;
    for (const h of ctx.sim.hollow) {
      if (!h.alive || h.hidden || h.realm !== this.tribe.realm) continue;
      const d = h.pos.distanceToSquared(this.pos);
      if (d < bd) {
        bd = d;
        best = h;
      }
    }
    if (!best) return;
    ctx.fx.beam(this.top, best.center, this.tribe.realm.def.color, 0.08, 0.25, 3);
    ctx.glow.emit({ pos: best.center, count: 8, speed: 3, color: this.tribe.realm.def.color, size: 0.3, life: 0.35, intensity: 3, sprite: 'spark' });
    if (this.top.distanceTo(ctx.camera.position) < 80) ctx.sfx.play('laser', this.top, 0.3);
    ctx.sim.hurt(best, 16 + 4 * this.tribe.arms, null, { color: this.tribe.css });
    society.stats.towerShots++;
  }
}

export interface Caravan {
  /** Sim time it was called for (unclaimed caravans lapse). */
  at: number;
  partner: Tribe;
  give: Res;
  want: Res;
  amount: number;
}

export class Tribe {
  readonly store: Record<Res, number> = { food: 30, wood: 18, stone: 18, aether: 12 };
  readonly relations = new Map<Tribe, number>();
  /** Where feelings settle back to: the old feuds and bonds of their peoples. */
  readonly baseRel = new Map<Tribe, number>();
  readonly name: string;
  readonly towers: Tower[] = [];
  /** Forged arms: each level makes this tribe's wielders hit the Hollow harder. */
  arms = 0;
  /** Citizens who have joined the tribe beyond its founders. */
  grown = 0;
  caravan: Caravan | null = null;
  band: Band | null = null;
  raidCd = 240 + Math.random() * 240;
  /** Sim time before which this tribe will not march on another realm again. */
  stormCd = 0;
  private cloth!: THREE.MeshStandardMaterial;
  thinkT = Math.random() * 10;
  hungerNoted = -999;
  readonly aggression: number;
  /** Visual piles at the stockpile. */
  private piles: Record<Res, THREE.Object3D>;

  constructor(readonly realm: Realm, readonly stockpile: THREE.Vector3) {
    this.name = TRIBE_NAMES[realm.def.id] ?? `${realm.def.name} folk`;
    const homes = HOMELANDS[realm.def.id] ?? {};
    let total = 0, fierce = 0;
    for (const [id, w] of Object.entries(homes) as [RaceId, number][]) {
      total += w;
      if (id === 'orc' || id === 'troll' || id === 'demon') fierce += w;
    }
    this.aggression = realm.def.id === 'nexus' ? 0 : 0.15 + (total ? fierce / total : 0) * 0.9;
    this.piles = this.buildStockpile();
  }

  get css(): string {
    return this.realm.def.css;
  }

  /** 0 (well stocked) … 1 (none left). */
  need(r: Res): number {
    return clamp01(1 - this.store[r] / TARGET[r]);
  }

  surplus(r: Res): number {
    return this.store[r] - TARGET[r] * 0.9;
  }

  relation(o: Tribe): number {
    return this.relations.get(o) ?? 0;
  }

  shift(o: Tribe, by: number): void {
    const v = Math.max(-1, Math.min(1, this.relation(o) + by));
    this.relations.set(o, v);
    o.relations.set(this, v);
  }

  add(r: Res, n: number): void {
    this.store[r] = Math.min(CAP[r], this.store[r] + n);
  }

  take(r: Res, n: number): number {
    const got = Math.min(n, Math.floor(this.store[r] * 100) / 100);
    this.store[r] -= got;
    return got;
  }

  private buildStockpile(): Record<Res, THREE.Object3D> {
    const g = new THREE.Group();
    g.position.copy(this.stockpile);
    this.realm.group.add(g);
    const group = (parts: [string, number, number, number, number][]) => {
      const o = new THREE.Group();
      for (const [name, x, z, s, ry] of parts) {
        for (const p of prop(name)) {
          const m = new THREE.Mesh(p.geo, p.mat);
          m.position.set(x, 0, z);
          m.scale.setScalar(s);
          m.rotation.y = ry;
          m.castShadow = true;
          o.add(m);
        }
      }
      g.add(o);
      return o;
    };
    // Banner in the tribe's colour.
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 4.2, 6).translate(0, 2.1, 0), new THREE.MeshStandardMaterial({ color: 0x4a3a2a }));
    this.cloth = new THREE.MeshStandardMaterial({ color: this.realm.def.color, emissive: this.realm.def.color, emissiveIntensity: 0.35, side: THREE.DoubleSide });
    const cloth = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.9).translate(0.72, 3.6, 0), this.cloth);
    pole.castShadow = cloth.castShadow = true;
    g.add(pole, cloth);
    this.realm.obstacles.add(this.stockpile.x, this.stockpile.z, 0.4);
    const t = { t: Math.random() * 5 };
    this.realm.group.userData['banners'] ??= [];
    (this.realm.group.userData['banners'] as { cloth: THREE.Mesh; t: { t: number } }[]).push({ cloth, t });
    const crystals = new THREE.Group();
    for (let c = 0; c < 4; c++) {
      const m = new THREE.Mesh(crystalGeo, glowMat(this.realm.def.color, 2, 0.9));
      const a = (c / 4) * Math.PI * 2;
      m.position.set(-1.9 + Math.cos(a) * 0.4, -0.2, 1.3 + Math.sin(a) * 0.4);
      m.scale.setScalar(c === 0 ? 0.9 : 0.6);
      m.rotation.y = a;
      crystals.add(m);
    }
    g.add(crystals);
    return {
      wood: group([['resource_lumber', 1.9, 1.1, 5, 0.4], ['resource_lumber', 2.3, -0.4, 4.4, 1.9]]),
      stone: group([['resource_stone', -2.1, -0.9, 5, 0.2], ['resource_stone', -1.0, -2.1, 4.2, 2.4]]),
      food: group([['sack', 0.6, 2.1, 6, 0], ['sack', 1.1, 2.4, 5.5, 1], ['crate_A_small', -0.3, 2.3, 6, 0.3], ['barrel', 0.2, -2.3, 5, 0]]),
      aether: crystals,
    };
  }

  /** Fly a faction's colours over the stockpile. */
  fly(color: number): void {
    this.cloth.color.set(color);
    this.cloth.emissive.set(color);
  }

  /** Piles grow and shrink with the store. */
  poseStockpile(): void {
    for (const r of RES) {
      const k = this.store[r];
      const o = this.piles[r];
      o.visible = k >= 1;
      o.scale.setScalar(0.55 + 0.6 * Math.min(1.4, k / TARGET[r]) / 1.4);
    }
  }
}

// ------------------------------------------------------------------ warbands

export type BandGoal = 'raid' | 'conquer' | 'purge' | 'aid';
type BandPhase = 'muster' | 'march' | 'act' | 'return';

export class Band {
  readonly members: Person[] = [];
  phase: BandPhase = 'muster';
  t = 0;
  phaseT = 0;
  /** Seconds the raiders have held the stockpile unopposed. */
  hold = 0;
  loot: { kind: Res; amount: number } | null = null;

  constructor(
    readonly tribe: Tribe,
    readonly goal: BandGoal,
    readonly realm: Realm,
    /** Raids and conquests: whose stockpile. */
    readonly victim: Tribe | null,
    /** Purges: the nest to tear down. */
    readonly nest: Hollow | null,
    readonly want: Res | null,
  ) {}

  /** Come to fight the people of the realm, for their goods or for all of it. */
  get attack(): boolean {
    return this.goal === 'raid' || this.goal === 'conquer';
  }

  get leader(): Person | null {
    return this.members[0] ?? null;
  }

  get objective(): THREE.Vector3 {
    if (this.attack && this.victim) return this.victim.stockpile;
    if (this.nest) return this.nest.pos;
    return this.realm.plaza;
  }

  get label(): string {
    if (this.goal === 'raid') return this.phase === 'return' ? `Carrying spoils home` : `Raiding the ${this.victim?.name}`;
    if (this.goal === 'conquer') return this.phase === 'return' ? 'Marching home from war' : `Storming ${this.realm.def.name}`;
    if (this.goal === 'purge') return 'Marching on a Hollow nest';
    return `Aiding ${this.realm.def.name}`;
  }

  /** Where a member should be now (null: free to do as they please). */
  orderFor(p: Person): { realm: Realm; pos: THREE.Vector3; why: string } | null {
    const i = this.members.indexOf(p);
    if (i < 0) return null;
    const a = (i / Math.max(1, this.members.length)) * Math.PI * 2 + 0.6;
    const ring = (c: THREE.Vector3, r: number) => _v.set(c.x + Math.cos(a) * r, c.y, c.z + Math.sin(a) * r).clone();
    switch (this.phase) {
      case 'muster':
        return { realm: this.tribe.realm, pos: ring(this.tribe.stockpile, 4.5), why: `Mustering a warband` };
      case 'return':
        return { realm: this.tribe.realm, pos: ring(this.tribe.stockpile, 3.5), why: this.loot ? 'Carrying spoils home' : 'Heading home' };
      default: {
        const lead = this.leader;
        // Followers keep to the leader on the way; everyone closes on the objective.
        if (lead && lead !== p && lead.realm === this.realm && lead.realm === p.realm && lead.pos.distanceTo(this.objective) > 20) {
          return { realm: this.realm, pos: ring(lead.pos, 2.5), why: this.label };
        }
        return { realm: this.realm, pos: ring(this.objective, this.attack ? 3.5 : 7), why: this.label };
      }
    }
  }
}

// ------------------------------------------------------------------ hollow packs

export type PackMode = 'muster' | 'hunt' | 'regroup' | 'siphon' | 'nest';

export interface PackOrder {
  /** Somewhere to be (null: hunt freely). */
  point: THREE.Vector3 | null;
  /** The prey the pack is converging on. */
  focus: Actor | null;
  /** Ignore prey farther than this while holding the point. */
  leash: number;
  heal: boolean;
}

export class Pack {
  readonly members: Hollow[] = [];
  mode: PackMode = 'muster';
  modeT = 0;
  essence = 0;
  spawning = true;
  focus: Actor | null = null;
  nest: Hollow | null = null;
  readonly goal = new THREE.Vector3();
  private thinkT = 0;
  private regroupCd = 0;
  private drainNoted = false;
  private siphonTarget: ResourceNode | Tribe | null = null;
  private nestT = 0;

  constructor(readonly realm: Realm, readonly home: THREE.Vector3) {
    this.goal.copy(home);
  }

  get alive(): boolean {
    return this.members.length > 0 || (!!this.nest && this.nest.alive);
  }

  leader(): Hollow | null {
    let best: Hollow | null = null;
    for (const m of this.members) if (!best || m.maxHp > best.maxHp || (m.maxHp === best.maxHp && m.hp > best.hp)) best = m;
    return best;
  }

  order(h: Hollow): PackOrder {
    const lead = this.leader();
    switch (this.mode) {
      case 'muster':
        return { point: this.home, focus: null, leash: 14, heal: false };
      case 'regroup': {
        const p = lead && lead !== h ? lead.pos : this.goal;
        return { point: p, focus: null, leash: 5, heal: true };
      }
      case 'siphon':
        return { point: this.goal, focus: null, leash: 14, heal: false };
      case 'nest':
        return { point: h === lead ? this.goal : lead?.pos ?? this.goal, focus: null, leash: 12, heal: false };
      default:
        return { point: null, focus: this.focus, leash: 18, heal: false };
    }
  }

  update(ctx: Ctx, dt: number, society: Society): void {
    for (let i = this.members.length - 1; i >= 0; i--) if (!this.members[i].alive) this.members.splice(i, 1);
    this.modeT += dt;
    this.regroupCd -= dt;
    if (this.nest && !this.nest.alive) this.nest = null;
    if (this.nest) this.tendNest(ctx, dt, society);
    if (this.mode === 'siphon' && this.members.length) this.drain(ctx, dt, society);
    this.thinkT -= dt;
    if (this.thinkT > 0 || !this.members.length) return;
    this.thinkT = 0.5 + Math.random() * 0.3;

    // Where the pack is, how strong it is, and what stands against it.
    const c = _v.set(0, 0, 0);
    let strength = 0;
    for (const m of this.members) {
      c.add(m.pos);
      strength += (m.hp / 170) * (m.kind === 'brute' ? 1.3 : 1);
    }
    c.multiplyScalar(1 / this.members.length);
    const centroid = c.clone();
    let threat = 0;
    for (const p of ctx.sim.people) {
      if (!p.alive || p.hidden || p.realm !== this.realm || !p.isWielder) continue;
      if (p.pos.distanceToSquared(centroid) < 32 * 32) threat += (p.hp / 170) * (p.kind === 'mentor' ? 2.2 : 1.1) * (1 + 0.08 * society.tribeOf(p.home).arms);
    }
    for (const t of society.towersIn(this.realm)) if (t.built && t.pos.distanceToSquared(centroid) < 40 * 40) threat += 0.8;

    const set = (m: PackMode) => {
      if (this.mode !== m) {
        this.mode = m;
        this.modeT = 0;
        society.stats.packModes[m] = (society.stats.packModes[m] ?? 0) + 1;
      }
    };

    if (this.mode === 'regroup') {
      if (this.modeT > 12 || strength > threat * 1.25) set('hunt');
      return;
    }
    if (this.mode === 'muster') {
      if (!(this.spawning && this.members.length < 4 && this.modeT < 25)) set('hunt');
      return;
    }
    // Outmatched: fall back toward the leader (or the nest) and knit together.
    if (this.members.length >= 2 && threat > strength * 1.35 && this.regroupCd <= 0) {
      this.regroupCd = 35;
      const lead = this.leader()!;
      const away = new THREE.Vector3();
      for (const p of ctx.sim.people) {
        if (p.alive && !p.hidden && p.realm === this.realm && p.isWielder && p.pos.distanceToSquared(centroid) < 32 * 32) away.add(_s.copy(centroid).sub(p.pos).setY(0).normalize());
      }
      away.setY(0).normalize().multiplyScalar(22);
      this.goal.copy(this.nest ? this.nest.pos : lead.pos).add(away);
      this.clampToRealm(this.goal);
      set('regroup');
      return;
    }
    // Rich in essence: raise a nest.
    if (!this.nest && this.essence >= NEST_ESSENCE && this.members.length >= 3 && society.nestCount() < 3 && !society.nestIn(this.realm)) {
      if (this.mode !== 'nest') {
        this.goal.copy(society.nestSite(this.realm));
        set('nest');
      }
      const lead = this.leader()!;
      if (lead.pos.distanceTo(this.goal) < 5 && this.modeT > 6) {
        this.essence -= NEST_ESSENCE;
        this.nest = society.raiseNest(ctx, this);
        set('hunt');
      } else if (this.modeT > 45) set('hunt');
      return;
    }
    if (this.mode === 'nest') return;
    // Already feeding and nobody threatening: keep at it a while.
    if (this.mode === 'siphon' && this.siphonTarget && this.modeT < 25 && threat < strength * 0.6) return;
    // Prey: the weak, the isolated, the unguarded, near enough to reach.
    let best: Actor | null = null;
    let bs = Infinity;
    for (const p of ctx.sim.people) {
      if (!p.alive || p.hidden || p.realm !== this.realm) continue;
      const d = p.pos.distanceTo(centroid);
      if (d > 110) continue;
      let guards = 0;
      for (const q of ctx.sim.people) if (q !== p && q.alive && q.isWielder && q.realm === this.realm && q.pos.distanceToSquared(p.pos) < 15 * 15) guards++;
      const s = d * (1 + guards * 0.6) * (p.kind === 'citizen' ? 0.6 : 1) * (0.5 + p.hp / p.maxHp);
      if (s < bs) {
        bs = s;
        best = p;
      }
    }
    // Easy prey is hunted; well-guarded or distant prey is left for later while the pack feeds.
    if (best && (bs < 45 || this.mode !== 'hunt' || this.modeT < 20 || threat > strength * 0.6)) {
      this.focus = best;
      set('hunt');
      return;
    }
    // Nobody easy about: feed on crystals, fruit and stockpiles.
    if (this.mode !== 'siphon' || !this.siphonTarget) {
      const t = society.siphonTarget(this.realm, centroid);
      if (t) {
        this.focus = null;
        this.siphonTarget = t;
        this.goal.copy(t instanceof ResourceNode ? t.pos : t.stockpile);
        this.drainNoted = false;
        set('siphon');
      } else {
        this.focus = best;
        set('hunt');
      }
    }
  }

  private drain(ctx: Ctx, dt: number, society: Society): void {
    const t = this.siphonTarget;
    if (!t) return;
    let near = 0;
    for (const m of this.members) if (m.pos.distanceToSquared(this.goal) < 8 * 8) near++;
    if (!near) return;
    const amount = near * 0.5 * dt;
    let got = 0;
    if (t instanceof ResourceNode) {
      got = t.drain(amount);
      if (t.amount < 0.5) this.siphonTarget = null;
    } else {
      const r: Res = t.store.aether >= 1 ? 'aether' : t.store.food >= 1 ? 'food' : t.store.wood >= 1 ? 'wood' : 'stone';
      got = t.take(r, amount);
      if (got > 0 && !this.drainNoted) {
        this.drainNoted = true;
        ctx.sim.event('rift', `The Hollow are draining the ${t.name}' stores`, '#ff4a64', this.realm);
        ctx.sim.ping(t.stockpile, 6, null, this.realm);
      }
      if (got <= 0) this.siphonTarget = null;
    }
    this.essence += got;
    society.stats.drained += got;
    if (got > 0 && Math.random() < dt * 6) {
      const m = this.members[Math.floor(Math.random() * this.members.length)];
      ctx.glow.emit({ pos: this.goal.clone().setY(this.goal.y + 1), count: 1, vel: m.center.clone().sub(this.goal).setY(1), speed: 0.3, color: 0xff2a4a, size: 0.35, life: 0.8, intensity: 3, drag: 0, sprite: 'star' });
    }
    if (!this.siphonTarget) this.mode = 'hunt';
  }

  /** A nest breeds Hollow for its pack while it stands. */
  private tendNest(ctx: Ctx, dt: number, society: Society): void {
    this.nestT -= dt;
    if (this.nestT > 0) return;
    this.nestT = 38 + Math.random() * 14;
    const alive = ctx.sim.hollow.filter((h) => h.alive && h.kind !== 'nest').length;
    if (this.members.length >= 6 || alive >= 48) return;
    const n = this.nest!;
    const a = Math.random() * Math.PI * 2;
    const p = n.pos.clone().add(new THREE.Vector3(Math.cos(a) * 4, 0, Math.sin(a) * 4));
    p.y = this.realm.height(p.x, p.z);
    ctx.sim.spawnHollow(Math.random() < 0.5 ? 'wisp' : 'sentinel', this.realm, p, this);
    society.stats.nestSpawns++;
    if (this.mode === 'muster') this.mode = 'hunt';
  }

  private clampToRealm(p: THREE.Vector3): void {
    const r = this.realm;
    const d = r.distToCenter(p);
    const max = r.walkRadius - 8;
    if (d > max) {
      p.x = r.center.x + ((p.x - r.center.x) / d) * max;
      p.z = r.center.z + ((p.z - r.center.z) / d) * max;
    }
    p.y = r.height(p.x, p.z);
  }
}

// ------------------------------------------------------------------ save

export interface SocietySave {
  tribes: Record<string, { store: number[]; arms: number; grown: number; towers: [number, number, number][]; rel: Record<string, number>; works?: WorkSave[] }>;
  /** Resource node amounts by realm id, in node order. */
  nodes: Record<string, number[]>;
  nests: { realm: string; x: number; z: number; hp: number }[];
  factions?: FactionsSave;
}

export interface SocietyStats {
  gathered: Record<Res, number>;
  eaten: number;
  starving: number;
  trades: number;
  raids: number;
  raidsWon: number;
  raidsRepelled: number;
  assaults: number;
  captures: number;
  revolts: number;
  purges: number;
  nestsRaised: number;
  nestsRazed: number;
  nestSpawns: number;
  towersBuilt: number;
  towerShots: number;
  armsForged: number;
  newcomers: number;
  drained: number;
  packModes: Record<string, number>;
  retreats: number;
}

// ------------------------------------------------------------------ society

export class Society {
  readonly tribes: Tribe[] = [];
  private readonly byRealm = new Map<Realm, Tribe>();
  private readonly nodes = new Map<Realm, RealmNodes>();
  readonly packs: Pack[] = [];
  readonly stats: SocietyStats = {
    gathered: { food: 0, wood: 0, stone: 0, aether: 0 }, eaten: 0, starving: 0, trades: 0, raids: 0, raidsWon: 0, raidsRepelled: 0, assaults: 0, captures: 0, revolts: 0, purges: 0,
    nestsRaised: 0, nestsRazed: 0, nestSpawns: 0, towersBuilt: 0, towerShots: 0, armsForged: 0, newcomers: 0, drained: 0, packModes: {}, retreats: 0,
  };
  /** Things individuals have made. */
  readonly works: Works;
  /** Who holds which realm, and who is at war. */
  readonly factions = new Factions();
  private lastRaid = -200;
  private lastStorm = -200;
  private factionT = 0;
  private poseT = 0;
  private bannerT = 0;

  constructor(private readonly ctx: Ctx, private readonly sim: Simulation) {
    this.works = new Works(ctx, sim, this);
    for (const r of sim.realms) {
      const village = r.sites.find((s) => s.kind === 'village');
      const stock = this.stockpileSite(r, village ?? null);
      const avoid = [
        { x: r.plaza.x, z: r.plaza.z, r: r.def.id === 'nexus' ? 42 : 16 },
        { x: r.training.x, z: r.training.z, r: 14 },
        { x: stock.x, z: stock.z, r: 10 },
        ...r.sites.map((s) => ({ x: s.x, z: s.z, r: s.r + 5 })),
        ...r.gates.map((g) => ({ x: g.pos.x, z: g.pos.z, r: 12 })),
      ];
      const t = new Tribe(r, stock);
      this.tribes.push(t);
      this.byRealm.set(r, t);
      this.nodes.set(r, new RealmNodes(r, avoid));
    }
    // Old feuds and bonds between the peoples who make up each tribe.
    for (const a of this.tribes) {
      for (const b of this.tribes) {
        if (a === b || a.relations.has(b)) continue;
        let v: number;
        if (a.realm.def.id === 'nexus' || b.realm.def.id === 'nexus') v = 0.3;
        else {
          const ha = HOMELANDS[a.realm.def.id] ?? {};
          const hb = HOMELANDS[b.realm.def.id] ?? {};
          let s = 0, n = 0;
          for (const [ra, wa] of Object.entries(ha) as [RaceId, number][]) {
            for (const [rb, wb] of Object.entries(hb) as [RaceId, number][]) {
              s += attitude(ra, rb) * wa * wb;
              n += wa * wb;
            }
          }
          const noise = seeded(a.realm.def.seed * 7 + b.realm.def.seed * 13)() - 0.5;
          v = Math.max(-0.8, Math.min(0.8, (n ? s / n : 0) * 1.8 - 0.15 + noise * 0.3));
        }
        // The two homelands of a faction stand together whatever the old quarrels.
        const own = nativeFaction(a.realm.def.id);
        if (own && own === nativeFaction(b.realm.def.id)) v = Math.max(v, 0.6);
        a.relations.set(b, v);
        b.relations.set(a, v);
        a.baseRel.set(b, v);
        b.baseRel.set(a, v);
      }
    }
    for (const t of this.tribes) t.poseStockpile();
    this.raiseColours();
  }

  /** A clear spot for the stockpile: the village square's edge, or beside the plaza. */
  private stockpileSite(r: Realm, village: { x: number; z: number; y: number; r: number } | null): THREE.Vector3 {
    const rand = seeded(r.def.seed * 37 + 5);
    const c = village ? new THREE.Vector3(village.x, village.y, village.z) : r.plaza;
    const rMin = village ? village.r * 0.55 : r.def.id === 'nexus' ? 30 : 17;
    for (let i = 0; i < 80; i++) {
      const a = rand() * Math.PI * 2;
      const d = rMin + rand() * (village ? village.r * 0.5 : 8) + i * 0.15;
      const x = c.x + Math.cos(a) * d;
      const z = c.z + Math.sin(a) * d;
      if (!r.contains(x, z, 8) || r.obstacles.blocked(x, z, 3.2, 0.5)) continue;
      return new THREE.Vector3(x, r.height(x, z), z);
    }
    const p = r.randomPoint(20);
    return p;
  }

  tribeOf(r: Realm): Tribe {
    return this.byRealm.get(r)!;
  }

  nodesIn(r: Realm): ResourceNode[] {
    return this.nodes.get(r)?.list ?? [];
  }

  towersIn(r: Realm): Tower[] {
    return this.byRealm.get(r)?.towers ?? [];
  }

  nestCount(): number {
    let n = 0;
    for (const h of this.sim.hollow) if (h.alive && h.kind === 'nest') n++;
    return n;
  }

  nestIn(r: Realm): Hollow | null {
    for (const h of this.sim.hollow) if (h.alive && h.kind === 'nest' && h.realm === r) return h;
    return null;
  }

  // ---------------------------------------------------------------- hollow

  newPack(realm: Realm, home: THREE.Vector3): Pack {
    const p = new Pack(realm, home.clone());
    this.packs.push(p);
    return p;
  }

  /** Somewhere out of the way, far from the plaza and the stockpile, for a nest. */
  nestSite(r: Realm): THREE.Vector3 {
    const t = this.tribeOf(r);
    for (let i = 0; i < 40; i++) {
      const p = r.randomPoint(14);
      if (r.distToCenter(p) < 38) continue;
      if (p.distanceTo(t.stockpile) < 30) continue;
      if (r.sites.some((s) => Math.hypot(s.x - p.x, s.z - p.z) < s.r + 10)) continue;
      return p;
    }
    return r.randomPoint(20);
  }

  raiseNest(ctx: Ctx, pack: Pack): Hollow {
    const nest = ctx.sim.spawnHollow('nest', pack.realm, pack.goal.clone(), null);
    pack.nest = nest;
    this.stats.nestsRaised++;
    ctx.sim.event('rift', `The Hollow raised a nest in ${pack.realm.def.name}`, '#ff4a64', pack.realm);
    ctx.sim.ping(nest.center, 14, nest, pack.realm);
    ctx.sfx.play('dark', nest.pos, 0.8);
    return nest;
  }

  /** Something for an idle pack to drain: a crystal or bush, or a stockpile. */
  siphonTarget(r: Realm, from: THREE.Vector3): ResourceNode | Tribe | null {
    const t = this.tribeOf(r);
    let best: ResourceNode | Tribe | null = null;
    let bd = Infinity;
    if (t.store.aether + t.store.food >= 4) {
      best = t;
      bd = t.stockpile.distanceTo(from) * 0.8;
    }
    for (const n of this.nodesIn(r)) {
      if ((n.kind !== 'aether' && n.kind !== 'food') || n.amount < 3) continue;
      const d = n.pos.distanceTo(from);
      if (d < bd) {
        bd = d;
        best = n;
      }
    }
    return best;
  }

  /** A nest fell: whoever brought it down is celebrated, the pack scatters. */
  onNestRazed(nest: Hollow, by: Actor | null): void {
    this.stats.nestsRazed++;
    const name = by && 'name' in by ? (by as Person).name : null;
    this.sim.event('victory', `The Hollow nest in ${nest.realm.def.name} was torn down${name ? ` — ${name} struck the last blow` : ''}`, '#7dffb0', nest.realm);
    const t = this.tribeOf(nest.realm);
    t.add('aether', 12);
    for (const tribe of this.tribes) {
      if (tribe.band?.nest === nest) {
        tribe.band.phase = 'return';
        tribe.band.phaseT = 0;
        if (tribe !== t) tribe.shift(t, 0.12);
      }
    }
  }

  // ---------------------------------------------------------------- citizens

  /**
   * What a citizen should do next, if anything pressing: eat, gather, build, carry trade
   * goods, or go where there is food. Null: their own leisure.
   */
  citizenTask(p: Person): CitizenTask | null {
    const home = this.tribeOf(p.home);
    const here = this.tribeOf(p.realm);
    const night = this.sim.day.isNight;
    const awake = !night || p.race.nocturnal;
    let best: CitizenTask | null = null;
    let bs = 0.32 + Math.random() * 0.3; // leisure
    const consider = (t: CitizenTask, s: number) => {
      if (s > bs) {
        bs = s;
        best = t;
      }
    };
    // Hunger first. A meal clears 0.9 of hunger, so eating much earlier wastes food.
    if (p.hunger > 0.7) {
      if (here.store.food >= 1 && (here === home || home.relation(here) > -0.3 || p.hunger >= 1)) consider({ kind: 'eat', tribe: here }, 0.35 + p.hunger);
      else if (p.hunger > 0.75 && here === home) {
        // Nothing at home: walk to a friendly realm that has food.
        const other = this.tribes
          .filter((t) => t !== home && t.store.food >= 6 && home.relation(t) > -0.1 && this.sim.nextHop(p.realm, t.realm))
          .sort((a, b) => b.store.food - a.store.food)[0];
        if (other) consider({ kind: 'migrate', tribe: other }, 0.9 + p.hunger * 0.3);
      }
    }
    if (p.realm !== p.home || !awake) return best;
    // Gathering, by need and by trade.
    const affinity = (r: Res) => {
      const t = p.title;
      if (r === 'food' && (t === 'Gardener' || t === 'Pilgrim')) return 0.25;
      if ((r === 'wood' || r === 'stone') && (t === 'Builder' || t === 'Tinkerer')) return 0.2;
      if (r === 'aether' && (t === 'Data Weaver' || t === 'Signal Monk' || t === 'Glitch Hunter' || t === 'Archivist')) return 0.2;
      return 0;
    };
    const starving = home.store.food < 2;
    for (const n of this.nodesIn(p.realm)) {
      if (n.amount < 2 || n.claimed >= 2) continue;
      const d = n.pos.distanceTo(p.pos);
      if (d > 140) continue;
      const need = home.need(n.kind);
      if (home.store[n.kind] >= CAP[n.kind] - 3) continue;
      let s = (0.2 + need * 0.6 + affinity(n.kind)) * (1 - d / 220);
      if (starving && n.kind === 'food') s += 0.6;
      consider({ kind: 'gather', node: n }, s);
    }
    const tower = home.towers.find((t) => !t.built);
    if (tower) {
      const builder = p.title === 'Builder' || p.title === 'Tinkerer';
      consider({ kind: 'build', tower }, (builder ? 0.75 : 0.42) * (1 - tower.pos.distanceTo(p.pos) / 260));
    }
    const c = home.caravan;
    if (c && !p.job && home.store[c.give] >= c.amount) consider({ kind: 'trade', caravan: c }, 0.62);
    return best;
  }

  // ---------------------------------------------------------------- wielders & bands

  /** A wielder's raid duel ended. */
  onRaidDuel(winner: Person, loser: Person): void {
    const raider = loser.band?.attack ? loser : null;
    if (raider) {
      const band = raider.band!;
      this.leave(raider, 'Driven off · heading home');
      this.sim.event('duel', `${winner.name} drove off ${raider.name}, ${band.goal === 'conquer' ? 'an attacker' : 'a raider'} of the ${band.tribe.name}`, winner.css, winner.realm);
    } else {
      loser.raidRest = this.sim.time + 45;
      this.sim.event('duel', `${winner.band?.goal === 'conquer' ? 'Invader' : 'Raider'} ${winner.name} beat ${loser.name} at the ${this.tribeOf(loser.realm).name}' stockpile`, winner.css, winner.realm);
    }
  }

  leave(p: Person, why: string): void {
    const b = p.band;
    if (!b) return;
    const i = b.members.indexOf(p);
    if (i >= 0) b.members.splice(i, 1);
    p.band = null;
    if (p.alive && p.realm !== p.home) p.summonTo(this.ctx, p.home, why);
  }

  private disband(t: Tribe, how: string | null): void {
    const b = t.band;
    if (!b) return;
    t.band = null;
    for (const p of [...b.members]) {
      p.band = null;
      if (p.alive && p.realm !== p.home) p.summonTo(this.ctx, p.home, 'Heading home');
    }
    if (how) this.sim.event(b.goal === 'raid' ? 'combat' : 'victory', how, t.css, t.realm);
  }

  private formBand(t: Tribe, goal: BandGoal, realm: Realm, victim: Tribe | null, nest: Hollow | null, want: Res | null, size: number): Band | null {
    const pool = this.sim.people
      .filter((p) => p.kind === 'wielder' && p.home === t.realm && p.alive && !p.band && !p.duelWith && !p.inTransit && p.state !== 'fight' && !p.benched && p.hunger < 0.6)
      .sort((a, b) => b.hp / b.maxHp + (b.wins + b.kills * 0.2) * 0.02 - (a.hp / a.maxHp + (a.wins + a.kills * 0.2) * 0.02));
    if (pool.length < Math.min(size, goal === 'raid' || goal === 'conquer' ? 3 : 2)) return null;
    const band = new Band(t, goal, realm, victim, nest, want);
    for (const p of pool.slice(0, size)) {
      band.members.push(p);
      p.band = band;
      p.plan = null;
      // Provisions for the road, from the stores.
      if (p.hunger > 0.2 && t.take('food', 1) >= 1) {
        p.hunger = Math.max(0, p.hunger - 0.9);
        this.stats.eaten++;
      }
    }
    t.band = band;
    return band;
  }

  private updateBand(t: Tribe, dt: number): void {
    const b = t.band!;
    b.t += dt;
    b.phaseT += dt;
    for (let i = b.members.length - 1; i >= 0; i--) {
      const p = b.members[i];
      if (!p.alive || p.benched) {
        b.members.splice(i, 1);
        p.band = null;
      }
    }
    if (!b.members.length) {
      if (b.attack && b.phase !== 'return') {
        this.stats.raidsRepelled++;
        if (b.victim) {
          this.sim.event('victory', b.goal === 'conquer' ? `The ${b.victim.name} threw back the ${t.name} and kept ${b.realm.def.name}` : `The ${b.victim.name} beat back a raid by the ${t.name}`, b.victim.css, b.victim.realm);
          b.victim.shift(t, -0.15);
        }
      }
      t.band = null;
      return;
    }
    if (b.t > 360) {
      this.disband(t, null);
      return;
    }
    // The war ended, or the realm changed hands, before they got there.
    if (b.goal === 'conquer' && b.phase !== 'return' && !this.factions.atWar(this.side(t.realm), this.side(b.realm))) {
      b.phase = 'return';
      b.phaseT = 0;
    }
    const near = (c: THREE.Vector3, r: number, realm: Realm) => b.members.filter((p) => p.realm === realm && !p.inTransit && p.pos.distanceTo(c) < r);
    switch (b.phase) {
      case 'muster':
        if (near(t.stockpile, 12, t.realm).length >= Math.min(b.members.length, 3) || b.phaseT > 40) {
          b.phase = 'march';
          b.phaseT = 0;
          const what = b.goal === 'conquer' ? `marched to take ${b.realm.def.name}` : b.goal === 'raid' ? `set out to raid the ${b.victim!.name}` : b.goal === 'purge' ? `marched on the Hollow nest in ${b.realm.def.name}` : `went to aid ${b.realm.def.name}`;
          this.sim.event(b.goal === 'conquer' ? 'war' : 'combat', `A warband of the ${t.name} ${what}`, (b.goal === 'conquer' && this.side(t.realm)?.css) || t.css, t.realm);
          this.sim.ping(t.stockpile, 5, b.leader, t.realm);
        }
        return;
      case 'march':
        if (near(b.objective, 24, b.realm).length) {
          b.phase = 'act';
          b.phaseT = 0;
          if (b.goal === 'raid') this.sim.ping(b.objective, 10, b.leader, b.realm);
          else if (b.goal === 'conquer') {
            this.sim.event('war', `The ${t.name} are storming ${b.realm.def.name}`, this.side(t.realm)?.css ?? t.css, b.realm);
            this.sim.ping(b.objective, 14, b.leader, b.realm);
          }
        } else if (b.phaseT > 200) this.disband(t, null);
        return;
      case 'act':
        if (b.attack) this.raidAct(t, b, dt);
        else if (b.goal === 'purge' && (!b.nest || !b.nest.alive)) {
          b.phase = 'return';
          b.phaseT = 0;
        } else if (b.goal === 'aid' && (b.phaseT > 90 || !this.sim.hollow.some((h) => h.alive && h.realm === b.realm))) {
          b.phase = 'return';
          b.phaseT = 0;
          if (b.realm !== t.realm) t.shift(this.tribeOf(b.realm), 0.08);
        }
        return;
      case 'return': {
        const home = near(t.stockpile, 10, t.realm);
        if (b.loot && home.length) {
          t.add(b.loot.kind, b.loot.amount);
          this.sim.event('combat', `The ${t.name}' raiders came home with ${Math.round(b.loot.amount)} ${b.loot.kind}`, t.css, t.realm);
          b.loot = null;
        }
        if ((!b.loot && (home.length || b.phaseT > 30)) || b.phaseT > 150) this.disband(t, null);
        return;
      }
    }
  }

  /** Whose side a realm is on. */
  side(r: Realm): FactionDef | null {
    return this.factions.holder(r.def.id);
  }

  /**
   * Whether someone would fight for the holder of `v` against a warband of `t`. People do not
   * resist an army of their own faction come to free them; their occupier's fighters do.
   */
  private defends(p: Person, v: Tribe, t: Tribe, conquest: boolean): boolean {
    if (!conquest) return p.home === v.realm;
    const holder = this.side(v.realm);
    if (this.side(t.realm) === nativeFaction(v.realm.def.id)) return nativeFaction(p.home.def.id) === holder;
    return p.home === v.realm || (this.side(p.home) === holder && nativeFaction(p.home.def.id) === holder);
  }

  /** Raiders at the stockpile: defenders come out to fight them; unopposed, they plunder (or take the realm). */
  private raidAct(t: Tribe, b: Band, dt: number): void {
    const v = b.victim!;
    let contested = false;
    for (const raider of b.members) {
      if (raider.realm !== v.realm || raider.inTransit) continue;
      if (raider.duelWith) {
        contested = true;
        continue;
      }
      if (raider.pos.distanceTo(v.stockpile) > 45) continue;
      let def: Person | null = null;
      let bd = 110 * 110; // the alarm carries across the village
      for (const p of this.sim.people) {
        if (p.kind !== 'wielder' || p.realm !== v.realm || !this.defends(p, v, t, b.goal === 'conquer') || !p.alive || p.hidden || p.duelWith || p.band || p.state === 'fight') continue;
        if (this.sim.time < p.raidRest) continue;
        const d = p.pos.distanceToSquared(raider.pos);
        if (d < bd) {
          bd = d;
          def = p;
        }
      }
      if (def) {
        this.sim.startDuel(def, raider, true);
        contested = true;
      }
    }
    const atPile = b.members.filter((p) => p.realm === v.realm && !p.duelWith && p.pos.distanceTo(v.stockpile) < 9).length;
    // Watchtowers covering the stockpile make plundering slow work.
    let cover = 0;
    for (const w of v.towers) if (w.built && w.pos.distanceTo(v.stockpile) < 45) cover++;
    b.hold = contested || !atPile ? Math.max(0, b.hold - dt) : b.hold + dt / (1 + 0.6 * cover);
    if (b.goal === 'conquer') {
      if (b.hold > 18) this.conquer(t, b);
      else if (b.phaseT > 170) {
        b.phase = 'return';
        b.phaseT = 0;
        this.stats.raidsRepelled++;
        this.sim.event('war', `${v.realm.def.name} held against the ${t.name}`, this.side(v.realm)?.css ?? v.css, v.realm);
      }
      return;
    }
    if (b.hold > 10) {
      const kind = b.want && v.store[b.want] >= 4 ? b.want : RES.slice().sort((x, y) => v.store[y] - v.store[x])[0];
      const amount = v.take(kind, Math.min(v.store[kind] * 0.4, 10 + 6 * b.members.length));
      b.loot = { kind, amount };
      b.phase = 'return';
      b.phaseT = 0;
      this.stats.raidsWon++;
      v.shift(t, -0.3);
      this.factions.provoke(this.side(t.realm), this.side(v.realm), 0.12);
      this.sim.event('combat', `Raiders of the ${t.name} plundered ${Math.round(amount)} ${kind} from the ${v.name}`, t.css, v.realm);
      this.sim.ping(v.stockpile, 8, b.leader, v.realm);
    } else if (b.phaseT > 150) {
      // Held off long enough: the raiders give up and go home empty-handed.
      b.phase = 'return';
      b.phaseT = 0;
      this.stats.raidsRepelled++;
      this.sim.event('combat', `The ${v.name} held off raiders of the ${t.name}`, v.css, v.realm);
    }
  }

  /** The attackers hold the stockpile: the realm is theirs. */
  private conquer(t: Tribe, b: Band): void {
    const { sim, ctx } = this;
    const v = b.victim!;
    const by = this.side(t.realm)!;
    const from = this.side(v.realm)!;
    const name = v.realm.def.name;
    this.factions.capture(v.realm.def.id, by);
    this.stats.captures++;
    b.phase = 'return';
    b.phaseT = 0;
    const freed = nativeFaction(v.realm.def.id) === by;
    v.shift(t, freed ? 0.3 : -0.35);
    this.raiseColours();
    this.show(v, by, 1.4);
    const lead = b.leader?.name;
    sim.event('war', freed ? `The ${by.name} freed ${name} from the ${from.name}${lead ? ` — ${lead} led the way` : ''}` : `${name} fell: the ${by.name} took it from the ${from.name}${lead ? ` — ${lead} led the assault` : ''}`, by.css, v.realm);
    sim.ping(v.stockpile, 14, null, v.realm, { dist: 34, height: 13, caption: freed ? `${name} is free again` : `${name} falls to the ${by.name}` });
    ctx.sfx.play('attune', v.stockpile, 0.8);
  }

  /** Every banner in the colours of whoever holds the realm. */
  private raiseColours(): void {
    for (const t of this.tribes) t.fly(this.side(t.realm)?.color ?? t.realm.def.color);
  }

  /** Light over a stockpile as a faction's colours go up. */
  private show(t: Tribe, f: FactionDef, dur: number): void {
    const p = t.stockpile;
    this.ctx.fx.beam(p.clone().setY(p.y + 60), p, f.color, 1.1, dur, 3);
    this.ctx.fx.ring(p, f.color, 16, dur);
    this.ctx.glow.emit({ pos: p.clone().setY(p.y + 2), count: 70, speed: 7, spread: 3, vel: new THREE.Vector3(0, 5, 0), color: f.color, color2: f.trim, size: 0.45, life: 1.8, intensity: 3, gravity: 3 });
  }

  /** How much a realm counts for: its fighters, their arms, its towers and its stores. */
  strength(id: string): number {
    const t = this.tribes.find((x) => x.realm.def.id === id);
    if (!t) return 0;
    let n = t.arms * 0.6;
    for (const p of this.sim.people) if (p.home === t.realm && p.isWielder && p.alive) n += p.kind === 'mentor' ? 1.5 : 1;
    for (const w of t.towers) if (w.built) n += 0.5;
    for (const r of RES) n += t.store[r] / 150;
    return n;
  }

  /** How badly two factions' own peoples get on, -1 … 1. */
  private grudge(a: FactionDef, b: FactionDef): number {
    let sum = 0;
    let n = 0;
    for (const x of this.tribes) {
      if (!a.homes.includes(x.realm.def.id)) continue;
      for (const y of this.tribes) {
        if (!b.homes.includes(y.realm.def.id)) continue;
        sum -= x.relation(y);
        n++;
      }
    }
    return n ? sum / n : 0;
  }

  /** Wars break out and burn out; occupied realms rise. */
  private politics(dt: number): void {
    const { sim } = this;
    for (const n of this.factions.tick(sim.time, dt, (r) => this.strength(r), (a, b) => this.grudge(a, b))) {
      if (n.kind === 'war') {
        sim.event('war', n.feared ? `The ${n.a.name} rose against the ${n.b.name}, grown too strong for comfort` : `War: the ${n.a.name} against the ${n.b.name}`, n.a.css, null);
        // Both sides are ready to march.
        for (const t of this.tribes) if (this.side(t.realm) === n.a || this.side(t.realm) === n.b) t.stormCd = sim.time + 10 + Math.random() * 50;
      } else if (n.kind === 'truce') sim.event('war', `The ${n.a.name} and the ${n.b.name} agreed a truce`, '#bfe0c8', null);
      else {
        const t = this.tribes.find((x) => x.realm.def.id === n.realm)!;
        this.stats.revolts++;
        this.raiseColours();
        this.show(t, n.to, 1.4);
        sim.event('war', `${t.realm.def.name} rose up and threw out the ${n.from.name}`, n.to.css, t.realm);
        sim.ping(t.stockpile, 12, null, t.realm, { dist: 34, height: 13, caption: `${t.realm.def.name} rises against the ${n.from.name}` });
      }
    }
  }

  /** At war: march on a realm the enemy holds. */
  private storm(t: Tribe): void {
    const { sim } = this;
    const f = this.factions;
    const mine = this.side(t.realm);
    const now = sim.time;
    if (t.band || !mine || now < t.stormCd || now - this.lastStorm < 45) return;
    // A restless subject people will not fight for its occupier.
    if ((f.unrest.get(t.realm.def.id) ?? 0) > 0.5) return;
    if (this.tribes.filter((o) => o.band?.goal === 'conquer').length >= 2) return;
    const own = nativeFaction(t.realm.def.id);
    let best: Tribe | null = null;
    let bs = -Infinity;
    for (const o of this.tribes) {
      const theirs = this.side(o.realm);
      if (!f.atWar(mine, theirs) || !sim.nextHop(t.realm, o.realm)) continue;
      // Nobody marches on their own kin for a foreign master.
      const kin = nativeFaction(o.realm.def.id);
      if (own !== mine && kin === own) continue;
      if (this.tribes.some((q) => q.band?.goal === 'conquer' && q.band.realm === o.realm)) continue;
      const s = (kin === mine ? 4 : 0) - this.strength(o.realm.def.id) * 0.35 - t.realm.center.distanceTo(o.realm.center) * 0.0015 + Math.random() * 2;
      if (s > bs) {
        bs = s;
        best = o;
      }
    }
    if (!best) return;
    const b = this.formBand(t, 'conquer', best.realm, best, null, null, 5);
    if (!b) return;
    this.lastStorm = now;
    this.stats.assaults++;
    t.stormCd = now + 170 + Math.random() * 130;
  }

  /** A rift opened: friends of the realm's tribe send a fighter. */
  onRift(realm: Realm): void {
    const t = this.tribeOf(realm);
    // Only when the realm is thinly defended; close friends first.
    const defenders = this.sim.people.filter((p) => p.isWielder && p.alive && p.realm === realm && !p.inTransit).length;
    if (defenders >= 5) return;
    let sent = 0;
    for (const o of this.tribes.filter((x) => x !== t && !x.band && x.relation(t) > 0.45 && !this.factions.atWar(this.side(x.realm), this.side(t.realm))).sort((a, b) => b.relation(t) - a.relation(t))) {
      if (sent >= 2 || Math.random() > 0.5) continue;
      const b = this.formBand(o, 'aid', realm, null, null, null, 2);
      if (b) {
        b.phase = 'march';
        sent++;
      }
    }
  }

  // ---------------------------------------------------------------- tribes

  private think(t: Tribe): void {
    const sim = this.sim;
    const now = sim.time;
    const citizens = sim.people.filter((p) => p.kind === 'citizen' && p.home === t.realm);
    // Newcomers settle where food is plentiful.
    if (t.store.food > 60 && t.grown < 6 && citizens.length < (t.realm.def.id === 'nexus' ? 36 : 18)) {
      t.store.food -= 30;
      t.grown++;
      this.stats.newcomers++;
      const p = sim.spawnCitizen(t.realm);
      sim.event('life', `${p.name} the ${p.race.name} settled among the ${t.name}`, t.css, t.realm);
    }
    // Hunger is news.
    if (t.store.food < 1 && citizens.filter((p) => p.hunger > 0.8).length >= 3 && now - t.hungerNoted > 360) {
      t.hungerNoted = now;
      sim.event('fall', `Hunger grips the ${t.name}: their stores are empty`, '#ff8a6a', t.realm);
    }
    // Better arms for the wielders.
    if (t.arms < 3 && t.store.aether >= 30 + t.arms * 10 && t.store.stone >= 20) {
      t.store.aether -= 30 + t.arms * 10;
      t.store.stone -= 20;
      t.arms++;
      this.stats.armsForged++;
      sim.event('life', `The ${t.name} forged finer arms (level ${t.arms})`, t.css, t.realm);
    }
    // Watchtowers, more where the Hollow keep coming.
    const maxTowers = t.realm.def.id === 'nexus' ? 3 : 2 + (this.nestIn(t.realm) ? 1 : 0);
    if (!t.towers.some((x) => !x.built) && t.towers.length < maxTowers && t.store.wood >= 25 && t.store.stone >= 30) {
      const pos = this.towerSite(t);
      if (pos) {
        t.store.wood -= 25;
        t.store.stone -= 30;
        t.towers.push(new Tower(t, pos, 0));
        sim.event('life', `The ${t.name} began raising a watchtower`, t.css, t.realm);
      }
    }
    // Trade: swap a surplus for a need with a friendly tribe.
    if (t.caravan && now - t.caravan.at > 150) t.caravan = null;
    if (!t.caravan) {
      const want = RES.slice().sort((a, b) => t.need(b) - t.need(a))[0];
      const give = RES.slice().sort((a, b) => t.surplus(b) - t.surplus(a))[0];
      if (t.need(want) > 0.35 && give !== want && t.surplus(give) > 5) {
        const partner = this.tribes
          .filter((o) => o !== t && t.relation(o) > -0.1 && !this.factions.atWar(this.side(t.realm), this.side(o.realm)) && o.store[want] > TARGET[want] * 0.75 && sim.nextHop(t.realm, o.realm))
          .sort((a, b) => b.store[want] - a.store[want] + (b.relation(t) - a.relation(t)) * 20)[0];
        if (partner) t.caravan = { at: now, partner, give, want, amount: Math.min(12, Math.max(4, Math.floor(t.surplus(give)))) };
      }
    }
    // Nests: the realm's own tribe marches on them, friends lend a hand.
    if (!t.band) {
      for (const h of sim.hollow) {
        if (!h.alive || h.kind !== 'nest') continue;
        const owner = this.tribeOf(h.realm);
        if (owner !== t && t.relation(owner) < 0.4) continue;
        const b = this.formBand(t, 'purge', h.realm, null, h, null, owner === t ? 4 : 2);
        if (b) {
          this.stats.purges++;
          if (owner !== t || b.members.every((p) => p.realm === h.realm)) b.phase = 'march';
          return;
        }
      }
    }
    this.storm(t);
    // Raids: short of something, a rival has it, and our fighters outnumber their guard.
    if (!t.band && t.aggression > 0 && now > t.raidCd && now - this.lastRaid > 150 && !this.tribes.some((o) => o.band?.goal === 'raid')) {
      const want = RES.slice().sort((a, b) => t.need(b) - t.need(a))[0];
      const hungry = t.need(want) > 0.5;
      if (hungry || Math.random() < t.aggression * 0.25) {
        const atWar = (o: Tribe) => this.factions.atWar(this.side(t.realm), this.side(o.realm));
        const victims = this.tribes
          .filter((o) => o !== t && o.realm.def.id !== 'nexus' && this.side(o.realm) !== this.side(t.realm) && (t.relation(o) < -0.2 || atWar(o)) && o.store[want] >= 15 && sim.nextHop(t.realm, o.realm))
          .sort((a, b) => t.relation(a) - Number(atWar(a)) * 0.6 - b.store[want] * 0.01 - (t.relation(b) - Number(atWar(b)) * 0.6 - a.store[want] * 0.01));
        const v = victims[0];
        if (v) {
          const guards = sim.people.filter((p) => p.kind === 'wielder' && p.home === v.realm && p.realm === v.realm && p.alive).length;
          const size = t.aggression > 0.4 ? 4 : 3;
          if (size >= guards * 0.6) {
            const b = this.formBand(t, 'raid', v.realm, v, null, want, size);
            if (b) {
              this.lastRaid = now;
              this.stats.raids++;
              t.raidCd = now + 480 + Math.random() * 360;
              t.shift(v, -0.05);
              this.factions.provoke(this.side(t.realm), this.side(v.realm), 0.06);
            }
          }
        }
      }
    }
    // Feelings fade back toward the old ones, slowly.
    for (const [o, v] of t.relations) {
      const next = v + ((t.baseRel.get(o) ?? 0) - v) * 0.006;
      t.relations.set(o, next);
      o.relations.set(t, next);
    }
  }

  private towerSite(t: Tribe): THREE.Vector3 | null {
    const r = t.realm;
    const rand = Math.random;
    const centres = [t.stockpile, ...r.sites.map((s) => new THREE.Vector3(s.x, s.y, s.z))];
    for (let i = 0; i < 50; i++) {
      const c = centres[i % centres.length];
      const a = rand() * Math.PI * 2;
      const d = 12 + rand() * 14;
      const x = c.x + Math.cos(a) * d;
      const z = c.z + Math.sin(a) * d;
      if (!r.contains(x, z, 10) || r.obstacles.blocked(x, z, 3, 1)) continue;
      if (t.towers.some((o) => Math.hypot(o.pos.x - x, o.pos.z - z) < 20)) continue;
      if (r.gates.some((g) => Math.hypot(g.pos.x - x, g.pos.z - z) < 12)) continue;
      return new THREE.Vector3(x, r.height(x, z), z);
    }
    return null;
  }

  /** Builders put work into a tower. */
  workTower(tower: Tower, dt: number): boolean {
    if (tower.built) return true;
    tower.progress = Math.min(1, tower.progress + dt / 140);
    tower.pose();
    if (tower.built) {
      this.stats.towersBuilt++;
      this.sim.event('life', `The ${tower.tribe.name} finished a watchtower`, tower.tribe.css, tower.tribe.realm);
      this.sim.ping(tower.top, 6, null, tower.tribe.realm);
      return true;
    }
    return false;
  }

  /** Rebuilding goes faster with timber and stone; costs some of each per second of work. */
  buildBoost(r: Realm, dt: number): number {
    const t = this.tribeOf(r);
    const cost = 0.12 * dt;
    if (t.store.wood >= cost && t.store.stone >= cost) {
      t.store.wood -= cost;
      t.store.stone -= cost;
      return 2;
    }
    return 0.6;
  }

  /** A trade caravan reached its partner: hand over the goods, take the return load. */
  trade(p: Person, partner: Tribe): void {
    const c = p.carry!;
    const home = this.tribeOf(p.home);
    partner.add(c.kind, c.amount);
    const want = c.want ?? 'food';
    const back = Math.max(0, Math.min(c.amount, partner.store[want] - TARGET[want] * 0.5));
    partner.take(want, back);
    this.stats.trades++;
    home.shift(partner, 0.06);
    if (Math.random() < 0.5) this.sim.event('travel', `${p.name} traded ${c.amount} ${c.kind} for ${Math.round(back)} ${want} with the ${partner.name}`, home.css, partner.realm);
    p.carry = back >= 1 ? { kind: want, amount: Math.round(back), to: home } : null;
  }

  // ---------------------------------------------------------------- update

  update(dt: number): void {
    const ctx = this.ctx;
    for (const n of this.nodes.values()) n.update(dt);
    this.works.update(dt);
    for (const t of this.tribes) {
      t.thinkT -= dt;
      if (t.thinkT <= 0) {
        t.thinkT = 12 + Math.random() * 6;
        this.think(t);
      }
      if (t.band) this.updateBand(t, dt);
      for (const tw of t.towers) tw.update(ctx, dt, this);
    }
    for (let i = this.packs.length - 1; i >= 0; i--) {
      const p = this.packs[i];
      p.update(ctx, dt, this);
      if (!p.alive && !p.spawning) this.packs.splice(i, 1);
    }
    // Training runs have no factions at war: every fight there must be the trainer's own.
    if (ctx.landscape && (this.factionT += dt) >= 5) {
      this.politics(this.factionT);
      this.factionT = 0;
    }
    this.poseT -= dt;
    if (this.poseT <= 0) {
      this.poseT = 0.5;
      for (const t of this.tribes) t.poseStockpile();
    }
    // Banners stir in the wind.
    this.bannerT += dt;
    for (const r of this.sim.realms) {
      const list = r.group.userData['banners'] as { cloth: THREE.Mesh; t: { t: number } }[] | undefined;
      if (!list) continue;
      for (const b of list) b.cloth.rotation.y = Math.sin(this.bannerT * 1.7 + b.t.t) * 0.35;
    }
  }

  // ---------------------------------------------------------------- persistence

  save(): SocietySave {
    const round = (x: number) => Math.round(x * 10) / 10;
    const tribes: SocietySave['tribes'] = {};
    for (const t of this.tribes) {
      const rel: Record<string, number> = {};
      for (const [o, v] of t.relations) rel[o.realm.def.id] = Math.round(v * 100) / 100;
      const inHand = this.works.inHand(t);
      tribes[t.realm.def.id] = {
        store: RES.map((r) => round(t.store[r] + inHand[r])),
        arms: t.arms,
        grown: t.grown,
        towers: t.towers.map((w) => [round(w.pos.x), round(w.pos.z), Math.round(w.progress * 100) / 100]),
        rel,
        works: this.works.save(t),
      };
    }
    const nodes: SocietySave['nodes'] = {};
    for (const [r, n] of this.nodes) nodes[r.def.id] = n.list.map((x) => round(x.amount));
    const nests = this.sim.hollow.filter((h) => h.alive && h.kind === 'nest').map((h) => ({ realm: h.realm.def.id, x: round(h.pos.x), z: round(h.pos.z), hp: Math.round(h.hp) }));
    return { tribes, nodes, nests, factions: this.factions.save() };
  }

  /** `moved`: the save is from before the realms were joined by land, so its positions move with them. */
  load(s: SocietySave | undefined, moved = false): void {
    if (!s || typeof s !== 'object') return;
    this.factions.load(s.factions);
    this.raiseColours();
    const dx = (r: Realm) => (moved ? r.center.x - r.def.was.x : 0);
    const dz = (r: Realm) => (moved ? r.center.z - r.def.was.z : 0);
    for (const t of this.tribes) {
      const st = s.tribes?.[t.realm.def.id];
      if (!st) continue;
      RES.forEach((r, i) => (t.store[r] = Math.max(0, Math.min(CAP[r], Number(st.store?.[i]) || 0))));
      t.arms = Math.max(0, Math.min(3, st.arms | 0));
      t.grown = Math.max(0, Math.min(6, st.grown | 0));
      for (const [sx, sz, progress] of st.towers ?? []) {
        if (t.towers.length >= 3) break;
        const x = sx + dx(t.realm);
        const z = sz + dz(t.realm);
        t.towers.push(new Tower(t, new THREE.Vector3(x, t.realm.height(x, z), z), Math.max(0, Math.min(1, progress))));
      }
      this.works.load(t, st.works, dx(t.realm), dz(t.realm));
      for (const [id, v] of Object.entries(st.rel ?? {})) {
        const o = this.tribes.find((x) => x.realm.def.id === id);
        if (o && Number.isFinite(v)) {
          t.relations.set(o, Math.max(-1, Math.min(1, v)));
          o.relations.set(t, Math.max(-1, Math.min(1, v)));
        }
      }
      t.poseStockpile();
    }
    for (const [r, n] of this.nodes) {
      const list = s.nodes?.[r.def.id];
      if (!Array.isArray(list)) continue;
      n.list.forEach((x, i) => {
        const v = Number(list[i]);
        if (Number.isFinite(v)) {
          x.amount = Math.max(0, Math.min(x.max, v));
          x.dirty = true;
        }
      });
    }
    for (const ns of (s.nests ?? []).slice(0, 3)) {
      const r = this.sim.realmById(ns.realm);
      if (!r) continue;
      const x = ns.x + dx(r);
      const z = ns.z + dz(r);
      const pack = this.newPack(r, new THREE.Vector3(x, r.height(x, z), z));
      pack.spawning = false;
      pack.mode = 'hunt';
      const nest = this.sim.spawnHollow('nest', r, pack.home.clone(), null);
      nest.hp = Math.max(50, Math.min(nest.maxHp, ns.hp));
      pack.nest = nest;
    }
  }

  // ---------------------------------------------------------------- HUD

  view(r: Realm): { tribe: string; stores: number[]; status: string; holder: { name: string; css: string; occupied: boolean } | null } {
    const t = this.tribeOf(r);
    const bits: string[] = [];
    if (t.band) bits.push(t.band.label);
    const short = (o: Tribe) => o.realm.def.name.replace(/^The /, '').split(' ')[0];
    const friends = this.tribes.filter((o) => o !== t && t.relation(o) > 0.5).map(short);
    const foes = this.tribes.filter((o) => o !== t && t.relation(o) < -0.5).map(short);
    if (friends.length) bits.push(`Allies: ${friends.slice(0, 3).join(', ')}`);
    if (foes.length) bits.push(`Feuds: ${foes.slice(0, 3).join(', ')}`);
    const built = t.towers.filter((x) => x.built).length;
    if (built) bits.push(`${built} tower${built > 1 ? 's' : ''}`);
    if (t.arms) bits.push(`Arms ${t.arms}`);
    const made = this.works.in(t).filter((w) => w.level).length;
    if (made) bits.push(`${made} creation${made > 1 ? 's' : ''}`);
    const f = this.side(r);
    return { tribe: t.name, stores: RES.map((x) => Math.floor(t.store[x])), status: bits.join(' · '), holder: f && { name: f.name, css: f.css, occupied: this.factions.occupied(r.def.id) } };
  }
}

export type CitizenTask =
  | { kind: 'eat'; tribe: Tribe }
  | { kind: 'gather'; node: ResourceNode }
  | { kind: 'build'; tower: Tower }
  | { kind: 'trade'; caravan: Caravan }
  | { kind: 'migrate'; tribe: Tribe };

export { RES_COLOR, TARGET };
