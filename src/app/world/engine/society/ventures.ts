/**
 * What people do beyond the gates. They hunt for the pot, go after the bounty on a lair, look for
 * old places and whatever lies there, or simply walk to another realm across country. Somebody
 * thinks of it, asks friends along, and the party goes over the border on foot, fights what it
 * meets, and comes home with what it won, or without.
 */
import * as THREE from 'three';
import type { Actor } from '../actor';
import type { Ctx, VentureView } from '../ctx';
import type { Lair, Sight } from '../hollow/lairs';
import type { Realm } from '../land/realm';
import { lengthOf, type Point } from '../land/trails';
import type { Postern, Wilds } from '../land/wilds';
import { clamp } from '../maths';
import type { Animal, SpeciesId } from '../nature/ecology';
import { beginEat, setCarry } from '../people/errands';
import type { Person } from '../people/people';
import { FOR, type Motive } from '../people/renown';
import type { Simulation } from '../sim';

export type VentureKind = 'hunt' | 'bounty' | 'explore' | 'trek';
type Stage = 'gather' | 'out' | 'there' | 'back';

interface Leg {
  /** Which point of the way comes next, and seconds spent getting to it. */
  i: number;
  t: number;
}

export interface Venture {
  id: number;
  kind: VentureKind;
  stage: Stage;
  /** Universe time it began, and when this stage did. */
  since: number;
  stageAt: number;
  leader: Person;
  party: Person[];
  legs: Map<Person, Leg>;
  /** How many set out. */
  size: number;
  from: Realm;
  /** The way over the border (null: they stay in the realm). */
  exit: Postern | null;
  way: Point[];
  lair: Lair | null;
  sight: Sight | null;
  dest: Postern | null;
  prey: Animal | null;
  /** Where the prey fell. */
  kill: THREE.Vector3 | null;
  meat: number;
  /** Coins to be shared out. */
  spoils: number;
  won: boolean;
  /** It has come to something: counted, and nothing more is to be had. */
  done: boolean;
  shotAt: number;
}

/** Meals on each kind of game, coins for its hide, fame for bringing it down, and how many must be left. */
const GAME: Partial<Record<SpeciesId, [meals: number, coins: number, fame: number, least: number]>> = {
  rabbit: [1, 0, 0, 8], deer: [5, 2, 1, 6], boar: [4, 2, 2, 5], fox: [0, 3, 1, 5], wolf: [1, 5, 4, 5], bear: [6, 9, 10, 3],
};
/** The longest anybody walks across country, metres. */
const TOO_FAR = 1500;
const MOST = 9;
/** Fighters who stay behind to look after a realm. */
const HOME_GUARD = 3;
const HUNGRY = 0.55;

const _v = new THREE.Vector3();
const first = (p: Person) => p.name.split(' ')[0];

export class Ventures {
  /** Off in training runs. */
  on = false;
  readonly list: Venture[] = [];
  readonly stats = { begun: {} as Record<string, number>, done: {} as Record<string, number>, lost: 0, gaveUp: 0, meat: 0, coins: 0, strays: 0 };
  private next = 1;
  private tendT = 0;
  private readonly ways = new Map<string, Point[] | null>();

  constructor(private readonly ctx: Ctx, private readonly sim: Simulation, private readonly wilds: Wilds) {}

  // ------------------------------------------------------------ choosing

  /** Whether somebody could set out now. */
  private free(p: Person): boolean {
    return p.alive && !p.hidden && !p.transit && !p.band && !p.carry && !p.quest && !p.duelWith && !p.venture && !p.making && !p.job && p.kind !== 'mentor'
      && p.hunger < HUNGRY && p.hp > p.maxHp * 0.7 && this.sim.time > p.roamAt
      && (p.state === 'idle' || p.state === 'wander' || p.state === 'train' || p.state === 'meditate' || p.state === 'watch' || p.state === 'rest');
  }

  private guards(r: Realm): number {
    let n = 0;
    for (const p of this.sim.people) if (p.isWielder && p.alive && p.realm === r && !p.inTransit && !p.venture) n++;
    return n;
  }

