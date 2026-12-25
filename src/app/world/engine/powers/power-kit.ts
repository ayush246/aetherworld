/** Shared building blocks for discipline abilities (powers.ts, powers-ext.ts). */
import * as THREE from 'three';
import type { Ctx } from '../ctx';
import type { Actor } from '../actor';
import type { Person } from '../people/people';
import type { AnimInput } from '../people/character';
import type { Weapon } from '../people/weapons';
import { glowMat } from '../drawing/effects';

export interface Ability {
  key: 'LMB' | 'Q' | 'E' | 'R';
  name: string;
  cost: number;
  cooldown: number;
  /** Max distance to the target at which the AI will use it. */
  range: number;
  /**
   * Optional AI rule: should the caster use this now? (Default rules apply when absent.)
   * A soft suggestion: a trained combat brain may override it.
   */
  want?(c: Person, t: Actor, d: number, crowd: number, near: number): boolean;
  /** Optional hard limit no brain may override (e.g. how many summons may be out). */
  allow?(c: Person): boolean;
  cast(ctx: Ctx, c: Person, t: Actor | null, at: THREE.Vector3): boolean;
}

export interface Discipline {
  id: string;
  name: string;
  school: string;
  weaponName: string;
  color: number;
  css: string;
  pose: NonNullable<AnimInput['pose']>;
  /** Distance the AI likes to fight from. */
  prefRange: number;
  buildWeapon(): Weapon;
  abilities: Ability[];
}

const _v = new THREE.Vector3();

/** Run fn after ms of simulation time (respects pause and speed). */
export function later(ctx: Ctx, fn: () => void, ms: number): void {
  ctx.sim.later(ms / 1000, fn);
}

export interface ExplodeOpts {
  radius: number;
  damage: number;
  color: number;
  color2?: number;
  force?: number;
  sound?: string;
  burn?: number;
  slow?: number;
  stun?: number;
  dmgColor?: string;
  smoke?: boolean;
}

export function explode(ctx: Ctx, src: Actor, pos: THREE.Vector3, o: ExplodeOpts): Actor[] {
  const hit = ctx.sim.hostilesNear(src, pos, o.radius);
  for (const a of hit) {
    const d = a.center.distanceTo(pos);
    const fall = 1 - Math.min(1, d / (o.radius + a.radius)) * 0.6;
    const f = (o.force ?? 8) * fall;
    _v.copy(a.center).sub(pos).setY(0).normalize().multiplyScalar(f);
    _v.y = Math.abs(f) * 0.5;
    if (o.burn) {
      a.burn = Math.max(a.burn, 3);
      a.burnDps = Math.max(a.burnDps, o.burn);
    }
    if (o.slow) a.slow = Math.max(a.slow, o.slow);
    if (o.stun) a.stun = Math.max(a.stun, o.stun);
    ctx.sim.hurt(a, o.damage * fall, src, { color: o.dmgColor ?? '#ffd27a', knock: _v.clone() });
  }
  ctx.glow.emit({ pos, count: Math.round(25 + o.radius * 10), speed: o.radius * 2.2, spread: 0.3, color: o.color, color2: o.color2 ?? 0x220800, size: 0.7, sizeEnd: 0.1, life: 0.7, intensity: 3, drag: 3 });
  if (o.smoke !== false) ctx.smoke.emit({ pos, count: Math.round(6 + o.radius * 2), speed: o.radius * 0.6, spread: o.radius * 0.3, color: 0x4a4458, size: o.radius * 0.5, sizeEnd: o.radius * 1.1, life: 1.3, drag: 2, gravity: -1.2 });
  ctx.fx.sphere(pos, o.color, o.radius * 0.8, 0.25, 1.6);
  ctx.fx.ring(pos, o.color, o.radius * 1.3, 0.45, 1.8);
  ctx.fx.lights.flash(pos.clone().setY(pos.y + 1), o.color, 25 + o.radius * 8, o.radius * 5, 0.45);
  if (o.sound) ctx.sfx.play(o.sound, pos);
  return hit;
}

