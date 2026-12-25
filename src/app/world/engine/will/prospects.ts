/**
 * What a person could set about just now: who is about, what lies around and what it would take to
 * get it, weighed by what they want (will.ts) and worked out into steps by the planner.
 */
import * as THREE from 'three';
import type { Company } from './company';
import { pick } from '../maths';
import { type Kind, KINDS, MATTER } from '../things/matter';
import type { Person } from '../people/people';
import { about, type Choice, COST, KEEP, PLACE, WORTH } from './quest';
import type { Realm } from '../land/realm';
import { type Res, type ResourceNode } from '../society/resources';
import type { Simulation } from '../sim';
import type { Thing } from '../things/things';
import { bit, type Deed, desire, type GoalId, GOALS, type Outlook, plan, standingDeeds, WANT } from './will';

export class Prospects {
  constructor(private readonly sim: Simulation, private readonly company: Company) {}

  famished(p: Person): boolean {
    return this.sim.society.tribeOf(p.realm).store.food < 1;
  }

  /** Everyone worth wanting something of, for each goal. */
  private look(p: Person) {
    const { sim } = this;
    const w = p.will;
    const near = sim.people.filter((q) => about(p, q));
    const by = (score: (q: Person) => number) => {
      let best: Person | null = null;
      let bs = 0;
      for (const q of near) {
        const s = score(q);
        if (s > bs) {
          bs = s;
          best = q;
        }
      }
      return best;
    };
    const free = (q: Person) => q.state !== 'fight' && q.state !== 'spar' && q.state !== 'flee' && !q.quest;
    const mine = w.best();
    const soc = sim.society;
    const home = soc.tribeOf(p.home);
    const reach = p.realm === p.home ? soc.tribes.filter((t) => t !== home && sim.nextHop(p.realm, t.realm)) : [];
    const busy = (g: GoalId) => sim.people.filter((q) => q.quest?.goal === g).length;
    const foes = busy('peace') < 2 ? reach.filter((t) => home.relation(t) < -0.2 && !sim.besieged(t.realm)) : [];
    const prey = busy('plunder') < 2 ? reach.filter((t) => t.surplus('food') > 0 && (home.relation(t) < 0.3 || w.is('greedy') > 0.7)) : [];
    const things = sim.things.in(p.realm);
    const nest = p.kind === 'citizen' ? soc.nestIn(p.realm) : null;
    return {
      near, things, nest,
      friend: by((q) => (w.likes(q.name) > 0.2 && free(q) ? w.likes(q.name) + Math.random() * 0.4 : 0)),
      friends: near.filter((q) => w.likes(q.name) > 0.3).length,
      stranger: by((q) => (Math.abs(w.likes(q.name)) < 0.12 && free(q) ? 1 + Math.random() - q.pos.distanceTo(p.pos) / 130 : 0)),
      rival: by((q) => (w.likes(q.name) < -0.25 ? -w.likes(q.name) : 0)),
      pupil: w.can(mine) > 0.4 ? by((q) => (free(q) && w.likes(q.name) > -0.1 ? w.can(mine) - q.will.can(mine) - 0.2 + w.likes(q.name) * 0.3 : 0)) : null,
      teacher: by((q) => (free(q) && w.likes(q.name) > -0.1 && q.will.likes(p.name) > -0.1 ? q.will.can(q.will.best()) - w.can(q.will.best()) - 0.25 : 0)),
      foe: foes.length ? pick(foes).realm : null,
      prey: prey.length ? pick(prey).realm : null,
      fire: things.find((t) => t.fire > 8 && t.kind !== 'torch' && t.owner !== PLACE && t.pos.distanceTo(p.pos) < 100) ?? null,
      litter: things.filter((t) => !t.owner && !t.holder && WORTH[t.kind] && t.fire <= 0),
      tinder: (who: Person | null) => (who ? (things.find((t) => t.owner === who.name && !t.holder && MATTER[t.kind].burns && t.fire <= 0) ?? null) : null),
    };
  }

  private outlook(p: Person, l: ReturnType<Prospects['look']>): Outlook {
    return {
      now: this.sim.time, friend: !!l.friend, friends: l.friends, stranger: !!l.stranger, rival: !!l.rival, pupil: !!l.pupil, teacher: !!l.teacher, hollow: !!l.nest, fire: !!l.fire,
      famine: this.sim.society.tribeOf(p.home).need('food'), foe: !!l.foe, prey: !!l.prey, fellowship: !!this.company.fellowshipOf(p.name), litter: l.litter.length, hunger: this.famished(p) ? p.hunger : 0, night: this.sim.day.isNight,
    };
  }

