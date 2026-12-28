/** The glass bubbles of air that people of the land wear under the sea. */
import * as THREE from 'three';
import { SEA_LEVEL } from '../land/place';
import type { Person } from './people';

/** Further off than this they are too small to be seen. */
const NEAR = 70;
const MOST = 64;
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _m = new THREE.Matrix4();

/** Those born to the sea need none. */
const breathes = (p: Person) => p.race.id === 'merfolk';

export class Breath {
  readonly mesh: THREE.InstancedMesh;
  private readonly heads = new WeakMap<Person, { of: THREE.Object3D; head: THREE.Object3D | null }>();

  constructor(scene: THREE.Scene) {
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      vertexShader: `varying vec3 vN; varying vec3 vV;
        void main() { vec4 p = modelViewMatrix * instanceMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-p.xyz); gl_Position = projectionMatrix * p; }`,
      fragmentShader: `varying vec3 vN; varying vec3 vV;
        void main() { vec3 n = normalize(vN); float rim = pow(1.0 - max(0.0, dot(n, vV)), 2.6);
          float glint = pow(max(0.0, dot(n, normalize(vec3(-0.45, 0.75, 0.5)))), 40.0);
          gl_FragColor = vec4(vec3(0.62, 0.95, 1.0) * (0.55 + glint), min(0.75, 0.05 + rim * 0.6 + glint * 0.8));
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 20, 14), mat, MOST);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    scene.add(this.mesh);
  }

  /** `deep`: the camera is under the sea. `emit`: lets a breath of air go. */
  update(people: readonly Person[], deep: boolean, dt: number, emit: (at: THREE.Vector3) => void): void {
    let n = 0;
    if (deep) {
      for (const p of people) {
        if (n >= MOST) break;
        if (!p.alive || p.hidden || p.camDist > NEAR || p.pos.y > SEA_LEVEL - 2) continue;
        this.headOf(p, _p);
        if (Math.random() < dt * 0.5) emit(_p);
        if (breathes(p)) continue;
        this.mesh.setMatrixAt(n++, _m.compose(_p, _q, _s.setScalar(p.height * 0.21)));
      }
      this.mesh.instanceMatrix.needsUpdate = true;
    }
    this.mesh.count = n;
  }

  private headOf(p: Person, out: THREE.Vector3): void {
    const root = p.risenBody?.root ?? p.rig?.root ?? p.lite?.root ?? null;
    let h = root && this.heads.get(p);
    if (root && h?.of !== root) this.heads.set(p, (h = { of: root, head: p.rig?.head ?? p.lite?.head ?? root.getObjectByName('head') ?? null }));
    if (h?.head) out.setFromMatrixPosition(h.head.matrixWorld).setY(out.y + p.height * 0.1);
    else out.copy(p.pos).setY(p.pos.y + p.height * 0.88);
  }
}
