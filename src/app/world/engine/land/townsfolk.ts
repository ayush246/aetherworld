/**
 * The townsfolk of the cities between the realms. They walk the streets between the rings of
 * houses, stop to look about, and talk to whoever has stopped beside them. They go round what
 * stands in the street and round each other; how they are drawn is crowd.ts's business.
 */
import * as THREE from 'three';
import { bodySize, Crowd, type Pose } from '../people/crowd';
import { STRIDE } from '../people/proportions';
import { type Trade, TRADES } from '../people/townwear';
import type { Obstacles } from './obstacles';

/** Room one person takes up. */
export const GIRTH = 0.36;
/** A street is looked at every this many metres to see how far it can be walked. */
const PACE = 1.5;
/** How long one pose takes to become another. */
const EASE = 0.28;
/** Those farther off than this are not drawn. */
const SEEN = 190;

export interface Street {
  x: number;
  z: number;
  /** Radii of the streets, which run in rings. */
  rings: readonly number[];
  /** Whether there is dry ground to walk on. */
  dry: (x: number, z: number) => boolean;
  height: (x: number, z: number) => number;
  solids: Obstacles;
}

interface Walker {
  x: number;
  z: number;
  yaw: number;
  size: number;
  ring: number;
  /** Which side of the street they keep to. */
  lane: number;
  /** Where along the ring they are going (an angle), and which way round. */
  goal: number;
  way: 1 | -1;
  pace: number;
  side: number;
  /** Seconds left standing about; walking when 0 or less. */
  rest: number;
  stuck: number;
  friend: Walker | null;
  pose: Pose;
  before: Pose;
  clock: number;
  was: number;
  blend: number;
  crowd: number;
}

const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

export class Townsfolk {
  readonly walkers: Walker[] = [];
  private readonly crowds: (Crowd | null)[];

  /** `n` people, dressed in `colors`, as seen under `into`. `first` picks which trades this town has. */
  constructor(private readonly at: Street, n: number, colors: readonly THREE.Color[], private readonly first: number, private readonly rand: () => number, into: THREE.Object3D) {
    const kinds = Math.min(n > 30 ? 10 : 8, TRADES.length);
    for (let i = 0; i < n * 12 && this.walkers.length < n; i++) {
      const ring = Math.floor(rand() * at.rings.length);
      const a = rand() * Math.PI * 2;
      const r = at.rings[ring] + (rand() - 0.5) * 2.4;
      const [x, z] = [at.x + Math.cos(a) * r, at.z + Math.sin(a) * r];
      if (!this.free(x, z) || this.walkers.some((w) => Math.hypot(w.x - x, w.z - z) < 1)) continue;
      const w: Walker = {
        x, z, yaw: rand() * 6, size: 0.93 + rand() * 0.13, ring, lane: r - at.rings[ring], goal: a, way: rand() < 0.5 ? 1 : -1, pace: 1.05 + rand() * 0.55, side: 0,
        rest: rand() * 5, stuck: 0, friend: null, pose: 'Idle_B', before: 'Idle_B', clock: rand() * 9, was: 0, blend: 1, crowd: this.walkers.length % kinds,
      };
      this.walkers.push(w);
    }
    this.crowds = Array.from({ length: kinds }, (_, k) => {
      const t = this.trade(k);
      const dyes = this.walkers.filter((w) => w.crowd === k).map(() => colors[Math.floor(rand() * colors.length)].clone().offsetHSL((rand() - 0.5) * 0.06, 0, (rand() - 0.5) * 0.1));
      const c = Crowd.of(t.name, t.body, t.wears, dyes);
      if (c) into.add(c.mesh);
      return c;
    });
  }

  private trade(crowd: number): Trade {
    return TRADES[(this.first * 3 + crowd) % TRADES.length];
  }

  private free(x: number, z: number): boolean {
    return this.at.dry(x, z) && !this.at.solids.blocked(x, z, GIRTH);
  }

  /** Pick how far to go next, along the street as far as it can be walked. */
  private setOut(w: Walker): void {
    const { at, rand } = this;
    w.friend = null;
    w.lane = (rand() - 0.5) * 3;
    const r = at.rings[w.ring];
    const a = Math.atan2(w.z - at.z, w.x - at.x);
    for (const way of rand() < 0.7 ? [w.way, -w.way] : [-w.way, w.way]) {
      const want = 9 + rand() * 32;
      let far = 0;
      while (far < want && at.dry(at.x + Math.cos(a + (way * (far + PACE)) / r) * r, at.z + Math.sin(a + (way * (far + PACE)) / r) * r)) far += PACE;
      if (far < 4) continue;
      w.way = way as 1 | -1;
      w.goal = a + (way * far) / r;
      w.rest = 0;
      w.stuck = 0;
      return;
    }
    w.rest = 4;
  }

  /** Stand about, and talk if somebody else is standing near. */
  private stop(w: Walker): void {
    w.rest = 3 + this.rand() * 8;
    let near = 3.2;
    for (const o of this.walkers) {
      if (o === w || o.rest <= 0 || o.friend) continue;
      const d = Math.hypot(o.x - w.x, o.z - w.z);
      if (d < near) {
        near = d;
        w.friend = o;
      }
    }
    if (w.friend) {
      w.friend.friend = w;
      w.rest = w.friend.rest = 7 + this.rand() * 12;
    }
  }

