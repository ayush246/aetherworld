/**
 * The simulation: its realms, everyone in them, time, and the rules all share (harm, death, duels,
 * news). The larger systems hang from it: society, rifts, things and deeds.
 */
import * as THREE from 'three';
import { Actor } from './actor';
import { Brains } from './people/brain';
import type { Ctx, EventKind, RealmView, SimEvent } from './ctx';
import { DayNight } from './nature/daynight';
import { Deeds } from './will/deeds';
import { Hollow, type HollowKind } from './hollow/hollow';
import { Land, SEA } from './land/land';
import { Minds } from './people/minds';
import { Minion, type MinionOpts } from './powers/minions';
import type { Pack } from './hollow/packs';
import { Person } from './people/people';
import { type Discipline, disciplineById, DISCIPLINES } from './powers/powers';
import { attitude, raceById } from './people/races';
import { Realm, type RealmDef } from './land/realm';
import { type RiftLog, Rifts } from './hollow/rifts';
import { type SavedPerson, type UniverseSave, WORLD } from './save';
import { Society, type SocietySave } from './society/society';
import { Things } from './things/things';
import { Outings } from './society/outings';
import { Ventures } from './society/ventures';
import { Lairs } from './hollow/lairs';
import { APART, descent, LINKS, wayTo } from './land/apart';
import { SEA_LEVEL } from './land/place';
import { Wilds } from './land/wilds';
import { BOUNTY, EDGE, fameOf, glory } from './people/renown';
import type { SavedVenue } from './land/venue-plan';

/** Evens out sparring: share of spar damage by discipline, set with tools/duels.mjs for the networks of generation 564 (measure again after training). */
const SPAR_EDGE: Record<string, number> = { wildcaller: 1.03, phantom: 1.04, psychic: 1.02, elemental: 1.03, arcane: 1.04, engineer: 1.03 };

/** A spar ends when someone is down to this share of their health. */
const SPAR_END = 0.32;

/** Counters for the balance tool (read via window.__aether.sim.stats). */
export interface SimStats {
  hollowKills: Record<string, number>;
  damage: Record<string, number>;
  casts: Record<string, number>;
  ultimates: Record<string, number>;
  spars: Record<string, { wins: number; losses: number }>;
  deaths: Record<string, Record<string, number>>;
  rifts: RiftLog[];
}

export interface Hotspot {
  pos: THREE.Vector3;
  weight: number;
  actor: Actor | null;
  realm: Realm | null;
  /** How to film it, when it is too big for an ordinary shot. */
  view?: HotView;
}

export interface HotView {
  dist: number;
  height: number;
  caption: string;
}

const _v = new THREE.Vector3();
const _near = new THREE.Vector3();
const _seg = new THREE.Line3();

export class Simulation {
  readonly realms: Realm[] = [];
  /** Those that are part of the land; the others are under the sea, in the sky or under the ground (apart.ts). */
  readonly grounded: Realm[] = [];
  nexus!: Realm;
  /** The seas, mountains, rivers and roads between the realms. */
  land!: Land;
  readonly people: Person[] = [];
  readonly hollow: Hollow[] = [];
  /** Summoned creatures and illusions fighting for people. */
  readonly minions: Minion[] = [];
  readonly actors: Actor[] = [];
  readonly events: SimEvent[] = [];
  readonly hotspots: Hotspot[] = [];
  /** Where the Hollow come through. */
  readonly rifts = new Rifts(this);
  defeated = 0;
  time = 0;
  /** Learned combat tactics, one network per discipline (loaded by tactics.ts). */
  readonly brains = new Brains();
  /** What the fighters go on learning from real fights (absent while training). */
  minds: Minds | null = null;
  /** The universe's day: sun, moon, and what people do in the dark. */
  readonly day = new DayNight();
  readonly stats: SimStats = { hollowKills: {}, damage: {}, casts: {}, ultimates: {}, spars: {}, deaths: {}, rifts: [] };
  private nextEvent = 1;
  private lastCitizenEvent = -99;
  private ctx!: Ctx;
  /** Tribes, resources, warbands and Hollow packs. */
  society!: Society;
  /** Loose things, and what people do of their own accord. */
  things!: Things;
  deeds!: Deeds;
  /** What goes on at the markets, taverns, theatres and arenas. */
  outings!: Outings;
  /** The open country between the realms, what lurks in it, and who goes there. */
  wilds!: Wilds;
  lairs!: Lairs;
  ventures!: Ventures;

  // ------------------------------------------------------------ setup

