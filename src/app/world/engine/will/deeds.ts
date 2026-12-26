/**
 * What people do of their own accord. Now and then each looks around, asks what they want most
 * (will.ts), has the planner work out how to get there from what is at hand, and sets about it step
 * by step. Along the way they make friends and enemies, learn from one another, steal, feast, make
 * music, plant, build cairns, blow up nests, and found fellowships. None of it is scheduled.
 */
import * as THREE from 'three';
import { Company } from './company';
import type { Ctx } from '../ctx';
import { type Kind, MATTER } from '../things/matter';
import { apply } from './outcomes';
import type { Person } from '../people/people';
import { Prospects } from './prospects';
import { about, type Choice, DOING, first, PACE, type Quest, REMOTE } from './quest';
import type { Simulation } from '../sim';
import type { Thing } from '../things/things';
import { bit, type Deed, type GoalId, goalText, plan, standingDeeds, WANT } from './will';

export class Deeds {
  /** Fellowships, and gatherings round a fire. */
  readonly company: Company;
  /** What there is to do, and how. */
  readonly prospects: Prospects;
  /** Off in training runs. */
  on = false;
  readonly stats = { begun: {} as Record<string, number>, done: {} as Record<string, number>, given: 0, stolen: 0, caught: 0, taught: 0 };
  private newsAt = -99;

  constructor(readonly ctx: Ctx, readonly sim: Simulation) {
    this.company = new Company(ctx, sim);
    this.prospects = new Prospects(sim, this.company);
  }

  // ------------------------------------------------------------ choosing

  /** Take up what they were about, or think of something to do. True if they are now at it. */
  consider(p: Person): boolean {
    if (!this.on || p.carry || p.band || p.venture) return false;
    const now = this.sim.time;
    // With nothing in the stores, finding food comes before anything, at any hour.
    const starved = p.kind !== 'mentor' && p.hunger > 0.75 && this.prospects.famished(p);
    if (p.quest && starved && p.quest.goal !== 'eat') this.giveUp(p);
    if (p.quest) return this.resume(p);
    if (starved) {
      const c = this.prospects.best(p);
      return !!c && this.begin(p, c.choice, c.steps, c.facts, c.at);
    }
    if (now < p.willAt || p.kind === 'mentor' || p.hunger > 0.75) return false;
    // Whoever has work to do does it more often than not, and most people sleep at night.
    if (this.sim.day.isNight && !p.race.nocturnal && !(p.will.is('playful') + p.will.is('bold') > 1.15)) return false;
    if (this.sim.besieged(p.realm) && !this.sim.society.nestIn(p.realm)) return false;
    if (this.tryJoin(p)) return true;
    const c = this.prospects.best(p);
    if (!c) {
      p.willAt = now + 30 + Math.random() * 40;
      return false;
    }
    return this.begin(p, c.choice, c.steps, c.facts, c.at);
  }

  /** Go and see what the fire or the music is about. */
  private tryJoin(p: Person): boolean {
    for (const g of this.company.gatherings) {
      if (g.realm !== p.realm || g.host === p || g.guests.has(p) || g.guests.size >= 10 || g.until - this.sim.time < 14 || g.at.distanceTo(p.pos) > 110) continue;
      if (p.will.likes(g.host.name) < -0.25 || Math.random() > 0.45 + p.will.is('playful') * 0.5) continue;
      p.quest = this.quest(p, { goal: 'join', at: g.at, steps: [{ id: 'join', cost: 0 }], gathering: g });
      p.pursue(g.kind === 'music' ? 'Drawn by the music' : g.kind === 'feast' ? 'Going to the feast' : `Answering ${first(g.host)}'s call`);
      return true;
    }
    return false;
  }

  private quest(p: Person, over: Partial<Quest> & Pick<Quest, 'goal' | 'at' | 'steps'>): Quest {
    return { who: null, where: null, realm: p.realm, i: 0, facts: 0, thing: null, node: null, gathering: null, aimed: false, walk: 0, busy: 0, tries: 0, since: this.sim.time, ...over };
  }

