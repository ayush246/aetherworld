/** Small things in the air near the camera: rain breaking on the ground, chimney smoke, embers, drifting motes. */
import * as THREE from 'three';
import type { Ctx } from '../ctx';
import type { Realm } from '../land/realm';

const _e = new THREE.Vector3();
const SPLASH = new THREE.Vector3(0, 1.5, 0);
const RISE = new THREE.Vector3(0, 1.8, 0);
const UP = new THREE.Vector3(0, 1, 0);

/** Raindrops breaking on the ground around the camera. */
export function splashes(ctx: Ctx, realm: Realm | null, rain: number, dt: number): void {
  if (!realm || rain < 0.05) return;
  for (let n = rain * dt * 240; n > 0; n--) {
    if (n < 1 && Math.random() > n) break;
    const a = Math.random() * Math.PI * 2;
    const d = 2 + Math.random() * 20;
    const x = ctx.camera.position.x + Math.cos(a) * d;
    const z = ctx.camera.position.z + Math.sin(a) * d;
    if (!realm.contains(x, z)) continue;
    _e.set(x, realm.height(x, z) + 0.04, z);
    ctx.smoke.emit({ pos: _e, count: 2, vel: SPLASH, speed: 0.7, color: 0xc4d4ea, size: 0.05, sizeEnd: 0.03, life: 0.26, lifeVar: 0.08, gravity: 9, drag: 0.5, sprite: 'soft' });
  }
}
/** A few bubbles on their way up through the sea. */
export function bubble(ctx: Ctx, pos: THREE.Vector3, spread = 0.1): void {
  ctx.glow.emit({ pos, count: spread > 0.3 ? 3 : 2, spread, speed: 0.35, vel: RISE, color: 0xa8f0ff, size: spread > 0.3 ? 0.2 : 0.08, sizeEnd: spread > 0.3 ? 0.42 : 0.16, life: spread > 0.3 ? 5 : 2.5, lifeVar: 1, intensity: 0.8, gravity: -0.5, drag: 0.25, sprite: 'soft' });
}

/** Realm particle emitters (smoke stacks, embers, sparks, motes) near the camera. */
export function emitters(ctx: Ctx, dt: number): void {
  const cam = ctx.camera.position;
  for (const em of ctx.landscape?.emitters ?? []) {
    if (em.pos.distanceTo(cam) < 260 && Math.random() < em.rate * dt) ctx.smoke.emit({ pos: em.pos, count: 1, spread: 0.3, speed: 0.4, vel: _e.set(0.5, 1.8, 0.2), color: 0x5a5458, size: 0.7, sizeEnd: 3, life: 4, gravity: -0.2, drag: 0.2 });
  }
  for (const r of ctx.sim.realms) {
    if (r.center.distanceTo(cam) > r.radius + 220) continue;
    for (const em of r.emitters) {
      const d = em.pos.distanceTo(cam);
      if (d > 180 || Math.random() > em.rate * dt) continue;
      switch (em.kind) {
        case 'smoke':
          if (r.def.place === 'sea') bubble(ctx, em.pos, 0.6);
          else ctx.smoke.emit({ pos: em.pos, count: 1, spread: 0.6, speed: 0.5, vel: _e.set(0.6, 2.2, 0.2), color: 0x3a3440, size: 1.6, sizeEnd: 4.5, life: 4, gravity: -0.3, drag: 0.2 });
          break;
        case 'ember':
          ctx.glow.emit({ pos: em.pos, count: 1, spread: 2, speed: 0.6, vel: _e.set(0, 2.5, 0), color: 0xff8a3a, color2: 0x661100, size: 0.28, life: 2.5, intensity: 3, gravity: -0.4, drag: 0.3, sprite: 'flame' });
          break;
        case 'spark':
          ctx.glow.emit({ pos: em.pos, count: 4, speed: 4, color: 0xffd080, color2: 0xff5500, size: 0.16, life: 0.6, intensity: 3, gravity: 12 });
          break;
        case 'mote':
          ctx.glow.emit({ pos: em.pos, count: 1, spread: 3, speed: 0.2, vel: _e.copy(UP).multiplyScalar(0.6), color: r.def.color, size: 0.22, life: 4, intensity: 2.5, drag: 0.2, sprite: Math.random() < 0.3 ? 'star' : 'soft' });
          break;
      }
    }
  }
  // Ambient data motes around the camera when near a realm.
  const realm = ctx.sim.realmAt(cam);
  if (realm && Math.random() < dt * 20) {
    const a = Math.random() * Math.PI * 2;
    const rr = 4 + Math.random() * 35;
    const x = cam.x + Math.cos(a) * rr;
    const z = cam.z + Math.sin(a) * rr;
    if (realm.contains(x, z)) {
      _e.set(x, realm.height(x, z) + 0.5 + Math.random() * 4, z);
      ctx.glow.emit({ pos: _e, count: 1, vel: new THREE.Vector3(0, 0.3, 0), speed: 0.1, color: realm.def.color, size: 0.2, life: 4, lifeVar: 1.5, intensity: 2.2, drag: 0.2 });
    }
  }
}