  /** `saved`: the universe that is to be continued, if any. Its venues stand where they stood, and new ones keep clear of what people have built. */
  buildRealms(ctx: Ctx, saved: UniverseSave | null = null): void {
    this.ctx = ctx;
    // How far out the two rings of realms stand, and where they stood when they were floating islands.
    const [ring, farRing] = [900, 1750];
    const [wasRing, wasFar] = [430, 800];
    const themed: [RealmDef['id'], string, string, number, string, string, number, number, number][] = [
      ['ember', 'Ember Wastes', 'Realm of Elemental Fury', 0xff7a2f, '#ff8a3d', 'elemental', 48, 112, 35],
      ['mind', 'Mindscape Spires', 'Realm of the Psychic', 0xff4fd8, '#ff6fe0', 'psychic', 26, 100, -45],
      ['arcane', 'Starweave Grove', 'Realm of the Arcane', 0x6aa8ff, '#7fb4ff', 'arcane', 16, 118, 60],
      ['forge', 'Iron Foundry', 'Realm of the Engineers', 0xffb13b, '#ffbe55', 'engineer', 22, 108, -20],
      ['umbra', 'Umbral Reach', 'Realm of the Void', 0xa64dff, '#b36bff', 'void', 30, 96, 18],
    ];
    this.nexus = new Realm({
      id: 'nexus', name: 'The Nexus', subtitle: 'Heart of the Universe', color: 0x4fd8ff, css: '#6fe2ff',
      center: new THREE.Vector3(0, 0, 0), was: new THREE.Vector3(0, 0, 0), radius: 112, discipline: null, seed: 11,
    });
    this.realms.push(this.nexus);
    themed.forEach(([id, name, subtitle, color, css, disc, y, radius, wasY], i) => {
      const a = (i / themed.length) * Math.PI * 2 - Math.PI / 2;
      this.realms.push(new Realm({
        id, name, subtitle, color, css, discipline: disc, radius, seed: 100 + i * 37,
        center: new THREE.Vector3(Math.cos(a) * ring, y, Math.sin(a) * ring),
        was: new THREE.Vector3(Math.cos(a) * wasRing, wasY, Math.sin(a) * wasRing),
      }));
    });
    // The outer ring: five more realms, each sitting between two inner ones.
    const far: [RealmDef['id'], string, string, number, string, string, number, number, number][] = [
      ['citadel', 'Aegis Citadel', 'Realm of the Bulwark', 0xffd86a, '#ffdf80', 'bastion', 44, 110, 70],
      ['mirage', 'Mirage Expanse', 'Realm of Illusions', 0x33ffd1, '#5dffd9', 'phantom', 12, 104, -30],
      ['circuit', 'Velocity Circuit', 'Realm of Speed', 0xd4ff3a, '#dcff5a', 'tempo', 8, 108, 30],
      ['shatter', 'Shatterpeak', 'Realm of Resonance', 0xdfe8ff, '#eef3ff', 'seismic', 120, 112, -60],
      ['wild', 'Wildheart Vale', 'Realm of Summoners', 0x4dff7a, '#6bff8f', 'wildcaller', 26, 116, 10],
    ];
    far.forEach(([id, name, subtitle, color, css, disc, y, radius, wasY], i) => {
      const a = ((i + 0.5) / far.length) * Math.PI * 2 - Math.PI / 2;
      this.realms.push(new Realm({
        id, name, subtitle, color, css, discipline: disc, radius, seed: 400 + i * 53,
        center: new THREE.Vector3(Math.cos(a) * farRing, y, Math.sin(a) * farRing),
        was: new THREE.Vector3(Math.cos(a) * wasFar, wasY, Math.sin(a) * wasFar),
      }));
    });
    // Gates: inner realms link to the Nexus and their ring neighbours; each outer realm
    // links to the two inner realms beside it.
    const pairs: [Realm, Realm][] = [];
    const inner = this.realms.slice(1, 1 + themed.length);
    const outer = this.realms.slice(1 + themed.length);
    for (let i = 0; i < inner.length; i++) {
      pairs.push([inner[i], this.nexus]);
      pairs.push([inner[i], inner[(i + 1) % inner.length]]);
    }
    for (let i = 0; i < outer.length; i++) {
      pairs.push([outer[i], inner[i]]);
      pairs.push([outer[i], inner[(i + 1) % inner.length]]);
    }
    for (const [a, b] of pairs) {
      a.addGate(b);
      b.addGate(a);
    }
    this.grounded.push(...this.realms);
    // Those that are not on the land know of their gates from the start. The others open theirs when all else is in place.
    for (const def of APART) {
      const r = new Realm(def);
      for (const id of LINKS[def.id]) r.addGate(this.realmById(id)!);
      this.realms.push(r);
    }
    const past = (saved?.world ?? 1) >= WORLD ? saved : null;
    for (const r of this.realms) {
      const t = past?.society?.tribes?.[r.def.id] as SocietySave['tribes'][string] | undefined;
      const keep = [...(t?.towers ?? []).map(([x, z]) => ({ x, z, r: 4 })), ...(t?.works ?? []).map((w) => ({ x: w.x, z: w.z, r: 4 }))];
      r.build(ctx.scene, keep.filter((k) => Number.isFinite(k.x + k.z)), past?.venues?.[r.def.id]);
    }
    // The land that joins them, and a road or sea lane for every pair of gates.
    this.land = new Land(this.grounded.map((r) => ({
      id: r.def.id, x: r.center.x, z: r.center.z, y: r.center.y, R: r.radius,
      rim: (x, z) => r.ground(x, z),
      gates: r.gates.map((g) => ({ to: g.dest.def.id, x: g.pos.x, z: g.pos.z, dx: g.dir.x, dz: g.dir.z })),
    })));
    for (const r of this.grounded) r.outside = (x, z) => this.land.height(x, z);
    for (const route of this.land.routes) ctx.universe.connect(this.realmById(route.a)!, this.realmById(route.b)!, route);
    this.society = new Society(ctx, this);
    for (const r of this.realms) {
      r.openVenues();
      this.society.clearGrounds(r);
    }
    this.openGates(ctx, past);
    this.things = new Things(ctx, this);
    this.deeds = new Deeds(ctx, this);
    this.outings = new Outings(ctx, this);
    this.wilds = new Wilds(this.land, this.grounded);
    this.lairs = new Lairs(ctx, this, this.wilds);
    this.ventures = new Ventures(ctx, this, this.wilds);
  }

