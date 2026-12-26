/** How wielders and grandmasters spend their days, when they are not in the middle of a fight (combat.ts). */
import * as THREE from 'three';
import type { Actor } from '../actor';
import { combat } from './combat';
import type { Ctx } from '../ctx';
import { beginEat, doEat, doMake, tryMake } from './errands';
import { pick } from '../maths';
import type { Person } from './people';
import { attitude } from './races';
import type { Realm } from '../land/realm';
import { walkToGate } from './travel';

/** What a hungry wielder will drop to go and eat. */
const WIELDER_HUNGER_BREAKS: ReadonlySet<string> = new Set(['idle', 'wander', 'train', 'meditate', 'chat', 'watch', 'rest', 'make', 'pursue', 'heed', 'outing']);

export function thinkWielder(me: Person, ctx: Ctx, dt: number): void {
  const sim = ctx.sim;
  // Threat check a few times per second.
  me.thinkT -= dt;
  if (me.thinkT <= 0) {
    me.thinkT = 0.3 + Math.random() * 0.2;
    if (me.state !== 'fight' && me.state !== 'gate') {
      // Falling back: only turn on something that has caught up.
      const foe = me.nearestHollow(ctx, me.state === 'retreat' ? 6 : me.kind === 'mentor' ? 70 : 60);
      if (foe) {
        if (me.duelWith) sim.endDuel(me, me.duelWith as Person, null);
        me.target = foe;
        me.setState('fight');
      } else if (me.band && me.hunger >= 1 && !me.duelWith) {
        // Starving on campaign: drop out of the warband and find food.
        sim.society.campaigns.leave(me, 'Too hungry to fight on');
      } else if (me.hunger > 0.88 && !me.band && !me.venture && !me.duelWith && WIELDER_HUNGER_BREAKS.has(me.state)) {
        // Too hungry to keep training: go and eat.
        const soc = sim.society;
        const here = soc.tribeOf(me.realm);
        const home = soc.tribeOf(me.home);
        if (here.store.food >= 1 && (here === home || home.relation(here) > -0.3 || me.hunger >= 1)) {
          me.releasePartner();
          beginEat(me, here);
        }
      }
    }
  }
  switch (me.state) {
    case 'fight': {
      const t = me.target;
      if (!t || !t.alive || t.hidden || t.realm !== me.realm || t.pos.distanceTo(me.pos) > 95) {
        me.target = me.nearestHollow(ctx, 70);
        if (!me.target) {
          me.setState('idle', 'Catching breath');
          me.stateT = -1.5;
        }
        return;
      }
      if (me.hp < me.maxHp * 0.4 && me.sup(ctx)) return;
      // Badly hurt: fall back toward a tower, the stockpile or the shrine to recover, then return. The bold
      // leave it late; the careful, and those who are outnumbered, do not.
      if (me.kind === 'wielder' && me.hp < me.maxHp * 0.5 && ctx.sim.time > me.retreatAt && me.hp < me.maxHp * me.nerve(...odds(me, ctx))) {
        me.retreatAt = ctx.sim.time + 50;
        me.goal.copy(safePlace(me, ctx, t));
        ctx.sim.society.stats.retreats++;
        me.setState('retreat', 'Falling back to recover');
        return;
      }
      me.activity = `Fighting a ${t.name}`;
      combat(me, ctx, dt, t, false);
      return;
    }
    case 'retreat': {
      const far = me.go(me.goal, 5.2 * me.raceSpeed, dt) > 1.5;
      me.activity = far ? 'Falling back to recover' : 'Recovering';
      if ((!far && me.hp > me.maxHp * 0.65) || me.stateT > 28) me.setState('idle', 'Back on their feet');
      return;
    }
    case 'march': {
      const order = me.band?.orderFor(me);
      if (order?.realm !== me.realm) {
        me.setState('idle');
        me.stateT = 5;
        return;
      }
      me.goal.copy(order.pos);
      me.activity = order.why;
      if (me.go(me.goal, me.walkSpeed * 1.35, dt) < 1.2) {
        me.faceToward(me.band!.objective, dt, 4);
        if (me.stateT > 6) me.setState('idle');
      } else if (me.stateT > 60) me.setState('idle');
      return;
    }
    case 'eat':
      doEat(me, ctx, dt);
      return;
    case 'pursue':
      ctx.sim.deeds.act(me, dt);
      return;
    case 'heed':
      me.heedOn(dt);
      return;
    case 'outing':
      sim.outings.act(me, dt);
      return;
    case 'venture':
      sim.ventures.act(me, dt);
      return;
    case 'make':
      doMake(me, ctx, dt);
      return;
    case 'spar': {
      const p = me.duelWith as Person | null;
      if (!p || !p.alive || p.duelWith !== me || p.realm !== me.realm) {
        if (me.duelWith) sim.endDuel(me, me.duelWith as Person, null);
        me.setState('idle');
        return;
      }
      me.activity = me.raidDuel ? `Fighting ${p.name} for ${me.realm.def.name}` : `Sparring with ${p.name}`;
      combat(me, ctx, dt, p, true);
      return;
    }
    case 'wander':
      me.activity = me.kind === 'mentor' ? 'Walking the shrine grounds' : 'Wandering';
      if (me.go(me.goal, me.walkSpeed, dt) < 1 || me.stateT > 30) me.setState('idle');
      return;
    case 'train': {
      const spot = me.realm.training;
      if (me.go(me.goal, me.walkSpeed * 1.4, dt) > 0.8 && me.stateT < 15) {
        me.activity = 'Heading to the training grounds';
        return;
      }
      me.activity = 'Training';
      me.summon(ctx);
      me.faceToward(spot, dt, 6);
      if (me.gcd <= 0 && me.discipline) {
        me.gcd = 1.1 + Math.random() * 1.2;
        const aim = spot.clone().add(new THREE.Vector3((Math.random() - 0.5) * 4, 1 + Math.random() * 2, (Math.random() - 0.5) * 4));
        const idx = Math.random() < 0.18 && me.discipline.id !== 'engineer' && me.discipline.id !== 'void' ? 2 : 0;
        const ab = me.discipline.abilities[idx];
        if (me.cd[idx] <= 0 && me.energy > ab.cost + 20 && ab.cast(ctx, me, null, aim)) {
          me.energy -= ab.cost;
          me.cd[idx] = ab.cooldown;
          me.castPose = 1;
        }
      }
      if (me.stateT > 16 + Math.random() * 10) me.setState('idle');
      return;
    }
    case 'meditate': {
      if (me.go(me.goal, me.walkSpeed, dt) > 0.5) {
        me.activity = 'Walking to the shrine';
        me.stateT = Math.min(me.stateT, 0.5);
        return;
      }
      me.activity = me.kind === 'mentor' ? 'Meditating at the shrine' : 'Meditating';
      me.faceToward(me.realm.shrine, dt, 2);
      if (me.camDist < 60 && Math.random() < dt * 3) {
        const a = Math.random() * Math.PI * 2;
        const o = new THREE.Vector3(Math.cos(a) * 1.4, 0.2, Math.sin(a) * 1.4);
        ctx.glow.emit({ pos: me.pos.clone().add(o), count: 1, vel: o.clone().multiplyScalar(-0.6).setY(1), speed: 0, color: me.color, size: 0.25, life: 1.4, intensity: 2.5, drag: 0 });
      }
      if (me.stateT > (me.kind === 'mentor' ? 40 : 14 + Math.random() * 8)) me.setState('idle');
      return;
    }
    case 'gate':
      walkToGate(me, ctx, dt, me.walkSpeed * 1.5);
      return;
    case 'idle':
    default:
      if (me.stateT < 0.8 + Math.random() * 2) return;
      decideWielder(me, ctx);
  }
}

