import { drape, disc, Ground, levelled, type Pad, terrace } from './ground';
import * as THREE from 'three';

describe('Ground', () => {
  const shape = (x: number, z: number) => Math.sin(x * 0.11) * 4 + Math.cos(z * 0.07) * 3 + x * 0.02;
  const g = new Ground(100, shape);

  it('is exactly the mesh that is drawn', () => {
    const geo = g.mesh(() => undefined);
    const p = geo.attributes['position'];
    const idx = geo.index!;
    const v = [0, 1, 2].map(() => new THREE.Vector3());
    let worst = 0;
    for (let i = 0; i < idx.count; i += 3 * 37) {
      v.forEach((q, k) => q.fromBufferAttribute(p, idx.getX(i + k)));
      for (const w of [[1 / 3, 1 / 3, 1 / 3], [0.7, 0.2, 0.1], [0.1, 0.15, 0.75], [0.2, 0.7, 0.1]]) {
        const at = (k: 'x' | 'y' | 'z') => v[0][k] * w[0] + v[1][k] * w[1] + v[2][k] * w[2];
        worst = Math.max(worst, Math.abs(g.at(at('x'), at('z')) - at('y')));
      }
    }
    expect(worst).toBeLessThan(0.002);
  });

  it('goes on at the height of its edge', () => {
    expect(g.at(140, 0)).toBeCloseTo(g.at(99.999, 0), 2);
  });

  it('is level on a pad, however close the next one is', () => {
    const pads: Pad[] = [{ x: 0, z: 0, h: 5, inner: 10, outer: 25 }, { x: 24, z: 0, h: 1, inner: 9, outer: 25 }];
    expect(levelled(9, 9.9, 0, pads)).toBe(5);
    expect(levelled(9, 16, 0, pads)).toBe(1);
    expect(levelled(9, -30, 0, pads)).toBe(9);
    const between = levelled(9, 12.5, 0, pads);
    expect(between).toBeGreaterThan(1);
    expect(between).toBeLessThan(5.5);
  });

  it('climbs terraces by slopes', () => {
    expect(terrace(2)).toBe(2);
    expect(terrace(2.9)).toBe(3);
    let steepest = 0;
    for (let v = 0; v < 3; v += 0.01) steepest = Math.max(steepest, (terrace(v + 0.01) - terrace(v)) / 0.01);
    expect(steepest).toBeLessThan(2.4);
  });

  it('drapes flat things over the land', () => {
    const geo = drape(disc(0, 6), 20, 10, (x, z) => g.at(x, z), 0.05);
    const p = geo.attributes['position'];
    const y = g.at(20, 10);
    for (let i = 0; i < p.count; i += 5) expect(p.getY(i) + y - g.at(20 + p.getX(i), 10 + p.getZ(i))).toBeCloseTo(0.05, 4);
  });
});
