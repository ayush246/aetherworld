/** How citizens spend their days: what they decide to do, and doing it, until hunger or the Hollow interrupts. */
import * as THREE from 'three';
import type { Home } from '../land/architecture';
import type { Ctx } from '../ctx';
import { beginEat, beginHaul, doEat, doMake, setCarry, tryMake } from './errands';
import { RECIPE_TRADES } from './lore';
import { pick } from '../maths';
import type { Person } from './people';
import { attitude } from './races';
import type { Building } from '../land/structures';
import { walkToGate } from './travel';

/** What a starving citizen will drop to go and eat. */
const HUNGER_BREAKS: ReadonlySet<string> = new Set(['idle', 'wander', 'chat', 'watch', 'home', 'shop', 'work', 'rest', 'rebuild', 'gather', 'construct', 'haul', 'gate', 'make', 'pursue', 'heed', 'outing']);

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();

export function thinkCitizen(me: Person, ctx: Ctx, dt: number): void {
  me.thinkT -= dt;
  if (me.thinkT <= 0) {
    me.thinkT = 0.35 + Math.random() * 0.25;
    const threat = me.nearestHollow(ctx, me.hidden ? 30 : me.quest?.goal === 'blast' ? 3.5 : 20);
    if (me.hidden) {
      // Indoors: stay in while anything prowls outside.
      if (threat) {
        me.state = 'shelter';
        me.insideT = Math.max(me.insideT, 5);
      } else if (me.hunger > 0.9 && me.state === 'home') goOutside(me);
    } else if (threat && me.state !== 'gate' && me.state !== 'shelter') {
      me.releasePartner();
      // Run indoors if a door is near and not past the Hollow; otherwise just run.
      const h = nearestHome(me, 40);
      if (h && h.door.distanceTo(threat.pos) > 8 && h.door.distanceTo(threat.pos) > h.door.distanceTo(me.pos) * 0.8) {
        me.homeRef = h;
        me.setState('shelter', 'Running for cover');
      } else if (me.state !== 'flee') me.setState('flee');
      me.target = threat;
    } else if (me.hunger > 0.85 && !threat && !me.venture && HUNGER_BREAKS.has(me.state)) {
      // (Goods on their back stay there: they carry on hauling once fed.)
      // Too hungry to keep at it: put down the work (or get up from bed) and go eat.
      const soc = ctx.sim.society;
      const here = soc.tribeOf(me.realm);
      const home = soc.tribeOf(me.home);
      if (here.store.food >= 1 && (here === home || home.relation(here) > -0.3 || me.hunger >= 1)) {
        if (me.hidden) goOutside(me);
        me.releasePartner();
        beginEat(me, here);
      } else if (me.realm !== me.home && home.store.food >= 1 && me.state !== 'home') {
        me.planWhy = 'Going home to eat';
        me.routeTo(ctx, me.home);
      } else if (me.hunger > 0.92 && me.quest?.goal !== 'eat' && ctx.sim.deeds.on && ctx.sim.things.nearest(me.pos, 100, (t) => t.kind === 'basket' && t.claimed < ctx.sim.time)) {
        // Nothing in the stores, but there is food lying about.
        if (me.hidden) goOutside(me);
        me.releasePartner();
        if (!ctx.sim.deeds.consider(me)) me.setState('idle');
      }
    }
  }
  switch (me.state) {
    case 'pursue':
      ctx.sim.deeds.act(me, dt);
      return;
    case 'heed':
      me.heedOn(dt);
      return;
    case 'outing':
      ctx.sim.outings.act(me, dt);
      return;
    case 'venture':
      ctx.sim.ventures.act(me, dt);
      return;
    case 'train':
      train(me, ctx, dt);
      return;
    case 'home':
    case 'shelter': {
      const h = me.homeRef;
      const shelter = me.state === 'shelter';
      if (!h) {
        me.setState('idle');
        return;
      }
      // The house came down: whoever was inside scrambles out of the rubble.
      if (h.ruined) {
        if (me.hidden) goOutside(me);
        me.setState(shelter ? 'flee' : 'idle', 'Their house is in ruins');
        return;
      }
      if (!me.hidden) {
        me.activity = shelter ? 'Running for cover' : me.realm === me.home ? 'Heading home' : 'Calling on a friend';
        if (me.go(h.door, shelter ? 5.8 * me.raceSpeed : me.walkSpeed, dt) < 1.1) {
          goInside(me, shelter ? 6 : ctx.sim.day.isNight ? 45 + Math.random() * 70 : 12 + Math.random() * 25);
        } else if (me.stateT > (shelter ? 20 : 60)) {
          me.setState(shelter ? 'flee' : 'idle');
        }
        return;
      }
      const night = ctx.sim.day.isNight;
      me.activity = shelter ? 'Sheltering indoors' : me.realm !== me.home ? 'Visiting' : night ? 'Asleep at home' : 'At home';
      me.insideT -= dt;
      if (me.insideT <= 0 || me.stateT > (night ? 240 : 150)) goOutside(me);
      return;
    }
    case 'shop': {
      const s = me.spot;
      if (!s) {
        me.setState('idle');
        return;
      }
      me.activity =
        s.doing ?? (s.kind === 'stall' ? 'Browsing the market' : s.kind === 'bench' ? 'Resting on a bench' : s.kind === 'well' ? 'Drawing water at the well' : 'Taking in the view');
      if (me.go(me.goal, me.walkSpeed, dt) < 0.4) {
        me.faceToward(s.look, dt, 4);
        if (s.kind === 'stall' && Math.random() < dt * 0.25) me.wave = 0.8;
      }
      if (me.stateT > me.dwell) me.setState('idle');
      return;
    }
    case 'work': {
      const s = me.job;
      if (!s || me.realm !== me.home) {
        me.setState('idle');
        return;
      }
      const guard = s.kind === 'post';
      me.activity = guard ? 'Standing guard at the gate' : 'Selling wares at the market';
      if (me.go(s.pos, me.walkSpeed * 1.2, dt) < 0.4) {
        me.faceToward(s.look, dt, 4);
        // Merchants call out to passers-by.
        if (!guard && Math.random() < dt * 0.35) me.wave = 1;
      }
      if (me.stateT > me.dwell) {
        ctx.sim.outings.pay(me, 3);
        me.setState('idle');
      }
      return;
    }
    case 'flee': {
      const t = me.target;
      if (!t || !t.alive || t.realm !== me.realm || t.pos.distanceTo(me.pos) > 34) {
        me.setState('idle', 'Catching breath');
        return;
      }
      me.activity = `Fleeing a ${t.name}`;
      _a.copy(me.pos).sub(t.pos).setY(0).normalize();
      const edge = me.realm.distToCenter(me.pos) / me.realm.walkRadius;
      if (edge > 0.7) {
        _b.copy(me.realm.center).sub(me.pos).setY(0).normalize();
        _a.lerp(_b, (edge - 0.7) * 3).normalize();
      }
      me.goal.copy(me.pos).addScaledVector(_a, 5);
      me.go(me.goal, 5.8 * me.raceSpeed, dt);
      return;
    }
    case 'rebuild': {
      const b = me.site;
      if (!b || b.state === 'standing' || me.stateT > me.dwell) {
        me.site = null;
        me.setState('idle', b?.state === 'standing' ? 'Admiring the rebuilt house' : 'Resting from the rebuilding');
        return;
      }
      if (me.go(me.goal, me.walkSpeed * 1.15, dt) > 0.7) {
        me.activity = 'Going to help rebuild a house';
        if (me.stateT > 45) me.setState('idle');
        return;
      }
      if (b.state !== 'ruin') return;
      me.faceToward(b.pos, dt, 4);
      me.activity = `Rebuilding a house · ${Math.floor(b.progress * 100)}%`;
      // Timber and stone from the stockpile make the work go faster.
      me.realm.structures.work(b, dt * ctx.sim.society.buildBoost(me.realm, dt), ctx.sim.time);
      // Procedural bodies swing an arm at the work (model bodies play their own clips).
      if (me.lite && Math.random() < dt * 0.8) me.wave = 0.6;
      // A little dust from the work, only where someone might see it.
      if (me.camDist < 70 && Math.random() < dt * 1.2) {
        ctx.smoke.emit({ pos: me.goal.clone().lerp(b.pos, 0.4).setY(b.pos.y + 0.3), count: 2, speed: 0.8, spread: 0.6, color: 0x8a7e70, size: 0.6, sizeEnd: 1.6, life: 1.2, drag: 2 });
      }
      return;
    }
    case 'gather': {
      const n = me.node;
      if (!n || n.amount < 1) {
        me.setState('idle', 'Nothing left to gather');
        return;
      }
      const verb = n.kind === 'wood' ? 'Felling a tree' : n.kind === 'stone' ? 'Quarrying stone' : n.kind === 'food' ? 'Picking fruit' : 'Harvesting aether';
      if (me.go(me.goal, me.walkSpeed * 1.1, dt) > 0.6) {
        me.activity = `Going to gather ${n.kind}`;
        if (me.stateT > 70) me.setState('idle');
        return;
      }
      // dwell counts down the work once there.
      me.dwell -= dt;
      me.faceToward(n.pos, dt, 4);
      me.activity = verb;
      if (me.lite && Math.random() < dt * 1.2) me.wave = 0.5;
      if (me.camDist < 60 && Math.random() < dt * 2) {
        const at = me.pos.clone().lerp(n.pos, 0.6).setY(n.pos.y + (n.kind === 'wood' ? 1.2 : 0.5));
        if (n.kind === 'aether') ctx.glow.emit({ pos: at, count: 2, speed: 1.2, color: n.realm.def.color, size: 0.25, life: 0.6, intensity: 2.5, sprite: 'star' });
        else ctx.smoke.emit({ pos: at, count: 1, speed: 1, spread: 0.3, color: n.kind === 'wood' ? 0x8a6a42 : n.kind === 'stone' ? 0x8a8a90 : 0x6a8a4a, size: 0.35, sizeEnd: 0.8, life: 0.8, gravity: 3, drag: 1 });
      }
      if (me.dwell <= 0) {
        const got = n.take(2 + Math.floor(Math.random() * 2) + (me.title === 'Builder' || me.title === 'Gardener' ? 1 : 0));
        n.claimed = Math.max(0, n.claimed - 1);
        me.node = null;
        if (got > 0) {
          ctx.sim.society.stats.gathered[n.kind] += got;
          setCarry(me, ctx, { kind: n.kind, amount: got, to: ctx.sim.society.tribeOf(me.home) });
          me.setState('haul');
        } else me.setState('idle');
      }
      return;
    }
    case 'haul': {
      const c = me.carry;
      if (!c) {
        me.setState('idle');
        return;
      }
      if (c.to.realm !== me.realm) {
        me.planWhy = c.to.realm === me.home ? 'Carrying goods home' : `Caravan to the ${c.to.name}`;
        if (!me.routeTo(ctx, c.to.realm)) setCarry(me, ctx, null);
        return;
      }
      me.activity = c.to.realm === me.home ? `Hauling ${c.amount} ${c.kind} to the stockpile` : `Bringing ${c.amount} ${c.kind} to trade`;
      if (me.go(me.goal, me.walkSpeed * 1.05, dt) < 0.8 || me.stateT > 90) {
        if (c.to.realm === me.home) {
          c.to.add(c.kind, c.amount);
          ctx.sim.outings.pay(me, 1);
          setCarry(me, ctx, null);
          me.setState('idle', `Stored ${c.amount} ${c.kind}`);
        } else {
          ctx.sim.society.trade(me, c.to);
          setCarry(me, ctx, me.carry);
          me.setState('idle', 'Traded');
        }
        me.stateT = -1;
      }
      return;
    }
    case 'eat':
      doEat(me, ctx, dt);
      return;
    case 'make':
      doMake(me, ctx, dt);
      return;
    case 'construct': {
      const t = me.tower;
      if (!t || t.built || me.stateT > me.dwell) {
        me.tower = null;
        me.setState('idle', t?.built ? 'Admiring the new watchtower' : 'Resting from the building');
        return;
      }
      if (me.go(me.goal, me.walkSpeed * 1.15, dt) > 0.7) {
        me.activity = 'Going to help build a watchtower';
        return;
      }
      me.faceToward(t.pos, dt, 4);
      me.activity = `Building a watchtower · ${Math.floor(t.progress * 100)}%`;
      ctx.sim.society.workTower(t, dt);
      if (me.lite && Math.random() < dt * 0.8) me.wave = 0.6;
      return;
    }
    case 'wander':
      me.activity = me.race.nocturnal && ctx.sim.day.isNight ? 'Roaming the night' : 'Strolling';
      if (me.go(me.goal, me.walkSpeed, dt) < 0.8 || me.stateT > 40) me.setState('idle');
      return;
    case 'rest':
      if (me.go(me.goal, me.walkSpeed, dt) > 0.6 && me.stateT < 30) {
        me.activity = 'Looking for shade';
        return;
      }
      me.activity = 'Dormant until dusk';
      if (me.stateT > me.dwell || ctx.sim.day.isNight) me.setState('idle');
      return;
    case 'chat': {
      const p = me.partner;
      if (!p || !p.alive || p.partner !== me || p.state !== 'chat') {
        me.partner = null;
        me.setState('idle');
        return;
      }
      me.activity = `Chatting with ${p.name.split(' ')[0]}`;
      if (me.go(me.goal, me.walkSpeed, dt) < 0.3) {
        me.faceToward(p.pos, dt, 5);
        if (Math.random() < dt * 0.4) me.wave = 1.2;
      }
      if (me.stateT > 9 + (me.id % 7)) {
        ctx.sim.deeds.chatted(me, p);
        me.releasePartner();
      }
      return;
    }
    case 'watch': {
      const w = me.target as Person | null;
      if (!w || !w.alive || !w.duelWith || me.stateT > 25) {
        me.setState('idle');
        return;
      }
      me.activity = `Watching ${w.name.split(' ')[0]}'s duel`;
      if (me.go(me.goal, me.walkSpeed * 1.3, dt) < 0.5) {
        me.faceToward(w.pos, dt, 4);
        if (Math.random() < dt * 0.3) me.wave = 0.8;
      }
      return;
    }
    case 'gate':
      walkToGate(me, ctx, dt, me.walkSpeed * 1.2);
      return;
    case 'idle':
    default:
      if (me.stateT < 1.5 + (me.id % 5)) {
        if (me.stateT > 1) me.activity = 'Idling';
        return;
      }
      decideCitizen(me, ctx);
  }
}