function decideWielder(me: Person, ctx: Ctx): void {
  const r = me.realm;
  if (me.kind === 'mentor') {
    if (tryMake(me, ctx, 0.08)) return;
    const roll = Math.random();
    if (roll < 0.5) {
      me.goal.copy(r.shrine);
      me.setState('meditate');
    } else if (roll < 0.8) {
      me.goal.copy(me.pointNear(r.shrine, 10, 28));
      me.setState('wander');
    } else {
      me.goal.copy(me.pointNear(r.training, 9, 12));
      me.setState('train');
    }
    return;
  }
  // Out beyond the border there is only the way there and the way home.
  if (me.venture) {
    ctx.sim.ventures.consider(me);
    return;
  }
  // Hungry: eat at home, or wherever friends keep food.
  if (me.hunger > 0.75 && !me.band) {
    const here = ctx.sim.society.tribeOf(r);
    const home = ctx.sim.society.tribeOf(me.home);
    if (here.store.food >= 1 && (here === home || home.relation(here) > -0.3 || me.hunger >= 1)) {
      beginEat(me, here);
      return;
    }
    if (me.hunger > 0.85 && r !== me.home && home.store.food >= 1) {
      me.plan = me.home;
      me.planWhy = 'Going home to eat';
    }
  }
  // A warband's orders come first.
  const order = me.band?.orderFor(me);
  if (order) {
    if (order.realm !== r) {
      me.plan = order.realm;
      me.planWhy = order.why;
      if (me.routeTo(ctx, order.realm)) return;
    } else {
      me.goal.copy(order.pos);
      me.setState('march', order.why);
      return;
    }
  }
  if (me.plan && me.plan !== r) {
    if (me.routeTo(ctx, me.plan)) return;
    me.plan = null;
  }
  me.plan = null;
  if (me.hp < me.maxHp * 0.55) {
    me.goal.copy(me.pointNear(r.shrine, 2.5, r.def.id === 'nexus' ? 12 : 4.5));
    me.setState('meditate');
    return;
  }
  if (ctx.sim.ventures.consider(me)) return;
  if (ctx.sim.deeds.consider(me)) return;
  if (tryMake(me, ctx, 0.12)) return;
  if (ctx.sim.outings.consider(me)) return;
  const roll = Math.random();
  if (roll < 0.15 && ctx.sim.time > me.nextSpar && ctx.sim.activeDuels() < 3) {
    const partner = findSparPartner(me, ctx);
    if (partner) {
      ctx.sim.startDuel(me, partner);
      return;
    }
  }
  if (roll < 0.32) {
    me.goal.copy(me.pointNear(r.training, 9, 13));
    me.setState('train');
  } else if (roll < 0.44) {
    me.goal.copy(me.pointNear(r.shrine, 2.5, r.def.id === 'nexus' ? 12 : 4.5));
    me.setState('meditate');
  } else if (roll < 0.58 && r.gates.length && ctx.sim.time > me.restlessAt) {
    const dest = whereNext(me, ctx);
    // Not everybody keeps to the road.
    if (Math.random() < 0.3 + me.will.is('curious') * 0.45 && ctx.sim.ventures.trek(me, dest)) return;
    me.plan = dest;
    me.planWhy = dest === me.home ? 'Heading home' : 'Journeying';
    me.routeTo(ctx, dest);
  } else {
    me.goal.copy(Math.random() < 0.5 && r.pois.length ? pick(r.pois) : r.randomPoint(12));
    me.setState('wander');
  }
}

