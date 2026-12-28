/** The wings of the skyfolk, folded at their backs. */
import * as THREE from 'three';
import { painted, shape, type Sculpt, type V3 } from '../drawing/shape';

const TONES = [0xf6f0e6, 0xeadccc, 0xd8b49a];

function fold(s: Sculpt): void {
  for (const e of [-1, 1]) {
    // The arm of the wing rises from the shoulder blade, and the feathers hang from it in three rows.
    const arm: V3[] = [[e * 0.1, 0.1, 0], [e * 0.34, 0.46, -0.16], [e * 0.52, 0.52, -0.22], [e * 0.62, 0.3, -0.26]];
    s.tube(arm, 0.055, TONES[0], 6).ball(0.075, TONES[0], arm[1], 1, 1, 8);
    for (let row = 0; row < 3; row++) for (let k = 0; k < 8 - row; k++) {
      const u = (k + 0.5) / (8 - row);
      const len = (row === 0 ? 1.25 : row === 1 ? 0.75 : 0.42) * (0.72 + 0.42 * u);
      const x = e * (0.14 + u * 0.46);
      const top = 0.18 + Math.sin(u * 2.4) * 0.34;
      s.add(new THREE.SphereGeometry(0.5, 6, 5), TONES[2 - row], [x + e * 0.04 * u, top - len * 0.46, -0.1 - u * 0.15 - (2 - row) * -0.02], [0.14, 0, e * (0.05 + u * 0.12)], [0.13, len, 0.03]);
    }
  }
}

/** `y`, `z`: where they grow from on the joint they hang on. */
export function wings(y: number, z: number, scale: number): THREE.Mesh {
  const m = painted(shape('wings', fold));
  m.position.set(0, y, z);
  m.scale.setScalar(scale);
  return m;
}
