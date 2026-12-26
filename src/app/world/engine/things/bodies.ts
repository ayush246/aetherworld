/**
 * Loose things as rigid bodies (Rapier): near the camera they roll, tumble, stack, knock each other
 * over and bounce off walls. The ground is laid under them tile by tile as they go, with whatever
 * is solid on it. Things that nobody could see fall the simple way (things.ts), as does everything
 * until the engine has loaded.
 */
import * as THREE from 'three';
import type RAPIER_NS from '@dimforge/rapier3d-compat';
import type { Actor } from '../actor';
import { loadRapier, type Rapier } from '../drawing/rapier';
import { type Kind, MATTER } from './matter';
import type { Obstacles } from '../land/obstacles';
import type { Thing } from './things';

const STEP = 1 / 60;
/** Most steps to catch up at once. */
const CATCH_UP = 4;
/** Metres along a tile of ground, and its cells: small enough for the steps of a theatre. */
const TILE = 8;
const CELLS = 14;
/** Seconds a tile is kept once nothing moves on it. */
const KEEP = 12;
/** A thing still rolling after this long is slowed down, or the valleys would fill with barrels. */
const WEARY = 5;

export interface Surroundings {
  /** What there is to stand on. */
  height(x: number, z: number): number;
  /** What is solid there, if anything is. */
  solids(x: number, z: number): Obstacles | null;
}

interface Body {
  body: RAPIER_NS.RigidBody;
  still: boolean;
  /** Seconds since it was set going. */
  going: number;
  weary: boolean;
  /** Speed at the last step, to notice when it hits something. */
  vx: number;
  vy: number;
  vz: number;
}

interface Tile {
  colliders: RAPIER_NS.Collider[];
  used: number;
}

const _q = new THREE.Quaternion();
const _up = new THREE.Vector3(0, 1, 0);

export class Bodies {
  private R: Rapier | null = null;
  private world: RAPIER_NS.World | null = null;
  private readonly bodies = new Map<Thing, Body>();
  private readonly tiles = new Map<string, Tile>();
  private acc = 0;
  private now = 0;
  /** Something hit something, this hard (metres per second lost at once). */
  onKnock: ((t: Thing, hard: number) => void) | null = null;

  constructor(private readonly around: Surroundings, private readonly gravity: number) {}

  async prepare(): Promise<void> {
    if (this.world) return;
    try {
      const R = await loadRapier();
      this.R = R;
      this.world = new R.World({ x: 0, y: -this.gravity, z: 0 });
      this.world.timestep = STEP;
    } catch (err) {
      console.warn('[Aetherfall] Things fall the simple way: no physics engine.', err);
    }
  }

  get ready(): boolean {
    return this.world !== null;
  }

  get count(): { bodies: number; awake: number; tiles: number } {
    let awake = 0;
    for (const b of this.bodies.values()) if (!b.still && !b.body.isSleeping()) awake++;
    return { bodies: this.bodies.size, awake, tiles: this.tiles.size };
  }

  has(t: Thing): boolean {
    return this.bodies.has(t);
  }

