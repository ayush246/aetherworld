/**
 * Wildlife: draws the animals of every realm's food web (ecology.ts) and gives them the realm to
 * live in: its terrain, its solid scenery, its people to keep clear of and its berry bushes, which
 * bears share with the tribe.
 *
 * Realms near the camera are simulated every frame; far ones in larger, rarer steps, since only
 * the outcome matters there. All animals of a species near the camera are three instanced draws.
 */
import * as THREE from 'three';
import type { Ctx } from './ctx';
import { Ecology, sizeOf, SPECIES, SPECIES_IDS, type Animal, type SpeciesId } from './ecology';
import type { Realm } from './realm';
import { PAINT_INSTANCED, shape, type Sculpt } from './shape';

/** How well each realm feeds its grazers. */
const FERTILITY: Record<string, number> = { nexus: 0.6, ember: 0.25, mind: 0.6, arcane: 1, forge: 0.35, umbra: 0.4, citadel: 0.7, mirage: 0.3, circuit: 0.45, shatter: 0.4, wild: 1 };
const FERTILE = 0.5;
/** Metres from the camera to a realm's edge within which its animals are drawn. */
const DRAWN = 210;
/** Seconds between steps of a realm nobody is looking at. */
const FAR_STEP = 0.4;

interface Anatomy {
  /** Body without legs or head, feet at y 0, facing +z. */
  body(s: Sculpt): void;
  /** The head about its joint. */
  head(s: Sculpt): void;
  neck: [number, number];
  leg(s: Sculpt): void;
  /** Hip x, height, and front and back z. */
  hips: [number, number, number, number];
  /** How far the head drops to graze, radians. */
  dip: number;
}

const FUR = { rabbit: 0x9a8468, deer: 0xa8703c, boar: 0x4a3a30, fox: 0xc8602a, wolf: 0x7a7d84, bear: 0x4e3424 };
const DARK = 0x1a1412;
const eyes = (s: Sculpt, x: number, y: number, z: number, r: number, c = DARK) => s.ball(r, c, [x, y, z], 1, 1, 6).ball(r, c, [-x, y, z], 1, 1, 6);

