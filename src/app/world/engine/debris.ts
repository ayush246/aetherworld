/**
 * Debris (Rapier physics). Big impacts (ultimates, explosions, shockwaves) near the camera
 * throw chunks of the ground that tumble, bounce off the terrain and nearby walls, settle
 * and fade. Rapier loads lazily on the first impact (it is WebAssembly); each burst builds
 * a small collision patch of the ground plus the nearby solids, removed once its chunks
 * are gone. At most MAX chunks exist at once; all draw in one instanced mesh.
 */
import * as THREE from 'three';
import type RAPIER_NS from '@dimforge/rapier3d-compat';
import type { Realm } from './realm';
import { surfaced } from './surfaces';

type Rapier = typeof RAPIER_NS;

const MAX = 140;
const LIFE = 8;
/** Physics runs at a fixed rate, whatever the frame rate. */
const STEP = 1 / 60;
/** Most steps to catch up in one frame. */
const CATCH_UP = 3;
/**
 * Collision groups (membership in the high half, what it meets in the low half). Chunks meet the
 * ground and walls of their own burst and nothing else: bursts on the same spot would otherwise
 * stack their ground, and heaps of chunks pressing on each other cost tens of milliseconds a frame.
 */
const CHUNK = 0x8000;
const groups = (is: number, meets: number) => ((is << 16) | meets) >>> 0;
const PATCH = 26;
const CELLS = 10;

interface Chunk {
  body: RAPIER_NS.RigidBody;
  slot: number;
  age: number;
  life: number;
  size: THREE.Vector3;
  burst: Burst;
  /** Falling speed on the last step, to notice when it lands. */
  fall: number;
}

interface Burst {
  colliders: RAPIER_NS.Collider[];
  bodies: RAPIER_NS.RigidBody[];
  alive: number;
}

const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _c = new THREE.Color();

export class Debris {
  private R: Rapier | null = null;
  private world: RAPIER_NS.World | null = null;
  private loading: Promise<void> | null = null;
  private failed = false;
  private readonly chunks: Chunk[] = [];
  private readonly free: number[] = [];
  private readonly mesh: THREE.InstancedMesh;
  private lastBurst = -1;
  private acc = 0;
  private bursts = 0;
  /** A chunk struck the ground hard (dust). */
  onLand: ((at: THREE.Vector3, size: number) => void) | null = null;

