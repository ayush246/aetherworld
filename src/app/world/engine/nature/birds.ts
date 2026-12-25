/**
 * Birds (Yuka steering). Every realm keeps a flock that wheels over its castles and
 * villages: separation, alignment and cohesion hold the flock together, a little wander
 * keeps it loose, and a slowly orbiting "home" point pulls it around the settlement.
 * Every so often the flock moves on to another site. Only flocks near the camera are
 * simulated; all birds draw in three instanced meshes (bodies, left wings, right wings).
 */
import * as THREE from 'three';
import { AlignmentBehavior, CohesionBehavior, EntityManager, SeekBehavior, SeparationBehavior, Vector3 as YV3, Vehicle, WanderBehavior } from 'yuka';
import type { Realm } from '../land/realm';

const PER_FLOCK = 16;

interface Flock {
  realm: Realm;
  manager: EntityManager;
  birds: Vehicle[];
  phase: number[];
  glide: number[];
  home: YV3;
  /** Which site the flock circles, the orbit angle and radius. */
  site: number;
  angle: number;
  orbit: number;
  height: number;
  moveOnAt: number;
  first: number;
}

const _m = new THREE.Matrix4();
const _w = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();

export class Birds {
  private readonly flocks: Flock[] = [];
  private readonly body: THREE.InstancedMesh;
  private readonly left: THREE.InstancedMesh;
  private readonly right: THREE.InstancedMesh;