function decideCitizen(me: Person, ctx: Ctx): void {
  const r = me.realm;
  if (me.venture) {
    ctx.sim.ventures.consider(me);
    return;
  }
  // After dark the market closes and most people turn in; the gate guards keep watch.
  const night = ctx.sim.day.isNight;
  const nocturnal = me.race.nocturnal;
  // Something they set out to make comes before new errands (but not before food or sleep).
  if (me.making && tryMake(me, ctx, 1)) return;
  // Goods on their back go where they were going first.
  if (me.carry && !me.making) {
    beginHaul(me);
    return;
  }
  // What they want for themselves.
  if (ctx.sim.deeds.consider(me)) return;
  // Survival and the tribe's needs: eat, gather, build, trade, or go where there's food.
  const task = me.job && r === me.home && me.hunger < 0.6 ? null : ctx.sim.society.citizenTask(me);
  if (task) {
    switch (task.kind) {
      case 'eat':
        beginEat(me, task.tribe);
        return;
      case 'migrate':
        me.planWhy = `Looking for food in ${task.tribe.realm.def.name}`;
        if (me.routeTo(ctx, task.tribe.realm)) return;
        break;
      case 'gather': {
        const n = task.node;
        n.claimed++;
        me.node = n;
        const a = Math.atan2(me.pos.z - n.pos.z, me.pos.x - n.pos.x) + (Math.random() - 0.5);
        const reach = n.kind === 'stone' ? 2.1 * n.size : n.kind === 'wood' ? 1.4 : 1.5;
        me.goal.set(n.pos.x + Math.cos(a) * reach, 0, n.pos.z + Math.sin(a) * reach);
        me.goal.y = r.height(me.goal.x, me.goal.z);
        if (r.obstacles.blocked(me.goal.x, me.goal.z, me.radius)) me.standBy(n.pos, reach);
        me.dwell = 7 + Math.random() * 4;
        me.setState('gather', `Going to gather ${n.kind}`);
        me.node = n;
        return;
      }
      case 'build': {
        const t = task.tower;
        me.tower = t;
        me.standBy(t.pos, 3.4);
        me.dwell = 40 + Math.random() * 40;
        me.setState('construct', 'Going to help build a watchtower');
        return;
      }
      case 'trade': {
        const c = task.caravan;
        const home = ctx.sim.society.tribeOf(me.home);
        if (home.caravan !== c) break;
        home.caravan = null;
        const amount = home.take(c.give, c.amount);
        if (amount < 1) break;
        setCarry(me, ctx, { kind: c.give, amount: Math.round(amount), to: c.partner, want: c.want });
        beginHaul(me);
        return;
      }
    }
  }
  // Visitors drift home again.
  if (r !== me.home && ctx.sim.time > me.restlessAt && Math.random() < 0.5 && !(me.hunger > 0.4 && ctx.sim.society.tribeOf(r).store.food >= 1)) {
    me.planWhy = 'Heading home';
    if (me.routeTo(ctx, me.home)) return;
  }
  const myHome = me.dwelling();
  if (night && !nocturnal && myHome && !myHome.ruined && r === me.home && (me.job ? me.job.kind !== 'post' : Math.random() < 0.6)) {
    me.homeRef = myHome;
    me.setState('home');
    return;
  }
  // Fallen houses get rebuilt: builders first, then anyone whose own home fell, then
  // neighbours lending a hand (more readily once a site is already under way).
  if ((!night || nocturnal) && !me.job && tryRebuild(me, ctx, myHome)) return;
  // Some of them mean to be fighters.
  if ((!night || nocturnal) && takeUpArms(me, ctx)) return;
  if (ctx.sim.ventures.consider(me)) return;
  // A mind to make something of their own.
  if (!me.job && tryMake(me, ctx, RECIPE_TRADES.has(me.title) ? 0.4 : 0.2)) return;
  // The Risen sit very still through the day, somewhere quiet, and walk at night.
  if (nocturnal && !night && !me.job && Math.random() < 0.5) {
    me.goal.copy(r.pois.length && Math.random() < 0.5 ? me.pointNear(pick(r.pois), 3, 8) : r.randomPoint(14));
    me.dwell = 25 + Math.random() * 45;
    me.setState('rest', 'Dormant until dusk');
    return;
  }
  // Workers spend most of their time at their post.
  if (me.job && r === me.home && Math.random() < (night ? 0.85 : 0.65)) {
    me.dwell = 40 + Math.random() * 50;
    me.setState('work');
    return;
  }
  if (ctx.sim.outings.consider(me)) return;
  const roll = Math.random();
  if (roll >= 0.42 && roll < 0.56 && myHome && !myHome.ruined) {
    // Home (one of the buildings here, the same one each time).
    me.homeRef = myHome;
    me.setState('home');
    return;
  }
  if (roll >= 0.56 && roll < 0.7 && r.spots.length) {
    const choices = r.spots.filter((s) => s.kind !== 'vendor' && s.kind !== 'post');
    if (choices.length) {
      const s = pick(choices);
      me.spot = s;
      me.goal.copy(s.pos);
      me.goal.x += (Math.random() - 0.5) * 1.2;
      me.goal.z += (Math.random() - 0.5) * 1.2;
      me.dwell = 6 + Math.random() * 12;
      me.setState('shop');
      return;
    }
  }
  if (roll < 0.2) {
    // Watch a nearby duel.
    for (const p of ctx.sim.people) {
      if (p.realm === r && p.duelWith && p.alive && p.pos.distanceTo(me.pos) < 70) {
        me.target = p;
        const mid = p.pos.clone().lerp(p.duelWith.pos, 0.5);
        me.goal.copy(me.pointNear(mid, 13, 18));
        me.setState('watch');
        return;
      }
    }
  }
  if (roll < 0.42) {
    for (const p of ctx.sim.people) {
      if (p === me || p.kind !== 'citizen' || !p.alive || p.realm !== r || p.partner || p.transit) continue;
      if (p.state !== 'idle' && p.state !== 'wander') continue;
      // Old feuds: they pass each other without a word.
      if (attitude(me.race.id, p.race.id) + me.will.likes(p.name) * 2 < 0) continue;
      if (p.pos.distanceTo(me.pos) > 22) continue;
      const mid = me.pos.clone().lerp(p.pos, 0.5);
      const off = p.pos.clone().sub(me.pos).setY(0).normalize().multiplyScalar(0.75);
      me.partner = p;
      p.partner = me;
      me.goal.copy(mid).sub(off);
      p.goal.copy(mid).add(off);
      me.goal.y = r.height(me.goal.x, me.goal.z);
      p.goal.y = r.height(p.goal.x, p.goal.z);
      me.setState('chat');
      p.setState('chat');
      return;
    }
  }
  if (roll > 0.92 && r.gates.length && !me.job && me.hunger < 0.4 && ctx.sim.time > me.restlessAt) {
    const g = pick(r.gates);
    if (Math.random() < 0.25 + me.will.is('curious') * 0.4 && ctx.sim.ventures.trek(me, g.dest)) return;
    me.planWhy = 'Visiting';
    me.gate = g;
    me.setState('gate', `Visiting ${g.dest.def.name}`);
    return;
  }
  me.goal.copy(r.pois.length && Math.random() < 0.6 ? me.pointNear(pick(r.pois), 0, 5) : r.randomPoint(10));
  me.setState('wander');
}

