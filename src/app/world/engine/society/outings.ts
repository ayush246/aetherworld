/**
 * What goes on in the venues (land/venues.ts). People go to the market, the tavern or the fair when
 * they feel like it, mind the counters, buy things and meet whoever else is there. Now and then
 * somebody puts on a play, strikes up a tune, gives a talk or fights a bout in the arena, and those
 * who are free come and watch.
 */
import * as THREE from 'three';
import type { Spot } from '../land/architecture';
import type { Ctx, PlaceView } from '../ctx';
import type { Realm } from '../land/realm';
import { VENUES, type VenueKind } from '../land/venue-plan';
import { RING, type Seat, type Venue } from '../land/venues';
import { pick } from '../maths';
import type { Person } from '../people/people';
import { DRAUGHT, GEAR, PURSE, wants } from '../people/renown';
import type { Simulation } from '../sim';
import { type Kind, MATTER } from '../things/matter';
import { COST, KEEP } from '../will/quest';
import type { Res } from './resources';

/** What somebody has come to do. */
export type Role = 'visit' | 'keep' | 'ride' | 'watch' | 'perform';

export interface Outing {
  venue: Venue;
  role: Role;
  seat: Seat | null;
  spot: Spot | null;
  /** The mount they ride. */
  mount: number;
  /** Where they are headed, and what they look at once there. */
  at: THREE.Vector3;
  look: THREE.Vector3;
  /** Points still to go by, on the way in or out. */
  way: THREE.Vector3[];
  /** The way in, to go back by. */
  via: THREE.Vector3[];
  phase: 'go' | 'there' | 'leave';
  /** Seconds they stay, and have stayed. */
  stay: number;
  since: number;
  /** Seconds left for the current leg of the walk (0: not set out yet). */
  leg: number;
  show: Show | null;
}

type ShowKind = 'play' | 'music' | 'talk' | 'bout';

export interface Show {
  kind: ShowKind;
  venue: Venue;
  title: string;
  cast: Person[];
  crowd: Set<Person>;
  /** Taking their places, under way, and the applause. */
  phase: 'call' | 'on' | 'bow';
  /** Universe time at which the phase ends, if nothing ends it sooner. */
  until: number;
  /** Universe time of the last word to the camera. */
  told: number;
}

/** Which kind of show a venue puts on, the hours for it (0 midnight … 0.5 noon) and how long it lasts. */
const STAGE: Partial<Record<VenueKind, { kind: ShowKind; from: number; to: number; cast: number; lasts: number; most: number }>> = {
  theatre: { kind: 'play', from: 0.5, to: 0.88, cast: 3, lasts: 75, most: 22 },
  tavern: { kind: 'music', from: 0.6, to: 0.97, cast: 1, lasts: 70, most: 10 },
  hall: { kind: 'talk', from: 0.3, to: 0.6, cast: 1, lasts: 45, most: 8 },
  arena: { kind: 'bout', from: 0.32, to: 0.82, cast: 2, lasts: 90, most: 24 },
};

const PLAYS = ['The Smith Who Loved the Sea', 'Three Kings and a Goat', 'The Last Lantern', 'A Fool at the Gate', 'The Rift and the Rose', 'Two Moons over the Nexus', 'The Hollow Bride', 'How the Mountain Learned to Sing'];
const TUNES = ['The Miller’s Reel', 'Home by the Long Road', 'Salt and Silver', 'The Drunken Skyship', 'Nine Candles', 'Rain on the Foundry'];
const TALKS = ['the price of peace', 'what lives past the last sea', 'the coming harvest', 'old roads and new ones', 'why the Hollow come', 'the duty of neighbours'];

/** What each kind of shop has, and what it asks for it. */
const GOODS: Partial<Record<VenueKind, [Kind, number][]>> = {
  market: [['basket', 2], ['seed', 1], ['bucket', 1]],
  shops: [['drum', 4], ['gem', 6], ['basket', 2], ['torch', 1]],
};