  /** Take up a venture they are on, or think of one. True if they are now at it. */
  consider(p: Person): boolean {
    if (p.venture) {
      this.resume(p);
      return true;
    }
    const { sim } = this;
    const r = p.realm;
    if (!this.on || r.isWilds || !this.free(p) || sim.besieged(r) || this.list.length >= MOST) return false;
    if (sim.day.isNight && !p.race.nocturnal && p.will.is('bold') < 0.75) return false;
    const w = p.will;
    const larder = sim.society.tribeOf(r).need('food');
    const roll = Math.random();
    if (!p.isWielder) {
      // Ordinary people hunt when the stores are low, and now and then one of them simply has to see what is over the hill.
      if (roll < 0.05 + larder * 0.3 * (0.4 + w.is('bold'))) return this.hunt(p);
      return roll > 0.99 - w.is('curious') * 0.05 && this.explore(p);
    }
    if (this.guards(r) <= HOME_GUARD) return roll < 0.12 + larder * 0.2 && this.hunt(p);
    const m = p.motive();
    if (roll > (m === 'survival' ? 0.1 : 0.3)) return false;
    switch (m) {
      case 'survival': return larder > 0.4 && this.hunt(p);
      case 'coin': return (Math.random() < 0.65 && this.bounty(p)) || this.hunt(p);
      case 'fame': return this.bounty(p) || this.hunt(p);
      default: return (Math.random() < 0.7 && this.explore(p)) || this.hunt(p);
    }
  }

  /** Ask friends along: whoever gets on with the leader best, and is bold enough. */
  private company(p: Person, n: number, citizens = false): Person[] {
    if (n <= 0) return [];
    const here = this.sim.people.filter((q) => q !== p && q.realm === p.realm && (citizens || q.isWielder) && this.free(q) && p.will.likes(q.name) > -0.3 && q.pos.distanceToSquared(p.pos) < 130 * 130);
    const spare = p.isWielder ? this.guards(p.realm) - 1 - HOME_GUARD : 99;
    return here
      .map((q) => ({ q, s: p.will.likes(q.name) * 1.5 + q.will.is('bold') * 0.6 + (q.isWielder ? 0.4 : 0) + Math.random() * 0.6 }))
      .sort((a, b) => b.s - a.s)
      .slice(0, Math.max(0, Math.min(n, spare)))
      .map((x) => x.q);
  }

  private begin(kind: VentureKind, leader: Person, others: Person[], o: Partial<Venture>): Venture {
    const { sim } = this;
    const party = [leader, ...others];
    const v: Venture = {
      id: this.next++, kind, stage: 'gather', since: sim.time, stageAt: sim.time, leader, party, legs: new Map(party.map((p) => [p, { i: 0, t: 0 }])), size: party.length,
      from: leader.realm, exit: null, way: [], lair: null, sight: null, dest: null, prey: null, kill: null, meat: 0, spoils: 0, won: false, done: false, shotAt: 0, ...o,
    };
    this.list.push(v);
    this.stats.begun[kind] = (this.stats.begun[kind] ?? 0) + 1;
    const store = sim.society.tribeOf(v.from);
    for (const p of party) {
      p.releasePartner();
      p.letGo();
      p.plan = null;
      p.venture = v;
      // Something to eat before a long walk.
      if (v.exit && p.hunger > 0.25 && store.take('food', 1) >= 1) {
        p.hunger = Math.max(0, p.hunger - 0.9);
        sim.society.stats.eaten++;
      }
      p.setState('venture', this.purpose(p));
    }
    return v;
  }

  private news(v: Venture, text: string, weight = 3): void {
    const p = v.leader;
    this.sim.event('venture', text, p.css, v.stage === 'gather' ? v.from : p.realm);
    this.sim.ping(p.center, weight, p, p.realm);
  }

  private and(v: Venture): string {
    const n = v.party.length - 1;
    return n === 0 ? v.leader.name : n === 1 ? `${v.leader.name} and ${v.party[1].name}` : `${v.leader.name} and ${n} others`;
  }