/** Seconds of practice it takes to make a fighter of somebody, before talent and teaching. */
const PRACTICE = 150;

/** Go and practise, for those who are learning to fight; or make up their mind to learn. */
function takeUpArms(me: Person, ctx: Ctx): boolean {
  const { sim } = ctx;
  if (me.job || me.race.model || me.realm !== me.home || me.hunger > 0.6 || me.hp < me.maxHp * 0.6) return false;
  if (!me.drill) {
    // The bold and the proud, mostly, and those who have fallen and mean never to be so helpless again.
    const keen = me.will.is('bold') * 0.75 + me.will.is('proud') * 0.35 + Math.min(0.25, me.losses * 0.05) - 0.55;
    if (Math.random() > keen * 0.16 || !sim.roomToTrain(me.home)) return false;
    const disc = sim.schoolFor(me.home);
    me.drill = { disc: disc.id, done: 0 };
    me.will.remember(`Made up their mind to be a fighter, in the ${disc.name} school`, 0.5, sim.time);
    sim.event('life', `${me.name} the ${me.title.toLowerCase()} has taken up the ways of a fighter, in the ${disc.name} school`, disc.css, me.realm);
  } else if (Math.random() > 0.5) return false;
  me.goal.copy(me.pointNear(me.realm.training, 4.5, 8.5));
  me.dwell = 34 + Math.random() * 20;
  me.setState('train', 'Going to the training ground');
  return true;
}