  constructor(scene: THREE.Scene, realms: readonly Realm[]) {
    const total = realms.length * PER_FLOCK;
    const bodyGeo = new THREE.OctahedronGeometry(1, 0).scale(0.11, 0.09, 0.42);
    const wingGeo = new THREE.BufferGeometry();
    wingGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.14, 0, 0, -0.16, 0.85, 0.02, -0.12], 3));
    wingGeo.computeVertexNormals();
    const wingGeoR = wingGeo.clone().scale(-1, 1, 1);
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, flatShading: true, side: THREE.DoubleSide });
    this.body = new THREE.InstancedMesh(bodyGeo, mat, total);
    this.left = new THREE.InstancedMesh(wingGeo, mat, total);
    this.right = new THREE.InstancedMesh(wingGeoR, mat, total);
    const c = new THREE.Color();
    let i = 0;
    for (const realm of realms) {
      const manager = new EntityManager();
      const flock: Flock = {
        realm,
        manager,
        birds: [],
        phase: [],
        glide: [],
        home: new YV3(),
        site: 0,
        angle: Math.random() * Math.PI * 2,
        orbit: 30,
        height: 22,
        moveOnAt: 0,
        first: i,
      };
      this.pickSite(flock, 0);
      this.placeHome(flock);
      // Birds are dark, with a hint of the realm's colour.
      c.set(0x1c1f26).lerp(new THREE.Color(realm.def.color), 0.28);
      for (let k = 0; k < PER_FLOCK; k++, i++) {
        const v = new Vehicle();
        v.maxSpeed = 7 + Math.random() * 2;
        v.maxForce = 9;
        v.mass = 1;
        v.boundingRadius = 0.6;
        v.neighborhoodRadius = 9;
        v.updateNeighborhood = true;
        v.position.set(flock.home.x + (Math.random() - 0.5) * 16, flock.home.y + (Math.random() - 0.5) * 6, flock.home.z + (Math.random() - 0.5) * 16);
        v.velocity.set(Math.random() - 0.5, 0, Math.random() - 0.5).normalize().multiplyScalar(5);
        const sep = new SeparationBehavior();
        sep.weight = 2.2;
        const ali = new AlignmentBehavior();
        ali.weight = 1;
        const coh = new CohesionBehavior();
        coh.weight = 0.9;
        const wander = new WanderBehavior(2, 4, 6);
        wander.weight = 0.5;
        const seek = new SeekBehavior(flock.home);
        seek.weight = 0.35;
        v.steering.add(sep);
        v.steering.add(ali);
        v.steering.add(coh);
        v.steering.add(wander);
        v.steering.add(seek);
        manager.add(v);
        flock.birds.push(v);
        flock.phase.push(Math.random() * Math.PI * 2);
        flock.glide.push(0);
        this.body.setColorAt(i, c);
        this.left.setColorAt(i, c);
        this.right.setColorAt(i, c);
      }
      this.flocks.push(flock);
    }
    for (const m of [this.body, this.left, this.right]) {
      m.frustumCulled = false; // birds roam between realms; per-instance bounds aren't worth it
      m.castShadow = false;
      m.receiveShadow = false;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      scene.add(m);
    }
    // One write so every bird is in place before the first update.
    for (const f of this.flocks) this.write(f, 0);
    this.flush();
  }

  private pickSite(f: Flock, time: number): void {
    const sites = f.realm.sites;
    f.site = sites.length ? Math.floor(Math.random() * sites.length) : -1;
    const s = f.site >= 0 ? sites[f.site] : null;
    f.orbit = s ? s.r * 1.6 + 10 : 35;
    f.height = 16 + Math.random() * 14;
    f.moveOnAt = time + 50 + Math.random() * 60;
  }

  private placeHome(f: Flock): void {
    const s = f.site >= 0 ? f.realm.sites[f.site] : null;
    const cx = s ? s.x : f.realm.center.x;
    const cz = s ? s.z : f.realm.center.z;
    const x = cx + Math.cos(f.angle) * f.orbit;
    const z = cz + Math.sin(f.angle) * f.orbit;
    const ground = f.realm.height(x, z);
    f.home.set(x, Math.max(ground, s ? s.y : f.realm.center.y) + f.height, z);
  }

  update(dt: number, time: number, camera: THREE.Camera): void {
    let any = false;
    for (const f of this.flocks) {
      // Only flocks somewhere near the camera fly; distant ones hold still (too small to see).
      const d = camera.position.distanceTo(f.realm.center);
      if (d > f.realm.walkRadius + 160) continue;
      any = true;
      if (time > f.moveOnAt) this.pickSite(f, time);
      f.angle += dt * (6 / Math.max(10, f.orbit));
      this.placeHome(f);
      f.manager.update(Math.min(dt, 0.05));
      // Keep clear of the ground and the realm's edge.
      for (const b of f.birds) {
        const ground = f.realm.height(b.position.x, b.position.z);
        if (b.position.y < ground + 5) {
          b.position.y = Math.max(b.position.y, ground + 1.5);
          b.velocity.y = Math.max(b.velocity.y, 2);
        }
      }
      this.write(f, dt);
    }
    if (any) this.flush();
  }

  private write(f: Flock, dt: number): void {
    for (let k = 0; k < f.birds.length; k++) {
      const b = f.birds[k];
      const i = f.first + k;
      // Flap harder when climbing, glide now and then.
      const climb = b.velocity.y;
      f.glide[k] -= dt;
      if (f.glide[k] < -4 && Math.random() < dt * 0.3) f.glide[k] = 1 + Math.random() * 2;
      const gliding = f.glide[k] > 0 && climb < 0.5;
      f.phase[k] += dt * (gliding ? 0 : 11 + Math.max(0, climb) * 3);
      const flap = gliding ? 0.12 : Math.sin(f.phase[k]) * 0.75 + 0.1;
      _p.set(b.position.x, b.position.y, b.position.z);
      _q.set(b.rotation.x, b.rotation.y, b.rotation.z, b.rotation.w);
      _s.setScalar(2.3);
      _m.compose(_p, _q, _s);
      this.body.setMatrixAt(i, _m);
      _w.makeRotationZ(flap);
      this.left.setMatrixAt(i, _w.premultiply(_m));
      _w.makeRotationZ(-flap);
      this.right.setMatrixAt(i, _w.premultiply(_m));
    }
  }

  private flush(): void {
    for (const m of [this.body, this.left, this.right]) {
      m.instanceMatrix.needsUpdate = true;
    }
  }

  dispose(): void {
    for (const m of [this.body, this.left, this.right]) {
      m.removeFromParent();
      m.geometry.dispose();
      m.dispose();
    }
    (this.body.material as THREE.Material).dispose();
  }
}