  private turn(w: Walker, to: number, dt: number, rate: number): void {
    const d = Math.atan2(Math.sin(to - w.yaw), Math.cos(to - w.yaw));
    w.yaw += d * Math.min(1, dt * rate);
  }

  private act(w: Walker, dt: number): Pose {
    if (w.rest > 0) {
      w.rest -= dt;
      if (w.friend && w.friend.friend !== w) w.friend = null;
      if (w.rest <= 0) this.setOut(w);
      if (!w.friend) return 'Idle_B';
      this.turn(w, Math.atan2(w.friend.x - w.x, w.friend.z - w.z), dt, 4);
      // They take turns; now and then something is worth a cheer.
      const turn = Math.floor((w.clock + w.friend.clock) / 5);
      if ((turn % 2 === 0) !== w.x < w.friend.x) return 'Idle_B';
      return turn % 7 === 3 ? 'Cheer' : 'Interact';
    }
    const { at } = this;
    const a = Math.atan2(w.z - at.z, w.x - at.x);
    const r = at.rings[w.ring];
    const left = Math.atan2(Math.sin(w.goal - a), Math.cos(w.goal - a)) * w.way * r;
    if (left < 0.4 && left > -8) {
      this.stop(w);
      return 'Idle_B';
    }
    const ahead = a + (w.way * Math.min(2.6, Math.max(0.6, left))) / r;
    let [ux, uz] = [at.x + Math.cos(ahead) * (r + w.lane) - w.x, at.z + Math.sin(ahead) * (r + w.lane) - w.z];
    const l = Math.hypot(ux, uz) || 1;
    ux /= l;
    uz /= l;
    // Give way to whoever comes the other way, on the right.
    for (const o of this.walkers) {
      if (o === w) continue;
      const [dx, dz] = [o.x - w.x, o.z - w.z];
      const along = dx * ux + dz * uz;
      if (along <= 0 || along > 2.4) continue;
      const across = dx * -uz + dz * ux;
      if (Math.abs(across) > GIRTH * 2.4) continue;
      const lean = 0.75 * (1 - along / 3);
      const by = o.rest > 0 && across > 0 ? -1 : 1;
      ux += -uz * lean * by;
      uz += ux * lean * by;
      const m = Math.hypot(ux, uz);
      ux /= m;
      uz /= m;
      break;
    }
    const round = at.solids.steer(w.x, w.z, ux, uz, GIRTH, l + 2, w.side);
    w.side = round?.side ?? 0;
    if (round) [ux, uz] = [round.x, round.z];
    this.turn(w, Math.atan2(ux, uz), dt, 5);
    const [bx, bz] = [w.x, w.z];
    w.x += Math.sin(w.yaw) * w.pace * dt;
    w.z += Math.cos(w.yaw) * w.pace * dt;
    this.part(w);
    if (!at.dry(w.x, w.z)) [w.x, w.z] = [bx, bz];
    // Nobody marches on the spot for long.
    const went = Math.hypot(w.x - bx, w.z - bz);
    w.stuck = went < w.pace * dt * 0.35 ? w.stuck + dt : Math.max(0, w.stuck - dt);
    if (w.stuck > 1.2) {
      w.way = -w.way as 1 | -1;
      w.stuck = 0;
      this.stop(w);
    }
    return 'Walking_A';
  }

  /** Out of walls and out of each other. */
  private part(w: Walker): void {
    for (const o of this.walkers) {
      if (o === w) continue;
      const [dx, dz] = [w.x - o.x, w.z - o.z];
      const d = Math.hypot(dx, dz);
      const room = GIRTH * 2;
      if (d >= room || d < 1e-4) continue;
      w.x += (dx / d) * (room - d);
      w.z += (dz / d) * (room - d);
    }
    _p.set(w.x, 0, w.z);
    if (this.at.solids.pushOut(_p, GIRTH)) [w.x, w.z] = [_p.x, _p.z];
  }

  update(dt: number, eye: THREE.Vector3): void {
    const counts = this.crowds.map(() => 0);
    // A long frame is walked in short steps, so that nobody ends up behind a wall.
    const steps = Math.max(1, Math.ceil(dt / 0.05));
    for (const w of this.walkers) {
      let pose: Pose = w.pose;
      for (let k = 0; k < steps; k++) pose = this.act(w, dt / steps);
      const crowd = this.crowds[w.crowd];
      if (!crowd) continue;
      const rate = (p: Pose) => (p === 'Walking_A' ? w.pace / (2 * STRIDE * w.size) : 1);
      if (pose !== w.pose && w.blend >= 1) {
        w.was = crowd.row(w.pose, w.clock * rate(w.pose));
        w.before = w.pose;
        w.pose = pose;
        w.blend = 0;
      }
      w.clock += dt;
      w.blend = Math.min(1, w.blend + dt / EASE);
      const near = Math.hypot(w.x - eye.x, w.z - eye.z) < SEEN;
      _m.compose(_p.set(w.x, this.at.height(w.x, w.z) + 0.02, w.z), _q.setFromAxisAngle(UP, w.yaw), _s.set(...bodySize(near ? w.size : 0)));
      const now = crowd.row(w.pose, w.clock * rate(w.pose));
      if (w.pose === 'Walking_A' && this.trade(w.crowd).short) crowd.put(counts[w.crowd]++, _m, now, crowd.row('Idle', 0), 0.55 * w.blend);
      else crowd.put(counts[w.crowd]++, _m, now, w.was, w.blend);
    }
    this.crowds.forEach((c, k) => c?.done(counts[k]));
  }
}