  private hunt(p: Person): boolean {
    const eco = this.ctx.wild?.of(p.realm);
    if (!eco || this.list.some((v) => v.kind === 'hunt' && v.from === p.realm)) return false;
    const left = eco.counts();
    const greedy = p.motive() === 'coin' || p.motive() === 'fame';
    let best: Animal | null = null;
    let bs = 0;
    for (const a of eco.animals) {
      const g = GAME[a.sp.id];
      if (!g || !a.alive || left[a.sp.id] < g[3] || (!p.isWielder && (a.sp.id === 'bear' || a.sp.id === 'wolf'))) continue;
      const s = (1 + g[0] + (greedy ? g[1] + g[2] : 0)) / (25 + Math.hypot(a.x - p.pos.x, a.z - p.pos.z));
      if (s > bs) {
        bs = s;
        best = a;
      }
    }
    if (!best) return false;
    this.begin('hunt', p, this.company(p, Math.random() < 0.5 ? 1 : 0, true), { prey: best, stage: 'out' });
    return true;
  }

  private bounty(p: Person): boolean {
    const { lairs } = this.sim;
    const glory = p.motive() === 'fame';
    let best: Lair | null = null;
    let bs = -Infinity;
    for (const l of lairs.list) {
      if (l.back || l.near !== p.realm || this.list.some((v) => v.lair === l)) continue;
      const s = (glory ? l.might * 2 : l.hoard) - l.far * 0.03 + Math.random() * 12;
      if (s > bs) {
        bs = s;
        best = l;
      }
    }
    if (!best) return false;
    // Enough of them to have a chance: the bold are content with fewer.
    const want = Math.ceil((lairs.strength(best) / 4.2) * (1.15 - p.will.is('bold') * 0.3));
    const friends = this.company(p, Math.min(6, want) - 1);
    if (friends.length + 1 < Math.max(2, want * 0.6)) return false;
    const v = this.begin('bounty', p, friends, { lair: best, exit: best.from, way: best.way });
    this.news(v, `${this.and(v)} set out for ${best.name}, ${glory ? 'and a name' : `where there is said to be gold`}`, 6);
    return true;
  }

  private explore(p: Person): boolean {
    const near = this.sim.lairs.sights.filter((s) => s.near === p.realm && !p.will.memories.some((m) => m.text.includes(s.name)) && !this.list.some((v) => v.sight === s));
    const s = near[Math.floor(Math.random() * near.length)];
    if (!s) return false;
    const v = this.begin('explore', p, this.company(p, Math.floor(Math.random() * 3), true), { sight: s, exit: s.from, way: s.way });
    this.news(v, `${this.and(v)} went looking for ${s.name}`);
    return true;
  }

  /** Walk to another realm across country rather than by the road. False if there is no such way. */
  trek(p: Person, dest: Realm): boolean {
    if (!this.on || !this.free(p) || this.list.length >= MOST || this.sim.besieged(p.realm) || (p.isWielder && this.guards(p.realm) <= HOME_GUARD)) return false;
    const { wilds } = this;
    const key = `${p.realm.def.id}>${dest.def.id}`;
    const exit = wilds.postern(p.realm, dest.center);
    const to = exit && wilds.postern(dest, p.realm.center, exit.country);
    if (!exit || !to) return false;
    let way = this.ways.get(key);
    if (way === undefined) {
      way = wilds.trails.route(exit.outer, to.outer);
      if (way && lengthOf(exit.outer, way) > TOO_FAR) way = null;
      this.ways.set(key, way);
    }
    if (!way) return false;
    const friends = this.company(p, Math.floor(Math.random() * 2.4)).filter((q) => q.isWielder === p.isWielder);
    const v = this.begin('trek', p, friends, { exit, dest: to, way });
    if (Math.random() < 0.5) this.news(v, `${this.and(v)} left the road to walk to ${dest.def.name} over the hills`, 2);
    return true;
  }

  // --------------------------------------------------------------- doing

  /** What they are about, in words. */
  purpose(p: Person): string {
    const v = p.venture;
    if (!v) return '';
    const led = v.leader === p ? '' : ` with ${first(v.leader)}`;
    switch (v.kind) {
      case 'hunt': return v.kill ? 'Bringing home the game' : `Hunting ${v.prey ? v.prey.sp.name.toLowerCase() : 'game'}${led}`;
      case 'bounty': return v.stage === 'back' ? `Coming home from ${v.lair!.name}` : `Going after ${v.lair!.name}${led}`;
      case 'explore': return v.stage === 'back' ? `Coming home from ${v.sight!.name}` : `Looking for ${v.sight!.name}${led}`;
      default: return `Walking to ${v.dest!.realm.def.name} across country${led}`;
    }
  }

