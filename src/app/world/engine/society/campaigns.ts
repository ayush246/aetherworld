/**
 * Tribes at odds: raids on a rival's stockpile, wars between factions and the storming of realms,
 * marches on Hollow nests, and help sent to friends. Decides who marches and sees each warband
 * (bands.ts) through to its end; who holds what is kept in factions.ts.
 */
import * as THREE from 'three';
import { Band, type BandGoal } from './bands';
import type { Ctx } from '../ctx';
import { type FactionDef, nativeFaction } from './factions';
import type { Hollow } from '../hollow/hollow';
import type { Person } from '../people/people';
import type { Realm } from '../land/realm';
import { RES, type Res } from './resources';
import type { Simulation } from '../sim';
import type { Society } from './society';
import { owned, type Tribe } from './tribe';

export class Campaigns {
  private lastRaid = -200;
  private lastStorm = -200;

  constructor(private readonly ctx: Ctx, private readonly sim: Simulation, private readonly society: Society) {}

  /** What a tribe marches for, most pressing first. True if it went out against a nest. */
  muster(t: Tribe): boolean {
    if (!t.band && this.purge(t)) return true;
    this.storm(t);
    this.raid(t);
    return false;
  }

  /** Nests: the realm's own tribe marches on them, friends lend a hand. */
  private purge(t: Tribe): boolean {
    const sim = this.sim;
    for (const h of sim.hollow) {
      if (!h.alive || h.kind !== 'nest' || h.realm.isWilds) continue;
      const owner = this.society.tribeOf(h.realm);
      if (owner !== t && t.relation(owner) < 0.4) continue;
      const b = this.formBand(t, 'purge', h.realm, null, h, null, owner === t ? 4 : 2);
      if (b) {
        this.society.stats.purges++;
        if (owner !== t || b.members.every((p) => p.realm === h.realm)) b.phase = 'march';
        return true;
      }
    }
    return false;
  }

  /** Raids: short of something, a rival has it, and our fighters outnumber their guard. */
  private raid(t: Tribe): void {
    const sim = this.sim;
    const now = sim.time;
    if (t.band || t.aggression <= 0 || now <= t.raidCd || now - this.lastRaid <= 150 || this.society.tribes.some((o) => o.band?.goal === 'raid')) return;
    const want = RES.slice().sort((a, b) => t.need(b) - t.need(a))[0];
    const hungry = t.need(want) > 0.5;
    if (hungry || Math.random() < t.aggression * 0.25) {
      const atWar = (o: Tribe) => this.society.factions.atWar(this.society.side(t.realm), this.society.side(o.realm));
      const victims = this.society.tribes
        .filter((o) => o !== t && o.realm.def.id !== 'nexus' && this.society.side(o.realm) !== this.society.side(t.realm) && (t.relation(o) < -0.2 || atWar(o)) && o.store[want] >= 15 && sim.nextHop(t.realm, o.realm))
        .sort((a, b) => t.relation(a) - Number(atWar(a)) * 0.6 - b.store[want] * 0.01 - (t.relation(b) - Number(atWar(b)) * 0.6 - a.store[want] * 0.01));
      const v = victims[0];
      if (v) {
        const guards = sim.people.filter((p) => p.kind === 'wielder' && p.home === v.realm && p.realm === v.realm && p.alive).length;
        const size = t.aggression > 0.4 ? 4 : 3;
        if (size >= guards * 0.6) {
          const b = this.formBand(t, 'raid', v.realm, v, null, want, size);
          if (b) {
            this.lastRaid = now;
            this.society.stats.raids++;
            t.raidCd = now + 480 + Math.random() * 360;
            t.shift(v, -0.05);
            this.society.factions.provoke(this.society.side(t.realm), this.society.side(v.realm), 0.06);
          }
        }
      }
    }
  }