const ANATOMY: Record<SpeciesId, Anatomy> = {
  rabbit: {
    body: (s) => s.ball(0.17, FUR.rabbit, [0, 0.2, -0.05], [0.85, 0.95, 1.35]).ball(0.12, FUR.rabbit, [0, 0.22, 0.13], [0.8, 0.95, 1]).ball(0.06, 0xf0ece4, [0, 0.24, -0.29]),
    head: (s) => {
      s.ball(0.095, FUR.rabbit, [0, 0.03, 0.05], [0.85, 0.9, 1.15]).ball(0.02, 0xd89a90, [0, 0.02, 0.16], 1, 1, 5);
      for (const x of [-1, 1]) s.ball(0.034, FUR.rabbit, [x * 0.035, 0.19, -0.02], [0.8, 3.4, 0.5], 1, 6);
      eyes(s, 0.068, 0.055, 0.085, 0.016);
    },
    neck: [0.3, 0.2],
    leg: (s) => s.ball(0.045, FUR.rabbit, [0, -0.05, 0], [0.8, 1.5, 1]).ball(0.035, 0xc8b8a0, [0, -0.12, 0.03], [0.8, 0.5, 1.7]),
    hips: [0.075, 0.14, 0.12, -0.14],
    dip: 0.7,
  },
  deer: {
    body: (s) => {
      s.ball(0.3, FUR.deer, [0, 0.98, -0.28], [0.82, 0.95, 1.25]).ball(0.29, FUR.deer, [0, 1, 0.28], [0.8, 1, 1.1]).rod(0.23, 0.25, 0.6, FUR.deer, [0, 0.99, 0], [Math.PI / 2, 0, 0], 12);
      s.ball(0.2, 0xe6d8c0, [0, 0.82, 0], [0.8, 0.5, 2.3]).ball(0.09, 0xf4ece0, [0, 1.08, -0.65], [0.7, 1.4, 0.7]);
      s.rod(0.11, 0.17, 0.62, FUR.deer, [0, 1.32, 0.58], [0.55, 0, 0], 10);
      for (let i = 0; i < 7; i++) s.ball(0.03, 0xf0e2c8, [(i % 2 ? 1 : -1) * 0.2, 1.14 + (i % 3) * 0.03, -0.45 + i * 0.12], 1, 1, 5);
    },
    head: (s) => {
      s.ball(0.12, FUR.deer, [0, 0.05, 0.04], [0.85, 0.95, 1.1]).rod(0.05, 0.095, 0.24, FUR.deer, [0, 0, 0.2], [Math.PI / 2, 0, 0], 8).ball(0.04, DARK, [0, 0.01, 0.32], 1, 1, 6);
      for (const x of [-1, 1]) {
        s.ball(0.05, FUR.deer, [x * 0.16, 0.11, -0.03], [1.8, 0.8, 0.5], 1, 6);
        s.tube([[x * 0.05, 0.13, 0], [x * 0.17, 0.32, -0.08], [x * 0.24, 0.52, 0], [x * 0.2, 0.68, 0.1]], 0.018, 0x8a7250, 5);
        s.tube([[x * 0.17, 0.32, -0.08], [x * 0.2, 0.42, 0.07], [x * 0.18, 0.5, 0.14]], 0.014, 0x8a7250, 5);
        s.tube([[x * 0.24, 0.52, 0], [x * 0.33, 0.62, -0.03], [x * 0.36, 0.7, 0]], 0.012, 0x8a7250, 5);
      }
      eyes(s, 0.1, 0.08, 0.1, 0.02);
    },
    neck: [1.58, 0.74],
    leg: (s) => s.rod(0.075, 0.04, 0.46, FUR.deer, [0, -0.2, 0], [0, 0, 0], 7).rod(0.036, 0.028, 0.42, 0x8a5a30, [0, -0.6, 0], [0, 0, 0], 6).rod(0.03, 0.045, 0.08, DARK, [0, -0.82, 0.01], [0, 0, 0], 6),
    hips: [0.14, 0.86, 0.36, -0.42],
    dip: 1.25,
  },
  boar: {
    body: (s) => {
      s.ball(0.34, FUR.boar, [0, 0.62, 0.12], [0.8, 1, 1.15]).ball(0.29, FUR.boar, [0, 0.57, -0.3], [0.8, 0.95, 1.15]);
      for (let i = 0; i < 9; i++) s.rod(0, 0.035, 0.17, 0x2a201c, [0, 0.95 - Math.abs(i - 2) * 0.018, 0.4 - i * 0.1], [-0.5, 0, 0], 4);
      s.tube([[0, 0.66, -0.6], [0.03, 0.6, -0.72], [0, 0.5, -0.74]], 0.015, FUR.boar, 4);
    },
    head: (s) => {
      s.ball(0.2, FUR.boar, [0, 0, 0.08], [0.82, 0.95, 1.2]).rod(0.075, 0.13, 0.26, FUR.boar, [0, -0.05, 0.32], [Math.PI / 2, 0, 0], 9).rod(0.08, 0.08, 0.03, 0xb07a6a, [0, -0.05, 0.46], [Math.PI / 2, 0, 0], 9);
      for (const x of [-1, 1]) s.rod(0, 0.08, 0.16, FUR.boar, [x * 0.12, 0.19, 0], [-0.2, 0, x * -0.3], 5).rod(0, 0.022, 0.15, 0xf0e6cc, [x * 0.1, -0.02, 0.38], [0.3, 0, x * -0.5], 5);
      eyes(s, 0.13, 0.06, 0.2, 0.02);
    },
    neck: [0.62, 0.42],
    leg: (s) => s.rod(0.085, 0.045, 0.3, FUR.boar, [0, -0.13, 0], [0, 0, 0], 7).rod(0.04, 0.045, 0.14, DARK, [0, -0.33, 0.01], [0, 0, 0], 6),
    hips: [0.15, 0.4, 0.26, -0.36],
    dip: 0.55,
  },
  fox: {
    body: (s) => {
      s.ball(0.15, FUR.fox, [0, 0.4, 0.14], [0.8, 0.95, 1.3]).ball(0.14, FUR.fox, [0, 0.4, -0.14], [0.8, 0.95, 1.3]).ball(0.1, 0xf0e8dc, [0, 0.37, 0.26], [0.7, 0.9, 0.9]);
      s.ball(0.095, FUR.fox, [0, 0.41, -0.45], [0.85, 0.85, 2.3]).ball(0.06, 0xf4eee4, [0, 0.42, -0.69], [0.85, 0.85, 1.5]);
    },
    head: (s) => {
      s.ball(0.1, FUR.fox, [0, 0.02, 0.04], [1, 0.9, 1]).rod(0.018, 0.06, 0.17, 0xf0e2d4, [0, -0.02, 0.17], [Math.PI / 2, 0, 0], 7).ball(0.02, DARK, [0, -0.015, 0.26], 1, 1, 5);
      for (const x of [-1, 1]) s.rod(0, 0.045, 0.12, FUR.fox, [x * 0.06, 0.13, 0], [0, 0, x * -0.15], 4).rod(0, 0.022, 0.05, DARK, [x * 0.065, 0.17, 0], [0, 0, x * -0.15], 4);
      eyes(s, 0.05, 0.05, 0.12, 0.013, 0x3a2408);
    },
    neck: [0.5, 0.34],
    leg: (s) => s.rod(0.04, 0.022, 0.2, FUR.fox, [0, -0.08, 0], [0, 0, 0], 6).rod(0.022, 0.026, 0.15, DARK, [0, -0.24, 0.005], [0, 0, 0], 6),
    hips: [0.075, 0.32, 0.2, -0.22],
    dip: 0.6,
  },
  wolf: {
    body: (s) => {
      s.ball(0.24, FUR.wolf, [0, 0.72, 0.24], [0.78, 1, 1.2]).ball(0.19, FUR.wolf, [0, 0.72, -0.26], [0.8, 0.95, 1.4]).ball(0.2, 0x585b62, [0, 0.85, 0.18], [0.85, 0.6, 1.5]).ball(0.13, 0xc8c8c4, [0, 0.62, 0.36], [0.8, 1, 0.8]);
      s.tube([[0, 0.76, -0.5], [0, 0.66, -0.7], [0, 0.48, -0.82]], 0.07, FUR.wolf, 7);
    },
    head: (s) => {
      s.ball(0.15, FUR.wolf, [0, 0.03, 0.03], [0.9, 0.9, 1]).rod(0.045, 0.085, 0.22, 0xa6a6a4, [0, -0.01, 0.22], [Math.PI / 2, 0, 0], 8).ball(0.03, DARK, [0, 0.02, 0.33], 1, 1, 6);
      for (const x of [-1, 1]) s.rod(0, 0.055, 0.15, 0x585b62, [x * 0.085, 0.18, -0.02], [0, 0, x * -0.12], 4);
      eyes(s, 0.075, 0.07, 0.14, 0.018, 0xd8a020);
    },
    neck: [0.92, 0.5],
    leg: (s) => s.rod(0.075, 0.04, 0.36, FUR.wolf, [0, -0.15, 0], [0, 0, 0], 7).rod(0.036, 0.03, 0.27, 0x9a9a98, [0, -0.44, 0], [0, 0, 0], 6).ball(0.045, 0x9a9a98, [0, -0.58, 0.03], [0.9, 0.6, 1.3], 1, 6),
    hips: [0.12, 0.6, 0.32, -0.38],
    dip: 0.75,
  },
  bear: {
    body: (s) => {
      s.ball(0.5, FUR.bear, [0, 0.98, 0.32], [0.86, 1, 1.05]).ball(0.52, FUR.bear, [0, 0.94, -0.38], [0.9, 1, 1.1]).ball(0.33, FUR.bear, [0, 1.32, 0.34], [0.9, 0.7, 1]).ball(0.09, FUR.bear, [0, 1.05, -0.95]);
    },
    head: (s) => {
      s.ball(0.28, FUR.bear, [0, 0.03, 0.12], [0.95, 0.9, 1]).rod(0.1, 0.15, 0.22, 0x7a5a42, [0, -0.04, 0.42], [Math.PI / 2, 0, 0], 9).ball(0.05, DARK, [0, 0.02, 0.54], [1.2, 0.8, 0.8], 1, 6);
      for (const x of [-1, 1]) s.ball(0.085, FUR.bear, [x * 0.2, 0.25, 0.05], [1, 1, 0.6], 1, 7);
      eyes(s, 0.12, 0.09, 0.34, 0.024);
    },
    neck: [1.1, 0.74],
    leg: (s) => s.rod(0.19, 0.13, 0.5, FUR.bear, [0, -0.22, 0], [0, 0, 0], 9).ball(0.15, 0x3a261a, [0, -0.52, 0.05], [0.95, 0.55, 1.35], 1, 8),
    hips: [0.27, 0.6, 0.42, -0.55],
    dip: 0.6,
  },
};