  /** What drives them, for the panel. */
  why(p: Person): Motive | null {
    return p.kind === 'mentor' ? null : p.motive();
  }

  private resume(p: Person): void {
    p.setState('venture', this.purpose(p));
  }

  private to(v: Venture, s: Stage): void {
    v.stage = s;
    v.stageAt = this.sim.time;
    if (s === 'back') for (const l of v.legs.values()) l.i = Math.max(-1, Math.min(l.i - 1, v.way.length - 2));
  }

  /** One tick of somebody's venture. */
  act(p: Person, dt: number): void {
    const v = p.venture;
    const leg = v?.legs.get(p);
    if (!v || !leg) {
      p.venture = null;
      p.setState('idle');
      return;
    }
    if (p.hunger > 0.9 && !p.carry && !p.realm.isWilds && this.sim.society.tribeOf(p.realm).store.food >= 1) {
      this.quit(p, 'Too hungry to go on');
      return;
    }
    p.activity = this.purpose(p);
    if (v.kind === 'hunt') this.stalk(p, v, leg, dt);
    else if (v.stage === 'gather') this.muster(p, v, dt);
    else if (v.stage === 'out') this.goOut(p, v, leg, dt);
    else if (v.stage === 'there') this.busy(p, v, dt);
    else this.goBack(p, v, leg, dt);
  }

  /** Metres a second the party goes at: as fast as its slowest, and waiting for whoever has fallen behind. */
  private pace(p: Person, v: Venture): number {
    const base = v.party.some((q) => !q.isWielder) ? 3.4 : 4.7;
    const mine = Math.hypot(p.pos.x - v.leader.pos.x, p.pos.z - v.leader.pos.z);
    if (p !== v.leader) return base * (mine > 14 ? 1.4 : 1.02);
    const last = v.party.reduce((m, q) => (q.realm === p.realm ? Math.max(m, q.pos.distanceTo(p.pos)) : m), 0);
    return base * (last > 24 ? 0.55 : 1);
  }

  /** Their place in the party as it goes along. */
  private beside(p: Person, v: Venture, at: { x: number; z: number }, wide = 1.7): THREE.Vector3 {
    const k = v.party.indexOf(p);
    const r = k <= 0 ? 0 : wide * (1 + Math.floor((k - 1) / 4) * 0.6);
    return _v.set(at.x + Math.cos(k * 1.57 + 0.6) * r, 0, at.z + Math.sin(k * 1.57 + 0.6) * r);
  }

  /** Walk one leg. True once there (or when it has taken so long that they had better press on). */
  private walk(p: Person, leg: Leg, to: THREE.Vector3, pace: number, reach: number, dt: number): boolean {
    p.goal.copy(to);
    const left = p.go(p.goal, pace, dt);
    leg.t += dt;
    if (left > reach && leg.t < 25 + left / 1.6) return false;
    leg.t = 0;
    return true;
  }

  private muster(p: Person, v: Venture, dt: number): void {
    const { inner } = v.exit!;
    if (p.realm !== v.from) {
      this.quit(p);
      return;
    }
    p.goal.copy(this.beside(p, v, inner, 2.2));
    if (p.go(p.goal, p.walkSpeed * 1.4, dt) < 2) p.faceToward(_v.set(v.exit!.outer.x, 0, v.exit!.outer.z), dt, 4);
    if (p !== v.leader) return;
    const near = v.party.filter((q) => q.realm === v.from && q.pos.distanceTo(inner) < 9).length;
    const waited = this.sim.time - v.stageAt;
    if (near === v.party.length || (waited > 55 && near) || waited > 120) this.to(v, 'out');
  }

  /** Over the border: from now on they are in another country. */
  private cross(p: Person, to: Realm): void {
    p.realm = to;
    p.target = null;
    if (to.isWilds) this.wilds.tend(p.pos.x, p.pos.z);
  }

