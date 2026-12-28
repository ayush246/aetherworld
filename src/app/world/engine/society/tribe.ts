/**
 * A tribe: the residents of one realm, with a shared stockpile, watchtowers, forged arms, and
 * feelings about the other tribes. What it does with them is decided in society.ts.
 */
import * as THREE from 'three';
import type { Band } from './bands';
import type { Ctx } from '../ctx';
import { glowMat } from '../drawing/effects';
import type { Hollow } from '../hollow/hollow';
import { clamp } from '../maths';
import { remade, type Stuff } from '../drawing/props';
import { surfaced } from '../drawing/surfaces';
import { townStuff } from '../land/architecture';
import { HOMELANDS, type RaceId } from '../people/races';
import type { Realm } from '../land/realm';
import { crystalGeo, RES, type Res } from './resources';
import type { Society } from './society';

/** What a tribe likes to keep in store, and the most it can hold. */
export const TARGET: Record<Res, number> = { food: 40, wood: 30, stone: 30, aether: 25 };
export const CAP: Record<Res, number> = { food: 140, wood: 110, stone: 110, aether: 90 };
/** About how many times a tribe takes stock (every quarter of a minute) before its arms are a level worse. */
export const ARMS_LAST = 160;

const TRIBE_NAMES: Record<string, string> = {
  nexus: 'Nexus Council', ember: 'Ember Clans', mind: 'Mindscape Circle', arcane: 'Starweave Kin', forge: 'Foundry Guild',
  umbra: 'Umbral Coven', citadel: 'Aegis Order', mirage: 'Mirage Caravan', circuit: 'Circuit Crews', shatter: 'Shatterpeak Holds', wild: 'Wildheart Packs',
  abyss: 'Tidefall Shoals', aerie: 'Cloudreach Flights', under: 'Glimmerdeep Burrows',
};
export function tribeName(realmId: string): string {
  return TRIBE_NAMES[realmId] ?? realmId;
}
/** "the Umbral Coven's", "the Ember Clans'". */
export function owned(name: string): string {
  return name.endsWith('s') ? `${name}'` : `${name}'s`;
}

let goods: Record<Stuff, THREE.Material> | null = null;
/** What piled-up goods are made of, wherever they are: logs, cut stone, sacking. */
function stores(): (stuff: Stuff) => THREE.Material {
  goods ??= {
    stone: surfaced(new THREE.MeshStandardMaterial({ color: 0x77736a, roughness: 0.9 }), 'rock', 0.5),
    plaster: new THREE.MeshStandardMaterial({ color: 0xa8926a, roughness: 0.95 }),
    wood: surfaced(new THREE.MeshStandardMaterial({ color: 0x6a4a30, roughness: 0.9 }), 'planks', 0.5),
    colour: new THREE.MeshStandardMaterial({ color: 0xa8926a, roughness: 0.95 }),
    roof: new THREE.MeshStandardMaterial({ color: 0xa8926a, roughness: 0.95 }),
  };
  for (const m of Object.values(goods)) m.userData['shared'] = true;
  const made = goods;
  return (stuff) => made[stuff];
}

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
    for (const p of remade('building_tower_A_blue', townStuff(tribe.realm.def.id))) {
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
    return clamp(1 - this.store[r] / TARGET[r]);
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
    const goods = stores();
    const g = new THREE.Group();
    g.position.copy(this.stockpile);
    this.realm.group.add(g);
    const group = (parts: [string, number, number, number, number][]) => {
      const o = new THREE.Group();
      for (const [name, x, z, s, ry] of parts) {
        for (const p of remade(name, goods)) {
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