interface Herd {
  realm: Realm;
  eco: Ecology;
  owed: number;
  near: boolean;
}

interface Layer {
  body: THREE.InstancedMesh;
  head: THREE.InstancedMesh;
  legs: THREE.InstancedMesh;
  n: number;
}

const ROOM = 128;
const _a = new THREE.Matrix4();
const _b = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();

export type WildSave = Record<string, Partial<Record<SpeciesId, number>>>;

export class Wildlife {
  private readonly herds: Herd[] = [];
  private readonly layers = new Map<SpeciesId, Layer>();
  private readonly pace = new WeakMap<Animal, { at: number; head: number }>();
  private quietUntil = 0;
  readonly kills = { total: 0 };

  constructor(private readonly ctx: Ctx, save?: WildSave) {
    for (const realm of ctx.sim.realms) this.herds.push({ realm, eco: this.settle(realm, save?.[realm.def.id]), owed: Math.random() * FAR_STEP, near: false });
    for (const id of SPECIES_IDS) {
      const k = ANATOMY[id];
      const mk = (part: string, make: (s: Sculpt) => void, n: number) => {
        const m = new THREE.InstancedMesh(shape(`wild-${id}-${part}`, make), PAINT_INSTANCED, n);
        m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        m.count = 0;
        m.frustumCulled = false;
        m.castShadow = m.receiveShadow = true;
        ctx.scene.add(m);
        return m;
      };
      this.layers.set(id, { body: mk('body', k.body, ROOM), head: mk('head', k.head, ROOM), legs: mk('leg', k.leg, ROOM * 4), n: 0 });
    }
  }