/** People this hungry have other things to do. */
const HUNGRY = 0.7;

const _p = new THREE.Vector3();

export class Outings {
  /** Off in training runs. */
  on = false;
  readonly shows: Show[] = [];
  /** Venue id → universe time before which nobody puts anything on there. */
  private readonly rested = new Map<string, number>();
  readonly stats = { visits: {} as Record<string, number>, shows: {} as Record<string, number>, sold: 0, meals: 0, rides: 0, gaveUp: 0 };
  private lookT = 0;

  constructor(private readonly ctx: Ctx, private readonly sim: Simulation) {}

  // ------------------------------------------------------------ choosing

  /** Whether somebody could go out now. */
  private free(p: Person): boolean {
    return p.alive && !p.hidden && !p.transit && !p.band && !p.venture && !p.carry && !p.quest && !p.duelWith && !p.partner && p.kind !== 'mentor' && p.hunger < HUNGRY && p.hp > p.maxHp * 0.5
      && (p.state === 'idle' || p.state === 'wander' || p.state === 'shop' || p.state === 'watch' || p.state === 'rest' || p.state === 'train' || p.state === 'meditate');
  }

  private open(v: Venue): boolean {
    const night = this.sim.day.isNight;
    return v.kind === 'tavern' || (v.kind !== 'theatre' && v.kind !== 'arena' && !night);
  }

  /** Think of going somewhere. True if they are on their way. */
  consider(p: Person): boolean {
    const r = p.realm;
    if (!this.on || !r.venues.length || !this.free(p) || this.sim.besieged(r)) return false;
    // Something is on: most people would rather see that.
    for (const s of this.shows) if (s.venue.realm === r && s.phase !== 'bow' && Math.random() < 0.6 && this.watch(p, s)) return true;
    const phase = this.sim.day.phase;
    const evening = phase > 0.68 || phase < 0.05;
    const w = p.will;
    if (Math.random() > (p.isWielder ? 0.2 : 0.5) + w.is('playful') * 0.12) return false;
    let best: Venue | null = null;
    let bs = 0;
    for (const v of r.venues) {
      if (!this.open(v)) continue;
      const near = Math.max(0.35, 1 - Math.hypot(v.x - p.pos.x, v.z - p.pos.z) / 260);
      const lean = v.kind === 'tavern' ? 0.5 + (evening ? 0.9 : 0) + p.hunger : v.kind === 'fair' ? 0.4 + w.is('playful') : v.kind === 'hall' ? 0.25 + w.is('curious') * 0.5 : p.purse > 0 ? 0.6 + w.is('greedy') * 0.4 + (p.isWielder && wants(p.purse, p.draughts, p.gear) ? 1 : 0) : 0.3;
      const s = lean * near * (0.4 + Math.random());
      if (s > bs) {
        bs = s;
        best = v;
      }
    }
    if (!best) return false;
    // A counter with nobody behind it is an opportunity.
    if (!p.isWielder && !p.job && best.posts.length) {
      const post = best.posts.find((s) => !s.worker);
      if (post && Math.random() < 0.55) return this.send(p, best, 'keep', { spot: post, stay: 80 + Math.random() * 60 });
    }
    return this.visit(p, best);
  }

  private visit(p: Person, v: Venue): boolean {
    if (v.ride && Math.random() < 0.55) {
      const seat = v.free();
      if (seat) return this.send(p, v, 'ride', { seat, stay: 24 + Math.random() * 12 });
    }
    const spots = v.counters.filter((s) => !s.worker);
    if (v.kind !== 'fair' && v.seats.length && (!spots.length || Math.random() < (p.isWielder && v.kind !== 'tavern' ? 0.15 : 0.7))) {
      const seat = v.free();
      if (seat) return this.send(p, v, 'visit', { seat, stay: 28 + Math.random() * 35 });
    }
    return spots.length > 0 && this.send(p, v, 'visit', { spot: pick(spots), stay: 9 + Math.random() * 12 });
  }