  /** The things this person could set about now, best first, each with a way to do it. */
  options(p: Person, most = 4): { choice: Choice; steps: Deed[]; facts: number; at: THREE.Vector3; score: number }[] {
    const l = this.look(p);
    const o = this.outlook(p, l);
    const amb = p.will.ambition;
    const wishes = GOALS.map((g) => ({ g, v: desire(g, p.will, o) })).map((x) => ({ ...x, v: x.v > 0 ? x.v + Math.random() * 0.25 : 0 })).filter((x) => x.v > 0.4).sort((a, b) => b.v - a.v);
    const out: ReturnType<Prospects['options']> = [];
    let sources: Deed[] | null = null;
    // With the Hollow about, only what can't wait.
    const siege = this.sim.besieged(p.realm);
    for (const { g, v } of wishes.slice(0, most + 2)) {
      if (out.length >= most) break;
      if (siege && g !== 'blast' && g !== 'douse' && g !== 'eat') continue;
      const named = amb?.goal === g && amb.who ? (l.near.find((q) => q.name === amb.who) ?? null) : null;
      const who = named ?? (g === 'gift' ? l.friend : g === 'befriend' ? l.stranger : g === 'revenge' || g === 'arson' || g === 'reconcile' ? l.rival : g === 'teach' ? l.pupil : g === 'learn' ? l.teacher : null);
      const where = g === 'peace' ? ((amb?.goal === g && amb.where && this.sim.realmById(amb.where)) || l.foe) : g === 'plunder' ? ((amb?.goal === g && amb.where && this.sim.realmById(amb.where)) || l.prey) : null;
      if (g === 'arson' && !l.tinder(who)) continue;
      if (this.crowded(g, p.realm, l.things)) continue;
      let at: THREE.Vector3;
      let facts = 0;
      const blaze = g === 'feast' || g === 'found' ? l.things.find((t) => t.kind === 'log' && t.owner === PLACE && t.fire > 45) : null;
      if (g === 'douse') at = l.fire!.pos.clone();
      else if (g === 'blast') at = l.nest!.pos.clone();
      else if (blaze) {
        at = blaze.pos.clone();
        facts = bit('laid', 'fire');
      } else at = this.clearing(p, g === 'garden' ? 45 : 26);
      // No need to be introduced to a friend.
      if (who && g !== 'befriend' && p.will.likes(who.name) > 0.15) facts |= bit('met');
      sources ??= this.sources(p, l.things);
      const own = p.holding && !p.holding.gone ? p.holding.kind : null;
      const deeds = [...sources, ...standingDeeds({ mean: p.will.is('kind') * 3, shy: (1 - p.will.is('playful')) * 1.5 })];
      const steps = plan(own, facts, WANT[g], deeds);
      if (!steps) continue;
      out.push({ choice: { goal: g, who, where }, steps, facts, at, score: v * 8 - steps.reduce((s, d) => s + d.cost, 0) * 0.16 });
    }
    return out.sort((a, b) => b.score - a.score);
  }

  /** One realm has room for only so much of the same. */
  private crowded(g: GoalId, r: Realm, things: Thing[]): boolean {
    const at = (g2: GoalId) => this.sim.people.filter((q) => q.quest?.goal === g2 && q.quest.realm === r).length;
    switch (g) {
      case 'cairn': return at(g) > 0 || things.filter((t) => t.kind === 'stone' && t.owner === PLACE).length >= 9;
      case 'garden': return at(g) > 1 || things.filter((t) => t.kind === 'bush' || t.kind === 'seed').length >= 6;
      case 'feast': case 'music': case 'found': return at(g) > 0 || this.company.gatherings.some((x) => x.realm === r);
      case 'blast': case 'douse': case 'stock': return at(g) > 2;
      default: return false;
    }
  }

