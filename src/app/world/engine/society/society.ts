/**
 * Society: how the peoples of each realm (and the Hollow) look after themselves.
 *
 * - Resources. Every realm grows food (fruit bushes), wood (trees), stone (rocks) and aether
 *   (crystals) in amounts that suit its land, so some realms are rich in what others lack.
 *   Gathered nodes shrink, trees fall to stumps, and all of it grows back slowly (resources.ts).
 * - Tribes. The residents of a realm are one tribe with a shared stockpile. Citizens gather and
 *   haul by what the tribe needs most (and by their trade), eat from the stockpile when hungry,
 *   and starve if it runs dry. A tribe spends its stores on watchtowers that shoot the Hollow,
 *   on better arms for its wielders, on rebuilding, and on welcoming newcomers (tribe.ts).
 * - Works. Individuals make things of their own from the stores (works.ts).
 * - Groups. Tribes keep relations with one another (from old racial feuds and bonds, then from
 *   what happens): friends trade by caravan and send help against rifts and nests; rivals raid
 *   each other's stockpiles with warbands, and the raided tribe's wielders fight them off (campaigns.ts).
 * - Factions. Each tribe also belongs to whichever faction holds its realm (factions.ts). While
 *   two factions are at war their tribes send warbands to storm each other's realms, which
 *   change hands if the attackers can hold the stockpile.
 * - The Hollow hunt in packs: they muster at their rift, go for the weak and the isolated,
 *   pull back to heal when outmatched, drain stockpiles and crystals for essence, and with
 *   enough essence raise a nest that keeps spawning more of them until it is torn down (packs.ts).
 *
 * Every choice is a small utility calculation (needs against opportunities), re-made often,
 * so behaviour follows the state of the world rather than a script.
 */
import * as THREE from 'three';
import type { Actor } from '../actor';
import { Campaigns } from './campaigns';
import type { Ctx } from '../ctx';
import { type FactionDef, Factions, type FactionsSave, nativeFaction } from './factions';
import type { Hollow } from '../hollow/hollow';
import { seeded } from '../maths';
import { Pack } from '../hollow/packs';
import type { Person } from '../people/people';
import { attitude, HOMELANDS, type RaceId } from '../people/races';
import type { Realm } from '../land/realm';
import { RealmNodes, RES, type Res, type ResourceNode } from './resources';
import type { Simulation } from '../sim';
import { ARMS_LAST, CAP, type Caravan, TARGET, Tower, Tribe } from './tribe';
import { Works, type WorkSave } from './works';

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
  /** Warbands, raids and wars. */
  readonly campaigns: Campaigns;
  private factionT = 0;
  private poseT = 0;
  private bannerT = 0;

  constructor(private readonly ctx: Ctx, private readonly sim: Simulation) {
    this.works = new Works(ctx, sim, this);
    this.campaigns = new Campaigns(ctx, sim, this);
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
    this.campaigns.raiseColours();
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

  /** What grew where a venue now stands grows somewhere else instead. */
  clearGrounds(r: Realm): void {
    const rand = seeded(r.def.seed * 53 + 29);
    const stock = this.tribeOf(r).stockpile;
    for (const n of this.nodesIn(r)) {
      if (!r.paved(n.pos.x, n.pos.z, 1.8)) continue;
      const { x, z } = n.pos;
      r.obstacles.clear((s) => Math.hypot(s.x - x, s.z - z) < 0.01);
      for (let i = 0; i < 200; i++) {
        const p = r.randomPoint(16, rand);
        if (r.distToCenter(p) < 18 || r.paved(p.x, p.z, 2.5) || r.obstacles.blocked(p.x, p.z, 2.2, 0.5) || Math.hypot(stock.x - p.x, stock.z - p.z) < 10) continue;
        if (this.nodesIn(r).some((o) => o !== n && Math.hypot(o.pos.x - p.x, o.pos.z - p.z) < 6)) continue;
        n.pos.copy(p);
        n.dirty = true;
        break;
      }
      if (n.kind === 'wood') r.obstacles.add(n.pos.x, n.pos.z, 0.6);
      if (n.kind === 'stone') r.obstacles.add(n.pos.x, n.pos.z, 0.9 * n.size);
    }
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
      if (p.distanceTo(t.stockpile) < 30 || r.paved(p.x, p.z, 4)) continue;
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

  /** Whose side a realm is on. */
  side(r: Realm): FactionDef | null {
    return this.factions.holder(r.def.id);
  }

  // ---------------------------------------------------------------- tribes

  /** A tribe takes stock, every quarter of a minute or so. */
  private think(t: Tribe): void {
    this.settle(t);
    this.build(t);
    this.seekTrade(t);
    if (this.campaigns.muster(t)) return;
    // Feelings fade back toward the old ones, slowly.
    for (const [o, v] of t.relations) {
      const next = v + ((t.baseRel.get(o) ?? 0) - v) * 0.006;
      t.relations.set(o, next);
      o.relations.set(t, next);
    }
  }

  /** Newcomers settle where food is plentiful; hunger is news. */
  private settle(t: Tribe): void {
    const sim = this.sim;
    const now = sim.time;
    const citizens = sim.people.filter((p) => p.kind === 'citizen' && p.home === t.realm);
    // Newcomers settle where food is plentiful.
    if (t.store.food > 60 && t.grown < 6 && citizens.length < (t.realm.def.id === 'nexus' ? 42 : 21)) {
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
  }

  /** What the stores go on: arms for the wielders, and watchtowers. */
  private build(t: Tribe): void {
    const sim = this.sim;
    // Arms wear out with use, and are forged again: there is always work for the smiths.
    if (t.arms > 0 && Math.random() < 1 / ARMS_LAST) t.arms--;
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
  }

  /** Swap a surplus for a need with a friendly tribe. */
  private seekTrade(t: Tribe): void {
    const sim = this.sim;
    const now = sim.time;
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
      if (!r.contains(x, z, 10) || r.obstacles.blocked(x, z, 3, 1) || r.paved(x, z, 3)) continue;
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
    const spare = (r: Res) => Math.max(0, Math.min(c.amount, partner.store[r] - TARGET[r] * 0.5));
    // What they came for may have run out on the way: then whatever there is most of.
    let want = c.want ?? 'food';
    if (spare(want) < 1) want = RES.filter((r) => r !== c.kind).sort((a, b) => partner.surplus(b) - partner.surplus(a))[0];
    const back = spare(want);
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
      if (t.band) this.campaigns.update(t, dt);
      for (const tw of t.towers) tw.update(ctx, dt, this);
    }
    for (let i = this.packs.length - 1; i >= 0; i--) {
      const p = this.packs[i];
      p.update(ctx, dt, this);
      if (!p.alive && !p.spawning) this.packs.splice(i, 1);
    }
    // Training runs have no factions at war: every fight there must be the trainer's own.
    if (ctx.landscape && (this.factionT += dt) >= 5) {
      this.campaigns.politics(this.factionT);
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
    this.campaigns.raiseColours();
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
