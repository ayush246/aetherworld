/**
 * Wildlife: draws the animals of every realm's food web (ecology.ts) and gives them the realm to
 * live in: its terrain, its solid scenery, its people to keep clear of and its berry bushes, which
 * bears share with the tribe.
 *
 * Realms near the camera are simulated every frame; far ones in larger, rarer steps, since only
 * the outcome matters there. All animals of a species near the camera are one draw (creatures.ts).
 */
import * as THREE from 'three';
import { creature, Herd as Drove, strideRate, type Pose } from './creatures';
import type { Ctx } from '../ctx';
import { Ecology, faunaOf, sizeOf, SPECIES, SPECIES_IDS, type Animal, type SpeciesId } from './ecology';
import type { Realm } from '../land/realm';

/** How well each realm feeds its grazers. */
const FERTILITY: Record<string, number> = { nexus: 0.6, ember: 0.25, mind: 0.6, arcane: 1, forge: 0.35, umbra: 0.4, citadel: 0.7, mirage: 0.3, circuit: 0.45, shatter: 0.4, wild: 1, abyss: 0.85, aerie: 0.75, under: 0.65 };
const FERTILE = 0.5;
/** Metres from the camera to a realm's edge within which its animals are drawn. */
const DRAWN = 210;
/** Seconds between steps of a realm nobody is looking at. */
const FAR_STEP = 0.4;

interface Herd {
  realm: Realm;
  eco: Ecology;
  owed: number;
  near: boolean;
}

/** Animals of one kind drawn at once. */
const ROOM = 128;
const DEAD: Pose = { phase: 0, swing: 0, gallop: 0, head: 0.35, turn: 0, lie: 0.3, seed: 0, gaze: 0 };
/** An animal's pose, with the direction and slope it is easing toward. */
type Gait = Pose & { yaw: number; tilt: number; up: number };
const _a = new THREE.Matrix4();
const _b = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();

export type WildSave = Record<string, Partial<Record<SpeciesId, number>>>;

export class Wildlife {
  private readonly herds: Herd[] = [];
  private readonly layers = new Map<SpeciesId, Drove>();
  private readonly gaits = new WeakMap<Animal, Gait>();
  private quietUntil = 0;
  readonly kills = { total: 0 };

  constructor(private readonly ctx: Ctx, save?: WildSave) {
    for (const realm of ctx.sim.realms) this.herds.push({ realm, eco: this.settle(realm, save?.[realm.def.id]), owed: Math.random() * FAR_STEP, near: false });
    for (const id of SPECIES_IDS) {
      const d = new Drove(creature(id), ROOM);
      ctx.scene.add(d.mesh);
      this.layers.set(id, d);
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
      fauna: faunaOf(realm.def.id),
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
    const a = (id ? list.find((q) => q.sp.id === id) : undefined) ?? list.find((q) => q.state === 'hunt') ?? list.find((q) => q.sp.role === 'deer') ?? list[0];
    return a ? this.at(realm, a) : null;
  }

  /** Where an animal is, as far up as it swims or flies. */
  at(realm: Realm, a: Animal): THREE.Vector3 {
    return new THREE.Vector3(a.x, realm.height(a.x, a.z) + (this.gaits.get(a)?.up ?? a.sp.aloft), a.z);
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
      const text = n.kind === 'kill' ? `${/^[aeiou]/i.test(n.hunter.name) ? 'An' : 'A'} ${n.hunter.name.toLowerCase()} brought down a ${n.prey.name.toLowerCase()} in ${where}`
        : n.kind === 'gone' ? `The last ${n.species.plural} of ${where} are gone`
        : n.kind === 'returned' ? `${n.species.plural[0].toUpperCase() + n.species.plural.slice(1)} have come back to ${where}`
        : '';
      sim.event('wild', text, '#c8b070', h.realm);
      if (n.kind === 'kill') sim.ping(new THREE.Vector3(n.x, h.realm.height(n.x, n.z) + 0.6, n.z), 2.5, null, h.realm);
    }
    h.eco.news.length = 0;
  }

