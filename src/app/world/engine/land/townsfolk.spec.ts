import * as THREE from 'three';
import { Obstacles } from './obstacles';
import { GIRTH, type Street, Townsfolk } from './townsfolk';

/** The same numbers every time. */
function dice(seed: number): () => number {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

describe('Townsfolk', () => {
  const solids = new Obstacles();
  // A ring of houses, lamps in the middle of the street, and a well.
  for (let i = 0; i < 9; i++) solids.add(Math.cos(i * 0.7) * 19, Math.sin(i * 0.7) * 19, 3);
  for (let i = 0; i < 4; i++) solids.add(Math.cos(i * 1.57) * 12.5, Math.sin(i * 1.57) * 12.5, 0.16);
  solids.add(9, 0, 1.3);
  const street: Street = { x: 0, z: 0, rings: [12.5, 26], dry: (x) => x > -20, height: () => 0, solids };
  const folk = new Townsfolk(street, 20, [new THREE.Color(1, 0, 0)], 0, dice(77), new THREE.Group());
  const eye = new THREE.Vector3();

  it('never walks through walls, water or each other', () => {
    expect(folk.walkers).toHaveLength(20);
    for (let i = 0; i < 6000; i++) {
      folk.update(1 / 30, eye);
      if (i % 15) continue;
      for (const w of folk.walkers) {
        expect(solids.blocked(w.x, w.z, GIRTH * 0.5)).toBe(false);
        expect(w.x).toBeGreaterThan(-20.5);
        for (const o of folk.walkers) if (o !== w) expect(Math.hypot(o.x - w.x, o.z - w.z)).toBeGreaterThan(GIRTH);
      }
    }
  });

  it('gets about, and stops to talk', () => {
    const from = folk.walkers.map((w) => ({ x: w.x, z: w.z, far: 0 }));
    let talks = 0;
    for (let i = 0; i < 6000; i++) {
      folk.update(1 / 30, eye);
      folk.walkers.forEach((w, k) => (from[k].far = Math.max(from[k].far, Math.hypot(w.x - from[k].x, w.z - from[k].z))));
      if (folk.walkers.some((w) => w.friend)) talks++;
    }
    expect(from.filter((f) => f.far > 5).length).toBeGreaterThan(17);
    expect(talks).toBeGreaterThan(0);
  });
});
