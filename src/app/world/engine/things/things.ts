/**
 * The loose things of the world: they are carried, dropped, thrown, stacked, lit and doused, by
 * people and by the observer alike. What happens to them follows from what they are made of
 * (matter.ts). All of a kind are drawn as one instanced mesh.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Actor } from '../actor';
import type { Ctx } from '../ctx';
import { SEA } from '../land/land';
import { age, kindle, KINDS, MATTER, meet, soak, type Kind, type Stuff } from './matter';
import type { Person } from '../people/people';
import type { Realm } from '../land/realm';
import type { Simulation } from '../sim';
import { Bodies } from './bodies';
import { PLACE } from '../will/quest';

/** Most things there can be at once; the oldest that nobody holds or owns makes way. */
const ROOM = 220;
const GRAVITY = 18;
/** Things further than this from the camera are too small to see. */
const SIGHT = 260;
/** Within this of the camera they are real bodies; once they are, they stay so a little further out. */
const REAL = 120;

export interface SavedThing {
  k: number;
  p: [number, number, number, number];
  o?: string;
  f?: number;
  c?: 1;
  g?: number;
  /** How it lies, if not upright. */
  q?: [number, number, number, number];
}

export class Thing implements Stuff {
  private static next = 1;
  readonly id = Thing.next++;
  fire = 0;
  cooked = false;
  grown = 0;
  damp = 0;
  readonly vel = new THREE.Vector3();
  yaw = Math.random() * Math.PI * 2;
  tilt = 0;
  /** How it lies or tumbles, once it has been knocked about. */
  rot: THREE.Quaternion | null = null;
  resting = false;
  afloat = false;
  holder: Person | null = null;
  /** Whose it is ('' : anyone's). */
  owner = '';
  /** Somebody is on their way to fetch it, until this universe time. */
  claimed = 0;
  /** Who threw it, while it flies: the first body in the way is hit. */
  thrower: Person | null = null;
  flying = false;
  /** Seconds since it was last touched. */
  idle = 0;
  gone = false;
  realm: Realm | null = null;

  constructor(public kind: Kind, readonly pos: THREE.Vector3) {}
}

const paint = (g: THREE.BufferGeometry, color: number): THREE.BufferGeometry => {
  const plain = g.index ? g.toNonIndexed() : g;
  plain.deleteAttribute('uv');
  const c = new THREE.Color(color);
  const n = plain.attributes['position'].count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(a, i * 3);
  return plain.setAttribute('color', new THREE.BufferAttribute(a, 3));
};
const rod = (r0: number, r1: number, h: number, y: number, color: number, seg = 12) => paint(new THREE.CylinderGeometry(r0, r1, h, seg).translate(0, y, 0), color);

