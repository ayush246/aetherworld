/** Journeys from realm to realm, by whatever they ride. */
import * as THREE from 'three';
import { turn } from '../actor';
import { animateRig } from './character';
import type { Ctx } from '../ctx';
import type { Way } from '../land/land';
import { animateLite } from './lite';
import type { Person } from './people';
import type { Gate, Realm } from '../land/realm';
import { Ride, rideFor } from './rides';
import { wetness } from '../drawing/surfaces';
import type { Bridge } from '../drawing/universe';

/** How fast wielders ride, metres a second. */
export const WIELDER_PACE = 40;
const FOOTFALL = new THREE.Vector3(0, 0.5, 0);
const _a = new THREE.Vector3();
const BUBBLES = new THREE.Vector3(0, 1.6, 0);
/** What going each way is called. */
const GOING: Record<Way, string> = { road: 'Riding', bridge: 'Riding', sea: 'Sailing', air: 'Flying', dive: 'Diving', shaft: 'Riding the deep rail' };

export interface Transit {
  road: Bridge;
  reversed: boolean;
  u: number;
  /** Metres a second. */
  pace: number;
  from: Realm;
  dest: Realm;
  ride: Ride;
  way: Way;
  /** Seconds of being held up by pirates still to go. */
  snag: number;
}

export function walkToGate(me: Person, ctx: Ctx, dt: number, speed: number): void {
  const g = me.gate;
  if (!g) {
    me.setState('idle');
    return;
  }
  // Word comes that the rift is dealt with: no need to go after all.
  if (me.planWhy === 'Answering the rift' && me.plan && !ctx.sim.besieged(me.plan)) {
    me.plan = null;
    me.planWhy = '';
    me.setState('idle', 'Called back · the rift is closed');
    return;
  }
  if (me.go(g.pos, speed, dt) < 2.2 || me.stateT > 60) beginTransit(me, ctx, g);
}

function beginTransit(me: Person, ctx: Ctx, g: Gate): void {
  const br = ctx.universe.bridgeBetween(me.realm, g.dest);
  if (!br) {
    me.setState('idle');
    return;
  }
  me.releasePartner();
  if (me.duelWith) ctx.sim.endDuel(me, me.duelWith as Person, null);
  me.dismiss(ctx);
  if (me.camDist < 80) {
    ctx.sfx.play('blink', me.center, 0.6);
    ctx.fx.ring(g.pos, me.color, 3, 0.5);
  }
  ctx.glow.emit({ pos: me.center, count: 30, speed: 3, spread: 0.4, color: me.color, size: 0.35, life: 0.6, intensity: 3 });
  me.hidden = true;
  me.group.visible = false;
  const ride = new Ride(me.id, me.color, rideFor(me.race.id, me.discipline?.id ?? null, me.id, !!me.risenBody));
  ctx.scene.add(ride.group);
  me.transit = { road: br.bridge, reversed: br.reversed, u: 0, pace: me.isWielder ? WIELDER_PACE : 32, from: me.realm, dest: g.dest, ride, way: 'road', snag: 0 };
  me.state = 'transit';
  me.activity = `Riding to ${g.dest.def.name}`;
  me.tumble = 0;
}