  begin(p: Person, { goal, who, where }: Choice, steps: Deed[], facts: number, at: THREE.Vector3): boolean {
    p.quest = this.quest(p, { goal, who, where, steps, facts, at });
    this.stats.begun[goal] = (this.stats.begun[goal] ?? 0) + 1;
    p.pursue(this.purpose(p));
    // Fellows lend a hand with what one person can hardly do alone.
    const f = goal === 'blast' || goal === 'douse' ? this.company.fellowshipOf(p.name) : null;
    if (f) {
      for (const q of this.sim.people.filter((x) => f.members.includes(x.name) && about(p, x) && !x.quest).slice(0, 2)) {
        q.will.ambition = { goal, until: this.sim.time + 120 };
        q.willAt = 0;
      }
    }
    return true;
  }

  /** What they are after, in words. */
  purpose(p: Person): string {
    const q = p.quest;
    if (p.venture) return this.sim.ventures.purpose(p);
    if (!q) return p.will.ambition ? goalText(p.will.ambition.goal, p.will.ambition.who, this.sim.realmById(p.will.ambition.where ?? '')?.def.name) : '';
    if (q.goal === 'join') return q.gathering?.kind === 'music' ? 'Listen to the music' : q.gathering?.kind === 'feast' ? 'Share the feast' : `Hear what ${q.gathering ? first(q.gathering.host) : 'they'} has to say`;
    return goalText(q.goal, q.who?.name, q.where?.def.name);
  }

  // --------------------------------------------------------------- doing

  private resume(p: Person): boolean {
    const q = p.quest!;
    const step = q.steps[q.i];
    if (this.sim.time - q.since > 480) return this.giveUp(p);
    const at = step && REMOTE.has(step.id) ? q.where : q.realm;
    if (at && p.realm !== at) {
      // Nobody walks to another realm and back for the sake of a cairn.
      if (!step || !REMOTE.has(step.id)) return this.giveUp(p);
      p.planWhy = goalText(q.goal as GoalId, undefined, at.def.name);
      return p.routeTo(this.ctx, at) || this.giveUp(p);
    }
    q.aimed = false;
    p.pursue(this.purpose(p));
    return true;
  }

  private giveUp(p: Person): false {
    if (p.quest?.goal === p.will.ambition?.goal && p.quest && p.quest.tries > 1) p.will.ambition = null;
    p.quest = null;
    p.letGo();
    p.willAt = this.sim.time + 40 + Math.random() * 50;
    return false;
  }

  /** Another way round, now that the first has failed. */
  private rethink(p: Person): void {
    const q = p.quest!;
    const holding = p.holding?.kind ?? null;
    if (q.goal !== 'join' && ++q.tries <= 2) {
      if (q.facts & bit('fire') && !this.fireAt(q)) q.facts &= ~bit('fire', 'laid');
      const steps = plan(holding, q.facts, WANT[q.goal], [...this.prospects.sources(p, this.sim.things.in(p.realm)), ...standingDeeds({ mean: p.will.is('kind') * 3, shy: 1 })]);
      if (steps?.length) {
        Object.assign(q, { steps, i: 0, aimed: false, busy: 0, walk: 0 });
        return;
      }
    }
    this.giveUp(p);
    p.setState('idle', 'Thinking better of it');
  }

  fireAt(q: Quest): Thing | null {
    return this.sim.things.nearest(q.at, 3, (t) => t.fire > 0 && t.kind === 'log');
  }