  private watch(p: Person, s: Show): boolean {
    if (s.cast.includes(p) || s.crowd.size >= STAGE[s.venue.kind]!.most) return false;
    const seat = s.venue.free();
    if (!seat || !this.send(p, s.venue, 'watch', { seat, stay: 200 })) return false;
    p.outing!.show = s;
    s.crowd.add(p);
    return true;
  }

  private send(p: Person, v: Venue, role: Role, o: { seat?: Seat; spot?: Spot; at?: THREE.Vector3; via?: THREE.Vector3[]; stay: number }): boolean {
    p.releasePartner();
    const seat = o.seat ?? null;
    const spot = o.spot ?? null;
    const at = (seat?.pos ?? spot?.pos ?? o.at)!;
    const via = seat?.via ?? o.via ?? [];
    const near = Math.hypot(p.pos.x - v.x, p.pos.z - v.z) < v.r;
    p.setState('outing', `Going to ${v.name}`);
    if (seat) seat.by = p;
    if (spot) spot.worker = p;
    p.outing = { venue: v, role, seat, spot, mount: -1, at: at.clone(), look: (seat?.look ?? spot?.look ?? v.focus).clone(), way: [...(near && !via.length ? [] : [v.door]), ...via], via, phase: 'go', stay: o.stay, since: 0, leg: 0, show: null };
    return true;
  }

  // --------------------------------------------------------------- doing

  /** One tick of somebody's outing. */
  act(p: Person, dt: number): void {
    const o = p.outing;
    if (o?.venue.realm !== p.realm) {
      p.setState('idle');
      return;
    }
    if (o.phase !== 'there') this.walk(p, o, dt);
    else this.stay(p, o, dt);
  }

  private walk(p: Person, o: Outing, dt: number): void {
    const next = o.way[0] ?? (o.phase === 'go' ? o.at : null);
    if (!next) {
      p.setState('idle', `Back from ${o.venue.name}`);
      return;
    }
    const last = !o.way.length;
    if (o.phase === 'go') p.activity = o.role === 'keep' ? `Going to mind a counter at ${o.venue.name}` : o.role === 'perform' ? `Getting ready at ${o.venue.name}` : o.show ? `Going to see ${this.billed(o.show)}` : `Going to ${o.venue.name}`;
    else p.activity = `Leaving ${o.venue.name}`;
    const hurry = o.role === 'perform' ? 1.6 : o.show ? 1.35 : 1.1;
    const pace = Math.min(p.walkSpeed, 3.2) * hurry;
    const left = p.go(next, pace, dt);
    if (o.leg <= 0) o.leg = 25 + left / (pace * 0.35);
    // (Corners need not be touched, only gone round.)
    if (left < (last ? 0.45 : 1.1)) {
      o.leg = 0;
      if (last) this.arrive(p, o);
      else o.way.shift();
    } else if ((o.leg -= dt) <= 0) {
      // In a crush, near enough will do.
      if (last && left < 1.8) {
        this.arrive(p, o);
        return;
      }
      this.stats.gaveUp++;
      p.setState('idle', 'Thinking better of it');
    }
  }

  private arrive(p: Person, o: Outing): void {
    o.phase = 'there';
    o.since = 0;
    const v = o.venue;
    this.stats.visits[v.kind] = (this.stats.visits[v.kind] ?? 0) + 1;
    if (o.seat?.sit && o.role !== 'ride') p.perch();
    if (o.role === 'ride' && v.ride) {
      const taken = new Set(this.sim.people.map((q) => (q.outing?.venue === v ? q.outing.mount : -1)));
      let bd = Infinity;
      for (let i = 0; i < v.ride.n; i++) {
        if (taken.has(i)) continue;
        v.ride.at(i, _p);
        const d = _p.distanceToSquared(p.pos);
        if (d < bd) {
          bd = d;
          o.mount = i;
        }
      }
      if (o.mount < 0) o.stay = 3;
      else {
        p.perch();
        this.stats.rides++;
      }
    }
    // Whoever is near gets to know them a little.
    if (o.role !== 'perform') {
      for (const q of this.sim.people) {
        if (q === p || q.outing?.venue !== v || q.outing.phase !== 'there' || q.pos.distanceToSquared(p.pos) > 9) continue;
        p.will.bond(q.name, 0.05);
        q.will.bond(p.name, 0.05);
      }
    }
  }