export function updateTransit(me: Person, ctx: Ctx, dt: number): void {
  const t = me.transit!;
  const { road, ride } = t;
  // Gather speed on the way out, rein in on the way in.
  t.snag = Math.max(0, t.snag - dt);
  const pace = t.pace * Math.min(1, 0.3 + Math.min(t.u, 1 - t.u) * 14) * (t.snag > 0 ? 0.2 : 1);
  t.u = Math.min(1, t.u + (dt * pace) / road.length);
  const u = t.reversed ? 1 - t.u : t.u;
  road.curve.getPointAt(u, me.pos);
  const way = road.wayAt(u);
  if (way !== t.way) {
    t.way = way;
    ride.set(way);
    me.activity = `${GOING[way]} to ${t.dest.def.name}`;
  }
  me.camDist = me.pos.distanceTo(ctx.camera.position);
  ride.group.visible = me.camDist < 900;
  me.group.visible = me.camDist < 260;
  if (me.group.visible) me.garb?.show(me.camDist < 60);
  if (ride.group.visible) {
    road.curve.getPointAt(THREE.MathUtils.clamp(u + (t.reversed ? -1 : 1) * (5 / road.length), 0, 1), _a);
    const dx = _a.x - me.pos.x;
    const dz = _a.z - me.pos.z;
    const run = Math.hypot(dx, dz);
    if (run > 0.01) {
      me.yaw += turn(me.yaw, Math.atan2(dx, dz)) * Math.min(1, dt * 6);
      const climb = -Math.atan2(_a.y - me.pos.y, run) * 0.8;
      ride.group.rotation.set(way === 'sea' ? 0 : way === 'air' ? THREE.MathUtils.clamp(climb, -0.35, 0.35) * (ride.astride ? 1 : 0.15) : THREE.MathUtils.clamp(climb, -0.9, 0.9), me.yaw, 0, 'YXZ');
    }
    ride.group.position.copy(me.pos);
    ride.update(dt, pace);
    if (me.camDist < 140 && Math.random() < dt * 14) {
      if (way === 'sea') ctx.smoke.emit({ pos: me.pos, count: 2, spread: 1.3, speed: 0.5, color: 0xc4d8e4, size: 0.5, sizeEnd: 2.4, life: 1.6, drag: 1 });
      else if (way === 'dive') ctx.smoke.emit({ pos: me.pos, count: 1, spread: 0.7, speed: 0.4, vel: BUBBLES, color: 0xcff4f4, size: 0.1, sizeEnd: 0.16, life: 1.8, gravity: -1.2, drag: 0.6 });
      else if (way !== 'air' && way !== 'shaft' && wetness.value < 0.3) ctx.smoke.emit({ pos: me.pos, count: 1, spread: 0.4, speed: 0.6, vel: FOOTFALL, color: 0x7a6a54, size: 0.3, sizeEnd: 1.5, life: 1, drag: 2 });
    }
  }
  me.pos.y += ride.seat;
  if (me.group.visible && me.camDist < 140) {
    if (me.rig) animateRig(me.rig, { speed: 0, airborne: false, cast: 0, hover: false, dt, time: ctx.time + me.id, cape: me.camDist < 45, ride: ride.astride });
    else if (me.lite) animateLite(me.lite, 0, dt, ctx.time, 0, 0, ride.astride);
    else if (me.risenBody) {
      me.risenBody.play(way === 'sea' || way === 'air' || way === 'shaft' ? 'Idle' : 'Sit_Floor_Idle', 0.3);
      me.risenBody.update(dt);
    }
  }
  if (t.u < 1) return;
  // Arrive.
  dismount(me, ctx);
  const dest = t.dest;
  me.realm = dest;
  const back = dest.gateTo(t.from);
  const base = back ? back.pos.clone().addScaledVector(back.dir, -4) : dest.randomPoint(15);
  base.x += (Math.random() - 0.5) * 3;
  base.z += (Math.random() - 0.5) * 3;
  base.y = dest.height(base.x, base.z);
  me.teleport(base);
  me.hidden = false;
  me.group.visible = true;
  me.traveled++;
  me.gate = null;
  if (me.camDist < 80) ctx.sfx.play('blink', me.center, 0.5);
  ctx.glow.emit({ pos: me.center, count: 30, speed: 3, spread: 0.4, color: me.color, size: 0.35, life: 0.6, intensity: 3 });
  if (me.isWielder) {
    // People come and go all day: it is only news when it matters to the realm.
    if (me.plan === dest && me.planWhy === 'Answering the rift') ctx.sim.event('travel', `${me.name} came to the aid of ${dest.def.name}`, me.css, dest);
    ctx.sim.ping(me.center, 1.5, me);
  }
  if (me.plan === dest) me.plan = null;
  // After a long road, stay long enough to make it worth while.
  me.restlessAt = ctx.sim.time + 200 + Math.random() * 300;
  me.setState('idle', `Arrived in ${dest.def.name}`);
  me.stateT = -0.5;
}

/** Leave the horse or ship behind. */
export function dismount(me: Person, ctx: Ctx): void {
  if (me.transit) ctx.scene.remove(me.transit.ride.group);
  me.transit = null;
}