function shapeOf(kind: Kind): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  switch (kind) {
    case 'log':
      parts.push(paint(new THREE.CylinderGeometry(0.17, 0.18, 1.1, 10, 1, true).rotateZ(Math.PI / 2).translate(0, 0.17, 0), 0x5e4028));
      for (const s of [-1, 1]) parts.push(paint(new THREE.CircleGeometry(0.175, 10).rotateY((s * Math.PI) / 2).translate(s * 0.55, 0.17, 0), 0xc09a68));
      break;
    case 'stone': {
      const g = new THREE.IcosahedronGeometry(0.34, 1).scale(1.05, 0.68, 0.92);
      const p = g.attributes['position'];
      for (let i = 0; i < p.count; i++) {
        const k = 1 + Math.sin(p.getX(i) * 13 + p.getZ(i) * 9) * 0.06;
        p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k);
      }
      parts.push(paint(g.translate(0, 0.22, 0), 0x8b8d92));
      break;
    }
    case 'basket':
      parts.push(rod(0.31, 0.22, 0.24, 0.12, 0x9a7038, 14));
      parts.push(paint(new THREE.TorusGeometry(0.31, 0.025, 5, 16).rotateX(Math.PI / 2).translate(0, 0.24, 0), 0x7a5426));
      [[0, 0, 0xb8322a], [0.14, 0.06, 0xd8a03a], [-0.12, 0.09, 0x6c9a34], [0.03, -0.15, 0xb8322a], [-0.13, -0.08, 0xd8a03a]].forEach(([x, z, c]) => parts.push(paint(new THREE.SphereGeometry(0.095, 8, 6).translate(x, 0.26, z), c)));
      break;
    case 'gem':
      parts.push(paint(new THREE.OctahedronGeometry(0.17).scale(0.8, 1.05, 0.8).translate(0, 0.18, 0), 0x8fe8ff));
      break;
    case 'torch':
      parts.push(rod(0.045, 0.03, 0.55, 0.28, 0x5a3c22, 7), rod(0.075, 0.055, 0.16, 0.6, 0x2a211b, 8));
      break;
    case 'bucket':
      parts.push(rod(0.25, 0.19, 0.36, 0.18, 0x7a5a38, 14), rod(0.256, 0.246, 0.04, 0.3, 0x44474d, 14), rod(0.215, 0.215, 0.01, 0.365, 0x3a7ea8, 14));
      break;
    case 'seed':
      parts.push(paint(new THREE.SphereGeometry(0.14, 10, 8).scale(1, 0.95, 1).translate(0, 0.12, 0), 0xb59a6a), rod(0.07, 0.035, 0.07, 0.26, 0xb59a6a, 9));
      break;
    case 'keg':
      parts.push(rod(0.3, 0.27, 0.36, 0.54, 0x6e2f22, 14), rod(0.27, 0.3, 0.36, 0.18, 0x6e2f22, 14), rod(0.316, 0.316, 0.05, 0.36, 0x2f3136, 14), rod(0.29, 0.29, 0.045, 0.62, 0x2f3136, 14), rod(0.29, 0.29, 0.045, 0.1, 0x2f3136, 14), rod(0.012, 0.012, 0.16, 0.78, 0xd8c8a0, 5));
      break;
    case 'drum':
      parts.push(rod(0.32, 0.25, 0.44, 0.22, 0x8a3226, 16), rod(0.33, 0.33, 0.04, 0.43, 0xc8a050, 16), rod(0.3, 0.3, 0.012, 0.456, 0xe8dcc0, 16), rod(0.265, 0.265, 0.04, 0.04, 0xc8a050, 16));
      break;
    case 'bush':
      [[0, 0.42, 0, 0.44], [0.34, 0.32, 0.1, 0.32], [-0.3, 0.34, 0.16, 0.34], [0.05, 0.3, -0.34, 0.33]].forEach(([x, y, z, r], i) => parts.push(paint(new THREE.IcosahedronGeometry(r, 1).translate(x, y, z), i % 2 ? 0x3f7a34 : 0x4c8a3c)));
      for (let i = 0; i < 14; i++) {
        const a = i * 2.4;
        parts.push(paint(new THREE.SphereGeometry(0.045, 6, 5).translate(Math.cos(a) * (0.34 + (i % 3) * 0.08), 0.28 + (i % 5) * 0.1, Math.sin(a) * (0.34 + (i % 3) * 0.08)), 0xd23a48));
      }
      break;
  }
  return mergeGeometries(parts);
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _s = new THREE.Vector3();
const _v = new THREE.Vector3();
const UP = new THREE.Vector3(0, 2.2, 0);
const RISE = new THREE.Vector3(0.4, 1.8, 0.1);

export class Things {
  readonly list: Thing[] = [];
  /** Rain where the weather is being shown. */
  readonly rain: { realm: Realm | null; level: number } = { realm: null, level: 0 };
  readonly stats = { made: 0, burnt: 0, blasts: 0, doused: 0, grown: 0, thrown: 0 };
  private readonly meshes = new Map<Kind, THREE.InstancedMesh>();
  readonly bodies: Bodies;
  private touchT = 0;
  /** What top() last found underneath, if not the ground. */
  private under: Thing | null = null;

