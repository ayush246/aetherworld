/**
 * Buildings that can be destroyed and rebuilt. Houses are drawn as instances inside shared
 * InstancedMeshes (see architecture.ts), so a building is a list of instance slots. Big
 * blasts wear buildings down; at zero they collapse into a heap of their own walls and
 * roof, the door is lost, and the ruin stays (across saves) until residents rebuild it.
 * Rebuilding runs the collapse backwards, piece by piece, as builders put in the work.
 */
import * as THREE from 'three';
import type { Home } from './architecture';

export const BUILDING_HP = 100;
/** Seconds of one builder's work to raise a ruin. Several builders share it. */
const WORK = 300;
/** Damaged (but standing) buildings knit back slowly. */
const MEND = 0.4;
const FALL_TIME = 1.5;

export interface PartRef {
  mesh: THREE.InstancedMesh;
  index: number;
}

interface Part extends PartRef {
  p0: THREE.Vector3;
  q0: THREE.Quaternion;
  s0: THREE.Vector3;
  p1: THREE.Vector3;
  q1: THREE.Quaternion;
  s1: THREE.Vector3;
}

export type BuildingState = 'standing' | 'falling' | 'ruin';

export class Building {
  hp = BUILDING_HP;
  state: BuildingState = 'standing';
  /** Rebuilding progress of a ruin, 0…1. */
  progress = 0;
  /** Seconds since it started to fall. */
  fallT = 0;
  /** Last sim time a builder worked here (so others join a site already in progress). */
  workedAt = -1;
  /** Pose blend: 0 standing, 1 a heap of rubble. */
  k = 0;

  constructor(
    readonly id: number,
    readonly pos: THREE.Vector3,
    readonly r: number,
    readonly parts: Part[],
    readonly home: Home | null,
  ) {}

  get ruined(): boolean {
    return this.state !== 'standing';
  }
}

const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _e = new THREE.Euler();

