import * as THREE from 'three';

interface Fx {
  obj: THREE.Object3D;
  t: number;
  dur: number;
  update?: (k: number, dt: number, obj: THREE.Object3D) => void;
  keep?: boolean;
}

export function glowMat(color: THREE.ColorRepresentation, intensity = 3, opacity = 1): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    color: new THREE.Color(color).multiplyScalar(intensity),
    transparent: true,
    opacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    // Added light looks the same in any order, so there is no need to draw the back and front apart.
    forceSinglePass: true,
  });
}

const ringGeo = new THREE.RingGeometry(0.85, 1, 64);
ringGeo.rotateX(-Math.PI / 2);
const sphereGeo = new THREE.SphereGeometry(1, 24, 16);
const cylGeo = new THREE.CylinderGeometry(1, 1, 1, 8, 1, true);
cylGeo.translate(0, 0.5, 0);
cylGeo.rotateX(Math.PI / 2); // along +Z from origin

interface PooledLight {
  light: THREE.PointLight;
  t: number;
  dur: number;
  base: number;
  follow?: () => THREE.Vector3 | null;
}

/** Fixed set of point lights reused for flashes, so shader programs never recompile. */
export class LightPool {
  private readonly lights: PooledLight[] = [];

  constructor(scene: THREE.Scene, n = 10) {
    for (let i = 0; i < n; i++) {
      const light = new THREE.PointLight(0xffffff, 0, 20, 2);
      light.castShadow = false;
      scene.add(light);
      this.lights.push({ light, t: 0, dur: 0, base: 0 });
    }
  }

  flash(pos: THREE.Vector3, color: THREE.ColorRepresentation, intensity: number, distance: number, dur: number,
    follow?: () => THREE.Vector3 | null): void {
    let best = this.lights[0];
    for (const l of this.lights) {
      if (l.t >= l.dur) {
        best = l;
        break;
      }
      if (l.dur - l.t < best.dur - best.t) best = l;
    }
    best.light.position.copy(pos);
    best.light.color.set(color);
    best.light.distance = distance;
    best.base = intensity;
    best.light.intensity = intensity;
    best.t = 0;
    best.dur = dur;
    best.follow = follow;
  }

  update(dt: number): void {
    for (const l of this.lights) {
      if (l.t >= l.dur) {
        l.light.intensity = 0;
        continue;
      }
      l.t += dt;
      if (l.follow) {
        const p = l.follow();
        if (p) l.light.position.copy(p);
        else l.t = l.dur;
      }
      const k = Math.min(1, l.t / l.dur);
      l.light.intensity = l.base * (1 - k) * (1 - k);
    }
  }
}

export class Effects {
  private readonly list: Fx[] = [];
  readonly lights: LightPool;

  constructor(private readonly scene: THREE.Scene) {
    this.lights = new LightPool(scene);
  }

  add(obj: THREE.Object3D, dur: number, update?: Fx['update']): THREE.Object3D {
    this.scene.add(obj);
    this.list.push({ obj, t: 0, dur, update });
    return obj;
  }

  ring(pos: THREE.Vector3, color: THREE.ColorRepresentation, radius: number, dur = 0.6, intensity = 3): void {
    const m = new THREE.Mesh(ringGeo, glowMat(color, intensity));
    m.position.copy(pos);
    m.position.y += 0.15;
    this.add(m, dur, (k, _dt, o) => {
      const s = 0.2 + radius * (1 - Math.pow(1 - k, 3));
      o.scale.set(s, 1, s);
      ((o as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = 1 - k;
    });
  }

  sphere(pos: THREE.Vector3, color: THREE.ColorRepresentation, radius: number, dur = 0.4, intensity = 4): void {
    const m = new THREE.Mesh(sphereGeo, glowMat(color, intensity));
    m.position.copy(pos);
    this.add(m, dur, (k, _dt, o) => {
      o.scale.setScalar(radius * (0.3 + 0.7 * Math.sqrt(k)));
      ((o as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = (1 - k) * (1 - k);
    });
  }

  beam(from: THREE.Vector3, to: THREE.Vector3, color: THREE.ColorRepresentation, width: number, dur: number, intensity = 4): THREE.Mesh {
    const m = new THREE.Mesh(cylGeo, glowMat(color, intensity));
    m.position.copy(from);
    m.lookAt(to);
    const len = from.distanceTo(to);
    m.scale.set(width, width, len);
    this.add(m, dur, (k, _dt, o) => {
      const w = width * (1 - k);
      o.scale.set(w, w, len);
    });
    return m;
  }

  /** Jagged electric arc between two points. */
  lightning(from: THREE.Vector3, to: THREE.Vector3, color: THREE.ColorRepresentation, dur = 0.25, width = 0.08): void {
    const pts: THREE.Vector3[] = [];
    const segs = Math.max(4, Math.round(from.distanceTo(to) / 1.2));
    const dir = to.clone().sub(from);
    const len = dir.length();
    for (let i = 0; i <= segs; i++) {
      const p = from.clone().addScaledVector(dir, i / segs);
      if (i > 0 && i < segs) {
        const j = len * 0.06;
        p.x += (Math.random() * 2 - 1) * j;
        p.y += (Math.random() * 2 - 1) * j;
        p.z += (Math.random() * 2 - 1) * j;
      }
      pts.push(p);
    }
    const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.1);
    const group = new THREE.Group();
    const core = new THREE.Mesh(new THREE.TubeGeometry(curve, segs * 3, width, 4), glowMat(0xffffff, 5));
    const halo = new THREE.Mesh(new THREE.TubeGeometry(curve, segs * 3, width * 3.5, 6), glowMat(color, 2.5, 0.6));
    group.add(core, halo);
    this.add(group, dur, (k) => {
      const flicker = Math.random() > 0.3 ? 1 : 0.2;
      (core.material as THREE.MeshBasicMaterial).opacity = (1 - k) * flicker;
      (halo.material as THREE.MeshBasicMaterial).opacity = 0.6 * (1 - k) * flicker;
    });
  }

  update(dt: number): void {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const f = this.list[i];
      f.t += dt;
      const k = Math.min(1, f.t / f.dur);
      f.update?.(k, dt, f.obj);
      if (f.t >= f.dur) {
        this.scene.remove(f.obj);
        disposeShared(f.obj);
        this.list.splice(i, 1);
      }
    }
    this.lights.update(dt);
  }
}

const sharedGeos = new Set<THREE.BufferGeometry>([ringGeo, sphereGeo, cylGeo]);

export function disposeShared(obj: THREE.Object3D): void {
  obj.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.geometry && !sharedGeos.has(m.geometry) && !m.geometry.userData['shared']) m.geometry.dispose();
    const mat = m.material as THREE.Material | THREE.Material[] | undefined;
    if (mat) {
      for (const mm of Array.isArray(mat) ? mat : [mat]) if (!mm.userData['shared']) mm.dispose();
    }
  });
}