  /** Gates from the land to the realms that are not on it, clear of all that people have built, and the ways between. */
  private openGates(ctx: Ctx, past: UniverseSave | null): void {
    for (const r of this.realms) {
      for (const id of LINKS[r.def.id] ?? []) {
        const to = this.realmById(id)!;
        const t = past?.society?.tribes?.[id] as SocietySave['tribes'][string] | undefined;
        const tribe = this.society.tribeOf(to);
        const keep = [
          ...(t?.towers ?? []).map(([x, z]) => ({ x, z, r: 3 })), ...(t?.works ?? []).map((w) => ({ x: w.x, z: w.z, r: 4 })),
          ...this.society.nodesIn(to).map((n) => ({ x: n.pos.x, z: n.pos.z, r: n.bulk })), { x: tribe.stockpile.x, z: tribe.stockpile.z, r: 7 },
        ];
        if (to.addLateGate(r, keep)) ctx.universe.connect(r, to, wayTo(r, to, (x, z) => this.land.surface(x, z)));
        else r.gates.splice(r.gates.findIndex((g) => g.dest === to), 1);
      }
    }
  }

  populate(ctx: Ctx): void {
    for (const r of this.realms) r.openDoors();
    for (const r of this.realms) {
      const disc = r.def.discipline ? disciplineById(r.def.discipline) : null;
      if (disc) {
        const m = new Person(ctx, 'mentor', r, disc);
        m.teleport(this.ground(r, r.shrine));
        this.add(m);
        for (let i = 0; i < 6; i++) this.spawnPerson(ctx, 'wielder', r, disc);
        for (let i = 0; i < 15; i++) this.spawnPerson(ctx, 'citizen', r, null);
      } else if (r.def.crafts) {
        for (const id of r.def.crafts) this.spawnPerson(ctx, 'wielder', r, disciplineById(id));
        for (let i = 0; i < 12; i++) this.spawnPerson(ctx, 'citizen', r, null);
      } else {
        for (const d of DISCIPLINES) this.spawnPerson(ctx, 'wielder', r, d);
        for (let i = 0; i < 36; i++) this.spawnPerson(ctx, 'citizen', r, null);
      }
      // Some residents work: a merchant at every stall, two guards at a castle's gates.
      const locals = this.people.filter((p) => p.kind === 'citizen' && p.home === r);
      const jobs = [...r.spotsOf('vendor'), ...r.spotsOf('post').slice(0, 2)];
      jobs.forEach((s, i) => locals[i]?.setJob(s));
    }
    this.event('life', 'The universe awakens. Observers welcome.', '#6fe2ff', this.nexus);
  }

  /** A newcomer joins a realm's tribe, arriving through one of its gates. */
  spawnCitizen(r: Realm): Person {
    const p = this.spawnPerson(this.ctx, 'citizen', r, null);
    if (r.gates.length) {
      const g = r.gates[Math.floor(Math.random() * r.gates.length)];
      const at = g.pos.clone().addScaledVector(g.dir, -4);
      at.y = r.height(at.x, at.z);
      p.teleport(at);
    }
    return p;
  }

  /** A Hollow appears (from a rift or a nest), optionally as part of a pack. */
  spawnHollow(kind: HollowKind, realm: Realm, pos: THREE.Vector3, pack: Pack | null, quiet = false): Hollow {
    const h = new Hollow(this.ctx, kind, realm, pos);
    h.yaw = Math.random() * Math.PI * 2;
    h.pack = pack;
    if (pack) pack.members.push(h);
    this.add(h);
    if (!quiet) this.ctx.glow.emit({ pos: pos.clone().setY(pos.y + 1.5), count: 30, speed: 4, color: 0xff2a4a, color2: 0x220008, size: 0.4, life: 0.6, intensity: 3 });
    return h;
  }

  private spawnPerson(ctx: Ctx, kind: 'wielder' | 'citizen', r: Realm, disc: (typeof DISCIPLINES)[number] | null): Person {
    const p = new Person(ctx, kind, r, disc);
    p.teleport(r.randomPoint(14));
    p.yaw = Math.random() * Math.PI * 2;
    this.add(p);
    return p;
  }

  /** Whether a realm could do with another fighter: a few more than it began with. */
  roomToTrain(r: Realm): boolean {
    let n = 0;
    for (const p of this.people) if (p.home === r && (p.kind === 'wielder' || p.drill)) n++;
    return n < (r.def.crafts?.length ?? (r.def.discipline ? 6 : DISCIPLINES.length)) + 3;
  }

  schoolOf(id: string): Discipline | undefined {
    return disciplineById(id);
  }

  /** What somebody would learn in a realm: its own discipline, or at the Nexus whichever has fewest there. */
  schoolFor(r: Realm): Discipline {
    const own = r.def.discipline && disciplineById(r.def.discipline);
    if (own) return own;
    const count = (d: Discipline) => this.people.filter((p) => p.home === r && (p.discipline === d || p.drill?.disc === d.id)).length + Math.random() * 0.5;
    return DISCIPLINES.map((d) => ({ d, n: count(d) })).sort((a, b) => a.n - b.n)[0].d;
  }

  /** Somebody has become a wielder: they fight by what their discipline has learned. */
  enlist(p: Person): void {
    if (!p.discipline) return;
    p.brainSlot = Simulation.brainSlotOf(p.discipline.id);
    this.minds?.enrol(p.discipline.id, p);
  }

  add(a: Person | Hollow): void {
    if (a instanceof Person) {
      this.people.push(a);
      if (a.discipline) a.brainSlot = Simulation.brainSlotOf(a.discipline.id);
    } else this.hollow.push(a);
    this.actors.push(a);
  }

  private ground(r: Realm, p: THREE.Vector3): THREE.Vector3 {
    return new THREE.Vector3(p.x, r.height(p.x, p.z), p.z);
  }