  private stay(p: Person, o: Outing, dt: number): void {
    const v = o.venue;
    o.since += dt;
    if (o.mount >= 0 && v.ride) {
      const yaw = v.ride.at(o.mount, _p);
      p.sitAt(_p, yaw, dt);
      p.activity = `Riding the carousel at ${v.name}`;
      if (Math.random() < dt * 0.2) p.wave = 1.2;
    } else if (p.perched) {
      p.sitAt(o.at, Math.atan2(o.look.x - o.at.x, o.look.z - o.at.z), dt);
      p.activity = this.sitting(o);
    } else {
      if (o.role === 'perform' && o.show?.phase === 'on') this.perform(p, o, dt);
      else {
        if (Math.hypot(o.at.x - p.pos.x, o.at.z - p.pos.z) > 0.6) p.go(o.at, 1.4, dt);
        else p.faceToward(o.look, dt, 4);
        if (o.role === 'keep') {
          p.activity = `Minding a counter at ${v.name}`;
          if (Math.random() < dt * 0.25) p.wave = 1;
        } else if (o.role === 'perform') p.activity = `Waiting to begin at ${v.name}`;
        else p.activity = o.spot?.doing ?? `Looking round ${v.name}`;
      }
    }
    // A meal and something to drink, paid for if they can.
    if (v.kind === 'tavern' && o.role !== 'perform' && o.role !== 'keep' && p.hunger > 0.22 && o.since > 4) this.dine(p, v);
    if (o.show) {
      if (o.show.phase === 'on' && o.role === 'watch' && Math.random() < dt * (o.show.kind === 'bout' ? 0.16 : 0.05)) p.wave = 1.4;
      if (o.role === 'watch' && !this.shows.includes(o.show)) this.leave(p);
      return;
    }
    if (o.since > o.stay || (!this.open(v) && o.since > 5)) {
      if (o.role === 'keep') this.pay(p, 3);
      else if (o.role === 'visit' && o.spot) this.shop(p, v);
      p.will.mood = Math.min(1, p.will.mood + 0.05);
      this.leave(p);
    }
  }

  private sitting(o: Outing): string {
    const { show, venue: v } = o;
    if (show) return show.phase === 'call' ? `Waiting for ${this.billed(show)} to begin` : show.phase === 'bow' ? 'Cheering' : `Watching ${this.billed(show)}`;
    return v.kind === 'tavern' ? `Having a drink at ${v.name}` : `Sitting in ${v.name}`;
  }

  private billed(s: Show): string {
    return s.kind === 'play' ? `“${s.title}”` : s.kind === 'music' ? 'the music' : s.kind === 'talk' ? `${s.cast[0]?.name.split(' ')[0] ?? 'the speaker'}’s speech` : 'the bout';
  }

  /** Set off for home, by the way they came. */
  private leave(p: Person): void {
    const o = p.outing!;
    if (o.mount >= 0) {
      // Down at the side of the carousel, wherever it has got to.
      const c = o.venue.focus;
      const [dx, dz] = [p.pos.x - c.x, p.pos.z - c.z];
      const k = 5.4 / (Math.hypot(dx, dz) || 1);
      o.way = [new THREE.Vector3(c.x + dx * k, o.venue.y, c.z + dz * k)];
      o.mount = -1;
    } else o.way = [...o.via].reverse().concat(o.venue.door);
    p.perched = false;
    if (o.seat?.by === p) o.seat.by = null;
    if (o.spot?.worker === p) o.spot.worker = null;
    o.seat = null;
    o.spot = null;
    o.phase = 'leave';
    o.leg = 0;
  }

