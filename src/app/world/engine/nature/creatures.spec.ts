import * as THREE from 'three';
import { body, strideRate } from './creatures';

const joints = { front: [1, 0.4, 0.7, 0.35, 0.4, 0.4, 0, 0.4], back: [1, -0.4, 0.7, -0.35, 0.4, -0.5, 0, -0.4], neck: [1.1, 0.45], head: [1.6, 0.8], tail: [1.1, -0.6] };

describe('creature bodies', () => {
  const at = (...points: [number, number, number][]) => body(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(points.flat(), 3)), joints).geo;

  it('gives each foot to its own leg, moved by every joint above it', () => {
    const w = at([0.12, 0.02, 0.4], [-0.12, 0.02, 0.4], [0.12, 0.02, -0.4], [-0.12, 0.02, -0.4]).attributes['aLeg'];
    expect([0, 1, 2, 3].map((i) => w.getX(i))).toEqual([1, 2, 3, 4]);
    for (let i = 0; i < 4; i++) for (const v of [w.getY(i), w.getZ(i), w.getW(i)]) expect(v).toBeCloseTo(1);
  });

  it('leaves the back alone, and moves the head with the neck', () => {
    const geo = at([0.1, 1.2, 0], [0, 1.65, 0.9], [0, 1.1, -0.9]);
    expect(geo.attributes['aLeg'].getY(0)).toBe(0);
    const b = geo.attributes['aBend'];
    expect([b.getX(0), b.getY(0), b.getZ(0)]).toEqual([0, 0, 0]);
    expect([b.getX(1), b.getY(1)]).toEqual([1, 1]);
    expect(b.getZ(2)).toBe(1);
  });

  it('strides faster at speed, and more slowly on longer legs', () => {
    expect(strideRate(1, 2, 0.4, 0)).toBeGreaterThan(strideRate(1, 1, 0.4, 0));
    expect(strideRate(1, 2, 0.4, 0)).toBeLessThan(strideRate(0.5, 2, 0.4, 0));
  });
});
