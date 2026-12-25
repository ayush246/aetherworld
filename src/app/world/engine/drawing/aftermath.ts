/**
 * What violence leaves behind: flying debris, scorched ground, houses worn down until they fall,
 * and the dust and news of it when they do.
 */
import * as THREE from 'three';
import type { Ctx } from '../ctx';
import type { Debris } from './debris';
import type { Scars } from './scars';

/** How hard each sound of an impact hits. */
const BLASTS: Record<string, number> = { bigboom: 1, explosion: 0.6, shock: 0.45 };

export function leaveMarks(ctx: Ctx, debris: Debris, scars: Scars): void {
  const { sim, sfx, fx, smoke, camera } = ctx;
  debris.onLand = (at, size) => smoke.emit({ pos: at, count: 2, speed: 0.7, spread: size, color: 0x8a7e70, size: size * 1.6, sizeEnd: size * 5, life: 0.9, drag: 2.5 });
  // Every big blast already plays a positioned boom, so that is where we listen, instead of in
  // each of the many abilities.
  const play = sfx.play.bind(sfx);
  sfx.play = (name, pos, vol = 1) => {
    play(name, pos, vol);
    const k = BLASTS[name];
    if (k && pos) {
      const realm = sim.realms.find((r) => r.bounds.containsPoint(pos));
      if (realm) {
        const power = k * Math.min(1, vol + 0.3);
        debris.burst(realm, pos, power, camera, sim.time);
        if (power > 0.4) scars.add(realm, pos, 1.6 + power * 2.6);
        realm.structures.damage(pos, 4 + power * 6, 85 * power);
      }
    }
  };
  for (const realm of sim.realms) {
    realm.structures.onCollapse = (b) => {
      const top = b.pos.clone().setY(b.pos.y + 2.5);
      smoke.emit({ pos: top, count: 28, speed: 3.5, spread: b.r * 0.8, color: 0x6e6458, size: 2.2, sizeEnd: 6, life: 3.2, drag: 1.5, gravity: -0.4 });
      smoke.emit({ pos: b.pos, count: 16, speed: 6, spread: b.r, vel: new THREE.Vector3(0, 0.5, 0), color: 0x8a7e70, size: 1.4, sizeEnd: 4.5, life: 2.2, drag: 2.5 });
      const wall = b.parts[0]?.mesh.material as THREE.MeshStandardMaterial | undefined;
      debris.burst(realm, b.pos, 0.9, camera, sim.time, wall?.color ? { color: wall.color, r: b.r } : null);
      play('shock', b.pos, 0.8);
      ctx.shake = Math.max(ctx.shake, b.pos.distanceTo(camera.position) < 60 ? 0.35 : 0);
      sim.event('combat', `A house in ${realm.def.name} collapsed`, '#ffb070', realm);
      sim.ping(b.pos, 8, null, realm);
    };
    realm.structures.onRebuilt = (b) => {
      fx.ring(b.pos, 0x9dffb0, b.r + 2, 0.8);
      sim.event('life', `The people of ${realm.def.name} rebuilt a fallen house`, '#9dffb0', realm);
      sim.ping(b.pos, 4, null, realm);
    };
  }
}