  // ------------------------------------------------------------ queries

  realmAt(p: THREE.Vector3): Realm | null {
    for (const r of this.realms) {
      if (r.distToCenter(p) < r.radius && r.holds(p.y)) return r;
    }
    return null;
  }

  /** Height of whatever is under a point anywhere in the world: a realm, open land or water. `y`: about how high the point is, as there are realms over and under others. */
  heightAt(x: number, z: number, y = 0): number {
    for (const r of this.realms) {
      if ((x - r.center.x) ** 2 + (z - r.center.z) ** 2 < r.radius * r.radius && (!r.def.place || r.holds(y))) return r.footing(x, z);
    }
    if (y < SEA_LEVEL) for (const r of this.realms) {
      const bed = r.bed(x, z);
      if (bed !== null) return bed;
    }
    return this.land.surface(x, z);
  }

  /** The lowest the camera may go. It can dive to a realm under the sea, and follow people down to one under the ground. */
  floorAt(x: number, z: number, y: number): number {
    for (const r of this.realms) {
      if (r.def.place === 'sea') {
        const bed = r.bed(x, z);
        if (bed !== null) return r.distToCenter(_v.set(x, y, z)) < r.radius ? r.footing(x, z) : bed;
      } else if (r.def.place === 'cave') {
        const d = this.descent(r);
        if (Math.hypot(x - d.x, z - d.z) < d.r - 1.5) return d.foot - 5;
        if (y < SEA_LEVEL && r.distToCenter(_v.set(x, y, z)) < r.radius + 100) return r.footing(x, z);
      }
    }
    return this.heightAt(x, z, y);
  }

  private readonly shafts = new Map<Realm, ReturnType<typeof descent>>();
  private descent(r: Realm): ReturnType<typeof descent> {
    let d = this.shafts.get(r);
    if (!d) this.shafts.set(r, (d = descent(r)));
    return d;
  }

  /** The realm whose cavern, tunnels or shaft a point is in, if any. */
  cavernAt(p: THREE.Vector3): Realm | null {
    if (p.y > SEA_LEVEL) return null;
    return this.realms.find((r) => r.def.place === 'cave' && r.distToCenter(p) < r.radius + 100) ?? null;
  }

  /** Moves a point that has got into the rock round a cavern back to the inside of it, or of the tunnels to it. */
  keepInside(p: THREE.Vector3): void {
    const r = this.cavernAt(p);
    if (!r) return;
    const { x, z, r: wide, foot, tunnels } = this.descent(r);
    const off = Math.hypot(p.x - x, p.z - z);
    if (off < wide + 4 && p.y > foot + 6) {
      const k = Math.min(1, (wide - 1.6) / Math.max(off, 1e-3));
      p.x = x + (p.x - x) * k;
      p.z = z + (p.z - z) * k;
      return;
    }
    const d = r.distToCenter(p);
    if (d > r.radius - 1.5) {
      let near = 14 * 14;
      let at: THREE.Vector3 | null = null;
      for (const line of tunnels) {
        for (let i = 1; i < line.length; i++) {
          const q = _seg.set(line[i - 1], line[i]).closestPointToPoint(p, true, _near);
          const dd = q.distanceToSquared(p);
          if (dd < near) {
            near = dd;
            at = _v.copy(q);
          }
        }
      }
      if (at) {
        if (near > 16) p.sub(at).setLength(4).add(at);
        return;
      }
      const k = (r.radius - 1.5) / d;
      p.x = r.center.x + (p.x - r.center.x) * k;
      p.z = r.center.z + (p.z - r.center.z) * k;
    }
    p.y = Math.min(p.y, r.roof(p.x, p.z) - 3);
  }

  realmById(id: string): Realm | undefined {
    return this.realms.find((r) => r.def.id === id);
  }

  private hops: Map<Realm, Map<Realm, Realm>> | null = null;

  /** The neighbouring realm to travel to next on the shortest gate path from `from` to `to`. */
  nextHop(from: Realm, to: Realm): Realm | null {
    if (from === to) return null;
    if (!this.hops) {
      this.hops = new Map();
      for (const src of this.realms) {
        const first = new Map<Realm, Realm>();
        const queue: Realm[] = [];
        for (const g of src.gates) {
          if (!first.has(g.dest)) {
            first.set(g.dest, g.dest);
            queue.push(g.dest);
          }
        }
        while (queue.length) {
          const r = queue.shift()!;
          for (const g of r.gates) {
            if (g.dest === src || first.has(g.dest)) continue;
            first.set(g.dest, first.get(r)!);
            queue.push(g.dest);
          }
        }
        this.hops.set(src, first);
      }
    }
    return this.hops.get(from)?.get(to) ?? null;
  }

  // ------------------------------------------------------------ minions

  summonMinion(ctx: Ctx, o: MinionOpts, at: THREE.Vector3): Minion {
    const m = new Minion(ctx, o, at);
    this.minions.push(m);
    this.actors.push(m);
    return m;
  }

  hostilesNear(src: Actor, pos: THREE.Vector3, r: number): Actor[] {
    const out: Actor[] = [];
    for (const a of this.actors) {
      if (!src.hostileTo(a)) continue;
      const rr = r + a.radius;
      if (a.center.distanceToSquared(pos) < rr * rr) out.push(a);
    }
    return out;
  }

  nearestHostile(src: Actor, pos: THREE.Vector3, r: number, exclude?: Set<Actor>): Actor | null {
    let best: Actor | null = null;
    let bd = r * r;
    for (const a of this.actors) {
      if (exclude?.has(a) || !src.hostileTo(a)) continue;
      const d = a.center.distanceToSquared(pos);
      if (d < bd) {
        bd = d;
        best = a;
      }
    }
    return best;
  }