  private goOut(p: Person, v: Venture, leg: Leg, dt: number): void {
    const pace = this.pace(p, v);
    if (p.realm === v.from) {
      if (this.walk(p, leg, this.beside(p, v, v.exit!.inner), pace, 3, dt)) {
        this.cross(p, this.wilds);
        leg.i = -1;
      }
      return;
    }
    if (!p.realm.isWilds) {
      this.quit(p);
      return;
    }
    const at = leg.i < 0 ? v.exit!.outer : v.way[leg.i];
    if (at) {
      if (this.walk(p, leg, this.beside(p, v, at), pace, 3.2, dt)) leg.i++;
      // A lair is come upon from a distance.
      if (v.lair && p === v.leader && p.pos.distanceTo(v.lair.pos) < 62) this.to(v, 'there');
      if (v.sight && p === v.leader && p.pos.distanceTo(v.sight.pos) < 14) this.to(v, 'there');
      return;
    }
    if (v.dest) {
      if (!this.walk(p, leg, this.beside(p, v, v.dest.inner), pace, 3.2, dt) || v.dest.realm.distToCenter(p.pos) > v.dest.realm.radius) return;
      this.cross(p, v.dest.realm);
      this.arrived(p, v);
    } else if (p === v.leader) this.to(v, 'there');
    else p.go(p.goal.copy(this.beside(p, v, (v.sight ?? v.lair)!.pos, 4)), pace, dt);
  }

  private arrived(p: Person, v: Venture): void {
    const { realm } = v.dest!;
    p.traveled++;
    p.earn(0, 1);
    p.will.remember(`Walked to ${realm.def.name} across open country`, 0.3, this.sim.time);
    for (const q of v.party) if (q !== p) p.will.bond(q.name, 0.08);
    this.finish(v);
    p.restlessAt = this.sim.time + 200 + Math.random() * 300;
    this.quit(p, `Arrived in ${realm.def.name}`);
  }

  /** At the place they set out for. */
  private busy(p: Person, v: Venture, dt: number): void {
    const now = this.sim.time;
    if (v.lair) {
      const l = v.lair;
      if (l.back) {
        // It is over: round the chest, and then home.
        p.activity = v.won ? `Sharing out the hoard of ${l.name}` : `Finding ${l.name} deserted`;
        if (p.go(p.goal.copy(this.beside(p, v, l.pos, 3.4)).setX(p.goal.x + 2), 3, dt) < 1.5) {
          p.faceToward(l.pos, dt, 4);
          if (v.won && Math.random() < dt * 0.5) p.wave = 1.2;
        }
        if (p === v.leader && now - v.stageAt > (v.won ? 11 : 5)) this.to(v, 'back');
        return;
      }
      p.activity = `Storming ${l.name}`;
      p.go(p.goal.copy(this.beside(p, v, l.pos, 5)), this.pace(p, v), dt);
      if (p !== v.leader) return;
      // They know when they are beaten.
      const fit = v.party.filter((q) => q.hp > q.maxHp * 0.3).length;
      if (now - v.stageAt > 240 || (fit <= v.size * 0.35 && this.sim.lairs.strength(l) > fit * 3)) {
        this.news(v, `${this.and(v)} had to turn back from ${l.name}`);
        this.to(v, 'back');
      }
      return;
    }
    const s = v.sight!;
    p.activity = `Exploring ${s.name}`;
    const t = now - v.stageAt;
    const k = v.party.indexOf(p) + Math.floor(t / 7);
    if (p.go(p.goal.set(s.pos.x + Math.cos(k * 1.9) * 5.5, 0, s.pos.z + Math.sin(k * 1.9) * 5.5), 2, dt) < 1) p.faceToward(s.pos, dt, 4);
    if (p !== v.leader || t < 22) return;
    // Whoever comes first finds what there is to find.
    const found = now > s.bareUntil;
    if (found) {
      s.bareUntil = now + 900 + Math.random() * 600;
      v.spoils = 6 + Math.floor(Math.random() * 18);
    }
    for (const q of v.party) {
      q.earn(0, found ? 5 : 2);
      q.will.remember(`Found ${s.name}, out in the Wilds`, 0.5, now);
      q.will.mood = Math.min(1, q.will.mood + 0.15);
      for (const o of v.party) if (o !== q) q.will.bond(o.name, 0.12);
    }
    this.news(v, found ? `${this.and(v)} found ${s.name}, and ${v.spoils} old coins under a stone` : `${this.and(v)} stood at ${s.name}`, 4);
    this.share(v);
    this.finish(v);
    this.to(v, 'back');
  }

