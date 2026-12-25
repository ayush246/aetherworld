/** Things citizens and wielders alike go and do: eat, haul goods to a stockpile, and make works. */
import * as THREE from 'three';
import type { Ctx } from '../ctx';
import type { Person } from './people';
import { type Res, RES_COLOR } from '../society/resources';
import { type Carry, owned, type Tribe } from '../society/tribe';
import { RECIPES } from '../society/works';

/** Loads carried on the back: a bundle tinted by what it is. */
const carryGeo = new THREE.BoxGeometry(0.42, 0.34, 0.26);
carryGeo.userData['shared'] = true;
const carryMats = new Map<Res, THREE.Material>();
function carryMat(r: Res): THREE.Material {
  let m = carryMats.get(r);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color: RES_COLOR[r], roughness: 0.8, emissive: r === 'aether' ? RES_COLOR[r] : 0, emissiveIntensity: r === 'aether' ? 1.2 : 0 });
    m.userData['shared'] = true;
    carryMats.set(r, m);
  }
  return m;
}

/** Take what they carry toward its destination's stockpile. */
export function beginHaul(me: Person): void {
  const c = me.carry;
  if (!c) return;
  me.standBy(c.to.stockpile, 3.2, c.to.realm);
  me.setState('haul');
}

export function beginEat(me: Person, t: Tribe): void {
  me.eatAt = t;
  me.standBy(t.stockpile, 3.6, t.realm);
  me.dwell = 0;
  me.setState('eat', `Going to eat at the ${owned(t.name)} stockpile`);
}

/** Walk to the stockpile, take a meal, sit a moment. */
export function doEat(me: Person, ctx: Ctx, dt: number): void {
  const t = me.eatAt;
  if (t?.realm !== me.realm) {
    me.setState('idle');
    return;
  }
  if (me.dwell <= 0) {
    if (me.go(me.goal, me.walkSpeed * (me.hunger > 0.9 ? 1.3 : 1), dt) > 0.8 && me.stateT < 60) {
      me.activity = me.hunger >= 1 ? 'Starving · looking for food' : `Going to eat at the ${owned(t.name)} stockpile`;
      return;
    }
    if (t.take('food', 1) < 1) {
      me.setState('idle', 'The stores are empty');
      return;
    }
    ctx.sim.society.stats.eaten++;
    me.hunger = Math.max(0, me.hunger - 0.9);
    me.hp = Math.min(me.maxHp, me.hp + me.maxHp * 0.15);
    me.dwell = 4 + Math.random() * 4;
  }
  me.activity = 'Eating';
  me.faceToward(t.stockpile, dt, 3);
  me.dwell -= dt;
  if (me.dwell <= 0) me.setState('idle', 'Fed');
}

/** Take up what they are making, or think of something to make. */
export function tryMake(me: Person, ctx: Ctx, chance: number): boolean {
  const works = ctx.sim.society.works;
  if (me.hunger > 0.75 || (me.kind === 'citizen' && ctx.sim.day.isNight && !me.race.nocturnal)) return false;
  if (!me.making) {
    if (me.realm !== me.home || Math.random() > chance) return false;
    me.making = works.propose(me);
    if (!me.making) return false;
  }
  const m = me.making;
  if (m.work && !m.work.open) {
    me.making = null;
    return false;
  }
  if (me.realm !== me.home) {
    me.planWhy = 'Going back to their work';
    return me.routeTo(ctx, me.home);
  }
  if (m.paid) me.standBy(m.work?.pos ?? m.pos, RECIPES[m.kind].r + 1);
  else me.standBy(ctx.sim.society.tribeOf(me.home).stockpile, 3.4);
  me.dwell = 45 + Math.random() * 45;
  me.setState('make');
  return true;
}

/** Fetch the materials, carry them to the spot, and build. */
export function doMake(me: Person, ctx: Ctx, dt: number): void {
  const m = me.making;
  const works = ctx.sim.society.works;
  if (!m || me.realm !== me.home) {
    me.setState('idle');
    return;
  }
  const what = RECIPES[m.kind].what;
  const drop = (why: string) => {
    works.refund(me, m);
    me.making = null;
    setCarry(me, ctx, null);
    me.setState('idle', why);
  };
  const left = me.go(me.goal, me.walkSpeed * 1.1, dt);
  // Close enough, or something is in the way of the exact spot.
  const there = left < 0.8 || (left < 5 && me.stateT > 30);
  if (!there) {
    me.activity = !m.paid ? `Fetching materials for ${what}` : m.work ? `Going to work on ${m.work.name}` : `Carrying materials for ${what}`;
    if (me.stateT > 110) drop('Gave up on the idea');
    return;
  }
  if (!m.paid) {
    if (!works.pay(me, m)) {
      drop('Not enough materials');
      return;
    }
    const [kind, amount] = (Object.entries(m.cost) as [Res, number][]).sort((a, b) => b[1] - a[1])[0];
    setCarry(me, ctx, { kind, amount, to: ctx.sim.society.tribeOf(me.home) });
    me.standBy(m.pos, RECIPES[m.kind].r + 1);
    me.stateT = 0;
    return;
  }
  if (!m.work) {
    if (!works.begin(me, m)) {
      drop('Found no room for it');
      return;
    }
    setCarry(me, ctx, null);
    me.stateT = 0;
  }
  const w = m.work!;
  me.faceToward(w.pos, dt, 4);
  me.activity = `${m.helper ? 'Helping with' : w.level ? 'Improving' : 'Making'} ${w.name} · ${Math.floor(w.progress * 100)}%`;
  if (Math.random() < dt * 0.8) {
    if (me.rig) me.swing = 0.7;
    else me.wave = 0.6;
  }
  if (me.camDist < 60 && Math.random() < dt * 1.5) {
    const at = me.goal.clone().lerp(w.pos, 0.5).setY(w.pos.y + 0.4 + w.progress);
    if (m.kind === 'font' || m.kind === 'ward') ctx.glow.emit({ pos: at, count: 2, speed: 1, color: me.home.def.color, size: 0.22, life: 0.6, intensity: 2.5, sprite: 'star' });
    else ctx.smoke.emit({ pos: at, count: 1, speed: 0.8, spread: 0.4, color: 0x9a8e80, size: 0.4, sizeEnd: 1.1, life: 0.9, drag: 2 });
  }
  if (works.labour(w, dt)) {
    me.making = null;
    me.setState('idle', `Finished ${w.name}`);
    me.wave = 1.5;
    me.stateT = -2;
  } else if (me.stateT > me.dwell) me.setState('idle', 'Resting from the work');
}

/** Put a load on their back (or take it off). */
export function setCarry(me: Person, ctx: Ctx, c: Carry | null): void {
  me.carry = c;
  if (me.carryMesh) {
    me.group.remove(me.carryMesh);
    me.carryMesh = null;
  }
  if (!c) return;
  const m = new THREE.Mesh(carryGeo, carryMat(c.kind));
  m.position.set(0, (me.height * 0.68) / Math.max(0.5, me.baseScale), -0.3);
  m.scale.setScalar(Math.min(1.4, 0.7 + c.amount * 0.12));
  m.castShadow = true;
  me.group.add(m);
  me.carryMesh = m;
  void ctx;
}