  /**
   * Like nearestHostile, but only the other team: summons and turrets never join a spar,
   * which is a personal contest between two wielders.
   */
  nearestEnemy(src: Actor, pos: THREE.Vector3, r: number): Actor | null {
    let best: Actor | null = null;
    let bd = r * r;
    for (const a of this.actors) {
      if (a.team === src.team || !src.hostileTo(a)) continue;
      const d = a.center.distanceToSquared(pos);
      if (d < bd) {
        bd = d;
        best = a;
      }
    }
    return best;
  }

  // ------------------------------------------------------------ combat

  /** How hard a discipline hits in spars: kept even by what happens in them (minds.ts), as measured where nobody learns. */
  private edge(disc: string): number {
    return this.minds?.edge(disc) ?? SPAR_EDGE[disc] ?? 1;
  }

  hurt(target: Actor, amount: number, src: Actor | null, o: { color?: string; knock?: THREE.Vector3; silent?: boolean } = {}): void {
    if (!target.alive || target.hidden || amount <= 0) return;
    const duel = !!src && src.duelWith === target && target.duelWith === src;
    if (src && src !== target && src.team === target.team && !duel) {
      // Friendly (e.g. lingering burn from a finished spar): ignore.
      if (target.burn > 0) target.burn = 0;
      return;
    }
    if (target.invuln > 0) return;
    // ±15% per hit, so fights aren't decided by exact hit-count breakpoints.
    amount *= 0.85 + Math.random() * 0.3;
    if (duel) amount *= 0.45 * this.edge((src as Person).discipline?.id ?? '');
    // Forged arms: a tribe's wielders hit the Hollow harder and take less from them.
    if (!duel && this.society) {
      if (src instanceof Person && target instanceof Hollow) amount *= (1 + 0.08 * this.society.tribeOf(src.home).arms) * (1 + EDGE * src.gear);
      else if (src instanceof Hollow && target instanceof Person && target.isWielder) amount *= 1 - 0.05 * this.society.tribeOf(target.home).arms;
      // The Hollow drink a little of every wound they deal: essence toward a nest.
      if (src instanceof Hollow && src.pack && target instanceof Person) src.pack.essence += amount * 0.035;
    }
    if (src && target instanceof Hollow) amount *= target.ward(src);
    if (target.armor > 0) amount *= 1 - Math.min(0.9, target.armor);
    if (target.shield > 0) {
      const absorbed = Math.min(target.shield, amount);
      target.shield -= absorbed;
      amount -= absorbed;
      if (absorbed > 0 && Math.random() < 0.5) {
        this.ctx.glow.emit({ pos: target.center, count: 6, spread: 1, speed: 2, color: 0xaed0ff, size: 0.3, life: 0.3, intensity: 3 });
      }
    }
    if (src) target.lastHurtBy = src;
    target.hurtT = 0;
    target.flash = 0.15;
    target.showHp();
    if (o.knock) {
      // Spars are controlled bouts: much less knockback, so melee fighters are not
      // bounced out of reach by every hit.
      const k = (target.radius > 1 ? 0.3 : 1) * (duel ? 0.35 : 1);
      target.vel.addScaledVector(o.knock, k);
      if (o.knock.y * k > 3 && !target.held) {
        target.airborne = true;
        target.vel.y = Math.max(target.vel.y, o.knock.y * k);
      }
    }
    if (amount <= 0) return;
    if (src instanceof Person && src.discipline && !duel) {
      const d = this.stats.damage;
      d[src.discipline.id] = (d[src.discipline.id] ?? 0) + Math.min(amount, target.hp);
    }
    target.hp -= amount;
    if (!o.silent && amount >= 1 && target.center.distanceTo(this.ctx.camera.position) < 70) {
      _v.copy(target.center);
      _v.y += target.height * 0.6;
      this.ctx.labels.number(_v, String(Math.round(amount)), o.color ?? '#ffffff', amount >= 40);
    }
    if (duel && target.hp < target.maxHp * SPAR_END) {
      target.hp = target.maxHp * SPAR_END;
      this.endDuel(src as Person, target as Person, src as Person);
      return;
    }
    if (target.hp <= 0) this.kill(target, src);
  }

  kill(target: Actor, src: Actor | null, quiet = false, cause?: 'void' | 'starved'): void {
    if (!target.alive) return;
    target.hp = 0;
    if (src && src !== target && src.team !== target.team) src.kills++;
    const st = this.stats;
    if (target instanceof Person) {
      const why = cause ?? (src instanceof Hollow ? 'hollow' : src instanceof Person ? 'person' : 'other');
      const row = (st.deaths[target.kind] ??= {});
      row[why] = (row[why] ?? 0) + 1;
      // The Hollow feed on those they fell: essence toward a nest.
      if (src instanceof Hollow && src.pack) src.pack.essence += target.kind === 'citizen' ? 6 : 10;
    } else if (target instanceof Hollow) {
      const key = src instanceof Person && src.discipline ? src.discipline.id : 'other';
      st.hollowKills[key] = (st.hollowKills[key] ?? 0) + 1;
    }
    if (target instanceof Person) {
      target.die(this.ctx);
      if (quiet) return;
      if (target.kind !== 'citizen') {
        const by = src && src !== target ? (src instanceof Person ? ` by ${src.name}` : ` by a ${src.name}`) : '';
        this.event('fall', `${target.name} was derezzed${by}`, '#ff5a6e', target.realm);
        this.ping(target.center, 5, null, target.realm);
      } else if (this.time - this.lastCitizenEvent > 8) {
        this.lastCitizenEvent = this.time;
        this.event('fall', `Citizen ${target.name} was derezzed in ${target.realm.def.name}`, '#ff8a9a', target.realm);
      }
    } else if (target instanceof Minion) {
      target.die(this.ctx);
    } else if (target instanceof Hollow) {
      target.die(this.ctx);
      this.defeated++;
      if (target.kind === 'nest') this.society.onNestRazed(target, src);
      if (src instanceof Person) {
        this.deeds.rescued(src, target);
        src.refreshTitle();
        this.reward(src, target);
        if (target.great && target.kind !== 'nest') this.event('combat', `${src.name} felled ${/^[AEIOU]/.test(target.name) ? 'an' : 'a'} ${target.name}`, src.css, target.realm);
      }
      this.ping(target.center, target.great ? 6 : 1.5, null, target.realm);
    }
  }

