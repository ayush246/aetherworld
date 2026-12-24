import * as THREE from 'three';
import type { Ctx } from './ctx';
import type { Actor } from './actor';
import { disposeShared } from './effects';

export interface Projectile {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  radius: number;
  life: number;
  gravity: number;
  owner: Actor;
  mesh?: THREE.Object3D;
  /** How many targets it can pass through before stopping. */
  pierce: number;
  hit: Set<Actor>;
  homing?: number;
  target?: Actor | null;
  ignoreGround?: boolean;
  trail?(p: Projectile, dt: number): void;
  onHit?(p: Projectile, a: Actor): void;
  onImpact?(p: Projectile, point: THREE.Vector3, a: Actor | null): void;
  onUpdate?(p: Projectile, dt: number): void;
  dead?: boolean;
}

const _seg = new THREE.Vector3();
const _to = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _fwd = new THREE.Vector3(0, 0, 1);

export class Projectiles {
  readonly list: Projectile[] = [];

  constructor(private readonly ctx: () => Ctx) {}

  spawn(p: Omit<Projectile, 'hit'> & { hit?: Set<Actor> }): Projectile {
    const proj = { ...p, hit: p.hit ?? new Set<Actor>() } as Projectile;
    if (proj.mesh) {
      proj.mesh.position.copy(proj.pos);
      this.ctx().scene.add(proj.mesh);
    }
    this.list.push(proj);
    return proj;
  }

  kill(p: Projectile, point: THREE.Vector3, a: Actor | null): void {
    if (p.dead) return;
    p.dead = true;
    p.onImpact?.(p, point, a);
  }

  update(dt: number): void {
    const ctx = this.ctx();
    const sim = ctx.sim;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i];
      if (!p.dead) {
        p.life -= dt;
        p.vel.y -= p.gravity * dt;
        if (p.homing) {
          if (!p.target || !p.target.alive || p.target.hidden) p.target = sim.nearestHostile(p.owner, p.pos, 45, p.hit);
          if (p.target) {
            const speed = p.vel.length();
            _to.copy(p.target.center).sub(p.pos).normalize().multiplyScalar(speed);
            p.vel.lerp(_to, Math.min(1, p.homing * dt)).setLength(speed);
          }
        }
        p.onUpdate?.(p, dt);
        _seg.copy(p.vel).multiplyScalar(dt);
        const len = _seg.length();
        // Targets along the swept segment.
        let stopped = false;
        for (const a of sim.actors) {
          if (p.hit.has(a) || !p.owner.hostileTo(a)) continue;
          const t = segSphere(p.pos, _seg, 1, a.center, a.radius + p.radius);
          if (t < 0) continue;
          p.hit.add(a);
          p.onHit?.(p, a);
          if (p.pierce <= 0) {
            this.kill(p, p.pos.clone().addScaledVector(_seg, t), a);
            stopped = true;
            break;
          }
          p.pierce--;
        }
        if (!stopped) {
          p.pos.add(_seg);
          if (!p.ignoreGround) {
            const realm = sim.realmAt(p.pos);
            if (realm) {
              const g = realm.height(p.pos.x, p.pos.z);
              if (p.pos.y < g) {
                p.pos.y = g + 0.05;
                this.kill(p, p.pos.clone(), null);
              }
            }
          }
          if (!p.dead && p.life <= 0) this.kill(p, p.pos.clone(), null);
        }
        if (!p.dead) {
          p.trail?.(p, dt);
          if (p.mesh) {
            p.mesh.position.copy(p.pos);
            if (len > 1e-5) p.mesh.quaternion.copy(_q.setFromUnitVectors(_fwd, _to.copy(p.vel).normalize()));
          }
        }
      }
      if (p.dead) {
        if (p.mesh) {
          ctx.scene.remove(p.mesh);
          disposeShared(p.mesh);
        }
        this.list.splice(i, 1);
      }
    }
  }
}

/** First contact t in [0, tMax] of segment o + d*t with a sphere, or -1. */
export function segSphere(o: THREE.Vector3, d: THREE.Vector3, tMax: number, c: THREE.Vector3, r: number): number {
  const mx = o.x - c.x, my = o.y - c.y, mz = o.z - c.z;
  const a = d.x * d.x + d.y * d.y + d.z * d.z;
  const cc = mx * mx + my * my + mz * mz - r * r;
  if (cc <= 0) return 0;
  if (a < 1e-12) return -1;
  const b = mx * d.x + my * d.y + mz * d.z;
  const disc = b * b - a * cc;
  if (disc < 0) return -1;
  const t = (-b - Math.sqrt(disc)) / a;
  return t >= 0 && t <= tMax ? t : -1;
}