  constructor(scene: THREE.Scene) {
    const geo = new THREE.DodecahedronGeometry(1, 0);
    const mat = surfaced(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, flatShading: true }), 'rock', 0.35);
    this.mesh = new THREE.InstancedMesh(geo, mat, MAX);
    this.mesh.count = 0;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    // Every slot needs a colour before the first draw.
    for (let i = 0; i < MAX; i++) this.mesh.setColorAt(i, _c.set(0x888888));
    scene.add(this.mesh);
    for (let i = MAX - 1; i >= 0; i--) this.free.push(i);
  }

  /** Get the physics engine ready, so the first explosion doesn't have to wait for it. */
  prepare(): Promise<void> {
    return this.load();
  }

  private load(): Promise<void> {
    this.loading ??= import('@dimforge/rapier3d-compat')
      .then(async (mod) => {
        const R = (mod.default ?? mod) as Rapier;
        await R.init();
        this.R = R;
        const world = new R.World({ x: 0, y: -22, z: 0 });
        // The engine is only compiled as it is first used, so drop something once now.
        const floor = world.createCollider(R.ColliderDesc.trimesh(new Float32Array([-9, 0, -9, -9, 0, 9, 9, 0, 0]), new Uint32Array([0, 1, 2])));
        const post = world.createCollider(R.ColliderDesc.cylinder(4, 1).setTranslation(2, 0, 0));
        const body = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(0, 0.3, 0).setLinvel(4, 0, 0));
        world.createCollider(R.ColliderDesc.cuboid(0.2, 0.2, 0.2), body);
        for (let i = 0; i < 30; i++) world.step();
        world.removeRigidBody(body);
        world.removeCollider(floor, false);
        world.removeCollider(post, false);
        this.world = world;
      })
      .catch((err) => {
        this.failed = true;
        console.warn('[Aetherfall] Physics debris unavailable.', err);
      });
    return this.loading;
  }

  /**
   * Throw debris at `at` (strength 0…1) if it is close enough to the camera to matter. With
   * `rubble`, a building has come down: bigger pieces of that colour spill from all over it.
   */
  burst(realm: Realm, at: THREE.Vector3, strength: number, camera: THREE.Camera, now: number, rubble: { color: THREE.Color; r: number } | null = null): void {
    if (this.failed || at.distanceTo(camera.position) > 110) return;
    if (!rubble && now - this.lastBurst < 0.6) return;
    this.lastBurst = now;
    if (!this.world) {
      void this.load().then(() => this.spawn(realm, at.clone(), strength, rubble));
      return;
    }
    this.spawn(realm, at, strength, rubble);
  }

  private spawn(realm: Realm, at: THREE.Vector3, strength: number, rubble: { color: THREE.Color; r: number } | null): void {
    const R = this.R;
    const world = this.world;
    if (!R || !world) return;
    const n = Math.min(this.free.length, Math.round((6 + strength * 12) * (rubble ? 2.6 : 1)));
    if (n < 3) return;
    const burst: Burst = { colliders: [], bodies: [], alive: 0 };

    const place = 1 << (this.bursts++ % 15);
    const solid = groups(place, CHUNK);
    const loose = groups(CHUNK, place);

    // The ground under the burst: a small triangle mesh following the terrain.
    const verts = new Float32Array((CELLS + 1) * (CELLS + 1) * 3);
    let v = 0;
    for (let j = 0; j <= CELLS; j++) {
      for (let i = 0; i <= CELLS; i++) {
        const x = at.x + (i / CELLS - 0.5) * PATCH;
        const z = at.z + (j / CELLS - 0.5) * PATCH;
        verts[v++] = x;
        verts[v++] = realm.height(x, z);
        verts[v++] = z;
      }
    }
    const idx = new Uint32Array(CELLS * CELLS * 6);
    let k = 0;
    for (let j = 0; j < CELLS; j++) {
      for (let i = 0; i < CELLS; i++) {
        const a = j * (CELLS + 1) + i;
        const b = a + 1;
        const c = a + CELLS + 1;
        const d = c + 1;
        idx.set([a, c, b, b, c, d], k);
        k += 6;
      }
    }
    burst.colliders.push(world.createCollider(R.ColliderDesc.trimesh(verts, idx).setFriction(0.9).setRestitution(0.25).setCollisionGroups(solid)));
    // Walls, trees and rocks nearby, as upright cylinders.
    for (const o of realm.obstacles.near(at.x, at.z, PATCH * 0.6)) {
      // The fallen building's own footprint is where the rubble comes from.
      if (rubble && Math.hypot(o.x - at.x, o.z - at.z) < rubble.r) continue;
      const y = realm.height(o.x, o.z);
      burst.colliders.push(world.createCollider(R.ColliderDesc.cylinder(4, o.r).setTranslation(o.x, y + 4, o.z).setRestitution(0.3).setCollisionGroups(solid)));
    }

    // The realm's ground, lifted a little so chunks read against it.
    if (rubble) _c.copy(rubble.color);
    else _c.copy(realm.groundColor()).offsetHSL(0, 0, 0.12);
    const tint = _c.clone();
    for (let i = 0; i < n; i++) {
      const slot = this.free.pop()!;
      const big = (0.07 + Math.random() * (0.12 + strength * 0.14)) * (rubble ? 0.9 : 1);
      // Flattish, uneven lumps: they tumble end over end and then lie still. A house breaks into slabs and lengths of timber.
      const plank = rubble && i % 3 === 0;
      const size = rubble ? new THREE.Vector3(big * (plank ? 2.6 : 1.3), big * (plank ? 0.3 : 0.45), big * (plank ? 0.4 : 0.6 + Math.random() * 0.5)) : new THREE.Vector3(big * (0.8 + Math.random() * 0.5), big * (0.5 + Math.random() * 0.35), big * (0.8 + Math.random() * 0.4));
      const a = Math.random() * Math.PI * 2;
      const out = (3 + Math.random() * (5 + strength * 7)) * (rubble ? 0.45 : 1);
      const from = rubble ? rubble.r * Math.sqrt(Math.random()) : 0.8;
      const y = realm.height(at.x, at.z) + 0.4 + Math.random() * (rubble ? 2.6 : 0.6);
      const body = world.createRigidBody(
        R.RigidBodyDesc.dynamic()
          .setTranslation(at.x + Math.cos(a) * from, y, at.z + Math.sin(a) * from)
          .setLinvel(Math.cos(a) * out, (5 + Math.random() * (6 + strength * 8)) * (rubble ? 0.4 : 1), Math.sin(a) * out)
          .setAngvel({ x: (Math.random() - 0.5) * 14, y: (Math.random() - 0.5) * 14, z: (Math.random() - 0.5) * 14 })
          .setLinearDamping(0.15)
          .setAngularDamping(0.6)
          .setCanSleep(true),
      );
      world.createCollider(R.ColliderDesc.cuboid(size.x * 0.75, size.y * 0.75, size.z * 0.75).setDensity(2.2).setFriction(0.8).setRestitution(0.3).setCollisionGroups(loose), body);
      burst.bodies.push(body);
      burst.alive++;
      this.chunks.push({ body, slot, age: 0, life: LIFE * (0.7 + Math.random() * 0.5), size, burst, fall: 0 });
      // Chunks of the realm's own ground, lighter or darker at random.
      this.mesh.setColorAt(slot, _c.copy(tint).offsetHSL(0, 0, (Math.random() - 0.5) * 0.18));
    }
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  update(dt: number): void {
    const world = this.world;
    if (!world || !this.chunks.length) return;
    world.timestep = STEP;
    this.acc = Math.min(this.acc + dt, STEP * CATCH_UP);
    for (; this.acc >= STEP; this.acc -= STEP) world.step();
    let top = 0;
    for (let i = this.chunks.length - 1; i >= 0; i--) {
      const ch = this.chunks[i];
      ch.age += dt;
      if (ch.age >= ch.life) {
        this.remove(i);
        continue;
      }
      // Shrink away over the last second.
      const fade = Math.min(1, (ch.life - ch.age) / 1);
      const t = ch.body.translation();
      const r = ch.body.rotation();
      _p.set(t.x, t.y, t.z);
      const vy = ch.body.linvel().y;
      if (ch.fall < -5 && vy > ch.fall * 0.4) this.onLand?.(_p, ch.size.x);
      ch.fall = vy;
      _q.set(r.x, r.y, r.z, r.w);
      _s.copy(ch.size).multiplyScalar(fade);
      _m.compose(_p, _q, _s);
      this.mesh.setMatrixAt(ch.slot, _m);
      top = Math.max(top, ch.slot + 1);
    }
    this.mesh.count = this.chunks.length ? top : 0;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  private remove(i: number): void {
    const world = this.world!;
    const ch = this.chunks[i];
    this.chunks.splice(i, 1);
    world.removeRigidBody(ch.body);
    // Park the slot out of sight until it is reused.
    _m.makeScale(0, 0, 0);
    this.mesh.setMatrixAt(ch.slot, _m);
    this.free.push(ch.slot);
    if (--ch.burst.alive <= 0) for (const c of ch.burst.colliders) world.removeCollider(c, false);
  }

  dispose(): void {
    this.world?.free();
    this.world = null;
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}
