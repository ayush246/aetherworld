/**
 * Scorch marks: big blasts leave a dark, soft-edged burn on the ground that lasts for a
 * long while (minutes of world time) and slowly fades as the land recovers. Each scar is
 * a small patch draped over the terrain; at most MAX exist (the oldest give way).
 */
import * as THREE from 'three';
import type { Realm } from '../land/realm';

const MAX = 48;
/** World seconds a scar lasts. */
const LIFE = 900;
const GRID = 8;

interface Scar {
  mesh: THREE.Mesh;
  age: number;
  life: number;
  realm: Realm;
}

export class Scars {
  private readonly list: Scar[] = [];

  constructor(private readonly scene: THREE.Scene) {}

  add(realm: Realm, at: THREE.Vector3, radius: number): void {
    // A fresh blast on top of an old scar deepens it instead of stacking another.
    for (const s of this.list) {
      if (s.realm === realm && s.mesh.position.distanceToSquared(at) < radius * radius * 0.5) {
        s.age = Math.min(s.age, LIFE * 0.1);
        return;
      }
    }
    if (this.list.length >= MAX) this.remove(0);
    const n = GRID + 1;
    const pos = new Float32Array(n * n * 3);
    const col = new Float32Array(n * n * 4);
    const ground = realm.groundColor();
    const rot = Math.random() * Math.PI * 2;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const u = (i / GRID) * 2 - 1;
        const v = (j / GRID) * 2 - 1;
        // A slightly irregular blot, not a perfect disc.
        const a = Math.atan2(v, u) + rot;
        const edge = 1 + Math.sin(a * 3) * 0.12 + Math.sin(a * 5 + 1) * 0.08;
        const x = u * radius;
        const z = v * radius;
        const k = (j * n + i) * 3;
        pos[k] = x;
        pos[k + 1] = realm.height(at.x + x, at.z + z) - at.y + 0.06;
        pos[k + 2] = z;
        const d = Math.hypot(u, v) / edge;
        const c = (j * n + i) * 4;
        // Charred centre, a faint ring of ash at the edge.
        const char = Math.max(0, 1 - d);
        col[c] = ground.r * 0.15 + 0.03 * (1 - char);
        col[c + 1] = ground.g * 0.12 + 0.025 * (1 - char);
        col[c + 2] = ground.b * 0.12 + 0.02 * (1 - char);
        col[c + 3] = Math.min(0.82, Math.pow(char, 0.6) * 0.9);
      }
    }
    const idx: number[] = [];
    for (let j = 0; j < GRID; j++) {
      for (let i = 0; i < GRID; i++) {
        const a = j * n + i;
        idx.push(a, a + n, a + 1, a + 1, a + n, a + n + 1);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 4));
    geo.setIndex(idx);
    const mat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(at);
    mesh.renderOrder = 1;
    mesh.receiveShadow = false;
    this.scene.add(mesh);
    this.list.push({ mesh, age: 0, life: LIFE * (0.8 + Math.random() * 0.4), realm });
  }

  update(dt: number): void {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const s = this.list[i];
      s.age += dt;
      if (s.age >= s.life) {
        this.remove(i);
        continue;
      }
      // Fully dark for the first half, then the land slowly takes it back.
      const t = s.age / s.life;
      (s.mesh.material as THREE.MeshBasicMaterial).opacity = t < 0.5 ? 1 : 1 - (t - 0.5) * 2;
      s.mesh.visible = s.realm.group.visible !== false;
    }
  }

  private remove(i: number): void {
    const s = this.list[i];
    this.list.splice(i, 1);
    s.mesh.removeFromParent();
    s.mesh.geometry.dispose();
    (s.mesh.material as THREE.Material).dispose();
  }

  dispose(): void {
    while (this.list.length) this.remove(this.list.length - 1);
  }
}