  constructor(private readonly ctx: Ctx, private readonly sim: Simulation) {
    this.bodies = new Bodies({ height: (x, z) => sim.heightAt(x, z, ctx.camera.position.y), solids: (x, z) => sim.realmAt(_v.set(x, sim.heightAt(x, z, ctx.camera.position.y), z))?.obstacles ?? null }, GRAVITY);
    this.bodies.onKnock = (t, hard) => this.knock(t, hard);
    const plain = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, flatShading: false });
    const bright = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.12, metalness: 0.1, emissive: 0x3aa8d8, emissiveIntensity: 0.9, flatShading: true });
    for (const kind of KINDS) {
      const mesh = new THREE.InstancedMesh(shapeOf(kind), kind === 'gem' ? bright : plain, ROOM);
      mesh.count = 0;
      mesh.visible = false;
      mesh.castShadow = mesh.receiveShadow = true;
      // Counted out by distance each frame instead: they are spread over the whole world.
      mesh.frustumCulled = false;
      mesh.name = `things:${kind}`;
      ctx.scene.add(mesh);
      this.meshes.set(kind, mesh);
    }
  }

  // ------------------------------------------------------------- looking

  /** Hardly any room is left for more. */
  get crowded(): boolean {
    return this.list.length > ROOM - 40;
  }

  in(realm: Realm): Thing[] {
    return this.list.filter((t) => t.realm === realm);
  }

  /** The nearest thing lying about that passes. */
  nearest(at: THREE.Vector3, range: number, ok: (t: Thing) => boolean): Thing | null {
    let best: Thing | null = null;
    let bd = range * range;
    for (const t of this.list) {
      if (t.holder || t.gone) continue;
      const d = t.pos.distanceToSquared(at);
      if (d < bd && ok(t)) {
        bd = d;
        best = t;
      }
    }
    return best;
  }

  /** Whatever is lying where a click points, within reach of it. */
  at(p: THREE.Vector3): Thing | null {
    return this.nearest(p, 1.8, (t) => !MATTER[t.kind].fixed);
  }

  // -------------------------------------------------------------- doing

  add(kind: Kind, at: THREE.Vector3, owner = ''): Thing {
    if (this.list.length >= ROOM) {
      // The longest forgotten, sooner if it is nobody's.
      const stale = (t: Thing) => (t.holder ? -1 : t.idle + (t.owner ? 0 : 300) - (t.idle < 5 ? 1000 : 0));
      const old = this.list.reduce((a, t) => (stale(t) > stale(a) ? t : a));
      this.remove(old);
    }
    const t = new Thing(kind, at.clone());
    t.owner = owner;
    if (MATTER[kind].hot) kindle(t);
    t.realm = this.sim.realmAt(at);
    this.list.push(t);
    this.stats.made++;
    return t;
  }

  /** Take something up. Whatever stood on it comes down. */
  hold(t: Thing, by: Person): void {
    by.letGo();
    this.wake(t);
    t.holder = by;
    t.resting = t.afloat = t.flying = false;
    t.idle = 0;
    t.tilt = 0;
    t.rot = null;
    this.bodies.forget(t);
    by.holding = t;
  }

  drop(t: Thing, at?: THREE.Vector3): void {
    this.bodies.forget(t);
    t.rot = null;
    if (t.holder) t.holder.holding = null;
    t.holder = null;
    t.claimed = 0;
    t.idle = 0;
    t.vel.set(0, 0, 0);
    t.resting = t.afloat = false;
    if (at) t.pos.copy(at).setY(Math.max(at.y, this.top(at.x, at.z, t)) + 0.05);
  }

  /** Throw it so that it comes down at `to`. */
  throw(t: Thing, to: THREE.Vector3, by: Person | null = null): void {
    this.wake(t);
    this.bodies.forget(t);
    if (t.holder) t.holder.holding = null;
    t.holder = null;
    t.claimed = 0;
    t.idle = 0;
    t.resting = t.afloat = false;
    const d = Math.hypot(to.x - t.pos.x, to.z - t.pos.z);
    const time = 0.45 + d * 0.045;
    t.vel.set((to.x - t.pos.x) / time, (to.y - t.pos.y) / time + 0.5 * GRAVITY * time, (to.z - t.pos.z) / time);
    t.thrower = by;
    t.flying = true;
    this.stats.thrown++;
  }

  remove(t: Thing): void {
    if (t.gone) return;
    t.gone = true;
    if (t.holder) t.holder.holding = null;
    this.wake(t);
    this.bodies.forget(t);
    const i = this.list.indexOf(t);
    if (i >= 0) this.list.splice(i, 1);
  }

  /** Pour water at a place: every fire near it goes out, everything growing drinks. */
  splash(at: THREE.Vector3, radius = 2.6): number {
    let out = 0;
    for (const t of this.list) if (t.pos.distanceTo(at) < radius && soak(t) === 'doused') out++;
    for (const a of this.sim.actors) if (a.burn > 0 && a.pos.distanceTo(at) < radius) a.burn = 0;
    this.stats.doused += out;
    if (this.near(at, 120)) this.ctx.smoke.emit({ pos: at, count: 14, speed: 2.4, spread: 0.4, vel: _v.set(0, 2, 0), color: out ? 0xd8dde2 : 0x9cc4dc, size: 0.25, sizeEnd: out ? 2 : 0.5, life: out ? 1.6 : 0.6, gravity: out ? -0.4 : 8, drag: 1 });
    return out;
  }

  /** Hold a flame to whatever is there. */
  ignite(at: THREE.Vector3, radius = 1.4): boolean {
    let lit = false;
    for (const t of this.list) if (t.pos.distanceTo(at) < radius && kindle(t)) lit = true;
    return lit;
  }

  blast(at: THREE.Vector3, radius: number, by: Person | null): number {
    const { ctx, sim } = this;
    this.stats.blasts++;
    const c = at.clone().setY(at.y + 0.6);
    ctx.glow.emit({ pos: c, count: 90, speed: 11, spread: 0.6, color: 0xffb050, color2: 0xa02008, size: 1.1, life: 0.8, intensity: 4, gravity: 3, drag: 2, sprite: 'flame' });
    ctx.smoke.emit({ pos: c, count: 26, speed: 5, spread: 1.4, vel: RISE, color: 0x3a3230, size: 1.6, sizeEnd: 6, life: 2.6, drag: 1.6 });
    ctx.fx.ring(at, 0xff9a40, radius, 0.7);
    // (The noise also throws debris, scorches the ground and shakes houses: see aftermath.ts.)
    ctx.sfx.play('bigboom', at, 0.9);
    if (this.near(at, 60)) ctx.shake = Math.max(ctx.shake, 0.5);
    let felled = 0;
    for (const a of [...sim.actors] as Actor[]) {
      const d = a.pos.distanceTo(at) - a.radius;
      if (!a.alive || a.hidden || d > radius) continue;
      const k = 1 - Math.max(0, d) / radius;
      const knock = _v.copy(a.pos).sub(at).setY(0).normalize().multiplyScalar(5 + k * 7).setY(3 + k * 4).clone();
      if (a.team === 'hollow') {
        sim.hurt(a, 60 + 170 * k, by, { knock });
        if (!a.alive) felled++;
      } else sim.hurt(a, 45 * k, null, { knock });
    }
    for (const t of [...this.list]) {
      if (t.holder || t.gone) continue;
      const d = t.pos.distanceTo(at);
      if (d > radius || d < 0.01) continue;
      kindle(t);
      if (MATTER[t.kind].fixed) continue;
      const k = ((1 - d / radius) * 90) / (8 + MATTER[t.kind].mass);
      this.bodies.forget(t);
      t.vel.copy(t.pos).sub(at).setY(0).normalize().multiplyScalar(k).setY(2 + k * 0.7);
      t.resting = t.afloat = false;
    }
    return felled;
  }

  // -------------------------------------------------------------- living

  private near(p: THREE.Vector3, d: number): boolean {
    return p.distanceToSquared(this.ctx.camera.position) < d * d;
  }

  /** Whatever stood on or against it must find its feet again. */
  private wake(t: Thing): void {
    for (const o of this.list) if (o !== t && o.resting && o.pos.y > t.pos.y + 0.05 && Math.hypot(o.pos.x - t.pos.x, o.pos.z - t.pos.z) < 1) o.resting = false;
  }

  /** What a thing coming down here from height `from` would come to rest on: the ground, or other things. */
  private top(x: number, z: number, self: Thing, from = self.pos.y): number {
    let y = this.sim.heightAt(x, z, from);
    this.under = null;
    const mine = MATTER[self.kind].r;
    for (const o of this.list) {
      if (o === self || o.flying || o.afloat || o.holder) continue;
      const m = MATTER[o.kind];
      if (m.fixed || Math.hypot(o.pos.x - x, o.pos.z - z) > (m.r + mine) * 0.55) continue;
      const over = o.pos.y + m.h * 0.92;
      if (o.pos.y < from && over <= from + 0.25 && over > y) {
        y = over;
        this.under = o;
      }
    }
    return y;
  }

  /** Whether there is water here deep enough to float on. */
  private water({ x, y, z }: THREE.Vector3): boolean {
    const { land } = this.sim;
    // (Things let go of in the sky or at the bottom of the sea are not on its surface.)
    return y > SEA - 2 && !this.sim.realmAt(_v.set(x, y, z)) && land.surface(x, z) > land.height(x, z) + 0.25;
  }

  update(dt: number): void {
    for (const t of [...this.list]) {
      if (t.gone) continue;
      const m = MATTER[t.kind];
      const by = t.holder;
      if (by) {
        if (!by.alive || by.holding !== t) this.drop(t, by.pos);
        else {
          t.realm = by.realm;
          t.yaw = by.yaw;
          const side = t.kind === 'torch' || t.kind === 'bucket' ? 0.32 : 0;
          const ahead = side ? 0.22 : 0.3 + m.r * 0.6;
          const s = Math.sin(by.yaw), c = Math.cos(by.yaw);
          t.pos.set(by.pos.x + s * ahead - c * side, by.pos.y + by.height * (t.kind === 'bucket' ? 0.2 : t.kind === 'torch' ? 0.42 : 0.3), by.pos.z + c * ahead + s * side);
        }
      } else {
        t.idle += dt;
        this.settle(t, dt);
        if (t.gone) continue;
        // Forgotten things are anyone's.
        if (t.owner && t.idle > 900 && t.kind !== 'gem' && t.kind !== 'stone' && !m.fixed && !t.grown) t.owner = '';
        if (m.keeps && t.idle > m.keeps && !t.grown) {
          this.remove(t);
          continue;
        }
      }
      const rain = this.rain.realm && this.rain.realm === t.realm && !by ? this.rain.level : 0;
      const became = age(t, dt, rain);
      if (became) this.change(t, became);
      if (!t.gone && t.fire > 0) this.burn(t, dt);
    }
    this.bodies.shove(this.sim.actors, this.ctx.camera.position, dt);
    this.bodies.update(dt);
    this.touchT -= dt;
    if (this.touchT <= 0) {
      this.touchT = 0.5;
      this.touch();
    }
  }

  private change(t: Thing, became: 'burnt' | 'blast' | 'grown' | 'ripe'): void {
    if (became === 'burnt') {
      this.stats.burnt++;
      if (this.near(t.pos, 100)) this.ctx.smoke.emit({ pos: t.pos, count: 8, speed: 0.8, spread: 0.3, vel: RISE, color: 0x4a4644, size: 0.4, sizeEnd: 1.8, life: 2 });
      this.remove(t);
    } else if (became === 'blast') {
      const at = t.pos.clone();
      const by = t.thrower;
      this.remove(t);
      const felled = this.blast(at, MATTER.keg.blast!, by);
      const realm = this.sim.realmAt(at);
      this.sim.event('deed', felled ? `A powder keg went up in ${realm?.def.name ?? 'the wilds'} and took ${felled} Hollow with it` : `A powder keg went up in ${realm?.def.name ?? 'the wilds'}`, '#ffb070', realm);
      if (realm) this.sim.ping(at, 7, null, realm);
    } else if (became === 'grown') {
      this.stats.grown++;
      t.kind = MATTER[t.kind].grows!;
      t.grown = 0;
      t.yaw = Math.random() * 6;
    } else {
      // Ripe: a basketful at the foot of it, if the last one was fetched.
      t.grown = 0;
      const kind = MATTER[t.kind].bears!;
      if (this.nearest(t.pos, 2.5, (o) => o.kind === kind) || this.list.length > ROOM - 20) return;
      const a = Math.random() * Math.PI * 2;
      this.add(kind, _v.set(t.pos.x + Math.cos(a) * 1.2, t.pos.y + 0.6, t.pos.z + Math.sin(a) * 1.2), t.owner);
    }
  }

  /** Who sees to it that a thing falls, rolls and lies: the physics engine where it can be seen, else a rule of thumb. */
  private settle(t: Thing, dt: number): void {
    const { bodies } = this;
    const here = bodies.ready && !t.afloat && this.near(t.pos, bodies.has(t) ? REAL + 25 : REAL);
    // Hearths and cairns are built, and bushes are rooted: they stay as they were put.
    if (!here || MATTER[t.kind].fixed || t.owner === PLACE) {
      if (here && t.resting) bodies.take(t, true);
      else bodies.forget(t);
      if (!t.resting) this.move(t, dt);
      return;
    }
    bodies.take(t);
    if (t.resting) return;
    if (t.flying && this.hitting(t)) {
      bodies.forget(t);
      return;
    }
    if (t.pos.y < this.sim.heightAt(t.pos.x, t.pos.z, t.pos.y) + 0.1 && this.water(t.pos)) {
      bodies.forget(t);
      this.plunge(t);
      return;
    }
    t.realm = this.sim.realmAt(t.pos);
  }

  /** A body has struck the ground or another thing. */
  private knock(t: Thing, hard: number): void {
    t.idle = 0;
    if (t.flying) {
      t.flying = false;
      if (MATTER[t.kind].wet) {
        this.splash(t.pos);
        this.remove(t);
        return;
      }
    }
    if (hard < 3.5 || !this.near(t.pos, 60)) return;
    this.ctx.smoke.emit({ pos: t.pos, count: 4, speed: 1, spread: 0.3, color: 0x8a7e70, size: 0.25, sizeEnd: 0.9, life: 0.6, drag: 3 });
    if (hard > 5) this.ctx.sfx.play('hit', t.pos, Math.min(0.35, MATTER[t.kind].mass * hard * 0.004));
  }

  /** Into the water: it floats, or it is gone. */
  private plunge(t: Thing): void {
    this.ctx.smoke.emit({ pos: t.pos, count: 12, speed: 2.5, spread: 0.3, vel: UP, color: 0xc4d8e4, size: 0.2, sizeEnd: 0.6, life: 0.8, gravity: 9 });
    t.fire = 0;
    t.flying = false;
    t.thrower = null;
    t.rot = null;
    if (MATTER[t.kind].floats) {
      t.afloat = true;
      t.vel.set(0, 0, 0);
    } else this.remove(t);
  }

  /** Whether a thing in the air meets somebody, with what follows from that. */
  private hitting(t: Thing): boolean {
    const m = MATTER[t.kind];
    for (const a of this.sim.actors) {
      if (a === t.thrower || !a.alive || a.hidden) continue;
      if (Math.hypot(a.pos.x - t.pos.x, a.pos.z - t.pos.z) > a.radius + m.r || t.pos.y > a.pos.y + a.height || t.pos.y < a.pos.y - 0.3) continue;
      this.strike(t, a);
      return true;
    }
    return false;
  }

  private move(t: Thing, dt: number): void {
    const m = MATTER[t.kind];
    if (t.afloat) {
      // Down the wind, bobbing.
      t.pos.x += dt * 0.35;
      t.pos.z += dt * 0.12;
      t.pos.y = this.sim.land.surface(t.pos.x, t.pos.z) - m.h * 0.45 + Math.sin(this.sim.time * 1.7 + t.id) * 0.06;
      t.tilt = Math.sin(this.sim.time * 1.3 + t.id) * 0.12;
      if (!this.water(t.pos)) t.afloat = false;
      return;
    }
    const from = t.pos.y;
    t.vel.y -= GRAVITY * dt;
    t.pos.addScaledVector(t.vel, dt);
    if (t.flying) {
      t.tilt += dt * 7;
      this.hitting(t);
      if (t.gone) return;
    }
    const floor = this.top(t.pos.x, t.pos.z, t, from);
    if (t.pos.y > floor) return;
    if (this.water(t.pos)) {
      this.plunge(t);
      return;
    }
    t.rot = null;
    const under = this.under;
    t.pos.y = floor;
    if (t.flying && m.wet) {
      this.splash(t.pos);
      this.remove(t);
      return;
    }
    const hard = -t.vel.y;
    if (hard > 2.5 && this.near(t.pos, 60)) this.ctx.smoke.emit({ pos: t.pos, count: 4, speed: 1, spread: 0.3, color: 0x8a7e70, size: 0.25, sizeEnd: 0.9, life: 0.6, drag: 3 });
    if (hard > 1.6) t.vel.set(t.vel.x * 0.5, hard * 0.28, t.vel.z * 0.5);
    else {
      t.vel.set(t.vel.x * Math.exp(-dt * 9), 0, t.vel.z * Math.exp(-dt * 9));
      if (Math.hypot(t.vel.x, t.vel.z) < 0.25 && (!under || under.resting)) {
        t.vel.set(0, 0, 0);
        t.resting = true;
      }
    }
    t.flying = false;
    t.tilt = 0;
    t.realm = this.sim.realmAt(t.pos);
    t.realm?.obstacles.pushOut(t.pos, m.r * 0.6);
  }

  /** It hits somebody. */
  private strike(t: Thing, a: Actor): void {
    const m = MATTER[t.kind];
    const by = t.thrower;
    const speed = t.vel.length();
    t.flying = false;
    if (a.team === 'hollow') this.sim.hurt(a, Math.min(40, m.mass * speed * 0.35), by);
    else if (by && a !== by) this.sim.deeds.struck(a as Person, by, t);
    if (t.fire > 0 && a.burn <= 0) {
      a.burn = 2;
      a.burnDps = 6;
    }
    if (m.wet) {
      a.burn = 0;
      this.splash(a.pos);
      this.remove(t);
      return;
    }
    t.vel.multiplyScalar(-0.15).setY(1.5);
    if (this.near(a.pos, 70)) this.ctx.sfx.play('hit', a.center, 0.5);
  }

  /** Things lying together act on one another. */
  private touch(): void {
    for (const a of [...this.list]) {
      if (a.fire <= 0 || a.gone) continue;
      const ra = MATTER[a.kind].r;
      for (const b of this.list) {
        if (b === a || b.fire > 0 || (b.holder && a.holder)) continue;
        // A torch in the hand is held with care.
        if (a.holder) continue;
        const d = b.pos.distanceTo(a.pos);
        if (d > ra + MATTER[b.kind].r + 0.5) continue;
        if (Math.random() < 0.3) meet(a, b);
      }
    }
  }

  private burn(t: Thing, dt: number): void {
    const { ctx } = this;
    const small = t.kind === 'torch';
    if (this.near(t.pos, 170) && ctx.frustum.containsPoint(t.pos)) {
      const rate = dt * (small ? 12 : 22);
      const at = _v.copy(t.pos);
      at.y += small ? 0.72 : MATTER[t.kind].h * 0.6;
      if (Math.random() < rate) ctx.glow.emit({ pos: at, count: 1, spread: small ? 0.04 : 0.28, speed: 0.3, vel: UP, color: 0xffa040, color2: 0x8a1c04, size: small ? 0.34 : 0.75, life: small ? 0.35 : 0.65, intensity: 3, sprite: 'flame' });
      if (!small && Math.random() < dt * 3) ctx.smoke.emit({ pos: at, count: 1, spread: 0.2, speed: 0.2, vel: RISE, color: 0x4c4642, size: 0.5, sizeEnd: 2.4, life: 2.6, gravity: -0.2, drag: 0.3 });
    }
    if (small || !t.realm) return;
    // Too close to a house: it catches.
    t.realm.structures.damage(t.pos, 1.8, dt * 2.2);
  }

  /** Put the instances where the things are. Once a frame, after everything has moved. */
  draw(): void {
    const cam = this.ctx.camera.position;
    for (const m of this.meshes.values()) m.count = 0;
    for (const t of this.list) {
      if (t.holder && !t.holder.group.visible) continue;
      if (t.pos.distanceToSquared(cam) > SIGHT * SIGHT) continue;
      const mesh = this.meshes.get(t.kind)!;
      // Carried things are drawn a little smaller, or they'd hide whoever has them.
      const k = t.holder ? 0.72 : t.kind === 'bush' ? 0.75 + t.grown * 0.25 : t.kind === 'seed' && t.resting ? 1 - t.grown * 0.2 : 1;
      if (t.rot) {
        // Things turn about their middle, and are modelled standing on their foot.
        const h = MATTER[t.kind].h / 2;
        _v.set(0, -h * k, 0).applyQuaternion(t.rot).add(t.pos);
        _v.y += h;
        _m.compose(_v, t.rot, _s.setScalar(k));
      } else _m.compose(t.pos, _q.setFromEuler(_e.set(t.tilt, t.yaw, 0, 'YXZ')), _s.setScalar(k));
      mesh.setMatrixAt(mesh.count++, _m);
    }
    for (const m of this.meshes.values()) {
      m.visible = m.count > 0;
      if (m.visible) m.instanceMatrix.needsUpdate = true;
    }
  }

  // ---------------------------------------------------------------- save

  save(): SavedThing[] {
    const r = (v: number) => Math.round(v * 100) / 100;
    return this.list.map((t) => ({
      k: KINDS.indexOf(t.kind),
      p: [r(t.pos.x), r(t.pos.y), r(t.pos.z), r(t.yaw)],
      ...(t.rot && Math.abs(t.rot.x) + Math.abs(t.rot.z) > 0.05 && { q: [r(t.rot.x), r(t.rot.y), r(t.rot.z), r(t.rot.w)] as [number, number, number, number] }),
      ...(t.owner && { o: t.owner }),
      ...(t.fire > 0 && { f: r(t.fire) }),
      ...(t.cooked && { c: 1 as const }),
      ...(t.grown > 0 && { g: r(t.grown) }),
    }));
  }

  load(saved: unknown): void {
    if (!Array.isArray(saved)) return;
    for (const s of (saved as SavedThing[]).slice(0, ROOM)) {
      const kind = KINDS[s?.k];
      if (!kind || !Array.isArray(s.p) || !s.p.every(Number.isFinite)) continue;
      const [x, y, z, yaw] = s.p;
      if (Math.abs(x) > 5000 || Math.abs(z) > 5000) continue;
      const t = this.add(kind, _v.set(x, (this.sim.realmAt(_v.set(x, y, z)) ? y : Math.max(y, SEA)) + 0.05, z), typeof s.o === 'string' ? s.o : '');
      t.yaw = yaw;
      if (Array.isArray(s.q) && s.q.length === 4 && s.q.every(Number.isFinite) && Math.hypot(...s.q) > 0.5) t.rot = new THREE.Quaternion(...s.q).normalize();
      t.fire = Math.max(0, Math.min(MATTER[kind].burns ?? 0, Number(s.f) || 0));
      t.cooked = s.c === 1;
      t.grown = Math.max(0, Math.min(1, Number(s.g) || 0));
    }
  }

  dispose(): void {
    this.bodies.dispose();
    for (const m of this.meshes.values()) {
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
      m.dispose();
    }
  }
}