/** A small seeded random, so a ruin falls the same way after a reload. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Structures {
  readonly list: Building[] = [];
  private readonly dirty = new Set<THREE.InstancedMesh>();
  /** Called when a building comes down / is raised again (the sim writes the chronicle). */
  onCollapse: ((b: Building) => void) | null = null;
  onRebuilt: ((b: Building) => void) | null = null;

  /** Register a building made of instance slots, standing on the ground at `pos`. */
  add(pos: THREE.Vector3, r: number, refs: PartRef[], home: Home | null): Building {
    const id = this.list.length;
    const rnd = seeded(id * 7919 + Math.round(pos.x * 13 + pos.z * 7));
    const parts: Part[] = refs.map((ref) => {
      ref.mesh.getMatrixAt(ref.index, _m);
      const p0 = new THREE.Vector3();
      const q0 = new THREE.Quaternion();
      const s0 = new THREE.Vector3();
      _m.decompose(p0, q0, s0);
      // The heap: pieces drop to the ground, spread out a little, squash and tilt.
      const out = new THREE.Vector3(p0.x - pos.x, 0, p0.z - pos.z);
      const len = out.length();
      if (len > 1e-3) out.multiplyScalar(1 / len);
      else out.set(rnd() - 0.5, 0, rnd() - 0.5).normalize();
      const above = Math.max(0, p0.y - pos.y);
      const p1 = p0.clone().addScaledVector(out, 0.4 + rnd() * 0.9 + above * 0.12);
      p1.x += (rnd() - 0.5) * 0.8;
      p1.z += (rnd() - 0.5) * 0.8;
      p1.y = pos.y - 0.25 + above * 0.18;
      const q1 = q0.clone().premultiply(_q.setFromEuler(_e.set((rnd() - 0.5) * 0.9, (rnd() - 0.5) * 1.2, (rnd() - 0.5) * 0.9)));
      // Glowing windows go dark and vanish into the heap; everything else flattens.
      const glow = !ref.mesh.castShadow && !ref.mesh.userData['trim'];
      // Nothing in the heap stands taller than a low pile (chimneys topple too).
      const s1 = glow ? new THREE.Vector3(0.001, 0.001, 0.001) : s0.clone().multiply(_s.set(0.95, 0.3, 0.95));
      s1.y = Math.min(s1.y, 0.7);
      return { ...ref, p0, q0, s0, p1, q1, s1 };
    });
    const b = new Building(id, pos.clone(), r, parts, home);
    this.list.push(b);
    return b;
  }

  /** Wear down buildings around a blast. Returns how many came down. */
  damage(at: THREE.Vector3, radius: number, amount: number): number {
    let fell = 0;
    for (const b of this.list) {
      if (b.state !== 'standing') continue;
      const d = Math.hypot(b.pos.x - at.x, b.pos.z - at.z) - b.r;
      if (d > radius || Math.abs(b.pos.y - at.y) > 12) continue;
      b.hp -= amount * (d <= 0 ? 1 : 1 - (d / radius) * 0.6);
      if (b.hp <= 0) {
        this.collapse(b);
        fell++;
      }
    }
    return fell;
  }

  collapse(b: Building, instant = false): void {
    if (b.state !== 'standing') return;
    b.hp = 0;
    b.progress = 0;
    b.state = instant ? 'ruin' : 'falling';
    b.fallT = instant ? FALL_TIME : 0;
    if (b.home) b.home.ruined = true;
    if (instant) this.pose(b, 1);
    else this.onCollapse?.(b);
  }

  /** Ruins (and buildings still coming down) on this realm. */
  ruins(): Building[] {
    return this.list.filter((b) => b.ruined);
  }

  /** A builder works on a ruin for dt seconds. Returns true when it is standing again. */
  work(b: Building, dt: number, now: number): boolean {
    if (b.state !== 'ruin') return b.state === 'standing';
    b.workedAt = now;
    b.progress = Math.min(1, b.progress + dt / WORK);
    if (b.progress >= 1) {
      b.state = 'standing';
      b.hp = BUILDING_HP;
      b.progress = 0;
      if (b.home) b.home.ruined = false;
      this.pose(b, 0);
      this.onRebuilt?.(b);
      return true;
    }
    return false;
  }

  update(dt: number): void {
    for (const b of this.list) {
      if (b.state === 'standing') {
        if (b.hp < BUILDING_HP) b.hp = Math.min(BUILDING_HP, b.hp + MEND * dt);
        if (b.k !== 0) this.pose(b, 0);
      } else if (b.state === 'falling') {
        b.fallT += dt;
        const t = Math.min(1, b.fallT / FALL_TIME);
        // Accelerating, like a fall; the heap jolts as it hits the ground, then settles.
        const drop = Math.min(1, t / 0.78);
        this.pose(b, t < 0.78 ? drop * drop : 1 - Math.sin(((t - 0.78) / 0.22) * Math.PI) * 0.045);
        if (t >= 1) b.state = 'ruin';
      } else {
        // A ruin being raised reassembles in step with the work done.
        const target = 1 - b.progress * b.progress * (3 - 2 * b.progress);
        if (Math.abs(target - b.k) > 1e-4) this.pose(b, b.k + (target - b.k) * Math.min(1, dt * 3));
      }
    }
    for (const m of this.dirty) m.instanceMatrix.needsUpdate = true;
    this.dirty.clear();
  }

  private pose(b: Building, k: number): void {
    b.k = k;
    for (const p of b.parts) {
      _p.lerpVectors(p.p0, p.p1, k);
      _q.slerpQuaternions(p.q0, p.q1, k);
      _s.lerpVectors(p.s0, p.s1, k);
      p.mesh.setMatrixAt(p.index, _m.compose(_p, _q, _s));
      this.dirty.add(p.mesh);
    }
  }

  /** Ruins and their progress, for the save: [building id, progress]. */
  save(): [number, number][] {
    return this.list.filter((b) => b.ruined).map((b) => [b.id, Math.round(b.progress * 1000) / 1000]);
  }

  load(ruins: [number, number][]): void {
    for (const [id, progress] of ruins) {
      const b = this.list[id];
      if (!b) continue;
      this.collapse(b, true);
      b.progress = Math.max(0, Math.min(0.999, progress));
    }
  }
}
