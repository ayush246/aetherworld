/** The world from above, for the map on the HUD. */
import * as THREE from 'three';
import type { Ctx, MapMarks, MapView } from './ctx';
import { SEA, SIZE } from './land/land';

const dir = new THREE.Vector3();

export function mapView(ctx: Ctx): MapView {
  return { size: SIZE, realms: ctx.sim.realms.map(({ def }) => ({ id: def.id, name: def.name, css: def.css, x: def.center.x, z: def.center.z, r: def.radius, place: def.place ?? null })) };
}

export function mapMarks(ctx: Ctx): MapMarks {
  const { camera, sim } = ctx;
  camera.getWorldDirection(dir);
  return {
    camera: { x: camera.position.x, z: camera.position.z, heading: Math.atan2(dir.x, -dir.z) },
    ships: (ctx.pirates?.ships ?? []).flatMap((s, i) => (s.afloat ? [{ key: `sea:${i}`, name: s.name, x: s.x, z: s.z, css: s.navy?.css ?? '#ff8a5a' }] : [])),
    lairs: [
      ...sim.lairs.list.map((l) => ({ key: `lair:${l.id}`, name: l.name, x: l.pos.x, z: l.pos.z, held: !l.back })),
      ...sim.lairs.sights.map((s) => ({ key: `sight:${s.id}`, name: s.name, x: s.pos.x, z: s.pos.z, held: false })),
    ],
    parties: sim.ventures.list.filter((v) => v.leader.realm.isWilds).map((v) => ({ key: `venture:${v.id}`, name: sim.ventures.purpose(v.leader), x: v.leader.pos.x, z: v.leader.pos.z, css: v.leader.css })),
    trouble: sim.rifts.list.map((r) => ({ x: r.realm.def.center.x, z: r.realm.def.center.z })),
  };
}

const mix = (a: number, b: number, k: number) => a + (b - a) * k;

export function mapImage(ctx: Ctx, n: number): Uint8ClampedArray<ArrayBuffer> {
  const { land } = ctx.sim;
  const out = new Uint8ClampedArray(n * n * 4);
  const cell = SIZE / n;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const x = (i + 0.5) * cell - SIZE / 2;
      const z = (j + 0.5) * cell - SIZE / 2;
      const h = land.height(x, z);
      const k = (j * n + i) * 4;
      if (h < SEA) {
        const deep = Math.min(1, (SEA - h) / 40);
        out.set([mix(34, 12, deep), mix(74, 30, deep), mix(104, 56, deep), 255], k);
        continue;
      }
      // Lit from the north-west, so that hills read as hills.
      const lit = 1 + Math.max(-0.45, Math.min(0.45, (h - land.height(x - cell, z - cell)) / cell));
      const high = Math.min(1, (h - SEA) / 260);
      out.set([mix(62, 170, high) * lit, mix(88, 172, high) * lit, mix(60, 178, high) * lit, 255], k);
    }
  }
  return out;
}