  private goBack(p: Person, v: Venture, leg: Leg, dt: number): void {
    const pace = this.pace(p, v);
    if (!p.realm.isWilds) {
      this.quit(p, p.realm === v.from ? `Home from ${(v.lair ?? v.sight)?.name ?? 'the Wilds'}` : undefined);
      return;
    }
    // (Whatever way they came: a party on a trek that turns back turns back too.)
    if (leg.i >= 0) {
      if (this.walk(p, leg, this.beside(p, v, v.way[leg.i] ?? v.exit!.outer), pace, 3.4, dt)) leg.i--;
      return;
    }
    if (leg.i === -1) {
      if (this.walk(p, leg, this.beside(p, v, v.exit!.outer), pace, 3.4, dt)) leg.i = -2;
      return;
    }
    if (!this.walk(p, leg, this.beside(p, v, v.exit!.inner), pace, 3, dt)) return;
    if (v.from.distToCenter(p.pos) > v.from.radius) p.teleport(v.exit!.inner);
    this.cross(p, v.from);
    this.quit(p, `Home from ${(v.lair ?? v.sight)?.name ?? 'the Wilds'}`);
  }

  // ---------------------------------------------------------------- game

  private stalk(p: Person, v: Venture, leg: Leg, dt: number): void {
    const { sim, ctx } = this;
    const now = sim.time;
    const r = v.from;
    const eco = ctx.wild?.of(r);
    if (p.realm !== r || !eco || now - v.since > 210) {
      this.quit(p, 'Home with empty hands');
      return;
    }
    if (v.kill) {
      if (p !== v.leader) {
        this.quit(p, 'Back from the hunt');
        return;
      }
      if (v.meat && !p.carry) {
        // Dress it where it lies.
        const left = p.go(p.goal.copy(v.kill), 3.4, dt);
        p.activity = left > 1.4 ? 'Going to their kill' : 'Dressing the game';
        if (left > 1.4 && leg.t < 30) {
          leg.t += dt;
          return;
        }
        p.wave = Math.max(p.wave, 0.4);
        if (now - v.stageAt < 9) return;
        const tribe = sim.society.tribeOf(p.realm);
        setCarry(p, ctx, { kind: 'food', amount: v.meat, to: tribe });
        p.standBy(tribe.stockpile, 3.2);
        leg.t = 0;
        return;
      }
      if (p.carry) {
        leg.t += dt;
        p.activity = 'Bringing home the game';
        if (p.go(p.goal, p.walkSpeed * 1.1, dt) > 1 && leg.t < 100) return;
        sim.society.tribeOf(p.realm).add('food', p.carry.amount);
        this.stats.meat += p.carry.amount;
        setCarry(p, ctx, null);
        p.earn(1, 0);
      }
      this.finish(v);
      this.quit(p, 'Back from the hunt');
      return;
    }
    const a = v.prey;
    if (!a?.alive) {
      if (p === v.leader) v.prey = eco.animals.find((q) => q.alive && q.sp === a?.sp && eco.count(q.sp.id) >= GAME[q.sp.id]![3]) ?? null;
      if (!v.prey) this.quit(p, 'Lost the trail');
      return;
    }
    const d = Math.hypot(a.x - p.pos.x, a.z - p.pos.z);
    const range = p.isWielder ? 15 : 10;
    // Two hunters come at it from two sides.
    const side = v.party.indexOf(p) ? 1 : 0;
    p.goal.set(a.x + (side ? 6 : 0), 0, a.z + (side ? 6 : 0));
    if (d > range * 0.8) p.go(p.goal, d > 32 ? 4.8 : a.speed > 3 ? 5.6 : 2.2, dt);
    else p.faceToward(_v.set(a.x, 0, a.z), dt, 9);
    if (d > range || now < v.shotAt) return;
    v.shotAt = now + 1.7;
    this.loose(p, a);
    // The quick and the small are hard to hit; practice tells.
    const skill = (p.isWielder ? 0.5 : 0.36) + clamp(p.fame / 600, 0, 0.2) - (a.speed > 4 ? 0.12 : 0) - (a.sp.id === 'rabbit' ? 0.08 : 0);
    if (Math.random() > skill) return;
    sim.later(Math.min(0.5, d / 34), () => {
      if (!a.alive || v.kill) return;
      eco.slay(a);
      const [meals, coins, fame] = GAME[a.sp.id]!;
      v.kill = new THREE.Vector3(a.x, r.height(a.x, a.z), a.z);
      v.meat = meals;
      v.stageAt = sim.time;
      leg.t = 0;
      for (const q of v.party) q.earn(coins, fame);
      p.will.remember(`Brought down a ${a.sp.name.toLowerCase()}`, 0.25, sim.time);
      if (fame > 2) this.news(v, `${p.name} brought down a ${a.sp.name.toLowerCase()} in ${r.def.name}`);
    });
  }