  // --------------------------------------------------------------- money

  pay(p: Person, coins: number): void {
    p.purse = Math.min(PURSE, p.purse + coins);
  }

  private spend(p: Person, coins: number, v: Venue): void {
    p.purse -= coins;
    const keeper = v.posts.map((s) => s.worker as Person | null).find((k) => k?.alive);
    if (keeper) this.pay(keeper, coins);
  }

  /** What fighters spend their winnings on: draughts, and better arms. */
  private equip(p: Person, v: Venue): boolean {
    const what = wants(p.purse, p.draughts, p.gear);
    if (!what) return false;
    this.stats.sold++;
    if (what === 'draught') {
      this.spend(p, DRAUGHT, v);
      p.draughts++;
      return true;
    }
    p.gear++;
    this.spend(p, GEAR[p.gear].price, v);
    p.will.remember(`Bought ${GEAR[p.gear].name} arms at ${v.name}`, 0.4, this.sim.time);
    this.sim.event('craft', `${p.name} paid ${GEAR[p.gear].price} coins for ${GEAR[p.gear].name} arms at ${v.name}`, p.css, v.realm);
    return true;
  }

  /** Buy something, if there is anything they can afford and the realm has the makings of it. */
  private shop(p: Person, v: Venue): void {
    if (p.isWielder && this.equip(p, v)) return;
    if (p.holding || this.sim.things.crowded) return;
    const { store } = this.sim.society.tribeOf(v.realm);
    const wares = (GOODS[v.kind] ?? []).filter(([k, price]) => price <= p.purse && (Object.entries(COST[k]!) as [Res, number][]).every(([r, n]) => store[r] >= n + KEEP[r]));
    if (!wares.length || Math.random() > 0.45) return;
    const [kind, price] = pick(wares);
    this.spend(p, price, v);
    this.stats.sold++;
    for (const [r, n] of Object.entries(COST[kind]!) as [Res, number][]) store[r] -= n;
    if (kind === 'basket' && p.hunger > 0.35) {
      p.hunger = Math.max(0, p.hunger - MATTER.basket.food!);
      return;
    }
    const t = this.sim.things.add(kind, p.pos, p.name);
    this.sim.things.hold(t, p);
    p.will.remember(`Bought ${MATTER[kind].what} at ${v.name}`, 0.15, this.sim.time);
  }

  private dine(p: Person, v: Venue): void {
    const tribe = this.sim.society.tribeOf(v.realm);
    if (tribe.store.food < 3 || tribe.take('food', 1) < 1) return;
    if (p.purse > 0) this.spend(p, 1, v);
    this.stats.meals++;
    this.sim.society.stats.eaten++;
    p.hunger = Math.max(0, p.hunger - 0.9);
    p.hp = Math.min(p.maxHp, p.hp + p.maxHp * 0.15);
  }

  // --------------------------------------------------------------- shows

  update(dt: number): void {
    if (!this.on) return;
    for (let i = this.shows.length - 1; i >= 0; i--) if (!this.run(this.shows[i], dt)) this.shows.splice(i, 1);
    this.lookT -= dt;
    if (this.lookT > 0) return;
    this.lookT = 3;
    for (const r of this.sim.realms) this.arrange(r);
  }

  /** See whether anybody in a realm could put something on now. */
  private arrange(r: Realm): void {
    const { sim } = this;
    if (!r.venues.length || this.shows.some((s) => s.venue.realm === r) || sim.besieged(r)) return;
    for (const v of r.venues) {
      const st = STAGE[v.kind];
      if (!st) continue;
      if (sim.day.phase < st.from || sim.day.phase > st.to) {
        // Not every stage in the world opens on the same stroke.
        if (this.rested.get(v.id) !== Infinity) this.rested.set(v.id, Infinity);
        continue;
      }
      const rested = this.rested.get(v.id) ?? 0;
      if (rested === Infinity) this.rested.set(v.id, sim.time + Math.random() * 110);
      if (rested > sim.time) continue;
      this.rested.set(v.id, sim.time + 20 + Math.random() * 20);
      const cast = this.casting(r, st.kind, st.cast);
      if (!cast) continue;
      this.rested.set(v.id, sim.time + 320 + Math.random() * 200);
      this.bill(v, st.kind, cast);
      return;
    }
  }