  /** Where and at what price each kind of thing can be had, for this person, now. */
  sources(p: Person, things: Thing[]): Deed[] {
    const { sim } = this;
    const w = p.will;
    const out: Deed[] = [];
    const far = (v: THREE.Vector3) => v.distanceTo(p.pos) / 30;
    const theft = Math.max(1, 5 + w.is('kind') * 5 - w.is('greedy') * 5 - w.can('stealth') * 2 - (sim.day.isNight ? 1 : 0));
    const tribe = p.realm === p.home ? sim.society.tribeOf(p.home) : null;
    for (const kind of KINDS) {
      if (MATTER[kind].fixed) continue;
      const loose = this.find(p, things, kind, false);
      if (loose) out.push({ id: `pick:${kind}`, hold: null, then: kind, cost: 0.5 + far(loose.pos) });
      const theirs = this.find(p, things, kind, true);
      if (theirs) out.push({ id: `steal:${kind}`, hold: null, then: kind, cost: Math.max(0.8, theft + w.likes(theirs.owner) * 4) + far(theirs.pos) });
      const cost = COST[kind];
      if (tribe && cost && this.affords(p, kind)) out.push({ id: `make:${kind}`, hold: null, then: kind, cost: 2.5 - w.can('craft') + Object.values(cost).reduce((a, b) => a + b, 0) * 0.5 + far(tribe.stockpile) });
      out.push({ id: `drop:${kind}`, hold: kind, then: null, cost: 0.6 });
    }
    const node = (res: Res, least: number) => this.node(p, res, least);
    const tree = node('wood', 3), rock = node('stone', 3), fruit = node('food', 3);
    if (tree) out.push({ id: 'fell:log', hold: null, then: 'log', cost: 3 + far(tree.pos) });
    if (rock) out.push({ id: 'dig:stone', hold: null, then: 'stone', cost: 2.5 + far(rock.pos) }, { id: 'dig:gem', hold: null, then: 'gem', cost: 7 + far(rock.pos) });
    if (fruit) out.push({ id: 'forage:basket', hold: null, then: 'basket', cost: 3 - w.can('farming') + far(fruit.pos) }, { id: 'forage:seed', hold: null, then: 'seed', cost: 2 + far(fruit.pos) });
    const well = p.realm.spotsOf('well')[0];
    if (well) out.push({ id: 'fill:bucket', hold: null, then: 'bucket', cost: 1.5 + far(well.pos) });
    const stall = this.stall(p);
    if (stall) {
      const haggle = 3 - w.can('trade') * 2 + far(stall);
      for (const k of ['keg', 'drum', 'seed', 'basket'] as Kind[]) out.push({ id: `buy:${k}`, hold: 'gem', then: k, cost: haggle });
      for (const k of ['drum', 'basket', 'keg'] as Kind[]) out.push({ id: `sell:${k}`, hold: k, then: 'gem', cost: haggle + (k === 'basket' ? 2 : 0) });
    }
    return out;
  }

  find(p: Person, things: Thing[], kind: Kind, theirs: boolean): Thing | null {
    const now = this.sim.time;
    let best: Thing | null = null;
    let bd = 110;
    for (const t of things) {
      if (t.kind !== kind || t.holder || t.gone || t.claimed > now || t.owner === PLACE || (t.fire > 0 && kind !== 'torch') || (kind === 'seed' && t.owner && t.grown > 0)) continue;
      if (theirs !== (t.owner !== '' && t.owner !== p.name)) continue;
      const d = t.pos.distanceTo(p.pos);
      if (d < bd && p.realm.reach.has(t.pos.x, t.pos.z)) {
        bd = d;
        best = t;
      }
    }
    return best;
  }

  affords(p: Person, kind: Kind): boolean {
    const { store } = this.sim.society.tribeOf(p.home);
    return (Object.entries(COST[kind]!) as [Res, number][]).every(([r, n]) => store[r] >= n + KEEP[r]);
  }

  node(p: Person, res: Res, least: number): ResourceNode | null {
    let best: ResourceNode | null = null;
    let bd = 120;
    for (const n of this.sim.society.nodesIn(p.realm)) {
      if (n.kind !== res || n.amount < least || n.claimed >= 2) continue;
      const d = n.pos.distanceTo(p.pos);
      if (d < bd) {
        bd = d;
        best = n;
      }
    }
    return best;
  }

  stall(p: Person): THREE.Vector3 | null {
    if (this.sim.day.isNight) return null;
    const s = p.realm.spotsOf('vendor').find((v) => (v.worker as Person | null)?.state === 'work' && v.worker !== p);
    return s ? (p.realm.spotsOf('stall').sort((a, b) => a.pos.distanceTo(s.pos) - b.pos.distanceTo(s.pos))[0]?.pos ?? s.pos) : null;
  }

  /** Open ground near the middle of things, clear of houses. */
  private clearing(p: Person, range: number): THREE.Vector3 {
    const r = p.realm;
    const out = new THREE.Vector3();
    for (let i = 0; i < 14; i++) {
      const a = Math.random() * Math.PI * 2;
      const d = 11 + Math.random() * range;
      out.set(r.plaza.x + Math.cos(a) * d, 0, r.plaza.z + Math.sin(a) * d);
      if (!r.contains(out.x, out.z, 8) || r.obstacles.blocked(out.x, out.z, 2.4) || !r.reach.has(out.x, out.z)) continue;
      if (r.structures.list.some((b) => Math.hypot(b.pos.x - out.x, b.pos.z - out.z) < b.r + 5)) continue;
      break;
    }
    out.y = r.height(out.x, out.z);
    return out;
  }

  /** What they would most like to do. Null: nothing much. */
  best(p: Person) {
    const best = this.options(p)[0];
    return best && best.score > 0 ? best : null;
  }
}