  /** An arrow, or whatever a wielder uses for one. */
  private loose(p: Person, a: Animal): void {
    const { ctx } = this;
    p.swing = 1;
    p.wave = 0.6;
    if (p.camDist > 130) return;
    const from = p.center.clone().setY(p.center.y + 0.5);
    const to = new THREE.Vector3(a.x, p.realm.height(a.x, a.z) + a.sp.radius, a.z);
    const mesh = new THREE.Mesh(DART, dartMat);
    const speed = 34;
    const vel = to.sub(from);
    const time = vel.length() / speed;
    vel.y += 4.5 * time * time;
    ctx.projectiles.spawn({ pos: from, vel: vel.multiplyScalar(1 / Math.max(time, 0.05)), radius: 0.05, life: time + 0.05, gravity: 9, owner: p, pierce: 0, mesh });
    ctx.sfx.play('hit', from, 0.2);
  }

  // -------------------------------------------------------------- coming home

  /** The last guard of a lair has fallen: to the victors, what it held. */
  won(l: Lair): void {
    const { sim } = this;
    const v = this.list.find((x) => x.lair === l);
    if (!v) {
      sim.event('venture', `${l.name} has been cleared out`, '#7dffb0', l.near);
      return;
    }
    v.won = true;
    v.spoils = l.hoard;
    l.hoard = 0;
    this.to(v, 'there');
    this.news(v, `${this.and(v)} took ${l.name} and its hoard of ${v.spoils} coins`, 14);
    for (const p of v.party) {
      p.earn(0, 10 + Math.round(l.might * 0.8) + (p === v.leader ? 6 : 0));
      p.will.remember(`Took ${l.name} with ${v.party.length > 1 ? first(v.party.find((q) => q !== p)!) : 'nobody to help'}`, 0.8, sim.time);
      p.will.mood = Math.min(1, p.will.mood + 0.3);
      for (const q of v.party) if (q !== p) p.will.bond(q.name, 0.2);
    }
    this.share(v);
    this.finish(v);
  }

  private share(v: Venture): void {
    const n = v.party.length;
    if (!n || !v.spoils) return;
    this.stats.coins += v.spoils;
    const each = Math.floor(v.spoils / n);
    v.party.forEach((p) => p.earn(each + (p === v.leader ? v.spoils - each * n : 0), 0));
    v.spoils = 0;
  }

  private finish(v: Venture): void {
    if (v.done) return;
    v.done = true;
    this.stats.done[v.kind] = (this.stats.done[v.kind] ?? 0) + 1;
  }

  /** Somebody leaves the party: home, or gone, or called away. */
  quit(p: Person, why?: string): void {
    const v = p.venture;
    p.venture = null;
    p.roamAt = this.sim.time + 200 + Math.random() * 320;
    if (p.carry && v?.kind === 'hunt') setCarry(p, this.ctx, null);
    if (v) this.drop(v, p);
    if (!p.alive || p.state !== 'venture') return;
    if (p.hunger > 0.6 && !p.realm.isWilds && this.sim.society.tribeOf(p.realm).store.food >= 1) beginEat(p, this.sim.society.tribeOf(p.realm));
    else p.setState('idle', why ?? 'Thinking better of it');
  }