  /** Pose everything near the camera. `dt` is 0 while time stands still. */
  draw(dt: number): void {
    const cam = this.ctx.camera.position;
    for (const l of this.layers.values()) l.begin();
    for (const h of this.herds) {
      if (!h.near || h.realm.away || !this.ctx.frustum.intersectsSphere(h.realm.bounds)) continue;
      for (const a of h.eco.animals) {
        if ((a.x - cam.x) ** 2 + (a.z - cam.z) ** 2 > 260 * 260) continue;
        if (this.layers.get(a.sp.id)!.body.motion) this.float(h, a, dt);
        else this.pose(h, a, dt);
      }
      for (const c of h.eco.carcasses) {
        const l = this.layers.get(c.sp.id)!;
        const size = c.size * (0.55 + 0.45 * Math.min(1, c.meat / (c.sp.meat * c.size)));
        // On its side, and sinking as it is eaten.
        _a.compose(_p.set(c.x, h.realm.height(c.x, c.z) + 0.12 * l.body.hip, c.z), _q.setFromEuler(_e.set(0, c.yaw, Math.PI / 2, 'YXZ')), _s.setScalar(size));
        _a.multiply(_b.makeTranslation(0, -l.body.hip, 0));
        l.add(_a, DEAD);
      }
    }
    for (const l of this.layers.values()) l.end();
  }

  private pose(h: Herd, a: Animal, dt: number): void {
    const l = this.layers.get(a.sp.id)!;
    const { hip, joints } = l.body;
    const size = sizeOf(a);
    let g = this.gaits.get(a);
    if (!g) this.gaits.set(a, (g = { phase: a.id, swing: 0, gallop: 0, head: 0, turn: 0, lie: 0, seed: (a.id * 0.618) % 1, gaze: 0, yaw: a.yaw, tilt: 0, up: 0 }));
    const ease = (rate: number) => 1 - Math.exp(-dt * rate);
    const moving = a.speed > 0.05;
    const running = a.speed > a.sp.walk * 1.5;
    const hops = a.sp.id === 'rabbit';
    // Every change of pace, posture or direction is eased into.
    g.gallop += ((moving && (running || hops) ? 1 : 0) - g.gallop) * ease(5);
    g.swing += ((moving ? (running ? 0.72 : hops ? 0.55 : 0.36) : 0) - g.swing) * ease(6);
    g.phase += dt * strideRate(hip * size, a.speed, g.swing, g.gallop);
    const grazing = a.state === 'graze' || a.state === 'eat';
    // Far enough for the mouth to reach the grass, whatever the length of the neck.
    const reach = Math.hypot(joints.head[0] - joints.neck[0], joints.head[1] - joints.neck[1]) * 1.6;
    const down = grazing ? THREE.MathUtils.clamp(joints.neck[0] / reach, 0.5, 1.35) + Math.sin(this.ctx.time * 5 + a.id) * 0.04 : a.state === 'hunt' ? 0.25 : 0;
    g.head += (down - g.head) * ease(4);
    g.lie += ((a.state === 'rest' && !moving ? 1 : 0) - g.lie) * ease(1.6);
    const veer = Math.atan2(Math.sin(a.yaw - g.yaw), Math.cos(a.yaw - g.yaw));
    g.yaw += veer * ease(9);
    g.turn += (THREE.MathUtils.clamp(veer * 1.5, -0.7, 0.7) - g.turn) * ease(5);
    // Now and then a look around.
    const look = Math.sin(this.ctx.time * 0.31 + a.id * 2.1);
    g.gaze += ((moving || grazing || Math.abs(look) < 0.55 ? 0 : Math.sign(look) * 0.75) - g.gaze) * ease(2.5);
    const ground = h.realm.height(a.x, a.z);
    const [sin, cos] = [Math.sin(g.yaw), Math.cos(g.yaw)];
    const step = hip * 0.6 * size;
    const slope = Math.atan2(h.realm.height(a.x - sin * step, a.z - cos * step) - h.realm.height(a.x + sin * step, a.z + cos * step), step * 2);
    g.tilt += (slope - g.tilt) * ease(8);
    const leap = g.gallop * Math.max(0, Math.sin(g.phase + 2.2)) * hip * (hops ? 0.75 : 0.2);
    const bob = Math.abs(Math.sin(g.phase)) * g.swing * (1 - g.gallop) * hip * 0.05;
    const pitch = g.tilt + g.gallop * Math.sin(g.phase + 0.9) * (hops ? 0.22 : 0.09) + (grazing ? g.head * 0.05 : 0);
    _a.compose(_p.set(a.x, ground + (leap + bob - g.lie * hip * 0.62) * size, a.z), _q.setFromEuler(_e.set(pitch, g.yaw, -g.turn * 0.25 * g.gallop, 'YXZ')), _s.setScalar(size));
    l.add(_a, g);
  }