  /** A wielder's raid duel ended. */
  onRaidDuel(winner: Person, loser: Person): void {
    const raider = loser.band?.attack ? loser : null;
    if (raider) {
      const band = raider.band!;
      this.leave(raider, 'Driven off · heading home');
      this.sim.event('duel', `${winner.name} drove off ${raider.name}, ${band.goal === 'conquer' ? 'an attacker' : 'a raider'} of the ${band.tribe.name}`, winner.css, winner.realm);
    } else {
      loser.raidRest = this.sim.time + 45;
      this.sim.event('duel', `${winner.band?.goal === 'conquer' ? 'Invader' : 'Raider'} ${winner.name} beat ${loser.name} at the ${owned(this.society.tribeOf(loser.realm).name)} stockpile`, winner.css, winner.realm);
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
      .filter((p) => p.kind === 'wielder' && p.home === t.realm && p.alive && !p.band && !p.venture && !p.duelWith && !p.inTransit && p.state !== 'fight' && !p.benched && p.hunger < 0.6)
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
        this.society.stats.eaten++;
      }
    }
    t.band = band;
    return band;
  }

  update(t: Tribe, dt: number): void {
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
        this.society.stats.raidsRepelled++;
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
    if (b.goal === 'conquer' && b.phase !== 'return' && !this.society.factions.atWar(this.society.side(t.realm), this.society.side(b.realm))) {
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
          this.sim.event(b.goal === 'conquer' ? 'war' : 'combat', `A warband of the ${t.name} ${what}`, (b.goal === 'conquer' && this.society.side(t.realm)?.css) || t.css, t.realm);
          this.sim.ping(t.stockpile, 5, b.leader, t.realm);
        }
        return;
      case 'march':
        if (near(b.objective, 24, b.realm).length) {
          b.phase = 'act';
          b.phaseT = 0;
          if (b.goal === 'raid') this.sim.ping(b.objective, 10, b.leader, b.realm);
          else if (b.goal === 'conquer') {
            this.sim.event('war', `The ${t.name} are storming ${b.realm.def.name}`, this.society.side(t.realm)?.css ?? t.css, b.realm);
            this.sim.ping(b.objective, 14, b.leader, b.realm);
          }
        } else if (b.phaseT > 200) this.disband(t, null);
        return;
      case 'act':
        if (b.attack) this.raidAct(t, b, dt);
        else if (b.goal === 'purge' && (!b.nest?.alive)) {
          b.phase = 'return';
          b.phaseT = 0;
        } else if (b.goal === 'aid' && (b.phaseT > 90 || !this.sim.hollow.some((h) => h.alive && h.realm === b.realm))) {
          b.phase = 'return';
          b.phaseT = 0;
          if (b.realm !== t.realm) t.shift(this.society.tribeOf(b.realm), 0.08);
        }
        return;
      case 'return': {
        const home = near(t.stockpile, 10, t.realm);
        if (b.loot && home.length) {
          t.add(b.loot.kind, b.loot.amount);
          this.sim.event('combat', `The ${owned(t.name)} raiders came home with ${Math.round(b.loot.amount)} ${b.loot.kind}`, t.css, t.realm);
          b.loot = null;
        }
        if ((!b.loot && (home.length || b.phaseT > 30)) || b.phaseT > 150) this.disband(t, null);
        return;
      }
    }
  }

  /**
   * Whether someone would fight for the holder of `v` against a warband of `t`. People do not
   * resist an army of their own faction come to free them; their occupier's fighters do.
   */
  private defends(p: Person, v: Tribe, t: Tribe, conquest: boolean): boolean {
    if (!conquest) return p.home === v.realm;
    const holder = this.society.side(v.realm);
    if (this.society.side(t.realm) === nativeFaction(v.realm.def.id)) return nativeFaction(p.home.def.id) === holder;
    return p.home === v.realm || (this.society.side(p.home) === holder && nativeFaction(p.home.def.id) === holder);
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
        this.society.stats.raidsRepelled++;
        this.sim.event('war', `${v.realm.def.name} held against the ${t.name}`, this.society.side(v.realm)?.css ?? v.css, v.realm);
      }
      return;
    }
    if (b.hold > 10) {
      const kind = b.want && v.store[b.want] >= 4 ? b.want : RES.slice().sort((x, y) => v.store[y] - v.store[x])[0];
      const amount = v.take(kind, Math.min(v.store[kind] * 0.4, 10 + 6 * b.members.length));
      b.loot = { kind, amount };
      b.phase = 'return';
      b.phaseT = 0;
      this.society.stats.raidsWon++;
      v.shift(t, -0.3);
      this.society.factions.provoke(this.society.side(t.realm), this.society.side(v.realm), 0.12);
      this.sim.event('combat', `Raiders of the ${t.name} plundered ${Math.round(amount)} ${kind} from the ${v.name}`, t.css, v.realm);
      this.sim.ping(v.stockpile, 8, b.leader, v.realm);
    } else if (b.phaseT > 150) {
      // Held off long enough: the raiders give up and go home empty-handed.
      b.phase = 'return';
      b.phaseT = 0;
      this.society.stats.raidsRepelled++;
      this.sim.event('combat', `The ${v.name} held off raiders of the ${t.name}`, v.css, v.realm);
    }
  }

  /** The attackers hold the stockpile: the realm is theirs. */
  private conquer(t: Tribe, b: Band): void {
    const { sim, ctx } = this;
    const v = b.victim!;
    const by = this.society.side(t.realm)!;
    const from = this.society.side(v.realm)!;
    const name = v.realm.def.name;
    this.society.factions.capture(v.realm.def.id, by);
    this.society.stats.captures++;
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
  raiseColours(): void {
    for (const t of this.society.tribes) t.fly(this.society.side(t.realm)?.color ?? t.realm.def.color);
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
    const t = this.society.tribes.find((x) => x.realm.def.id === id);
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
    for (const x of this.society.tribes) {
      if (!a.homes.includes(x.realm.def.id)) continue;
      for (const y of this.society.tribes) {
        if (!b.homes.includes(y.realm.def.id)) continue;
        sum -= x.relation(y);
        n++;
      }
    }
    return n ? sum / n : 0;
  }

  /** How badly a realm's people are doing, 0 … 1: empty stores and Hollow in the streets. */
  private hardship(id: string): number {
    const t = this.society.tribes.find((x) => x.realm.def.id === id);
    if (!t) return 0;
    return 0.7 * t.need('food') + (this.sim.besieged(t.realm) ? 0.3 : 0);
  }

  /** Wars break out and burn out; occupied realms rise. */
  politics(dt: number): void {
    const { sim } = this;
    for (const n of this.society.factions.tick(sim.time, dt, (r) => this.strength(r), (a, b) => this.grudge(a, b), (r) => this.hardship(r))) {
      if (n.kind === 'war') {
        sim.event('war', n.feared ? `The ${n.a.name} rose against the ${n.b.name}, grown too strong for comfort` : `War: the ${n.a.name} against the ${n.b.name}`, n.a.css, null);
        // Both sides are ready to march.
        for (const t of this.society.tribes) if (this.society.side(t.realm) === n.a || this.society.side(t.realm) === n.b) t.stormCd = sim.time + 10 + Math.random() * 50;
      } else if (n.kind === 'truce') sim.event('war', `The ${n.a.name} and the ${n.b.name} agreed a truce`, '#bfe0c8', null);
      else {
        const t = this.society.tribes.find((x) => x.realm.def.id === n.realm)!;
        this.society.stats.revolts++;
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
    const f = this.society.factions;
    const mine = this.society.side(t.realm);
    const now = sim.time;
    if (t.band || !mine || now < t.stormCd || now - this.lastStorm < 45) return;
    // A restless subject people will not fight for its occupier.
    if ((f.unrest.get(t.realm.def.id) ?? 0) > 0.5) return;
    if (this.society.tribes.filter((o) => o.band?.goal === 'conquer').length >= 2) return;
    const own = nativeFaction(t.realm.def.id);
    let best: Tribe | null = null;
    let bs = -Infinity;
    for (const o of this.society.tribes) {
      const theirs = this.society.side(o.realm);
      if (!f.atWar(mine, theirs) || !sim.nextHop(t.realm, o.realm)) continue;
      // Nobody marches on their own kin for a foreign master.
      const kin = nativeFaction(o.realm.def.id);
      if (own !== mine && kin === own) continue;
      if (this.society.tribes.some((q) => q.band?.goal === 'conquer' && q.band.realm === o.realm)) continue;
      // Their own people under a foreign flag first; then the weak, the near, and wherever few are at home to fight.
      const guards = sim.people.filter((p) => p.isWielder && p.alive && p.realm === o.realm && !p.inTransit).length;
      const s = (kin === mine ? 4 : 0) - this.strength(o.realm.def.id) * 0.35 - guards * 0.25 - t.realm.center.distanceTo(o.realm.center) * 0.0015 + Math.random() * 2;
      if (s > bs) {
        bs = s;
        best = o;
      }
    }
    if (!best) return;
    const b = this.formBand(t, 'conquer', best.realm, best, null, null, 5);
    if (!b) return;
    this.lastStorm = now;
    this.society.stats.assaults++;
    t.stormCd = now + 170 + Math.random() * 130;
  }

  /** A rift opened: friends of the realm's tribe send a fighter. */
  onRift(realm: Realm): void {
    const t = this.society.tribeOf(realm);
    // Only when the realm is thinly defended; close friends first.
    const defenders = this.sim.people.filter((p) => p.isWielder && p.alive && p.realm === realm && !p.inTransit).length;
    if (defenders >= 5) return;
    let sent = 0;
    for (const o of this.society.tribes.filter((x) => x !== t && !x.band && x.relation(t) > 0.45 && !this.society.factions.atWar(this.society.side(x.realm), this.society.side(t.realm))).sort((a, b) => b.relation(t) - a.relation(t))) {
      if (sent >= 2 || Math.random() > 0.5) continue;
      const b = this.formBand(o, 'aid', realm, null, null, null, 2);
      if (b) {
        b.phase = 'march';
        sent++;
      }
    }
  }
}