  /** Take a thing in, as it is and as it moves. `still`: others may lean on it, but it stays put. */
  take(t: Thing, still = false): void {
    const { R, world } = this;
    const had = this.bodies.get(t);
    if (!R || !world) return;
    if (had) {
      if (had.still === still) return;
      this.forget(t);
    }
    const m = MATTER[t.kind];
    const q = t.rot ?? _q.setFromAxisAngle(_up, t.yaw);
    const desc = (still ? R.RigidBodyDesc.fixed() : R.RigidBodyDesc.dynamic())
      .setTranslation(t.pos.x, t.pos.y + m.h / 2, t.pos.z)
      .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w });
    if (!still) {
      desc.setLinvel(t.vel.x, t.vel.y, t.vel.z).setLinearDamping(0.05).setAngularDamping(0.5).setCcdEnabled(true).setSleeping(t.resting);
      // What is thrown turns over in the air.
      const v = Math.hypot(t.vel.x, t.vel.z);
      if (v > 1) desc.setAngvel({ x: t.vel.z * 0.8, y: (t.id % 5) - 2, z: -t.vel.x * 0.8 });
    }
    const body = world.createRigidBody(desc);
    world.createCollider(shape(R, t.kind).setMass(m.mass).setFriction(0.8).setRestitution(t.kind === 'drum' ? 0.45 : 0.22), body);
    this.bodies.set(t, { body, still, going: 0, weary: false, vx: t.vel.x, vy: t.vel.y, vz: t.vel.z });
  }

  forget(t: Thing): void {
    const b = this.bodies.get(t);
    if (!b) return;
    this.bodies.delete(t);
    // Whatever leaned on it finds its feet again.
    for (const [o, x] of this.bodies) if (!x.still && o.pos.distanceToSquared(t.pos) < 2.25) x.body.wakeUp();
    this.world!.removeRigidBody(b.body);
  }

  /** Somebody walks into what lies in their way: light things are kicked along, heavy ones shift. */
  shove(actors: readonly Actor[], eye: THREE.Vector3, dt: number): void {
    for (const a of actors) {
      if (!a.alive || a.hidden || a.perched || a.pos.distanceToSquared(eye) > 3600) continue;
      for (const [t, b] of this.bodies) {
        if (b.still || t.fire > 0) continue;
        const dx = t.pos.x - a.pos.x;
        const dz = t.pos.z - a.pos.z;
        const m = MATTER[t.kind];
        const reach = a.radius * 0.8 + m.r * 0.6;
        const d2 = dx * dx + dz * dz;
        if (d2 > reach * reach || Math.abs(t.pos.y - a.pos.y) > 0.8) continue;
        const d = Math.sqrt(d2) || 0.01;
        const push = Math.min(2.2, 26 / (6 + m.mass)) * Math.min(1, dt * 12);
        const v = b.body.linvel();
        if (v.x * v.x + v.z * v.z > 6) continue;
        b.body.setLinvel({ x: v.x + (dx / d) * push, y: v.y + push * 0.2, z: v.z + (dz / d) * push }, true);
        b.going = Math.min(b.going, WEARY - 2);
      }
    }
  }

  /** Move everything on, and write down where it has got to. */
  update(dt: number): void {
    const { world } = this;
    if (!world || !this.bodies.size) return;
    this.now += dt;
    this.acc = Math.min(this.acc + dt, STEP * CATCH_UP);
    if (this.acc < STEP) return;
    const awake: [Thing, Body][] = [];
    for (const e of this.bodies) {
      const b = e[1];
      if (b.still) continue;
      if (!e[0].resting && b.body.isSleeping() && b.going < 0.1) b.body.wakeUp();
      if (b.body.isSleeping()) {
        e[0].resting = true;
        continue;
      }
      awake.push(e);
    }
    if (!awake.length) {
      this.acc = 0;
      this.clear();
      return;
    }
    for (const [t] of awake) this.lay(t.pos.x, t.pos.z);
    for (; this.acc >= STEP; this.acc -= STEP) {
      world.step();
      for (const [t, b] of awake) {
        // (A bucket that has broken is gone by now.)
        if (this.bodies.get(t) !== b) continue;
        const v = b.body.linvel();
        const hard = Math.hypot(v.x - b.vx, v.y - b.vy, v.z - b.vz);
        b.vx = v.x;
        b.vy = v.y;
        b.vz = v.z;
        b.going += STEP;
        if (hard > 1.8) this.onKnock?.(t, hard);
      }
    }
    for (const [t, b] of awake) {
      if (this.bodies.get(t) !== b) continue;
      const p = b.body.translation();
      const r = b.body.rotation();
      const { h } = MATTER[t.kind];
      const floor = this.around.height(p.x, p.z);
      if (p.y < floor - 0.4) {
        // Through the ground, somehow: back up with it.
        b.body.setTranslation({ x: p.x, y: floor + h / 2 + 0.05, z: p.z }, true);
        b.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
        p.y = floor + h / 2 + 0.05;
      }
      t.pos.set(p.x, p.y - h / 2, p.z);
      t.vel.set(b.vx, b.vy, b.vz);
      (t.rot ??= new THREE.Quaternion()).set(r.x, r.y, r.z, r.w);
      if (!b.weary && b.going > WEARY) {
        b.weary = true;
        b.body.setAngularDamping(5);
        b.body.setLinearDamping(1.5);
      }
      if (b.going > WEARY * 2 && t.vel.lengthSq() < 0.09) b.body.sleep();
      t.resting = b.body.isSleeping();
      if (t.resting) {
        t.vel.set(0, 0, 0);
        b.going = 0;
        b.weary = false;
        b.body.setAngularDamping(0.5);
        b.body.setLinearDamping(0.05);
      }
    }
    this.clear();
  }

  /** See to it that there is ground under a point, and round it. */
  private lay(x: number, z: number): void {
    const edge = 1.2;
    for (const i of new Set([Math.floor((x - edge) / TILE), Math.floor((x + edge) / TILE)])) {
      for (const j of new Set([Math.floor((z - edge) / TILE), Math.floor((z + edge) / TILE)])) {
        const key = `${i},${j}`;
        const had = this.tiles.get(key);
        if (had) had.used = this.now;
        else this.tiles.set(key, { colliders: this.ground(i * TILE, j * TILE), used: this.now });
      }
    }
  }

  private ground(x0: number, z0: number): RAPIER_NS.Collider[] {
    const R = this.R!;
    const world = this.world!;
    const { around } = this;
    const n = CELLS + 1;
    const verts = new Float32Array(n * n * 3);
    for (let j = 0, v = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const x = x0 + (i / CELLS) * TILE;
        const z = z0 + (j / CELLS) * TILE;
        verts[v++] = x;
        verts[v++] = around.height(x, z);
        verts[v++] = z;
      }
    }
    const idx = new Uint32Array(CELLS * CELLS * 6);
    for (let j = 0, k = 0; j < CELLS; j++) {
      for (let i = 0; i < CELLS; i++, k += 6) {
        const a = j * n + i;
        idx.set([a, a + n, a + 1, a + 1, a + n, a + n + 1], k);
      }
    }
    const out = [world.createCollider(R.ColliderDesc.trimesh(verts, idx, R.TriMeshFlags.FIX_INTERNAL_EDGES).setFriction(0.9))];
    const [cx, cz] = [x0 + TILE / 2, z0 + TILE / 2];
    for (const s of around.solids(cx, cz)?.near(cx, cz, TILE / 2) ?? []) {
      // (Only what reaches into this tile.)
      const dx = Math.max(0, Math.abs(s.x - cx) - TILE / 2);
      const dz = Math.max(0, Math.abs(s.z - cz) - TILE / 2);
      if (dx * dx + dz * dz > s.r * s.r) continue;
      out.push(world.createCollider(R.ColliderDesc.cylinder(4, s.r).setTranslation(s.x, around.height(s.x, s.z) + 3, s.z).setFriction(0.5).setRestitution(0.3)));
    }
    return out;
  }

  /** Take up ground that nothing has moved on for a while. */
  private clear(): void {
    for (const [key, t] of this.tiles) {
      if (this.now - t.used < KEEP) continue;
      for (const c of t.colliders) this.world!.removeCollider(c, false);
      this.tiles.delete(key);
    }
  }

  /** The ground or the buildings have changed: lay it afresh. */
  relay(): void {
    for (const t of this.tiles.values()) for (const c of t.colliders) this.world!.removeCollider(c, false);
    this.tiles.clear();
  }

  dispose(): void {
    this.world?.free();
    this.world = null;
    this.bodies.clear();
    this.tiles.clear();
  }
}