  private casting(r: Realm, kind: ShowKind, n: number): Person[] | null {
    const { sim } = this;
    if (kind === 'bout') {
      const fit = sim.people.filter((p) => p.kind === 'wielder' && p.realm === r && this.free(p) && p.hp > p.maxHp * 0.85 && p.hunger < 0.6);
      if (fit.length < 2 || sim.activeDuels() >= 5) return null;
      // The better known, the more likely to be asked.
      const a = fit.map((p) => ({ p, s: Math.random() * (40 + p.fame) })).sort((x, y) => y.s - x.s)[0].p;
      const rest = fit.filter((p) => p !== a).sort((x, y) => a.will.likes(x.name) - a.will.likes(y.name));
      return [a, rest[Math.floor(Math.random() ** 2 * rest.length)]];
    }
    const calling = kind === 'talk' ? ['Scholar', 'Archivist', 'Signal Monk', 'Pilgrim'] : ['Musician', 'Courier', 'Scholar'];
    const fit = sim.people
      .filter((p) => p.kind === 'citizen' && !p.job && p.realm === r && this.free(p))
      .map((p) => ({ p, s: (calling.includes(p.title) ? 1 : 0) + p.will.is(kind === 'talk' ? 'proud' : 'playful') + Math.random() * 0.4 }))
      .sort((a, b) => b.s - a.s);
    // A play can be put on by two at a pinch.
    if (fit.length < Math.min(n, 2)) return null;
    return fit.slice(0, n).map((x) => x.p);
  }

  private bill(v: Venue, kind: ShowKind, cast: Person[]): void {
    const { sim } = this;
    const show: Show = { kind, venue: v, cast, crowd: new Set(), phase: 'call', until: sim.time + 95, told: sim.time, title: pick(kind === 'play' ? PLAYS : kind === 'music' ? TUNES : TALKS) };
    this.shows.push(show);
    cast.forEach((p, i) => {
      const m = v.marks[i % v.marks.length];
      this.send(p, v, 'perform', { at: m.pos, via: m.via, stay: 999 });
      p.outing!.show = show;
      if (kind === 'bout') p.outing!.look.copy(v.focus);
    });
    // Word gets round.
    for (const p of sim.people) if (p.realm === v.realm && this.free(p) && Math.random() < 0.75) this.watch(p, show);
    const [a, b] = cast.map((p) => p.name);
    const text = kind === 'play' ? `${v.name} is putting on “${show.title}”` : kind === 'music' ? `${a} is to play at ${v.name} tonight` : kind === 'talk' ? `${a} is to speak in ${v.name} on ${show.title}` : `${a} will meet ${b} in ${v.name}`;
    sim.event('show', text, v.realm.def.css, v.realm);
  }