  /** Where the current step happens. Null: it can't be done after all. */
  private aim(p: Person, q: Quest, id: string, kind: Kind | null): THREE.Vector3 | null {
    const { sim } = this;
    const things = sim.things.in(p.realm);
    switch (id) {
      case 'pick': case 'steal':
        q.thing = this.prospects.find(p, things, kind!, id === 'steal');
        if (q.thing) q.thing.claimed = sim.time + 45;
        return q.thing?.pos ?? null;
      case 'make': case 'store': return p.beside(sim.society.tribeOf(p.home).stockpile, 3.4);
      case 'fell': case 'dig': case 'forage': {
        const n = (q.node = this.prospects.node(p, id === 'fell' ? 'wood' : id === 'dig' ? 'stone' : 'food', 2));
        return n && p.beside(n.pos, n.kind === 'stone' ? 2.1 * n.size : 1.5);
      }
      case 'fill': return p.realm.spotsOf('well')[0]?.pos ?? null;
      case 'buy': case 'sell': return this.prospects.stall(p);
      case 'meet': case 'give': case 'sorry': case 'teach': case 'learn': case 'hit':
        return q.who && about(p, q.who, 170) ? q.who.pos : null;
      case 'burn':
        q.thing = things.find((t) => t.owner === q.who?.name && !t.holder && MATTER[t.kind].burns && t.fire <= 0) ?? null;
        return q.thing?.pos ?? null;
      case 'set': return p.beside(q.at, 4.4);
      case 'douse': case 'blow': return q.at;
      case 'stash': return p.door() ?? p.beside(q.at, 2);
      case 'envoy': case 'plunder': return q.where && p.realm === q.where ? p.beside(sim.society.tribeOf(q.where).stockpile, 3.4) : null;
      case 'join': {
        const g = q.gathering!;
        const n = g.guests.size;
        const a = n * 2.4 + 0.6;
        const r = 2.8 + (n > 5 ? 1.5 : 0);
        return new THREE.Vector3(g.at.x + Math.cos(a) * r, g.at.y, g.at.z + Math.sin(a) * r);
      }
      case 'drop': case 'eat': case 'stay': return p.pos;
      default: return p.beside(q.at, 1.5);
    }
  }

  /** One tick of going about it. */
  act(p: Person, dt: number): void {
    const q = p.quest;
    const step = q?.steps[q.i];
    if (!q || !step) {
      this.finish(p);
      return;
    }
    const [id, k] = step.id.split(':');
    const kind = (k ?? null) as Kind | null;
    if (REMOTE.has(id) && p.realm !== q.where) {
      if (!this.resume(p)) p.setState('idle', 'Thinking better of it');
      return;
    }
    const moving = !!q.who && (PACE[id][1] === 1.9 || id === 'hit');
    if (!q.aimed || (moving && !about(p, q.who!, 200))) {
      const to = this.aim(p, q, id, kind);
      if (!to) {
        this.rethink(p);
        return;
      }
      p.goal.copy(to);
      q.aimed = true;
      q.walk = q.busy = 0;
    }
    if (moving) p.goal.copy(q.who!.pos);
    if (q.thing && (id === 'pick' || id === 'steal')) {
      if (q.thing.gone || q.thing.holder) {
        q.aimed = false;
        q.thing = null;
        return;
      }
      p.goal.copy(q.thing.pos);
    }
    const [time, reach] = PACE[id];
    const left = Math.hypot(p.goal.x - p.pos.x, p.goal.z - p.pos.z);
    if (q.busy <= 0 && left > reach && !(left < reach + 3 && q.walk > 28)) {
      q.walk += dt;
      p.stride(p.goal, q.goal === 'douse' || q.goal === 'blast' || q.goal === 'eat' ? 2.1 : id === 'steal' ? 0.8 : 1.15, dt);
      p.activity = p.holding ? `${this.purpose(p)} · carrying ${MATTER[p.holding.kind].what}` : this.purpose(p);
      // Whoever they are coming to see stops to hear them out.
      if (moving && left < 7 && id !== 'hit') q.who!.heed(p, 4);
      if (q.walk > 75) this.rethink(p);
      return;
    }
    q.busy += dt;
    p.faceToward(id === 'join' ? q.gathering!.at : id === 'make' || id === 'store' ? this.sim.society.tribeOf(p.home).stockpile : (q.node && (id === 'fell' || id === 'dig' || id === 'forage')) ? q.node.pos : moving ? q.who!.pos : q.at, dt, 5);
    if (id === 'stay' || id === 'join') {
      if (!this.company.attend(p, q, dt)) this.finish(p);
      return;
    }
    if (moving && id !== 'hit') q.who!.heed(p, 3);
    p.activity = this.saying(id, kind, q);
    if (Math.random() < dt * 0.9) p.wave = 0.6;
    if (q.busy < time) return;
    if (!apply(this, p, q, id, kind)) {
      this.rethink(p);
      return;
    }
    if (p.quest !== q) return;
    q.facts |= step.adds ?? 0;
    q.i++;
    q.aimed = false;
    if (q.i >= q.steps.length) this.finish(p);
  }