function train(me: Person, ctx: Ctx, dt: number): void {
  const d = me.drill;
  if (!d || me.realm !== me.home) {
    me.setState('idle');
    return;
  }
  const { sim } = ctx;
  if (me.go(me.goal, me.walkSpeed * 1.2, dt) > 0.7 && me.stateT < 40) {
    me.activity = 'Going to the training ground';
    me.dwell += dt;
    return;
  }
  const school = sim.schoolOf(d.disc);
  me.activity = `Learning to fight · ${Math.floor(d.done * 100)}%`;
  me.faceToward(me.realm.training, dt, 4);
  // A grandmaster at hand to correct them makes a difference.
  const taught = sim.people.some((p) => p.kind === 'mentor' && p.alive && p.realm === me.realm && p.state !== 'fight');
  d.done += (dt / PRACTICE) * (0.8 + me.will.is('bold') * 0.5) * (taught ? 1.4 : 1);
  if (d.done >= 1 && school) {
    const was = me.title.toLowerCase();
    me.become(ctx, school);
    me.earn(0, 3);
    me.will.remember(`Became a fighter of the ${school.name} school`, 0.9, sim.time);
    me.will.mood = 1;
    sim.event('life', `${me.name}, once a ${was}, is now a fighter of the ${school.name} school`, me.css, me.realm);
    ctx.fx.beam(me.pos.clone().setY(me.pos.y + 30), me.pos, me.color, 0.4, 0.9, 3);
    sim.ping(me.center, 9, me, me.realm);
    return;
  }
  if (me.stateT > me.dwell) {
    me.stateT = 0;
    me.setState('idle', 'Tired out from training');
  }
}