  private settle(realm: Realm, counts?: Partial<Record<SpeciesId, number>>): Ecology {
    const { sim } = this.ctx;
    const probe = new THREE.Vector3();
    const bushes = () => sim.society.nodesIn(realm);
    return new Ecology({
      x: realm.center.x,
      z: realm.center.z,
      radius: realm.walkRadius - 4,
      fertility: FERTILITY[realm.def.id] ?? FERTILE,
      pushOut: (p, r) => {
        probe.set(p.x, 0, p.z);
        if (realm.obstacles.pushOut(probe, r)) {
          p.x = probe.x;
          p.z = probe.z;
        }
      },
      berries: (x, z, reach, n) => {
        for (const b of bushes()) if (b.kind === 'food' && Math.hypot(b.pos.x - x, b.pos.z - z) < reach) return b.take(n);
        return 0;
      },
      bush: (x, z, range) => {
        let best: { x: number; z: number } | null = null;
        let bd = range;
        for (const b of bushes()) {
          if (b.kind !== 'food' || b.amount < 3) continue;
          const d = Math.hypot(b.pos.x - x, b.pos.z - z);
          if (d < bd) {
            bd = d;
            best = b.pos;
          }
        }
        return best;
      },
      person: (x, z, range) => {
        for (const p of sim.people) {
          if (p.realm === realm && p.alive && !p.hidden && Math.abs(p.pos.x - x) < range && Math.abs(p.pos.z - z) < range) return p.pos;
        }
        return null;
      },
    }, Math.random, counts);
  }