  /** There is a bounty on everything that comes out of a rift, and a name to be made. */
  private reward(p: Person, target: Hollow): void {
    const [coins, fame] = BOUNTY[target.kind];
    const was = fameOf(p.fame);
    p.earn(coins, fame);
    const now = fameOf(p.fame);
    if (now !== was && p.fame >= 180) this.event('life', `${p.name} is ${now.toLowerCase()} throughout the realms`, p.css, p.realm);
  }

  /** Thrown into deep water: nobody swims back from that. */
  lostAtSea(a: Actor): void {
    if (!a.alive) return;
    const by = a.lastHurtBy;
    const sky = a.realm.def.place === 'sky';
    if (a instanceof Person) {
      const who = by instanceof Person ? ` by ${by.name}` : by ? ` by a ${by.name}` : '';
      this.event('fall', `${a.name} ${sky ? 'fell from the sky' : 'was swept out to sea'}${who}`, '#ff5a6e', a.realm);
      this.ping(a.center, 5, null, a.realm);
    } else if (by instanceof Person) {
      this.event('combat', `${by.name} hurled a ${a.name} ${sky ? 'out of the sky' : 'into the sea'}`, by.css, a.realm);
    }
    if (!sky) this.ctx.smoke.emit({ pos: a.pos.clone().setY(SEA), count: 24, speed: 4, spread: 0.6, vel: new THREE.Vector3(0, 5, 0), color: 0xcfe0ee, size: 0.5, sizeEnd: 1.4, life: 0.9, gravity: 12 });
    this.kill(a, by, a instanceof Person, 'void');
  }

  /** Whether the Hollow are, or are about to be, loose in a realm. */
  besieged(r: Realm): boolean {
    return this.rifts.list.some((x) => x.realm === r && x.toSpawn.length > 0) || this.hollow.some((h) => h.alive && h.realm === r);
  }

  /** What has been put up on the spars now being fought. */
  private readonly stakes = new Map<Person, number>();

  activeDuels(): number {
    let n = 0;
    for (const p of this.people) if (p.duelWith && p.alive) n++;
    return n / 2;
  }

  /** `billed`: how it is announced, when it is a bout before a crowd. */
  startDuel(a: Person, b: Person, raid = false, billed?: string): void {
    a.beginSpar(b, this.time, raid);
    b.beginSpar(a, this.time, raid);
    if (raid) {
      this.event('combat', `${a.name} stood against raider ${b.name}`, a.css, a.realm);
      this.ping(a.pos.clone().lerp(b.pos, 0.5), 7, a, a.realm);
      return;
    }
    const coins = a.stakeWith(b);
    this.stakes.set(a, coins).set(b, coins);
    if (billed) {
      this.event('show', billed, a.css, a.realm);
      return;
    }
    const feud = attitude(a.race.id, b.race.id) < 0;
    this.event(
      'duel',
      feud
        ? `Old feud: ${a.name} the ${a.race.name} challenged ${b.name} the ${b.race.name}`
        : `${a.name} challenged ${b.name} to a spar${coins ? ` for ${coins} coins` : ''}`,
      a.css,
      a.realm,
    );
    this.ping(a.pos.clone().lerp(b.pos, 0.5), 7, a, a.realm);
  }

  endDuel(a: Person, b: Person, winner: Person | null): void {
    if (a.duelWith !== b && b.duelWith !== a) return;
    const raid = a.raidDuel || b.raidDuel;
    a.endSpar();
    b.endSpar();
    if (!winner) return;
    const loser = winner === a ? b : a;
    // A spar ends at a third of the loser's health: how much more than that the winner has left.
    const lead = (winner.hp / winner.maxHp - SPAR_END) / (1 - SPAR_END);
    if (raid) {
      loser.burn = 0;
      this.society.campaigns.onRaidDuel(winner, loser);
      this.ping(winner.center, 4, winner, winner.realm);
      return;
    }
    const sp = this.stats.spars;
    if (winner.discipline && loser.discipline) {
      (sp[winner.discipline.id] ??= { wins: 0, losses: 0 }).wins++;
      (sp[loser.discipline.id] ??= { wins: 0, losses: 0 }).losses++;
      this.minds?.spar(winner, loser, lead);
    }
    this.deeds.sparred(winner, loser);
    // A little money changes hands, and a little glory.
    const won = Math.min(loser.purse, this.stakes.get(winner) ?? 0);
    loser.purse -= won;
    winner.earn(won, glory(winner.fame, loser.fame));
    this.stakes.delete(winner);
    this.stakes.delete(loser);
    winner.wins++;
    winner.refreshTitle();
    loser.burn = 0;
    if (this.outings.decided(winner, loser)) return;
    this.event('duel', `${winner.name} bested ${loser.name} in a spar`, winner.css, winner.realm);
    this.ping(winner.center, 4, winner, winner.realm);
  }

