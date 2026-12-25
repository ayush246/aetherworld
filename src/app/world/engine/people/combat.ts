/** How wielders fight: the rules say what is sensible, the networks (brain.ts) what to do about it. */
import type { Actor } from '../actor';
import type { Move } from './brain';
import { BRAIN_TICK, IN, lean, moveOf } from './brain';
import type { Ctx } from '../ctx';
import type { Person } from './people';

/** Furthest a ranged fighter stands from a sparring partner. */
const SPAR_RANGE = 9;

export function combat(me: Person, ctx: Ctx, dt: number, t: Actor, duel: boolean): void {
  const disc = me.discipline!;
  me.summon(ctx);
  const dx = t.pos.x - me.pos.x;
  const dz = t.pos.z - me.pos.z;
  const d = Math.hypot(dx, dz);
  // Spars are fought up close: ranged fighters step in to at most SPAR_RANGE and nobody
  // backs away, so melee disciplines are not simply kited around the ring.
  const melee = disc.prefRange < 6;
  // Opening of a spar: both fighters approach to a fair distance before anyone attacks,
  // so a ranged fighter gets no free volleys while a melee fighter crosses the ground.
  if (duel && me.sparOpening) {
    if (d > 8 && me.stateT < 10) {
      me.step(dx, dz, 4.5 * me.speedBoost * me.raceSpeed, dt);
      me.faceToward(t.pos, dt, 10);
      return;
    }
    me.sparOpening = false;
  }
  const pref = duel ? Math.min(disc.prefRange, SPAR_RANGE) : disc.prefRange * (me.kind === 'mentor' ? 1.1 : 1);
  const run = (duel ? (melee ? 5.4 : 4.5) : 5.6) * me.speedBoost * me.raceSpeed;
  me.strafeT -= dt;
  if (me.strafeT <= 0) {
    me.strafeT = 1.2 + Math.random() * 2.5;
    me.strafe = Math.random() < 0.5 ? -1 : 1;
  }
  // Melee fighters must close to within their basic attack's reach; ranged ones have slack.
  const slack = melee ? 0.4 : duel ? 1.5 : 3;
  // The hand-written movement rule; the learned brain sees it and may follow or overrule it.
  const ruleMove: Move = d > pref + slack ? 0 : !duel && d < pref * 0.55 && pref > 6 ? 2 : 1;
  const live = think(me, ctx, dt, t, d, duel, ruleMove);
  const want = duel && me.habits ? lean(me.brainOut, me.habits) : me.brainOut;
  let move: Move = live ? moveOf(want) : ruleMove;
  if (duel && move === 2) move = 1; // nobody backs away in a spar
  if (move === 0 && d < 1.2) move = 1; // already on top of the target
  if (move === 0) me.step(dx, dz, run, dt);
  else if (move === 2) me.step(-dx, -dz, run * 0.8, dt);
  else me.step(-dz * me.strafe, dx * me.strafe, run * 0.45, dt);
  me.faceToward(t.pos, dt, 10);
  if (me.gcd > 0) return;
  me.gcd = 0.15;
  const crowd = live ? 0 : ctx.sim.hostilesNear(me, t.center, 9).length;
  const near = live ? 0 : ctx.sim.hostilesNear(me, me.center, 9).length;
  for (let i = 3; i >= 0; i--) {
    if (duel && i === 3) continue;
    const ab = disc.abilities[i];
    if (me.cd[i] > 0 || me.energy < ab.cost || d > ab.range) continue;
    if (ab.allow && !ab.allow(me)) continue;
    if (live ? want[i] <= 0 : !wants(me, disc.id, i, t, d, crowd, near)) continue;
    if (i > 0 && Math.random() < 0.35) continue;
    if (!ab.cast(ctx, me, t, t.center.clone())) continue;
    me.energy -= ab.cost;
    me.cd[i] = ab.cooldown * (duel ? 1.4 : 1);
    me.castPose = 1;
    me.gcd = 0.45 + Math.random() * 0.4;
    ctx.sim.ping(me.center, i === 3 ? 10 : i > 0 ? 2.5 : 1, me);
    ctx.sim.stats.casts[disc.id] = (ctx.sim.stats.casts[disc.id] ?? 0) + 1;
    if (i === 3) {
      ctx.sim.stats.ultimates[disc.id] = (ctx.sim.stats.ultimates[disc.id] ?? 0) + 1;
      ctx.sim.event('ultimate', `${me.name} unleashed ${ab.name}`, me.css, me.realm);
      if (me.camDist < 90) ctx.shake = Math.max(ctx.shake, 0.25);
    }
    return;
  }
}

