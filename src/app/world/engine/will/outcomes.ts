/** What a finished step of a quest changes in the world, in the stores, and between people. */
import * as THREE from 'three';
import type { Deeds } from './deeds';
import { type Kind, MATTER, sow } from '../things/matter';
import type { Person } from '../people/people';
import { about, COST, first, PLACE, type Quest, WORTH } from './quest';
import { type Res } from '../society/resources';
import type { Thing } from '../things/things';
import { owned } from '../society/tribe';

const _v = new THREE.Vector3();

/** The step is done: change the world accordingly. False: it came to nothing. */
export function apply(me: Deeds, p: Person, q: Quest, id: string, kind: Kind | null): boolean {
  const { sim } = me;
  const { things } = sim;
  const w = p.will;
  const now = sim.time;
  const who = q.who;
  const held = p.holding;
  const take = (k: Kind) => {
    const t = things.add(k, p.pos, p.name);
    things.hold(t, p);
    return true;
  };
  /** Put what they hold down at the place of the quest. */
  const put = (owner: string, off = 0) => {
    if (!held) return null;
    const a = q.facts * 2.1 + off * 2;
    held.owner = owner;
    things.drop(held, _v.set(q.at.x + Math.cos(a) * off, q.at.y + 1.6, q.at.z + Math.sin(a) * off));
    return held;
  };
  switch (id) {
    case 'pick': case 'steal': {
      const t = q.thing;
      if (!t || t.gone || t.holder || t.pos.distanceTo(p.pos) > 5) return false;
      const from = t.owner;
      things.hold(t, p);
      t.owner = p.name;
      q.thing = null;
      if (id === 'steal') theft(me, p, from, t);
      return true;
    }
    case 'make': {
      if (!me.prospects.affords(p, kind!)) return false;
      const { store } = sim.society.tribeOf(p.home);
      // Good hands waste less.
      for (const [r, n] of Object.entries(COST[kind!]!) as [Res, number][]) store[r] -= n * (1 - w.can('craft') * 0.4);
      w.practise('craft', 0.03);
      return take(kind!);
    }
    case 'fell': case 'dig': case 'forage': {
      const n = q.node;
      q.node = null;
      if (!n || n.take(kind === 'seed' ? 1 : 2) < 1) return false;
      if (kind === 'gem' && Math.random() > 0.45 + w.can('lore') * 0.4) {
        p.activity = 'Finding nothing but gravel';
        return false;
      }
      w.practise(id === 'forage' ? 'farming' : 'craft', 0.02);
      return take(kind!);
    }
    case 'fill': return take('bucket');
    case 'buy': case 'sell': {
      if (!held) return false;
      things.remove(held);
      w.practise('trade', 0.05);
      return take(id === 'buy' ? kind! : 'gem');
    }
    case 'drop': p.letGo(); return true;
    case 'store': {
      const worth = kind && WORTH[kind];
      if (!held || !worth) return false;
      things.remove(held);
      sim.society.tribeOf(p.home).add(...worth);
      w.remember(`Brought ${MATTER[kind].what} in for everyone`, 0.1, now);
      return true;
    }
    case 'eat': {
      if (!held) return false;
      things.remove(held);
      p.hunger = Math.max(0, p.hunger - MATTER.basket.food! * (held.cooked ? 1.25 : 1));
      return true;
    }
    case 'lay': {
      const log = put(PLACE);
      // One log makes a poor fire: they gather sticks for it on the way.
      for (let i = 0; i < 2; i++) things.drop(things.add('log', q.at, PLACE), _v.set(q.at.x + (i - 0.5) * 0.5, q.at.y + 1, q.at.z + 0.3));
      return !!log;
    }
    case 'light': {
      const lit = things.ignite(q.at, 2);
      if (held) things.remove(held);
      return lit;
    }
    case 'cook':
      if (!held || !me.fireAt(q)) return false;
      held.cooked = true;
      w.practise('craft', 0.02);
      return true;
    case 'feast': {
      if (!held) return false;
      things.remove(held);
      me.company.gather(p, q, 'feast', 50);
      me.news('life', `${p.name} cooked a feast in ${p.realm.def.name}`, p, 3);
      return true;
    }
    case 'play':
      me.company.gather(p, q, 'music', 45);
      me.news('life', `${p.name} struck up a tune in ${p.realm.def.name}`, p, 3);
      return true;
    case 'found': {
      const name = me.company.found(p, q);
      if (name) me.news('life', `${p.name} founded a fellowship: ${name}`, p, 6);
      return !!name;
    }
    case 'meet': {
      if (!who) return false;
      const warm = 0.18 + p.will.is('playful') * 0.1 + who.will.is('kind') * 0.1 - who.will.is('proud') * 0.12;
      w.bond(who.name, warm);
      who.will.bond(p.name, warm);
      const heard = w.hear(who.will, who.name, p.name);
      w.remember(heard ? `${first(who)} told them about ${heard}` : `Got talking to ${who.name}`, 0.12, now);
      me.company.welcome(p, who);
      return true;
    }
    case 'give': {
      if (!who || !held) return false;
      const worth = MATTER[held.kind].value;
      held.owner = who.name;
      if (who.holding || who.quest) things.drop(held, who.pos);
      else if (held.kind === 'basket' && who.hunger > 0.4) {
        things.remove(held);
        who.hunger = Math.max(0, who.hunger - 0.7);
      } else things.drop(held, _v.copy(who.pos).setY(who.pos.y + 0.5));
      who.will.bond(p.name, 0.25 + worth * 0.25);
      w.bond(who.name, 0.12);
      who.will.remember(`${p.name} gave them ${MATTER[held.kind].what}`, 0.4 + worth * 0.2, now);
      w.remember(`Gave ${who.name} ${MATTER[held.kind].what}`, 0.25, now);
      w.drift('kind', 0.01);
      who.wave = 1.2;
      me.stats.given++;
      return true;
    }
    case 'sorry': {
      if (!who) return false;
      const yes = Math.random() < 0.45 + who.will.is('kind') * 0.6 - who.will.is('proud') * 0.3;
      for (const [a, b] of [[p, who], [who, p]] as const) a.will.bond(b.name, yes ? Math.max(0.15, 0.15 - a.will.likes(b.name)) : 0.05);
      w.remember(yes ? `Made up with ${who.name}` : `${who.name} would not forgive them`, yes ? 0.5 : -0.3, now);
      if (yes) me.news('life', `${p.name} and ${who.name} buried an old quarrel`, p, 2);
      return true;
    }
    case 'hit': {
      if (!who || !held) return false;
      const off = (1 - w.can('throwing')) * 1.3;
      held.owner = '';
      things.throw(held, _v.set(who.pos.x + (Math.random() - 0.5) * off, who.pos.y + who.height * 0.6, who.pos.z + (Math.random() - 0.5) * off), p);
      p.swing = 1;
      w.practise('throwing', 0.06);
      w.remember(`Threw a stone at ${who.name}`, 0.1, now);
      return true;
    }
    case 'burn': {
      if (!q.thing || !who) return false;
      things.ignite(q.thing.pos, 0.6);
      if (held) things.remove(held);
      const seen = about(p, who, 45) && Math.random() > w.can('stealth');
      who.will.remember(seen ? `${p.name} burned what was theirs` : 'Somebody burned what was theirs', -0.7, now);
      if (seen) who.will.bond(p.name, -0.6);
      w.practise('stealth', 0.05);
      me.news('combat', seen ? `${p.name} set fire to ${owned(who.name)} belongings` : `Somebody set fire to ${owned(who.name)} belongings`, p, 4);
      return true;
    }
    case 'teach': case 'learn': {
      if (!who) return false;
      const [t, s] = id === 'teach' ? [p, who] : [who, p];
      const skill = t.will.best();
      s.will.practise(skill, 0.22 + t.will.can('lore') * 0.15);
      t.will.practise('lore', 0.05);
      t.will.bond(s.name, 0.15);
      s.will.bond(t.name, 0.22);
      s.will.remember(`Learned ${skill} from ${t.name}`, 0.4, now);
      t.will.remember(`Taught ${s.name} ${skill}`, 0.3, now);
      me.stats.taught++;
      return true;
    }
    case 'sow':
      if (held) sow(held);
      put(p.name);
      w.practise('farming', 0.05);
      return true;
    case 'water': {
      things.splash(_v.copy(q.at).setY(q.at.y + 0.3));
      if (held) things.remove(held);
      w.remember(`Planted something in ${p.realm.def.name}`, 0.25, now);
      return true;
    }
    case 'stack': case 'stack2': put(PLACE, 0.02); return true;
    case 'stack3':
      put(PLACE, 0.02);
      w.remember(`Raised a cairn in ${p.realm.def.name}`, 0.45, now);
      me.news('craft', `${p.name} raised a cairn in ${p.realm.def.name}`, p, 2);
      return true;
    case 'set': {
      if (!held) return false;
      held.owner = PLACE;
      const a = Math.atan2(p.pos.z - q.at.z, p.pos.x - q.at.x);
      things.drop(held, _v.set(q.at.x + Math.cos(a) * 3.2, p.pos.y + 0.6, q.at.z + Math.sin(a) * 3.2));
      q.at.copy(held.pos);
      q.thing = held;
      return true;
    }
    case 'blow': {
      const keg = q.thing;
      if (!keg || keg.gone || !held) return false;
      keg.thrower = p;
      held.owner = '';
      things.throw(held, keg.pos, null);
      // (A fair throw; the fuse is short.)
      keg.fire = MATTER.keg.burns!;
      w.drift('bold', 0.03);
      w.remember(`Blew up a powder keg among the Hollow`, 0.7, now);
      return true;
    }
    case 'douse': {
      if (!held) return false;
      held.owner = '';
      things.throw(held, q.at, p);
      w.remember(`Fought a fire in ${p.realm.def.name}`, 0.3, now);
      return true;
    }
    case 'stash': {
      if (!held) return false;
      things.drop(held, p.pos);
      held.owner = p.name;
      w.remember('Hid a treasure by their door', 0.3, now);
      return true;
    }
    case 'envoy': {
      const [home, there] = [sim.society.tribeOf(p.home), sim.society.tribeOf(q.where!)];
      if (!held) return false;
      things.remove(held);
      there.add('aether', 4);
      home.shift(there, 0.22);
      w.remember(`Carried a peace offering to ${q.where!.def.name}`, 0.5, now);
      me.news('war', `${p.name} brought a peace offering from ${p.home.def.name} to ${q.where!.def.name}`, p, 4);
      return true;
    }
    case 'plunder': return plunder(me, p, q);
  }
  return true;
}