  // ------------------------------------------------------------ events & interest

  event(kind: EventKind, text: string, color: string, realm: Realm | null): void {
    this.events.unshift({ id: this.nextEvent++, time: this.time, kind, text, color, realm: realm?.def.name ?? '' });
    if (this.events.length > 50) this.events.length = 50;
  }

  ping(pos: THREE.Vector3, weight: number, actor: Actor | null = null, realm: Realm | null = null, view?: HotView): void {
    for (const h of this.hotspots) {
      if (h.pos.distanceToSquared(pos) < 400) {
        h.weight = Math.min(40, h.weight + weight);
        h.pos.lerp(pos, 0.3);
        if (actor) h.actor = actor;
        if (view) h.view = view;
        return;
      }
    }
    this.hotspots.push({ pos: pos.clone(), weight, actor, realm: realm ?? actor?.realm ?? this.realmAt(pos), view });
  }

  private timers: { at: number; fn: () => void }[] = [];

  /** Schedule fn after `sec` seconds of simulation time. */
  later(sec: number, fn: () => void): void {
    this.timers.push({ at: this.time + sec, fn });
  }

  private runTimers(): void {
    if (!this.timers.length) return;
    const due = this.timers.filter((t) => t.at <= this.time);
    if (!due.length) return;
    this.timers = this.timers.filter((t) => t.at > this.time);
    for (const t of due) t.fn();
  }

  // ------------------------------------------------------------ update

  /** Network slot of a discipline: its index in DISCIPLINES. */
  static brainSlotOf(id: string): number {
    return DISCIPLINES.findIndex((d) => d.id === id);
  }

  /** From now on the fighters learn from what happens to them. Call before restoring a save. */
  startLearning(): void {
    const members = DISCIPLINES.map((d) => this.people.filter((p) => p.kind === 'wielder' && p.discipline === d));
    this.minds = new Minds(this.brains.generation, DISCIPLINES.map((d) => ({ id: d.id, name: d.name, css: d.css, powers: d.abilities.map((a) => a.name) })), members, SPAR_EDGE);
    this.minds.onLesson = (id) => {
      const d = disciplineById(id);
      if (d) this.event('life', `The ${d.name} wielders learned from their fights`, d.css, null);
    };
  }

  update(dt: number): void {
    const ctx = this.ctx;
    this.time += dt;
    Actor.plans = 2;
    this.day.update(this.time);
    this.brains.update(dt);
    this.runTimers();
    this.rifts.update(this.ctx, dt);

    for (const p of this.people) p.update(ctx, dt);
    this.society.update(dt);
    this.deeds.company.update();
    this.outings.update(dt);
    this.lairs.update(dt);
    this.ventures.update(dt);
    this.things.update(dt);
    for (let i = this.minions.length - 1; i >= 0; i--) {
      const m = this.minions[i];
      m.update(ctx, dt);
      if (!m.alive) {
        m.die(ctx);
        this.minions.splice(i, 1);
        this.actors.splice(this.actors.indexOf(m), 1);
      }
    }
    for (let i = this.hollow.length - 1; i >= 0; i--) {
      const h = this.hollow[i];
      h.update(ctx, dt);
      if (!h.alive && h.gone > 2) {
        h.dispose(ctx);
        this.hollow.splice(i, 1);
        this.actors.splice(this.actors.indexOf(h), 1);
        // Let go of the body: nobody should keep pointing at it.
        for (const p of this.people) {
          if (p.target === h) p.target = null;
          if (p.lastHurtBy === h) p.lastHurtBy = null;
        }
      }
    }
    this.separate();
    for (let i = this.hotspots.length - 1; i >= 0; i--) {
      const h = this.hotspots[i];
      h.weight *= Math.exp(-dt * 0.35);
      if (h.actor && h.actor.alive && !h.actor.hidden) h.pos.lerp(h.actor.center, Math.min(1, dt * 2));
      if (h.weight < 0.3) this.hotspots.splice(i, 1);
    }
  }

  private readonly crowd: Actor[] = [];

  /** Cheap pairwise push-apart so crowds don't overlap. */
  private separate(): void {
    // Realm by realm from west to east: only the next few along can be close enough to touch.
    const list = this.crowd;
    list.length = 0;
    let widest = 0;
    for (const a of this.actors) {
      if (!a.alive || a.hidden || a.airborne || a.held || a.perched) continue;
      list.push(a);
      widest = Math.max(widest, a.radius);
    }
    list.sort((a, b) => (a.realm === b.realm ? a.pos.x - b.pos.x : a.realm.def.seed - b.realm.def.seed));
    const n = list.length;
    for (let i = 0; i < n; i++) {
      const a = list[i];
      for (let j = i + 1; j < n; j++) {
        const b = list[j];
        if (b.realm !== a.realm) break;
        const dx = b.pos.x - a.pos.x;
        // (Half a metre to spare, as people are pushed about along the way.)
        if (dx > a.radius + widest + 0.5) break;
        const dz = b.pos.z - a.pos.z;
        const min = a.radius + b.radius;
        const d2 = dx * dx + dz * dz;
        if (d2 >= min * min || d2 < 1e-6) continue;
        const d = Math.sqrt(d2);
        const push = (min - d) * 0.5;
        const wa = b.radius / min;
        const wb = a.radius / min;
        a.pos.x -= (dx / d) * push * wa * 2;
        a.pos.z -= (dz / d) * push * wa * 2;
        b.pos.x += (dx / d) * push * wb * 2;
        b.pos.z += (dz / d) * push * wb * 2;
      }
    }
    // Nobody stands inside walls, houses or rocks (crowd pushing included).
    for (const a of list) {
      a.realm.obstacles.pushOut(a.pos, a.girth);
    }
  }