  /** One tick of a show. False once it is over. */
  private run(s: Show, dt: number): boolean {
    const { sim } = this;
    const v = s.venue;
    const now = sim.time;
    if (sim.besieged(v.realm)) return this.end(s);
    const here = s.cast.filter((p) => p.outing?.show === s && p.outing.phase === 'there');
    if (s.phase === 'call') {
      if (s.kind === 'bout' ? s.cast.some((p) => p.outing?.show !== s) : !s.cast.some((p) => p.outing?.show === s)) return this.end(s);
      const seated = [...s.crowd].filter((p) => p.outing?.phase === 'there').length;
      const ready = here.length === s.cast.length && (seated >= s.crowd.size * 0.7 || s.until - now < 35);
      if (!ready && now < s.until) return true;
      if (here.length < (s.kind === 'bout' ? 2 : 1)) return this.end(s);
      this.begin(s);
      return true;
    }
    if (s.phase === 'on') {
      if (now - s.told > 6) {
        s.told = now;
        this.film(s, 2.5);
      }
      if (s.kind === 'bout') {
        const [a, b] = s.cast;
        // The ring's wall is not to be got over.
        for (const p of s.cast) {
          const [dx, dz] = [p.pos.x - v.x, p.pos.z - v.z];
          const d = Math.hypot(dx, dz);
          if (d < RING - 0.7 || p.duelWith === null) continue;
          p.pos.x = v.x + (dx / d) * (RING - 0.7);
          p.pos.z = v.z + (dz / d) * (RING - 0.7);
        }
        if (a.duelWith !== b || b.duelWith !== a) return this.bow(s, null);
        if (now > s.until) {
          sim.endDuel(a, b, null);
          return this.bow(s, null);
        }
        return true;
      }
      if (!here.length) return this.end(s);
      const lead = here[0];
      if (lead.camDist < 90 && Math.random() < dt * (s.kind === 'music' ? 2.2 : 0.8)) {
        this.ctx.glow.emit({ pos: lead.center, count: 1, spread: 0.4, speed: 0.5, vel: _p.set(0, 1.3, 0), color: v.realm.def.color, size: 0.28, life: 1.3, intensity: 2.4, sprite: 'star' });
      }
      return now < s.until || this.bow(s, null);
    }
    for (const p of s.crowd) if (p.outing?.phase === 'there' && Math.random() < dt * 1.4) p.wave = 1.2;
    return now < s.until || this.end(s);
  }

  private begin(s: Show): void {
    const { sim } = this;
    const v = s.venue;
    s.phase = 'on';
    s.until = sim.time + STAGE[v.kind]!.lasts;
    s.told = sim.time;
    this.stats.shows[s.kind] = (this.stats.shows[s.kind] ?? 0) + 1;
    if (s.kind === 'bout') {
      const [a, b] = s.cast;
      a.yaw = Math.atan2(b.pos.x - a.pos.x, b.pos.z - a.pos.z);
      b.yaw = a.yaw + Math.PI;
      sim.startDuel(a, b, false, `${a.name} and ${b.name} face each other in ${v.name}, before ${s.crowd.size} onlookers`);
    }
    this.film(s, 9);
  }

  private film(s: Show, weight: number): void {
    const v = s.venue;
    const caption = `${v.name} · ${s.kind === 'play' ? `“${s.title}”` : s.kind === 'music' ? `${s.cast[0].name} plays “${s.title}”` : s.kind === 'talk' ? `${s.cast[0].name} on ${s.title}` : `${s.cast[0].name} against ${s.cast[1].name}`}`;
    this.sim.ping(v.focus, weight, null, v.realm, { dist: s.kind === 'music' || s.kind === 'talk' ? 11 : 17, height: s.kind === 'bout' ? 9 : 5, caption });
  }

  /** Called when any duel ends. True if it was a bout, which has its own ending. */
  decided(winner: Person, loser: Person): boolean {
    const s = this.shows.find((x) => x.kind === 'bout' && x.phase === 'on' && x.cast.includes(winner) && x.cast.includes(loser));
    if (!s) return false;
    this.bow(s, winner);
    return true;
  }