function theft(me: Deeds, p: Person, from: string, t: Thing): void {
  const { sim } = me;
  me.stats.stolen++;
  p.will.practise('stealth', 0.06);
  const victim = sim.people.find((x) => x.name === from) ?? null;
  if (!victim) return;
  const it = MATTER[t.kind].what;
  const seen = about(p, victim, 28) && Math.random() < 0.75 - p.will.can('stealth') * 0.6 - (sim.day.isNight ? 0.2 : 0);
  victim.will.remember(seen ? `Caught ${p.name} stealing ${it}` : `Somebody took ${it} of theirs`, -0.45, sim.time);
  if (!seen) {
    // Somebody has to have done it: whoever is about that they like least, rightly or wrongly.
    const near = sim.people.filter((x) => about(victim, x, 60) && victim.will.likes(x.name) < 0.1);
    if (!near.length || Math.random() > 0.2 + victim.will.is('proud') * 0.4) return;
    const blamed = near.reduce((a, x) => (victim.will.likes(x.name) < victim.will.likes(a.name) ? x : a));
    victim.will.bond(blamed.name, -0.32);
    victim.will.remember(`Suspects ${blamed.name} of stealing from them`, -0.3, sim.time);
    return;
  }
  me.stats.caught++;
  victim.will.bond(p.name, -0.45);
  p.will.bond(victim.name, -0.1);
  p.will.remember(`Was caught stealing from ${victim.name}`, -0.35, sim.time);
  me.news('life', `${victim.name} caught ${p.name} stealing ${it}`, p, 3);
}