  of(realm: Realm): Ecology {
    return this.herds.find((h) => h.realm === realm)!.eco;
  }

  /** Somewhere in the realm to see a species: the first one, or null. */
  find(realm: Realm, id?: SpeciesId): THREE.Vector3 | null {
    const list = this.of(realm).animals;
    const a = (id && list.find((q) => q.sp.id === id)) || list.find((q) => q.state === 'hunt') || list.find((q) => q.sp.id === 'deer') || list[0];
    return a ? new THREE.Vector3(a.x, realm.height(a.x, a.z), a.z) : null;
  }

  update(dt: number): void {
    const cam = this.ctx.camera.position;
    for (const h of this.herds) {
      const d = h.realm.center.distanceTo(cam) - h.realm.radius;
      h.near = d < DRAWN;
      if (h.near) {
        h.eco.update(dt + h.owed);
        h.owed = 0;
      } else {
        h.owed += dt;
        if (h.owed < FAR_STEP) continue;
        // In a few parts, so nobody leaps across the realm in one go.
        const parts = Math.ceil(h.owed / 0.2);
        for (let i = 0; i < parts; i++) h.eco.update(h.owed / parts);
        h.owed = 0;
      }
      if (h.eco.news.length) this.tell(h);
    }
  }

  private tell(h: Herd): void {
    const { sim } = this.ctx;
    for (const n of h.eco.news) {
      if (n.kind === 'kill') {
        this.kills.total++;
        if (h.near) {
          _p.set(n.x, h.realm.height(n.x, n.z) + 0.4, n.z);
          this.ctx.smoke.emit({ pos: _p, count: 8, speed: 1.6, spread: 0.5, color: h.realm.groundColor(), size: 0.3, sizeEnd: 1.1, life: 0.8, drag: 2 });
        }
      }
      // Nature makes the news now and then, not every rabbit.
      const big = n.kind === 'gone' || n.kind === 'returned' || (n.kind === 'kill' && n.prey.meat >= 1.5);
      if (!big || sim.time < this.quietUntil) continue;
      this.quietUntil = sim.time + (n.kind === 'kill' ? 100 : 45);
      const where = h.realm.def.name;
      const text = n.kind === 'kill' ? `A ${n.hunter.name.toLowerCase()} brought down a ${n.prey.name.toLowerCase()} in ${where}`
        : n.kind === 'gone' ? `The last ${n.species.plural} of ${where} are gone`
        : n.kind === 'returned' ? `${n.species.name === 'Deer' || n.species.name === 'Boar' ? n.species.name : n.species.plural[0].toUpperCase() + n.species.plural.slice(1)} have come back to ${where}`
        : '';
      sim.event('wild', text, '#c8b070', h.realm);
      if (n.kind === 'kill') sim.ping(new THREE.Vector3(n.x, h.realm.height(n.x, n.z) + 0.6, n.z), 2.5, null, h.realm);
    }
    h.eco.news.length = 0;
  }

  /** Pose everything near the camera. `dt` is 0 while time stands still. */
  draw(dt: number): void {
    const cam = this.ctx.camera.position;
    for (const l of this.layers.values()) l.n = 0;
    for (const h of this.herds) {
      if (!h.near || !this.ctx.frustum.intersectsSphere(h.realm.bounds)) continue;
      for (const a of h.eco.animals) if ((a.x - cam.x) ** 2 + (a.z - cam.z) ** 2 < 260 * 260) this.pose(h, a, dt);
      for (const c of h.eco.carcasses) {
        const l = this.layers.get(c.sp.id)!;
        if (l.n >= ROOM) continue;
        const k = ANATOMY[c.sp.id];
        const size = c.size * (0.55 + 0.45 * Math.min(1, c.meat / (c.sp.meat * c.size)));
        // On its side, and sinking as it is eaten.
        _a.compose(_p.set(c.x, h.realm.height(c.x, c.z) + 0.1, c.z), _q.setFromEuler(_e.set(0, c.yaw, Math.PI / 2, 'YXZ')), _s.setScalar(size));
        _a.multiply(_b.makeTranslation(0, -k.hips[1], 0));
        this.write(l, k, 0.5, 0, 0.35);
      }
    }
    for (const l of this.layers.values()) {
      l.body.count = l.head.count = l.n;
      l.legs.count = l.n * 4;
      if (!l.n) continue;
      for (const m of [l.body, l.head, l.legs]) m.instanceMatrix.needsUpdate = true;
    }
  }