/**
 * Feed the learned brain what me fighter sees (every BRAIN_TICK) and report whether a
 * recent decision is available in brainOut. Without one the hand-written rules decide.
 */
function think(me: Person, ctx: Ctx, dt: number, t: Actor, d: number, duel: boolean, ruleMove: Move): boolean {
  const brains = ctx.sim.brains;
  if (me.brainSlot < 0 || !brains.ready) return false;
  const now = ctx.sim.time;
  me.brainT -= dt;
  if (me.brainT <= 0) {
    me.brainT = BRAIN_TICK;
    if (me.askedPass >= 0 && brains.passes > me.askedPass) me.answeredAt = me.askedAt;
    features(me, ctx, t, d, duel, ruleMove);
    brains.request(me.brainSlot, me.brainIn, me.brainOut);
    me.askedPass = brains.passes;
    me.askedAt = now;
  }
  const at = brains.passes > me.askedPass ? me.askedAt : me.answeredAt;
  return at >= 0 && now - at < 0.6;
}

function features(me: Person, ctx: Ctx, t: Actor, d: number, duel: boolean, ruleMove: Move): void {
  const x = me.brainIn;
  const disc = me.discipline!;
  const pm = (b: boolean) => (b ? 1 : -1);
  const crowd = ctx.sim.hostilesNear(me, t.center, 9).length;
  const near = ctx.sim.hostilesNear(me, me.center, 9).length;
  const hpK = me.hp / me.maxHp;
  const tHpK = t.hp / Math.max(1, t.maxHp);
  x[IN.bias] = 1;
  x[IN.dist] = Math.min(2, d / 20);
  x[IN.hp] = hpK * 2 - 1;
  x[IN.targetHp] = tHpK * 2 - 1;
  x[IN.energy] = (me.energy / me.maxEnergy) * 2 - 1;
  for (let i = 0; i < 4; i++) {
    const ab = disc.abilities[i];
    const usable = !(duel && i === 3) && (!ab.allow || ab.allow(me));
    x[IN.ready + i] = pm(usable && me.cd[i] <= 0 && me.energy >= ab.cost && d <= ab.range);
    x[IN.rule + i] = pm(usable && wants(me, disc.id, i, t, d, crowd, near));
  }
  for (let k = 0; k < 3; k++) x[IN.ruleMove + k] = pm(ruleMove === k);
  x[IN.duel] = pm(duel);
  x[IN.targetHollow] = pm(t.team === 'hollow');
  x[IN.targetBig] = pm(t.maxHp >= 250);
  x[IN.crowd] = Math.min(2, crowd / 3);
  x[IN.near] = Math.min(2, near / 3);
  x[IN.impaired] = pm(me.stun > 0 || me.slow > 0 || me.held);
  x[IN.targetImpaired] = pm(t.stun > 0 || t.slow > 0 || t.held || t.airborne);
  x[IN.defence] = pm(me.shield > 0 || me.invuln > 0 || me.armor > 0);
  const tp = (t as Partial<Person>).discipline ?? null;
  x[IN.targetMelee] = tp ? pm(tp.prefRange < 6) : 0;
  x[IN.hpLead] = hpK - tHpK;
}

function wants(me: Person, disc: string, i: number, t: Actor, d: number, crowd: number, near: number): boolean {
  const hpK = me.hp / me.maxHp;
  const ab = me.discipline?.abilities[i];
  if (ab?.want) return ab.want(me, t, d, crowd, near);
  if (i === 3) {
    if (disc === 'void') return near >= 2 || (t.maxHp >= 250 && d < 10);
    if (disc === 'arcane') return near >= 3 || (t.maxHp >= 250 && d < 12);
    return crowd >= 3 || t.maxHp >= 250;
  }
  switch (`${disc}.${i}`) {
    case 'psychic.2': return d < 8 || near >= 2;
    case 'psychic.1': return t.height <= 3.5 || Math.random() < 0.3;
    case 'arcane.1': return d > 13 || (d < 4 && hpK < 0.5);
    case 'arcane.2': return hpK < 0.7 && me.shield <= 0;
    case 'engineer.1': return crowd >= 2 || Math.random() < 0.4;
    case 'engineer.2': return crowd >= 2 || t.maxHp >= 150;
    case 'void.1': return d > 5 && d < 16;
    case 'void.2': return crowd >= 2 || d > 6;
    default: return true;
  }
}