/** Maybe go and help raise a ruin on me realm. */
function tryRebuild(me: Person, ctx: Ctx, myHome: Home | null): boolean {
  const ruins = me.realm.structures.list;
  let best: Building | null = null;
  let bestScore = 0;
  for (const b of ruins) {
    if (b.state !== 'ruin') continue;
    const d = b.pos.distanceTo(me.pos);
    if (d > 140) continue;
    const mine = b.home !== null && b.home === myHome;
    const active = ctx.sim.time - b.workedAt < 8;
    const builder = me.title === 'Builder' || me.title === 'Tinkerer';
    const chance = mine ? 0.65 : builder ? 0.6 : active ? 0.3 : 0.12;
    const score = chance * (1 - d / 180);
    if (score > bestScore) {
      bestScore = score;
      best = b;
    }
  }
  if (!best || Math.random() > bestScore) return false;
  me.site = best;
  me.standBy(best.pos, best.r + 1.6);
  me.dwell = 50 + Math.random() * 70;
  me.setState('rebuild', 'Going to help rebuild a house');
  return true;
}

/** The nearest building door within `range`, if any. */
function nearestHome(me: Person, range: number): Home | null {
  let best: Home | null = null;
  let bd = range * range;
  for (const h of me.realm.homes) {
    if (h.ruined) continue;
    const d = h.door.distanceToSquared(me.pos);
    if (d < bd) {
      bd = d;
      best = h;
    }
  }
  return best;
}

function goInside(me: Person, seconds: number): void {
  me.releasePartner();
  me.insideT = seconds;
  me.hidden = true;
  me.group.visible = false;
}

function goOutside(me: Person): void {
  me.hidden = false;
  me.group.visible = true;
  if (me.homeRef) me.teleport(me.homeRef.door);
  me.setState('idle', 'Stepped outside');
  me.stateT = -1;
}