  private pose(h: Herd, a: Animal, dt: number): void {
    const l = this.layers.get(a.sp.id)!;
    if (l.n >= ROOM) return;
    const k = ANATOMY[a.sp.id];
    const size = sizeOf(a);
    let g = this.pace.get(a);
    if (!g) this.pace.set(a, (g = { at: a.id, head: 0 }));
    const running = a.speed > a.sp.walk * 1.5;
    // Stride in proportion to leg length.
    g.at += (dt * a.speed * (running ? 1.5 : 2.6)) / Math.max(0.3, k.hips[1]) ** 0.7;
    const down = a.state === 'graze' || a.state === 'eat' ? k.dip : a.state === 'hunt' ? 0.22 : a.state === 'rest' ? 0.12 + Math.sin(this.ctx.time * 0.5 + a.id) * 0.12 : 0;
    g.head += (down - g.head) * Math.min(1, dt * 5);
    const ground = h.realm.height(a.x, a.z);
    const hop = a.speed > 0 ? Math.abs(Math.sin(g.at)) * (a.sp.id === 'rabbit' ? 0.2 : running ? 0.12 * k.hips[1] : 0) : 0;
    const pitch = running ? Math.sin(g.at) * 0.12 : 0;
    _a.compose(_p.set(a.x, ground + hop * size, a.z), _q.setFromEuler(_e.set(pitch, a.yaw, 0, 'YXZ')), _s.setScalar(size));
    const nibble = down > 0.4 ? Math.sin(this.ctx.time * 7 + a.id) * 0.07 : 0;
    this.write(l, k, g.head + nibble, a.speed > 0 ? g.at : 0, a.speed > 0 ? (running ? 0.85 : 0.42) : 0, running);
  }

  /** One animal with its root at `_a`. */
  private write(l: Layer, k: Anatomy, head: number, at: number, swing: number, gallop = false): void {
    const i = l.n++;
    l.body.setMatrixAt(i, _a);
    l.head.setMatrixAt(i, _b.makeRotationX(head).setPosition(0, k.neck[0], k.neck[1]).premultiply(_a));
    for (let j = 0; j < 4; j++) {
      const front = j < 2;
      const left = j % 2 === 0;
      // Walk: diagonal pairs. Gallop: front and back pairs.
      const phase = gallop ? (front ? 0 : 2.4) + (left ? 0 : 0.35) : front === left ? 0 : Math.PI;
      l.legs.setMatrixAt(i * 4 + j, _b.makeRotationX(Math.sin(at + phase) * swing).setPosition((left ? 1 : -1) * k.hips[0], k.hips[1], front ? k.hips[2] : k.hips[3]).premultiply(_a));
    }
  }

  // ------------------------------------------------------------------ the record

  save(): WildSave {
    return Object.fromEntries(this.herds.map((h) => [h.realm.def.id, h.eco.counts()]));
  }

  view(): { realm: string; realmId: string; color: string; pasture: number; counts: { id: SpeciesId; name: string; n: number }[] }[] {
    return this.herds.map((h) => {
      const c = h.eco.counts();
      return { realm: h.realm.def.name, realmId: h.realm.def.id, color: h.realm.def.css, pasture: h.eco.pasture, counts: SPECIES_IDS.map((id) => ({ id, name: c[id] === 1 ? SPECIES[id].name.toLowerCase() : SPECIES[id].plural, n: c[id] })) };
    });
  }

  dispose(): void {
    for (const l of this.layers.values()) for (const m of [l.body, l.head, l.legs]) m.removeFromParent();
  }
}