/** The collision shape of each kind, centred on half its height. */
function shape(R: Rapier, kind: Kind): RAPIER_NS.ColliderDesc {
  const { h } = MATTER[kind];
  /** Half height and radius of an upright cylinder whose foot is at the thing's own. */
  const drum = (half: number, r: number) => R.ColliderDesc.cylinder(half, r).setTranslation(0, half - h / 2, 0);
  switch (kind) {
    case 'log': return R.ColliderDesc.cylinder(0.55, 0.175).setRotation({ x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 });
    case 'stone': return lump(R, 0.35, 0.23, 0.31, 0.22 - h / 2);
    case 'basket': return drum(0.14, 0.28);
    case 'gem': return lump(R, 0.135, 0.175, 0.135, 0.18 - h / 2);
    case 'torch': return drum(0.34, 0.05);
    case 'bucket': return drum(0.18, 0.23);
    case 'seed': return R.ColliderDesc.ball(0.135).setTranslation(0, 0.13 - h / 2, 0);
    case 'keg': return drum(0.36, 0.295);
    case 'drum': return drum(0.225, 0.3);
    case 'bush': return drum(0.35, 0.45);
  }
}

/** A faceted lump: it comes to rest on one of its sides. */
function lump(R: Rapier, x: number, y: number, z: number, up: number): RAPIER_NS.ColliderDesc {
  const g = new THREE.IcosahedronGeometry(1, 0).scale(x, y, z).translate(0, up, 0);
  return R.ColliderDesc.convexHull(new Float32Array(g.attributes['position'].array))!;
}