export function bolt(color: number, size: number, stretch = 2.2): THREE.Group {
  const g = new THREE.Group();
  const core = new THREE.Mesh(new THREE.SphereGeometry(size * 0.5, 10, 8), glowMat(0xffffff, 3));
  const halo = new THREE.Mesh(new THREE.SphereGeometry(size, 12, 8), glowMat(color, 3, 0.8));
  core.scale.z = stretch;
  halo.scale.z = stretch;
  g.add(core, halo);
  return g;
}

export function ground(c: Person, p: THREE.Vector3): THREE.Vector3 {
  return new THREE.Vector3(p.x, c.realm.height(p.x, p.z), p.z);
}

export function aimAt(t: Actor | null, at: THREE.Vector3): THREE.Vector3 {
  return t ? t.center.clone() : at.clone();
}

export function decal(pos: THREE.Vector3, radius: number, tex: THREE.Texture, color: number, intensity = 2): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(radius * 2, radius * 2).rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(color).multiplyScalar(intensity), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  m.position.copy(pos);
  m.position.y += 0.2;
  return m;
}

let reticleTex: THREE.CanvasTexture | null = null;
export function reticle(): THREE.CanvasTexture {
  if (reticleTex) return reticleTex;
  const s = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = s;
  const g = cv.getContext('2d')!;
  g.translate(s / 2, s / 2);
  g.strokeStyle = g.fillStyle = '#ffffff';
  g.lineWidth = 6;
  g.beginPath();
  g.arc(0, 0, 120, 0, Math.PI * 2);
  g.stroke();
  g.lineWidth = 3;
  g.beginPath();
  g.arc(0, 0, 80, 0, Math.PI * 2);
  g.stroke();
  for (let i = 0; i < 4; i++) {
    g.rotate(Math.PI / 2);
    g.fillRect(-4, 84, 8, 34);
  }
  reticleTex = new THREE.CanvasTexture(cv);
  return reticleTex;
}

/** Forward direction a person faces. */
export function facing(c: Actor): THREE.Vector3 {
  return new THREE.Vector3(Math.sin(c.yaw), 0, Math.cos(c.yaw));
}

/** Hit everything hostile in a cone in front of the caster. Returns those hit. */
export function cone(ctx: Ctx, c: Person, reach: number, halfAngle: number, damage: number, color: string, knock = 5): Actor[] {
  const fwd = facing(c);
  const p = c.center.clone();
  const out: Actor[] = [];
  for (const a of ctx.sim.hostilesNear(c, p, reach)) {
    const to = a.center.clone().sub(p).setY(0);
    if (to.length() > 1 && to.normalize().dot(fwd) < Math.cos(halfAngle)) continue;
    ctx.sim.hurt(a, damage, c, { color, knock: to.multiplyScalar(knock).setY(knock * 0.3) });
    out.push(a);
  }
  return out;
}

/** A sweeping glowing arc in front of the caster (melee swing visual). */
export function arc(ctx: Ctx, c: Person, inner: number, outer: number, color: number, dur = 0.28, opacity = 0.85): void {
  const geo = new THREE.RingGeometry(inner, outer, 36, 1, -Math.PI * 0.42, Math.PI * 0.84).rotateX(-Math.PI / 2).rotateY(-Math.PI / 2);
  const m = new THREE.Mesh(geo, glowMat(color, 2.5, opacity));
  m.position.copy(c.center);
  const yaw = c.yaw;
  ctx.fx.add(m, dur, (k, _dt, o) => {
    o.rotation.y = yaw + (1 - k) * 0.9 - 0.45;
    ((o as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = (1 - k) * opacity;
  });
}

/** Leave a fading translucent copy of the person where they stand. */
export function afterimage(ctx: Ctx, c: Person, color: number, life = 0.45, opacity = 0.45): THREE.Group {
  const g = c.ghost(color, opacity);
  ctx.fx.add(g.obj, life, (k) => (g.material.opacity = opacity * (1 - k)));
  return g.obj;
}
