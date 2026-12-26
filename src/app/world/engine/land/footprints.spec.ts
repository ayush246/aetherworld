import * as THREE from 'three';
import { footprints, type Ground } from './footprints';
import { Obstacles } from './obstacles';

const ground = (keep: Ground['keep'] = []): Ground => ({ footing: () => 0, within: () => true, keep });

function scene(...boxes: { size: [number, number, number]; at: [number, number, number]; clear?: boolean }[]): THREE.Group {
  const g = new THREE.Group();
  for (const b of boxes) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(...b.size), new THREE.MeshStandardMaterial({ transparent: !!b.clear }));
    m.position.set(...b.at);
    m.castShadow = true;
    g.add(m);
  }
  g.updateMatrixWorld(true);
  return g;
}

const solid = (found: readonly { x: number; z: number; r: number }[]) => {
  const o = new Obstacles();
  for (const s of found) o.add(s.x, s.z, s.r);
  return o;
};

describe('footprints', () => {
  it('makes a counter solid from end to end', () => {
    const o = solid(footprints(scene({ size: [4, 1, 0.8], at: [10, 0.5, 5] }), ground(), new Obstacles()));
    for (let x = 8.2; x <= 11.8; x += 0.2) expect(o.blocked(x, 5, 0.35)).toBe(true);
    expect(o.blocked(10, 6.6, 0.35)).toBe(false);
  });

  it('gives a post one small solid', () => {
    const found = footprints(scene({ size: [0.4, 2, 0.4], at: [0, 1, 0] }), ground(), new Obstacles());
    expect(found).toHaveLength(1);
    expect(found[0].r).toBeLessThan(0.5);
  });

  it('leaves alone what is overhead, underfoot, see-through or solid already', () => {
    const had = new Obstacles();
    had.add(20, 0, 2);
    const things = scene(
      { size: [4, 0.4, 4], at: [0, 3, 0] },
      { size: [4, 0.2, 4], at: [0, 0.1, 0] },
      { size: [2, 2, 2], at: [8, 1, 0], clear: true },
      { size: [1, 2, 1], at: [20, 1, 0] },
    );
    expect(footprints(things, ground(), had)).toEqual([]);
  });

  it('keeps the places people go to open', () => {
    const door = { x: 1, z: 0 };
    const o = solid(footprints(scene({ size: [6, 2, 0.3], at: [0, 1, 0] }), ground([door]), new Obstacles()));
    expect(o.blocked(door.x, door.z, 0.35)).toBe(false);
    expect(o.blocked(-2, 0, 0.35)).toBe(true);
  });
});
