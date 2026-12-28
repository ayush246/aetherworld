import * as THREE from 'three';
import type { Ctx } from './ctx';
import type { Realm } from './land/realm';
import { SEA } from './land/land';
import { FAR_BELOW } from './land/place';
import { clear, findRoute, type Waypoint } from './land/pathfind';

export type Team = 'people' | 'hollow';

const barGeo = new THREE.PlaneGeometry(1, 0.1);
barGeo.userData['shared'] = true;
const _q = new THREE.Quaternion();
const _sphere = new THREE.Sphere();
const _t = new THREE.Vector3();

/** The short way round from one heading to another, in -PI…PI. */
export function turn(from: number, to: number): number {
  const d = to - from;
  return Number.isFinite(d) ? Math.atan2(Math.sin(d), Math.cos(d)) : 0;
}

const GRAVITY = 24;
/** Bodies in the air below this height hit walls and trees instead of passing through. */
const WALL = 3;

/** Anything that lives, moves on a realm, and can be hurt: people and Hollow. */
export abstract class Actor {
  private static nextId = 1;
  readonly id = Actor.nextId++;
  readonly group = new THREE.Group();
  readonly pos = new THREE.Vector3();
  readonly center = new THREE.Vector3();
  /** External velocity (knockback, flinging). */
  readonly vel = new THREE.Vector3();
  yaw = 0;
  hp = 100;
  maxHp = 100;
  alive = true;
  shield = 0;
  /** Seconds of damage immunity remaining. */
  invuln = 0;
  /** Fraction of incoming damage ignored (0..0.9), from armour powers. */
  armor = 0;
  slow = 0;
  stun = 0;
  burn = 0;
  burnDps = 0;
  /** Fraction of burning damage ignored (demons and dwarves shrug off some fire). */
  burnResist = 0;
  flash = 0;
  airborne = false;
  flung = false;
  /** How far a flung body has tipped over (radians). */
  tumble = 0;
  /** Controlled by a power (telekinesis, mind crush); AI and physics paused. */
  held = false;
  /** Sitting on something: neither the ground nor the crowd moves them. */
  perched = false;
  /** Travelling between realms; invisible and untouchable. */
  hidden = false;
  kills = 0;
  duelWith: Actor | null = null;
  lastHurtBy: Actor | null = null;
  hurtT = 99;
  abstract readonly team: Team;
  abstract name: string;
  abstract radius: number;
  abstract height: number;
  private hpBar: THREE.Group | null = null;
  private hpFill: THREE.Mesh | null = null;
  private hpShow = 0;

  constructor(public realm: Realm) {}

  /** True if this actor may attack the other one. */
  hostileTo(o: Actor): boolean {
    if (o === this || !o.alive || o.hidden) return false;
    return o.team !== this.team || (this.duelWith === o && o.duelWith === this);
  }

