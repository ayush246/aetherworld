import * as THREE from 'three';
import { Effects } from './effects';

describe('lightning', () => {
  const strike = (to: THREE.Vector3) => {
    const scene = new THREE.Scene();
    const fx = new Effects(scene);
    const before = new Set(scene.children);
    fx.lightning(new THREE.Vector3(), to, 0xffffff);
    const bolt = scene.children.find((o) => !before.has(o))!;
    let points = 0;
    bolt.traverse((o) => (points += (o as THREE.Mesh).geometry?.getAttribute('position').count ?? 0));
    return { points, box: new THREE.Box3().setFromObject(bolt) };
  };

  it('stays one thin bolt however far it has to go', () => {
    const { points, box } = strike(new THREE.Vector3(1000, 0, 0));
    expect(points).toBeLessThan(2000);
    expect(Math.max(box.max.y, -box.min.y, box.max.z, -box.min.z)).toBeLessThan(5);
    expect(box.max.x).toBeGreaterThan(995);
  });
});