  /** Those that swim or fly: up where they roam, down where they feed or strike. */
  private float(h: Herd, a: Animal, dt: number): void {
    const l = this.layers.get(a.sp.id)!;
    const { sp } = a;
    const t = this.ctx.time;
    const size = sizeOf(a);
    const sky = h.realm.def.place !== 'sea' && l.body.motion === 'flap';
    let g = this.gaits.get(a);
    if (!g) this.gaits.set(a, (g = { phase: a.id, swing: 0.5, gallop: 0, head: 0, turn: 0, lie: 0, seed: (a.id * 0.618) % 1, gaze: 0, yaw: a.yaw, tilt: 0, up: sp.aloft }));
    const ease = (rate: number) => 1 - Math.exp(-dt * rate);
    const running = a.speed > sp.walk * 1.5;
    const feeding = a.state === 'graze' || a.state === 'eat';
    // Birds and moths come down to rest; whatever swims only sinks a little.
    const rests = a.state === 'rest' && sky;
    const strikes = a.state === 'hunt' && a.target && Math.hypot(a.target.x - a.x, a.target.z - a.z) < 14;
    const roams = sp.aloft * (0.65 + 0.7 * g.seed) + Math.sin(t * 0.23 + a.id) * sp.aloft * 0.18;
    const want = rests ? 0 : feeding ? Math.min(0.35, sp.aloft) * (sky ? 0.2 : 1) : strikes ? Math.max(0.3, a.target!.sp.aloft * 0.6) : a.state === 'rest' ? roams * 0.45 : roams;
    const before = g.up;
    g.up += (want - g.up) * ease(strikes ? 1.8 : 0.55);
    const settled = rests || (feeding && sky) ? THREE.MathUtils.smoothstep(0.7 - g.up, 0, 0.6) : 0;
    g.lie += (settled - g.lie) * ease(4);
    // Big wings beat slowly, and mostly glide.
    const span = l.body.geo.boundingSphere!.radius;
    const glide = sky && span > 0.8 ? 0.25 + 0.55 * THREE.MathUtils.smoothstep(Math.sin(t * 0.45 + a.id), -0.2, 0.5) : 0.8;
    const effort = (running || g.up > before + 0.6 * dt ? 1 : a.speed > 0.05 ? glide : 0.4) * (1 - g.lie);
    g.swing += (effort - g.swing) * ease(2.5);
    g.phase += dt * ((sky ? 9 : 4.2) / Math.sqrt(span * size + 0.12)) * (0.55 + 0.45 * g.swing + (running ? 0.45 : 0));
    const veer = Math.atan2(Math.sin(a.yaw - g.yaw), Math.cos(a.yaw - g.yaw));
    g.yaw += veer * ease(3.2);
    g.turn += (THREE.MathUtils.clamp(veer * 0.9, -0.6, 0.6) - g.turn) * ease(2.5);
    const climb = dt > 0 ? THREE.MathUtils.clamp((g.up - before) / dt / Math.max(1.2, a.speed), -0.6, 0.6) : -g.tilt;
    g.tilt += (-climb - g.tilt) * ease(3);
    const ground = h.realm.height(a.x, a.z);
    _a.compose(_p.set(a.x, ground + g.up, a.z), _q.setFromEuler(_e.set(g.tilt + (feeding && !sky ? 0.45 : 0), g.yaw, -g.turn * (sky ? 1.1 : 0.6), 'YXZ')), _s.setScalar(size));
    l.add(_a, g);
  }

  // ------------------------------------------------------------------ the record

  save(): WildSave {
    return Object.fromEntries(this.herds.map((h) => [h.realm.def.id, h.eco.counts()]));
  }

  view(): { realm: string; realmId: string; color: string; pasture: number; counts: { id: SpeciesId; name: string; n: number }[] }[] {
    return this.herds.map((h) => {
      const c = h.eco.counts();
      return { realm: h.realm.def.name, realmId: h.realm.def.id, color: h.realm.def.css, pasture: h.eco.pasture, counts: h.eco.fauna.map((id) => ({ id, name: c[id] === 1 ? SPECIES[id].name.toLowerCase() : SPECIES[id].plural, n: c[id] })) };
    });
  }

  dispose(): void {
    for (const l of this.layers.values()) l.mesh.removeFromParent();
  }
}