/** Where to travel: home if they have been away, else next door, rather to friends and where fighters are few. */
function whereNext(me: Person, ctx: Ctx): Realm {
  if (me.realm !== me.home && Math.random() < 0.6) return me.home;
  const soc = ctx.sim.society;
  const mine = soc.tribeOf(me.home);
  let best = pick(me.realm.gates).dest;
  let bs = -Infinity;
  for (const { dest } of me.realm.gates) {
    const there = soc.tribeOf(dest);
    if (dest !== me.home && soc.factions.atWar(soc.side(me.home), soc.side(dest))) continue;
    const guard = ctx.sim.people.filter((p) => p.isWielder && p.alive && p.realm === dest && !p.inTransit).length;
    const s = (dest === me.home ? 1 : mine.relation(there)) - guard * 0.12 + Math.random() * 1.2;
    if (s > bs) {
      bs = s;
      best = dest;
    }
  }
  return best;
}

function findSparPartner(me: Person, ctx: Ctx): Person | null {
  if (me.hp < me.maxHp * 0.8) return null;
  let first: Person | null = null;
  // Old feuds run deep: a rival people's fighter is challenged first when one is about.
  const grudge = Math.random() < 0.6;
  for (const p of ctx.sim.people) {
    if (p === me || p.kind !== 'wielder' || !p.alive || p.realm !== me.realm || p.transit || p.band || p.venture) continue;
    if (p.duelWith || p.state === 'fight' || p.state === 'gate' || p.state === 'make' || p.state === 'outing' || p.hp < p.maxHp * 0.8 || ctx.sim.time < p.nextSpar) continue;
    if (p.pos.distanceTo(me.pos) > 50) continue;
    if (!grudge || me.will.likes(p.name) < -0.25 || attitude(me.race.id, p.race.id) < 0) return p;
    first ??= p;
  }
  return first;
}

/** How many are against them close by, and how many of their own are beside them. */
function odds(me: Person, ctx: Ctx): [foes: number, friends: number] {
  let foes = 0;
  let friends = 0;
  for (const a of ctx.sim.actors) {
    if (a === me || !a.alive || a.hidden || a.realm !== me.realm || a.pos.distanceToSquared(me.pos) > 20 * 20) continue;
    if (a.team === 'hollow') foes++;
    else if ((a as Partial<Person>).isWielder) friends++;
  }
  return [foes, friends];
}

/** Somewhere to recover: a finished tower, the stockpile or the shrine, whichever is away from the foe. */
function safePlace(me: Person, ctx: Ctx, foe: Actor): THREE.Vector3 {
  if (me.realm.isWilds) return ctx.sim.ventures.refuge(me, foe);
  const tribe = ctx.sim.society.tribeOf(me.realm);
  const options = [me.realm.shrine, tribe.stockpile, ...tribe.towers.filter((t) => t.built).map((t) => t.pos)];
  let best = me.realm.shrine;
  let bs = -Infinity;
  for (const o of options) {
    const s = o.distanceTo(foe.pos) - o.distanceTo(me.pos) * 0.6;
    if (s > bs) {
      bs = s;
      best = o;
    }
  }
  return me.pointNear(best, 2, 5);
}