  private drop(v: Venture, p: Person): void {
    const i = v.party.indexOf(p);
    if (i >= 0) v.party.splice(i, 1);
    v.legs.delete(p);
    if (v.leader === p && v.party.length) {
      v.leader = v.party[0];
      // Leaderless on the way out, the faint-hearted turn round.
      if (!p.alive && v.exit && (v.stage === 'out' || v.stage === 'gather') && v.leader.will.is('bold') < 0.4) this.to(v, 'back');
    }
    if (!v.party.length) {
      const k = this.list.indexOf(v);
      if (k >= 0) this.list.splice(k, 1);
      if (!p.alive && v.exit) {
        this.stats.lost++;
        this.sim.event('venture', `Nobody came back from ${(v.lair ?? v.sight)?.name ?? 'the Wilds'}`, '#ff8a9a', v.from);
      }
    }
  }

  /** Somewhere to fall back to when there is no shrine or tower: away from whatever it is, and along the way home. */
  refuge(p: Person, foe: Actor): THREE.Vector3 {
    const out = new THREE.Vector3().copy(p.pos).sub(foe.pos).setY(0).normalize();
    const v = p.venture;
    if (v?.exit) out.multiplyScalar(1.4).add(_v.set(v.exit.outer.x - p.pos.x, 0, v.exit.outer.z - p.pos.z).normalize()).normalize();
    for (const k of [34, 22, 12]) {
      const at = _v.copy(p.pos).addScaledVector(out, k);
      if (this.wilds.contains(at.x, at.z)) return at.clone().setY(this.wilds.height(at.x, at.z));
    }
    return p.pos.clone();
  }

  // ---------------------------------------------------------------- time

  update(dt: number): void {
    if (!this.on) return;
    this.tendT -= dt;
    if (this.tendT > 0) return;
    this.tendT = 0.8;
    const now = this.sim.time;
    for (const v of [...this.list]) {
      for (const p of [...v.party]) if (!p.alive || p.venture !== v) this.gone(p, v);
      // Something has gone badly wrong if they are still out there after so long.
      if (now - v.stageAt > 600 && v.stage !== 'back') {
        this.stats.gaveUp++;
        this.to(v, 'back');
      }
    }
    for (const p of this.sim.people) {
      if (!p.realm.isWilds || !p.alive) continue;
      this.wilds.tend(p.pos.x, p.pos.z);
      if (!p.venture) this.lead(p);
    }
    this.sim.lairs.tend();
  }

  private gone(p: Person, v: Venture): void {
    if (p.venture === v) p.venture = null;
    this.drop(v, p);
  }

  /** Alone in open country without a purpose: make for the nearest realm. */
  private lead(p: Person): void {
    this.stats.strays++;
    const { wilds, sim } = this;
    let near: Realm = sim.nexus;
    for (const r of sim.realms) if (r.distToCenter(p.pos) - r.radius < near.distToCenter(p.pos) - near.radius) near = r;
    const here = wilds.trails.near(p.pos.x, p.pos.z);
    const exit = here && wilds.postern(near, here, wilds.trails.country(here.x, here.z));
    const way = exit && wilds.trails.route(exit.outer, here);
    if (!exit || !way) {
      p.realm = near;
      p.teleport(near.randomPoint(14));
      return;
    }
    const v: Venture = {
      id: this.next++, kind: 'trek', stage: 'back', since: sim.time, stageAt: sim.time, leader: p, party: [p], legs: new Map([[p, { i: way.length - 1, t: 0 }]]), size: 1,
      from: near, exit, way, lair: null, sight: null, dest: exit, prey: null, kill: null, meat: 0, spoils: 0, won: false, done: true, shotAt: 0,
    };
    p.venture = v;
    this.list.push(v);
  }

  // ----------------------------------------------------------------- HUD

  view(): VentureView[] {
    return this.list.map((v) => ({
      key: `venture:${v.id}`,
      kind: v.kind,
      who: this.and(v),
      css: v.leader.css,
      text: this.purpose(v.leader),
      why: FOR[v.leader.motive()],
      where: v.leader.realm.def.name,
    }));
  }

  find(id: number): Venture | null {
    return this.list.find((v) => v.id === id) ?? null;
  }
}

const DART = new THREE.CylinderGeometry(0.014, 0.02, 0.75, 5).rotateX(Math.PI / 2);
const dartMat = new THREE.MeshStandardMaterial({ color: 0xc8a878, roughness: 0.8 });
for (const o of [DART, dartMat]) o.userData['shared'] = true;