function plunder(me: Deeds, p: Person, q: Quest): boolean {
  const { sim } = me;
  const [home, there] = [sim.society.tribeOf(p.home), sim.society.tribeOf(q.where!)];
  const res = (['food', 'wood', 'stone', 'aether'] as Res[]).sort((a, b) => there.surplus(b) - home.surplus(b) - there.surplus(a) + home.surplus(a))[0];
  const amount = Math.round(there.take(res, 4 + Math.random() * 4));
  if (amount < 1) return false;
  const guard = sim.people.find((x) => x.home === q.where && x.isWielder && about(p, x, 40));
  const seen = Math.random() < (guard ? 0.8 : 0.45) - p.will.can('stealth') * 0.6;
  p.will.practise('stealth', 0.08);
  p.will.remember(`Robbed the stores of ${q.where!.def.name}`, 0.2, sim.time);
  if (seen) {
    const friends = home.relation(there) > 0.1;
    home.shift(there, -0.2);
    if (guard) guard.will.bond(p.name, -0.5);
    me.news('war', friends ? `${p.name} betrayed ${owned(q.where!.def.name)} trust and robbed its stores` : `${p.name} robbed the stores of ${q.where!.def.name}`, p, 5);
  }
  // They carry it home on their back like any other load.
  me.done(p, q);
  p.takeHome(me.ctx, { kind: res, amount, to: home });
  return true;
}