  // ------------------------------------------------------------ persistence

  serialize(): UniverseSave {
    return {
      version: 1,
      world: WORLD,
      savedAt: Date.now(),
      simTime: this.time,
      riftsOpened: this.rifts.opened,
      defeated: this.defeated,
      realms: this.realms.map((r) => ({ id: r.def.id, name: r.def.name, css: r.def.css })),
      people: this.people.map((p) => p.toSave()),
      events: this.events.map(({ time, kind, text, color, realm }) => ({ time, kind, text, color, realm })),
      ruins: Object.fromEntries(this.realms.map((r) => [r.def.id, r.structures.save()] as const).filter(([, list]) => list.length)),
      society: this.society.save(),
      venues: Object.fromEntries(this.realms.map((r) => [r.def.id, r.venues.map((v): SavedVenue => [v.kind, v.x, v.z, v.yaw])])),
      minds: this.minds?.save(),
      wild: this.ctx.wild?.save(),
      pirates: this.ctx.pirates?.save(),
      things: this.things.save(),
      lairs: this.lairs.save(),
      fellowships: this.deeds.company.fellowships,
    };
  }

  /**
   * Continue a saved universe. People are matched in order within groups of the same
   * kind, discipline and home realm, so saves survive the population growing (new
   * realms or disciplines simply add new people). Returns how many were restored.
   */
  restore(save: UniverseSave): number {
    // Newcomers who settled in a tribe are part of the save too: bring them in first.
    const grown = (save.society as SocietySave | undefined)?.tribes ?? {};
    for (const r of this.realms) {
      const n = Math.max(0, Math.min(6, (grown[r.def.id]?.grown ?? 0) | 0));
      for (let i = 0; i < n; i++) this.spawnCitizen(r);
    }
    const key = (kind: string, disc: string | null, home: string) => `${kind}|${disc ?? ''}|${home}`;
    const pool = new Map<string, Person[]>();
    for (const p of this.people) {
      const k = key(p.kind, p.discipline?.id ?? null, p.home.def.id);
      const list = pool.get(k);
      if (list) list.push(p);
      else pool.set(k, [p]);
    }
    let restored = 0;
    for (const sp of save.people) {
      const p = pool.get(key(sp.kind, sp.disc, sp.home))?.shift() ?? this.trained(sp, pool.get(key('citizen', null, sp.home)));
      if (!p) continue;
      p.applySave(sp, this.realmById(sp.realm) ?? p.home);
      restored++;
    }
    this.time = save.simTime;
    for (const r of this.realms) {
      const ruins = save.ruins?.[r.def.id];
      if (Array.isArray(ruins)) r.structures.load(ruins);
    }
    this.society.load(save.society as SocietySave | undefined, (save.world ?? 1) < WORLD);
    this.minds?.load(save.minds);
    this.things.load(save.things);
    this.lairs.load(save.lairs);
    this.deeds.company.load(save.fellowships);
    for (const p of this.people) p.willAt += this.time;
    this.rifts.opened = save.riftsOpened;
    this.defeated = save.defeated;
    // Spar cooldowns were set relative to a sim clock that started at 0.
    for (const p of this.people) {
      p.nextSpar += this.time;
      p.roamAt += this.time;
    }
    this.timers.forEach((t) => (t.at += this.time));
    this.events.length = 0;
    for (const e of save.events.slice(0, 49)) {
      this.events.push({ id: this.nextEvent++, time: e.time, kind: e.kind, text: e.text, color: e.color, realm: e.realm });
    }
    this.event('life', 'The universe resumes. Welcome back, Observer.', '#6fe2ff', this.nexus);
    return restored;
  }

  /** A saved fighter who was once a citizen: one of the citizens of their home becomes them. */
  private trained(sp: SavedPerson, citizens: Person[] | undefined): Person | null {
    const disc = sp.kind === 'wielder' && sp.disc ? disciplineById(sp.disc) : undefined;
    const home = this.realmById(sp.home);
    if (!disc || !home) return null;
    const find = (ok: (p: Person) => boolean) => {
      const i = citizens?.findLastIndex(ok) ?? -1;
      return i < 0 ? null : citizens!.splice(i, 1)[0];
    };
    // Nobody is left out for want of a citizen to become them.
    const p = find((q) => !q.race.model && !q.job) ?? find((q) => !q.job) ?? this.spawnCitizen(home);
    p.become(this.ctx, disc, raceById(sp.race) ?? undefined);
    return p;
  }

  // ------------------------------------------------------------ HUD

  realmViews(): RealmView[] {
    return this.realms.map((r) => {
      let wielders = 0, citizens = 0, hollow = 0;
      for (const p of this.people) {
        if (!p.alive || p.realm !== r || p.inTransit) continue;
        if (p.kind === 'citizen') citizens++;
        else wielders++;
      }
      for (const h of this.hollow) if (h.alive && h.realm === r) hollow++;
      const tv = this.society.view(r);
      return { id: r.def.id, name: r.def.name, subtitle: r.def.subtitle, color: r.def.css, wielders, citizens, hollow, underAttack: hollow > 0, tribe: tv.tribe, stores: tv.stores, status: tv.status, holder: tv.holder };
    });
  }
}