  private saying(id: string, kind: Kind | null, q: Quest): string {
    const it = kind ? MATTER[kind].what : 'something';
    const who = q.who ? first(q.who) : 'someone';
    return (DOING[id] ?? (id === 'pick' ? 'Picking up {it}' : id === 'steal' ? 'Helping themselves to {it}' : id === 'make' ? 'Making {it}' : id === 'dig' ? 'Digging for {it}' : id === 'forage' ? 'Foraging' : 'Putting {it} down')).replace('{who}', who).replace('{it}', it);
  }

  done(p: Person, q: Quest): void {
    const now = this.sim.time;
    if (q.goal !== 'join') {
      this.stats.done[q.goal] = (this.stats.done[q.goal] ?? 0) + 1;
      p.will.done.set(q.goal, now);
      if (p.will.ambition?.goal === q.goal) p.will.ambition = null;
    }
    p.quest = null;
    p.willAt = now + (p.job ? 140 : 70) + Math.random() * 160;
  }

  private finish(p: Person): void {
    if (p.quest) this.done(p, p.quest);
    p.letGo();
    p.setState('idle', 'Pleased with themselves');
  }

  // ----------------------------------------------------------- happenings

  /** A thrown thing hit them. */
  struck(p: Person, by: Person, t: Thing): void {
    const { sim } = this;
    const laughed = p.will.likes(by.name) > 0 && p.will.is('playful') > 0.6;
    p.will.bond(by.name, laughed ? 0.03 : -0.3);
    p.will.remember(`${by.name} hit them with ${MATTER[t.kind].what}`, laughed ? 0.05 : -0.4, sim.time);
    sim.hurt(p, 3 + MATTER[t.kind].mass * 0.4, null);
    if (laughed) return;
    this.news('life', `${by.name} threw ${MATTER[t.kind].what} at ${p.name}`, by, 3);
    if (p.kind === 'wielder' && by.kind === 'wielder' && !p.duelWith && !by.duelWith && !p.band && !by.band && p.state !== 'fight' && by.state !== 'fight') sim.startDuel(p, by);
  }

  /** Two people have had a chat. */
  chatted(a: Person, b: Person): void {
    if (!this.on) return;
    a.will.bond(b.name, 0.06);
    b.will.bond(a.name, 0.06);
    a.will.hear(b.will, b.name, a.name);
    b.will.hear(a.will, a.name, b.name);
    this.company.welcome(a, b);
  }

  /** After a spar: respect, or a grudge. */
  sparred(winner: Person, loser: Person): void {
    if (!this.on) return;
    const sore = loser.will.is('proud') > 0.55;
    loser.will.bond(winner.name, sore ? -0.14 : 0.08);
    winner.will.bond(loser.name, 0.05);
    winner.will.remember(`Bested ${loser.name}`, 0.2, this.sim.time);
    loser.will.remember(`Lost to ${winner.name}`, sore ? -0.25 : -0.08, this.sim.time);
  }

  /** A Hollow fell: whoever was running from it won't forget who felled it. */
  rescued(by: Person, from: object): void {
    if (!this.on) return;
    for (const p of this.sim.people) {
      if (p === by || p.kind !== 'citizen' || p.target !== from || (p.state !== 'flee' && p.state !== 'shelter')) continue;
      p.will.bond(by.name, 0.35);
      p.will.remember(`${by.name} saved them from the Hollow`, 0.6, this.sim.time);
    }
  }

  /** Tell the world, unless it is small talk on the heels of other news. */
  news(kind: 'life' | 'craft' | 'war' | 'combat', text: string, p: Person, weight: number): void {
    if (weight < 4 && this.sim.time - this.newsAt < 14) return;
    this.newsAt = this.sim.time;
    this.sim.event(kind === 'life' ? 'deed' : kind, text, p.css, p.realm);
    this.sim.ping(p.center, weight, p, p.realm);
  }
}