  private bow(s: Show, winner: Person | null): boolean {
    const { sim } = this;
    const v = s.venue;
    if (s.phase === 'bow') return true;
    s.phase = 'bow';
    s.until = sim.time + 7;
    const seen = [...s.crowd].filter((p) => p.outing?.phase === 'there');
    for (const p of seen) {
      p.wave = 1.6;
      p.will.mood = Math.min(1, p.will.mood + 0.12);
      if (winner) p.will.bond(winner.name, 0.06);
      else if (s.kind !== 'bout') for (const c of s.cast) p.will.bond(c.name, 0.05);
      // The hat goes round.
      if (p.purse > 1) {
        p.purse--;
        this.pay(winner ?? pick(s.cast), 1);
      }
    }
    if (s.kind === 'bout') {
      if (!winner) return true;
      const loser = s.cast.find((p) => p !== winner)!;
      this.pay(winner, 8);
      this.pay(loser, 3);
      winner.wave = 2;
      winner.will.remember(`Won a bout in ${v.name}`, 0.6, sim.time);
      sim.event('show', `${winner.name} beat ${loser.name} in ${v.name}, to the cheers of ${seen.length}`, winner.css, v.realm);
      return true;
    }
    for (const p of s.cast) {
      if (p.outing?.show !== s) continue;
      p.wave = 1.5;
      this.pay(p, 3);
      p.will.remember(s.kind === 'talk' ? `Spoke in ${v.name} on ${s.title}` : `${s.kind === 'play' ? 'Played in' : 'Played'} “${s.title}” at ${v.name}`, 0.5, sim.time);
    }
    if (seen.length > 3) sim.event('show', s.kind === 'play' ? `“${s.title}” ended to applause from ${seen.length} at ${v.name}` : `${seen.length} people heard ${s.cast[0].name} at ${v.name}`, v.realm.def.css, v.realm);
    return true;
  }

  private end(s: Show): false {
    for (const p of s.cast) {
      if (p.outing?.show !== s) continue;
      p.outing.show = null;
      if (p.outing.phase === 'there') this.leave(p);
      else p.setState('idle');
    }
    for (const p of [...s.crowd]) {
      if (p.outing?.show !== s) continue;
      p.outing.show = null;
      if (p.outing.phase === 'there') this.leave(p);
      else p.setState('idle');
    }
    return false;
  }

  /** On the stage: a few steps this way and that, and big gestures. */
  private perform(p: Person, o: Outing, dt: number): void {
    const s = o.show!;
    if (s.kind === 'play') {
      p.activity = `Playing in “${s.title}”`;
      const i = s.cast.indexOf(p);
      const turn = Math.floor(o.since / 7);
      if (p.go(o.venue.marks[(i + turn) % o.venue.marks.length].pos, 1.3, dt) > 0.7) return;
      const other = s.cast[(i + 1) % s.cast.length];
      if (turn % 2 && other !== p && other.outing?.show === s) p.faceToward(other.pos, dt, 4);
      else p.faceToward(o.look, dt, 4);
    } else {
      p.activity = s.kind === 'music' ? `Playing “${s.title}”` : `Speaking on ${s.title}`;
      if (Math.hypot(o.at.x - p.pos.x, o.at.z - p.pos.z) > 0.6) p.go(o.at, 1.3, dt);
      else p.faceToward(o.look, dt, 4);
    }
    if (Math.random() < dt * 0.22) p.wave = 1.1;
  }

  // ----------------------------------------------------------------- HUD

  view(): PlaceView[] {
    const out: PlaceView[] = [];
    for (const r of this.sim.realms) {
      for (const v of r.venues) {
        let n = 0;
        for (const p of this.sim.people) if (p.outing?.venue === v && p.outing.phase === 'there') n++;
        const s = this.shows.find((x) => x.venue === v);
        for (const p of s?.kind === 'bout' && s.phase === 'on' ? s.cast : []) if (p.alive) n++;
        out.push({
          key: `place:${v.id}`, name: v.name, label: v.label, icon: VENUES[v.kind].icon, realm: r.def.name, realmId: r.def.id, css: r.def.css, people: n,
          on: s ? (s.phase === 'call' ? 'About to begin: ' : '') + (s.kind === 'play' ? `“${s.title}”` : s.kind === 'music' ? `${s.cast[0].name} plays` : s.kind === 'talk' ? `${s.cast[0].name} speaks` : `${s.cast[0].name} against ${s.cast[1].name}`) : null,
        });
      }
    }
    return out;
  }

  find(id: string): Venue | null {
    for (const r of this.sim.realms) for (const v of r.venues) if (v.id === id) return v;
    return null;
  }
}