  attachHpBar(color: number, y: number): void {
    const bar = new THREE.Group();
    const bg = new THREE.Mesh(barGeo, new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.55, depthWrite: false }));
    bg.scale.x = 1.25;
    const fill = new THREE.Mesh(barGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(1.6), depthWrite: false }));
    fill.position.z = 0.001;
    bar.add(bg, fill);
    bar.position.y = y;
    bar.visible = false;
    this.group.add(bar);
    this.hpBar = bar;
    this.hpFill = fill;
  }

  showHp(): void {
    this.hpShow = 3.5;
  }

  /** Status effects, knockback, landing and falling off the world. */
  physics(ctx: Ctx, dt: number, flies = false): void {
    this.slow = Math.max(0, this.slow - dt);
    this.stun = Math.max(0, this.stun - dt);
    this.invuln = Math.max(0, this.invuln - dt);
    this.flash = Math.max(0, this.flash - dt);
    this.hpShow = Math.max(0, this.hpShow - dt);
    this.hurtT += dt;
    if (this.burn > 0) {
      this.burn -= dt;
      ctx.sim.hurt(this, this.burnDps * dt * (1 - this.burnResist), this.lastHurtBy, { silent: true, color: '#ff9a4a' });
      if (Math.random() < dt * 14) {
        ctx.glow.emit({ pos: this.center, count: 1, spread: this.radius, vel: new THREE.Vector3(0, 2, 0), speed: 0.5, color: 0xff7a1a, color2: 0x661100, size: 0.5, life: 0.6, intensity: 3, sprite: 'flame' });
      }
    }
    if (this.airborne) this.perched = false;
    if (!this.alive || this.held || this.perched) return;
    const realm = this.realm;
    const ground = realm.footing(this.pos.x, this.pos.z);
    // Beyond the realm there is more land, and then the sea.
    const { place } = realm.def;
    const inside = realm.distToCenter(this.pos) < realm.radius || place === 'sea' || place === 'cave' || (!place && ground > SEA - 0.4);
    if (this.airborne) {
      this.vel.y -= GRAVITY * dt;
      this.pos.addScaledVector(this.vel, dt);
      if (this.flung) this.tumble = Math.min(1.35, this.tumble + dt * 3.2);
      // Thrown against a wall: slam into it and drop, rather than fly through.
      if (inside && this.pos.y - ground < WALL && !flies) {
        const x = this.pos.x;
        const z = this.pos.z;
        if (realm.obstacles.pushOut(this.pos, this.radius * 0.7)) {
          const nx = this.pos.x - x;
          const nz = this.pos.z - z;
          const l = Math.hypot(nx, nz) || 1;
          const into = -(this.vel.x * nx + this.vel.z * nz) / l;
          if (into > 0) {
            // Keep the speed along the wall, bounce back a little from it.
            this.vel.x += (nx / l) * into * 1.3;
            this.vel.z += (nz / l) * into * 1.3;
            if (into > 6) ctx.smoke.emit({ pos: this.pos, count: 6, speed: 2, spread: 0.6, color: 0x8a7e70, size: 0.6, sizeEnd: 1.6, life: 0.7, drag: 3 });
          }
        }
      }
      const floor = realm.footing(this.pos.x, this.pos.z);
      if (inside && this.pos.y <= floor) {
        const impact = -this.vel.y;
        this.pos.y = floor;
        this.airborne = false;
        if (this.flung && impact > 9) {
          ctx.sim.hurt(this, impact * 2.5, this.lastHurtBy, { color: '#ff9df5' });
          ctx.fx.ring(this.pos, 0xff9df5, 4, 0.5);
          ctx.smoke.emit({ pos: this.pos, count: 12, speed: 4, spread: 1, color: 0x6b5e70, size: 1.2, sizeEnd: 2.4, life: 0.9, drag: 3 });
        }
        if (this.flung && impact > 7) {
          // A hard landing bounces once or twice before it slides to a stop.
          this.airborne = true;
          this.vel.set(this.vel.x * 0.55, impact * 0.24, this.vel.z * 0.55);
          return;
        }
        // Skid along the ground; friction below takes care of the rest.
        this.vel.set(this.vel.x * 0.5, 0, this.vel.z * 0.5);
        if (this.vel.lengthSq() > 25) this.vel.setLength(5);
        this.flung = false;
        this.stun = Math.max(this.stun, 0.35);
      } else if (!inside && this.pos.y < (place ? realm.center.y - FAR_BELOW : SEA - 1.5)) {
        ctx.sim.lostAtSea(this);
      }
      return;
    }
    // Back on their feet.
    if (this.tumble > 0) this.tumble = Math.max(0, this.tumble - dt * 4);
    this.vel.y = 0;
    this.vel.multiplyScalar(Math.exp(-5 * dt));
    this.pos.addScaledVector(this.vel, dt);
    const d = realm.distToCenter(this.pos);
    if (d > realm.walkRadius) {
      // The border: nobody strolls across it, and whoever was thrown over walks back.
      const over = d - realm.walkRadius;
      const k = (over < 0.6 ? realm.walkRadius : d - Math.min(over, 5 * dt)) / d;
      this.pos.x = realm.center.x + (this.pos.x - realm.center.x) * k;
      this.pos.z = realm.center.z + (this.pos.z - realm.center.z) * k;
    }
    if (!flies) this.tread(dt);
  }

  /** Feet on the floor. Steps are climbed over a few frames; the open ground is simply followed. */
  protected tread(dt: number): void {
    const { x, z } = this.pos;
    const up = this.realm.footing(x, z) - this.pos.y;
    this.pos.y += Math.abs(up) < 1.2 && this.realm.stepped(x, z) ? up * (1 - Math.exp(-13 * dt)) : up;
  }

  /** True if this actor (plus a margin, so shadows and big swings don't pop) is in the camera's view. */
  onScreen(ctx: Ctx, margin = 2): boolean {
    _sphere.center.copy(this.center);
    _sphere.radius = this.height + margin;
    return ctx.frustum.intersectsSphere(_sphere);
  }

  /** Room one needs to get past things: big folk turn their shoulders. */
  get girth(): number {
    return this.radius < 0.7 ? Math.min(this.radius, 0.45) : this.radius;
  }

  /** Walk toward a point; returns remaining distance. */
  moveToward(target: THREE.Vector3, speed: number, dt: number, turnRate = 8): number {
    const dx = target.x - this.pos.x;
    const dz = target.z - this.pos.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.05) return dist;
    if (this.followRoute(target, dist, speed, dt, turnRate)) {
      const left = Math.hypot(target.x - this.pos.x, target.z - this.pos.z);
      // As close as anyone can get to somewhere solid counts as there.
      return this.wayShort && !this.way.length && left < 6 ? 0 : left;
    }
    const step = Math.min(dist, speed * (this.slow > 0 ? 0.45 : 1) * dt);
    const moved = this.travel(dx / dist, dz / dist, step, dist, dt);
    if (moved) {
      // Walking round something: look where we're going, not through the wall.
      _t.set(this.pos.x + this.steerX, this.pos.y, this.pos.z + this.steerZ);
      this.faceToward(_t, dt, turnRate);
    } else this.faceToward(target, dt, turnRate);
    return Math.hypot(target.x - this.pos.x, target.z - this.pos.z);
  }

  /** A route round whatever steering could not get past (pathfind.ts); usually empty. */
  private way: Waypoint[] = [];
  private wayShort = false;
  private readonly wayGoal = new THREE.Vector3(Infinity, 0, 0);
  private wayRealm: Realm | null = null;
  private planned = false;
  /** Just out of a tight spot: look closely for the way on, so as not to walk back in. */
  private freed = false;
  /** Routes that may still be planned ahead in this step of the world: a few at a time, so that no step takes long. */
  static plans = 2;
  private stuckX = Infinity;
  private stuckZ = 0;
  private watchT = 0;
  private watchD = Infinity;

  /** Notice when a walker is getting nowhere, and lead them round. True if this moved them. */
  private followRoute(target: THREE.Vector3, dist: number, speed: number, dt: number, turnRate: number): boolean {
    if (this.wayRealm !== this.realm || Math.hypot(target.x - this.wayGoal.x, target.z - this.wayGoal.z) > 3) {
      this.wayRealm = this.realm;
      this.wayGoal.copy(target);
      this.way.length = 0;
      this.wayShort = false;
      this.planned = false;
      this.watchT = 0;
      this.watchD = dist;
    }
    if (this.wayShort && !this.way.length) {
      // As near as the way led. If that is still far off, look again from here after a while.
      this.watchT += dt;
      if (dist < 6 || this.watchT < 8) return true;
      this.wayShort = false;
      this.watchT = 0;
      this.watchD = dist;
    }
    const next = this.way[0];
    const d = next ? Math.hypot(next.x - this.pos.x, next.z - this.pos.z) : dist;
    this.watchT += dt;
    // With something in between, plan the way round before walking into it. (Not after somebody who keeps moving.)
    if (!this.planned && this.watchT > 0.2 && Actor.plans > 0) {
      this.planned = true;
      if ((dist > 3 || this.freed) && !this.realm.isWilds && this.realm.reach.has(this.pos.x, this.pos.z) && !clear(this.realm.obstacles, this.pos, target, this.girth)) {
        Actor.plans--;
        const route = findRoute(this.realm.obstacles, this.pos, target, this.girth, (x, z) => this.realm.contains(x, z, 2), this.freed);
        this.freed = false;
        if (route && !route.short) this.way = route.points;
        return false;
      }
    }
    if (this.watchT > 2) {
      const stuck = d > 1.5 && this.watchD - d < speed * 0.5;
      this.watchT = 0;
      this.watchD = d;
      if (stuck && this.slow <= 0) {
        // Walled in: nothing for it but to climb out.
        const { reach } = this.realm;
        const climb = () => {
          const out = reach.nearest(this.pos.x, this.pos.z);
          // Out in the open already: climbing would only put them back where they stand.
          if (!out || Math.hypot(out.x - this.pos.x, out.z - this.pos.z) < 0.3) return false;
          this.pos.set(out.x, this.realm.footing(out.x, out.z), out.z);
          this.watchD = Infinity;
          // From out here there may be a way that doesn't lead back in.
          this.planned = false;
          this.freed = true;
          return true;
        };
        if (!reach.has(this.pos.x, this.pos.z) && climb()) return true;
        // Stuck in the very same place as last time: the way found from here cannot be walked.
        const again = Math.hypot(this.pos.x - this.stuckX, this.pos.z - this.stuckZ) < 0.5;
        this.stuckX = this.pos.x;
        this.stuckZ = this.pos.z;
        if (again && (this.squeezeOut(target) || climb())) return true;
        const route = findRoute(this.realm.obstacles, this.pos, target, this.girth, (x, z) => this.realm.contains(x, z, 2));
        // No way to somewhere that can be reached: it is this spot that is closed in.
        const end = route?.points.at(-1);
        const near = !!end && Math.hypot(end.x - target.x, end.z - target.z) < 6;
        if ((!route || route.short) && reach.has(target.x, target.z) && !(near && this.realm.obstacles.blocked(target.x, target.z, this.girth)) && climb()) return true;
        this.way = route?.points ?? [];
        this.wayShort = !!route?.short;
        this.watchD = Infinity;
        // Nothing to be done: don't search again at once.
        if (!route) this.watchT = -8;
        return false;
      }
    }
    if (!next) return false;
    if (d < 0.7) {
      this.way.shift();
      this.watchT = 0;
      this.watchD = Infinity;
      return true;
    }
    const step = Math.min(d, speed * (this.slow > 0 ? 0.45 : 1) * dt);
    this.pos.x += ((next.x - this.pos.x) / d) * step;
    this.pos.z += ((next.z - this.pos.z) / d) * step;
    this.faceToward(_t.set(next.x, this.pos.y, next.z), dt, turnRate);
    return true;
  }

  /** Wedged at the edge of something, by a crowd perhaps: a step or two aside, to where the way leads on. */
  private squeezeOut(target: THREE.Vector3): boolean {
    const { realm, girth } = this;
    let tries = 3;
    for (let i = 0; i < 24 && tries; i++) {
      const a = this.id + i * 2.399;
      const d = 0.8 + i * 0.1;
      const x = this.pos.x + Math.cos(a) * d;
      const z = this.pos.z + Math.sin(a) * d;
      if (realm.obstacles.blocked(x, z, girth) || !realm.reach.has(x, z)) continue;
      tries--;
      _t.set(x, 0, z);
      const route = findRoute(realm.obstacles, _t, target, girth, (px, pz) => realm.contains(px, pz, 2), true);
      if (!route || route.short) continue;
      this.pos.set(x, realm.footing(x, z), z);
      this.way = route.points;
      this.watchD = Infinity;
      return true;
    }
    return false;
  }

  private avoidSide = 0;
  private avoidT = 0;
  private steerX = 0;
  private steerZ = 0;

  /**
   * Move `len` along the unit heading (ux, uz) toward something `dist` away, steering
   * around solid scenery. Returns true if the heading was bent around an obstacle.
   */
  protected travel(ux: number, uz: number, len: number, dist: number, dt: number): boolean {
    const s = this.realm.obstacles.steer(this.pos.x, this.pos.z, ux, uz, this.girth, dist, this.avoidSide);
    if (s) {
      this.avoidSide = s.side;
      this.avoidT = 1.2;
      this.steerX = s.x;
      this.steerZ = s.z;
      ux = s.x;
      uz = s.z;
    } else if (this.avoidT > 0 && (this.avoidT -= dt) <= 0) this.avoidSide = 0;
    this.pos.x += ux * len;
    this.pos.z += uz * len;
    return !!s;
  }

  faceToward(target: THREE.Vector3, dt: number, rate = 8): void {
    const want = Math.atan2(target.x - this.pos.x, target.z - this.pos.z);
    this.yaw += turn(this.yaw, want) * Math.min(1, rate * dt);
  }

  syncVisual(camera: THREE.Camera): void {
    this.center.copy(this.pos);
    this.center.y += this.height * 0.5;
    this.group.position.copy(this.pos);
    this.group.rotation.set(-this.tumble, this.yaw, 0, 'YXZ');
    if (this.hpBar && this.hpFill) {
      this.hpBar.visible = this.hpShow > 0 && this.alive && !this.hidden;
      if (this.hpBar.visible) {
        this.hpBar.quaternion.copy(camera.quaternion).premultiply(_q.copy(this.group.quaternion).invert());
        const k = Math.max(0, this.hp / this.maxHp);
        this.hpFill.scale.x = 1.2 * k;
        this.hpFill.position.x = -0.6 * (1 - k);
      }
    }
  }
}
